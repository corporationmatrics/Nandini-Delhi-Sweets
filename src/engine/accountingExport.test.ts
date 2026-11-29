import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildShiftZReportThermalDoc,
  calculateShiftReconciliation,
  computeExpectedBranchShiftTotals,
  generateExpensesCsv,
  generateGstr1SalesCsv,
  generatePurchaseGrnCsv,
  generateStockLedgerCsv,
  sanitizeCsvCell,
} from './accountingExport.ts';
import { INITIAL_BUSINESS_STATE } from './seedData.ts';
import { DEFAULT_THERMAL_SETTINGS } from './thermalPrinter.ts';

test('calculateShiftReconciliation detects BALANCED, SHORT, and EXCESS cash drawer variances', () => {
  const balanced = calculateShiftReconciliation({
    openingCashFloatINR: 5000,
    expectedCashSalesINR: 8200,
    cashExpensesINR: 650,
    countedCashINR: 12550,
    expectedUpiINR: 14000,
    expectedCardINR: 3000,
    countedUpiINR: 14000,
    countedCardINR: 3000,
  });
  assert.equal(balanced.expectedDrawerCashINR, 12550);
  assert.equal(balanced.cashVarianceINR, 0);
  assert.equal(balanced.digitalVarianceINR, 0);
  assert.equal(balanced.status, 'BALANCED');

  const shortDrawer = calculateShiftReconciliation({
    openingCashFloatINR: 5000,
    expectedCashSalesINR: 6000,
    cashExpensesINR: 500,
    countedCashINR: 10250,
    expectedUpiINR: 4000,
    expectedCardINR: 0,
    countedUpiINR: 4000,
    countedCardINR: 0,
  });
  assert.equal(shortDrawer.expectedDrawerCashINR, 10500);
  assert.equal(shortDrawer.cashVarianceINR, -250);
  assert.equal(shortDrawer.status, 'SHORT');

  const excessDrawer = calculateShiftReconciliation({
    openingCashFloatINR: 5000,
    expectedCashSalesINR: 6000,
    cashExpensesINR: 0,
    countedCashINR: 11120,
    expectedUpiINR: 2000,
    expectedCardINR: 1000,
    countedUpiINR: 2100,
    countedCardINR: 1000,
  });
  assert.equal(excessDrawer.cashVarianceINR, 120);
  assert.equal(excessDrawer.digitalVarianceINR, 100);
  assert.equal(excessDrawer.status, 'EXCESS');
});

test('computeExpectedBranchShiftTotals aggregates sales by payment mode and cash expenses accurately', () => {
  const today = INITIAL_BUSINESS_STATE.todayDate;
  const totals = computeExpectedBranchShiftTotals(
    INITIAL_BUSINESS_STATE.sales,
    INITIAL_BUSINESS_STATE.expenses,
    'MAIN',
    today
  );
  assert.ok(totals.invoiceCount >= 1);
  assert.ok(totals.totalSalesINR > 0);
  const nonUdhaarTotal =
    totals.expectedCashSalesINR +
    totals.expectedUpiINR +
    totals.expectedCardINR +
    totals.expectedBankTransferINR;
  assert.ok(nonUdhaarTotal <= totals.totalSalesINR);

  const customExpenses = [
    {
      ...INITIAL_BUSINESS_STATE.expenses[0],
      branchId: 'BRANCH_B',
      date: today,
      amountINR: 2400,
      paymentMode: 'CASH' as const,
    },
    {
      ...INITIAL_BUSINESS_STATE.expenses[0],
      id: 'EXP-TEST-2',
      branchId: 'BRANCH_B',
      date: today,
      amountINR: 680,
      paymentMode: 'CASH' as const,
    },
  ];
  const branchBTotals = computeExpectedBranchShiftTotals(
    INITIAL_BUSINESS_STATE.sales,
    customExpenses,
    'BRANCH_B',
    today
  );
  assert.equal(branchBTotals.cashExpensesINR, 3080);
});

test('sanitizeCsvCell neutralizes Excel formula injection and preserves numeric values and RFC 4180 quoting', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A5)'), `'+SUM(A1:A5)`);
  assert.equal(sanitizeCsvCell('-1+1'), `'-1+1`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
  assert.equal(sanitizeCsvCell(-12.5), '-12.5');
  assert.equal(sanitizeCsvCell('Nandini, "Pure Ghee"'), '"Nandini, ""Pure Ghee"""');
});

test('CSV exports produce valid headers, GSTR-1 2.5% CGST/SGST splits, and neutralized formulas', () => {
  const poisonedSales = [
    {
      ...INITIAL_BUSINESS_STATE.sales[0],
      customerName: '=HYPERLINK("http://bad.example","Click")',
      subtotalINR: 1000,
      discountINR: 0,
      gstINR: 50,
      totalINR: 1050,
    },
  ];
  const gstrCsv = generateGstr1SalesCsv(poisonedSales, INITIAL_BUSINESS_STATE.branches);
  const lines = gstrCsv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('CGST 2.5% (INR),SGST 2.5% (INR)'));
  assert.ok(lines[1].includes(',2106,1000,25,25,50,0,1050,'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(`));

  const grnCsv = generatePurchaseGrnCsv(INITIAL_BUSINESS_STATE.ledger, INITIAL_BUSINESS_STATE.branches);
  assert.ok(grnCsv.split('\r\n').length > 2);

  const expCsv = generateExpensesCsv(INITIAL_BUSINESS_STATE.expenses, INITIAL_BUSINESS_STATE.branches);
  assert.equal(expCsv.split('\r\n').length, INITIAL_BUSINESS_STATE.expenses.length + 1);

  const ledgerCsv = generateStockLedgerCsv(INITIAL_BUSINESS_STATE.ledger, INITIAL_BUSINESS_STATE.branches);
  assert.equal(ledgerCsv.split('\r\n').length, INITIAL_BUSINESS_STATE.ledger.length + 1);
});

test('buildShiftZReportThermalDoc formats 80mm and 58mm Z-reports within column boundaries', () => {
  const closing = INITIAL_BUSINESS_STATE.shiftClosings[0];
  const branch = INITIAL_BUSINESS_STATE.branches.find((b) => b.id === closing.branchId);
  const doc80 = buildShiftZReportThermalDoc({
    closing,
    branch,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '80mm',
  });
  assert.equal(doc80.docType, 'Z_REPORT');
  assert.equal(doc80.barcodeValue, closing.id);
  assert.ok(doc80.lines.every((l) => l.length <= 48));
  assert.ok(doc80.lines.some((l) => l.includes('CASH VARIANCE (BALANCED)')));

  const doc58 = buildShiftZReportThermalDoc({
    closing,
    branch,
    settings: DEFAULT_THERMAL_SETTINGS,
    paperWidth: '58mm',
  });
  assert.ok(doc58.lines.every((l) => l.length <= 32));
});
