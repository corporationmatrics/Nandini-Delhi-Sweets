export type ThemeMode = 'studio' | 'light' | 'dark';

export type ModuleId =
  | 'overview'
  | 'pos'
  | 'recipes'
  | 'production'
  | 'raw-materials'
  | 'finished-goods'
  | 'transfers'
  | 'profitability'
  | 'marketing'
  | 'finance'
  | 'intelligence';

export type BranchId = 'MAIN' | 'BRANCH_A' | 'BRANCH_B';

export interface Branch {
  id: BranchId;
  code: string;
  name: string;
  location: string;
  type: 'CENTRAL_KITCHEN' | 'RETAIL_BRANCH';
  manager: string;
  dailyOverheadINR: number;
  monthlyRentINR: number;
}

export type StockMovementType =
  | 'PURCHASE_RECEIPT'
  | 'PRODUCTION_CONSUMPTION'
  | 'PRODUCTION_OUTPUT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'TRANSIT_LOSS'
  | 'SALE'
  | 'RETURN'
  | 'WASTAGE'
  | 'ADJUSTMENT';

export interface StockLedgerEntry {
  id: string;
  timestamp: string;
  type: StockMovementType;
  itemKind: 'RAW_MATERIAL' | 'FINISHED_GOOD';
  itemId: string;
  itemName: string;
  branchId: BranchId;
  quantityDelta: number; // positive = inflow, negative = outflow
  unit: 'kg' | 'L' | 'g' | 'pcs';
  unitCostINR: number;
  batchId?: string;
  mfgDate?: string;
  expiryDate?: string;
  referenceId?: string;
  actor: string;
  note: string;
}

export interface RawMaterial {
  id: string;
  sku: string;
  name: string;
  category: 'DAIRY' | 'SWEETENER' | 'DRY_FRUIT' | 'FAT' | 'FLOUR_SPICE' | 'PACKAGING';
  unit: 'kg' | 'L' | 'pcs';
  costPerUnitINR: number;
  reorderLevel: number;
  safetyBuffer: number;
  preferredSupplierId: string;
}

export interface Supplier {
  id: string;
  name: string;
  city: string;
  category: string;
  phone: string;
  onTimeRatePct: number;
  qualityScorePct: number;
  paymentTerms: string;
}

export type IngredientUsageRole = 'DIRECT' | 'INTERMEDIATE' | 'FLAVOUR_NONLINEAR';

export interface RecipeIngredient {
  rawMaterialId: string;
  name: string;
  quantity: number;
  unit: 'kg' | 'L' | 'pcs';
  allowedVariancePct?: number;
  specification?: string;
  usageRole?: IngredientUsageRole;
  densityKgPerLitre?: number; // Explicit density conversion for litres (never assume 1 L = 1 kg)
  scalingExponent?: number; // 1.0 = linear; <1.0 = nonlinear (e.g. spices/aromatics/frying medium)
}

export interface RecipeProcessStep {
  stepNumber: number;
  stageName: string;
  expectedDurationMin: number;
  tempMinC?: number;
  tempMaxC?: number;
  equipment: string;
  measurementRequired: boolean;
  expectedRetentionPct: number;
  processNotes: string;
}

export interface RecipeQualityStandards {
  colour: string;
  texture: string;
  sizeOrDimensions: string;
  moistureTargetPct: string;
  tasteProfile: string;
  weightPerPieceG: number;
}

export interface RecipeControlThresholds {
  normalYieldTolerancePct: number; // Green band (+/- %)
  investigationYieldTolerancePct: number; // Amber band (+/- %); beyond is Red Critical
  maxConsumptionVariancePct: number; // Amber threshold for ingredient consumption variance
}

export interface RecipeVersionRecord {
  version: string;
  effectiveFrom: string;
  approvedBy: string;
  changeReason: string;
  standardBatchOutputKg: number;
  expectedCookingLossPct: number;
  ingredientsSnapshot: RecipeIngredient[];
}

