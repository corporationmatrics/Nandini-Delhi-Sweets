import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMonthlyProfitabilityTrends,
  computeWasteByBranchData,
} from './intelligenceCharts';
import { computeMultiLevelProfitability } from './ledger';
import { INITIAL_BUSINESS_STATE } from './seedData';

test('computeWasteByBranchData returns all 3 branches and identifies Branch B as highest wastage driver', () => {
  const wasteData = computeWasteByBranchData(INITIAL_BUSINESS_STATE);
  assert.equal(wasteData.length, 3);

  const branchB = wasteData.find((b) => b.branchId === 'BRANCH_B');
  const mainHq = wasteData.find((b) => b.branchId === 'MAIN');
  assert.ok(branchB);
  assert.ok(mainHq);

  assert.ok(branchB.spoilageINR > 0, 'Branch B should reflect realized spoilage');
  assert.ok(branchB.transitLossINR > 0, 'Branch B should reflect transit shortage loss');
  assert.equal(branchB.spoilageINR + branchB.transitLossINR, 6424);
  assert.equal(branchB.topWastedProduct, 'Rasgulla');
  assert.ok(branchB.totalWasteImpactINR > mainHq.totalWasteImpactINR);
});

test('computeMonthlyProfitabilityTrends returns 6 months with Diwali peak and live Nov run-rate synced to ledger', () => {
  const allTrend = computeMonthlyProfitabilityTrends(INITIAL_BUSINESS_STATE, 'ALL');
  assert.equal(allTrend.length, 6);
  assert.equal(allTrend[0].monthLabel, 'Jun');
  assert.equal(allTrend[4].monthLabel, 'Oct');
  assert.equal(allTrend[5].monthLabel, 'Nov (Live)');
  assert.equal(allTrend[5].isLiveMonth, true);

  // Oct Diwali Peak should have highest revenue
  const maxRevMonth = [...allTrend].sort((a, b) => b.revenueINR - a.revenueINR)[0];
  assert.equal(maxRevMonth.monthLabel, 'Oct');

  // Nov (Live) net margin must match live ledger realized net margin
  const prof = computeMultiLevelProfitability(INITIAL_BUSINESS_STATE);
  assert.ok(Math.abs(allTrend[5].netMarginPct - prof.totals.realizedNetMarginPct) <= 0.15);

  // Branch filter isolates Branch B negative live profitability
  const branchBTrend = computeMonthlyProfitabilityTrends(INITIAL_BUSINESS_STATE, 'BRANCH_B');
  assert.ok(branchBTrend[5].netProfitINR < 0);
});
