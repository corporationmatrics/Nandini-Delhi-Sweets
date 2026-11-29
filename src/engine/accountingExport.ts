import {
  centerLine,
  dividerLine,
  formatThermalCurrency,
  getColumnsForPaperWidth,
  padRow,
  wrapTextLines,
  type ThermalDocumentPayload,
  type ThermalPaperWidth,
  type ThermalPrinterSettings,
} from './thermalPrinter';
import type {
  Branch,
  BranchId,
  ExpenseRecord,
  SalesInvoice,
  ShiftClosingRecord,
  ShiftClosingStatus,
  StockLedgerEntry,
} from './types';

export interface ExpectedBranchShiftTotals {
  branchId: BranchId;
  dateFilter: string | 'ALL';
  invoiceCount: number;
  expectedCashSalesINR: number;
  expectedUpiINR: number;
  expectedCardINR: number;
  expectedBankTransferINR: number;
  expectedUdhaarINR: number;
  totalSalesINR: number;
  totalGstINR: number;
  cashExpensesINR: number;
}

export interface ShiftReconciliationResult {
  expectedDrawerCashINR: number;
  cashVarianceINR: number;
  digitalVarianceINR: number;
  status: ShiftClosingStatus;
}

/**
 * Aggregates POS sales by payment mode and CASH expenses for a branch & date
 * so the counter cashier/owner can reconcile the physical drawer accurately.
 */
export function computeExpectedBranchShiftTotals(
  sales: SalesInvoice[],
  expenses: ExpenseRecord[],
  branchId: BranchId,
  dateFilter: string | 'ALL' = 'ALL'
): ExpectedBranchShiftTotals {
  const matchingSales = sales.filter((inv) => {
    if (inv.branchId !== branchId) return false;
    if (dateFilter !== 'ALL' && !inv.timestamp.startsWith(dateFilter)) return false;
    return true;
  });

  const matchingCashExpenses = expenses.filter((exp) => {
    if (exp.branchId !== branchId) return false;
    if (exp.paymentMode !== 'CASH') return false;
    if (dateFilter !== 'ALL' && exp.date !== dateFilter) return false;
    return true;
  });

  let expectedCashSalesINR = 0;
  let expectedUpiINR = 0;
  let expectedCardINR = 0;
  let expectedBankTransferINR = 0;
  let expectedUdhaarINR = 0;
  let totalSalesINR = 0;
  let totalGstINR = 0;

  for (const inv of matchingSales) {
    totalSalesINR += inv.totalINR;
    totalGstINR += inv.gstINR;
    switch (inv.paymentMethod) {
      case 'CASH':
        expectedCashSalesINR += inv.totalINR;
        break;
      case 'UPI':
        expectedUpiINR += inv.totalINR;
        break;
      case 'CARD':
        expectedCardINR += inv.totalINR;
        break;
      case 'BANK_TRANSFER':
        expectedBankTransferINR += inv.totalINR;
        break;
      case 'UDHAAR':
        expectedUdhaarINR += inv.totalINR;
        break;
    }
  }

  const cashExpensesINR = matchingCashExpenses.reduce((sum, e) => sum + e.amountINR, 0);

  return {
    branchId,
    dateFilter,
    invoiceCount: matchingSales.length,
    expectedCashSalesINR: Math.round(expectedCashSalesINR),
    expectedUpiINR: Math.round(expectedUpiINR),
    expectedCardINR: Math.round(expectedCardINR),
    expectedBankTransferINR: Math.round(expectedBankTransferINR),
    expectedUdhaarINR: Math.round(expectedUdhaarINR),
    totalSalesINR: Math.round(totalSalesINR),
    totalGstINR: Math.round(totalGstINR),
    cashExpensesINR: Math.round(cashExpensesINR),
  };
}

/**
 * Calculates expected drawer cash, cash over/short variance, digital settlement variance,
 * and reconciliation status (<= ₹5 rounding tolerance = BALANCED).
 */
export function calculateShiftReconciliation(params: {
  openingCashFloatINR: number;
  expectedCashSalesINR: number;
  cashExpensesINR: number;
  countedCashINR: number;
  expectedUpiINR: number;
  expectedCardINR: number;
  countedUpiINR: number;
  countedCardINR: number;
}): ShiftReconciliationResult {
  const expectedDrawerCashINR = Math.round(
    params.openingCashFloatINR + params.expectedCashSalesINR - params.cashExpensesINR
  );
  const cashVarianceINR = Math.round(params.countedCashINR - expectedDrawerCashINR);
  const expectedDigital = params.expectedUpiINR + params.expectedCardINR;
  const countedDigital = params.countedUpiINR + params.countedCardINR;
  const digitalVarianceINR = Math.round(countedDigital - expectedDigital);

  let status: ShiftClosingStatus = 'BALANCED';
  if (Math.abs(cashVarianceINR) > 5) {
    status = cashVarianceINR < 0 ? 'SHORT' : 'EXCESS';
  }

  return {
    expectedDrawerCashINR,
    cashVarianceINR,
    digitalVarianceINR,
    status,
  };
}

