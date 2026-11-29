import type {
  Branch,
  CustomerProfile,
  GwalaPayoutEntry,
  GwalaProfile,
  MilkDeliveryEntry,
  SaleUnit,
  TaxScheme,
  UdhaarTransaction,
} from './types';

export interface LineItemPricingInput {
  saleUnit: SaleUnit;
  qty: number; // kg when saleUnit === 'kg', pieces when saleUnit === 'pcs'
  pricePerKgINR: number;
  pricePerPieceINR?: number;
  piecesPerKg?: number;
  discountPct: number;
  unitCostPerKgINR: number;
}

export interface LineItemPricingResult {
  saleUnit: SaleUnit;
  billedQty: number;
  quantityKg: number; // Canonical kg equivalent used for FEFO batch deduction & COGS
  unitPriceINR: number; // Price per kg or per piece
  grossAmountINR: number;
  discountINR: number;
  lineSubtotalINR: number;
  lineCostINR: number;
}

export function calculateLineItemPricing(input: LineItemPricingInput): LineItemPricingResult {
  const safeQty = Math.max(0, input.qty);
  const safeDiscount = Math.min(100, Math.max(0, input.discountPct));
  const piecesPerKg = Math.max(1, input.piecesPerKg ?? 20);

  if (input.saleUnit === 'pcs') {
    const unitPrice = input.pricePerPieceINR ?? Math.round(input.pricePerKgINR / piecesPerKg);
    const quantityKg = Math.round((safeQty / piecesPerKg) * 1000) / 1000;
    const grossAmountINR = Math.round(safeQty * unitPrice);
    const discountINR = Math.round(grossAmountINR * (safeDiscount / 100));
    const lineSubtotalINR = grossAmountINR - discountINR;
    const lineCostINR = Math.round(quantityKg * input.unitCostPerKgINR);

    return {
      saleUnit: 'pcs',
      billedQty: safeQty,
      quantityKg,
      unitPriceINR: unitPrice,
      grossAmountINR,
      discountINR,
      lineSubtotalINR,
      lineCostINR,
    };
  }

  const quantityKg = Math.round(safeQty * 1000) / 1000;
  const grossAmountINR = Math.round(quantityKg * input.pricePerKgINR);
  const discountINR = Math.round(grossAmountINR * (safeDiscount / 100));
  const lineSubtotalINR = grossAmountINR - discountINR;
  const lineCostINR = Math.round(quantityKg * input.unitCostPerKgINR);

  return {
    saleUnit: 'kg',
    billedQty: quantityKg,
    quantityKg,
    unitPriceINR: input.pricePerKgINR,
    grossAmountINR,
    discountINR,
    lineSubtotalINR,
    lineCostINR,
  };
}

export interface InvoiceTaxResult {
  taxScheme: TaxScheme;
  taxableValueINR: number;
  gstRatePct: number;
  gstINR: number;
  cgstINR: number;
  sgstINR: number;
  totalPayableByCustomerINR: number;
  internalCompositionTaxLiabilityINR: number;
  invoiceHeading: string;
  taxDeclarationNote: string;
}

/**
 * Computes GST under Regular 5% GST vs Composition Scheme (Section 10 CGST Act).
 * Under Composition Scheme:
 * - Customer is charged 0% GST (Bill of Supply, cannot collect tax from buyer).
 * - Shop tracks its internal turnover tax liability (default 1% for sweet shop traders/manufacturers).
 */
export function calculateInvoiceTax(params: {
  subtotalINR: number;
  discountINR: number;
  taxScheme: TaxScheme;
  compositionRatePct?: number;
}): InvoiceTaxResult {
  const taxableValueINR = Math.max(0, Math.round(params.subtotalINR - params.discountINR));
  const compRate = params.compositionRatePct ?? 1;

  if (params.taxScheme === 'COMPOSITION_SCHEME') {
    const internalLiability = Math.round((taxableValueINR * compRate) / 100);
    return {
      taxScheme: 'COMPOSITION_SCHEME',
      taxableValueINR,
      gstRatePct: 0,
      gstINR: 0,
      cgstINR: 0,
      sgstINR: 0,
      totalPayableByCustomerINR: taxableValueINR,
      internalCompositionTaxLiabilityINR: internalLiability,
      invoiceHeading: 'BILL OF SUPPLY',
      taxDeclarationNote:
        'Composition taxable person, not eligible to collect tax on supplies (Sec. 10 CGST Act).',
    };
  }

  const gstINR = Math.round(taxableValueINR * 0.05);
  const cgstINR = Math.round(gstINR / 2);
  const sgstINR = gstINR - cgstINR;
  return {
    taxScheme: 'REGULAR_5_PCT',
    taxableValueINR,
    gstRatePct: 5,
    gstINR,
    cgstINR,
    sgstINR,
    totalPayableByCustomerINR: taxableValueINR + gstINR,
    internalCompositionTaxLiabilityINR: 0,
    invoiceHeading: 'TAX INVOICE',
    taxDeclarationNote: '5% GST (2.5% CGST + 2.5% SGST) under HSN 21069099.',
  };
}

export interface CustomerUdhaarSummary {
  customerId: string;
  customerName: string;
  customerPhone: string;
  branchId: string;
  totalCreditBilledINR: number;
  totalPaymentsReceivedINR: number;
  balanceOwedINR: number;
  lastActivityDate: string;
  transactionCount: number;
}

