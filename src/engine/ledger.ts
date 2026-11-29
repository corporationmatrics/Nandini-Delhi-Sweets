import type {
  BranchId,
  BusinessState,
  ForecastScenario,
  MarketingCampaign,
  ProactiveInsight,
  Product,
  RawMaterial,
  Recipe,
  SalesChannel,
  StockLedgerEntry,
} from './types';

export function formatINR(amount: number, decimals = 0): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return `${sign}₹${abs.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatKg(qty: number, unit: string = 'kg'): string {
  const formatted = Number.isInteger(qty) ? qty.toString() : qty.toFixed(1);
  return `${formatted} ${unit}`;
}

export function daysBetween(fromDate: string, toDate: string): number {
  const a = new Date(`${fromDate}T00:00:00Z`).getTime();
  const b = new Date(`${toDate}T00:00:00Z`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Architectural principle: Never directly overwrite inventory balances.
 * Derive current raw material balance exclusively from the append-only stock ledger.
 */
export function deriveRawMaterialStock(
  ledger: StockLedgerEntry[],
  rawMaterialId: string
): number {
  const total = ledger
    .filter((e) => e.itemKind === 'RAW_MATERIAL' && e.itemId === rawMaterialId)
    .reduce((sum, e) => sum + e.quantityDelta, 0);
  return Math.round(total * 100) / 100;
}

export interface DerivedFinishedLot {
  branchId: BranchId;
  productId: string;
  productName: string;
  batchId: string;
  mfgDate: string;
  expiryDate: string;
  quantityKg: number;
  unitCostINR: number;
  daysToExpiry: number;
  freshness: 'FRESH' | 'EXPIRING_SOON' | 'EXPIRED';
}

/**
 * Derive branch-wise, batch-level finished stock exclusively from the stock ledger.
 */
export function deriveFinishedGoodsByBatch(
  ledger: StockLedgerEntry[],
  todayDate: string,
  branchFilter?: BranchId
): DerivedFinishedLot[] {
  const map = new Map<
    string,
    {
      branchId: BranchId;
      productId: string;
      productName: string;
      batchId: string;
      mfgDate: string;
      expiryDate: string;
      quantityKg: number;
      unitCostINR: number;
    }
  >();

  for (const entry of ledger) {
    if (entry.itemKind !== 'FINISHED_GOOD') continue;
    if (branchFilter && entry.branchId !== branchFilter) continue;
    const batchKey = entry.batchId ?? 'UNBATCHED';
    const key = `${entry.branchId}::${entry.itemId}::${batchKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        branchId: entry.branchId,
        productId: entry.itemId,
        productName: entry.itemName,
        batchId: batchKey,
        mfgDate: entry.mfgDate ?? todayDate,
        expiryDate: entry.expiryDate ?? addDays(todayDate, 5),
        quantityKg: entry.quantityDelta,
        unitCostINR: entry.unitCostINR,
      });
    } else {
      existing.quantityKg = Math.round((existing.quantityKg + entry.quantityDelta) * 100) / 100;
      if (entry.mfgDate) existing.mfgDate = entry.mfgDate;
      if (entry.expiryDate) existing.expiryDate = entry.expiryDate;
    }
  }

  return Array.from(map.values())
    .filter((lot) => lot.quantityKg > 0.01)
    .map((lot) => {
      const daysToExpiry = daysBetween(todayDate, lot.expiryDate);
      const freshness: DerivedFinishedLot['freshness'] =
        daysToExpiry < 0 ? 'EXPIRED' : daysToExpiry <= 1 ? 'EXPIRING_SOON' : 'FRESH';
      return {
        ...lot,
        daysToExpiry,
        freshness,
      };
    })
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry);
}

export function deriveTotalFinishedStockForProduct(
  ledger: StockLedgerEntry[],
  productId: string,
  todayDate: string,
  includeExpired = false
): number {
  const lots = deriveFinishedGoodsByBatch(ledger, todayDate).filter(
    (l) => l.productId === productId && (includeExpired || l.freshness !== 'EXPIRED')
  );
  return Math.round(lots.reduce((sum, l) => sum + l.quantityKg, 0) * 100) / 100;
}

