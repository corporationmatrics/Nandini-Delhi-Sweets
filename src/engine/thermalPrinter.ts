import type {
  Branch,
  BranchTransfer,
  Product,
  ProductionBatch,
  SalesInvoice,
} from './types';

export type ThermalPaperWidth = '80mm' | '58mm' | '50x30mm';
export type ThermalConnectionMode = 'BROWSER_PRINT' | 'WEB_USB' | 'WEB_SERIAL';
export type ThermalDocumentType =
  | 'GST_RECEIPT'
  | 'KOT_PACKING'
  | 'BATCH_LABEL'
  | 'TRANSFER_SLIP'
  | 'Z_REPORT'
  | 'TEST_PRINT';

export interface ThermalPrinterSettings {
  printerName: string;
  paperWidth: ThermalPaperWidth;
  connectionMode: ThermalConnectionMode;
  autoPrintOnSale: boolean;
  autoCutPaper: boolean;
  kickCashDrawerOnCash: boolean;
  printCopies: 1 | 2;
  includeUpiQr: boolean;
  includeBatchTraceability: boolean;
  gstin: string;
  fssaiNo: string;
  shopName: string;
  headerTagline: string;
  footerMessage: string;
  upiVpa: string;
}

export interface ThermalPrintJob {
  id: string;
  timestamp: string;
  docType: ThermalDocumentType;
  referenceId: string;
  title: string;
  paperWidth: ThermalPaperWidth;
  copies: 1 | 2;
  connectionMode: ThermalConnectionMode;
  byteLength: number;
  status: 'PRINTED' | 'EXPORTED' | 'DISPATCHED_USB' | 'DISPATCHED_SERIAL';
  lines: string[];
  barcodeValue?: string;
  upiQrPayload?: string;
  cashDrawerKicked?: boolean;
}

export interface ThermalDocumentPayload {
  docType: ThermalDocumentType;
  referenceId: string;
  title: string;
  recommendedPaperWidth: ThermalPaperWidth;
  lines: string[];
  barcodeValue?: string;
  upiQrPayload?: string;
  isCashSale?: boolean;
}

export const DEFAULT_THERMAL_SETTINGS: ThermalPrinterSettings = {
  printerName: 'Epson TM-T82III Counter',
  paperWidth: '80mm',
  connectionMode: 'BROWSER_PRINT',
  autoPrintOnSale: false,
  autoCutPaper: true,
  kickCashDrawerOnCash: true,
  printCopies: 1,
  includeUpiQr: true,
  includeBatchTraceability: true,
  gstin: '09AABCS1429B1Z5',
  fssaiNo: '12724055001982',
  shopName: 'NANDINI DELHI SWEETS',
  headerTagline: 'Pure Desi Ghee · Fresh Daily Batches',
  footerMessage: 'Store milk sweets at 4C. Consume before batch expiry.',
  upiVpa: 'nandinidelhisweets@icici',
};

export function getColumnsForPaperWidth(width: ThermalPaperWidth): number {
  switch (width) {
    case '80mm':
      return 48;
    case '58mm':
      return 32;
    case '50x30mm':
      return 28;
  }
}

/**
 * Thermal ESC/POS printers use ASCII / CP437 by default; sanitize INR & special symbols cleanly.
 */
export function sanitizeThermalText(input: string): string {
  return input
    .replace(/₹/g, 'Rs.')
    .replace(/·/g, '|')
    .replace(/→/g, '->')
    .replace(/—/g, '-')
    .replace(/°/g, ' ')
    .replace(/[^\x20-\x7E]/g, '');
}

export function formatThermalCurrency(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `Rs.${formatted}`;
}

export function centerLine(text: string, cols: number): string {
  const clean = sanitizeThermalText(text).slice(0, cols);
  if (clean.length >= cols) return clean;
  const padLeft = Math.floor((cols - clean.length) / 2);
  return `${' '.repeat(padLeft)}${clean}`;
}

