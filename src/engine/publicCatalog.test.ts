import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCatalogSnapshot,
  buildRazorpayAdvanceUrl,
  calculateAdvancePayment,
  isValidRazorpayUrl,
} from './publicCatalog';
import { buildInitialBusinessState } from './seedData';

test('buildPublicCatalogSnapshot derives live non-expired stock per branch and flags sold-out items', () => {
  const state = buildInitialBusinessState('2026-12-01');
  const snapshot = buildPublicCatalogSnapshot(state, '2026-12-01T09:00:00.000Z');

  assert.equal(snapshot.products.length, state.products.length);
  assert.equal(snapshot.branches.length, state.branches.length);

  const kaju = snapshot.products.find((p) => p.id === 'prod-kaju-katli')!;
  assert.equal(kaju.inStock, true);
  assert.ok((kaju.stockByBranch['MAIN'] ?? 0) > 0);
  assert.ok((kaju.stockByBranch['BRANCH_A'] ?? 0) > 0);

  // Deplete all Kaju Katli lots completely and verify sold-out detection
  const depletedState = {
    ...state,
    ledger: state.ledger.filter((e) => e.itemId !== 'prod-kaju-katli'),
  };
  const depletedSnap = buildPublicCatalogSnapshot(depletedState);
  const soldOutKaju = depletedSnap.products.find((p) => p.id === 'prod-kaju-katli')!;
  assert.equal(soldOutKaju.inStock, false);
  assert.equal(soldOutKaju.totalAvailableKg, 0);
});

test('calculateAdvancePayment computes exact 25-50% advance and remaining pickup balance', () => {
  const wedding = calculateAdvancePayment({
    orderTotalINR: 63000,
    orderType: 'WEDDING_ENQUIRY',
    advancePct: 25,
    minOrderForAdvanceINR: 1500,
  });
  assert.equal(wedding.recommended, true);
  assert.equal(wedding.advanceAmountINR, 15750);
  assert.equal(wedding.balanceOnPickupINR, 47250);

  const smallWalkin = calculateAdvancePayment({
    orderTotalINR: 600,
    orderType: 'ONLINE_ORDER',
    advancePct: 30,
    minOrderForAdvanceINR: 1500,
  });
  assert.equal(smallWalkin.recommended, false);
  assert.equal(smallWalkin.advanceAmountINR, 180);
  assert.equal(smallWalkin.balanceOnPickupINR, 420);

  const giftBox = calculateAdvancePayment({
    orderTotalINR: 1180,
    orderType: 'GIFT_BOX',
    advancePct: 50,
    minOrderForAdvanceINR: 1500,
  });
  assert.equal(giftBox.recommended, true);
  assert.equal(giftBox.advanceAmountINR, 590);
  assert.equal(giftBox.balanceOnPickupINR, 590);
});

test('isValidRazorpayUrl enforces HTTPS and buildRazorpayAdvanceUrl appends amount for razorpay.me', () => {
  assert.equal(isValidRazorpayUrl(''), true);
  assert.equal(isValidRazorpayUrl('https://rzp.io/l/nandinisweets'), true);
  assert.equal(isValidRazorpayUrl('https://razorpay.me/@nandinisweets'), true);
  assert.equal(isValidRazorpayUrl('http://rzp.io/l/insecure'), false);
  assert.equal(isValidRazorpayUrl('javascript:alert(1)'), false);

  assert.equal(
    buildRazorpayAdvanceUrl('https://razorpay.me/@nandinisweets', 2500),
    'https://razorpay.me/@nandinisweets?amount=2500'
  );
  assert.equal(
    buildRazorpayAdvanceUrl('https://rzp.io/l/nandinisweets', 2500),
    'https://rzp.io/l/nandinisweets'
  );
  assert.equal(buildRazorpayAdvanceUrl('javascript:alert(1)', 2500), '');
});
