import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeProductMonthlyTrend,
  computeProductPerformanceAnalysis,
} from './productPerformance';
import { INITIAL_BUSINESS_STATE } from './seedData';

test('computeProductPerformanceAnalysis classifies ABC revenue tiers & cumulative share accurately', () => {
  const analysis = computeProductPerformanceAnalysis(INITIAL_BUSINESS_STATE, 'MONTHLY', 'ALL');

  assert.equal(analysis.rows.length, INITIAL_BUSINESS_STATE.products.length);
  // Sorted descending by netRevenueINR
  for (let i = 1; i < analysis.rows.length; i++) {
    assert.ok(analysis.rows[i - 1].netRevenueINR >= analysis.rows[i].netRevenueINR);
  }
  const lastRow = analysis.rows[analysis.rows.length - 1];
  assert.ok(lastRow.cumulativeRevenuePct >= 99 && lastRow.cumulativeRevenuePct <= 100.1);
  assert.equal(analysis.rows[0].abcClass, 'A');
  assert.ok(analysis.rows.some((r) => r.abcClass === 'B' || r.abcClass === 'C'));
});

test('computeProductPerformanceAnalysis distinguishes profit per kg vs total realized profit generated', () => {
  const analysis = computeProductPerformanceAnalysis(INITIAL_BUSINESS_STATE, 'MONTHLY', 'ALL');

  assert.ok(analysis.topTotalProfitProduct !== null);
  assert.ok(analysis.topUnitProfitProduct !== null);

  for (const row of analysis.rows) {
    assert.ok(row.rankByTotalProfit >= 1 && row.rankByTotalProfit <= analysis.rows.length);
    assert.ok(row.rankByUnitProfit >= 1 && row.rankByUnitProfit <= analysis.rows.length);
    // Contribution margin per kg must be sellingPrice - variableCost
    const expectedCm =
      Math.round(
        ((row.soldQtyKg > 0 ? row.netRevenueINR / row.soldQtyKg : row.sellingPricePerKg) -
          row.costComposition.variableCostPerKg) *
          100
      ) / 100;
    assert.ok(Math.abs(row.contributionMarginPerKg - expectedCm) <= 0.05);
  }

  // Rasgulla has negative realized profit due to wastage (high sales / low realized profit -> Volume/Weak)
  const rasgulla = analysis.rows.find((r) => r.productId === 'prod-rasgulla')!;
  assert.ok(rasgulla.totalRealizedProfitINR < 0);
  assert.ok(rasgulla.wastedQtyKg > 0);
  assert.ok(rasgulla.quadrant === 'VOLUME' || rasgulla.quadrant === 'WEAK');
});

test('computeProductPerformanceAnalysis computes 6-part cost composition and scales cleanly across Daily/Weekly/Monthly', () => {
  const daily = computeProductPerformanceAnalysis(INITIAL_BUSINESS_STATE, 'DAILY', 'ALL');
  const monthly = computeProductPerformanceAnalysis(INITIAL_BUSINESS_STATE, 'MONTHLY', 'ALL');

  assert.equal(monthly.periodMultiplier, 26);
  const dailyKaju = daily.rows.find((r) => r.productId === 'prod-kaju-katli')!;
  const monthlyKaju = monthly.rows.find((r) => r.productId === 'prod-kaju-katli')!;

  assert.equal(monthlyKaju.netRevenueINR, Math.round(dailyKaju.netRevenueINR * 26));
  const cc = dailyKaju.costComposition;
  const sumParts =
    cc.rawMaterialsPerKg +
    cc.labourPerKg +
    cc.fuelElectricityPerKg +
    cc.packagingPerKg +
    cc.productionLossPerKg +
    cc.otherAllocatedPerKg;
  assert.ok(Math.abs(sumParts - cc.totalActualCostPerKg) <= 0.05);
});

test('computeProductMonthlyTrend returns 6 months with Diwali peak and live November anchor', () => {
  const trend = computeProductMonthlyTrend(INITIAL_BUSINESS_STATE, 'prod-kaju-katli', 'ALL');
  assert.equal(trend.length, 6);
  assert.equal(trend[5].monthLabel, 'Nov (Live)');
  assert.equal(trend[4].monthLabel, 'Oct');
  // Diwali peak revenue exceeds summer baseline
  assert.ok(trend[4].revenueINR > trend[0].revenueINR);
  // Raw material cost creeps upward Jun -> Nov
  assert.ok(trend[5].rawMaterialCostPerKg > trend[0].rawMaterialCostPerKg);
});
