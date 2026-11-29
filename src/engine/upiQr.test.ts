import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUpiPaymentUri,
  formatUpiAmount,
  generateScannableQrMatrix,
  isValidUpiVpa,
} from './upiQr';

test('isValidUpiVpa validates real UPI handles and rejects malformed strings', () => {
  assert.equal(isValidUpiVpa('nandinidelhisweets@icici'), true);
  assert.equal(isValidUpiVpa('shop.raipur-1@okhdfcbank'), true);
  assert.equal(isValidUpiVpa('not-a-vpa'), false);
  assert.equal(isValidUpiVpa(''), false);
  assert.equal(isValidUpiVpa('@icici'), false);
});

test('buildUpiPaymentUri produces NPCI-compliant deep link with exact 2-decimal INR amount', () => {
  const uri = buildUpiPaymentUri({
    vpa: 'nandinidelhisweets@icici',
    payeeName: 'Nandini Delhi Sweets',
    amountINR: 1265.5,
    transactionNote: 'Bill INV-2026-101',
    transactionRef: 'INV-2026-101',
  });

  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=nandinidelhisweets%40icici'));
  assert.ok(uri.includes('pn=Nandini%20Delhi%20Sweets'));
  assert.ok(uri.includes('am=1265.50'));
  assert.ok(uri.includes('cu=INR'));
  assert.ok(uri.includes('tn=Bill%20INV-2026-101'));
  assert.ok(uri.includes('tr=INV-2026-101'));
  assert.equal(formatUpiAmount(420), '420.00');
});

test('generateScannableQrMatrix creates a real square ISO/IEC 18004 matrix with 7x7 finder patterns', () => {
  const uri = buildUpiPaymentUri({
    vpa: 'nandinidelhisweets@icici',
    payeeName: 'Nandini Delhi Sweets',
    amountINR: 540,
    transactionNote: 'INV-900',
  });
  const matrix = generateScannableQrMatrix(uri);

  assert.ok(matrix.length >= 25, `Expected QR matrix >= 25x25, got ${matrix.length}`);
  assert.equal(matrix.length, matrix[0].length);

  // Verify ISO/IEC 18004 top-left 7x7 finder pattern (outer black border + inner 3x3 black core)
  for (let i = 0; i < 7; i++) {
    assert.equal(matrix[0][i], true);
    assert.equal(matrix[6][i], true);
    assert.equal(matrix[i][0], true);
    assert.equal(matrix[i][6], true);
  }
  assert.equal(matrix[1][1], false);
  assert.equal(matrix[3][3], true);
});
