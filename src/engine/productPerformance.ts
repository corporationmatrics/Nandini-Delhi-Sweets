import {
  calculateStandardRecipeCost,
  computeMultiLevelProfitability,
  deriveFinishedGoodsByBatch,
} from './ledger';
import type { BranchId, BusinessState } from './types';

export type AnalysisPeriod = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type AbcClass = 'A' | 'B' | 'C';
export type XyzClass = 'X' | 'Y' | 'Z';
export type PerformanceQuadrant =
  | 'STAR'
  | 'VOLUME'
  | 'POTENTIAL_GROWTH'
  | 'WEAK';

export interface ProductCostCompositionRow {
  productId: string;
  productName: string;
  sellingPricePerKg: number;
  rawMaterialsPerKg: number;
  labourPerKg: number;
  fuelElectricityPerKg: number;
  packagingPerKg: number;
  productionLossPerKg: number;
  otherAllocatedPerKg: number;
  totalActualCostPerKg: number;
  variableCostPerKg: number;
  contributionMarginPerKg: number;
  contributionMarginPct: number;
}

export interface ProductPerformanceRow {
  productId: string;
  productName: string;
  category: string;
  // Sales & ABC
  soldQtyKg: number;
  invoiceLinesCount: number;
  netRevenueINR: number;
  revenueSharePct: number;
  cumulativeRevenuePct: number;
  abcClass: AbcClass;
  // XYZ & Frequency
  salesFrequencyLabel: 'High' | 'Medium' | 'Low';
  demandCvPct: number;
  xyzClass: XyzClass;
  abcXyzCode: string; // e.g., AX, AY, BX, CZ
  // Profitability (Unit vs Total distinction!)
  sellingPricePerKg: number;
  actualProductionCostPerKg: number;
  paperGrossMarginPct: number;
  contributionMarginPerKg: number;
  contributionMarginPct: number;
  totalContributionINR: number;
  realizedProfitPerKg: number;
  totalRealizedProfitINR: number;
  realizedProfitMarginPct: number;
  rankByTotalProfit: number;
  rankByUnitProfit: number;
  // Wastage & Unsold Stock Capital
  wastedQtyKg: number;
  wastageLossINR: number;
  unsoldStockKg: number;
  unsoldCapitalINR: number;
  expiringStockKg: number;
  // 2x2 Performance Matrix
  quadrant: PerformanceQuadrant;
  quadrantLabel: string;
  suggestedAction: string;
  // Full 6-part cost composition
  costComposition: ProductCostCompositionRow;
}

export interface ProductMonthlyTrendPoint {
  monthKey: string;
  monthLabel: string;
  seasonTag: string;
  revenueINR: number;
  realizedProfitINR: number;
  rawMaterialCostPerKg: number;
  profitMarginPct: number;
  soldKg: number;
}

export interface ProductPerformanceAnalysis {
  period: AnalysisPeriod;
  periodMultiplier: number;
  branchFilter: 'ALL' | BranchId;
  rows: ProductPerformanceRow[];
  revenueThresholdINR: number;
  marginThresholdPct: number;
  totals: {
    totalRevenueINR: number;
    totalRealizedProfitINR: number;
    totalContributionINR: number;
    totalWastageLossINR: number;
    totalUnsoldCapitalINR: number;
    totalSoldKg: number;
  };
  topTotalProfitProduct: ProductPerformanceRow | null;
  topUnitProfitProduct: ProductPerformanceRow | null;
  starCount: number;
  volumeTrapCount: number;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const PERIOD_MULTIPLIERS: Record<AnalysisPeriod, { label: string; days: number }> = {
  DAILY: { label: 'Daily (Live)', days: 1 },
  WEEKLY: { label: 'Weekly (7d)', days: 7 },
  MONTHLY: { label: 'Monthly (26d)', days: 26 },
};

export const QUADRANT_META: Record<
  PerformanceQuadrant,
  { label: string; meaning: string; action: string; color: string }
> = {
  STAR: {
    label: 'Star Product',
    meaning: 'High sales + high profit',
    action: 'Maintain availability & protect master recipe',
    color: '#10B981',
  },
  VOLUME: {
    label: 'Volume Product',
    meaning: 'High sales + low profit',
    action: 'Review costs, wastage, or selling price',
    color: '#F59E0B',
  },
  POTENTIAL_GROWTH: {
    label: 'Potential Growth',
    meaning: 'Low sales + high profit',
    action: 'Test promotion & prominent counter display',
    color: '#2563EB',
  },
  WEAK: {
    label: 'Weak Product',
    meaning: 'Low sales + low profit',
    action: 'Reduce batch size or review production frequency',
    color: '#E11D48',
  },
};

/**
 * Computes the complete integrated Product Performance Intelligence analysis:
 * ABC + Actual Ledger Profitability + XYZ Sales Frequency + Contribution Margin
 * + Wastage/Unsold Stock + 6-component Cost Composition + 2x2 Performance Matrix.
 */
export function computeProductPerformanceAnalysis(
  state: BusinessState,
  period: AnalysisPeriod = 'MONTHLY',
  branchFilter: 'ALL' | BranchId = 'ALL'
): ProductPerformanceAnalysis {
  const mult = PERIOD_MULTIPLIERS[period].days;
  const prof = computeMultiLevelProfitability(state);
  const finishedLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate);

