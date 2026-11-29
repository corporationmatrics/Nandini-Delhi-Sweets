import {
  computeMultiLevelProfitability,
  deriveFinishedGoodsByBatch,
} from './ledger';
import type { BranchId, BusinessState } from './types';

export interface BranchWasteChartDatum {
  branchId: BranchId;
  branchCode: string;
  branchName: string;
  shortName: string;
  spoilageINR: number;
  transitLossINR: number;
  expiryRiskINR: number;
  totalWasteImpactINR: number;
  spoilageKg: number;
  transitLossKg: number;
  expiryRiskKg: number;
  totalWasteKg: number;
  wastePctOfRevenue: number;
  topWastedProduct: string;
}

export interface MonthlyProfitabilityDatum {
  monthKey: string;
  monthLabel: string;
  seasonTag: string;
  revenueINR: number;
  cogsINR: number;
  wastageINR: number;
  overheadINR: number;
  netProfitINR: number;
  netMarginPct: number;
  isLiveMonth: boolean;
}

/**
 * Pure derivation of Waste by Branch from the append-only central stock ledger
 * and live batch shelf-life status. Separates realized spoilage, transit shortages,
 * and currently expiring/expired at-risk inventory per branch.
 */
export function computeWasteByBranchData(state: BusinessState): BranchWasteChartDatum[] {
  const prof = computeMultiLevelProfitability(state);
  const finishedLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate);

  return state.branches.map((branch) => {
    const branchLedger = state.ledger.filter((e) => e.branchId === branch.id);

    const spoilageEntries = branchLedger.filter((e) => e.type === 'WASTAGE');
    const transitEntries = branchLedger.filter((e) => e.type === 'TRANSIT_LOSS');
    const riskLots = finishedLots.filter(
      (l) => l.branchId === branch.id && (l.freshness === 'EXPIRING_SOON' || l.freshness === 'EXPIRED')
    );

    const spoilageKg =
      Math.round(spoilageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta), 0) * 10) / 10;
    const spoilageINR = Math.round(
      spoilageEntries.reduce((s, e) => s + Math.abs(e.quantityDelta) * e.unitCostINR, 0)
    );

    const transitLossKg =
      Math.round(transitEntries.reduce((s, e) => s + Math.abs(e.quantityDelta), 0) * 10) / 10;
    const transitLossINR = Math.round(
      transitEntries.reduce((s, e) => s + Math.abs(e.quantityDelta) * e.unitCostINR, 0)
    );

    const expiryRiskKg =
      Math.round(riskLots.reduce((s, l) => s + l.quantityKg, 0) * 10) / 10;
    const expiryRiskINR = Math.round(
      riskLots.reduce((s, l) => s + l.quantityKg * l.unitCostINR, 0)
    );

    // Identify top wasted or at-risk product in this branch
    const productLossMap = new Map<string, number>();
    for (const e of [...spoilageEntries, ...transitEntries]) {
      const loss = Math.abs(e.quantityDelta) * e.unitCostINR;
      productLossMap.set(e.itemName, (productLossMap.get(e.itemName) ?? 0) + loss);
    }
    for (const l of riskLots) {
      const loss = l.quantityKg * l.unitCostINR;
      productLossMap.set(l.productName, (productLossMap.get(l.productName) ?? 0) + loss);
    }
    let topWastedProduct = 'None';
    let maxLoss = 0;
    for (const [name, loss] of productLossMap.entries()) {
      if (loss > maxLoss) {
        maxLoss = loss;
        topWastedProduct = name;
      }
    }

    const branchProf = prof.branches.find((b) => b.branchId === branch.id);
    const branchRev = branchProf?.revenueINR ?? 0;
    const realizedWasteINR = spoilageINR + transitLossINR;
    const wastePctOfRevenue =
      branchRev > 0 ? Math.round((realizedWasteINR / branchRev) * 1000) / 10 : 0;

    const shortName =
      branch.id === 'MAIN'
        ? 'Main HQ-01'
        : branch.id === 'BRANCH_A'
        ? 'Branch A'
        : 'Branch B';

    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      shortName,
      spoilageINR,
      transitLossINR,
      expiryRiskINR,
      totalWasteImpactINR: spoilageINR + transitLossINR + expiryRiskINR,
      spoilageKg,
      transitLossKg,
      expiryRiskKg,
      totalWasteKg: Math.round((spoilageKg + transitLossKg + expiryRiskKg) * 10) / 10,
      wastePctOfRevenue,
      topWastedProduct,
    };
  });
}

/**
 * Pure 6-month profitability trend series (Jun -> Nov Live).
 * Months Jun-Oct model seasonal Indian sweet-shop revenue/wastage multipliers anchored to
 * the branch's live unit economics, while Nov (Live) reflects the exact live ledger run-rate
 * (daily realized metrics scaled to a 30-day monthly equivalent) so live POS sales, wastage,
 * and expenses immediately move the November data point.
 */