export function padRow(left: string, right: string, cols: number): string {
  const cleanLeft = sanitizeThermalText(left);
  const cleanRight = sanitizeThermalText(right);
  if (cleanLeft.length + cleanRight.length + 1 <= cols) {
    return `${cleanLeft}${' '.repeat(cols - cleanLeft.length - cleanRight.length)}${cleanRight}`;
  }
  const maxLeft = Math.max(1, cols - cleanRight.length - 1);
  return `${cleanLeft.slice(0, maxLeft)} ${cleanRight.slice(0, cols - maxLeft - 1)}`;
}

export function wrapTextLines(text: string, cols: number): string[] {
  const words = sanitizeThermalText(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, cols);
    } else if (current.length + 1 + word.length <= cols) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, cols);
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function dividerLine(cols: number, char: '-' | '=' = '-'): string {
  return char.repeat(cols);
}

/**
 * 1. GST Counter / Bulk Thermal Sales Receipt (80mm or 58mm)
 */
export function buildGstReceiptDocument(params: {
  invoice: SalesInvoice;
  branch?: Branch;
  settings: ThermalPrinterSettings;
  paperWidth?: ThermalPaperWidth;
}): ThermalDocumentPayload {
  const { invoice, branch, settings } = params;
  const width = params.paperWidth ?? settings.paperWidth;
  const cols = getColumnsForPaperWidth(width);
  const lines: string[] = [];

  lines.push(centerLine(settings.shopName, cols));
  lines.push(centerLine(settings.headerTagline, cols));
  if (branch) {
    lines.push(centerLine(`${branch.name} (${branch.code})`, cols));
    lines.push(centerLine(branch.location, cols));
  }
  lines.push(centerLine(`GSTIN: ${settings.gstin}`, cols));
  lines.push(centerLine(`FSSAI: ${settings.fssaiNo}`, cols));
  lines.push(dividerLine(cols, '='));
  lines.push(centerLine('TAX INVOICE (HSN 2106)', cols));
  lines.push(dividerLine(cols, '-'));

  lines.push(padRow(`Inv: ${invoice.id}`, invoice.timestamp.slice(-5), cols));
  lines.push(padRow(`Date: ${invoice.timestamp.slice(0, 10)}`, invoice.paymentMethod, cols));
  lines.push(padRow(`Cashier: ${invoice.cashier.split(' ')[0]}`, invoice.channel.replace('_', ' '), cols));
  lines.push(padRow('Cust:', invoice.customerName.slice(0, cols - 6), cols));
  if (invoice.customerPhone) {
    lines.push(padRow('Phone:', invoice.customerPhone, cols));
  }
  lines.push(dividerLine(cols, '-'));

  if (cols >= 44) {
    lines.push(padRow('ITEM               QTY   RATE', 'AMOUNT', cols));
  } else {
    lines.push(padRow('ITEM / QTY', 'AMT', cols));
  }
  lines.push(dividerLine(cols, '-'));

  for (const item of invoice.items) {
    if (cols >= 44) {
      const namePart = sanitizeThermalText(item.productName).slice(0, 18).padEnd(18, ' ');
      const qtyPart = `${item.quantityKg}kg`.padStart(6, ' ');
      const ratePart = `${item.unitPriceINR}`.padStart(6, ' ');
      lines.push(padRow(`${namePart} ${qtyPart} ${ratePart}`, formatThermalCurrency(item.lineSubtotalINR), cols));
    } else {
      lines.push(sanitizeThermalText(item.productName).slice(0, cols));
      lines.push(
        padRow(
          ` ${item.quantityKg}kg x ${item.unitPriceINR}`,
          formatThermalCurrency(item.lineSubtotalINR),
          cols
        )
      );
    }
    if (settings.includeBatchTraceability) {
      lines.push(
        `  Batch: ${item.batchId}${item.discountPct > 0 ? ` (-${item.discountPct}%)` : ''}`.slice(0, cols)
      );
    }
  }

  lines.push(dividerLine(cols, '-'));
  const taxable = Math.max(0, invoice.subtotalINR - invoice.discountINR);
  const cgst = Math.round((invoice.gstINR / 2) * 100) / 100;
  const sgst = Math.round((invoice.gstINR - cgst) * 100) / 100;

  lines.push(padRow('Gross Subtotal', formatThermalCurrency(invoice.subtotalINR), cols));
  if (invoice.discountINR > 0) {
    lines.push(padRow('Counter Discount', `-${formatThermalCurrency(invoice.discountINR)}`, cols));
  }
  lines.push(padRow('Taxable Value', formatThermalCurrency(taxable), cols));
  lines.push(padRow('CGST @ 2.5%', formatThermalCurrency(cgst), cols));
  lines.push(padRow('SGST @ 2.5%', formatThermalCurrency(sgst), cols));
  lines.push(dividerLine(cols, '='));
  lines.push(padRow('GRAND TOTAL', formatThermalCurrency(invoice.totalINR), cols));
  lines.push(dividerLine(cols, '='));

  const upiQrPayload = settings.includeUpiQr
    ? `upi://pay?pa=${encodeURIComponent(settings.upiVpa)}&pn=${encodeURIComponent(settings.shopName)}&am=${invoice.totalINR}&cu=INR&tn=${encodeURIComponent(invoice.id)}`
    : undefined;

  if (settings.includeUpiQr) {
    lines.push(centerLine(`UPI: ${settings.upiVpa}`, cols));
  }
  for (const footLine of wrapTextLines(settings.footerMessage, cols)) {
    lines.push(centerLine(footLine, cols));
  }
  lines.push(centerLine('Thank you! Visit Again', cols));

  return {
    docType: 'GST_RECEIPT',
    referenceId: invoice.id,
    title: `GST Receipt · ${invoice.id}`,
    recommendedPaperWidth: width === '50x30mm' ? '80mm' : width,
    lines,
    barcodeValue: invoice.id,
    upiQrPayload,
    isCashSale: invoice.paymentMethod === 'CASH',
  };
}

