import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bumpRecipeVersion,
  calculateBatchMassBalanceAndYield,
  calculateConsumptionVariance,
  computeRecipeControlStatistics,
  convertIngredientToKg,
  generateProductionManagementReports,
  scaleRecipeRequirements,
} from './productionControl';
import { INITIAL_BUSINESS_STATE } from './seedData';

test('convertIngredientToKg applies explicit ingredient-specific density for litres (never 1 L = 1 kg)', () => {
  const gheeKg = convertIngredientToKg(10, 'L', 'rm-ghee');
  assert.equal(gheeKg, 9.1);

  const milkKg = convertIngredientToKg(10, 'L', 'rm-milk');
  assert.equal(milkKg, 10.32);

  const khoyaKg = convertIngredientToKg(5, 'kg', 'rm-khoya');
  assert.equal(khoyaKg, 5);
});

test('scaleRecipeRequirements scales linear and nonlinear ingredients accurately with density conversions', () => {
  const recipe = INITIAL_BUSINESS_STATE.recipes.find((r) => r.productId === 'prod-gulab-jamun')!;
  const sheet = scaleRecipeRequirements(recipe, 50, INITIAL_BUSINESS_STATE.rawMaterials);

  assert.equal(sheet.scalingFactor, 2);
  const khoya = sheet.lines.find((l) => l.rawMaterialId === 'rm-khoya')!;
  const sugar = sheet.lines.find((l) => l.rawMaterialId === 'rm-sugar')!;
  const ghee = sheet.lines.find((l) => l.rawMaterialId === 'rm-ghee')!;
  assert.equal(khoya.scalingMode, 'LINEAR');
  assert.equal(khoya.scaledQty, 20);
  assert.equal(sugar.scaledQty, 16);
  // Frying medium scales sub-linearly (exponent 0.92) & converts litres via 0.91 kg/L density
  assert.equal(ghee.scalingMode, 'NONLINEAR');
  assert.equal(ghee.scaledQty, 9.461);
  assert.equal(ghee.scaledMassKg, Math.round(9.461 * 0.91 * 1000) / 1000);

  // Nonlinear scaling test: spice with exponent 0.85 scales less than 2.5x on a 2.5x batch
  const nlSheet = scaleRecipeRequirements(recipe, 62.5, INITIAL_BUSINESS_STATE.rawMaterials);
  const cardamom = nlSheet.lines.find((l) => l.rawMaterialId === 'rm-cardamom')!;
  assert.equal(cardamom.scalingMode, 'NONLINEAR');
  assert.ok(cardamom.scaledQty < 0.1 * 2.5);
});

test('calculateConsumptionVariance separates Issued - Returned - Spill and flags both excess and under-dosing', () => {
  // Excess consumption: 5.2 kg consumed vs 5.0 kg standard (+4%)
  const excess = calculateConsumptionVariance({
    standardQty: 5,
    issuedQty: 5.5,
    returnedQty: 0.3,
    preProductionSpillQty: 0,
    allowedVariancePct: 3,
  });
  assert.equal(excess.actualConsumedQty, 5.2);
  assert.equal(excess.variancePct, 4);
  assert.equal(excess.direction, 'EXCESS');
  assert.equal(excess.status, 'AMBER');

  // Under-dosing: 4.5 kg consumed vs 5.0 kg standard (-10%) -> RED quality alert
  const under = calculateConsumptionVariance({
    standardQty: 5,
    issuedQty: 4.8,
    returnedQty: 0.1,
    preProductionSpillQty: 0.2,
    allowedVariancePct: 3,
  });
  assert.equal(under.actualConsumedQty, 4.5);
  assert.equal(under.variancePct, -10);
  assert.equal(under.direction, 'UNDER_DOSED');
  assert.equal(under.status, 'RED');
});

test('calculateBatchMassBalanceAndYield matches exact spec good yield (88.35%) & total yield (90.29%)', () => {
  const result = calculateBatchMassBalanceAndYield({
    standardInputMassKg: 10.0,
    actualInputMassKg: 10.3,
    expectedOutputKg: 9.5,
    goodOutputKg: 9.1,
    rejectedOutputKg: 0.2,
    reworkOutputKg: 0.1,
    cookingLossKg: 0.4,
    handlingLossKg: 0.2,
  });

  assert.equal(result.goodProductYieldPct, 88.35);
  assert.equal(result.totalProductYieldPct, 90.29);
  assert.equal(result.consumptionVariancePct, 3);
  assert.equal(result.reworkOutputKg, 0.1);
  // Accounting mass balance: 10.3 - (9.1 + 0.2 + 0.1 + 0.6) = 0.3 kg unexplained
  assert.equal(result.unexplainedDifferenceKg, 0.3);
  assert.equal(result.controlLevel, 'RED');
});

test('computeRecipeControlStatistics detects gradual yield deterioration drift for Gulab Jamun', () => {
  const gjRecipe = INITIAL_BUSINESS_STATE.recipes.find((r) => r.productId === 'prod-gulab-jamun')!;
  const stats = computeRecipeControlStatistics(INITIAL_BUSINESS_STATE.batches, gjRecipe);

  assert.ok(stats.sampleCount >= 6);
  assert.equal(stats.driftDetected, true);
  assert.ok(stats.driftSlopePctPerBatch < -0.35);
  assert.ok(stats.driftMessage && stats.driftMessage.includes('Gradual yield deterioration'));
});

test('bumpRecipeVersion increments version cleanly without overwriting history', () => {
  assert.equal(bumpRecipeVersion('v2.4'), 'v2.5');
  assert.equal(bumpRecipeVersion('v1.0'), 'v1.1');
});

test('generateProductionManagementReports produces all 4 reports grounded in live batches', () => {
  const reports = generateProductionManagementReports(INITIAL_BUSINESS_STATE);

  assert.ok(reports.dailyProduction.length >= 4);
  assert.ok(reports.ingredientConsumption.length >= 5);
  assert.equal(reports.recipeConsistency.length, INITIAL_BUSINESS_STATE.recipes.length);
  assert.ok(reports.efficiencyAndRootCause.operators.length >= 3);
  assert.ok(reports.efficiencyAndRootCause.equipment.length >= 1);
  assert.ok(reports.efficiencyAndRootCause.risingCostProducts.length >= 1);
});