export interface RecipeCostBreakdown {
  productId: string;
  ingredientLines: Array<{
    rawMaterialId: string;
    name: string;
    batchQty: number;
    unit: string;
    costPerKgFinished: number;
  }>;
  ingredientsSubtotalPerKg: number;
  otherIngredientsPerKg: number;
  labourPerKg: number;
  fuelElectricityPerKg: number;
  packagingPerKg: number;
  totalProductionCostPerKg: number;
  sellingPricePerKg: number;
  grossContributionPerKg: number;
  grossMarginPct: number;
}

export function calculateStandardRecipeCost(
  recipe: Recipe,
  product: Product,
  rawMaterials: RawMaterial[]
): RecipeCostBreakdown {
  const rmMap = new Map(rawMaterials.map((rm) => [rm.id, rm]));
  const batchOutput = recipe.standardBatchOutputKg || 1;

  const ingredientLines = recipe.ingredients.map((ing) => {
    const rm = rmMap.get(ing.rawMaterialId);
    const unitCost = rm?.costPerUnitINR ?? 0;
    const totalIngCost = ing.quantity * unitCost;
    const costPerKgFinished = Math.round((totalIngCost / batchOutput) * 100) / 100;
    return {
      rawMaterialId: ing.rawMaterialId,
      name: ing.name,
      batchQty: ing.quantity,
      unit: ing.unit,
      costPerKgFinished,
    };
  });

  const ingredientsSubtotalPerKg =
    Math.round(ingredientLines.reduce((s, l) => s + l.costPerKgFinished, 0) * 100) / 100;
  const totalProductionCostPerKg =
    Math.round(
      (ingredientsSubtotalPerKg +
        recipe.otherIngredientCostPerKg +
        recipe.labourCostPerKg +
        recipe.fuelElectricityPerKg +
        recipe.packagingCostPerKg) *
        100
    ) / 100;

  const grossContributionPerKg =
    Math.round((product.sellingPricePerKg - totalProductionCostPerKg) * 100) / 100;
  const grossMarginPct =
    product.sellingPricePerKg > 0
      ? Math.round((grossContributionPerKg / product.sellingPricePerKg) * 10000) / 100
      : 0;

  return {
    productId: product.id,
    ingredientLines,
    ingredientsSubtotalPerKg,
    otherIngredientsPerKg: recipe.otherIngredientCostPerKg,
    labourPerKg: recipe.labourCostPerKg,
    fuelElectricityPerKg: recipe.fuelElectricityPerKg,
    packagingPerKg: recipe.packagingCostPerKg,
    totalProductionCostPerKg,
    sellingPricePerKg: product.sellingPricePerKg,
    grossContributionPerKg,
    grossMarginPct,
  };
}

export interface BatchVarianceResult {
  expectedOutputKg: number;
  actualOutputKg: number;
  totalShortfallKg: number;
  cookingLossKg: number;
  handlingLossKg: number;
  unexplainedVarianceKg: number;
  yieldEfficiencyPct: number;
  rawMaterialCostINR: number;
  conversionCostINR: number;
  totalBatchCostINR: number;
  actualCostPerKg: number;
  varianceAlert: boolean;
}