/**
 * 2. Kitchen / Counter Packing Order Ticket (KOT)
 */
export function buildKotPackingDocument(params: {
  invoice: SalesInvoice;
  branch?: Branch;
  settings: ThermalPrinterSettings;
  paperWidth?: ThermalPaperWidth;
}): ThermalDocumentPayload {
  const { invoice, branch, settings } = params;
  const width = params.paperWidth ?? settings.paperWidth;
  const cols = getColumnsForPaperWidth(width);
  const tokenNo = invoice.id.slice(-3);
  const lines: string[] = [];

  lines.push(centerLine('*** PACKING / KOT SLIP ***', cols));
  lines.push(centerLine(`TOKEN #${tokenNo}`, cols));
  lines.push(dividerLine(cols, '='));
  lines.push(padRow(`Order: ${invoice.id}`, invoice.timestamp.slice(-5), cols));
  lines.push(padRow(`Channel:`, invoice.channel.replace('_', ' '), cols));
  if (branch) {
    lines.push(padRow('Counter:', branch.code, cols));
  }
  lines.push(padRow('Customer:', invoice.customerName.slice(0, cols - 10), cols));
  lines.push(dividerLine(cols, '-'));
  lines.push(padRow('SWEET / FEFO BATCH LOT', 'PACK WT', cols));
  lines.push(dividerLine(cols, '-'));

  let totalKg = 0;
  for (const item of invoice.items) {
    totalKg += item.quantityKg;
    lines.push(padRow(item.productName, `${item.quantityKg} kg`, cols));
    lines.push(`  SCOOP LOT: ${item.batchId}`.slice(0, cols));
  }

  lines.push(dividerLine(cols, '='));
  lines.push(padRow(`TOTAL ITEMS: ${invoice.items.length}`, `${Math.round(totalKg * 100) / 100} kg`, cols));
  lines.push(
    ...wrapTextLines(
      invoice.channel === 'ONLINE_DELIVERY'
        ? 'NOTE: Tamper-proof leak-sealed box + cooling gel pack required.'
        : invoice.channel === 'BULK_WEDDING'
        ? 'NOTE: Festive gold box ribbon packing + batch slip inside.'
        : 'NOTE: Verify fresh tray batch ID before sealing counter box.',
      cols
    )
  );

  return {
    docType: 'KOT_PACKING',
    referenceId: invoice.id,
    title: `Packing KOT #${tokenNo} · ${invoice.id}`,
    recommendedPaperWidth: width === '50x30mm' ? '58mm' : width,
    lines,
    barcodeValue: `KOT-${tokenNo}`,
  };
}

