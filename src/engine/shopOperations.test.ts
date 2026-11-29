import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceTax,
  calculateLineItemPricing,
  computeGwalaDues,
  computeUdhaarSummaries,
  generateBranchIdFromName,
} from './shopOperations';
import { getTodayIsoDate, shiftIsoDate } from './dateUtils';
import type {
  Branch,
  CustomerProfile,
  GwalaPayoutEntry,
  GwalaProfile,
  MilkDeliveryEntry,
  UdhaarTransaction,
} from './types';

test('calculateLineItemPricing accurately bills by piece and converts to kg for stock deduction', () => {
  // Rasgulla: ₹420/kg, 20 pcs/kg, ₹22/pc
  const res = calculateLineItemPricing({
    saleUnit: 'pcs',
    qty: 6,
    pricePerKgINR: 420,
    pricePerPieceINR: 22,
    piecesPerKg: 20,
    discountPct: 0,
    unitCostPerKgINR: 240,
  });

  assert.equal(res.saleUnit, 'pcs');
  assert.equal(res.billedQty, 6);
  assert.equal(res.quantityKg, 0.3); // 6 / 20 = 0.3 kg
  assert.equal(res.unitPriceINR, 22);
  assert.equal(res.lineSubtotalINR, 132); // 6 * 22
  assert.equal(res.lineCostINR, 72); // 0.3 * 240
});

test('calculateLineItemPricing handles kg billing with discount accurately', () => {
  const res = calculateLineItemPricing({
    saleUnit: 'kg',
    qty: 1.5,
    pricePerKgINR: 960,
    discountPct: 10,
    unitCostPerKgINR: 600,
  });

  assert.equal(res.quantityKg, 1.5);
  assert.equal(res.grossAmountINR, 1440);
  assert.equal(res.discountINR, 144);
  assert.equal(res.lineSubtotalINR, 1296);
  assert.equal(res.lineCostINR, 900);
});

test('calculateInvoiceTax charges 0% customer GST under Composition Scheme and tracks internal liability', () => {
  const comp = calculateInvoiceTax({
    subtotalINR: 2000,
    discountINR: 0,
    taxScheme: 'COMPOSITION_SCHEME',
    compositionRatePct: 1,
  });

  assert.equal(comp.gstINR, 0);
  assert.equal(comp.totalPayableByCustomerINR, 2000);
  assert.equal(comp.internalCompositionTaxLiabilityINR, 20);
  assert.equal(comp.invoiceHeading, 'BILL OF SUPPLY');

  const reg = calculateInvoiceTax({
    subtotalINR: 2000,
    discountINR: 0,
    taxScheme: 'REGULAR_5_PCT',
  });
  assert.equal(reg.gstINR, 100);
  assert.equal(reg.cgstINR, 50);
  assert.equal(reg.sgstINR, 50);
  assert.equal(reg.totalPayableByCustomerINR, 2100);
  assert.equal(reg.invoiceHeading, 'TAX INVOICE');
});

test('computeUdhaarSummaries reconciles credit bills and partial settlements per customer', () => {
  const customers: CustomerProfile[] = [
    {
      id: 'cust-1',
      name: 'Ramesh Agrawal',
      phone: '+91 98261 11111',
      segment: 'LOYAL_REGULAR',
      totalOrders: 5,
      lifetimeSpendINR: 15000,
      loyaltyPoints: 150,
      favoriteProduct: 'Dehrori',
      preferredBranchId: 'MAIN',
    },
  ];
  const txns: UdhaarTransaction[] = [
    {
      id: 'u1',
      date: '2026-04-01',
      timestamp: '2026-04-01 11:00',
      customerId: 'cust-1',
      customerName: 'Ramesh Agrawal',
      customerPhone: '+91 98261 11111',
      branchId: 'MAIN',
      type: 'CREDIT_BILL',
      amountINR: 2450,
      invoiceId: 'INV-1',
      note: 'Wedding tasting box',
      actor: 'Cashier',
    },
    {
      id: 'u2',
      date: '2026-04-03',
      timestamp: '2026-04-03 18:10',
      customerId: 'cust-1',
      customerName: 'Ramesh Agrawal',
      customerPhone: '+91 98261 11111',
      branchId: 'MAIN',
      type: 'PAYMENT_RECEIVED',
      amountINR: 1000,
      paymentMode: 'UPI',
      note: 'Part payment via PhonePe',
      actor: 'Owner',
    },
  ];

  const { summaries, totalReceivableINR, customersWithDues } = computeUdhaarSummaries(
    customers,
    txns
  );
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].balanceOwedINR, 1450);
  assert.equal(totalReceivableINR, 1450);
  assert.equal(customersWithDues, 1);
});