export function analyzeBatchVariance(params: {
  expectedOutputKg: number;
  actualOutputKg: number;
  cookingLossKg: number;
  handlingLossKg: number;
  ingredientCostsINR: number;
  conversionCostPerKg: number;
}): BatchVarianceResult {
  const {
    expectedOutputKg,
    actualOutputKg,
    cookingLossKg,
    handlingLossKg,
    ingredientCostsINR,
    conversionCostPerKg,
  } = params;

  const totalShortfallKg = Math.max(
    0,
    Math.round((expectedOutputKg - actualOutputKg) * 100) / 100
  );
  const unexplainedVarianceKg = Math.max(
    0,
    Math.round((totalShortfallKg - cookingLossKg - handlingLossKg) * 100) / 100
  );
  const yieldEfficiencyPct =
    expectedOutputKg > 0
      ? Math.round((actualOutputKg / expectedOutputKg) * 10000) / 100
      : 0;

  const conversionCostINR = Math.round(expectedOutputKg * conversionCostPerKg * 100) / 100;
  const totalBatchCostINR = Math.round((ingredientCostsINR + conversionCostINR) * 100) / 100;
  const actualCostPerKg =
    actualOutputKg > 0 ? Math.round((totalBatchCostINR / actualOutputKg) * 100) / 100 : 0;

  const varianceAlert = unexplainedVarianceKg > expectedOutputKg * 0.025;

  return {
    expectedOutputKg,
    actualOutputKg,
    totalShortfallKg,
    cookingLossKg,
    handlingLossKg,
    unexplainedVarianceKg,
    yieldEfficiencyPct,
    rawMaterialCostINR: Math.round(ingredientCostsINR * 100) / 100,
    conversionCostINR,
    totalBatchCostINR,
    actualCostPerKg,
    varianceAlert,
  };
}

export const SCENARIO_MULTIPLIERS: Record<
  ForecastScenario,
  { label: string; multiplier: number; description: string }
> = {
  weekday: {
    label: 'Regular Weekday',
    multiplier: 1.0,
    description: 'Standard walk-in baseline using 7/15/30-day weighted demand',
  },
  weekend: {
    label: 'Weekend Surge',
    multiplier: 1.24,
    description: 'Saturday-Sunday family footfall (+24% velocity)',
  },
  wedding: {
    label: 'Wedding Muhurat',
    multiplier: 1.55,
    description: 'High bhaji-box & bulk laddu/kaju demand (+55%)',
  },
  festival: {
    label: 'Diwali / Festive Peak',
    multiplier: 2.15,
    description: 'Festive gifting surge across all counters (+115%)',
  },
  rainy: {
    label: 'Heavy Rain / Slow Day',
    multiplier: 0.82,
    description: 'Reduced walk-in traffic (-18%) to protect perishable shelf life',
  },
};

export interface ProductionSuggestion {
  productId: string;
  productName: string;
  yesterdaySalesKg: number;
  weightedDemandKg: number;
  pendingBulkKg: number;
  freshClosingStockKg: number;
  shelfLifeDays: number;
  suggestedProductionKg: number;
  rationale: string;
}

export function computeProductionForecast(
  state: BusinessState,
  scenario: ForecastScenario
): ProductionSuggestion[] {
  const mult = SCENARIO_MULTIPLIERS[scenario].multiplier;

  return state.products.map((product) => {
    const weightedBase =
      product.avg7DaySalesKg * 0.5 +
      product.avg15DaySalesKg * 0.3 +
      product.avg30DaySalesKg * 0.2;

    const scenarioDemand = weightedBase * mult;
    const pendingBulkKg = state.bulkOrders
      .filter((o) => o.productId === product.id && o.status !== 'DELIVERED')
      .reduce((sum, o) => sum + o.quantityKg, 0);

    const freshClosingStockKg = deriveTotalFinishedStockForProduct(
      state.ledger,
      product.id,
      state.todayDate,
      false
    );

    // Perishable items (shelf life <= 3 days) get tighter safety buffer to avoid unsold wastage
    const safetyFactor = product.shelfLifeDays <= 3 ? 1.04 : 1.12;
    const rawTarget = Math.max(
      0,
      scenarioDemand * safetyFactor + pendingBulkKg - freshClosingStockKg * 0.65
    );
    const suggestedProductionKg = Math.max(5, Math.round(rawTarget));

    let rationale = `${SCENARIO_MULTIPLIERS[scenario].label}`;
    if (pendingBulkKg > 0) {
      rationale += ` + ${pendingBulkKg} kg pending bulk order`;
    }
    if (product.shelfLifeDays <= 3 && freshClosingStockKg >= 12) {
      rationale += ` · capped for ${product.shelfLifeDays}d shelf life`;
    }

    return {
      productId: product.id,
      productName: product.name,
      yesterdaySalesKg: product.yesterdaySalesKg,
      weightedDemandKg: Math.round(scenarioDemand * 10) / 10,
      pendingBulkKg,
      freshClosingStockKg,
      shelfLifeDays: product.shelfLifeDays,
      suggestedProductionKg,
      rationale,
    };
  });
}