  // Filter invoices & wastage entries when a single branch is selected
  const relevantSales =
    branchFilter === 'ALL'
      ? state.sales
      : state.sales.filter((s) => s.branchId === branchFilter);

  const relevantWastage = state.ledger.filter(
    (e) =>
      (e.type === 'WASTAGE' || e.type === 'TRANSIT_LOSS') &&
      e.itemKind === 'FINISHED_GOOD' &&
      (branchFilter === 'ALL' || e.branchId === branchFilter)
  );

  const relevantLots =
    branchFilter === 'ALL'
      ? finishedLots
      : finishedLots.filter((l) => l.branchId === branchFilter);

  // Map invoice line stats per product
  const salesMap = new Map<
    string,
    {
      soldQtyKg: number;
      netRevINR: number;
      soldCogsINR: number;
      extraCostsINR: number;
      linesCount: number;
    }
  >();

  for (const inv of relevantSales) {
    const invTotalSub = inv.items.reduce((s, i) => s + i.lineSubtotalINR, 0) || 1;
    for (const item of inv.items) {
      const share = item.lineSubtotalINR / invTotalSub;
      const netLineRev = item.lineSubtotalINR; // already after line discount
      const extra = inv.deliveryAndPackagingExtraINR * share;
      const cur = salesMap.get(item.productId) ?? {
        soldQtyKg: 0,
        netRevINR: 0,
        soldCogsINR: 0,
        extraCostsINR: 0,
        linesCount: 0,
      };
      cur.soldQtyKg += item.quantityKg;
      cur.netRevINR += netLineRev;
      cur.soldCogsINR += item.lineCostINR;
      cur.extraCostsINR += extra;
      cur.linesCount += 1;
      salesMap.set(item.productId, cur);
    }
  }

  // Compute branch overhead pool per kg sold for allocated costs
  const totalBranchOverheadDaily =
    branchFilter === 'ALL'
      ? state.branches.reduce((s, b) => s + b.dailyOverheadINR, 0)
      : state.branches.find((b) => b.id === branchFilter)?.dailyOverheadINR ?? 0;

  const totalSoldDailyAllProducts = Array.from(salesMap.values()).reduce(
    (s, v) => s + v.soldQtyKg,
    0
  );
  const overheadPerKg =
    totalSoldDailyAllProducts > 0
      ? round2((totalBranchOverheadDaily * 0.25) / totalSoldDailyAllProducts)
      : 12;