export interface Recipe {
  id: string;
  productId: string;
  version: string;
  standardBatchOutputKg: number;
  expectedCookingLossPct: number;
  expectedDurationMin?: number;
  locked?: boolean;
  labourCostPerKg: number;
  fuelElectricityPerKg: number;
  packagingCostPerKg: number;
  otherIngredientCostPerKg: number;
  reusableByProductNote?: string;
  ingredients: RecipeIngredient[];
  processSteps?: RecipeProcessStep[];
  qualityStandards?: RecipeQualityStandards;
  controlThresholds?: RecipeControlThresholds;
  versionHistory?: RecipeVersionRecord[];
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  hindiName: string;
  category: 'MILK_SWEET' | 'CASHEW_GHEE' | 'FESTIVE_LADOO' | 'BENGALI_SYRUP';
  sellingPricePerKg: number;
  shelfLifeDays: number;
  storageType: 'CHILLED_4C' | 'AMBIENT_COOL' | 'SYRUP_TRAY';
  yesterdaySalesKg: number;
  avg7DaySalesKg: number;
  avg15DaySalesKg: number;
  avg30DaySalesKg: number;
  imageUrl?: string;
}

export interface BatchIngredientUsage {
  rawMaterialId: string;
  name: string;
  unit: 'kg' | 'L' | 'pcs';
  standardQty: number;
  issuedQty?: number;
  returnedQty?: number;
  preProductionSpillQty?: number;
  actualQty: number;
  unitCostINR: number;
  materialLotId?: string;
}

export interface BatchStageMeasurement {
  stage: string;
  expectedMassKg: number;
  measuredMassKg: number;
  equipment: string;
  recordedAt: string;
  recordedBy: string;
}

export type BatchControlLevel = 'GREEN' | 'AMBER' | 'RED';
export type BatchReviewStatus = 'APPROVED' | 'PENDING_REVIEW' | 'INVESTIGATION_OPEN';

export interface ProductionBatch {
  id: string; // e.g., BCH-2026-1128-01
  productId: string;
  productName: string;
  recipeVersion?: string;
  branchId: BranchId;
  mfgDate: string;
  expiryDate: string;
  shiftLabel?: 'MORNING' | 'AFTERNOON' | 'EVENING';
  equipmentId?: string;
  headHalwai: string;
  supervisorName?: string;
  tareWeightKg?: number;
  scaleCalibrated?: boolean;
  expectedOutputKg: number;
  actualOutputKg: number; // Good saleable finished output
  rejectedOutputKg?: number;
  reworkOutputKg?: number; // Tracked separately to prevent double counting
  cookingLossKg: number;
  handlingLossKg: number;
  unexplainedVarianceKg: number;
  reusableByProductKg: number;
  stageMeasurements?: BatchStageMeasurement[];
  processDeviationNote?: string;
  supervisorNote?: string;
  reviewStatus?: BatchReviewStatus;
  ingredientsUsed: BatchIngredientUsage[];
  totalBatchCostINR: number;
  actualCostPerKg: number;
  standardCostPerKg: number;
  status: 'COMPLETED' | 'IN_PROGRESS';
}

export type TransferStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'DISPATCHED'
  | 'RECEIVED'
  | 'RECONCILED'
  | 'DISPUTED';

export interface BranchTransfer {
  id: string;
  createdAt: string;
  fromBranchId: BranchId;
  toBranchId: BranchId;
  productId: string;
  productName: string;
  batchId: string;
  mfgDate: string;
  expiryDate: string;
  requestedQtyKg: number;
  dispatchedQtyKg: number;
  receivedQtyKg: number;
  shortageOrDamageKg: number;
  transferCostINR: number;
  status: TransferStatus;
  requestedBy: string;
  approvedBy?: string;
  receivedBy?: string;
  disputeNote?: string;
}

export type SalesChannel = 'COUNTER' | 'BULK_WEDDING' | 'ONLINE_DELIVERY';
export type PaymentMethod = 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER';

export interface SaleLineItem {
  productId: string;
  productName: string;
  batchId: string;
  quantityKg: number;
  unitPriceINR: number;
  discountPct: number;
  lineSubtotalINR: number;
  lineCostINR: number;
}