export interface PurchaseRequirement {
  rawMaterialId: string;
  name: string;
  unit: 'kg' | 'L' | 'pcs';
  requiredForTomorrow: number;
  currentStock: number;
  safetyBuffer: number;
  recommendedPurchaseQty: number;
  estimatedCostINR: number;
  supplierName: string;
  urgency: 'CRITICAL' | 'REORDER' | 'ADEQUATE';
}

export function computeRawMaterialPurchasePlan(
  state: BusinessState,
  scenario: ForecastScenario
): PurchaseRequirement[] {
  const suggestions = computeProductionForecast(state, scenario);
  const requirementMap = new Map<string, number>();

  for (const sug of suggestions) {
    const recipe = state.recipes.find((r) => r.productId === sug.productId);
    if (!recipe || recipe.standardBatchOutputKg <= 0) continue;
    const scale = sug.suggestedProductionKg / recipe.standardBatchOutputKg;
    for (const ing of recipe.ingredients) {
      requirementMap.set(
        ing.rawMaterialId,
        (requirementMap.get(ing.rawMaterialId) ?? 0) + ing.quantity * scale
      );
    }
  }

  const supplierMap = new Map(state.suppliers.map((s) => [s.id, s.name]));

  return state.rawMaterials.map((rm) => {
    const requiredForTomorrow = Math.round((requirementMap.get(rm.id) ?? 0) * 10) / 10;
    const currentStock = deriveRawMaterialStock(state.ledger, rm.id);
    const shortfall = requiredForTomorrow + rm.safetyBuffer - currentStock;
    const recommendedPurchaseQty = shortfall > 0 ? Math.ceil(shortfall) : 0;
    const estimatedCostINR = Math.round(recommendedPurchaseQty * rm.costPerUnitINR);

    let urgency: PurchaseRequirement['urgency'] = 'ADEQUATE';
    if (currentStock < requiredForTomorrow || currentStock <= rm.reorderLevel * 0.7) {
      urgency = 'CRITICAL';
    } else if (recommendedPurchaseQty > 0 || currentStock <= rm.reorderLevel) {
      urgency = 'REORDER';
    }

    return {
      rawMaterialId: rm.id,
      name: rm.name,
      unit: rm.unit,
      requiredForTomorrow,
      currentStock,
      safetyBuffer: rm.safetyBuffer,
      recommendedPurchaseQty,
      estimatedCostINR,
      supplierName: supplierMap.get(rm.preferredSupplierId) ?? 'Direct Market',
      urgency,
    };
  });
}

export interface ProductProfitabilityRow {
  productId: string;
  productName: string;
  sellingPricePerKg: number;
  standardCostPerKg: number;
  grossMarginPct: number;
  soldQtyKg: number;
  wastedQtyKg: number;
  grossRevenueINR: number;
  discountsINR: number;
  soldCogsINR: number;
  wastageLossINR: number;
  channelExtraCostINR: number;
  realizedNetProfitINR: number;
  realizedNetMarginPct: number;
  trapFlag: boolean; // high sales volume but surprisingly thin/negative realized profit
}

export interface BranchProfitabilityRow {
  branchId: BranchId;
  branchName: string;
  revenueINR: number;
  cogsINR: number;
  wastageAndTransitLossINR: number;
  discountsINR: number;
  branchOverheadINR: number;
  netProfitINR: number;
  netMarginPct: number;
}