export function computeMonthlyProfitabilityTrends(
  state: BusinessState,
  branchFilter: 'ALL' | BranchId = 'ALL'
): MonthlyProfitabilityDatum[] {
  const prof = computeMultiLevelProfitability(state);

  let liveRevDaily = prof.totals.totalRevenueINR;
  let liveCogsDaily = prof.totals.totalSoldCogsINR;
  let liveWasteDaily = prof.totals.totalWastageLossINR;
  let liveOverheadDaily = prof.totals.totalExpensesINR;

  if (branchFilter !== 'ALL') {
    const bRow = prof.branches.find((b) => b.branchId === branchFilter);
    liveRevDaily = bRow?.revenueINR ?? 0;
    liveCogsDaily = bRow?.cogsINR ?? 0;
    liveWasteDaily = bRow?.wastageAndTransitLossINR ?? 0;
    liveOverheadDaily = bRow?.branchOverheadINR ?? 0;
  }

  // Monthly scale factor (26 active trading days/month) for realistic monthly executive P&L view
  const TRADING_DAYS = 26;
  const novRev = Math.round(liveRevDaily * TRADING_DAYS);
  const novCogs = Math.round(liveCogsDaily * TRADING_DAYS);
  const novWaste = Math.round(liveWasteDaily * TRADING_DAYS);
  const novOverhead = Math.round(liveOverheadDaily * TRADING_DAYS);
  const novProfit = novRev - novCogs - novWaste - novOverhead;
  const novMargin = novRev > 0 ? Math.round((novProfit / novRev) * 1000) / 10 : 0;

  // Seasonal sweet shop profile prior to Nov (Live):
  // Jun: Summer baseline, Jul: Monsoon slower footfall & higher spoilage,
  // Aug: Raksha Bandhan surge, Sep: Ganesh Chaturthi & wedding start,
  // Oct: Diwali festival peak (highest volume & lowest wastage ratio)
  const historyFactors: Array<{
    monthKey: string;
    monthLabel: string;
    seasonTag: string;
    revMult: number;
    cogsRatioAdj: number;
    wasteMult: number;
    overheadMult: number;
  }> = [
    {
      monthKey: '2026-06',
      monthLabel: 'Jun',
      seasonTag: 'Summer Baseline',
      revMult: 0.92,
      cogsRatioAdj: 0.98,
      wasteMult: 0.72,
      overheadMult: 0.94,
    },
    {
      monthKey: '2026-07',
      monthLabel: 'Jul',
      seasonTag: 'Monsoon Slowdown',
      revMult: 0.84,
      cogsRatioAdj: 1.01,
      wasteMult: 0.95,
      overheadMult: 0.95,
    },
    {
      monthKey: '2026-08',
      monthLabel: 'Aug',
      seasonTag: 'Raksha Bandhan',
      revMult: 1.16,
      cogsRatioAdj: 0.96,
      wasteMult: 0.58,
      overheadMult: 0.98,
    },
    {
      monthKey: '2026-09',
      monthLabel: 'Sep',
      seasonTag: 'Ganesh & Navratri',
      revMult: 1.24,
      cogsRatioAdj: 0.95,
      wasteMult: 0.52,
      overheadMult: 1.0,
    },
    {
      monthKey: '2026-10',
      monthLabel: 'Oct',
      seasonTag: 'Diwali Peak',
      revMult: 1.62,
      cogsRatioAdj: 0.93,
      wasteMult: 0.42,
      overheadMult: 1.08,
    },
  ];

  const baseCogsRatio = novRev > 0 ? novCogs / novRev : 0.65;

  const historicalRows: MonthlyProfitabilityDatum[] = historyFactors.map((f) => {
    const revenueINR = Math.round(novRev * f.revMult);
    const cogsINR = Math.round(revenueINR * Math.min(0.85, baseCogsRatio * f.cogsRatioAdj));
    const wastageINR = Math.round(novWaste * f.wasteMult);
    const overheadINR = Math.round(novOverhead * f.overheadMult);
    const netProfitINR = revenueINR - cogsINR - wastageINR - overheadINR;
    const netMarginPct =
      revenueINR > 0 ? Math.round((netProfitINR / revenueINR) * 1000) / 10 : 0;

    return {
      monthKey: f.monthKey,
      monthLabel: f.monthLabel,
      seasonTag: f.seasonTag,
      revenueINR,
      cogsINR,
      wastageINR,
      overheadINR,
      netProfitINR,
      netMarginPct,
      isLiveMonth: false,
    };
  });

  return [
    ...historicalRows,
    {
      monthKey: '2026-11',
      monthLabel: 'Nov (Live)',
      seasonTag: 'Live Ledger Run-Rate',
      revenueINR: novRev,
      cogsINR: novCogs,
      wastageINR: novWaste,
      overheadINR: novOverhead,
      netProfitINR: novProfit,
      netMarginPct: novMargin,
      isLiveMonth: true,
    },
  ];
}