/**
 * 3. Batch Tray & Shelf-Life Adhesive Sticker (50x30mm default)
 */
export function buildBatchLabelDocument(params: {
  batch: Pick<
    ProductionBatch,
    'id' | 'productName' | 'mfgDate' | 'expiryDate' | 'actualOutputKg' | 'headHalwai'
  >;
  product?: Product;
  branchCode?: string;
  settings: ThermalPrinterSettings;
  paperWidth?: ThermalPaperWidth;
}): ThermalDocumentPayload {
  const { batch, product, branchCode = 'HQ-01', settings } = params;
  const width = params.paperWidth ?? '50x30mm';
  const cols = getColumnsForPaperWidth(width);
  const lines: string[] = [];

  lines.push(centerLine(settings.shopName.slice(0, cols), cols));
  lines.push(dividerLine(cols, '='));
  lines.push(centerLine(batch.productName.toUpperCase(), cols));
  if (product) {
    lines.push(
      centerLine(`${formatThermalCurrency(product.sellingPricePerKg)}/kg | ${product.sku}`, cols)
    );
  }
  lines.push(dividerLine(cols, '-'));
  lines.push(padRow('BATCH:', batch.id, cols));
  lines.push(padRow('MFG:', batch.mfgDate, cols));
  lines.push(padRow('USE BY:', batch.expiryDate, cols));
  lines.push(padRow('LOT WT:', `${batch.actualOutputKg} kg`, cols));
  lines.push(
    padRow(
      'STORE:',
      product ? product.storageType.replace('_', ' ') : 'CHILLED 4C',
      cols
    )
  );
  lines.push(padRow('UNIT:', `${branchCode} / ${batch.headHalwai.split(' ')[0]}`, cols));
  lines.push(dividerLine(cols, '-'));
  lines.push(centerLine(`FSSAI ${settings.fssaiNo}`, cols));

  return {
    docType: 'BATCH_LABEL',
    referenceId: batch.id,
    title: `Batch Sticker · ${batch.productName} (${batch.id})`,
    recommendedPaperWidth: '50x30mm',
    lines,
    barcodeValue: batch.id,
  };
}

/**
 * 4. Inter-Branch Dispatch Gate Pass Slip (Anti-Inflation Reconciliation)
 */
