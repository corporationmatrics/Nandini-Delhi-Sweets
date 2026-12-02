import { getTodayIsoDate, shiftIsoDate } from './dateUtils';
import type {
  Branch,
  BranchId,
  BranchTransfer,
  BulkOrder,
  CustomerProfile,
  ExpenseRecord,
  GwalaPayoutEntry,
  GwalaProfile,
  MarketingCampaign,
  MilkDeliveryEntry,
  ModuleId,
  Product,
  ProductionBatch,
  RawMaterial,
  Recipe,
  SalesInvoice,
  ShiftClosingRecord,
  StaffInviteRecord,
  StockLedgerEntry,
  StorefrontOrder,
  Supplier,
  UdhaarTransaction,
} from './types';

export type StaffRole = 'owner' | 'branch_manager' | 'cashier' | 'halwai';
export type StaffBranchScope = 'ALL' | BranchId;

export interface StaffMember {
  uid: string;
  displayName: string;
  role: StaffRole;
  branchId: StaffBranchScope;
  active: boolean;
  email?: string;
  phone?: string;
}

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const MAX_AUTHORIZED_UIDS = 25;

export const ROLE_META: Record<
  StaffRole,
  { label: string; description: string; allowedModules: ModuleId[] }
> = {
  owner: {
    label: 'Owner',
    description: 'Full access to recipes, margins, expenses, staff roles, and all shop branches',
    allowedModules: [
      'overview',
      'pos',
      'recipes',
      'production',
      'raw-materials',
      'finished-goods',
      'transfers',
      'profitability',
      'marketing',
      'finance',
      'intelligence',
      'settings',
    ],
  },
  branch_manager: {
    label: 'Branch Manager',
    description:
      'Runs assigned branch POS, shift Z-reports, Udhaar collections, transfers, production & milk register',
    allowedModules: [
      'overview',
      'pos',
      'recipes',
      'production',
      'raw-materials',
      'finished-goods',
      'transfers',
      'finance',
    ],
  },
  cashier: {
    label: 'Cashier',
    description: 'Counter POS billing, finished stock & expiry checks, and branch transfer receipt',
    allowedModules: ['overview', 'pos', 'finished-goods', 'transfers'],
  },
  halwai: {
    label: 'Halwai',
    description: 'Master recipe viewer, daily production batch logging, raw materials, and dispatch',
    allowedModules: ['overview', 'recipes', 'production', 'raw-materials', 'finished-goods', 'transfers'],
  },
};

export function normalizeInviteEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidInviteEmail(email: string): boolean {
  const clean = normalizeInviteEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 160;
}

export function emailToInviteId(email: string): string {
  const clean = normalizeInviteEmail(email);
  const slug = clean
    .replace(/@/g, '-at-')
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return `inv-${slug || 'staff'}`;
}

export function canRoleAccessModule(role: StaffRole | null, moduleId: ModuleId): boolean {
  if (!role) return true; // Local demo mode exposes all modules
  return ROLE_META[role].allowedModules.includes(moduleId);
}

export function sanitizeId(raw: string, maxLen = 64): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
  return cleaned || `id-${Date.now()}`;
}

export function isValidFirestoreId(id: string, maxLen = 128): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= maxLen && ID_REGEX.test(id);
}

export function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

export function clampNumber(val: unknown, min = -Infinity, max = Infinity): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Math.min(max, Math.max(min, n));
}

export function normalizeAuthorizedUids(uids: string[], ownerUid: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of [ownerUid, ...uids]) {
    const clean = sanitizeId(candidate, 128);
    if (isValidFirestoreId(clean, 128) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= MAX_AUTHORIZED_UIDS) break;
    }
  }
  return out;
}

