import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_BUSINESS_STATE } from './seedData';
import {
  buildBatchLabelDocument,
  buildCalibrationTestDocument,
  buildGstReceiptDocument,
  buildKotPackingDocument,
  buildTransferGatePassDocument,
  compileEscPosBytes,
  DEFAULT_THERMAL_SETTINGS,
  getColumnsForPaperWidth,
} from './thermalPrinter';

test('paper width column counts match standard 80mm, 58mm, and 50x30mm rolls', () => {
  assert.equal(getColumnsForPaperWidth('80mm'), 48);
  assert.equal(getColumnsForPaperWidth('58mm'), 32);
  assert.equal(getColumnsForPaperWidth('50x30mm'), 28);
});

test('GST receipt formats within paper width, splits CGST/SGST, and includes batch traceability', () => {
  const invoice = INITIAL_BUSINESS_STATE.sales[0];
  const branch = INITIAL_BUSINESS_STATE.branches.find((b) => b.id === invoice.branchId);

  const receipt80 = buildGstReceiptDocument({
    invoice,
    branch,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '80mm',
  });

  assert.equal(receipt80.docType, 'GST_RECEIPT');
  assert.ok(receipt80.lines.every((line) => line.length <= 48));
  assert.ok(receipt80.lines.some((line) => line.includes('NANDINI DELHI SWEETS')));
  assert.ok(receipt80.lines.some((line) => line.includes('CGST @ 2.5%')));
  assert.ok(receipt80.lines.some((line) => line.includes('SGST @ 2.5%')));
  assert.ok(receipt80.lines.some((line) => line.includes(invoice.items[0].batchId)));
  assert.ok(receipt80.upiQrPayload?.startsWith('upi://pay?'));

  const receipt58 = buildGstReceiptDocument({
    invoice,
    branch,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '58mm',
  });
  assert.ok(receipt58.lines.every((line) => line.length <= 32));
});

test('KOT packing slip, 50x30mm batch sticker, and transfer gate pass generate valid documents', () => {
  const invoice = INITIAL_BUSINESS_STATE.sales[0];
  const batch = INITIAL_BUSINESS_STATE.batches[0];
  const product = INITIAL_BUSINESS_STATE.products.find((p) => p.id === batch.productId);
  const transfer = INITIAL_BUSINESS_STATE.transfers[0];

  const kot = buildKotPackingDocument({
    invoice,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '58mm',
  });
  assert.ok(kot.lines.some((l) => l.includes('PACKING / KOT SLIP')));
  assert.ok(kot.lines.some((l) => l.includes('SCOOP LOT:')));

  const label = buildBatchLabelDocument({
    batch,
    product,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '50x30mm',
  });
  assert.equal(label.recommendedPaperWidth, '50x30mm');
  assert.ok(label.lines.every((l) => l.length <= 28));
  assert.ok(label.lines.some((l) => l.includes(batch.id)));
  assert.ok(label.lines.some((l) => l.includes(batch.expiryDate)));

  const gatePass = buildTransferGatePassDocument({
    transfer,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '80mm',
  });
  assert.ok(gatePass.lines.some((l) => l.includes('BRANCH DISPATCH GATE PASS')));
  assert.ok(gatePass.lines.some((l) => l.includes(transfer.id)));
  assert.ok(gatePass.lines.some((l) => l.includes('HQ Sign:')));
});

test('ESC/POS compiler emits init, optional cash drawer kick, and auto-cut control sequences', () => {
  const testDoc = buildCalibrationTestDocument(DEFAULT_THERMAL_SETTINGS, '80mm');
  const bytesWithDrawerAndCut = compileEscPosBytes({
    lines: testDoc.lines,
    copies: 1,
    autoCut: true,
    kickCashDrawer: true,
  });

  // ESC @ (0x1B 0x40) at byte 0-1
  assert.equal(bytesWithDrawerAndCut[0], 0x1b);
  assert.equal(bytesWithDrawerAndCut[1], 0x40);
  // ESC p 0 25 250 (cash drawer kick) at bytes 2-6
  assert.equal(bytesWithDrawerAndCut[2], 0x1b);
  assert.equal(bytesWithDrawerAndCut[3], 0x70);
  // GS V 66 0 (partial cut) at the last 4 bytes
  const len = bytesWithDrawerAndCut.length;
  assert.deepEqual(Array.from(bytesWithDrawerAndCut.slice(len - 4)), [0x1d, 0x56, 0x42, 0x00]);

  const bytesNoDrawerNoCut = compileEscPosBytes({
    lines: testDoc.lines,
    copies: 2,
    autoCut: false,
    kickCashDrawer: false,
  });
  assert.notEqual(bytesNoDrawerNoCut[3], 0x70);
  assert.notDeepEqual(Array.from(bytesNoDrawerNoCut.slice(bytesNoDrawerNoCut.length - 4)), [
    0x1d,
    0x56,
    0x42,
    0x00,
  ]);
  assert.ok(bytesNoDrawerNoCut.length > bytesWithDrawerAndCut.length);
});