export interface SalesInvoice {
  id: string;
  timestamp: string;
  branchId: BranchId;
  channel: SalesChannel;
  customerName: string;
  customerPhone?: string;
  campaignId?: string;
  items: SaleLineItem[];
  subtotalINR: number;
  discountINR: number;
  gstINR: number;
  deliveryAndPackagingExtraINR: number;
  totalINR: number;
  paymentMethod: PaymentMethod;
  cashier: string;
}

export interface BulkOrder {
  id: string;
  eventName: string;
  customerName: string;
  branchId: BranchId;
  dueDate: string;
  productId: string;
  productName: string;
  quantityKg: number;
  advancePaidINR: number;
  totalValueINR: number;
  status: 'CONFIRMED' | 'IN_PRODUCTION' | 'DELIVERED';
}

export interface MarketingCampaign {
  id: string;
  name: string;
  channel: 'FESTIVAL' | 'WHATSAPP' | 'SOCIAL_ADS' | 'LOCAL_BANNER' | 'LOYALTY' | 'CORPORATE';
  startDate: string;
  endDate: string;
  status: 'ACTIVE' | 'COMPLETED' | 'PLANNED';
  spendINR: number;
  ordersAttributed: number;
  revenueINR: number;
  baselineExpectedRevenueINR: number;
  productCostINR: number;
  otherVariableCostsINR: number;
  newCustomers: number;
  returningCustomers: number;
  attributionConfidencePct: number;
  topProductId: string;
  bestBranchId: BranchId;
}

export interface ExpenseRecord {
  id: string;
  date: string;
  branchId: BranchId;
  category: 'RENT' | 'SALARIES' | 'UTILITIES_LPG' | 'PACKAGING' | 'TRANSPORT' | 'MARKETING';
  description: string;
  amountINR: number;
  paymentMode: PaymentMethod;
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  segment: 'WEDDING_BULK' | 'CORPORATE' | 'LOYAL_REGULAR' | 'FESTIVE';
  totalOrders: number;
  lifetimeSpendINR: number;
  loyaltyPoints: number;
  favoriteProduct: string;
  preferredBranchId: BranchId;
}

export type ShiftClosingLabel = 'MORNING' | 'EVENING' | 'FULL_DAY';
export type ShiftClosingStatus = 'BALANCED' | 'SHORT' | 'EXCESS';

export interface ShiftClosingRecord {
  id: string;
  date: string;
  closedAt: string;
  branchId: BranchId;
  shiftLabel: ShiftClosingLabel;
  closedBy: string;
  openingCashFloatINR: number;
  expectedCashSalesINR: number;
  expectedUpiINR: number;
  expectedCardINR: number;
  expectedBankTransferINR: number;
  cashExpensesINR: number;
  expectedDrawerCashINR: number;
  countedCashINR: number;
  countedUpiINR: number;
  countedCardINR: number;
  cashVarianceINR: number;
  digitalVarianceINR: number;
  totalSalesINR: number;
  totalGstINR: number;
  invoiceCount: number;
  status: ShiftClosingStatus;
  notes?: string;
}

export type ForecastScenario = 'weekday' | 'weekend' | 'wedding' | 'festival' | 'rainy';

export interface BusinessState {
  todayDate: string; // YYYY-MM-DD
  branches: Branch[];
  rawMaterials: RawMaterial[];
  suppliers: Supplier[];
  products: Product[];
  recipes: Recipe[];
  ledger: StockLedgerEntry[];
  batches: ProductionBatch[];
  transfers: BranchTransfer[];
  sales: SalesInvoice[];
  bulkOrders: BulkOrder[];
  campaigns: MarketingCampaign[];
  expenses: ExpenseRecord[];
  customers: CustomerProfile[];
  shiftClosings: ShiftClosingRecord[];
}

export interface ProactiveInsight {
  id: string;
  category: 'Raw Material Variance' | 'Unsold Inventory' | 'Sales Opportunity' | 'Profit Opportunity' | 'Expiry Alert';
  severity: 'HIGH' | 'MEDIUM' | 'OPPORTUNITY';
  title: string;
  detail: string;
  recommendedAction: string;
  targetModule: ModuleId;
  metricHighlight: string;
}