export function buildTransferGatePassDocument(params: {
  transfer: BranchTransfer;
  fromBranch?: Branch;
  toBranch?: Branch;
  settings: ThermalPrinterSettings;
  paperWidth?: ThermalPaperWidth;
}): ThermalDocumentPayload {
  const { transfer, fromBranch, toBranch, settings } = params;
  const width = params.paperWidth ?? settings.paperWidth;
  const cols = getColumnsForPaperWidth(width);
  const lines: string[] = [];

  lines.push(centerLine(settings.shopName, cols));
  lines.push(centerLine('BRANCH DISPATCH GATE PASS', cols));
  lines.push(dividerLine(cols, '='));
  lines.push(padRow('Transfer:', transfer.id, cols));
  lines.push(padRow('Status:', transfer.status, cols));
  lines.push(padRow('Time:', transfer.createdAt, cols));
  lines.push(dividerLine(cols, '-'));
  lines.push(padRow('FROM:', fromBranch?.code ?? transfer.fromBranchId, cols));
  lines.push(padRow('TO:', toBranch ? `${toBranch.name}` : transfer.toBranchId, cols));
  lines.push(dividerLine(cols, '-'));
  lines.push(padRow('SWEET:', transfer.productName, cols));
  lines.push(padRow('BATCH ID:', transfer.batchId, cols));
  lines.push(padRow('EXPIRY:', transfer.expiryDate, cols));
  lines.push(padRow('REQUESTED:', `${transfer.requestedQtyKg} kg`, cols));
  lines.push(padRow('DISPATCHED:', `${transfer.dispatchedQtyKg || transfer.requestedQtyKg} kg`, cols));
  if (transfer.receivedQtyKg > 0 || transfer.shortageOrDamageKg > 0) {
    lines.push(padRow('RECEIVED:', `${transfer.receivedQtyKg} kg`, cols));
    lines.push(padRow('SHORTAGE:', `${transfer.shortageOrDamageKg} kg`, cols));
  }
  lines.push(padRow('VAN COST:', formatThermalCurrency(transfer.transferCostINR), cols));
  lines.push(dividerLine(cols, '-'));
  lines.push(padRow('Approved:', transfer.approvedBy ?? 'Pending HQ', cols));
  lines.push('Weigh at receiving gate before');
  lines.push('posting branch ledger entry.');
  lines.push('');
  lines.push(padRow('HQ Sign: ________', 'Rcv Sign: ________', cols));

  return {
    docType: 'TRANSFER_SLIP',
    referenceId: transfer.id,
    title: `Dispatch Gate Pass · ${transfer.id}`,
    recommendedPaperWidth: width === '50x30mm' ? '80mm' : width,
    lines,
    barcodeValue: transfer.id,
  };
}

/**
 * 5. Hardware Calibration & Cutter Self-Test Slip
 */
export function buildCalibrationTestDocument(
  settings: ThermalPrinterSettings,
  paperWidth?: ThermalPaperWidth
): ThermalDocumentPayload {
  const width = paperWidth ?? settings.paperWidth;
  const cols = getColumnsForPaperWidth(width);
  const ruler = Array.from({ length: cols }, (_, i) => String((i + 1) % 10)).join('');
  const lines: string[] = [
    centerLine(settings.shopName, cols),
    centerLine('THERMAL PRINTER SELF-TEST', cols),
    dividerLine(cols, '='),
    padRow('Printer:', settings.printerName.slice(0, cols - 9), cols),
    padRow('Paper Roll:', `${width} (${cols} cols)`, cols),
    padRow('Transport:', settings.connectionMode, cols),
    padRow('Auto-Cut:', settings.autoCutPaper ? 'ENABLED (GS V)' : 'OFF', cols),
    padRow('Cash Drawer:', settings.kickCashDrawerOnCash ? 'ENABLED (ESC p)' : 'OFF', cols),
    dividerLine(cols, '-'),
    'COLUMN ALIGNMENT RULER:',
    ruler,
    dividerLine(cols, '='),
    centerLine('PRINT HEAD & CUTTER OK', cols),
  ];

  return {
    docType: 'TEST_PRINT',
    referenceId: `TEST-${width.toUpperCase()}`,
    title: `Calibration Test (${width})`,
    recommendedPaperWidth: width,
    lines,
    barcodeValue: `TEST-${cols}COL`,
  };
}

/**
 * Compiles lines + ESC/POS control sequences into a real Uint8Array command buffer.
 * Supports:
 * - ESC @ (0x1B 0x40): Hardware initialize
 * - ESC a 1 / 0 (0x1B 0x61): Alignment
 * - ESC E 1 / 0 (0x1B 0x45): Bold emphasis for header/totals
 * - ESC p 0 25 250 (0x1B 0x70 0x00 0x19 0xFA): RJ11 cash drawer kick pulse
 * - GS V 66 0 (0x1D 0x56 0x42 0x00): Partial thermal auto-cut
 */
