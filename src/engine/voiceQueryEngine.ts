import {
  computeCampaignROI,
  computeMultiLevelProfitability,
  computeProductionForecast,
  computeRawMaterialPurchasePlan,
  deriveFinishedGoodsByBatch,
  formatINR,
} from './ledger';
import type { BusinessState, ForecastScenario, ModuleId } from './types';

export type VoiceMetricIntent =
  | 'PROFITABILITY'
  | 'WASTE_LEVELS'
  | 'SALES_VELOCITY'
  | 'RAW_MATERIALS_PURCHASE'
  | 'PRODUCTION_VARIANCE'
  | 'CAMPAIGN_ROI'
  | 'BRANCH_COMPARISON';

export interface VoiceMetricItem {
  label: string;
  value: string;
  sub?: string;
  tone?: 'positive' | 'warning' | 'negative' | 'neutral';
}

export interface VoiceMetricResult {
  intent: VoiceMetricIntent;
  badge: string;
  title: string;
  headlineLabel: string;
  headlineValue: string;
  headlineTone: 'positive' | 'warning' | 'negative' | 'neutral';
  summary: string;
  metrics: VoiceMetricItem[];
  targetModule: ModuleId;
  targetLabel: string;
}

const INTENT_RULES: Array<{ intent: VoiceMetricIntent; patterns: RegExp[] }> = [
  {
    intent: 'WASTE_LEVELS',
    patterns: [
      /\bwast(e|age|ed)\b/i,
      /\bspoil(ed|age)?\b/i,
      /\bexpir(ed|y|ing)\b/i,
      /\btransit loss\b/i,
      /\bscrap\b/i,
      /\bunsold\b/i,
      /खराब/,
      /बर्बाद/,
      /नुकसान/,
      /एक्सपायर/,
    ],
  },
  {
    intent: 'PROFITABILITY',
    patterns: [
      /\bprofit(able|ability|s)?\b/i,
      /\bmargin(s)?\b/i,
      /\bp&l\b/i,
      /\blosing money\b/i,
      /\bloss(es)?\b/i,
      /\bnet income\b/i,
      /\bcontribution\b/i,
      /\btrap\b/i,
      /मुनाफा/,
      /लाभ/,
      /घाटे/,
      /घाटा/,
      /कमाई/,
    ],
  },
  {
    intent: 'RAW_MATERIALS_PURCHASE',
    patterns: [
      /\bpurchase\b/i,
      /\bbuy\b/i,
      /\braw material(s)?\b/i,
      /\b(milk|khoya|mawa|ghee|cashew|besan|maida)\b/i,
      /\breorder\b/i,
      /\bsupplier(s)?\b/i,
      /दूध/,
      /खोया/,
      /मावा/,
      /घी/,
      /खरीद/,
    ],
  },
  {
    intent: 'PRODUCTION_VARIANCE',
    patterns: [
      /\bproduction\b/i,
      /\bmanufactur(e|ing)\b/i,
      /\bbatch(es)?\b/i,
      /\byield\b/i,
      /\bvariance\b/i,
      /\bhalwai\b/i,
      /\bsugar\b/i,
      /\bcooking loss\b/i,
      /उत्पादन/,
      /बैच/,
      /चीनी/,
    ],
  },
  {
    intent: 'CAMPAIGN_ROI',
    patterns: [
      /\bcampaign(s)?\b/i,
      /\bmarketing\b/i,
      /\bad(s|vertising)?\b/i,
      /\broi\b/i,
      /\broas\b/i,
      /\bdiwali\b/i,
      /\bwhatsapp\b/i,
      /\bpromo(tion)?\b/i,
      /विज्ञापन/,
      /कैंपेन/,
    ],
  },
  {
    intent: 'BRANCH_COMPARISON',
    patterns: [
      /\bbranch(es)?\b/i,
      /\btransfer(s)?\b/i,
      /\bpandri\b/i,
      /\bcivil lines\b/i,
      /\boutlet(s)?\b/i,
      /ब्रांच/,
      /शाखा/,
    ],
  },
  {
    intent: 'SALES_VELOCITY',
    patterns: [
      /\bsale(s)?\b/i,
      /\bsold\b/i,
      /\brevenue\b/i,
      /\btop selling\b/i,
      /\bbest ?selling\b/i,
      /\bdemand\b/i,
      /बिक्री/,
      /सेल/,
      /बेचा/,
    ],
  },
];

