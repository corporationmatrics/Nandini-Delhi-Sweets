import { formatINR } from './ledger';
import type { BulkOrder, SalesInvoice, StorefrontOrder } from './types';
import { buildUpiPaymentUri, isValidUpiVpa } from './upiQr';

/**
 * Normalizes Indian phone numbers to WhatsApp `wa.me` format (`91XXXXXXXXXX`).
 * Returns empty string if no valid phone digits exist (so `wa.me/?text=...` opens contact picker).
 */
export function normalizeIndianWhatsAppPhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return '';
}

/**
 * Generates an official click-to-chat WhatsApp URL (`https://wa.me/...`).
 * Always render with `<a target="_blank" rel="noopener noreferrer">` (no window.open popups).
 */
export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const normalized = normalizeIndianWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildWhatsAppReceiptMessage(params: {
  shopName: string;
  gstin?: string;
  fssaiNo?: string;
  upiVpa?: string;
  branchName?: string;
  invoice: SalesInvoice;
}): string {
  const { shopName, gstin, fssaiNo, upiVpa, branchName, invoice } = params;
  const isComposition = invoice.taxScheme === 'COMPOSITION_SCHEME';

  const lines: string[] = [
    `*${shopName}*`,
    branchName ? `${branchName}` : '',
    isComposition ? '_Bill of Supply (Composition Scheme)_' : '_Tax Invoice (HSN 2106)_',
    '────────────────────',
    `Bill No: *${invoice.id}*`,
    `Date: ${invoice.timestamp}`,
    `Customer: ${invoice.customerName}`,
    '',
    '*Items:*',
  ].filter((l) => l !== '');

  for (const item of invoice.items) {
    const qtyText =
      item.saleUnit === 'pcs'
        ? `${item.billedQty ?? Math.round(item.quantityKg * (item.piecesPerKg ?? 20))} pcs`
        : `${item.quantityKg} kg`;
    lines.push(
      `• ${item.productName} (${qtyText} × ${formatINR(item.unitPriceINR)}) = *${formatINR(item.lineSubtotalINR)}*`
    );
  }

  lines.push('────────────────────');
  if (invoice.discountINR > 0) {
    lines.push(`Discount: -${formatINR(invoice.discountINR)}`);
  }
  if (isComposition) {
    lines.push('GST: ₹0 (Composition Taxable Person)');
  } else {
    lines.push(`GST (5%): ${formatINR(invoice.gstINR)}`);
  }
  if (invoice.deliveryAndPackagingExtraINR > 0) {
    lines.push(`Packing / Delivery: ${formatINR(invoice.deliveryAndPackagingExtraINR)}`);
  }
  lines.push(`*Grand Total: ${formatINR(invoice.totalINR)}*`);
  lines.push(
    invoice.paymentMethod === 'UDHAAR'
      ? `Payment: *UDHAAR (Credit Due: ${formatINR(invoice.udhaarDueINR ?? invoice.totalINR)})*`
      : `Paid via: *${invoice.paymentMethod}*`
  );

  if (
    (invoice.paymentMethod === 'UPI' || invoice.paymentMethod === 'UDHAAR') &&
    isValidUpiVpa(upiVpa)
  ) {
    lines.push('');
    lines.push(`UPI ID: ${upiVpa}`);
    const upiLink = buildUpiPaymentUri({
      vpa: upiVpa!,
      payeeName: shopName,
      amountINR: invoice.paymentMethod === 'UDHAAR' ? invoice.udhaarDueINR ?? invoice.totalINR : invoice.totalINR,
      transactionNote: `Bill ${invoice.id}`,
      transactionRef: invoice.id,
    });
    if (upiLink) {
      lines.push(`Pay via UPI: ${upiLink}`);
    }
  }

  const legalParts: string[] = [];
  if (gstin) legalParts.push(`GSTIN: ${gstin}`);
  if (fssaiNo) legalParts.push(`FSSAI: ${fssaiNo}`);
  if (legalParts.length > 0) {
    lines.push('');
    lines.push(legalParts.join(' · '));
  }
  lines.push('Thank you for shopping fresh mithai with us!');

  return lines.join('\n');
}