export function compileEscPosBytes(params: {
  lines: string[];
  copies?: 1 | 2;
  autoCut?: boolean;
  kickCashDrawer?: boolean;
}): Uint8Array {
  const { lines, copies = 1, autoCut = true, kickCashDrawer = false } = params;
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  // ESC @ - Initialize printer
  chunks.push(0x1b, 0x40);

  if (kickCashDrawer) {
    // ESC p 0 25 250 - Pulse pin 2 for cash drawer solenoid
    chunks.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }

  for (let copy = 0; copy < copies; copy++) {
    lines.forEach((line, idx) => {
      const sanitized = sanitizeThermalText(line);
      const isBold =
        idx === 0 ||
        sanitized.includes('GRAND TOTAL') ||
        sanitized.includes('TOKEN #') ||
        sanitized.includes('USE BY:') ||
        sanitized.includes('SHIFT Z-REPORT') ||
        sanitized.includes('CASH VARIANCE');

      if (isBold) {
        chunks.push(0x1b, 0x45, 0x01); // ESC E 1 (Bold ON)
      }

      const encoded = encoder.encode(`${sanitized}\n`);
      for (let i = 0; i < encoded.length; i++) {
        chunks.push(encoded[i]);
      }

      if (isBold) {
        chunks.push(0x1b, 0x45, 0x00); // ESC E 0 (Bold OFF)
      }
    });

    // Feed 3 blank lines before cut
    chunks.push(0x0a, 0x0a, 0x0a);

    if (autoCut) {
      // GS V 66 0 - Feed and partial cut
      chunks.push(0x1d, 0x56, 0x42, 0x00);
    }
  }

  return new Uint8Array(chunks);
}

/**
 * Formats an ESC/POS byte buffer into a readable hex + mnemonic preview for hardware debugging.
 */
export function formatEscPosHexPreview(bytes: Uint8Array, maxBytes = 192): string {
  const slice = bytes.slice(0, maxBytes);
  const rows: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const chunk = slice.slice(offset, offset + 16);
    const addr = offset.toString(16).padStart(4, '0').toUpperCase();
    const hex = Array.from(chunk)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ')
      .padEnd(47, ' ');
    const ascii = Array.from(chunk)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    rows.push(`${addr}  ${hex}  |${ascii}|`);
  }
  if (bytes.length > maxBytes) {
    rows.push(`... (+${bytes.length - maxBytes} more bytes, total ${bytes.length} bytes)`);
  }
  return rows.join('\n');
}

/**
 * Deterministic 1D barcode bar widths for crisp SVG thermal label rendering.
 */
export function generateDeterministicBarcodeBars(value: string): Array<{ x: number; w: number }> {
  const clean = sanitizeThermalText(value || 'MITHAI');
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;

  // Start guard
  bars.push({ x: cursor, w: 2 });
  cursor += 3;
  bars.push({ x: cursor, w: 1 });
  cursor += 3;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const w1 = ((code >> 4) % 3) + 1;
    const g1 = ((code >> 2) % 2) + 1;
    const w2 = (code % 2) + 1;
    const g2 = ((code >> 1) % 2) + 1;

    bars.push({ x: cursor, w: w1 });
    cursor += w1 + g1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + g2;
  }

  // Stop guard
  bars.push({ x: cursor, w: 2 });
  cursor += 3;
  bars.push({ x: cursor, w: 1 });

  return bars;
}

/**
 * Deterministic 15x15 QR-like visual matrix derived from UPI payload string for thermal receipt preview.
 */
export function generateDeterministicQrMatrix(payload: string, size = 17): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const isBorder = r === 0 || r === 4 || c === 0 || c === 4;
        const isCenter = r === 2 && c === 2;
        grid[r0 + r][c0 + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 5);
  drawFinder(size - 5, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 6 && c < 6) ||
        (r < 6 && c >= size - 6) ||
        (r >= size - 6 && c < 6);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }

  return grid;
}
