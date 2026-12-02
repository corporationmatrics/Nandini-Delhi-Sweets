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

test('Kaju Katli standard recipe cost computes positive gross margin and 21-sweet catalog is loaded', () => {
  assert.equal(INITIAL_BUSINESS_STATE.products.length, 21);
  const cgSweets = INITIAL_BUSINESS_STATE.products.filter((p) => p.category === 'CHHATTISGARHI');
  assert.ok(cgSweets.length >= 6, 'Should include Chhattisgarhi specialty sweets');

  const product = INITIAL_BUSINESS_STATE.products.find((p) => p.id === 'prod-kaju-katli')!;
  const recipe = INITIAL_BUSINESS_STATE.recipes.find((r) => r.productId === 'prod-kaju-katli')!;
  const breakdown = calculateStandardRecipeCost(recipe, product, INITIAL_BUSINESS_STATE.rawMaterials);

  assert.ok(breakdown.totalProductionCostPerKg > 400);
  assert.ok(breakdown.sellingPricePerKg > breakdown.totalProductionCostPerKg);
  assert.equal(
    breakdown.grossContributionPerKg,
    Math.round((breakdown.sellingPricePerKg - breakdown.totalProductionCostPerKg) * 100) / 100
  );
  assert.ok(breakdown.grossMarginPct > 15);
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
  const sugarStock = deriveRawMaterialStock(INITIAL_BUSINESS_STATE.ledger, 'rm-sugar');
  const expectedSugar = INITIAL_BUSINESS_STATE.ledger
    .filter((e) => e.itemKind === 'RAW_MATERIAL' && e.itemId === 'rm-sugar')
    .reduce((s, e) => s + e.quantityDelta, 0);
  assert.equal(sugarStock, Math.round(expectedSugar * 100) / 100);
  assert.ok(sugarStock > 0);

  const mainLots = deriveFinishedGoodsByBatch(
    INITIAL_BUSINESS_STATE.ledger,
    INITIAL_BUSINESS_STATE.todayDate,
    'MAIN'
  );
  assert.ok(mainLots.length >= 4, 'Main kitchen should hold active finished goods lots');
  assert.ok(mainLots.some((l) => l.freshness === 'FRESH'));

  const mainKajuKg = mainLots
    .filter((l) => l.productId === 'prod-kaju-katli' && l.freshness !== 'EXPIRED')
    .reduce((sum, l) => sum + l.quantityKg, 0);
  assert.ok(mainKajuKg > 0, `MAIN should hold fresh Kaju Katli stock, got ${mainKajuKg} kg`);

  const branchALots = deriveFinishedGoodsByBatch(
    INITIAL_BUSINESS_STATE.ledger,
    INITIAL_BUSINESS_STATE.todayDate,
    'BRANCH_A'
  );
  const branchAKajuKg = branchALots
    .filter((l) => l.productId === 'prod-kaju-katli' && l.freshness !== 'EXPIRED')
    .reduce((sum, l) => sum + l.quantityKg, 0);
  const branchAGulabKg = branchALots
    .filter((l) => l.productId === 'prod-gulab-jamun' && l.freshness !== 'EXPIRED')
    .reduce((sum, l) => sum + l.quantityKg, 0);
  assert.ok(branchAKajuKg > 0, `BRANCH_A should hold fresh Kaju Katli stock, got ${branchAKajuKg} kg`);
  assert.ok(branchAGulabKg > 0, `BRANCH_A should hold fresh Gulab Jamun stock, got ${branchAGulabKg} kg`);

  // Branch B has an expired Rasgulla lot flagged as EXPIRED relative to live todayDate
  const branchBLots = deriveFinishedGoodsByBatch(
    INITIAL_BUSINESS_STATE.ledger,
    INITIAL_BUSINESS_STATE.todayDate,
    'BRANCH_B'
  );
  const expiredLot = branchBLots.find((l) => l.freshness === 'EXPIRED');
  assert.ok(expiredLot, 'Expired lot at Branch B should be detected relative to live todayDate');
  assert.ok(expiredLot.quantityKg > 0);
});

test('Campaign ROI computes exact incremental revenue, contribution before/after ads, and ROAS', () => {
  const sampleCampaign = {
    ...INITIAL_BUSINESS_STATE.campaigns[0],
    spendINR: 10000,
    ordersAttributed: 150,
    revenueINR: 90000,
    baselineExpectedRevenueINR: 38000,
    productCostINR: 56000,
    otherVariableCostsINR: 7000,
  };
  const metrics = computeCampaignROI(sampleCampaign);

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
  assert.equal(purchasePlan.length, INITIAL_BUSINESS_STATE.rawMaterials.length);
  assert.ok(purchasePlan.some((p) => p.requiredForTomorrow > 0));
});

test('Multi-level profitability evaluates realized margins across products and generates proactive insights', () => {
  const prof = computeMultiLevelProfitability(INITIAL_BUSINESS_STATE);
  const rasgulla = prof.products.find((p) => p.productId === 'prod-rasgulla')!;
  const kaju = prof.products.find((p) => p.productId === 'prod-kaju-katli')!;

  assert.ok(rasgulla);
  assert.ok(kaju);
  assert.ok(kaju.realizedNetMarginPct > rasgulla.realizedNetMarginPct);

  const insights = generateProactiveInsights(INITIAL_BUSINESS_STATE);
  assert.ok(insights.length >= 3, 'Should generate actionable proactive insights');
});