export function detectVoiceMetricIntent(query: string): VoiceMetricIntent | null {
  const normalized = query.trim();
  if (!normalized) return null;

  // Score intents so specific multi-signal queries (e.g., "which branch has most waste") route accurately
  let bestIntent: VoiceMetricIntent | null = null;
  let bestScore = 0;

  for (const rule of INTENT_RULES) {
    let score = 0;
    for (const pattern of rule.patterns) {
      if (pattern.test(normalized)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIntent = rule.intent;
    }
  }

  return bestIntent;
}

export function parseVoiceMetricQuery(
  query: string,
  state: BusinessState,
  scenario: ForecastScenario
): VoiceMetricResult | null {
  const intent = detectVoiceMetricIntent(query);
  if (!intent) return null;

  const prof = computeMultiLevelProfitability(state);
  const finishedLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate);

  if (intent === 'PROFITABILITY') {
    const sortedBranches = [...prof.branches].sort((a, b) => b.netProfitINR - a.netProfitINR);
    const bestBranch = sortedBranches[0];
    const worstBranch = sortedBranches[sortedBranches.length - 1];
    const topProduct = [...prof.products].sort(
      (a, b) => b.realizedNetProfitINR - a.realizedNetProfitINR
    )[0];
    const lowestProduct = [...prof.products].sort(
      (a, b) => a.realizedNetProfitINR - b.realizedNetProfitINR
    )[0];

    return {
      intent,
      badge: 'Profitability Query',
      title: 'Realized Profitability & Margin Breakdown',
      headlineLabel: 'Overall Realized Net Profit',
      headlineValue: `${formatINR(prof.totals.realizedNetProfitINR)} (${prof.totals.realizedNetMarginPct}%)`,
      headlineTone: prof.totals.realizedNetProfitINR >= 0 ? 'positive' : 'negative',
      summary: `Across ${formatINR(prof.totals.totalRevenueINR)} in net sales, ${bestBranch?.branchName} leads with ${formatINR(bestBranch?.netProfitINR ?? 0)}, while ${worstBranch?.branchName} trails at ${formatINR(worstBranch?.netProfitINR ?? 0)} due to wastage and overhead.`,
      metrics: [
        {
          label: 'Most Profitable Branch',
          value: formatINR(bestBranch?.netProfitINR ?? 0),
          sub: `${bestBranch?.branchName} (${bestBranch?.netMarginPct}%)`,
          tone: 'positive',
        },
        {
          label: 'Lowest Performing Branch',
          value: formatINR(worstBranch?.netProfitINR ?? 0),
          sub: `${worstBranch?.branchName} (${worstBranch?.netMarginPct}%)`,
          tone: (worstBranch?.netProfitINR ?? 0) < 0 ? 'negative' : 'warning',
        },
        {
          label: 'Top Realized Profit Sweet',
          value: formatINR(topProduct?.realizedNetProfitINR ?? 0),
          sub: `${topProduct?.productName} (${topProduct?.realizedNetMarginPct}% net)`,
          tone: 'positive',
        },
        {
          label: 'Lowest / Margin-Trap Sweet',
          value: formatINR(lowestProduct?.realizedNetProfitINR ?? 0),
          sub: `${lowestProduct?.productName} (${lowestProduct?.realizedNetMarginPct}% net)`,
          tone: (lowestProduct?.realizedNetProfitINR ?? 0) < 0 ? 'negative' : 'warning',
        },
      ],
      targetModule: 'profitability',
      targetLabel: 'Open Cost & Profit Module',
    };
  }

  if (intent === 'WASTE_LEVELS') {
    const wastageByProduct = [...prof.products].sort(
      (a, b) => b.wastageLossINR - a.wastageLossINR
    );
    const worstProduct = wastageByProduct[0];
    const totalWastedKg = Math.round(
      prof.products.reduce((s, p) => s + p.wastedQtyKg, 0) * 10
    ) / 10;
    const worstBranch = [...prof.branches].sort(
      (a, b) => b.wastageAndTransitLossINR - a.wastageAndTransitLossINR
    )[0];
    const expiredKg = Math.round(
      finishedLots
        .filter((l) => l.freshness === 'EXPIRED')
        .reduce((s, l) => s + l.quantityKg, 0) * 10
    ) / 10;
    const expiringSoonKg = Math.round(
      finishedLots
        .filter((l) => l.freshness === 'EXPIRING_SOON')
        .reduce((s, l) => s + l.quantityKg, 0) * 10
    ) / 10;

    return {
      intent,
      badge: 'Waste Levels Query',
      title: 'Wastage, Transit Loss & Expiry Risk Audit',
      headlineLabel: 'Total Wastage & Transit Loss',
      headlineValue: `${formatINR(prof.totals.totalWastageLossINR)} (${totalWastedKg} kg)`,
      headlineTone: prof.totals.totalWastageLossINR > 2000 ? 'negative' : 'warning',
      summary: `${worstBranch?.branchName} accounts for ${formatINR(worstBranch?.wastageAndTransitLossINR ?? 0)} in spoilage & transit losses, led by ${worstProduct?.productName} (${worstProduct?.wastedQtyKg ?? 0} kg wasted). ${expiredKg} kg of expired stock is currently locked from POS billing.`,
      metrics: [
        {
          label: 'Highest Wastage Branch',
          value: formatINR(worstBranch?.wastageAndTransitLossINR ?? 0),
          sub: worstBranch?.branchName,
          tone: 'negative',
        },
        {
          label: 'Most Spoiled Product',
          value: `${worstProduct?.wastedQtyKg ?? 0} kg`,
          sub: `${worstProduct?.productName} (${formatINR(worstProduct?.wastageLossINR ?? 0)})`,
          tone: 'negative',
        },
        {
          label: 'Expiring Within 24h',
          value: `${expiringSoonKg} kg`,
          sub: 'Clearance or transfer rebalance',
          tone: expiringSoonKg > 0 ? 'warning' : 'positive',
        },
        {
          label: 'Expired & POS-Locked',
          value: `${expiredKg} kg`,
          sub: 'Blocked automatically at counter',
          tone: expiredKg > 0 ? 'negative' : 'positive',
        },
      ],
      targetModule: 'finished-goods',
      targetLabel: 'Inspect Finished Goods & Expiry',
    };
  }

  if (intent === 'RAW_MATERIALS_PURCHASE') {
    const plan = computeRawMaterialPurchasePlan(state, scenario);
    const toBuy = plan.filter((p) => p.recommendedPurchaseQty > 0);
    const totalPO = toBuy.reduce((s, p) => s + p.estimatedCostINR, 0);
    const milk = plan.find((p) => p.rawMaterialId === 'rm-milk');
    const khoya = plan.find((p) => p.rawMaterialId === 'rm-khoya');
    const sugar = plan.find((p) => p.rawMaterialId === 'rm-sugar');
    const ghee = plan.find((p) => p.rawMaterialId === 'rm-ghee');

    return {
      intent,
      badge: 'Purchase Plan Query',
      title: 'Tomorrow Raw Material Purchase Recommendations',
      headlineLabel: 'Total Recommended Purchase Order',
      headlineValue: `${formatINR(totalPO)} (${toBuy.length} items)`,
      headlineTone: toBuy.length > 0 ? 'warning' : 'positive',
      summary: `Based on tomorrow's ${scenario} production BOM minus current ledger stock plus safety buffers, prioritize procuring ${toBuy.map((i) => `${i.name} (${i.recommendedPurchaseQty} ${i.unit})`).slice(0, 3).join(', ') || 'routine top-ups'}.`,
      metrics: [
        {
          label: 'Buffalo Milk',
          value: milk && milk.recommendedPurchaseQty > 0 ? `Buy ${milk.recommendedPurchaseQty} L` : 'Sufficient',
          sub: `Stock ${milk?.currentStock ?? 0} L · Need ${milk?.requiredForTomorrow ?? 0} L`,
          tone: milk?.urgency === 'CRITICAL' ? 'negative' : 'neutral',
        },
        {
          label: 'Fresh Khoya (Mawa)',
          value: khoya && khoya.recommendedPurchaseQty > 0 ? `Buy ${khoya.recommendedPurchaseQty} kg` : 'Sufficient',
          sub: `Stock ${khoya?.currentStock ?? 0} kg · Need ${khoya?.requiredForTomorrow ?? 0} kg`,
          tone: khoya?.urgency === 'CRITICAL' ? 'negative' : 'neutral',
        },
        {
          label: 'Refined Sugar',
          value: sugar && sugar.recommendedPurchaseQty > 0 ? `Buy ${sugar.recommendedPurchaseQty} kg` : 'Sufficient',
          sub: `Stock ${sugar?.currentStock ?? 0} kg · Need ${sugar?.requiredForTomorrow ?? 0} kg`,
          tone: sugar?.urgency === 'CRITICAL' ? 'negative' : 'neutral',
        },
        {
          label: 'Pure Desi Ghee',
          value: ghee && ghee.recommendedPurchaseQty > 0 ? `Buy ${ghee.recommendedPurchaseQty} L` : 'Sufficient',
          sub: `Stock ${ghee?.currentStock ?? 0} L · Need ${ghee?.requiredForTomorrow ?? 0} L`,
          tone: ghee?.urgency === 'CRITICAL' ? 'negative' : 'neutral',
        },
      ],
      targetModule: 'raw-materials',
      targetLabel: 'Open Raw Materials & GRN',
    };
  }

  if (intent === 'PRODUCTION_VARIANCE') {
    const forecast = computeProductionForecast(state, scenario);
    const totalPlanKg = forecast.reduce((s, f) => s + f.suggestedProductionKg, 0);
    const totalUnexplainedKg = Math.round(
      state.batches.reduce((s, b) => s + b.unexplainedVarianceKg, 0) * 10
    ) / 10;
    let stdSugar = 0;
    let actSugar = 0;
    for (const b of state.batches) {
      for (const ing of b.ingredientsUsed) {
        if (ing.rawMaterialId === 'rm-sugar') {
          stdSugar += ing.standardQty;
          actSugar += ing.actualQty;
        }
      }
    }
    const sugarVarPct = stdSugar > 0 ? Math.round(((actSugar - stdSugar) / stdSugar) * 1000) / 10 : 0;
    const worstBatch = [...state.batches].sort(
      (a, b) => b.unexplainedVarianceKg - a.unexplainedVarianceKg
    )[0];

    return {
      intent,
      badge: 'Production & Yield Query',
      title: 'Batch Yield Efficiency & Sugar Variance Audit',
      headlineLabel: 'Unexplained Batch Variance',
      headlineValue: `${totalUnexplainedKg} kg across ${state.batches.length} batches`,
      headlineTone: totalUnexplainedKg > 2 ? 'negative' : 'positive',
      summary: `Sugar consumption is running ${sugarVarPct >= 0 ? `+${sugarVarPct}%` : `${sugarVarPct}%`} vs standard BOM. Batch ${worstBatch?.id} (${worstBatch?.productName}) recorded ${worstBatch?.unexplainedVarianceKg} kg unexplained loss (${worstBatch?.actualOutputKg}/${worstBatch?.expectedOutputKg} kg).`,
      metrics: [
        {
          label: 'Sugar Usage Variance',
          value: `${sugarVarPct >= 0 ? '+' : ''}${sugarVarPct}%`,
          sub: `${actSugar.toFixed(1)} kg actual vs ${stdSugar.toFixed(1)} kg std`,
          tone: sugarVarPct > 3 ? 'negative' : 'positive',
        },
        {
          label: 'Highest Variance Batch',
          value: `${worstBatch?.unexplainedVarianceKg ?? 0} kg`,
          sub: `${worstBatch?.id} · ${worstBatch?.headHalwai}`,
          tone: 'warning',
        },
        {
          label: 'Tomorrow Planned Output',
          value: `${totalPlanKg} kg`,
          sub: `Scenario: ${scenario}`,
          tone: 'neutral',
        },
        {
          label: 'Traced Batches Logged',
          value: `${state.batches.length}`,
          sub: 'End-to-end ingredient traceability',
          tone: 'positive',
        },
      ],
      targetModule: 'production',
      targetLabel: 'Open Production & Variance Logs',
    };
  }

  if (intent === 'CAMPAIGN_ROI') {
    const analyzed = state.campaigns.map((c) => ({
      campaign: c,
      metrics: computeCampaignROI(c),
    }));
    const best = [...analyzed].sort(
      (a, b) => b.metrics.contributionAfterAdsINR - a.metrics.contributionAfterAdsINR
    )[0];
    const totalSpend = state.campaigns.reduce((s, c) => s + c.spendINR, 0);
    const totalNetAfterAds = analyzed.reduce((s, a) => s + a.metrics.contributionAfterAdsINR, 0);
    const totalIncrementalProfit = analyzed.reduce((s, a) => s + a.metrics.incrementalProfitINR, 0);

    return {
      intent,
      badge: 'Marketing ROI Query',
      title: 'Campaign Contribution & True Incremental Lift',
      headlineLabel: 'Net Contribution After Ads',
      headlineValue: formatINR(totalNetAfterAds),
      headlineTone: totalNetAfterAds >= 0 ? 'positive' : 'negative',
      summary: `${best?.campaign.name} generated the strongest return at ${formatINR(best?.metrics.contributionAfterAdsINR ?? 0)} net after ${formatINR(best?.campaign.spendINR ?? 0)} spend (${best?.metrics.roas}x ROAS, ${best?.campaign.attributionConfidencePct}% confidence).`,
      metrics: [
        {
          label: 'Best Performing Campaign',
          value: formatINR(best?.metrics.contributionAfterAdsINR ?? 0),
          sub: best?.campaign.name,
          tone: 'positive',
        },
        {
          label: 'Total Ad Spend',
          value: formatINR(totalSpend),
          sub: `${state.campaigns.length} tracked campaigns`,
          tone: 'neutral',
        },
        {
          label: 'True Incremental Profit',
          value: formatINR(totalIncrementalProfit),
          sub: 'Adjusted for normal baseline demand',
          tone: totalIncrementalProfit >= 0 ? 'positive' : 'warning',
        },
        {
          label: 'Best Campaign AOV',
          value: formatINR(best?.metrics.avgOrderValueINR ?? 0),
          sub: `${best?.campaign.ordersAttributed ?? 0} attributed orders`,
          tone: 'neutral',
        },
      ],
      targetModule: 'marketing',
      targetLabel: 'Open Marketing ROI Audit',
    };
  }

  if (intent === 'BRANCH_COMPARISON') {
    const pendingTransfers = state.transfers.filter(
      (t) => t.status === 'REQUESTED' || t.status === 'DISPATCHED'
    ).length;
    const disputedTransfers = state.transfers.filter((t) => t.status === 'DISPUTED').length;
    const leader = [...prof.branches].sort((a, b) => b.netProfitINR - a.netProfitINR)[0];

    return {
      intent,
      badge: 'Branch Comparison Query',
      title: 'Multi-Branch Performance & Transfer Control',
      headlineLabel: 'Top Profitable Branch',
      headlineValue: `${leader?.branchName.split('—')[0].trim()} (${formatINR(leader?.netProfitINR ?? 0)})`,
      headlineTone: 'positive',
      summary: `Comparing all 3 branches after COGS, wastage, transit shortages, and branch overhead. ${pendingTransfers} inter-branch transfers are currently in progress and ${disputedTransfers} flagged for transit shortage.`,
      metrics: [
        ...prof.branches.map((b) => ({
          label: b.branchName,
          value: `${formatINR(b.netProfitINR)} (${b.netMarginPct}%)`,
          sub: `Sales ${formatINR(b.revenueINR)} · Wastage ${formatINR(b.wastageAndTransitLossINR)}`,
          tone: (b.netProfitINR >= 0 ? 'positive' : 'negative') as VoiceMetricItem['tone'],
        })),
        {
          label: 'Active / Disputed Transfers',
          value: `${pendingTransfers} open · ${disputedTransfers} disputed`,
          sub: 'Dual-ledger verified custody',
          tone: disputedTransfers > 0 ? 'warning' : 'neutral',
        },
      ],
      targetModule: 'transfers',
      targetLabel: 'Open Branch Transfers',
    };
  }

  // SALES_VELOCITY
  const byQty = [...prof.products].sort((a, b) => b.soldQtyKg - a.soldQtyKg);
  const byRev = [...prof.products].sort(
    (a, b) => b.grossRevenueINR - b.discountsINR - (a.grossRevenueINR - a.discountsINR)
  );
  const topByQty = byQty[0];
  const topByRev = byRev[0];
  const bestChannel = [...prof.channels].sort((a, b) => b.revenueINR - a.revenueINR)[0];

  return {
    intent: 'SALES_VELOCITY',
    badge: 'Sales Velocity Query',
    title: 'Sales Volume & Top-Performing Mithai',
    headlineLabel: 'Total Net Sales Revenue',
    headlineValue: formatINR(prof.totals.totalRevenueINR),
    headlineTone: 'positive',
    summary: `${topByQty?.productName} leads by volume (${topByQty?.soldQtyKg} kg sold), while ${topByRev?.productName} leads net sales value at ${formatINR((topByRev?.grossRevenueINR ?? 0) - (topByRev?.discountsINR ?? 0))}.`,
    metrics: [
      {
        label: 'Top Sweet by Volume',
        value: `${topByQty?.soldQtyKg ?? 0} kg`,
        sub: `${topByQty?.productName} (${topByQty?.realizedNetMarginPct}% net margin)`,
        tone: 'positive',
      },
      {
        label: 'Top Sweet by Revenue',
        value: formatINR((topByRev?.grossRevenueINR ?? 0) - (topByRev?.discountsINR ?? 0)),
        sub: `${topByRev?.productName} (${topByRev?.soldQtyKg ?? 0} kg)`,
        tone: 'positive',
      },
      {
        label: 'Primary Sales Channel',
        value: formatINR(bestChannel?.revenueINR ?? 0),
        sub: `${bestChannel?.label} (${bestChannel?.ordersCount ?? 0} invoices)`,
        tone: 'neutral',
      },
      {
        label: 'Total Invoices Logged',
        value: `${state.sales.length}`,
        sub: `Discounts given: ${formatINR(prof.totals.totalDiscountsINR)}`,
        tone: 'neutral',
      },
    ],
    targetModule: 'pos',
    targetLabel: 'Open Sales & POS',
  };
}
