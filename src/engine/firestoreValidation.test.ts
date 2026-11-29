import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRoleAccessModule,
  deserializeBranchTransfer,
  isValidFirestoreId,
  normalizeAuthorizedUids,
  sanitizeBranchTransferPayload,
  sanitizeExpensePayload,
  sanitizeId,
  sanitizeSalesInvoicePayload,
  sanitizeShiftClosingPayload,
  stripUndefined,
} from './firestoreValidation.ts';
import { INITIAL_BUSINESS_STATE } from './seedData.ts';

test('sanitizeId and isValidFirestoreId prevent ID poisoning and oversized keys', () => {
  const poisoned = 'INV/../../etc/passwd ' + 'x'.repeat(200);
  const safe = sanitizeId(poisoned, 64);
  assert.ok(safe.length <= 64);
  assert.equal(isValidFirestoreId(safe, 64), true);
  assert.equal(isValidFirestoreId('bad id with spaces'), false);
  assert.equal(isValidFirestoreId('a'.repeat(129)), false);
});

test('normalizeAuthorizedUids caps bounded UID lists at 25 and preserves ownerUid first', () => {
  const rawUids = Array.from({ length: 40 }, (_, i) => `staff-uid-${i}`);
  const normalized = normalizeAuthorizedUids(rawUids, 'owner-uid-1');
  assert.equal(normalized.length, 25);
  assert.equal(normalized[0], 'owner-uid-1');
  assert.equal(new Set(normalized).size, 25);
});

test('canRoleAccessModule enforces Owner, Cashier, and Halwai role boundaries', () => {
  assert.equal(canRoleAccessModule('owner', 'finance'), true);
  assert.equal(canRoleAccessModule('owner', 'recipes'), true);
  assert.equal(canRoleAccessModule('cashier', 'pos'), true);
  assert.equal(canRoleAccessModule('cashier', 'recipes'), false);
  assert.equal(canRoleAccessModule('cashier', 'finance'), false);
  assert.equal(canRoleAccessModule('halwai', 'production'), true);
  assert.equal(canRoleAccessModule('halwai', 'recipes'), true);
  assert.equal(canRoleAccessModule('halwai', 'pos'), false);
  assert.equal(canRoleAccessModule('halwai', 'finance'), false);
});

test('payload sanitizers strip undefined, clamp blueprint maxLength, and round-trip BranchTransfer timestamps', () => {
  const meta = {
    ownerUid: 'owner-1',
    authorizedUids: ['owner-1', 'cashier-1'],
    createdAt: 'SERVER_TS',
    updatedAt: 'SERVER_TS',
  };

  const sampleSale = INITIAL_BUSINESS_STATE.sales[0];
  const salePayload = sanitizeSalesInvoicePayload(
    { ...sampleSale, customerName: 'A'.repeat(250), customerPhone: undefined },
    'cashier-1',
    meta
  );
  assert.equal((salePayload.customerName as string).length, 100);
  assert.equal('customerPhone' in salePayload, false);

  const sampleTransfer = INITIAL_BUSINESS_STATE.transfers[0];
  const trfPayload = sanitizeBranchTransferPayload(sampleTransfer, 'halwai-1', meta);
  assert.equal(trfPayload.createdAtLabel, sampleTransfer.createdAt);
  const restored = deserializeBranchTransfer(trfPayload);
  assert.equal(restored.createdAt, sampleTransfer.createdAt);
  assert.equal(restored.id, sampleTransfer.id);

  const expPayload = sanitizeExpensePayload(
    { ...INITIAL_BUSINESS_STATE.expenses[0], description: 'D'.repeat(400), amountINR: -50 },
    'owner-1',
    meta
  );
  assert.equal((expPayload.description as string).length, 240);
  assert.equal(expPayload.amountINR, 1);

  const shiftPayload = sanitizeShiftClosingPayload(
    { ...INITIAL_BUSINESS_STATE.shiftClosings[0], notes: 'N'.repeat(400), countedCashINR: -25 },
    'cashier-1',
    meta
  );
  assert.equal((shiftPayload.notes as string).length, 280);
  assert.equal(shiftPayload.countedCashINR, 0);
  assert.equal(shiftPayload.createdByUid, 'cashier-1');

  assert.deepEqual(stripUndefined({ a: 1, b: undefined, nested: { x: undefined, y: 'ok' } }), {
    a: 1,
    nested: { y: 'ok' },
  });
});
