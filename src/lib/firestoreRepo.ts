import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  clampString,
  deserializeBranchTransfer,
  normalizeAuthorizedUids,
  sanitizeBranchPayload,
  sanitizeBranchTransferPayload,
  sanitizeBulkOrderPayload,
  sanitizeCampaignPayload,
  sanitizeCustomerPayload,
  sanitizeExpensePayload,
  sanitizeId,
  sanitizeLedgerEntryPayload,
  sanitizeProductPayload,
  sanitizeProductionBatchPayload,
  sanitizeRawMaterialPayload,
  sanitizeRecipePayload,
  sanitizeSalesInvoicePayload,
  sanitizeShiftClosingPayload,
  sanitizeSupplierPayload,
  stripUndefined,
  type StaffBranchScope,
  type StaffMember,
  type StaffRole,
} from '../engine/firestoreValidation';
import { INITIAL_BUSINESS_STATE } from '../engine/seedData';
import type {
  Branch,
  BranchTransfer,
  BulkOrder,
  BusinessState,
  CustomerProfile,
  ExpenseRecord,
  MarketingCampaign,
  Product,
  ProductionBatch,
  RawMaterial,
  Recipe,
  SalesInvoice,
  ShiftClosingRecord,
  StockLedgerEntry,
  Supplier,
} from '../engine/types';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  SHOP_ID,
} from './firebase';

export interface ShopAuthContext {
  ownerUid: string;
  authorizedUids: string[];
  actorUid: string;
}

