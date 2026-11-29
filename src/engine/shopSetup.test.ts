import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInitialBusinessState } from './seedData';
import {
  buildClearedGoLiveState,
  computeGoLiveReadiness,
  formatInvoiceId,
  sanitizeInvoicePrefix,
  validateFssai,
  validateGstin,
  validateUpiVpa,
} from './shopSetup';

test('validateGstin accepts valid 15-char Indian GSTIN and empty string, rejects malformed', () => {
  assert.equal(validateGstin('').valid, true);
  assert.equal(validateGstin('22aabcn4821d1z5').valid, true);
  assert.equal(validateGstin('22aabcn4821d1z5').normalized, '22AABCN4821D1Z5');
  assert.equal(validateGstin('22INVALID').valid, false);
  assert.equal(validateGstin('22AABCN4821D1X5').valid, false); // 14th char must be Z
});

test('validateFssai accepts 14-digit FSSAI license and blank, rejects short or alphabetic', () => {
  assert.equal(validateFssai('').valid, true);
  assert.equal(validateFssai('10524-0140-00892').valid, true);
  assert.equal(validateFssai('10524-0140-00892').normalized, '10524014000892');
  assert.equal(validateFssai('123456').valid, false);
  assert.equal(validateFssai('1052401400089A').valid, false);
});

test('validateUpiVpa accepts valid VPA handles and rejects invalid formats', () => {
  assert.equal(validateUpiVpa('').valid, true);
  assert.equal(validateUpiVpa('ShreeRamSweets@icici').valid, true);
  assert.equal(validateUpiVpa('ShreeRamSweets@icici').normalized, 'shreeramsweets@icici');
  assert.equal(validateUpiVpa('invalid-upi-id').valid, false);
  assert.equal(validateUpiVpa('a@b').valid, false);
});

test('formatInvoiceId sanitizes prefix and zero-pads sequential invoice numbers', () => {
  assert.equal(sanitizeInvoicePrefix(' nds / 26 '), 'NDS26');
  assert.equal(sanitizeInvoicePrefix(''), 'INV');
  assert.equal(formatInvoiceId('NDS', 1, '2026-11-29'), 'NDS-2026-0001');
  assert.equal(formatInvoiceId('SHREE-', 409, '2026-11-29'), 'SHREE-2026-0409');
  assert.equal(formatInvoiceId('BILL', 12045, '2026-11-29'), 'BILL-2026-12045');
  assert.match(formatInvoiceId('SRM!@#', 7, '2026-11-29'), /^[A-Z0-9_-]+$/);
});

test('buildClearedGoLiveState clears all sample transactions while keeping chosen master data', () => {
  const sample = buildInitialBusinessState('2026-11-29');
  assert.ok(sample.sales.length > 0);
  assert.ok(sample.ledger.length > 0);
  assert.ok(sample.batches.length > 0);

  const liveKeepCatalog = buildClearedGoLiveState(
    sample,
    {
      keepCatalogAndRecipes: true,
      keepBranches: true,
      keepSuppliersAndGwalas: true,
      startingInvoiceNumber: 1,
    },
    '2026-11-29'
  );

  assert.equal(liveKeepCatalog.isLiveMode, true);
  assert.equal(liveKeepCatalog.nextInvoiceNumber, 1);
  assert.equal(liveKeepCatalog.sales.length, 0);
  assert.equal(liveKeepCatalog.ledger.length, 0);
  assert.equal(liveKeepCatalog.batches.length, 0);
  assert.equal(liveKeepCatalog.transfers.length, 0);
  assert.equal(liveKeepCatalog.expenses.length, 0);
  assert.equal(liveKeepCatalog.udhaarLedger.length, 0);
  assert.equal(liveKeepCatalog.milkRegister.length, 0);
  assert.equal(liveKeepCatalog.gwalaPayouts.length, 0);
  assert.equal(liveKeepCatalog.storefrontOrders.length, 0);
  assert.equal(liveKeepCatalog.shiftClosings.length, 0);
  // Master data preserved
  assert.equal(liveKeepCatalog.products.length, sample.products.length);
  assert.equal(liveKeepCatalog.recipes.length, sample.recipes.length);
  assert.equal(liveKeepCatalog.rawMaterials.length, sample.rawMaterials.length);
  assert.equal(liveKeepCatalog.branches.length, sample.branches.length);
  assert.equal(liveKeepCatalog.suppliers.length, sample.suppliers.length);
  assert.equal(liveKeepCatalog.gwalas.length, sample.gwalas.length);

  // Full clean wipe still keeps at least 1 primary branch
  const liveCleanSlate = buildClearedGoLiveState(
    sample,
    {
      keepCatalogAndRecipes: false,
      keepBranches: false,
      keepSuppliersAndGwalas: false,
      startingInvoiceNumber: 101,
    },
    '2026-11-29'
  );
  assert.equal(liveCleanSlate.products.length, 0);
  assert.equal(liveCleanSlate.recipes.length, 0);
  assert.equal(liveCleanSlate.rawMaterials.length, 0);
  assert.equal(liveCleanSlate.suppliers.length, 0);
  assert.equal(liveCleanSlate.gwalas.length, 0);
  assert.equal(liveCleanSlate.branches.length, 1);
  assert.equal(liveCleanSlate.nextInvoiceNumber, 101);
});

test('computeGoLiveReadiness tracks real-shop onboarding milestones accurately', () => {
  const sample = buildInitialBusinessState('2026-11-29');
  const before = computeGoLiveReadiness(sample);
  assert.equal(before.isLiveMode, false);
  assert.ok(before.percent < 100);

  const live = buildClearedGoLiveState(
    {
      ...sample,
      firmName: 'Shree Laxmi Mishthan Bhandar',
      shopGstin: '22ABCDE1234F1Z5',
      fssaiNo: '10524014000892',
      upiVpa: 'shreelaxmi@icici',
      invoicePrefix: 'SLM',
    },
    {
      keepCatalogAndRecipes: true,
      keepBranches: true,
      keepSuppliersAndGwalas: true,
      startingInvoiceNumber: 1,
    },
    '2026-11-29'
  );

  // Add one opening stock ledger entry
  live.ledger = [
    {
      id: 'LED-OPEN-1',
      timestamp: '2026-11-29 08:00',
      type: 'PURCHASE_RECEIPT',
      itemKind: 'RAW_MATERIAL',
      itemId: 'rm-milk',
      itemName: 'Full Cream Buffalo Milk',
      branchId: 'MAIN',
      quantityDelta: 120,
      unit: 'L',
      unitCostINR: 62,
      referenceId: 'OPEN-STK-1',
      actor: 'Shop Owner',
      note: 'Opening stock',
    },
  ];

  const after = computeGoLiveReadiness(live);
  assert.equal(after.isLiveMode, true);
  assert.equal(after.completedCount, after.totalCount);
  assert.equal(after.percent, 100);
});