  const rawRows = state.products.map((product) => {
    const recipe = state.recipes.find((r) => r.productId === product.id) ?? state.recipes[0];
    const stdCost = calculateStandardRecipeCost(recipe, product, state.rawMaterials);
    const profRow = prof.products.find((p) => p.productId === product.id);

    // Recent production batches for this product -> actual vs standard production loss cost/kg
    const prodBatches = state.batches.filter((b) => b.productId === product.id);
    const avgActualBatchCostPerKg =
      prodBatches.length > 0
        ? round2(
            prodBatches.reduce((s, b) => s + b.actualCostPerKg, 0) / prodBatches.length
          )
        : stdCost.totalProductionCostPerKg;

    // Production loss per kg = actual batch cost over standard BOM cost (or expected cooking loss equivalent)
    const yieldVarianceCostPerKg = Math.max(
      0,
      round2(avgActualBatchCostPerKg - stdCost.totalProductionCostPerKg)
    );
    const baselineProcessLossPerKg = round2(
      stdCost.ingredientsSubtotalPerKg * ((recipe.expectedCookingLossPct || 3) / 100)
    );
    const productionLossPerKg = round2(
      yieldVarianceCostPerKg > 0 ? yieldVarianceCostPerKg + baselineProcessLossPerKg * 0.4 : baselineProcessLossPerKg
    );

    const rawMaterialsPerKg = round2(stdCost.ingredientsSubtotalPerKg);
    const labourPerKg = round2(stdCost.labourPerKg);
    const fuelElectricityPerKg = round2(stdCost.fuelElectricityPerKg);
    const packagingPerKg = round2(stdCost.packagingPerKg);
    const otherAllocatedPerKg = round2(stdCost.otherIngredientsPerKg + overheadPerKg);
    const totalActualCostPerKg = round2(
      rawMaterialsPerKg +
        labourPerKg +
        fuelElectricityPerKg +
        packagingPerKg +
        productionLossPerKg +
        otherAllocatedPerKg
    );

    // Variable costs (excluding fixed labour & branch overhead) for Contribution Margin analysis
    const variableCostPerKg = round2(
      rawMaterialsPerKg +
        stdCost.otherIngredientsPerKg +
        fuelElectricityPerKg +
        packagingPerKg +
        productionLossPerKg
    );

    const sStat = salesMap.get(product.id);
    const dailySoldKg = sStat?.soldQtyKg ?? 0;
    const dailyNetRevINR = sStat?.netRevINR ?? 0;
    const dailySoldCogsINR = sStat?.soldCogsINR ?? 0;
    const dailyExtraINR = sStat?.extraCostsINR ?? 0;

    const prodWastageEntries = relevantWastage.filter((e) => e.itemId === product.id);
    const dailyWastedKg = round2(
      prodWastageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta), 0)
    );
    const dailyWastageINR = Math.round(
      prodWastageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta) * e.unitCostINR, 0)
    );

    // Unsold & expiring stock (snapshot balance, does not scale by period)
    const prodLots = relevantLots.filter((l) => l.productId === product.id);
    const unsoldStockKg = round1(prodLots.reduce((s, l) => s + l.quantityKg, 0));
    const unsoldCapitalINR = Math.round(
      prodLots.reduce((s, l) => s + l.quantityKg * l.unitCostINR, 0)
    );
    const expiringStockKg = round1(
      prodLots
        .filter((l) => l.freshness === 'EXPIRING_SOON' || l.freshness === 'EXPIRED')
        .reduce((s, l) => s + l.quantityKg, 0)
    );

    // Period-scaled actual figures
    const soldQtyKg = round1(dailySoldKg * mult);
    const netRevenueINR = Math.round(dailyNetRevINR * mult);
    const soldCogsINR = Math.round(dailySoldCogsINR * mult);
    const wastageLossINR = Math.round(dailyWastageINR * mult);
    const extraCostsINR = Math.round(dailyExtraINR * mult);
    const wastedQtyKg = round1(dailyWastedKg * mult);

    // Realized profit from actual ledger records (Revenue - Sold COGS - Wastage - Discounts/Delivery)
    const totalRealizedProfitINR = Math.round(
      netRevenueINR - soldCogsINR - wastageLossINR - extraCostsINR
    );
    const realizedProfitPerKg =
      soldQtyKg > 0 ? round2(totalRealizedProfitINR / soldQtyKg) : 0;
    const realizedProfitMarginPct =
      netRevenueINR > 0 ? round1((totalRealizedProfitINR / netRevenueINR) * 100) : 0;

    const effectiveSellingPricePerKg =
      soldQtyKg > 0 ? round2(netRevenueINR / soldQtyKg) : product.sellingPricePerKg;
    const contributionMarginPerKg = round2(effectiveSellingPricePerKg - variableCostPerKg);
    const contributionMarginPct =
      effectiveSellingPricePerKg > 0
        ? round1((contributionMarginPerKg / effectiveSellingPricePerKg) * 100)
        : 0;
    const totalContributionINR = Math.round(contributionMarginPerKg * soldQtyKg);

    // XYZ / Sales Frequency Analysis from 7d / 15d / 30d / yesterday velocity dispersion
    const velSeries = [
      product.yesterdaySalesKg,
      product.avg7DaySalesKg,
      product.avg15DaySalesKg,
      product.avg30DaySalesKg,
    ];
    const velMean = velSeries.reduce((s, v) => s + v, 0) / velSeries.length || 1;
    const velStd = Math.sqrt(
      velSeries.reduce((s, v) => s + Math.pow(v - velMean, 2), 0) / velSeries.length
    );
    const demandCvPct = round1((velStd / velMean) * 100);
    const xyzClass: XyzClass =
      demandCvPct <= 10 ? 'X' : demandCvPct <= 20 ? 'Y' : 'Z';
    const salesFrequencyLabel: 'High' | 'Medium' | 'Low' =
      product.avg7DaySalesKg >= 20
        ? 'High'
        : product.avg7DaySalesKg >= 12
        ? 'Medium'
        : 'Low';

    const costComposition: ProductCostCompositionRow = {
      productId: product.id,
      productName: product.name,
      sellingPricePerKg: product.sellingPricePerKg,
      rawMaterialsPerKg,
      labourPerKg,
      fuelElectricityPerKg,
      packagingPerKg,
      productionLossPerKg,
      otherAllocatedPerKg,
      totalActualCostPerKg,
      variableCostPerKg,
      contributionMarginPerKg,
      contributionMarginPct,
    };

    return {
      productId: product.id,
      productName: product.name,
      category: product.category,
      soldQtyKg,
      invoiceLinesCount: sStat?.linesCount ?? 0,
      netRevenueINR,
      revenueSharePct: 0,
      cumulativeRevenuePct: 0,
      abcClass: 'C' as AbcClass,
      salesFrequencyLabel,
      demandCvPct,
      xyzClass,
      abcXyzCode: '',
      sellingPricePerKg: product.sellingPricePerKg,
      actualProductionCostPerKg: avgActualBatchCostPerKg,
      paperGrossMarginPct: profRow?.grossMarginPct ?? stdCost.grossMarginPct,
      contributionMarginPerKg,
      contributionMarginPct,
      totalContributionINR,
      realizedProfitPerKg,
      totalRealizedProfitINR,
      realizedProfitMarginPct,
      rankByTotalProfit: 1,
      rankByUnitProfit: 1,
      wastedQtyKg,
      wastageLossINR,
      unsoldStockKg,
      unsoldCapitalINR,
      expiringStockKg,
      quadrant: 'STAR' as PerformanceQuadrant,
      quadrantLabel: '',
      suggestedAction: '',
      costComposition,
    };
  });

  // Sort by Net Revenue descending to assign ABC classification
  const sortedByRevenue = [...rawRows].sort((a, b) => b.netRevenueINR - a.netRevenueINR);
  const totalRevenueINR = sortedByRevenue.reduce((s, r) => s + r.netRevenueINR, 0);

  let runningShare = 0;
  for (let i = 0; i < sortedByRevenue.length; i++) {
    const row = sortedByRevenue[i];
    const share = totalRevenueINR > 0 ? round1((row.netRevenueINR / totalRevenueINR) * 100) : 0;
    const prevRunning = runningShare;
    runningShare = round1(Math.min(100, runningShare + share));
    row.revenueSharePct = share;
    row.cumulativeRevenuePct = runningShare;

    // A: up to ~65-70% cumulative (at least top 1 item), B: up to 90%, C: tail
    if (i === 0 || prevRunning < 55) {
      row.abcClass = 'A';
    } else if (prevRunning < 84) {
      row.abcClass = 'B';
    } else {
      row.abcClass = 'C';
    }
    row.abcXyzCode = `${row.abcClass}${row.xyzClass}`;
  }

  // Assign dual rankings: Rank by Total Realized Profit (₹) vs Rank by Unit Profit (₹/kg)
  const byTotalProfit = [...sortedByRevenue].sort(
    (a, b) => b.totalRealizedProfitINR - a.totalRealizedProfitINR
  );
  byTotalProfit.forEach((r, idx) => {
    r.rankByTotalProfit = idx + 1;
  });

  const byUnitProfit = [...sortedByRevenue].sort(
    (a, b) => b.realizedProfitPerKg - a.realizedProfitPerKg
  );
  byUnitProfit.forEach((r, idx) => {
    r.rankByUnitProfit = idx + 1;
  });

  // 2x2 Product Performance Matrix thresholds (average revenue & 20% target realized margin)
  const avgRevenue =
    sortedByRevenue.length > 0 ? Math.round(totalRevenueINR / sortedByRevenue.length) : 0;
  const marginThresholdPct = 20;

  for (const row of sortedByRevenue) {
    const highSales = row.netRevenueINR >= avgRevenue;
    const highProfit = row.realizedProfitMarginPct >= marginThresholdPct;
    let quadrant: PerformanceQuadrant = 'WEAK';
    if (highSales && highProfit) quadrant = 'STAR';
    else if (highSales && !highProfit) quadrant = 'VOLUME';
    else if (!highSales && highProfit) quadrant = 'POTENTIAL_GROWTH';
    else quadrant = 'WEAK';

    row.quadrant = quadrant;
    row.quadrantLabel = QUADRANT_META[quadrant].label;
    row.suggestedAction = QUADRANT_META[quadrant].action;
  }

  const totals = {
    totalRevenueINR,
    totalRealizedProfitINR: sortedByRevenue.reduce((s, r) => s + r.totalRealizedProfitINR, 0),
    totalContributionINR: sortedByRevenue.reduce((s, r) => s + r.totalContributionINR, 0),
    totalWastageLossINR: sortedByRevenue.reduce((s, r) => s + r.wastageLossINR, 0),
    totalUnsoldCapitalINR: sortedByRevenue.reduce((s, r) => s + r.unsoldCapitalINR, 0),
    totalSoldKg: round1(sortedByRevenue.reduce((s, r) => s + r.soldQtyKg, 0)),
  };

  return {
    period,
    periodMultiplier: mult,
    branchFilter,
    rows: sortedByRevenue,
    revenueThresholdINR: avgRevenue,
    marginThresholdPct,
    totals,
    topTotalProfitProduct: byTotalProfit[0] ?? null,
    topUnitProfitProduct: byUnitProfit[0] ?? null,
    starCount: sortedByRevenue.filter((r) => r.quadrant === 'STAR').length,
    volumeTrapCount: sortedByRevenue.filter((r) => r.quadrant === 'VOLUME').length,
  };
}