/**
 * Recursively removes undefined values from plain objects/arrays so Firestore never rejects writes.
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

export interface BaseDocMeta {
  ownerUid: string;
  authorizedUids: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

export function sanitizeBranchPayload(branch: Branch, meta: BaseDocMeta): Record<string, unknown> {
  return stripUndefined({
    id: branch.id,
    code: clampString(branch.code, 24, branch.id),
    name: clampString(branch.name, 100, branch.id),
    location: clampString(branch.location, 140, 'Raipur'),
    type: branch.type,
    manager: clampString(branch.manager, 80, 'Manager'),
    dailyOverheadINR: clampNumber(branch.dailyOverheadINR, 0),
    monthlyRentINR: clampNumber(branch.monthlyRentINR, 0),
    ...meta,
  });
}

export function sanitizeRawMaterialPayload(rm: RawMaterial, meta: BaseDocMeta): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(rm.id, 64),
    sku: clampString(rm.sku, 40, 'SKU'),
    name: clampString(rm.name, 100, 'Raw Material'),
    category: rm.category,
    unit: rm.unit,
    costPerUnitINR: clampNumber(rm.costPerUnitINR, 0),
    reorderLevel: clampNumber(rm.reorderLevel, 0),
    safetyBuffer: clampNumber(rm.safetyBuffer, 0),
    preferredSupplierId: clampString(rm.preferredSupplierId, 64, 'SUP-1'),
    ...meta,
  });
}

export function sanitizeSupplierPayload(sup: Supplier, meta: BaseDocMeta): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(sup.id, 64),
    name: clampString(sup.name, 120, 'Supplier'),
    city: clampString(sup.city, 80, 'Raipur'),
    category: clampString(sup.category, 80, 'General'),
    phone: clampString(sup.phone, 32, '0000000000'),
    onTimeRatePct: clampNumber(sup.onTimeRatePct, 0, 100),
    qualityScorePct: clampNumber(sup.qualityScorePct, 0, 100),
    paymentTerms: clampString(sup.paymentTerms, 64, 'Net 7 Days'),
    ...meta,
  });
}

export function sanitizeProductPayload(prod: Product, meta: BaseDocMeta): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(prod.id, 64),
    sku: clampString(prod.sku, 40, 'SKU'),
    name: clampString(prod.name, 100, 'Sweet'),
    hindiName: clampString(prod.hindiName, 100, prod.name),
    category: prod.category,
    sellingPricePerKg: clampNumber(prod.sellingPricePerKg, 0),
    pricePerPieceINR:
      prod.pricePerPieceINR !== undefined ? clampNumber(prod.pricePerPieceINR, 0) : undefined,
    piecesPerKg: prod.piecesPerKg !== undefined ? clampNumber(prod.piecesPerKg, 1, 200) : undefined,
    defaultSaleUnit: prod.defaultSaleUnit,
    description: prod.description ? clampString(prod.description, 280) : undefined,
    isChhattisgarhi: prod.isChhattisgarhi,
    isFeatured: prod.isFeatured,
    shelfLifeDays: clampNumber(prod.shelfLifeDays, 1),
    storageType: prod.storageType,
    yesterdaySalesKg: clampNumber(prod.yesterdaySalesKg, 0),
    avg7DaySalesKg: clampNumber(prod.avg7DaySalesKg, 0),
    avg15DaySalesKg: clampNumber(prod.avg15DaySalesKg, 0),
    avg30DaySalesKg: clampNumber(prod.avg30DaySalesKg, 0),
    imageUrl: prod.imageUrl ? clampString(prod.imageUrl, 500) : undefined,
    ...meta,
  });
}

export function sanitizeRecipePayload(recipe: Recipe, meta: BaseDocMeta): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(recipe.id, 64),
    productId: sanitizeId(recipe.productId, 64),
    version: clampString(recipe.version, 24, 'v1.0'),
    standardBatchOutputKg: clampNumber(recipe.standardBatchOutputKg, 0.1),
    expectedCookingLossPct: clampNumber(recipe.expectedCookingLossPct, 0, 80),
    expectedDurationMin: recipe.expectedDurationMin !== undefined ? clampNumber(recipe.expectedDurationMin, 0) : undefined,
    locked: recipe.locked,
    labourCostPerKg: clampNumber(recipe.labourCostPerKg, 0),
    fuelElectricityPerKg: clampNumber(recipe.fuelElectricityPerKg, 0),
    packagingCostPerKg: clampNumber(recipe.packagingCostPerKg, 0),
    otherIngredientCostPerKg: clampNumber(recipe.otherIngredientCostPerKg, 0),
    reusableByProductNote: recipe.reusableByProductNote
      ? clampString(recipe.reusableByProductNote, 240)
      : undefined,
    ingredients: recipe.ingredients.slice(0, 40),
    processSteps: recipe.processSteps ? recipe.processSteps.slice(0, 25) : undefined,
    qualityStandards: recipe.qualityStandards,
    controlThresholds: recipe.controlThresholds,
    versionHistory: recipe.versionHistory ? recipe.versionHistory.slice(0, 40) : undefined,
    ...meta,
  });
}

export function sanitizeLedgerEntryPayload(
  entry: StockLedgerEntry,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(entry.id, 80),
    timestamp: clampString(entry.timestamp, 32, `${today} 09:00`),
    type: entry.type,
    itemKind: entry.itemKind,
    itemId: clampString(entry.itemId, 64, 'item'),
    itemName: clampString(entry.itemName, 120, 'Item'),
    branchId: entry.branchId,
    quantityDelta: clampNumber(entry.quantityDelta),
    unit: entry.unit,
    unitCostINR: clampNumber(entry.unitCostINR, 0),
    batchId: entry.batchId ? clampString(entry.batchId, 64) : undefined,
    mfgDate: entry.mfgDate ? clampString(entry.mfgDate, 16) : undefined,
    expiryDate: entry.expiryDate ? clampString(entry.expiryDate, 16) : undefined,
    referenceId: entry.referenceId ? clampString(entry.referenceId, 80) : undefined,
    actor: clampString(entry.actor, 80, 'Staff'),
    note: clampString(entry.note, 280, ''),
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeProductionBatchPayload(
  batch: ProductionBatch,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(batch.id, 64),
    productId: clampString(batch.productId, 64, 'prod'),
    productName: clampString(batch.productName, 100, 'Sweet'),
    recipeVersion: batch.recipeVersion ? clampString(batch.recipeVersion, 24) : undefined,
    branchId: batch.branchId,
    mfgDate: clampString(batch.mfgDate, 16, today),
    expiryDate: clampString(batch.expiryDate, 16, shiftIsoDate(today, 3)),
    shiftLabel: batch.shiftLabel,
    equipmentId: batch.equipmentId ? clampString(batch.equipmentId, 64) : undefined,
    headHalwai: clampString(batch.headHalwai, 80, 'Halwai'),
    supervisorName: batch.supervisorName ? clampString(batch.supervisorName, 80) : undefined,
    tareWeightKg: batch.tareWeightKg !== undefined ? clampNumber(batch.tareWeightKg, 0) : undefined,
    scaleCalibrated: batch.scaleCalibrated,
    expectedOutputKg: clampNumber(batch.expectedOutputKg, 0),
    actualOutputKg: clampNumber(batch.actualOutputKg, 0),
    rejectedOutputKg: batch.rejectedOutputKg !== undefined ? clampNumber(batch.rejectedOutputKg, 0) : undefined,
    reworkOutputKg: batch.reworkOutputKg !== undefined ? clampNumber(batch.reworkOutputKg, 0) : undefined,
    cookingLossKg: clampNumber(batch.cookingLossKg),
    handlingLossKg: clampNumber(batch.handlingLossKg),
    unexplainedVarianceKg: clampNumber(batch.unexplainedVarianceKg),
    reusableByProductKg: clampNumber(batch.reusableByProductKg),
    stageMeasurements: batch.stageMeasurements ? batch.stageMeasurements.slice(0, 25) : undefined,
    processDeviationNote: batch.processDeviationNote
      ? clampString(batch.processDeviationNote, 320)
      : undefined,
    supervisorNote: batch.supervisorNote ? clampString(batch.supervisorNote, 320) : undefined,
    reviewStatus: batch.reviewStatus,
    ingredientsUsed: batch.ingredientsUsed.slice(0, 40),
    totalBatchCostINR: clampNumber(batch.totalBatchCostINR, 0),
    actualCostPerKg: clampNumber(batch.actualCostPerKg, 0),
    standardCostPerKg: clampNumber(batch.standardCostPerKg, 0),
    status: batch.status,
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeBranchTransferPayload(
  trf: BranchTransfer,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(trf.id, 64),
    createdAtLabel: clampString(trf.createdAt, 32, `${today} 09:00`),
    fromBranchId: trf.fromBranchId,
    toBranchId: trf.toBranchId,
    productId: clampString(trf.productId, 64, 'prod'),
    productName: clampString(trf.productName, 100, 'Sweet'),
    batchId: clampString(trf.batchId, 64, 'batch'),
    mfgDate: clampString(trf.mfgDate, 16, today),
    expiryDate: clampString(trf.expiryDate, 16, shiftIsoDate(today, 3)),
    requestedQtyKg: clampNumber(trf.requestedQtyKg, 0),
    dispatchedQtyKg: clampNumber(trf.dispatchedQtyKg, 0),
    receivedQtyKg: clampNumber(trf.receivedQtyKg, 0),
    shortageOrDamageKg: clampNumber(trf.shortageOrDamageKg, 0),
    transferCostINR: clampNumber(trf.transferCostINR, 0),
    status: trf.status,
    requestedBy: clampString(trf.requestedBy, 80, 'Staff'),
    approvedBy: trf.approvedBy ? clampString(trf.approvedBy, 80) : undefined,
    receivedBy: trf.receivedBy ? clampString(trf.receivedBy, 80) : undefined,
    disputeNote: trf.disputeNote ? clampString(trf.disputeNote, 280) : undefined,
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function deserializeBranchTransfer(raw: Record<string, unknown>): BranchTransfer {
  const trf = { ...raw } as Record<string, unknown>;
  const label =
    typeof trf.createdAtLabel === 'string'
      ? trf.createdAtLabel
      : `${getTodayIsoDate()} 09:00`;
  return {
    id: String(trf.id ?? ''),
    createdAt: label,
    fromBranchId: (trf.fromBranchId as BranchId) ?? 'MAIN',
    toBranchId: (trf.toBranchId as BranchId) ?? 'BRANCH_A',
    productId: String(trf.productId ?? ''),
    productName: String(trf.productName ?? ''),
    batchId: String(trf.batchId ?? ''),
    mfgDate: String(trf.mfgDate ?? ''),
    expiryDate: String(trf.expiryDate ?? ''),
    requestedQtyKg: Number(trf.requestedQtyKg ?? 0),
    dispatchedQtyKg: Number(trf.dispatchedQtyKg ?? 0),
    receivedQtyKg: Number(trf.receivedQtyKg ?? 0),
    shortageOrDamageKg: Number(trf.shortageOrDamageKg ?? 0),
    transferCostINR: Number(trf.transferCostINR ?? 0),
    status: (trf.status as BranchTransfer['status']) ?? 'REQUESTED',
    requestedBy: String(trf.requestedBy ?? ''),
    approvedBy: typeof trf.approvedBy === 'string' ? trf.approvedBy : undefined,
    receivedBy: typeof trf.receivedBy === 'string' ? trf.receivedBy : undefined,
    disputeNote: typeof trf.disputeNote === 'string' ? trf.disputeNote : undefined,
  };
}

export function sanitizeSalesInvoicePayload(
  sale: SalesInvoice,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(sale.id, 64),
    timestamp: clampString(sale.timestamp, 32, `${today} 10:00`),
    branchId: sale.branchId,
    channel: sale.channel,
    customerId: sale.customerId ? clampString(sale.customerId, 64) : undefined,
    customerName: clampString(sale.customerName, 100, 'Walk-in Customer'),
    customerPhone: sale.customerPhone ? clampString(sale.customerPhone, 32) : undefined,
    campaignId: sale.campaignId ? clampString(sale.campaignId, 64) : undefined,
    taxScheme: sale.taxScheme ?? 'REGULAR_5_PCT',
    items: sale.items.slice(0, 50),
    subtotalINR: clampNumber(sale.subtotalINR, 0),
    discountINR: clampNumber(sale.discountINR, 0),
    gstINR: clampNumber(sale.gstINR, 0),
    deliveryAndPackagingExtraINR: clampNumber(sale.deliveryAndPackagingExtraINR, 0),
    totalINR: clampNumber(sale.totalINR, 0),
    paidINR: sale.paidINR !== undefined ? clampNumber(sale.paidINR, 0) : undefined,
    udhaarDueINR: sale.udhaarDueINR !== undefined ? clampNumber(sale.udhaarDueINR, 0) : undefined,
    paymentMethod: sale.paymentMethod,
    cashier: clampString(sale.cashier, 80, 'Cashier'),
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeBulkOrderPayload(order: BulkOrder, meta: BaseDocMeta): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(order.id, 64),
    eventName: clampString(order.eventName, 120, 'Bulk Order'),
    customerName: clampString(order.customerName, 100, 'Customer'),
    branchId: order.branchId,
    dueDate: clampString(order.dueDate, 16, shiftIsoDate(today, 3)),
    productId: clampString(order.productId, 64, 'prod'),
    productName: clampString(order.productName, 100, 'Sweet'),
    quantityKg: clampNumber(order.quantityKg, 0.1),
    advancePaidINR: clampNumber(order.advancePaidINR, 0),
    totalValueINR: clampNumber(order.totalValueINR, 0),
    status: order.status,
    ...meta,
  });
}

export function sanitizeCampaignPayload(
  cmp: MarketingCampaign,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(cmp.id, 64),
    name: clampString(cmp.name, 120, 'Campaign'),
    channel: cmp.channel,
    startDate: clampString(cmp.startDate, 16, today),
    endDate: clampString(cmp.endDate, 16, shiftIsoDate(today, 14)),
    status: cmp.status,
    spendINR: clampNumber(cmp.spendINR, 0),
    ordersAttributed: clampNumber(cmp.ordersAttributed, 0),
    revenueINR: clampNumber(cmp.revenueINR, 0),
    baselineExpectedRevenueINR: clampNumber(cmp.baselineExpectedRevenueINR, 0),
    productCostINR: clampNumber(cmp.productCostINR, 0),
    otherVariableCostsINR: clampNumber(cmp.otherVariableCostsINR, 0),
    newCustomers: clampNumber(cmp.newCustomers, 0),
    returningCustomers: clampNumber(cmp.returningCustomers, 0),
    attributionConfidencePct: clampNumber(cmp.attributionConfidencePct, 0, 100),
    topProductId: clampString(cmp.topProductId, 64, 'prod'),
    bestBranchId: cmp.bestBranchId,
    ...meta,
  });
}

export function sanitizeExpensePayload(
  exp: ExpenseRecord,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(exp.id, 64),
    date: clampString(exp.date, 16, today),
    branchId: exp.branchId,
    category: exp.category,
    description: clampString(exp.description, 240, 'Expense'),
    amountINR: clampNumber(exp.amountINR, 1),
    paymentMode: exp.paymentMode,
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeCustomerPayload(
  cust: CustomerProfile,
  meta: BaseDocMeta
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(cust.id, 64),
    name: clampString(cust.name, 100, 'Customer'),
    phone: clampString(cust.phone, 32, '0000000000'),
    segment: cust.segment,
    totalOrders: clampNumber(cust.totalOrders, 0),
    lifetimeSpendINR: clampNumber(cust.lifetimeSpendINR, 0),
    loyaltyPoints: clampNumber(cust.loyaltyPoints, 0),
    udhaarBalanceINR:
      cust.udhaarBalanceINR !== undefined ? clampNumber(cust.udhaarBalanceINR, 0) : undefined,
    creditLimitINR:
      cust.creditLimitINR !== undefined ? clampNumber(cust.creditLimitINR, 0) : undefined,
    favoriteProduct: clampString(cust.favoriteProduct, 100, 'Kaju Katli'),
    preferredBranchId: cust.preferredBranchId,
    ...meta,
  });
}

export function sanitizeShiftClosingPayload(
  closing: ShiftClosingRecord,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(closing.id, 64),
    date: clampString(closing.date, 16, today),
    closedAt: clampString(closing.closedAt, 32, `${today} 21:00`),
    branchId: closing.branchId,
    shiftLabel: closing.shiftLabel,
    closedBy: clampString(closing.closedBy, 80, 'Cashier'),
    openingCashFloatINR: clampNumber(closing.openingCashFloatINR, 0),
    expectedCashSalesINR: clampNumber(closing.expectedCashSalesINR, 0),
    expectedUpiINR: clampNumber(closing.expectedUpiINR, 0),
    expectedCardINR: clampNumber(closing.expectedCardINR, 0),
    expectedBankTransferINR: clampNumber(closing.expectedBankTransferINR, 0),
    expectedUdhaarINR:
      closing.expectedUdhaarINR !== undefined
        ? clampNumber(closing.expectedUdhaarINR, 0)
        : undefined,
    cashExpensesINR: clampNumber(closing.cashExpensesINR, 0),
    expectedDrawerCashINR: clampNumber(closing.expectedDrawerCashINR),
    countedCashINR: clampNumber(closing.countedCashINR, 0),
    countedUpiINR: clampNumber(closing.countedUpiINR, 0),
    countedCardINR: clampNumber(closing.countedCardINR, 0),
    cashVarianceINR: clampNumber(closing.cashVarianceINR),
    digitalVarianceINR: clampNumber(closing.digitalVarianceINR),
    totalSalesINR: clampNumber(closing.totalSalesINR, 0),
    totalGstINR: clampNumber(closing.totalGstINR, 0),
    invoiceCount: clampNumber(closing.invoiceCount, 0),
    status: closing.status,
    notes: closing.notes ? clampString(closing.notes, 280) : undefined,
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeUdhaarTransactionPayload(
  tx: UdhaarTransaction,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(tx.id, 64),
    date: clampString(tx.date, 16, today),
    timestamp: clampString(tx.timestamp, 32, `${today} 10:00`),
    customerId: sanitizeId(tx.customerId, 64),
    customerName: clampString(tx.customerName, 100, 'Customer'),
    customerPhone: clampString(tx.customerPhone, 32, '0000000000'),
    branchId: tx.branchId,
    type: tx.type,
    amountINR: clampNumber(tx.amountINR, 1),
    paymentMode: tx.paymentMode,
    invoiceId: tx.invoiceId ? clampString(tx.invoiceId, 64) : undefined,
    note: clampString(tx.note, 280, ''),
    actor: clampString(tx.actor, 80, 'Staff'),
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeGwalaPayload(
  gwala: GwalaProfile,
  meta: BaseDocMeta
): Record<string, unknown> {
  return stripUndefined({
    id: sanitizeId(gwala.id, 64),
    name: clampString(gwala.name, 100, 'Gwala'),
    phone: clampString(gwala.phone, 32, '0000000000'),
    village: clampString(gwala.village, 100, 'Raipur'),
    milkType: gwala.milkType,
    ratePerLitreINR: clampNumber(gwala.ratePerLitreINR, 1, 500),
    active: Boolean(gwala.active),
    ...meta,
  });
}

export function sanitizeMilkDeliveryPayload(
  entry: MilkDeliveryEntry,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(entry.id, 64),
    date: clampString(entry.date, 16, today),
    shift: entry.shift,
    gwalaId: sanitizeId(entry.gwalaId, 64),
    gwalaName: clampString(entry.gwalaName, 100, 'Gwala'),
    litres: clampNumber(entry.litres, 0.1, 5000),
    fatPct: clampNumber(entry.fatPct, 1, 15),
    snfPct: clampNumber(entry.snfPct, 5, 15),
    ratePerLitreINR: clampNumber(entry.ratePerLitreINR, 1, 500),
    amountINR: clampNumber(entry.amountINR, 1),
    branchId: entry.branchId,
    qualityStatus: entry.qualityStatus,
    note: entry.note ? clampString(entry.note, 240) : undefined,
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeGwalaPayoutPayload(
  payout: GwalaPayoutEntry,
  createdByUid: string,
  meta: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(payout.id, 64),
    date: clampString(payout.date, 16, today),
    gwalaId: sanitizeId(payout.gwalaId, 64),
    gwalaName: clampString(payout.gwalaName, 100, 'Gwala'),
    amountINR: clampNumber(payout.amountINR, 1),
    paymentMode: payout.paymentMode,
    note: payout.note ? clampString(payout.note, 240) : undefined,
    actor: clampString(payout.actor, 80, 'Owner'),
    createdByUid: sanitizeId(createdByUid, 128),
    ...meta,
  });
}

export function sanitizeStorefrontOrderPayload(
  order: StorefrontOrder,
  meta?: BaseDocMeta
): Record<string, unknown> {
  const today = getTodayIsoDate();
  return stripUndefined({
    id: sanitizeId(order.id, 64),
    orderCode: clampString(order.orderCode, 32, order.id),
    createdAtLabel: clampString(order.createdAt, 32, `${today} 10:00`),
    type: order.type,
    customerName: clampString(order.customerName, 100, 'Customer'),
    customerPhone: clampString(order.customerPhone, 32, '0000000000'),
    deliveryDate: clampString(order.deliveryDate, 16, shiftIsoDate(today, 1)),
    branchId: order.branchId,
    itemsSummary: clampString(order.itemsSummary, 400, 'Mithai Order'),
    estimatedTotalINR: clampNumber(order.estimatedTotalINR, 0, 10000000),
    giftBoxType: order.giftBoxType ? clampString(order.giftBoxType, 64) : undefined,
    guestCount: order.guestCount !== undefined ? clampNumber(order.guestCount, 1, 20000) : undefined,
    advancePercent:
      order.advancePercent !== undefined ? clampNumber(order.advancePercent, 0, 100) : undefined,
    advanceAmountINR:
      order.advanceAmountINR !== undefined
        ? clampNumber(order.advanceAmountINR, 0, 10000000)
        : undefined,
    paymentMode: order.paymentMode,
    paymentStatus: order.paymentStatus,
    paymentUtr: order.paymentUtr ? clampString(order.paymentUtr, 64) : undefined,
    status: order.status,
    note: order.note ? clampString(order.note, 320) : undefined,
    ...(meta ?? {}),
  });
}

export function sanitizeStaffInvitePayload(
  invite: StaffInviteRecord,
  meta: BaseDocMeta
): Record<string, unknown> {
  const cleanEmail = normalizeInviteEmail(invite.email);
  const id = emailToInviteId(cleanEmail);
  return stripUndefined({
    id,
    email: clampString(cleanEmail, 160),
    displayName: clampString(invite.displayName, 100, cleanEmail.split('@')[0] || 'Staff'),
    role: invite.role,
    branchId: invite.branchId,
    phone: invite.phone ? clampString(invite.phone, 32) : undefined,
    status: invite.status,
    acceptedUid: invite.acceptedUid ? sanitizeId(invite.acceptedUid, 128) : undefined,
    invitedAt: clampString(invite.invitedAt, 32, getTodayIsoDate()),
    invitedBy: clampString(invite.invitedBy, 100, 'Shop Owner'),
    ...meta,
  });
}