export interface ChannelProfitabilityRow {
  channel: SalesChannel;
  label: string;
  ordersCount: number;
  revenueINR: number;
  cogsINR: number;
  discountsAndDeliveryINR: number;
  netContributionINR: number;
  marginPct: number;
}

export function computeMultiLevelProfitability(state: BusinessState): {
  products: ProductProfitabilityRow[];
  branches: BranchProfitabilityRow[];
  channels: ChannelProfitabilityRow[];
  totals: {
    totalRevenueINR: number;
    totalSoldCogsINR: number;
    totalWastageLossINR: number;
    totalDiscountsINR: number;
    totalExpensesINR: number;
    realizedNetProfitINR: number;
    realizedNetMarginPct: number;
  };
} {
  // 1. Product-level (realized profit on actual sold qty minus wastage, discounts, delivery/packaging)
  const productRows: ProductProfitabilityRow[] = state.products.map((product) => {
    const recipe = state.recipes.find((r) => r.productId === product.id);
    const stdCost = recipe
      ? calculateStandardRecipeCost(recipe, product, state.rawMaterials)
      : null;
    const standardCostPerKg = stdCost?.totalProductionCostPerKg ?? product.sellingPricePerKg * 0.7;
    const grossMarginPct = stdCost?.grossMarginPct ?? 30;

    let soldQtyKg = 0;
    let grossRevenueINR = 0;
    let discountsINR = 0;
    let soldCogsINR = 0;
    let channelExtraCostINR = 0;

    for (const inv of state.sales) {
      const invSubtotal = inv.subtotalINR || 1;
      for (const item of inv.items) {
        if (item.productId !== product.id) continue;
        soldQtyKg += item.quantityKg;
        const grossLine = item.quantityKg * item.unitPriceINR;
        const discLine = grossLine * (item.discountPct / 100);
        grossRevenueINR += grossLine;
        discountsINR += discLine;
        soldCogsINR += item.lineCostINR;
        channelExtraCostINR +=
          inv.deliveryAndPackagingExtraINR * (item.lineSubtotalINR / invSubtotal);
      }
    }

    const wastageEntries = state.ledger.filter(
      (e) =>
        e.itemKind === 'FINISHED_GOOD' &&
        e.itemId === product.id &&
        (e.type === 'WASTAGE' || e.type === 'TRANSIT_LOSS')
    );
    const wastedQtyKg = Math.round(
      wastageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta), 0) * 100
    ) / 100;
    const wastageLossINR = Math.round(
      wastageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta) * e.unitCostINR, 0)
    );

    const netRevenueINR = grossRevenueINR - discountsINR;
    const realizedNetProfitINR = Math.round(
      netRevenueINR - soldCogsINR - wastageLossINR - channelExtraCostINR
    );
    const realizedNetMarginPct =
      netRevenueINR > 0
        ? Math.round((realizedNetProfitINR / netRevenueINR) * 10000) / 100
        : 0;

    const trapFlag = soldQtyKg >= 20 && realizedNetMarginPct < 14;

    return {
      productId: product.id,
      productName: product.name,
      sellingPricePerKg: product.sellingPricePerKg,
      standardCostPerKg,
      grossMarginPct,
      soldQtyKg: Math.round(soldQtyKg * 10) / 10,
      wastedQtyKg,
      grossRevenueINR: Math.round(grossRevenueINR),
      discountsINR: Math.round(discountsINR),
      soldCogsINR: Math.round(soldCogsINR),
      wastageLossINR,
      channelExtraCostINR: Math.round(channelExtraCostINR),
      realizedNetProfitINR,
      realizedNetMarginPct,
      trapFlag,
    };
  });

  // 2. Branch-level profitability
  const branchRows: BranchProfitabilityRow[] = state.branches.map((branch) => {
    const branchSales = state.sales.filter((s) => s.branchId === branch.id);
    const revenueINR = Math.round(
      branchSales.reduce((sum, s) => sum + (s.subtotalINR - s.discountINR), 0)
    );
    const discountsINR = Math.round(branchSales.reduce((sum, s) => sum + s.discountINR, 0));
    const cogsINR = Math.round(
      branchSales.reduce(
        (sum, s) => sum + s.items.reduce((is, i) => is + i.lineCostINR, 0),
        0
      )
    );
    const deliveryExtras = Math.round(
      branchSales.reduce((sum, s) => sum + s.deliveryAndPackagingExtraINR, 0)
    );
    const wastageAndTransitLossINR = Math.round(
      state.ledger
        .filter(
          (e) =>
            e.branchId === branch.id &&
            (e.type === 'WASTAGE' || e.type === 'TRANSIT_LOSS')
        )
        .reduce((s, e) => s + Math.abs(e.quantityDelta) * e.unitCostINR, 0)
    );
    const branchExpenses = state.expenses
      .filter((ex) => ex.branchId === branch.id)
      .reduce((s, ex) => s + ex.amountINR, 0);
    const branchOverheadINR = Math.round(branchExpenses + deliveryExtras);
    const netProfitINR = Math.round(
      revenueINR - cogsINR - wastageAndTransitLossINR - branchOverheadINR
    );
    const netMarginPct =
      revenueINR > 0 ? Math.round((netProfitINR / revenueINR) * 10000) / 100 : 0;

    return {
      branchId: branch.id,
      branchName: branch.name,
      revenueINR,
      cogsINR,
      wastageAndTransitLossINR,
      discountsINR,
      branchOverheadINR,
      netProfitINR,
      netMarginPct,
    };
  });

  // 3. Channel-level profitability
  const channelDefs: Array<{ channel: SalesChannel; label: string }> = [
    { channel: 'COUNTER', label: 'Retail Counter POS' },
    { channel: 'BULK_WEDDING', label: 'Bulk & Wedding Orders' },
    { channel: 'ONLINE_DELIVERY', label: 'Online & Swiggy/Direct' },
  ];

  const channelRows: ChannelProfitabilityRow[] = channelDefs.map(({ channel, label }) => {
    const invs = state.sales.filter((s) => s.channel === channel);
    const revenueINR = Math.round(
      invs.reduce((sum, s) => sum + (s.subtotalINR - s.discountINR), 0)
    );
    const cogsINR = Math.round(
      invs.reduce((sum, s) => sum + s.items.reduce((a, b) => a + b.lineCostINR, 0), 0)
    );
    const discountsAndDeliveryINR = Math.round(
      invs.reduce((sum, s) => sum + s.discountINR + s.deliveryAndPackagingExtraINR, 0)
    );
    const netContributionINR = Math.round(
      revenueINR - cogsINR - invs.reduce((sum, s) => sum + s.deliveryAndPackagingExtraINR, 0)
    );
    const marginPct =
      revenueINR > 0 ? Math.round((netContributionINR / revenueINR) * 10000) / 100 : 0;

    return {
      channel,
      label,
      ordersCount: invs.length,
      revenueINR,
      cogsINR,
      discountsAndDeliveryINR,
      netContributionINR,
      marginPct,
    };
  });

  const totalRevenueINR = branchRows.reduce((s, b) => s + b.revenueINR, 0);
  const totalSoldCogsINR = branchRows.reduce((s, b) => s + b.cogsINR, 0);
  const totalWastageLossINR = branchRows.reduce((s, b) => s + b.wastageAndTransitLossINR, 0);
  const totalDiscountsINR = branchRows.reduce((s, b) => s + b.discountsINR, 0);
  const totalExpensesINR = branchRows.reduce((s, b) => s + b.branchOverheadINR, 0);
  const realizedNetProfitINR = Math.round(
    totalRevenueINR - totalSoldCogsINR - totalWastageLossINR - totalExpensesINR
  );
  const realizedNetMarginPct =
    totalRevenueINR > 0
      ? Math.round((realizedNetProfitINR / totalRevenueINR) * 10000) / 100
      : 0;

  return {
    products: productRows,
    branches: branchRows,
    channels: channelRows,
    totals: {
      totalRevenueINR,
      totalSoldCogsINR,
      totalWastageLossINR,
      totalDiscountsINR,
      totalExpensesINR,
      realizedNetProfitINR,
      realizedNetMarginPct,
    },
  };
}