function makeCreateMeta(ctx: ShopAuthContext) {
  return {
    ownerUid: ctx.ownerUid,
    authorizedUids: normalizeAuthorizedUids(ctx.authorizedUids, ctx.ownerUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function shopCollection(sub: string) {
  return collection(db, 'shops', SHOP_ID, sub);
}

function shopDoc(sub: string, id: string) {
  return doc(db, 'shops', SHOP_ID, sub, sanitizeId(id, 80));
}

export function isBootstrappedOwnerUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()
  );
}

/**
 * Ensures the signed-in user has a staff profile (bootstrapping the owner automatically).
 * Non-owner users who have not been activated by the owner return `null` (fail-closed).
 */
export async function ensureStaffSession(user: User): Promise<StaffMember | null> {
  const uid = sanitizeId(user.uid, 128);
  const staffRef = doc(db, 'staff', uid);
  const privateRef = doc(db, 'staff', uid, 'private', 'profile');

  try {
    const snap = await getDoc(staffRef);
    if (snap.exists()) {
      const data = snap.data();
      let email = user.email ?? undefined;
      let phone: string | undefined;
      try {
        const privSnap = await getDoc(privateRef);
        if (privSnap.exists()) {
          const pData = privSnap.data();
          email = typeof pData.email === 'string' ? pData.email : email;
          phone = typeof pData.phone === 'string' ? pData.phone : undefined;
        }
      } catch {
        // Private doc may not exist yet for invited staff
      }
      return {
        uid,
        displayName: String(data.displayName ?? user.displayName ?? 'Staff'),
        role: (data.role as StaffRole) ?? 'cashier',
        branchId: (data.branchId as StaffBranchScope) ?? 'MAIN',
        active: Boolean(data.active),
        email,
        phone,
      };
    }

    if (isBootstrappedOwnerUser(user)) {
      const displayName = clampString(user.displayName || 'Shop Owner', 100, 'Shop Owner');
      await setDoc(staffRef, {
        uid,
        displayName,
        role: 'owner',
        branchId: 'ALL',
        active: true,
        authorizedUids: [uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        privateRef,
        stripUndefined({
          uid,
          email: clampString(user.email || BOOTSTRAPPED_OWNER_EMAIL, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      return {
        uid,
        displayName,
        role: 'owner',
        branchId: 'ALL',
        active: true,
        email: user.email ?? BOOTSTRAPPED_OWNER_EMAIL,
      };
    }

    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `staff/${uid}`);
  }
}

export async function getShopWorkspaceMeta(): Promise<{
  exists: boolean;
  ownerUid: string;
  authorizedUids: string[];
  todayDate: string;
}> {
  const ref = doc(db, 'shops', SHOP_ID);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return {
        exists: false,
        ownerUid: '',
        authorizedUids: [],
        todayDate: INITIAL_BUSINESS_STATE.todayDate,
      };
    }
    const d = snap.data();
    return {
      exists: true,
      ownerUid: String(d.ownerUid ?? ''),
      authorizedUids: Array.isArray(d.authorizedUids)
        ? (d.authorizedUids as string[])
        : [],
      todayDate:
        typeof d.todayDate === 'string' ? d.todayDate : INITIAL_BUSINESS_STATE.todayDate,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `shops/${SHOP_ID}`);
  }
}

async function commitInChunks(
  ops: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }>
): Promise<void> {
  const CHUNK_SIZE = 200;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(item.ref, item.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, chunk[0]?.path ?? `shops/${SHOP_ID}`);
    }
  }
}

/**
 * Seeds Nandini Delhi Sweets' initial ERP data into Firestore if the shop document does not exist yet.
 * Commits `/shops/nandini-delhi-sweets` FIRST so the Master Gate `shopExists` rule passes on all child writes.
 */
export async function ensureShopSeeded(
  ownerUid: string,
  seedState: BusinessState = INITIAL_BUSINESS_STATE
): Promise<ShopAuthContext> {
  const existingMeta = await getShopWorkspaceMeta();
  if (existingMeta.exists && existingMeta.ownerUid) {
    return {
      ownerUid: existingMeta.ownerUid,
      authorizedUids: normalizeAuthorizedUids(existingMeta.authorizedUids, existingMeta.ownerUid),
      actorUid: ownerUid,
    };
  }

  const safeOwnerUid = sanitizeId(ownerUid, 128);
  const ctx: ShopAuthContext = {
    ownerUid: safeOwnerUid,
    authorizedUids: [safeOwnerUid],
    actorUid: safeOwnerUid,
  };

  try {
    await setDoc(doc(db, 'shops', SHOP_ID), {
      shopId: SHOP_ID,
      firmName: 'Nandini Delhi Sweets',
      todayDate: seedState.todayDate,
      ownerUid: safeOwnerUid,
      authorizedUids: [safeOwnerUid],
      seeded: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${SHOP_ID}`);
  }

  const ops: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  const meta = () => makeCreateMeta(ctx);

  for (const b of seedState.branches) {
    ops.push({ path: `shops/${SHOP_ID}/branches/${b.id}`, ref: shopDoc('branches', b.id), data: sanitizeBranchPayload(b, meta()) });
  }
  for (const rm of seedState.rawMaterials) {
    ops.push({ path: `shops/${SHOP_ID}/rawMaterials/${rm.id}`, ref: shopDoc('rawMaterials', rm.id), data: sanitizeRawMaterialPayload(rm, meta()) });
  }
  for (const sup of seedState.suppliers) {
    ops.push({ path: `shops/${SHOP_ID}/suppliers/${sup.id}`, ref: shopDoc('suppliers', sup.id), data: sanitizeSupplierPayload(sup, meta()) });
  }
  for (const p of seedState.products) {
    ops.push({ path: `shops/${SHOP_ID}/products/${p.id}`, ref: shopDoc('products', p.id), data: sanitizeProductPayload(p, meta()) });
  }
  for (const r of seedState.recipes) {
    ops.push({ path: `shops/${SHOP_ID}/recipes/${r.id}`, ref: shopDoc('recipes', r.id), data: sanitizeRecipePayload(r, meta()) });
  }
  for (const l of seedState.ledger) {
    ops.push({ path: `shops/${SHOP_ID}/ledger/${l.id}`, ref: shopDoc('ledger', l.id), data: sanitizeLedgerEntryPayload(l, safeOwnerUid, meta()) });
  }
  for (const b of seedState.batches) {
    ops.push({ path: `shops/${SHOP_ID}/batches/${b.id}`, ref: shopDoc('batches', b.id), data: sanitizeProductionBatchPayload(b, safeOwnerUid, meta()) });
  }
  for (const t of seedState.transfers) {
    ops.push({ path: `shops/${SHOP_ID}/transfers/${t.id}`, ref: shopDoc('transfers', t.id), data: sanitizeBranchTransferPayload(t, safeOwnerUid, meta()) });
  }
  for (const s of seedState.sales) {
    ops.push({ path: `shops/${SHOP_ID}/sales/${s.id}`, ref: shopDoc('sales', s.id), data: sanitizeSalesInvoicePayload(s, safeOwnerUid, meta()) });
  }
  for (const o of seedState.bulkOrders) {
    ops.push({ path: `shops/${SHOP_ID}/bulkOrders/${o.id}`, ref: shopDoc('bulkOrders', o.id), data: sanitizeBulkOrderPayload(o, meta()) });
  }
  for (const c of seedState.campaigns) {
    ops.push({ path: `shops/${SHOP_ID}/campaigns/${c.id}`, ref: shopDoc('campaigns', c.id), data: sanitizeCampaignPayload(c, meta()) });
  }
  for (const e of seedState.expenses) {
    ops.push({ path: `shops/${SHOP_ID}/expenses/${e.id}`, ref: shopDoc('expenses', e.id), data: sanitizeExpensePayload(e, safeOwnerUid, meta()) });
  }
  for (const cust of seedState.customers) {
    ops.push({ path: `shops/${SHOP_ID}/customers/${cust.id}`, ref: shopDoc('customers', cust.id), data: sanitizeCustomerPayload(cust, meta()) });
  }
  for (const sc of seedState.shiftClosings) {
    ops.push({ path: `shops/${SHOP_ID}/shiftClosings/${sc.id}`, ref: shopDoc('shiftClosings', sc.id), data: sanitizeShiftClosingPayload(sc, safeOwnerUid, meta()) });
  }

  await commitInChunks(ops);
  return ctx;
}

/**
 * Subscribes in real time to all permitted ERP collections under `/shops/nandini-delhi-sweets`.
 */
export function subscribeToShopState(
  uid: string,
  role: StaffRole,
  isBootstrappedOwner: boolean,
  onUpdate: (partial: Partial<BusinessState>) => void
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  const buildQuery = (sub: string): Query => {
    const colRef = shopCollection(sub);
    if (isBootstrappedOwner) {
      return colRef;
    }
    return query(colRef, where('authorizedUids', 'array-contains', sanitizeId(uid, 128)));
  };

  const listen = <T>(
    sub: string,
    key: keyof BusinessState,
    mapper: (raw: Record<string, unknown>) => T,
    sorter?: (a: T, b: T) => number
  ) => {
    const path = `shops/${SHOP_ID}/${sub}`;
    const unsub = onSnapshot(
      buildQuery(sub),
      (snap) => {
        const items = snap.docs.map((d) => mapper(d.data() as Record<string, unknown>));
        if (sorter) items.sort(sorter);
        onUpdate({ [key]: items } as Partial<BusinessState>);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    unsubs.push(unsub);
  };

  // Root doc for todayDate
  const shopUnsub = onSnapshot(
    doc(db, 'shops', SHOP_ID),
    (snap) => {
      if (snap.exists()) {
        const td = snap.data().todayDate;
        if (typeof td === 'string') {
          onUpdate({ todayDate: td });
        }
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, `shops/${SHOP_ID}`)
  );
  unsubs.push(shopUnsub);

  listen<Branch>('branches', 'branches', (d) => d as unknown as Branch, (a, b) => a.code.localeCompare(b.code));
  listen<RawMaterial>('rawMaterials', 'rawMaterials', (d) => d as unknown as RawMaterial, (a, b) => a.name.localeCompare(b.name));
  listen<Supplier>('suppliers', 'suppliers', (d) => d as unknown as Supplier, (a, b) => a.name.localeCompare(b.name));
  listen<Product>('products', 'products', (d) => d as unknown as Product, (a, b) => a.name.localeCompare(b.name));
  listen<Recipe>('recipes', 'recipes', (d) => d as unknown as Recipe, (a, b) => a.id.localeCompare(b.id));
  listen<StockLedgerEntry>('ledger', 'ledger', (d) => d as unknown as StockLedgerEntry, (a, b) => b.timestamp.localeCompare(a.timestamp));
  listen<ProductionBatch>('batches', 'batches', (d) => d as unknown as ProductionBatch, (a, b) => b.id.localeCompare(a.id));
  listen<BranchTransfer>('transfers', 'transfers', deserializeBranchTransfer, (a, b) => b.id.localeCompare(a.id));
  listen<BulkOrder>('bulkOrders', 'bulkOrders', (d) => d as unknown as BulkOrder, (a, b) => a.dueDate.localeCompare(b.dueDate));
  listen<MarketingCampaign>('campaigns', 'campaigns', (d) => d as unknown as MarketingCampaign, (a, b) => b.startDate.localeCompare(a.startDate));

  if (role === 'owner' || role === 'cashier') {
    listen<SalesInvoice>('sales', 'sales', (d) => d as unknown as SalesInvoice, (a, b) => b.timestamp.localeCompare(a.timestamp));
    listen<CustomerProfile>('customers', 'customers', (d) => d as unknown as CustomerProfile, (a, b) => b.lifetimeSpendINR - a.lifetimeSpendINR);
    listen<ShiftClosingRecord>('shiftClosings', 'shiftClosings', (d) => d as unknown as ShiftClosingRecord, (a, b) => b.closedAt.localeCompare(a.closedAt));
  }

  if (role === 'owner') {
    listen<ExpenseRecord>('expenses', 'expenses', (d) => d as unknown as ExpenseRecord, (a, b) => b.date.localeCompare(a.date));
  }

  return () => {
    for (const fn of unsubs) fn();
  };
}

// ============================================================================
// Atomic Cloud Write Operations (Matching Every ERP Action)
// ============================================================================
export async function cloudRecordSale(
  ctx: ShopAuthContext,
  invoice: SalesInvoice,
  ledgerEntries: StockLedgerEntry[]
): Promise<void> {
  const batch = writeBatch(db);
  const meta = makeCreateMeta(ctx);
  batch.set(
    shopDoc('sales', invoice.id),
    sanitizeSalesInvoicePayload(invoice, ctx.actorUid, meta)
  );
  for (const entry of ledgerEntries) {
    batch.set(
      shopDoc('ledger', entry.id),
      sanitizeLedgerEntryPayload(entry, ctx.actorUid, meta)
    );
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/sales/${invoice.id}`);
  }
}

export async function cloudRecordProductionBatch(
  ctx: ShopAuthContext,
  prodBatch: ProductionBatch,
  ledgerEntries: StockLedgerEntry[]
): Promise<void> {
  const batch = writeBatch(db);
  const meta = makeCreateMeta(ctx);
  batch.set(
    shopDoc('batches', prodBatch.id),
    sanitizeProductionBatchPayload(prodBatch, ctx.actorUid, meta)
  );
  for (const entry of ledgerEntries) {
    batch.set(
      shopDoc('ledger', entry.id),
      sanitizeLedgerEntryPayload(entry, ctx.actorUid, meta)
    );
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/batches/${prodBatch.id}`);
  }
}

export async function cloudReviewProductionBatch(
  batchId: string,
  reviewStatus: NonNullable<ProductionBatch['reviewStatus']>,
  supervisorName: string,
  supervisorNote?: string
): Promise<void> {
  const path = `shops/${SHOP_ID}/batches/${batchId}`;
  try {
    await updateDoc(
      shopDoc('batches', batchId),
      stripUndefined({
        reviewStatus,
        supervisorName: clampString(supervisorName, 80, 'Supervisor'),
        supervisorNote: supervisorNote ? clampString(supervisorNote, 320) : undefined,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudRecordPurchaseGRN(
  ctx: ShopAuthContext,
  rawMaterialId: string,
  newCostPerUnitINR: number,
  ledgerEntry: StockLedgerEntry
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(shopDoc('rawMaterials', rawMaterialId), {
    costPerUnitINR: Math.max(0, newCostPerUnitINR),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    shopDoc('ledger', ledgerEntry.id),
    sanitizeLedgerEntryPayload(ledgerEntry, ctx.actorUid, makeCreateMeta(ctx))
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/ledger/${ledgerEntry.id}`);
  }
}

export async function cloudRecordLedgerEntry(
  ctx: ShopAuthContext,
  ledgerEntry: StockLedgerEntry
): Promise<void> {
  const path = `shops/${SHOP_ID}/ledger/${ledgerEntry.id}`;
  try {
    await setDoc(
      shopDoc('ledger', ledgerEntry.id),
      sanitizeLedgerEntryPayload(ledgerEntry, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudCreateTransfer(
  ctx: ShopAuthContext,
  transfer: BranchTransfer
): Promise<void> {
  const path = `shops/${SHOP_ID}/transfers/${transfer.id}`;
  try {
    await setDoc(
      shopDoc('transfers', transfer.id),
      sanitizeBranchTransferPayload(transfer, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudDispatchTransfer(
  ctx: ShopAuthContext,
  transferId: string,
  dispatchedQtyKg: number,
  approvedBy: string,
  outLedgerEntry: StockLedgerEntry
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(shopDoc('transfers', transferId), {
    dispatchedQtyKg: Math.max(0, dispatchedQtyKg),
    approvedBy: clampString(approvedBy, 80, 'Manager'),
    status: 'DISPATCHED',
    updatedAt: serverTimestamp(),
  });
  batch.set(
    shopDoc('ledger', outLedgerEntry.id),
    sanitizeLedgerEntryPayload(outLedgerEntry, ctx.actorUid, makeCreateMeta(ctx))
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/transfers/${transferId}`);
  }
}

export async function cloudConfirmTransferReceipt(
  ctx: ShopAuthContext,
  transferId: string,
  updates: {
    receivedQtyKg: number;
    shortageOrDamageKg: number;
    receivedBy: string;
    disputeNote?: string;
    status: 'RECONCILED' | 'DISPUTED';
  },
  ledgerEntries: StockLedgerEntry[]
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(
    shopDoc('transfers', transferId),
    stripUndefined({
      receivedQtyKg: Math.max(0, updates.receivedQtyKg),
      shortageOrDamageKg: Math.max(0, updates.shortageOrDamageKg),
      receivedBy: clampString(updates.receivedBy, 80, 'Branch Staff'),
      disputeNote: updates.disputeNote ? clampString(updates.disputeNote, 280) : undefined,
      status: updates.status,
      updatedAt: serverTimestamp(),
    })
  );
  for (const entry of ledgerEntries) {
    batch.set(
      shopDoc('ledger', entry.id),
      sanitizeLedgerEntryPayload(entry, ctx.actorUid, makeCreateMeta(ctx))
    );
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/transfers/${transferId}`);
  }
}

export async function cloudUpdateRecipe(recipe: Recipe): Promise<void> {
  const path = `shops/${SHOP_ID}/recipes/${recipe.id}`;
  try {
    await updateDoc(
      shopDoc('recipes', recipe.id),
      stripUndefined({
        version: clampString(recipe.version, 24, 'v1.0'),
        standardBatchOutputKg: Math.max(0.1, recipe.standardBatchOutputKg),
        expectedCookingLossPct: Math.min(80, Math.max(0, recipe.expectedCookingLossPct)),
        expectedDurationMin: recipe.expectedDurationMin,
        locked: recipe.locked,
        labourCostPerKg: Math.max(0, recipe.labourCostPerKg),
        fuelElectricityPerKg: Math.max(0, recipe.fuelElectricityPerKg),
        packagingCostPerKg: Math.max(0, recipe.packagingCostPerKg),
        otherIngredientCostPerKg: Math.max(0, recipe.otherIngredientCostPerKg),
        reusableByProductNote: recipe.reusableByProductNote
          ? clampString(recipe.reusableByProductNote, 240)
          : undefined,
        ingredients: recipe.ingredients.slice(0, 40),
        processSteps: recipe.processSteps?.slice(0, 25),
        qualityStandards: recipe.qualityStandards,
        controlThresholds: recipe.controlThresholds,
        versionHistory: recipe.versionHistory?.slice(0, 40),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudToggleRecipeLock(recipeId: string, locked: boolean): Promise<void> {
  const path = `shops/${SHOP_ID}/recipes/${recipeId}`;
  try {
    await updateDoc(shopDoc('recipes', recipeId), {
      locked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudCreateProductAndRecipe(
  ctx: ShopAuthContext,
  product: Product,
  recipe: Recipe
): Promise<void> {
  const batch = writeBatch(db);
  const meta = makeCreateMeta(ctx);
  batch.set(shopDoc('products', product.id), sanitizeProductPayload(product, meta));
  batch.set(shopDoc('recipes', recipe.id), sanitizeRecipePayload(recipe, meta));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/products/${product.id}`);
  }
}

export async function cloudAddCampaign(
  ctx: ShopAuthContext,
  campaign: MarketingCampaign
): Promise<void> {
  const path = `shops/${SHOP_ID}/campaigns/${campaign.id}`;
  try {
    await setDoc(
      shopDoc('campaigns', campaign.id),
      sanitizeCampaignPayload(campaign, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudAddExpense(
  ctx: ShopAuthContext,
  expense: ExpenseRecord
): Promise<void> {
  const path = `shops/${SHOP_ID}/expenses/${expense.id}`;
  try {
    await setDoc(
      shopDoc('expenses', expense.id),
      sanitizeExpensePayload(expense, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudAddBulkOrder(
  ctx: ShopAuthContext,
  order: BulkOrder
): Promise<void> {
  const path = `shops/${SHOP_ID}/bulkOrders/${order.id}`;
  try {
    await setDoc(
      shopDoc('bulkOrders', order.id),
      sanitizeBulkOrderPayload(order, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateBulkOrderStatus(
  orderId: string,
  status: BulkOrder['status']
): Promise<void> {
  const path = `shops/${SHOP_ID}/bulkOrders/${orderId}`;
  try {
    await updateDoc(shopDoc('bulkOrders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudRecordShiftClosing(
  ctx: ShopAuthContext,
  closing: ShiftClosingRecord
): Promise<void> {
  const path = `shops/${SHOP_ID}/shiftClosings/${closing.id}`;
  try {
    await setDoc(
      shopDoc('shiftClosings', closing.id),
      sanitizeShiftClosingPayload(closing, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudResetShopToSeed(ownerUid: string): Promise<void> {
  const subs = [
    'branches',
    'rawMaterials',
    'suppliers',
    'products',
    'recipes',
    'ledger',
    'batches',
    'transfers',
    'sales',
    'bulkOrders',
    'campaigns',
    'expenses',
    'customers',
    'shiftClosings',
  ];
  for (const sub of subs) {
    try {
      const snap = await getDocs(shopCollection(sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/${sub}`);
    }
  }

  // Re-seed subcollections cleanly
  const safeOwnerUid = sanitizeId(ownerUid, 128);
  const metaSnap = await getShopWorkspaceMeta();
  const authorizedUids = normalizeAuthorizedUids(metaSnap.authorizedUids, safeOwnerUid);
  const ctx: ShopAuthContext = { ownerUid: safeOwnerUid, authorizedUids, actorUid: safeOwnerUid };

  const ops: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  const meta = () => makeCreateMeta(ctx);
  for (const b of INITIAL_BUSINESS_STATE.branches) ops.push({ path: `shops/${SHOP_ID}/branches/${b.id}`, ref: shopDoc('branches', b.id), data: sanitizeBranchPayload(b, meta()) });
  for (const rm of INITIAL_BUSINESS_STATE.rawMaterials) ops.push({ path: `shops/${SHOP_ID}/rawMaterials/${rm.id}`, ref: shopDoc('rawMaterials', rm.id), data: sanitizeRawMaterialPayload(rm, meta()) });
  for (const sup of INITIAL_BUSINESS_STATE.suppliers) ops.push({ path: `shops/${SHOP_ID}/suppliers/${sup.id}`, ref: shopDoc('suppliers', sup.id), data: sanitizeSupplierPayload(sup, meta()) });
  for (const p of INITIAL_BUSINESS_STATE.products) ops.push({ path: `shops/${SHOP_ID}/products/${p.id}`, ref: shopDoc('products', p.id), data: sanitizeProductPayload(p, meta()) });
  for (const r of INITIAL_BUSINESS_STATE.recipes) ops.push({ path: `shops/${SHOP_ID}/recipes/${r.id}`, ref: shopDoc('recipes', r.id), data: sanitizeRecipePayload(r, meta()) });
  for (const l of INITIAL_BUSINESS_STATE.ledger) ops.push({ path: `shops/${SHOP_ID}/ledger/${l.id}`, ref: shopDoc('ledger', l.id), data: sanitizeLedgerEntryPayload(l, safeOwnerUid, meta()) });
  for (const b of INITIAL_BUSINESS_STATE.batches) ops.push({ path: `shops/${SHOP_ID}/batches/${b.id}`, ref: shopDoc('batches', b.id), data: sanitizeProductionBatchPayload(b, safeOwnerUid, meta()) });
  for (const t of INITIAL_BUSINESS_STATE.transfers) ops.push({ path: `shops/${SHOP_ID}/transfers/${t.id}`, ref: shopDoc('transfers', t.id), data: sanitizeBranchTransferPayload(t, safeOwnerUid, meta()) });
  for (const s of INITIAL_BUSINESS_STATE.sales) ops.push({ path: `shops/${SHOP_ID}/sales/${s.id}`, ref: shopDoc('sales', s.id), data: sanitizeSalesInvoicePayload(s, safeOwnerUid, meta()) });
  for (const o of INITIAL_BUSINESS_STATE.bulkOrders) ops.push({ path: `shops/${SHOP_ID}/bulkOrders/${o.id}`, ref: shopDoc('bulkOrders', o.id), data: sanitizeBulkOrderPayload(o, meta()) });
  for (const c of INITIAL_BUSINESS_STATE.campaigns) ops.push({ path: `shops/${SHOP_ID}/campaigns/${c.id}`, ref: shopDoc('campaigns', c.id), data: sanitizeCampaignPayload(c, meta()) });
  for (const e of INITIAL_BUSINESS_STATE.expenses) ops.push({ path: `shops/${SHOP_ID}/expenses/${e.id}`, ref: shopDoc('expenses', e.id), data: sanitizeExpensePayload(e, safeOwnerUid, meta()) });
  for (const cust of INITIAL_BUSINESS_STATE.customers) ops.push({ path: `shops/${SHOP_ID}/customers/${cust.id}`, ref: shopDoc('customers', cust.id), data: sanitizeCustomerPayload(cust, meta()) });
  for (const sc of INITIAL_BUSINESS_STATE.shiftClosings) ops.push({ path: `shops/${SHOP_ID}/shiftClosings/${sc.id}`, ref: shopDoc('shiftClosings', sc.id), data: sanitizeShiftClosingPayload(sc, safeOwnerUid, meta()) });

  await commitInChunks(ops);
}

// ============================================================================
// Owner Staff & Role Management (Owner · Cashier · Halwai)
// ============================================================================
export async function listStaffMembers(): Promise<StaffMember[]> {
  try {
    const snap = await getDocs(collection(db, 'staff'));
    const list: StaffMember[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      let email: string | undefined;
      let phone: string | undefined;
      try {
        const privSnap = await getDoc(doc(db, 'staff', d.id, 'private', 'profile'));
        if (privSnap.exists()) {
          const p = privSnap.data();
          email = typeof p.email === 'string' ? p.email : undefined;
          phone = typeof p.phone === 'string' ? p.phone : undefined;
        }
      } catch {
        // ignore missing private doc
      }
      list.push({
        uid: d.id,
        displayName: String(data.displayName ?? 'Staff'),
        role: (data.role as StaffRole) ?? 'cashier',
        branchId: (data.branchId as StaffBranchScope) ?? 'MAIN',
        active: Boolean(data.active),
        email,
        phone,
      });
    }
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'staff');
  }
}

async function syncAuthorizedUidsAcrossShop(ownerUid: string, activeUids: string[]): Promise<void> {
  const normalized = normalizeAuthorizedUids(activeUids, ownerUid);
  try {
    await updateDoc(doc(db, 'shops', SHOP_ID), {
      authorizedUids: normalized,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}`);
  }

  const mutableSubs = [
    'branches',
    'rawMaterials',
    'suppliers',
    'products',
    'recipes',
    'batches',
    'transfers',
    'bulkOrders',
    'campaigns',
    'customers',
  ];

  for (const sub of mutableSubs) {
    try {
      const snap = await getDocs(shopCollection(sub));
      if (snap.empty) continue;
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          authorizedUids: normalized,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/${sub}`);
    }
  }
}

export async function upsertStaffMember(
  ownerUid: string,
  member: StaffMember
): Promise<StaffMember[]> {
  const targetUid = sanitizeId(member.uid, 128);
  const staffRef = doc(db, 'staff', targetUid);
  const privRef = doc(db, 'staff', targetUid, 'private', 'profile');

  try {
    const existingSnap = await getDoc(staffRef);
    const authList = normalizeAuthorizedUids([ownerUid, targetUid], ownerUid);
    if (existingSnap.exists()) {
      await updateDoc(staffRef, {
        displayName: clampString(member.displayName, 100, 'Staff Member'),
        role: member.role,
        branchId: member.branchId,
        active: Boolean(member.active),
        authorizedUids: authList,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(staffRef, {
        uid: targetUid,
        displayName: clampString(member.displayName, 100, 'Staff Member'),
        role: member.role,
        branchId: member.branchId,
        active: Boolean(member.active),
        authorizedUids: authList,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (member.email?.trim()) {
      const privSnap = await getDoc(privRef);
      if (privSnap.exists()) {
        await updateDoc(
          privRef,
          stripUndefined({
            email: clampString(member.email, 160),
            phone: member.phone ? clampString(member.phone, 32) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        await setDoc(
          privRef,
          stripUndefined({
            uid: targetUid,
            email: clampString(member.email, 160),
            phone: member.phone ? clampString(member.phone, 32) : undefined,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    const updatedList = await listStaffMembers();
    const activeUids = updatedList.filter((m) => m.active).map((m) => m.uid);
    await syncAuthorizedUidsAcrossShop(ownerUid, activeUids);
    return updatedList;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staff/${targetUid}`);
  }
}

export async function removeStaffMember(
  ownerUid: string,
  targetUid: string
): Promise<StaffMember[]> {
  const safeUid = sanitizeId(targetUid, 128);
  try {
    await deleteDoc(doc(db, 'staff', safeUid, 'private', 'profile')).catch(() => {});
    await deleteDoc(doc(db, 'staff', safeUid));
    const updatedList = await listStaffMembers();
    const activeUids = updatedList.filter((m) => m.active).map((m) => m.uid);
    await syncAuthorizedUidsAcrossShop(ownerUid, activeUids);
    return updatedList;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `staff/${safeUid}`);
  }
}
