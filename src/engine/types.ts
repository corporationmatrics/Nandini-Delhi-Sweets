// Core Domain Types for Sweet Shop Management, Customer Storefront & Intelligence System

export type BranchId = string;

export type TaxScheme = 'REGULAR_5_PCT' | 'COMPOSITION_SCHEME';

export type SaleUnit = 'kg' | 'pcs';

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
  | 'intelligence'
  | 'settings';

export type ForecastScenario = 'weekday' | 'weekend' | 'wedding' | 'festival' | 'rainy';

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

export type RawMaterialCategory =
  | 'DAIRY'
  | 'SWEETENER'
  | 'DRY_FRUIT'
  | 'FAT'
  | 'FLOUR_SPICE'
  | 'PACKAGING';

export interface RawMaterial {
  id: string;
  sku: string;
  name: string;
  category: RawMaterialCategory;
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

export type ProductCategory =
  | 'MILK_SWEET'
  | 'CASHEW_GHEE'
  | 'FESTIVE_LADOO'
  | 'BENGALI_SYRUP'
  | 'CHHATTISGARHI';

export interface Product {
  id: string;
  sku: string;
  name: string;
  hindiName: string;
  category: ProductCategory;
  sellingPricePerKg: number;
  pricePerPieceINR?: number;
  piecesPerKg?: number;
  defaultSaleUnit?: SaleUnit;
  description?: string;
  isChhattisgarhi?: boolean;
  isFeatured?: boolean;
  shelfLifeDays: number;
  storageType: 'CHILLED_4C' | 'AMBIENT_COOL' | 'SYRUP_TRAY';
  yesterdaySalesKg: number;
  avg7DaySalesKg: number;
  avg15DaySalesKg: number;
  avg30DaySalesKg: number;
  imageUrl?: string;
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
  densityKgPerLitre?: number;
  scalingExponent?: number;
}

export interface RecipeProcessStep {
  stepNumber?: number;
  stepNo?: number;
  stageName?: string;
  title?: string;
  expectedDurationMin?: number;
  durationMin?: number;
  tempMinC?: number;
  tempMaxC?: number;
  targetTempC?: number;
  targetBrix?: number;
  equipment?: string;
  measurementRequired?: boolean;
  expectedRetentionPct?: number;
  processNotes?: string;
  checkpointNote?: string;
}

export interface RecipeQualityStandards {
  colour?: string;
  texture?: string;
  sizeOrDimensions?: string;
  moistureTargetPct?: string;
  tasteProfile?: string;
  weightPerPieceG?: number;
  targetMoisturePct?: number;
  targetSyrupBrix?: number;
  pieceWeightGrams?: number;
  textureNote?: string;
  shelfLifeNote?: string;
  sensoryNote?: string;
}

export interface RecipeControlThresholds {
  normalYieldTolerancePct: number;
  investigationYieldTolerancePct: number;
  maxConsumptionVariancePct: number;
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
  locked: boolean;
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
  quantityDelta: number;
  unit: 'kg' | 'L' | 'g' | 'pcs';
  unitCostINR: number;
  batchId?: string;
  mfgDate?: string;
  expiryDate?: string;
  referenceId?: string;
  actor: string;
  note: string;
}

export type BatchControlLevel = 'GREEN' | 'AMBER' | 'RED';
export type BatchReviewStatus = 'APPROVED' | 'PENDING_REVIEW' | 'INVESTIGATION_OPEN';

export interface BatchStageMeasurement {
  stage: string;
  expectedMassKg: number;
  measuredMassKg: number;
  equipment: string;
  recordedAt: string;
  recordedBy: string;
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

export interface ProductionBatch {
  id: string;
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
  actualOutputKg: number;
  rejectedOutputKg?: number;
  reworkOutputKg?: number;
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
export type PaymentMethod = 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'UDHAAR';

export interface SaleLineItem {
  productId: string;
  productName: string;
  batchId: string;
  quantityKg: number;
  saleUnit?: SaleUnit;
  billedQty?: number;
  piecesPerKg?: number;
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
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  campaignId?: string;
  taxScheme?: TaxScheme;
  items: SaleLineItem[];
  subtotalINR: number;
  discountINR: number;
  gstINR: number;
  deliveryAndPackagingExtraINR: number;
  totalINR: number;
  paidINR?: number;
  udhaarDueINR?: number;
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

export type MarketingChannel =
  | 'FESTIVAL'
  | 'WHATSAPP'
  | 'SOCIAL_ADS'
  | 'LOCAL_BANNER'
  | 'LOYALTY'
  | 'CORPORATE';

export interface MarketingCampaign {
  id: string;
  name: string;
  channel: MarketingChannel;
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

export type ExpenseCategory =
  | 'RENT'
  | 'SALARIES'
  | 'UTILITIES_LPG'
  | 'PACKAGING'
  | 'TRANSPORT'
  | 'MARKETING';

export interface ExpenseRecord {
  id: string;
  date: string;
  branchId: BranchId;
  category: ExpenseCategory;
  description: string;
  amountINR: number;
  paymentMode: Exclude<PaymentMethod, 'UDHAAR'>;
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  segment: 'WEDDING_BULK' | 'CORPORATE' | 'LOYAL_REGULAR' | 'FESTIVE';
  totalOrders: number;
  lifetimeSpendINR: number;
  loyaltyPoints: number;
  udhaarBalanceINR?: number;
  creditLimitINR?: number;
  favoriteProduct: string;
  preferredBranchId: BranchId;
}

export interface UdhaarTransaction {
  id: string;
  date: string;
  timestamp: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  branchId: BranchId;
  type: 'CREDIT_BILL' | 'PAYMENT_RECEIVED';
  amountINR: number;
  paymentMode?: Exclude<PaymentMethod, 'UDHAAR'>;
  invoiceId?: string;
  note: string;
  actor: string;
}

export interface GwalaProfile {
  id: string;
  name: string;
  phone: string;
  village: string;
  milkType: 'BUFFALO' | 'COW' | 'MIXED';
  ratePerLitreINR: number;
  active: boolean;
}

export interface MilkDeliveryEntry {
  id: string;
  date: string;
  shift: 'MORNING' | 'EVENING';
  gwalaId: string;
  gwalaName: string;
  litres: number;
  fatPct: number;
  snfPct: number;
  ratePerLitreINR: number;
  amountINR: number;
  branchId: BranchId;
  qualityStatus: 'ACCEPTED' | 'LOW_FAT_DEDUCTION';
  note?: string;
}

export interface GwalaPayoutEntry {
  id: string;
  date: string;
  gwalaId: string;
  gwalaName: string;
  amountINR: number;
  paymentMode: Exclude<PaymentMethod, 'UDHAAR'>;
  note?: string;
  actor: string;
}

export type StorefrontPaymentMode = 'PAY_ON_PICKUP' | 'UPI_ADVANCE' | 'RAZORPAY_ADVANCE';
export type StorefrontPaymentStatus =
  | 'UNPAID'
  | 'ADVANCE_SUBMITTED'
  | 'ADVANCE_VERIFIED'
  | 'PAID';

export interface StorefrontOrder {
  id: string;
  orderCode: string;
  createdAt: string;
  type: 'ONLINE_ORDER' | 'GIFT_BOX' | 'WEDDING_ENQUIRY';
  customerName: string;
  customerPhone: string;
  deliveryDate: string;
  branchId: BranchId;
  itemsSummary: string;
  estimatedTotalINR: number;
  giftBoxType?: string;
  guestCount?: number;
  advancePercent?: number;
  advanceAmountINR?: number;
  paymentMode?: StorefrontPaymentMode;
  paymentStatus?: StorefrontPaymentStatus;
  paymentUtr?: string;
  status: 'NEW' | 'CONFIRMED' | 'DISPATCHED' | 'COMPLETED';
  note?: string;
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
  expectedUdhaarINR?: number;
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

export interface ProactiveInsight {
  id: string;
  category:
    | 'Raw Material Variance'
    | 'Unsold Inventory'
    | 'Sales Opportunity'
    | 'Profit Opportunity'
    | 'Marketing ROI'
    | 'Expiry Alert';
  severity: 'HIGH' | 'MEDIUM' | 'OPPORTUNITY';
  title: string;
  detail: string;
  recommendedAction: string;
  targetModule: ModuleId;
  metricHighlight: string;
}

export interface StaffInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: 'owner' | 'branch_manager' | 'cashier' | 'halwai';
  branchId: BranchId | 'ALL';
  phone?: string;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  acceptedUid?: string;
  invitedAt: string;
  invitedBy: string;
}

export interface BusinessState {
  shopId?: string;
  firmName?: string;
  shopGstin?: string;
  fssaiNo?: string;
  upiVpa?: string;
  razorpayPaymentLink?: string;
  advanceMinOrderINR?: number;
  defaultAdvancePct?: number;
  catalogPublishedAt?: string;
  shopPhone?: string;
  shopAddress?: string;
  invoicePrefix?: string;
  nextInvoiceNumber?: number;
  isLiveMode?: boolean;
  taxScheme: TaxScheme;
  compositionTaxRatePct: number;
  todayDate: string;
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
  udhaarLedger: UdhaarTransaction[];
  gwalas: GwalaProfile[];
  milkRegister: MilkDeliveryEntry[];
  gwalaPayouts: GwalaPayoutEntry[];
  storefrontOrders: StorefrontOrder[];
  shiftClosings: ShiftClosingRecord[];
  staffDirectory?: StaffInviteRecord[];
}
