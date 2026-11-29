import { useMemo, useState } from 'react';
import { Check, Copy, QrCode, Smartphone, Volume2 } from 'lucide-react';
import { formatINR } from '../engine/ledger';
import {
  buildUpiPaymentUri,
  generateScannableQrMatrix,
  isValidUpiVpa,
} from '../engine/upiQr';

interface ScannableQrSvgProps {
  payload: string;
  sizePx?: number;
  className?: string;
}

/**
 * Pure React SVG renderer for genuine ISO/IEC 18004 scannable QR codes.
 * Uses crisp vector <rect> elements (no raw HTML injection, zero blur at print/screen DPI).
 */
export function ScannableQrSvg({ payload, sizePx = 156, className = '' }: ScannableQrSvgProps) {
  const matrix = useMemo(() => generateScannableQrMatrix(payload), [payload]);
  if (matrix.length === 0) return null;

  const quietZone = 2;
  const viewBoxSize = matrix.length + quietZone * 2;

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Scannable UPI Payment QR Code"
      className={className}
    >
      <rect x={0} y={0} width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? (
            <rect
              key={`${r}-${c}`}
              x={c + quietZone}
              y={r + quietZone}
              width={1}
              height={1}
              fill="#111111"
            />
          ) : null
        )
      )}
    </svg>
  );
}

interface LiveUpiQrCardProps {
  vpa: string;
  payeeName: string;
  amountINR: number;
  referenceLabel?: string;
  compact?: boolean;
  onConfigureUpi?: () => void;
}

export function LiveUpiQrCard({
  vpa,
  payeeName,
  amountINR,
  referenceLabel,
  compact = false,
  onConfigureUpi,
}: LiveUpiQrCardProps) {
  const [copied, setCopied] = useState(false);

  const validVpa = isValidUpiVpa(vpa);
  const upiUri = useMemo(
    () =>
      validVpa && amountINR > 0
        ? buildUpiPaymentUri({
            vpa,
            payeeName,
            amountINR,
            transactionNote: referenceLabel ? `Bill ${referenceLabel}` : `${payeeName} Bill`,
            transactionRef: referenceLabel,
          })
        : '',
    [validVpa, vpa, payeeName, amountINR, referenceLabel]
  );

  const handleCopyUri = async () => {
    if (!upiUri) return;
    try {
      await navigator.clipboard.writeText(upiUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  if (!validVpa) {
    return (
      <div
        data-testid="live-upi-qr-missing"
        className="p-3.5 rounded-xl border border-dashed text-xs space-y-2"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg-surface-muted)',
        }}
      >
        <div className="flex items-center gap-2 font-semibold">
          <QrCode className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
          <span>Set your Shop UPI ID to show Live Payment QR</span>
        </div>
        <p style={{ color: 'var(--text-muted)' }}>
          Add your real merchant VPA (e.g. <code>yourshop@icici</code>) in{' '}
          <strong>11 Shop Setup</strong> to display exact-amount scannable UPI QRs on counter bills
          and thermal receipts.
        </p>
        {onConfigureUpi && (
          <button
            type="button"
            onClick={onConfigureUpi}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold matrics-accent-btn cursor-pointer"
          >
            Configure UPI ID
          </button>
        )}
      </div>
    );
  }

  if (amountINR <= 0 || !upiUri) return null;

  return (
    <div
      data-testid="live-upi-qr-card"
      data-upi-uri={upiUri}
      className="rounded-xl border p-3.5 space-y-3"
      style={{
        borderColor: 'var(--accent-primary)',
        backgroundColor: 'var(--bg-surface-muted)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">Scan &amp; Pay Exact Bill via UPI</div>
            <div className="text-[11px] font-mono-num truncate" style={{ color: 'var(--text-muted)' }}>
              {vpa}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>
            Exact Amt
          </div>
          <div
            data-testid="live-upi-qr-amount"
            className="font-mono-num text-sm font-bold"
            style={{ color: 'var(--accent-primary)' }}
          >
            {formatINR(amountINR)}
          </div>
        </div>
      </div>

      <div className={`flex ${compact ? 'flex-row items-center gap-3' : 'flex-col sm:flex-row items-center gap-4'}`}>
        <div className="p-2 bg-white rounded-lg border border-black/10 shrink-0 shadow-xs">
          <ScannableQrSvg payload={upiUri} sizePx={compact ? 116 : 148} />
        </div>

        <div className="flex-1 min-w-0 space-y-2 text-xs">
          <div className="flex items-start gap-1.5">
            <Smartphone className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span>
              Customer scans with <strong>GPay, PhonePe, Paytm, or BHIM</strong> — amount{' '}
              <strong className="font-mono-num">{formatINR(amountINR)}</strong> is pre-filled.
            </span>
          </div>
          <div className="flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <Volume2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Confirm receipt on your UPI Soundbox or phone before clicking Post Sale.</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleCopyUri}
              className="px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'UPI Link Copied' : 'Copy UPI Link'}</span>
            </button>
            {referenceLabel && (
              <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                Ref: {referenceLabel}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