export function computeUdhaarSummaries(
  customers: CustomerProfile[],
  udhaarLedger: UdhaarTransaction[]
): {
  summaries: CustomerUdhaarSummary[];
  totalReceivableINR: number;
  customersWithDues: number;
} {
  const map = new Map<string, CustomerUdhaarSummary>();

  for (const c of customers) {
    map.set(c.id, {
      customerId: c.id,
      customerName: c.name,
      customerPhone: c.phone,
      branchId: c.preferredBranchId,
      totalCreditBilledINR: 0,
      totalPaymentsReceivedINR: 0,
      balanceOwedINR: 0,
      lastActivityDate: '',
      transactionCount: 0,
    });
  }

  for (const tx of udhaarLedger) {
    let row = map.get(tx.customerId);
    if (!row) {
      row = {
        customerId: tx.customerId,
        customerName: tx.customerName,
        customerPhone: tx.customerPhone,
        branchId: tx.branchId,
        totalCreditBilledINR: 0,
        totalPaymentsReceivedINR: 0,
        balanceOwedINR: 0,
        lastActivityDate: tx.date,
        transactionCount: 0,
      };
      map.set(tx.customerId, row);
    }

    if (tx.type === 'CREDIT_BILL') {
      row.totalCreditBilledINR += tx.amountINR;
      row.balanceOwedINR += tx.amountINR;
    } else {
      row.totalPaymentsReceivedINR += tx.amountINR;
      row.balanceOwedINR = Math.max(0, row.balanceOwedINR - tx.amountINR);
    }
    row.transactionCount += 1;
    if (!row.lastActivityDate || tx.date > row.lastActivityDate) {
      row.lastActivityDate = tx.date;
    }
  }

  const summaries = Array.from(map.values())
    .filter((s) => s.transactionCount > 0 || s.balanceOwedINR > 0)
    .sort((a, b) => b.balanceOwedINR - a.balanceOwedINR);

  const totalReceivableINR = summaries.reduce((sum, s) => sum + s.balanceOwedINR, 0);
  const customersWithDues = summaries.filter((s) => s.balanceOwedINR > 0).length;

  return { summaries, totalReceivableINR, customersWithDues };
}

export interface GwalaDuesSummary {
  gwalaId: string;
  name: string;
  phone: string;
  village: string;
  milkType: GwalaProfile['milkType'];
  ratePerLitreINR: number;
  active: boolean;
  totalLitresSupplied: number;
  avgFatPct: number;
  grossPayableINR: number;
  totalPaidINR: number;
  balanceOwedINR: number;
  deliveryCount: number;
  lastDeliveryDate: string;
}

export function computeGwalaDues(
  gwalas: GwalaProfile[],
  milkRegister: MilkDeliveryEntry[],
  gwalaPayouts: GwalaPayoutEntry[]
): {
  summaries: GwalaDuesSummary[];
  totalLitresAll: number;
  totalGrossPayableINR: number;
  totalPaidINR: number;
  totalOwedINR: number;
} {
  const summaries: GwalaDuesSummary[] = gwalas.map((g) => {
    const deliveries = milkRegister.filter((m) => m.gwalaId === g.id);
    const payouts = gwalaPayouts.filter((p) => p.gwalaId === g.id);
    const totalLitresSupplied =
      Math.round(deliveries.reduce((sum, d) => sum + d.litres, 0) * 10) / 10;
    const avgFatPct =
      deliveries.length > 0
        ? Math.round(
            (deliveries.reduce((sum, d) => sum + d.fatPct, 0) / deliveries.length) * 10
          ) / 10
        : 0;
    const grossPayableINR = Math.round(deliveries.reduce((sum, d) => sum + d.amountINR, 0));
    const totalPaidINR = Math.round(payouts.reduce((sum, p) => sum + p.amountINR, 0));
    const balanceOwedINR = Math.max(0, grossPayableINR - totalPaidINR);
    const lastDeliveryDate = deliveries.reduce(
      (latest, d) => (d.date > latest ? d.date : latest),
      ''
    );

    return {
      gwalaId: g.id,
      name: g.name,
      phone: g.phone,
      village: g.village,
      milkType: g.milkType,
      ratePerLitreINR: g.ratePerLitreINR,
      active: g.active,
      totalLitresSupplied,
      avgFatPct,
      grossPayableINR,
      totalPaidINR,
      balanceOwedINR,
      deliveryCount: deliveries.length,
      lastDeliveryDate,
    };
  });

  summaries.sort((a, b) => b.balanceOwedINR - a.balanceOwedINR);

  return {
    summaries,
    totalLitresAll: Math.round(summaries.reduce((s, x) => s + x.totalLitresSupplied, 0) * 10) / 10,
    totalGrossPayableINR: summaries.reduce((s, x) => s + x.grossPayableINR, 0),
    totalPaidINR: summaries.reduce((s, x) => s + x.totalPaidINR, 0),
    totalOwedINR: summaries.reduce((s, x) => s + x.balanceOwedINR, 0),
  };
}

export function generateBranchIdFromName(name: string, existingBranches: Branch[]): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  const base = slug ? `BRANCH_${slug}` : `BRANCH_${existingBranches.length + 1}`;
  if (!existingBranches.some((b) => b.id === base)) return base;
  return `${base}_${existingBranches.length + 1}`;
}