export function buildWhatsAppStorefrontOrderAlert(params: {
  shopName: string;
  order: StorefrontOrder;
  branchName?: string;
  upiVpa?: string;
}): string {
  const { shopName, order, branchName, upiVpa } = params;

  const statusHeadline: Record<StorefrontOrder['status'], string> = {
    NEW: 'We have received your order request!',
    CONFIRMED: 'Your order is CONFIRMED and scheduled for fresh preparation!',
    DISPATCHED: 'Your fresh mithai order is READY / DISPATCHED!',
    COMPLETED: 'Thank you! Your order has been completed.',
  };

  const lines: string[] = [
    `*${shopName}* — Order Update`,
    `Namaste ${order.customerName} ji,`,
    statusHeadline[order.status],
    '────────────────────',
    `Order Ref: *${order.orderCode}* (${order.type.replace('_', ' ')})`,
    `Items: ${order.itemsSummary}`,
    `Pickup / Delivery Date: *${order.deliveryDate}*`,
    branchName ? `Branch: ${branchName}` : '',
    `Estimated Total: *${formatINR(order.estimatedTotalINR)}*`,
  ].filter(Boolean);

  if (order.guestCount) {
    lines.push(`Guests: ${order.guestCount}`);
  }
  if (isValidUpiVpa(upiVpa) && order.status !== 'COMPLETED') {
    lines.push('');
    lines.push(`Advance / Payment UPI: ${upiVpa}`);
  }
  lines.push('');
  lines.push('Reply on WhatsApp if you need any changes.');
  return lines.join('\n');
}

export function buildWhatsAppBulkOrderAlert(params: {
  shopName: string;
  order: BulkOrder;
  branchName?: string;
}): string {
  const { shopName, order, branchName } = params;
  const balance = Math.max(0, order.totalValueINR - order.advancePaidINR);
  const statusText =
    order.status === 'CONFIRMED'
      ? 'Confirmed in our kitchen calendar'
      : order.status === 'IN_PRODUCTION'
      ? 'Currently being prepared fresh in our kitchen'
      : 'Delivered — thank you for celebrating with us!';

  return [
    `*${shopName}* — Bulk / Wedding Order Update`,
    `Namaste ${order.customerName} ji,`,
    `Event: *${order.eventName}* (${order.id})`,
    `Status: *${statusText}*`,
    `Sweet: ${order.productName} · *${order.quantityKg} kg*`,
    `Due Date: ${order.dueDate}${branchName ? ` · ${branchName}` : ''}`,
    `Order Value: ${formatINR(order.totalValueINR)} | Advance: ${formatINR(order.advancePaidINR)} | Balance: *${formatINR(balance)}*`,
  ].join('\n');
}

export function buildWhatsAppUdhaarReminderMessage(params: {
  shopName: string;
  customerName: string;
  balanceOwedINR: number;
  upiVpa?: string;
}): string {
  const { shopName, customerName, balanceOwedINR, upiVpa } = params;
  const lines = [
    `*${shopName}* — Friendly Payment Reminder`,
    `Namaste ${customerName} ji,`,
    `Your current Udhaar (credit) balance is *${formatINR(balanceOwedINR)}*.`,
  ];
  if (isValidUpiVpa(upiVpa)) {
    lines.push(`You can pay conveniently via UPI: *${upiVpa}*`);
  }
  lines.push('Please share a screenshot once paid. Thank you for your continued trust!');
  return lines.join('\n');
}

export function buildWhatsAppStaffInviteMessage(params: {
  shopName: string;
  staffName: string;
  email: string;
  roleLabel: string;
  branchName: string;
  appUrl?: string;
}): string {
  const lines = [
    `*${params.shopName}* — Staff Access Invitation`,
    `Namaste ${params.staffName},`,
    `You have been invited as *${params.roleLabel}* for *${params.branchName}*.`,
    `Sign in with your Google email: *${params.email}*`,
  ];
  if (params.appUrl) {
    lines.push(`Open App: ${params.appUrl}`);
  }
  lines.push('Your role and branch permissions will activate automatically upon sign-in.');
  return lines.join('\n');
}
