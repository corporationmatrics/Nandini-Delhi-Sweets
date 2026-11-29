import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBatchVariance,
  calculateStandardRecipeCost,
  computeCampaignROI,
  computeMultiLevelProfitability,
  computeProductionForecast,
  computeRawMaterialPurchasePlan,
  deriveFinishedGoodsByBatch,
  deriveRawMaterialStock,
  generateProactiveInsights,
} from './ledger';
import { INITIAL_BUSINESS_STATE } from './seedData';

test('Kaju Katli standard recipe cost matches exact ₹530 cost / ₹750 selling / 29.33% gross margin', () => {
  const product = INITIAL_BUSINESS_STATE.products.find((p) => p.id === 'prod-kaju-katli')!;
  const recipe = INITIAL_BUSINESS_STATE.recipes.find((r) => r.productId === 'prod-kaju-katli')!;
  const breakdown = calculateStandardRecipeCost(recipe, product, INITIAL_BUSINESS_STATE.rawMaterials);

  assert.equal(breakdown.totalProductionCostPerKg, 530);
  assert.equal(breakdown.sellingPricePerKg, 750);
  assert.equal(breakdown.grossContributionPerKg, 220);
  assert.equal(breakdown.grossMarginPct, 29.33);
});

test('Batch variance analysis correctly separates cooking, handling, and unexplained variance (100 -> 91 kg)', () => {
  const result = analyzeBatchVariance({
    expectedOutputKg: 100,
    actualOutputKg: 91,
    cookingLossKg: 3,
    handlingLossKg: 2,
    ingredientCostsINR: 28000,
    conversionCostPerKg: 64,
  });

  assert.equal(result.totalShortfallKg, 9);
  assert.equal(result.cookingLossKg, 3);
  assert.equal(result.handlingLossKg, 2);
  assert.equal(result.unexplainedVarianceKg, 4);
  assert.equal(result.yieldEfficiencyPct, 91);
  assert.equal(result.varianceAlert, true);
});

test('Raw material and finished goods balances are derived strictly from append-only ledger', () => {
  // Sugar: +210 GRN - 35.4 - 33.9 - 30.6 - 25.8 = 84.3 kg
  const sugarStock = deriveRawMaterialStock(INITIAL_BUSINESS_STATE.ledger, 'rm-sugar');
  assert.equal(sugarStock, 84.3);

  // Branch A Gulab Jamun: +40 transfer in - 26 sold = 14 kg
  const branchALots = deriveFinishedGoodsByBatch(
    INITIAL_BUSINESS_STATE.ledger,
    INITIAL_BUSINESS_STATE.todayDate,
    'BRANCH_A'
  );
  const gjBranchA = branchALots.find((l) => l.productId === 'prod-gulab-jamun');
  assert.ok(gjBranchA);
  assert.equal(gjBranchA.quantityKg, 14);
  assert.equal(gjBranchA.freshness, 'FRESH');

  // Expired Rasgulla lot at Branch B is flagged as EXPIRED
  const branchBLots = deriveFinishedGoodsByBatch(
    INITIAL_BUSINESS_STATE.ledger,
    INITIAL_BUSINESS_STATE.todayDate,
    'BRANCH_B'
  );
  const expiredLot = branchBLots.find((l) => l.batchId === 'BCH-2026-1125-09');
  assert.ok(expiredLot);
  assert.equal(expiredLot.freshness, 'EXPIRED');
  assert.equal(expiredLot.quantityKg, 6); // 22 produced - 16 wasted = 6 remaining expired
});

test('Diwali campaign ROI matches exact brief calculation (₹27k before ads, ₹17k after ads)', () => {
  const diwali = INITIAL_BUSINESS_STATE.campaigns.find((c) => c.id === 'cmp-diwali')!;
  const metrics = computeCampaignROI(diwali);

  assert.equal(metrics.contributionBeforeAdsINR, 27000);
  assert.equal(metrics.contributionAfterAdsINR, 17000);
  assert.equal(metrics.roas, 9);
  assert.equal(metrics.avgOrderValueINR, 600);
  assert.equal(metrics.incrementalRevenueINR, 52000);
});

test('Demand forecast scales upward for Diwali Festival vs Regular Weekday and generates purchase plan', () => {
  const weekday = computeProductionForecast(INITIAL_BUSINESS_STATE, 'weekday');
  const festival = computeProductionForecast(INITIAL_BUSINESS_STATE, 'festival');

  const gjWeekday = weekday.find((f) => f.productId === 'prod-gulab-jamun')!;
  const gjFestival = festival.find((f) => f.productId === 'prod-gulab-jamun')!;
  assert.ok(gjFestival.suggestedProductionKg > gjWeekday.suggestedProductionKg);

  const purchasePlan = computeRawMaterialPurchasePlan(INITIAL_BUSINESS_STATE, 'festival');
  const khoyaPlan = purchasePlan.find((p) => p.rawMaterialId === 'rm-khoya')!;
  assert.ok(khoyaPlan.recommendedPurchaseQty > 0);
});

test('Multi-level profitability flags Rasgulla as high-volume low-realized-profit trap and produces proactive insights', () => {
  const prof = computeMultiLevelProfitability(INITIAL_BUSINESS_STATE);
  const rasgulla = prof.products.find((p) => p.productId === 'prod-rasgulla')!;
  const kaju = prof.products.find((p) => p.productId === 'prod-kaju-katli')!;

  assert.equal(rasgulla.trapFlag, true);
  assert.ok(kaju.realizedNetMarginPct > rasgulla.realizedNetMarginPct);

  const insights = generateProactiveInsights(INITIAL_BUSINESS_STATE);
  assert.ok(insights.some((i) => i.category === 'Raw Material Variance'));
  assert.ok(insights.some((i) => i.category === 'Unsold Inventory'));
  assert.ok(insights.some((i) => i.category === 'Sales Opportunity'));
  assert.ok(insights.some((i) => i.category === 'Profit Opportunity'));
});