export interface CampaignMetrics {
  contributionBeforeAdsINR: number;
  contributionAfterAdsINR: number;
  roas: number;
  netRoiPct: number;
  avgOrderValueINR: number;
  incrementalRevenueINR: number;
  incrementalProfitINR: number;
  repeatCustomerSharePct: number;
}

export function computeCampaignROI(campaign: MarketingCampaign): CampaignMetrics {
  const contributionBeforeAdsINR =
    campaign.revenueINR - campaign.productCostINR - campaign.otherVariableCostsINR;
  const contributionAfterAdsINR = contributionBeforeAdsINR - campaign.spendINR;
  const roas =
    campaign.spendINR > 0
      ? Math.round((campaign.revenueINR / campaign.spendINR) * 100) / 100
      : 0;
  const netRoiPct =
    campaign.spendINR > 0
      ? Math.round((contributionAfterAdsINR / campaign.spendINR) * 1000) / 10
      : 0;
  const avgOrderValueINR =
    campaign.ordersAttributed > 0
      ? Math.round(campaign.revenueINR / campaign.ordersAttributed)
      : 0;

  const incrementalRevenueINR = Math.max(
    0,
    campaign.revenueINR - campaign.baselineExpectedRevenueINR
  );
  const contributionMarginRatio =
    campaign.revenueINR > 0 ? contributionBeforeAdsINR / campaign.revenueINR : 0;
  const incrementalProfitINR = Math.round(
    incrementalRevenueINR * contributionMarginRatio - campaign.spendINR
  );

  const totalCust = campaign.newCustomers + campaign.returningCustomers;
  const repeatCustomerSharePct =
    totalCust > 0 ? Math.round((campaign.returningCustomers / totalCust) * 100) : 0;

  return {
    contributionBeforeAdsINR,
    contributionAfterAdsINR,
    roas,
    netRoiPct,
    avgOrderValueINR,
    incrementalRevenueINR,
    incrementalProfitINR,
    repeatCustomerSharePct,
  };
}