/**
 * RFC 4180 CSV cell sanitizer with Excel/Calc/Sheets formula-injection neutralization.
 * Numeric primitives remain unprefixed numbers; string values starting with =, +, -, @, \t, or \r
 * are neutralized with a leading single quote before quoting.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines: string[] = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

/**
 * 1. Accountant GSTR-1 Sales Register CSV (5% GST split cleanly into 2.5% CGST + 2.5% SGST, HSN 2106)
 */
export function generateGstr1SalesCsv(sales: SalesInvoice[], branches: Branch[]): string {
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const headers = [
    'Invoice No',
    'Invoice Date',
    'Branch Code',
    'Branch Name',
    'Channel',
    'Tax Scheme',
    'Customer Name',
    'Customer Phone',
    'HSN Code',
    'Taxable Value (INR)',
    'CGST 2.5% (INR)',
    'SGST 2.5% (INR)',
    'Total GST (INR)',
    'Discount (INR)',
    'Invoice Total (INR)',
    'Payment Mode',
    'Cashier',
  ];

  const rows = sales.map((inv) => {
    const branch = branchMap.get(inv.branchId);
    const taxable = Math.max(0, Math.round((inv.subtotalINR - inv.discountINR) * 100) / 100);
    const cgst = Math.round((inv.gstINR / 2) * 100) / 100;
    const sgst = Math.round((inv.gstINR - cgst) * 100) / 100;
    const scheme =
      inv.taxScheme === 'COMPOSITION_SCHEME' ? 'COMPOSITION_0_PCT' : 'REGULAR_5_PCT';
    return [
      inv.id,
      inv.timestamp.slice(0, 10),
      branch?.code ?? inv.branchId,
      branch?.name ?? inv.branchId,
      inv.channel,
      scheme,
      inv.customerName,
      inv.customerPhone ?? '',
      '2106',
      taxable,
      cgst,
      sgst,
      inv.gstINR,
      inv.discountINR,
      inv.totalINR,
      inv.paymentMethod,
      inv.cashier,
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * 2. Purchase GRN Register CSV (for Tally Purchase Vouchers / ITC reconciliation)
 */
export function generatePurchaseGrnCsv(ledger: StockLedgerEntry[], branches: Branch[]): string {
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const headers = [
    'GRN Ref',
    'Timestamp',
    'Branch Code',
    'Raw Material',
    'Quantity',
    'Unit',
    'Unit Cost (INR)',
    'Total Value (INR)',
    'Received By',
    'Audit Note',
  ];

  const rows = ledger
    .filter((entry) => entry.type === 'PURCHASE_RECEIPT')
    .map((entry) => {
      const branch = branchMap.get(entry.branchId);
      const totalValue = Math.round(Math.abs(entry.quantityDelta) * entry.unitCostINR * 100) / 100;
      return [
        entry.referenceId ?? entry.id,
        entry.timestamp,
        branch?.code ?? entry.branchId,
        entry.itemName,
        entry.quantityDelta,
        entry.unit,
        entry.unitCostINR,
        totalValue,
        entry.actor,
        entry.note,
      ];
    });

  return buildCsv(headers, rows);
}

/**
 * 3. Operating Expense Vouchers CSV (for Tally Journal / Payment Import)
 */
export function generateExpensesCsv(expenses: ExpenseRecord[], branches: Branch[]): string {
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const headers = [
    'Voucher ID',
    'Date',
    'Branch Code',
    'Branch Name',
    'Category',
    'Description',
    'Payment Mode',
    'Amount (INR)',
  ];

  const rows = expenses.map((ex) => {
    const branch = branchMap.get(ex.branchId);
    return [
      ex.id,
      ex.date,
      branch?.code ?? ex.branchId,
      branch?.name ?? ex.branchId,
      ex.category,
      ex.description,
      ex.paymentMode,
      ex.amountINR,
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * 4. Full Central Stock & Batch Movement Ledger CSV (Auditor Export)
 */
export function generateStockLedgerCsv(ledger: StockLedgerEntry[], branches: Branch[]): string {
  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const headers = [
    'Entry ID',
    'Timestamp',
    'Movement Type',
    'Item Kind',
    'Item Name',
    'Batch ID',
    'Branch Code',
    'Qty Delta',
    'Unit',
    'Unit Cost (INR)',
    'Value Impact (INR)',
    'Reference ID',
    'Actor',
    'Note',
  ];

  const rows = ledger.map((entry) => {
    const branch = branchMap.get(entry.branchId);
    const valueImpact = Math.round(entry.quantityDelta * entry.unitCostINR * 100) / 100;
    return [
      entry.id,
      entry.timestamp,
      entry.type,
      entry.itemKind,
      entry.itemName,
      entry.batchId ?? '',
      branch?.code ?? entry.branchId,
      entry.quantityDelta,
      entry.unit,
      entry.unitCostINR,
      valueImpact,
      entry.referenceId ?? '',
      entry.actor,
      entry.note,
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * 5. Thermal 80mm/58mm Daily Shift Z-Report Drawer Reconciliation Ticket
 */
export function buildShiftZReportThermalDoc(params: {
  closing: ShiftClosingRecord;
  branch?: Branch;
  settings: ThermalPrinterSettings;
  paperWidth?: ThermalPaperWidth;
}): ThermalDocumentPayload {
  const { closing, branch, settings } = params;
  const width = params.paperWidth ?? (settings.paperWidth === '50x30mm' ? '80mm' : settings.paperWidth);
  const cols = getColumnsForPaperWidth(width);
  const lines: string[] = [];

  lines.push(centerLine(settings.shopName, cols));
  lines.push(centerLine('SHIFT Z-REPORT / DRAWER AUDIT', cols));
  if (branch) {
    lines.push(centerLine(`${branch.name} (${branch.code})`, cols));
  }
  lines.push(dividerLine(cols, '='));
  lines.push(padRow(`Z-ID: ${closing.id}`, closing.shiftLabel, cols));
  lines.push(padRow(`Date: ${closing.date}`, closing.closedAt.slice(-5), cols));
  lines.push(padRow('Closed By:', closing.closedBy.slice(0, cols - 11), cols));
  lines.push(padRow('POS Bills:', `${closing.invoiceCount} invoices`, cols));
  lines.push(dividerLine(cols, '-'));

  lines.push(padRow('TOTAL SALES', formatThermalCurrency(closing.totalSalesINR), cols));
  lines.push(padRow('GST COLLECTED (5%)', formatThermalCurrency(closing.totalGstINR), cols));
  lines.push(dividerLine(cols, '-'));

  lines.push(centerLine('CASH DRAWER RECONCILIATION', cols));
  lines.push(padRow('Opening Float', formatThermalCurrency(closing.openingCashFloatINR), cols));
  lines.push(padRow('+ Cash Sales', formatThermalCurrency(closing.expectedCashSalesINR), cols));
  lines.push(padRow('- Cash Expenses', `-${formatThermalCurrency(closing.cashExpensesINR)}`, cols));
  lines.push(padRow('Expected Cash', formatThermalCurrency(closing.expectedDrawerCashINR), cols));
  lines.push(padRow('Counted Cash', formatThermalCurrency(closing.countedCashINR), cols));
  const variancePrefix = closing.cashVarianceINR > 0 ? '+' : '';
  lines.push(
    padRow(
      `CASH VARIANCE (${closing.status})`,
      `${variancePrefix}${formatThermalCurrency(closing.cashVarianceINR)}`,
      cols
    )
  );
  lines.push(dividerLine(cols, '-'));

  lines.push(centerLine('DIGITAL SETTLEMENTS', cols));
  lines.push(padRow('Expected UPI', formatThermalCurrency(closing.expectedUpiINR), cols));
  lines.push(padRow('Settled UPI', formatThermalCurrency(closing.countedUpiINR), cols));
  lines.push(padRow('Expected Card', formatThermalCurrency(closing.expectedCardINR), cols));
  lines.push(padRow('Settled Card', formatThermalCurrency(closing.countedCardINR), cols));
  if (closing.expectedBankTransferINR > 0) {
    lines.push(padRow('NEFT / Bank', formatThermalCurrency(closing.expectedBankTransferINR), cols));
  }
  const digPrefix = closing.digitalVarianceINR > 0 ? '+' : '';
  lines.push(
    padRow('Digital Variance', `${digPrefix}${formatThermalCurrency(closing.digitalVarianceINR)}`, cols)
  );

  if (closing.notes) {
    lines.push(dividerLine(cols, '-'));
    lines.push(...wrapTextLines(`Note: ${closing.notes}`, cols));
  }

  lines.push(dividerLine(cols, '='));
  lines.push(padRow('Cashier: _______', 'Owner: _______', cols));

  return {
    docType: 'Z_REPORT',
    referenceId: closing.id,
    title: `Shift Z-Report · ${closing.id}`,
    recommendedPaperWidth: width === '50x30mm' ? '80mm' : width,
    lines,
    barcodeValue: closing.id,
  };
}
