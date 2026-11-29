import QRCode from 'qrcode';

export interface UpiPaymentUriParams {
  vpa: string;
  payeeName: string;
  amountINR: number;
  transactionNote?: string;
  transactionRef?: string;
}

const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;

export function isValidUpiVpa(vpa: string | undefined | null): boolean {
  if (!vpa) return false;
  return UPI_VPA_REGEX.test(vpa.trim());
}

/**
 * Formats an INR amount to NPCI UPI deep-link spec (max 2 decimals, positive).
 */
export function formatUpiAmount(amountINR: number): string {
  const safe = Number.isFinite(amountINR) ? Math.max(0, Math.round(amountINR * 100) / 100) : 0;
  return safe.toFixed(2);
}

/**
 * Builds an NPCI-compliant `upi://pay` deep link accepted by GPay, PhonePe, Paytm, BHIM, and bank UPI apps.
 */
export function buildUpiPaymentUri(params: UpiPaymentUriParams): string {
  const cleanVpa = params.vpa.trim();
  if (!isValidUpiVpa(cleanVpa)) {
    return '';
  }

  const cleanPayee = (params.payeeName || 'Mithai Shop').trim().slice(0, 60);
  const amount = Number.isFinite(params.amountINR)
    ? Math.max(0, Math.round(params.amountINR * 100) / 100)
    : 0;

  const queryParts: string[] = [
    `pa=${encodeURIComponent(cleanVpa)}`,
    `pn=${encodeURIComponent(cleanPayee)}`,
  ];

  if (amount > 0) {
    queryParts.push(`am=${formatUpiAmount(amount)}`);
  }

  queryParts.push('cu=INR');

  if (params.transactionNote && params.transactionNote.trim()) {
    queryParts.push(`tn=${encodeURIComponent(params.transactionNote.trim().slice(0, 50))}`);
  }

  if (params.transactionRef && params.transactionRef.trim()) {
    const cleanRef = params.transactionRef
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 35);
    if (cleanRef) {
      queryParts.push(`tr=${encodeURIComponent(cleanRef)}`);
    }
  }

  return `upi://pay?${queryParts.join('&')}`;
}

/**
 * Generates a genuine ISO/IEC 18004 scannable QR code boolean matrix using `qrcode`.
 * Synchronous and React-safe (renders cleanly as pure <svg><rect /></svg> without raw HTML injection).
 */
export function generateScannableQrMatrix(payload: string): boolean[][] {
  const text = (payload || '').trim();
  if (!text) return [];
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(qr.modules.get(r, c)));
    }
    matrix.push(row);
  }
  return matrix;
}