test('computeGwalaDues accurately tracks litres supplied, avg fat, paid amount, and net owed', () => {
  const gwalas: GwalaProfile[] = [
    {
      id: 'gw-1',
      name: 'Ramprasad Yadav',
      phone: '+91 94252 33001',
      village: 'Abhanpur',
      milkType: 'BUFFALO',
      ratePerLitreINR: 62,
      active: true,
    },
  ];
  const entries: MilkDeliveryEntry[] = [
    {
      id: 'm1',
      date: '2026-04-01',
      shift: 'MORNING',
      gwalaId: 'gw-1',
      gwalaName: 'Ramprasad Yadav',
      litres: 60,
      fatPct: 6.8,
      snfPct: 9.0,
      ratePerLitreINR: 62,
      amountINR: 3720,
      branchId: 'MAIN',
      qualityStatus: 'ACCEPTED',
    },
    {
      id: 'm2',
      date: '2026-04-01',
      shift: 'EVENING',
      gwalaId: 'gw-1',
      gwalaName: 'Ramprasad Yadav',
      litres: 40,
      fatPct: 6.4,
      snfPct: 8.8,
      ratePerLitreINR: 62,
      amountINR: 2480,
      branchId: 'MAIN',
      qualityStatus: 'ACCEPTED',
    },
  ];
  const payouts: GwalaPayoutEntry[] = [
    {
      id: 'gp-1',
      date: '2026-04-02',
      gwalaId: 'gw-1',
      gwalaName: 'Ramprasad Yadav',
      amountINR: 4000,
      paymentMode: 'CASH',
      actor: 'Owner',
    },
  ];

  const res = computeGwalaDues(gwalas, entries, payouts);
  assert.equal(res.summaries[0].totalLitresSupplied, 100);
  assert.equal(res.summaries[0].avgFatPct, 6.6);
  assert.equal(res.summaries[0].grossPayableINR, 6200);
  assert.equal(res.summaries[0].totalPaidINR, 4000);
  assert.equal(res.summaries[0].balanceOwedINR, 2200);
  assert.equal(res.totalOwedINR, 2200);
});

test('dateUtils produces real live YYYY-MM-DD and shifts cleanly across month boundaries', () => {
  const fixedDate = new Date(2026, 2, 30); // 2026-03-30 local
  assert.equal(getTodayIsoDate(fixedDate), '2026-03-30');
  assert.equal(shiftIsoDate('2026-03-30', 3), '2026-04-02');
  assert.equal(shiftIsoDate('2026-03-02', -4), '2026-02-26');
});

test('generateBranchIdFromName allows creating dynamic 4th+ branches without code changes', () => {
  const existing: Branch[] = [
    {
      id: 'MAIN',
      code: 'HQ-01',
      name: 'Main',
      location: 'Raipur',
      type: 'CENTRAL_KITCHEN',
      dailyOverheadINR: 4200,
      monthlyRentINR: 65000,
      manager: 'Rajesh',
    },
  ];
  const id = generateBranchIdFromName('Shankar Nagar Express', existing);
  assert.equal(id, 'BRANCH_SHANKAR_NAGAR_EXPR');
});