/**
 * Dynamically inspects live ERP data to surface proactive management insights.
 */
export function generateProactiveInsights(state: BusinessState): ProactiveInsight[] {
  const insights: ProactiveInsight[] = [];

  // 1. Check Sugar raw material variance across production batches
  let stdSugar = 0;
  let actSugar = 0;
  for (const batch of state.batches) {
    for (const ing of batch.ingredientsUsed) {
      if (ing.rawMaterialId === 'rm-sugar') {
        stdSugar += ing.standardQty;
        actSugar += ing.actualQty;
      }
    }
  }
  if (stdSugar > 0) {
    const variancePct = Math.round(((actSugar - stdSugar) / stdSugar) * 1000) / 10;
    if (variancePct > 3) {
      insights.push({
        id: 'ins-sugar-var',
        category: 'Raw Material Variance',
        severity: 'HIGH',
        title: `Sugar consumption is ${variancePct}% above standard recipe requirement`,
        detail: `Actual usage ${actSugar.toFixed(1)} kg vs standard ${stdSugar.toFixed(1)} kg across recent batches. Review syrup concentration and unexplained batch variance.`,
        recommendedAction: 'Audit batch yield logs in Production',
        targetModule: 'production',
        metricHighlight: `+${variancePct}% variance`,
      });
    }
  }

  // 2. Check Retail Branches for unsold / expiring Rasgulla stock dynamically
  const retailBranches = state.branches.filter((b) => b.id !== 'MAIN');
  for (const br of retailBranches) {
    const branchLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate, br.id);
    const rasgullaStock = branchLots
      .filter((l) => l.productId === 'prod-rasgulla')
      .reduce((s, l) => s + l.quantityKg, 0);
    if (rasgullaStock >= 10) {
      insights.push({
        id: `ins-rasgulla-${br.id.toLowerCase()}`,
        category: 'Unsold Inventory',
        severity: 'HIGH',
        title: `${br.code} holds ${rasgullaStock.toFixed(1)} kg unsold Rasgulla with short shelf life`,
        detail: `${br.name} has accumulated higher unsold Rasgulla stock. Continuing full allocation risks expiry write-offs.`,
        recommendedAction: 'Reduce tomorrow allocation & rebalance transfers',
        targetModule: 'transfers',
        metricHighlight: `${rasgullaStock.toFixed(1)} kg unsold`,
      });
      break;
    }
  }

  // 3. Sales Opportunity — Motichoor Ladoo velocity
  const ladoo = state.products.find((p) => p.id === 'prod-motichoor-ladoo');
  if (ladoo && ladoo.avg7DaySalesKg > ladoo.avg30DaySalesKg * 1.1) {
    const liftPct = Math.round(
      ((ladoo.avg7DaySalesKg - ladoo.avg30DaySalesKg) / ladoo.avg30DaySalesKg) * 100
    );
    insights.push({
      id: 'ins-ladoo-surge',
      category: 'Sales Opportunity',
      severity: 'OPPORTUNITY',
      title: `Motichoor Ladoo sales rose ${liftPct}% over 30-day baseline`,
      detail: `7-day average (${ladoo.avg7DaySalesKg} kg/day) outpaces 30-day trend (${ladoo.avg30DaySalesKg} kg/day). Increase weekend batch sizing and reserve besan/ghee.`,
      recommendedAction: 'Increase weekend production plan',
      targetModule: 'production',
      metricHighlight: `+${liftPct}% velocity`,
    });
  }

  // 4. Profit Opportunity — Kaju Katli vs lower realized margin products
  const prof = computeMultiLevelProfitability(state);
  const kaju = prof.products.find((p) => p.productId === 'prod-kaju-katli');
  const trapProducts = prof.products.filter((p) => p.trapFlag);
  if (kaju) {
    insights.push({
      id: 'ins-kaju-margin',
      category: 'Profit Opportunity',
      severity: 'OPPORTUNITY',
      title: `Kaju Katli delivers ${kaju.realizedNetMarginPct}% realized net margin (${formatINR(kaju.sellingPricePerKg - kaju.standardCostPerKg)}/kg gross)`,
      detail:
        trapProducts.length > 0
          ? `Outperforms ${trapProducts.map((t) => `${t.productName} (${t.realizedNetMarginPct}%)`).join(', ')}. Shift festive WhatsApp promotions toward Kaju Katli gift boxes.`
          : 'Highest rupee contribution per kg with 12-day shelf life and minimal spoilage.',
      recommendedAction: 'Review Cost & Profit waterfall',
      targetModule: 'profitability',
      metricHighlight: `${kaju.grossMarginPct}% gross`,
    });
  }

  // 5. Expiring batches check
  const expiringSoon = deriveFinishedGoodsByBatch(state.ledger, state.todayDate).filter(
    (l) => l.freshness === 'EXPIRING_SOON' || l.freshness === 'EXPIRED'
  );
  if (expiringSoon.length > 0) {
    const totalExpKg = expiringSoon.reduce((s, l) => s + l.quantityKg, 0);
    insights.push({
      id: 'ins-expiry',
      category: 'Expiry Alert',
      severity: 'MEDIUM',
      title: `${expiringSoon.length} finished batch lots (${totalExpKg.toFixed(1)} kg) expiring within 24h or expired`,
      detail: `Lots ${expiringSoon.slice(0, 2).map((l) => l.batchId).join(', ')} require immediate clearance or wastage audit; POS automatically blocks expired stock.`,
      recommendedAction: 'Inspect Finished Goods batch shelf life',
      targetModule: 'finished-goods',
      metricHighlight: `${totalExpKg.toFixed(1)} kg at risk`,
    });
  }

  return insights;
}