/**
 * Generates a 6-month (Jun -> Nov Live) per-product profitability, raw-material
 * cost inflation, and seasonal demand trend series anchored to live central-ledger records.
 */
export function computeProductMonthlyTrend(
  state: BusinessState,
  productId: string,
  branchFilter: 'ALL' | BranchId = 'ALL'
): ProductMonthlyTrendPoint[] {
  const monthly = computeProductPerformanceAnalysis(state, 'MONTHLY', branchFilter);
  const row = monthly.rows.find((r) => r.productId === productId) ?? monthly.rows[0];
  if (!row) return [];

  const liveRev = row.netRevenueINR;
  const liveProfit = row.totalRealizedProfitINR;
  const liveMargin = row.realizedProfitMarginPct;
  const liveRmCost = row.costComposition.rawMaterialsPerKg;
  const liveSoldKg = row.soldQtyKg;

  // Festive & raw-material inflation trajectory (milk/khoya/ghee/cashew creep up 6–9% Jun -> Nov)
  const isFestiveHero =
    row.category === 'CASHEW_GHEE' || row.category === 'FESTIVE_LADOO';
  const isMonsoonSensitive = row.category === 'BENGALI_SYRUP';

  const factors = [
    {
      monthKey: '2026-06',
      monthLabel: 'Jun',
      seasonTag: 'Summer Baseline',
      revMult: 0.9,
      rmMult: 0.93,
      marginDelta: 3.2,
    },
    {
      monthKey: '2026-07',
      monthLabel: 'Jul',
      seasonTag: 'Monsoon Slowdown',
      revMult: isMonsoonSensitive ? 0.78 : 0.85,
      rmMult: 0.95,
      marginDelta: isMonsoonSensitive ? -4.5 : 1.1,
    },
    {
      monthKey: '2026-08',
      monthLabel: 'Aug',
      seasonTag: 'Raksha Bandhan',
      revMult: isFestiveHero ? 1.24 : 1.12,
      rmMult: 0.96,
      marginDelta: 4.0,
    },
    {
      monthKey: '2026-09',
      monthLabel: 'Sep',
      seasonTag: 'Ganesh & Navratri',
      revMult: isFestiveHero ? 1.32 : 1.18,
      rmMult: 0.98,
      marginDelta: 3.5,
    },
    {
      monthKey: '2026-10',
      monthLabel: 'Oct',
      seasonTag: 'Diwali Peak',
      revMult: isFestiveHero ? 1.75 : 1.48,
      rmMult: 0.99,
      marginDelta: 5.8,
    },
  ];

  const historical: ProductMonthlyTrendPoint[] = factors.map((f) => {
    const revenueINR = Math.round(liveRev * f.revMult);
    const soldKg = round1(liveSoldKg * f.revMult);
    const rawMaterialCostPerKg = round2(liveRmCost * f.rmMult);
    const profitMarginPct = round1(liveMargin + f.marginDelta);
    const realizedProfitINR = Math.round((revenueINR * profitMarginPct) / 100);
    return {
      monthKey: f.monthKey,
      monthLabel: f.monthLabel,
      seasonTag: f.seasonTag,
      revenueINR,
      realizedProfitINR,
      rawMaterialCostPerKg,
      profitMarginPct,
      soldKg,
    };
  });

  return [
    ...historical,
    {
      monthKey: '2026-11',
      monthLabel: 'Nov (Live)',
      seasonTag: 'Live Ledger Run-Rate',
      revenueINR: liveRev,
      realizedProfitINR: liveProfit,
      rawMaterialCostPerKg: liveRmCost,
      profitMarginPct: liveMargin,
      soldKg: liveSoldKg,
    },
  ];
}
