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
import { getTodayIsoDate } from '../engine/dateUtils';
import {
  clampString,
  deserializeBranchTransfer,
  emailToInviteId,
  normalizeAuthorizedUids,
  normalizeInviteEmail,
  sanitizeBranchPayload,
  sanitizeBranchTransferPayload,
  sanitizeBulkOrderPayload,
  sanitizeCampaignPayload,
  sanitizeCustomerPayload,
  sanitizeExpensePayload,
  sanitizeGwalaPayload,
  sanitizeGwalaPayoutPayload,
  sanitizeId,
  sanitizeLedgerEntryPayload,
  sanitizeMilkDeliveryPayload,
  sanitizeProductPayload,
  sanitizeProductionBatchPayload,
  sanitizeRawMaterialPayload,
  sanitizeRecipePayload,
  sanitizeSalesInvoicePayload,
  sanitizeShiftClosingPayload,
  sanitizeStaffInvitePayload,
  sanitizeStorefrontOrderPayload,
  sanitizeSupplierPayload,
  sanitizeUdhaarTransactionPayload,
  stripUndefined,
  type StaffBranchScope,
  type StaffMember,
  type StaffRole,
} from '../engine/firestoreValidation';
import type { PublicCatalogSnapshot } from '../engine/publicCatalog';
import { isValidRazorpayUrl } from '../engine/publicCatalog';
import { buildInitialBusinessState, INITIAL_BUSINESS_STATE } from '../engine/seedData';
import type { GoLiveClearOptions } from '../engine/shopSetup';
import type {
  Branch,
  BranchTransfer,
  BulkOrder,
  BusinessState,
  CustomerProfile,
  ExpenseRecord,
  GwalaPayoutEntry,
  GwalaProfile,
  MarketingCampaign,
  MilkDeliveryEntry,
  Product,
  ProductionBatch,
  RawMaterial,
  Recipe,
  SalesInvoice,
  ShiftClosingRecord,
  StaffInviteRecord,
  StockLedgerEntry,
  StorefrontOrder,
  StorefrontPaymentStatus,
  Supplier,
  TaxScheme,
  UdhaarTransaction,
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

function publicStorefrontDocRef() {
  return doc(db, 'shops', SHOP_ID, 'public', 'storefront');
}

function publicCatalogDocRef() {
  return doc(db, 'shops', SHOP_ID, 'public', 'catalog');
}

const PUBLIC_STOREFRONT_INBOX = 'PUBLIC_STOREFRONT';

async function syncPublicStorefrontConfig(
  ownerUid: string,
  authorizedUids: string[]
): Promise<void> {
  const safeOwner = sanitizeId(ownerUid, 128);
  const normalized = normalizeAuthorizedUids(authorizedUids, safeOwner);
  try {
    await setDoc(publicStorefrontDocRef(), {
      shopId: SHOP_ID,
      ownerUid: safeOwner,
      authorizedUids: normalized,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if caller is non-owner staff; owners automatically keep public routing fresh
  }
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

    // Auto-activate staff invited by email (Cashier, Halwai, or Branch Manager)
    if (user.emailVerified && user.email) {
      const cleanEmail = normalizeInviteEmail(user.email);
      const inviteId = emailToInviteId(cleanEmail);
      const inviteRef = doc(db, 'shops', SHOP_ID, 'invites', inviteId);
      try {
        const inviteSnap = await getDoc(inviteRef);
        if (inviteSnap.exists()) {
          const inv = inviteSnap.data();
          if (
            inv.status === 'PENDING' &&
            String(inv.email || '').toLowerCase() === cleanEmail &&
            ['branch_manager', 'cashier', 'halwai'].includes(String(inv.role))
          ) {
            const assignedRole = inv.role as StaffRole;
            const assignedBranch = (inv.branchId as StaffBranchScope) || 'MAIN';
            const displayName = clampString(
              String(inv.displayName || user.displayName || cleanEmail.split('@')[0]),
              100,
              'Staff'
            );
            const ownerUid = typeof inv.ownerUid === 'string' && inv.ownerUid ? inv.ownerUid : uid;
            await setDoc(staffRef, {
              uid,
              displayName,
              role: assignedRole,
              branchId: assignedBranch,
              active: true,
              inviteId,
              authorizedUids: normalizeAuthorizedUids([ownerUid, uid], ownerUid),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await setDoc(
              privateRef,
              stripUndefined({
                uid,
                email: cleanEmail,
                phone: typeof inv.phone === 'string' ? clampString(inv.phone, 32) : undefined,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
            await updateDoc(inviteRef, {
              status: 'ACTIVE',
              acceptedUid: uid,
              updatedAt: serverTimestamp(),
            });
            return {
              uid,
              displayName,
              role: assignedRole,
              branchId: assignedBranch,
              active: true,
              email: cleanEmail,
              phone: typeof inv.phone === 'string' ? inv.phone : undefined,
            };
          }
        }
      } catch {
        // No invite exists or not readable; fall through safely to awaiting activation
      }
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
    const normalizedUids = normalizeAuthorizedUids(existingMeta.authorizedUids, existingMeta.ownerUid);
    await syncPublicStorefrontConfig(existingMeta.ownerUid, normalizedUids);
    return {
      ownerUid: existingMeta.ownerUid,
      authorizedUids: normalizedUids,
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
      firmName: seedState.firmName ?? 'Nandini Delhi Sweets',
      shopGstin: seedState.shopGstin ?? '22AABCN4821D1Z5',
      fssaiNo: seedState.fssaiNo ?? '10524014000892',
      upiVpa: seedState.upiVpa ?? 'nandinidelhisweets@icici',
      shopPhone: seedState.shopPhone ?? '+91 98261 00450',
      shopAddress: seedState.shopAddress ?? 'Jaistambh Chowk, Raipur, Chhattisgarh',
      invoicePrefix: seedState.invoicePrefix ?? 'NDS',
      nextInvoiceNumber: seedState.nextInvoiceNumber ?? 409,
      isLiveMode: Boolean(seedState.isLiveMode),
      taxScheme: seedState.taxScheme ?? 'REGULAR_5_PCT',
      compositionTaxRatePct: seedState.compositionTaxRatePct ?? 1,
      todayDate: getTodayIsoDate(),
      ownerUid: safeOwnerUid,
      authorizedUids: [safeOwnerUid],
      seeded: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${SHOP_ID}`);
  }
  await syncPublicStorefrontConfig(safeOwnerUid, [safeOwnerUid]);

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
  for (const udh of seedState.udhaarLedger) {
    ops.push({ path: `shops/${SHOP_ID}/udhaarLedger/${udh.id}`, ref: shopDoc('udhaarLedger', udh.id), data: sanitizeUdhaarTransactionPayload(udh, safeOwnerUid, meta()) });
  }
  for (const gw of seedState.gwalas) {
    ops.push({ path: `shops/${SHOP_ID}/gwalas/${gw.id}`, ref: shopDoc('gwalas', gw.id), data: sanitizeGwalaPayload(gw, meta()) });
  }
  for (const mlk of seedState.milkRegister) {
    ops.push({ path: `shops/${SHOP_ID}/milkRegister/${mlk.id}`, ref: shopDoc('milkRegister', mlk.id), data: sanitizeMilkDeliveryPayload(mlk, safeOwnerUid, meta()) });
  }
  for (const gpay of seedState.gwalaPayouts) {
    ops.push({ path: `shops/${SHOP_ID}/gwalaPayouts/${gpay.id}`, ref: shopDoc('gwalaPayouts', gpay.id), data: sanitizeGwalaPayoutPayload(gpay, safeOwnerUid, meta()) });
  }
  for (const ord of seedState.storefrontOrders) {
    ops.push({ path: `shops/${SHOP_ID}/storefrontOrders/${ord.id}`, ref: shopDoc('storefrontOrders', ord.id), data: sanitizeStorefrontOrderPayload(ord, meta()) });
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

  // Root doc for taxScheme & shop metadata (always keep todayDate anchored to live system clock!)
  const shopUnsub = onSnapshot(
    doc(db, 'shops', SHOP_ID),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        const updates: Partial<BusinessState> = {
          todayDate: getTodayIsoDate(),
        };
        if (d.taxScheme === 'REGULAR_5_PCT' || d.taxScheme === 'COMPOSITION_SCHEME') {
          updates.taxScheme = d.taxScheme;
        }
        if (typeof d.compositionTaxRatePct === 'number') {
          updates.compositionTaxRatePct = d.compositionTaxRatePct;
        }
        if (typeof d.firmName === 'string') {
          updates.firmName = d.firmName;
        }
        if (typeof d.shopGstin === 'string') {
          updates.shopGstin = d.shopGstin;
        }
        if (typeof d.fssaiNo === 'string') {
          updates.fssaiNo = d.fssaiNo;
        }
        if (typeof d.upiVpa === 'string') {
          updates.upiVpa = d.upiVpa;
        }
        if (typeof d.razorpayPaymentLink === 'string') {
          updates.razorpayPaymentLink = d.razorpayPaymentLink;
        }
        if (typeof d.advanceMinOrderINR === 'number' && Number.isFinite(d.advanceMinOrderINR)) {
          updates.advanceMinOrderINR = d.advanceMinOrderINR;
        }
        if (typeof d.defaultAdvancePct === 'number' && Number.isFinite(d.defaultAdvancePct)) {
          updates.defaultAdvancePct = d.defaultAdvancePct;
        }
        if (typeof d.catalogPublishedAt === 'string') {
          updates.catalogPublishedAt = d.catalogPublishedAt;
        }
        if (typeof d.shopPhone === 'string') {
          updates.shopPhone = d.shopPhone;
        }
        if (typeof d.shopAddress === 'string') {
          updates.shopAddress = d.shopAddress;
        }
        if (typeof d.invoicePrefix === 'string') {
          updates.invoicePrefix = d.invoicePrefix;
        }
        if (typeof d.nextInvoiceNumber === 'number' && Number.isFinite(d.nextInvoiceNumber)) {
          updates.nextInvoiceNumber = d.nextInvoiceNumber;
        }
        if (typeof d.isLiveMode === 'boolean') {
          updates.isLiveMode = d.isLiveMode;
        }
        onUpdate(updates);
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
  listen<GwalaProfile>('gwalas', 'gwalas', (d) => d as unknown as GwalaProfile, (a, b) => a.name.localeCompare(b.name));
  listen<MilkDeliveryEntry>('milkRegister', 'milkRegister', (d) => d as unknown as MilkDeliveryEntry, (a, b) => b.date.localeCompare(a.date));

  if (role === 'owner' || role === 'branch_manager' || role === 'cashier') {
    listen<SalesInvoice>('sales', 'sales', (d) => d as unknown as SalesInvoice, (a, b) => b.timestamp.localeCompare(a.timestamp));
    listen<CustomerProfile>('customers', 'customers', (d) => d as unknown as CustomerProfile, (a, b) => b.lifetimeSpendINR - a.lifetimeSpendINR);
    listen<ShiftClosingRecord>('shiftClosings', 'shiftClosings', (d) => d as unknown as ShiftClosingRecord, (a, b) => b.closedAt.localeCompare(a.closedAt));
    listen<UdhaarTransaction>('udhaarLedger', 'udhaarLedger', (d) => d as unknown as UdhaarTransaction, (a, b) => b.timestamp.localeCompare(a.timestamp));
    listen<StorefrontOrder>(
      'storefrontOrders',
      'storefrontOrders',
      (d) => ({
        ...(d as unknown as StorefrontOrder),
        createdAt: typeof d.createdAtLabel === 'string' ? d.createdAtLabel : String(d.createdAt ?? ''),
      }),
      (a, b) => b.createdAt.localeCompare(a.createdAt)
    );
  }

  if (role === 'owner') {
    listen<ExpenseRecord>('expenses', 'expenses', (d) => d as unknown as ExpenseRecord, (a, b) => b.date.localeCompare(a.date));
    listen<GwalaPayoutEntry>('gwalaPayouts', 'gwalaPayouts', (d) => d as unknown as GwalaPayoutEntry, (a, b) => b.date.localeCompare(a.date));
    listen<StaffInviteRecord>('invites', 'staffDirectory', (d) => d as unknown as StaffInviteRecord, (a, b) => b.invitedAt.localeCompare(a.invitedAt));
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
  ledgerEntries: StockLedgerEntry[],
  udhaarEntry?: UdhaarTransaction,
  nextInvoiceNumber?: number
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
  if (udhaarEntry) {
    batch.set(
      shopDoc('udhaarLedger', udhaarEntry.id),
      sanitizeUdhaarTransactionPayload(udhaarEntry, ctx.actorUid, meta)
    );
  }
  if (typeof nextInvoiceNumber === 'number' && nextInvoiceNumber >= 1) {
    batch.update(doc(db, 'shops', SHOP_ID), {
      nextInvoiceNumber: Math.floor(nextInvoiceNumber),
      updatedAt: serverTimestamp(),
    });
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

export async function cloudAddBranch(ctx: ShopAuthContext, branch: Branch): Promise<void> {
  const path = `shops/${SHOP_ID}/branches/${branch.id}`;
  try {
    await setDoc(shopDoc('branches', branch.id), sanitizeBranchPayload(branch, makeCreateMeta(ctx)));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateTaxScheme(
  taxScheme: TaxScheme,
  compositionTaxRatePct: number
): Promise<void> {
  const path = `shops/${SHOP_ID}`;
  try {
    await updateDoc(doc(db, 'shops', SHOP_ID), {
      taxScheme,
      compositionTaxRatePct,
      todayDate: getTodayIsoDate(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudRecordUdhaarTransaction(
  ctx: ShopAuthContext,
  tx: UdhaarTransaction
): Promise<void> {
  const path = `shops/${SHOP_ID}/udhaarLedger/${tx.id}`;
  try {
    await setDoc(
      shopDoc('udhaarLedger', tx.id),
      sanitizeUdhaarTransactionPayload(tx, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudAddGwala(ctx: ShopAuthContext, gwala: GwalaProfile): Promise<void> {
  const path = `shops/${SHOP_ID}/gwalas/${gwala.id}`;
  try {
    await setDoc(shopDoc('gwalas', gwala.id), sanitizeGwalaPayload(gwala, makeCreateMeta(ctx)));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudRecordMilkDelivery(
  ctx: ShopAuthContext,
  entry: MilkDeliveryEntry,
  ledgerEntry: StockLedgerEntry
): Promise<void> {
  const batch = writeBatch(db);
  const meta = makeCreateMeta(ctx);
  batch.set(
    shopDoc('milkRegister', entry.id),
    sanitizeMilkDeliveryPayload(entry, ctx.actorUid, meta)
  );
  batch.set(
    shopDoc('ledger', ledgerEntry.id),
    sanitizeLedgerEntryPayload(ledgerEntry, ctx.actorUid, meta)
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/milkRegister/${entry.id}`);
  }
}

export async function cloudRecordGwalaPayout(
  ctx: ShopAuthContext,
  payout: GwalaPayoutEntry
): Promise<void> {
  const path = `shops/${SHOP_ID}/gwalaPayouts/${payout.id}`;
  try {
    await setDoc(
      shopDoc('gwalaPayouts', payout.id),
      sanitizeGwalaPayoutPayload(payout, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudSubmitStorefrontOrder(
  order: StorefrontOrder,
  ctx?: ShopAuthContext | null
): Promise<void> {
  const path = `shops/${SHOP_ID}/storefrontOrders/${order.id}`;
  try {
    let payload: Record<string, unknown>;
    if (ctx) {
      payload = sanitizeStorefrontOrderPayload(order, makeCreateMeta(ctx));
    } else {
      let ownerUid = PUBLIC_STOREFRONT_INBOX;
      let authorizedUids: string[] = [PUBLIC_STOREFRONT_INBOX];
      try {
        const pubSnap = await getDoc(publicStorefrontDocRef());
        if (pubSnap.exists()) {
          const pubData = pubSnap.data();
          if (
            typeof pubData.ownerUid === 'string' &&
            pubData.ownerUid.trim().length > 0 &&
            Array.isArray(pubData.authorizedUids) &&
            pubData.authorizedUids.length > 0
          ) {
            ownerUid = sanitizeId(pubData.ownerUid, 128);
            authorizedUids = normalizeAuthorizedUids(
              pubData.authorizedUids.filter((u): u is string => typeof u === 'string'),
              ownerUid
            );
          }
        }
      } catch {
        // Fall back to verified PUBLIC_STOREFRONT inbox when public routing doc is not yet initialized
      }
      payload = sanitizeStorefrontOrderPayload(order, {
        ownerUid,
        authorizedUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await setDoc(shopDoc('storefrontOrders', order.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateStorefrontOrderStatus(
  orderId: string,
  status: StorefrontOrder['status']
): Promise<void> {
  const path = `shops/${SHOP_ID}/storefrontOrders/${orderId}`;
  try {
    await updateDoc(shopDoc('storefrontOrders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudUpdateStorefrontOrderPaymentStatus(
  orderId: string,
  paymentStatus: StorefrontPaymentStatus,
  paymentUtr?: string
): Promise<void> {
  const path = `shops/${SHOP_ID}/storefrontOrders/${orderId}`;
  try {
    await updateDoc(
      shopDoc('storefrontOrders', orderId),
      stripUndefined({
        paymentStatus,
        paymentUtr: paymentUtr !== undefined ? clampString(paymentUtr, 64) : undefined,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudPublishPublicCatalog(
  snapshot: PublicCatalogSnapshot
): Promise<void> {
  const path = `shops/${SHOP_ID}/public/catalog`;
  const cleanLink = (snapshot.razorpayPaymentLink ?? '').trim();
  const payload = stripUndefined({
    shopId: SHOP_ID,
    firmName: clampString(snapshot.firmName, 120, 'Nandini Delhi Sweets'),
    shopAddress: clampString(snapshot.shopAddress, 240),
    shopPhone: clampString(snapshot.shopPhone, 32),
    shopGstin: clampString(snapshot.shopGstin, 24),
    upiVpa: clampString(snapshot.upiVpa, 100),
    razorpayPaymentLink:
      cleanLink && isValidRazorpayUrl(cleanLink) ? clampString(cleanLink, 240) : undefined,
    advanceMinOrderINR: Math.max(0, Math.min(1000000, Math.round(snapshot.advanceMinOrderINR || 0))),
    defaultAdvancePct: Math.max(10, Math.min(100, Math.round(snapshot.defaultAdvancePct || 25))),
    taxScheme: snapshot.taxScheme,
    compositionTaxRatePct: Math.max(0, Math.min(10, Number(snapshot.compositionTaxRatePct) || 0)),
    todayDate: clampString(snapshot.todayDate, 16, getTodayIsoDate()),
    publishedAt: clampString(snapshot.publishedAt, 40, new Date().toISOString()),
    branches: snapshot.branches.slice(0, 20),
    products: snapshot.products.slice(0, 80),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(publicCatalogDocRef(), payload);
    await updateDoc(doc(db, 'shops', SHOP_ID), {
      catalogPublishedAt: payload.publishedAt,
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Non-fatal if caller is non-owner staff whose shop root update is restricted
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeToPublicCatalog(
  onUpdate: (snapshot: PublicCatalogSnapshot | null) => void
): Unsubscribe {
  return onSnapshot(
    publicCatalogDocRef(),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const d = snap.data();
      if (!Array.isArray(d.products) || !Array.isArray(d.branches)) {
        onUpdate(null);
        return;
      }
      onUpdate({
        shopId: typeof d.shopId === 'string' ? d.shopId : SHOP_ID,
        firmName: typeof d.firmName === 'string' ? d.firmName : 'Nandini Delhi Sweets',
        shopAddress: typeof d.shopAddress === 'string' ? d.shopAddress : '',
        shopPhone: typeof d.shopPhone === 'string' ? d.shopPhone : '',
        shopGstin: typeof d.shopGstin === 'string' ? d.shopGstin : '',
        upiVpa: typeof d.upiVpa === 'string' ? d.upiVpa : '',
        razorpayPaymentLink:
          typeof d.razorpayPaymentLink === 'string' ? d.razorpayPaymentLink : undefined,
        advanceMinOrderINR:
          typeof d.advanceMinOrderINR === 'number' ? d.advanceMinOrderINR : 1500,
        defaultAdvancePct:
          typeof d.defaultAdvancePct === 'number' ? d.defaultAdvancePct : 25,
        taxScheme:
          d.taxScheme === 'COMPOSITION_SCHEME' ? 'COMPOSITION_SCHEME' : 'REGULAR_5_PCT',
        compositionTaxRatePct:
          typeof d.compositionTaxRatePct === 'number' ? d.compositionTaxRatePct : 1,
        todayDate: typeof d.todayDate === 'string' ? d.todayDate : getTodayIsoDate(),
        publishedAt: typeof d.publishedAt === 'string' ? d.publishedAt : '',
        branches: d.branches as PublicCatalogSnapshot['branches'],
        products: d.products as PublicCatalogSnapshot['products'],
      });
    },
    () => {
      // Unauthenticated fallback: keep bundled/local catalog cleanly when offline or not yet published
      onUpdate(null);
    }
  );
}

export async function cloudResetShopToSeed(ownerUid: string): Promise<void> {
  const freshSeed = buildInitialBusinessState(getTodayIsoDate());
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
    'udhaarLedger',
    'gwalas',
    'milkRegister',
    'gwalaPayouts',
    'storefrontOrders',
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

  const safeOwnerUid = sanitizeId(ownerUid, 128);
  const metaSnap = await getShopWorkspaceMeta();
  const authorizedUids = normalizeAuthorizedUids(metaSnap.authorizedUids, safeOwnerUid);
  const ctx: ShopAuthContext = { ownerUid: safeOwnerUid, authorizedUids, actorUid: safeOwnerUid };

  const ops: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  const meta = () => makeCreateMeta(ctx);
  for (const b of freshSeed.branches) ops.push({ path: `shops/${SHOP_ID}/branches/${b.id}`, ref: shopDoc('branches', b.id), data: sanitizeBranchPayload(b, meta()) });
  for (const rm of freshSeed.rawMaterials) ops.push({ path: `shops/${SHOP_ID}/rawMaterials/${rm.id}`, ref: shopDoc('rawMaterials', rm.id), data: sanitizeRawMaterialPayload(rm, meta()) });
  for (const sup of freshSeed.suppliers) ops.push({ path: `shops/${SHOP_ID}/suppliers/${sup.id}`, ref: shopDoc('suppliers', sup.id), data: sanitizeSupplierPayload(sup, meta()) });
  for (const p of freshSeed.products) ops.push({ path: `shops/${SHOP_ID}/products/${p.id}`, ref: shopDoc('products', p.id), data: sanitizeProductPayload(p, meta()) });
  for (const r of freshSeed.recipes) ops.push({ path: `shops/${SHOP_ID}/recipes/${r.id}`, ref: shopDoc('recipes', r.id), data: sanitizeRecipePayload(r, meta()) });
  for (const l of freshSeed.ledger) ops.push({ path: `shops/${SHOP_ID}/ledger/${l.id}`, ref: shopDoc('ledger', l.id), data: sanitizeLedgerEntryPayload(l, safeOwnerUid, meta()) });
  for (const b of freshSeed.batches) ops.push({ path: `shops/${SHOP_ID}/batches/${b.id}`, ref: shopDoc('batches', b.id), data: sanitizeProductionBatchPayload(b, safeOwnerUid, meta()) });
  for (const t of freshSeed.transfers) ops.push({ path: `shops/${SHOP_ID}/transfers/${t.id}`, ref: shopDoc('transfers', t.id), data: sanitizeBranchTransferPayload(t, safeOwnerUid, meta()) });
  for (const s of freshSeed.sales) ops.push({ path: `shops/${SHOP_ID}/sales/${s.id}`, ref: shopDoc('sales', s.id), data: sanitizeSalesInvoicePayload(s, safeOwnerUid, meta()) });
  for (const o of freshSeed.bulkOrders) ops.push({ path: `shops/${SHOP_ID}/bulkOrders/${o.id}`, ref: shopDoc('bulkOrders', o.id), data: sanitizeBulkOrderPayload(o, meta()) });
  for (const c of freshSeed.campaigns) ops.push({ path: `shops/${SHOP_ID}/campaigns/${c.id}`, ref: shopDoc('campaigns', c.id), data: sanitizeCampaignPayload(c, meta()) });
  for (const e of freshSeed.expenses) ops.push({ path: `shops/${SHOP_ID}/expenses/${e.id}`, ref: shopDoc('expenses', e.id), data: sanitizeExpensePayload(e, safeOwnerUid, meta()) });
  for (const cust of freshSeed.customers) ops.push({ path: `shops/${SHOP_ID}/customers/${cust.id}`, ref: shopDoc('customers', cust.id), data: sanitizeCustomerPayload(cust, meta()) });
  for (const sc of freshSeed.shiftClosings) ops.push({ path: `shops/${SHOP_ID}/shiftClosings/${sc.id}`, ref: shopDoc('shiftClosings', sc.id), data: sanitizeShiftClosingPayload(sc, safeOwnerUid, meta()) });
  for (const udh of freshSeed.udhaarLedger) ops.push({ path: `shops/${SHOP_ID}/udhaarLedger/${udh.id}`, ref: shopDoc('udhaarLedger', udh.id), data: sanitizeUdhaarTransactionPayload(udh, safeOwnerUid, meta()) });
  for (const gw of freshSeed.gwalas) ops.push({ path: `shops/${SHOP_ID}/gwalas/${gw.id}`, ref: shopDoc('gwalas', gw.id), data: sanitizeGwalaPayload(gw, meta()) });
  for (const mlk of freshSeed.milkRegister) ops.push({ path: `shops/${SHOP_ID}/milkRegister/${mlk.id}`, ref: shopDoc('milkRegister', mlk.id), data: sanitizeMilkDeliveryPayload(mlk, safeOwnerUid, meta()) });
  for (const gpay of freshSeed.gwalaPayouts) ops.push({ path: `shops/${SHOP_ID}/gwalaPayouts/${gpay.id}`, ref: shopDoc('gwalaPayouts', gpay.id), data: sanitizeGwalaPayoutPayload(gpay, safeOwnerUid, meta()) });
  for (const ord of freshSeed.storefrontOrders) ops.push({ path: `shops/${SHOP_ID}/storefrontOrders/${ord.id}`, ref: shopDoc('storefrontOrders', ord.id), data: sanitizeStorefrontOrderPayload(ord, meta()) });

  await commitInChunks(ops);

  try {
    await updateDoc(doc(db, 'shops', SHOP_ID), {
      firmName: freshSeed.firmName ?? 'Nandini Delhi Sweets',
      shopGstin: freshSeed.shopGstin ?? '22AABCN4821D1Z5',
      fssaiNo: freshSeed.fssaiNo ?? '10524014000892',
      upiVpa: freshSeed.upiVpa ?? 'nandinidelhisweets@icici',
      shopPhone: freshSeed.shopPhone ?? '+91 98261 00450',
      shopAddress: freshSeed.shopAddress ?? 'Jaistambh Chowk, Raipur, Chhattisgarh',
      invoicePrefix: freshSeed.invoicePrefix ?? 'NDS',
      nextInvoiceNumber: freshSeed.nextInvoiceNumber ?? 409,
      isLiveMode: false,
      taxScheme: freshSeed.taxScheme,
      compositionTaxRatePct: freshSeed.compositionTaxRatePct,
      todayDate: freshSeed.todayDate,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}`);
  }
}

// ============================================================================
// Real-Shop Go-Live Setup & Master Data CRUD Operations
// ============================================================================
export interface ShopProfileUpdatePayload {
  firmName: string;
  shopGstin: string;
  fssaiNo: string;
  upiVpa: string;
  razorpayPaymentLink?: string;
  advanceMinOrderINR?: number;
  defaultAdvancePct?: number;
  shopPhone: string;
  shopAddress: string;
  taxScheme: TaxScheme;
  compositionTaxRatePct: number;
  invoicePrefix: string;
  nextInvoiceNumber: number;
}

export async function cloudUpdateShopProfile(patch: ShopProfileUpdatePayload): Promise<void> {
  const cleanLink = (patch.razorpayPaymentLink ?? '').trim();
  try {
    await updateDoc(
      doc(db, 'shops', SHOP_ID),
      stripUndefined({
        firmName: clampString(patch.firmName, 120, 'Sweet Shop'),
        shopGstin: clampString(patch.shopGstin, 24),
        fssaiNo: clampString(patch.fssaiNo, 24),
        upiVpa: clampString(patch.upiVpa, 100),
        razorpayPaymentLink:
          cleanLink && isValidRazorpayUrl(cleanLink) ? clampString(cleanLink, 240) : '',
        advanceMinOrderINR:
          patch.advanceMinOrderINR !== undefined
            ? Math.max(0, Math.min(1000000, Math.round(patch.advanceMinOrderINR)))
            : undefined,
        defaultAdvancePct:
          patch.defaultAdvancePct !== undefined
            ? Math.max(10, Math.min(100, Math.round(patch.defaultAdvancePct)))
            : undefined,
        shopPhone: clampString(patch.shopPhone, 32),
        shopAddress: clampString(patch.shopAddress, 240),
        taxScheme: patch.taxScheme,
        compositionTaxRatePct: Number.isFinite(patch.compositionTaxRatePct)
          ? Math.max(0, Math.min(10, patch.compositionTaxRatePct))
          : 1,
        invoicePrefix: clampString(patch.invoicePrefix, 16, 'INV'),
        nextInvoiceNumber: Math.max(1, Math.floor(patch.nextInvoiceNumber || 1)),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}`);
  }
}

export async function cloudUpdateBranch(branch: Branch): Promise<void> {
  try {
    await updateDoc(shopDoc('branches', branch.id), {
      code: clampString(branch.code, 24, branch.id),
      name: clampString(branch.name, 100, 'Branch'),
      location: clampString(branch.location, 140, 'Main Market'),
      type: branch.type,
      manager: clampString(branch.manager, 80, 'Manager'),
      dailyOverheadINR: Math.max(0, Math.round(branch.dailyOverheadINR || 0)),
      monthlyRentINR: Math.max(0, Math.round(branch.monthlyRentINR || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/branches/${branch.id}`);
  }
}

export async function cloudDeleteBranch(branchId: string): Promise<void> {
  try {
    await deleteDoc(shopDoc('branches', branchId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/branches/${branchId}`);
  }
}

export async function cloudUpdateProduct(product: Product): Promise<void> {
  try {
    await updateDoc(
      shopDoc('products', product.id),
      stripUndefined({
        sku: clampString(product.sku, 40, product.id),
        name: clampString(product.name, 100, 'Sweet'),
        hindiName: product.hindiName ? clampString(product.hindiName, 100) : undefined,
        category: product.category,
        sellingPricePerKg: Math.max(1, Math.round(product.sellingPricePerKg)),
        pricePerPieceINR:
          typeof product.pricePerPieceINR === 'number' && product.pricePerPieceINR > 0
            ? Math.round(product.pricePerPieceINR)
            : undefined,
        piecesPerKg:
          typeof product.piecesPerKg === 'number' && product.piecesPerKg > 0
            ? Math.round(product.piecesPerKg)
            : undefined,
        defaultSaleUnit: product.defaultSaleUnit,
        shelfLifeDays: Math.max(1, Math.round(product.shelfLifeDays)),
        storageType: product.storageType,
        description: clampString(product.description, 320, product.name),
        isChhattisgarhi: Boolean(product.isChhattisgarhi),
        isFeatured: Boolean(product.isFeatured),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/products/${product.id}`);
  }
}

export async function cloudDeleteProduct(productId: string, recipeId?: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(shopDoc('products', productId));
    if (recipeId) {
      batch.delete(shopDoc('recipes', recipeId));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/products/${productId}`);
  }
}

export async function cloudAddRawMaterial(ctx: ShopAuthContext, rm: RawMaterial): Promise<void> {
  try {
    await setDoc(shopDoc('rawMaterials', rm.id), sanitizeRawMaterialPayload(rm, makeCreateMeta(ctx)));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${SHOP_ID}/rawMaterials/${rm.id}`);
  }
}

export async function cloudUpdateRawMaterial(rm: RawMaterial): Promise<void> {
  try {
    await updateDoc(shopDoc('rawMaterials', rm.id), {
      sku: clampString(rm.sku, 40, rm.id),
      name: clampString(rm.name, 100, 'Raw Material'),
      category: rm.category,
      unit: rm.unit,
      costPerUnitINR: Math.max(0, Number(rm.costPerUnitINR) || 0),
      reorderLevel: Math.max(0, Number(rm.reorderLevel) || 0),
      safetyBuffer: Math.max(0, Number(rm.safetyBuffer) || 0),
      preferredSupplierId: clampString(rm.preferredSupplierId, 64, 'sup-1'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/rawMaterials/${rm.id}`);
  }
}

export async function cloudDeleteRawMaterial(rmId: string): Promise<void> {
  try {
    await deleteDoc(shopDoc('rawMaterials', rmId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/rawMaterials/${rmId}`);
  }
}

export async function cloudAddSupplier(ctx: ShopAuthContext, sup: Supplier): Promise<void> {
  try {
    await setDoc(shopDoc('suppliers', sup.id), sanitizeSupplierPayload(sup, makeCreateMeta(ctx)));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${SHOP_ID}/suppliers/${sup.id}`);
  }
}

export async function cloudUpdateSupplier(sup: Supplier): Promise<void> {
  try {
    await updateDoc(shopDoc('suppliers', sup.id), {
      name: clampString(sup.name, 120, 'Supplier'),
      city: clampString(sup.city, 80, 'Raipur'),
      category: clampString(sup.category, 80, 'General'),
      phone: clampString(sup.phone, 32),
      onTimeRatePct: Math.max(0, Math.min(100, Math.round(sup.onTimeRatePct))),
      qualityScorePct: Math.max(0, Math.min(100, Math.round(sup.qualityScorePct))),
      paymentTerms: clampString(sup.paymentTerms, 64, '7 Days'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/suppliers/${sup.id}`);
  }
}

export async function cloudDeleteSupplier(supId: string): Promise<void> {
  try {
    await deleteDoc(shopDoc('suppliers', supId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/suppliers/${supId}`);
  }
}

export async function cloudUpdateGwala(gwala: GwalaProfile): Promise<void> {
  try {
    await updateDoc(shopDoc('gwalas', gwala.id), {
      name: clampString(gwala.name, 100, 'Gwala'),
      phone: clampString(gwala.phone, 32),
      village: clampString(gwala.village, 80, 'Local'),
      milkType: gwala.milkType,
      ratePerLitreINR: Math.max(1, Math.round(gwala.ratePerLitreINR)),
      active: Boolean(gwala.active),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}/gwalas/${gwala.id}`);
  }
}

export async function cloudDeleteGwala(gwalaId: string): Promise<void> {
  try {
    await deleteDoc(shopDoc('gwalas', gwalaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/gwalas/${gwalaId}`);
  }
}

export async function cloudRecordOpeningStock(
  ctx: ShopAuthContext,
  entry: StockLedgerEntry
): Promise<void> {
  try {
    await setDoc(
      shopDoc('ledger', entry.id),
      sanitizeLedgerEntryPayload(entry, ctx.actorUid, makeCreateMeta(ctx))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${SHOP_ID}/ledger/${entry.id}`);
  }
}

/**
 * Deletes sample transactional data (and optional master collections) in Firestore
 * to transition the shop workspace into clean Live Shop Mode.
 */
export async function cloudClearSampleData(
  options: GoLiveClearOptions,
  keepPrimaryBranchId?: string
): Promise<void> {
  const transactionalSubs = [
    'ledger',
    'batches',
    'transfers',
    'sales',
    'bulkOrders',
    'campaigns',
    'expenses',
    'customers',
    'shiftClosings',
    'udhaarLedger',
    'milkRegister',
    'gwalaPayouts',
    'storefrontOrders',
  ];

  const masterSubsToClear: string[] = [];
  if (!options.keepCatalogAndRecipes) {
    masterSubsToClear.push('products', 'recipes', 'rawMaterials');
  }
  if (!options.keepSuppliersAndGwalas) {
    masterSubsToClear.push('suppliers', 'gwalas');
  }

  for (const sub of [...transactionalSubs, ...masterSubsToClear]) {
    try {
      const snap = await getDocs(shopCollection(sub));
      if (!snap.empty) {
        for (let i = 0; i < snap.docs.length; i += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/${sub}`);
    }
  }

  if (!options.keepBranches && keepPrimaryBranchId) {
    try {
      const snap = await getDocs(shopCollection('branches'));
      const toDelete = snap.docs.filter((d) => d.id !== keepPrimaryBranchId);
      if (toDelete.length > 0) {
        const batch = writeBatch(db);
        toDelete.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/branches`);
    }
  }

  try {
    await updateDoc(doc(db, 'shops', SHOP_ID), {
      isLiveMode: true,
      nextInvoiceNumber: Math.max(1, Math.floor(options.startingInvoiceNumber || 1)),
      todayDate: getTodayIsoDate(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${SHOP_ID}`);
  }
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
    await syncPublicStorefrontConfig(ownerUid, normalized);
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
    'storefrontOrders',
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

export async function cloudUpsertStaffInvite(
  ctx: ShopAuthContext,
  invite: StaffInviteRecord
): Promise<void> {
  const inviteId = emailToInviteId(invite.email);
  const ref = shopDoc('invites', inviteId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(
        ref,
        stripUndefined({
          displayName: clampString(invite.displayName, 100, 'Staff'),
          role: invite.role,
          branchId: invite.branchId,
          phone: invite.phone ? clampString(invite.phone, 32) : undefined,
          status: invite.status,
          acceptedUid: invite.acceptedUid ? sanitizeId(invite.acceptedUid, 128) : undefined,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(ref, sanitizeStaffInvitePayload(invite, makeCreateMeta(ctx)));
    }

    // If staff member already signed in and claimed this invite, keep their live /staff/{uid} doc synced
    if (invite.acceptedUid) {
      await upsertStaffMember(ctx.ownerUid, {
        uid: invite.acceptedUid,
        displayName: invite.displayName,
        role: invite.role,
        branchId: invite.branchId,
        active: invite.status === 'ACTIVE',
        email: invite.email,
        phone: invite.phone,
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `shops/${SHOP_ID}/invites/${inviteId}`);
  }
}

export async function cloudDeleteStaffInvite(
  ownerUid: string,
  inviteId: string,
  acceptedUid?: string
): Promise<void> {
  const safeId = sanitizeId(inviteId, 128);
  try {
    await deleteDoc(shopDoc('invites', safeId));
    if (acceptedUid) {
      await removeStaffMember(ownerUid, acceptedUid).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `shops/${SHOP_ID}/invites/${safeId}`);
  }
}
