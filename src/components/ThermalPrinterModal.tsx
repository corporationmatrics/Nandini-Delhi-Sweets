import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  MessageCircle,
  Printer,
  Scissors,
  Terminal,
  Usb,
  X,
} from 'lucide-react';
import {
  compileEscPosBytes,
  formatEscPosHexPreview,
  generateDeterministicBarcodeBars,
  getColumnsForPaperWidth,
  type ThermalDocumentPayload,
  type ThermalPaperWidth,
} from '../engine/thermalPrinter';
import { buildWhatsAppUrl } from '../engine/whatsappShare';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import { ScannableQrSvg } from './LiveUpiQrCard';

export interface ThermalPrintRequest {
  title: string;
  defaultPaperWidth: ThermalPaperWidth;
  buildForWidth: (width: ThermalPaperWidth) => ThermalDocumentPayload;
  whatsappShare?: {
    phone?: string;
    message: string;
    label?: string;
  };
}

interface ThermalPrinterModalProps {
  request: ThermalPrintRequest | null;
  printer: ThermalPrinterController;
  onClose: () => void;
}

export function ThermalPrinterModal({
  request,
  printer,
  onClose,
}: ThermalPrinterModalProps) {
  const [selectedWidth, setSelectedWidth] = useState<ThermalPaperWidth>(
    request?.defaultPaperWidth ?? printer.settings.paperWidth
  );
  const [copies, setCopies] = useState<1 | 2>(printer.settings.printCopies);
  const [viewMode, setViewMode] = useState<'paper' | 'escpos'>('paper');
  const [justPrintedMsg, setJustPrintedMsg] = useState<string | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);

  // Keep local width aligned when opening a new document type (e.g., 50x30mm batch label vs 80mm receipt)
  const [lastRequestTitle, setLastRequestTitle] = useState<string | null>(null);
  if (request && request.title !== lastRequestTitle) {
    setLastRequestTitle(request.title);
    setSelectedWidth(request.defaultPaperWidth);
    setCopies(printer.settings.printCopies);
    setViewMode('paper');
    setJustPrintedMsg(null);
    setCopiedWa(false);
  }

  const documentPayload = useMemo(() => {
    if (!request) return null;
    return request.buildForWidth(selectedWidth);
  }, [request, selectedWidth]);

  const escPosBytes = useMemo(() => {
    if (!documentPayload) return new Uint8Array();
    return compileEscPosBytes({
      lines: documentPayload.lines,
      copies,
      autoCut: printer.settings.autoCutPaper,
      kickCashDrawer: Boolean(
        printer.settings.kickCashDrawerOnCash && documentPayload.isCashSale
      ),
    });
  }, [documentPayload, copies, printer.settings.autoCutPaper, printer.settings.kickCashDrawerOnCash]);

  const escPosHex = useMemo(() => formatEscPosHexPreview(escPosBytes, 240), [escPosBytes]);

  const barcodeBars = useMemo(
    () => (documentPayload?.barcodeValue ? generateDeterministicBarcodeBars(documentPayload.barcodeValue) : []),
    [documentPayload?.barcodeValue]
  );

  const upiAmountLabel = useMemo(() => {
    if (!documentPayload?.upiQrPayload) return null;
    const match = documentPayload.upiQrPayload.match(/[?&]am=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }, [documentPayload?.upiQrPayload]);

  if (!request || !documentPayload) return null;

  const cols = getColumnsForPaperWidth(selectedWidth);
  const paperWidthClass =
    selectedWidth === '80mm'
      ? 'w-fit min-w-[352px] max-w-full'
      : selectedWidth === '58mm'
      ? 'w-fit min-w-[264px] max-w-full'
      : 'w-fit min-w-[244px] max-w-full';

  const handlePrintNow = async () => {
    const job = await printer.printDocument(documentPayload, {
      paperWidth: selectedWidth,
      copies,
    });
    setJustPrintedMsg(
      `Job ${job.id} dispatched (${job.paperWidth}, ${job.copies}x, ${job.byteLength} bytes ESC/POS).`
    );
  };

  const handleExportBin = () => {
    printer.exportEscPosBinary(documentPayload, {
      paperWidth: selectedWidth,
      copies,
    });
    setJustPrintedMsg(`Raw ESC/POS .bin downloaded (${escPosBytes.length} bytes).`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Thermal Print Preview: ${documentPayload.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl matrics-surface shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
              <Printer className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base truncate">
                {documentPayload.title}
              </h2>
              <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                {printer.settings.printerName} · {selectedWidth} thermal roll ({cols} cols) ·{' '}
                {escPosBytes.length} bytes ESC/POS
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close thermal print preview"
            onClick={onClose}
            className="p-2 rounded-lg border hover:opacity-80"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 items-start">
          {/* Left: Authentic Thermal Paper Roll Preview or Raw ESC/POS Hex */}
          <div
            className="lg:col-span-7 p-5 sm:p-6 flex flex-col items-center justify-start gap-4 border-b lg:border-b-0 lg:border-r min-h-full"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              role="tablist"
              aria-label="Preview format"
              className="inline-flex items-center p-1 rounded-lg border self-center"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'paper'}
                onClick={() => setViewMode('paper')}
                className="px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5"
                style={
                  viewMode === 'paper'
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Thermal Paper Preview</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'escpos'}
                onClick={() => setViewMode('escpos')}
                className="px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5"
                style={
                  viewMode === 'escpos'
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Raw ESC/POS ({escPosBytes.length}B)</span>
              </button>
            </div>

            {viewMode === 'paper' ? (
              <div
                data-testid="thermal-paper-preview"
                className={`${paperWidthClass} bg-[#FFFDF8] text-[#111111] shadow-lg border border-stone-300 rounded-sm overflow-hidden`}
              >
                {/* Top thermal perforation strip */}
                <div className="h-2.5 bg-[repeating-linear-gradient(90deg,#e7e5e4_0,#e7e5e4_6px,transparent_6px,transparent_12px)] border-b border-dashed border-stone-300" />

                <div className="px-4 py-3.5 space-y-2.5">
                  <pre className="font-mono-num text-[10.5px] leading-[1.36] whitespace-pre text-[#111111]">
                    {documentPayload.lines.join('\n')}
                  </pre>

                  {/* Genuine Scannable UPI Payment QR Block for GST Receipts */}
                  {documentPayload.upiQrPayload && (
                    <div
                      data-testid="thermal-upi-qr-block"
                      data-upi-uri={documentPayload.upiQrPayload}
                      className="pt-2 border-t border-dashed border-stone-400 flex flex-col items-center gap-1"
                    >
                      <div className="bg-white p-1.5 border border-stone-300 rounded-xs">
                        <ScannableQrSvg payload={documentPayload.upiQrPayload} sizePx={116} />
                      </div>
                      <span className="font-mono-num text-[10px] font-bold text-stone-800">
                        {upiAmountLabel
                          ? `SCAN TO PAY Rs.${upiAmountLabel} VIA UPI`
                          : 'SCAN TO PAY VIA UPI'}
                      </span>
                      <span className="font-mono-num text-[9px] text-stone-600">
                        GPay · PhonePe · Paytm · BHIM
                      </span>
                    </div>
                  )}

                  {/* Deterministic 1D Barcode for Batch / Invoice Traceability */}
                  {documentPayload.barcodeValue && barcodeBars.length > 0 && (
                    <div className="pt-2 border-t border-dashed border-stone-400 flex flex-col items-center gap-1">
                      <svg
                        viewBox={`0 0 ${Math.max(120, (barcodeBars[barcodeBars.length - 1]?.x ?? 100) + 8)} 34`}
                        className="w-full max-w-[220px] h-8"
                        role="img"
                        aria-label={`Barcode ${documentPayload.barcodeValue}`}
                      >
                        {barcodeBars.map((bar, idx) => (
                          <rect
                            key={idx}
                            x={bar.x}
                            y={2}
                            width={bar.w}
                            height={30}
                            fill="#111111"
                          />
                        ))}
                      </svg>
                      <span className="font-mono-num text-[10px] tracking-widest text-stone-800">
                        *{documentPayload.barcodeValue}*
                      </span>
                    </div>
                  )}
                </div>

                {/* Bottom cutter edge indicator */}
                <div className="px-3 py-1.5 bg-stone-100 border-t border-dashed border-stone-400 flex items-center justify-between text-[10px] font-mono-num text-stone-600">
                  <span className="flex items-center gap-1">
                    <Scissors className="w-3 h-3" />
                    {printer.settings.autoCutPaper ? 'GS V AUTO-CUT' : 'MANUAL TEAR'}
                  </span>
                  <span>{selectedWidth.toUpperCase()}</span>
                </div>
              </div>
            ) : (
              <div className="w-full rounded-xl bg-[#140B06] text-[#F5E6DC] p-4 border border-orange-500/20 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold flex items-center gap-1.5 text-orange-400">
                    <Terminal className="w-3.5 h-3.5" />
                    ESC/POS Command Stream
                  </span>
                  <span className="font-mono-num text-[11px] opacity-75">
                    ESC @ · ESC E · {printer.settings.autoCutPaper ? 'GS V 66 0' : 'NO CUT'}
                  </span>
                </div>
                <pre className="font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-[340px] text-orange-100/90">
                  {escPosHex}
                </pre>
              </div>
            )}
          </div>

          {/* Right: Print Controls & Hardware Options (Sticky so CTAs are always above the fold) */}
          <div className="lg:col-span-5 lg:sticky lg:top-0 p-6 space-y-5">
            <div className="space-y-5">
              {justPrintedMsg && (
                <div
                  role="status"
                  className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span className="text-emerald-800 dark:text-emerald-300 font-medium">
                    {justPrintedMsg}
                  </span>
                </div>
              )}

              {/* Paper Roll Width Selector */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Thermal Roll Format
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: '80mm', label: '80mm Roll', sub: '48 cols' },
                      { id: '58mm', label: '58mm Roll', sub: '32 cols' },
                      { id: '50x30mm', label: '50×30mm', sub: 'Label' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedWidth(opt.id)}
                      className="p-2.5 rounded-lg border text-left transition-colors"
                      style={
                        selectedWidth === opt.id
                          ? {
                              borderColor: 'var(--accent-primary)',
                              backgroundColor: 'var(--accent-soft)',
                            }
                          : { borderColor: 'var(--border-subtle)' }
                      }
                    >
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Copies & Transport */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="modal-print-copies"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Copies
                  </label>
                  <select
                    id="modal-print-copies"
                    value={copies}
                    onChange={(e) => setCopies(Number(e.target.value) === 2 ? 2 : 1)}
                    className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
                  >
                    <option value={1}>1 Copy</option>
                    <option value={2}>2 Copies (Cust + Counter)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="modal-print-transport"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Output Channel
                  </label>
                  <select
                    id="modal-print-transport"
                    value={printer.settings.connectionMode}
                    onChange={(e) =>
                      printer.updateSettings({
                        connectionMode: e.target.value as 'BROWSER_PRINT' | 'WEB_USB' | 'WEB_SERIAL',
                      })
                    }
                    className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
                  >
                    <option value="BROWSER_PRINT">Browser Thermal Print</option>
                    <option value="WEB_USB">WebUSB Direct ESC/POS</option>
                    <option value="WEB_SERIAL">Web Serial / BT SPP</option>
                  </select>
                </div>
              </div>

              {/* Hardware Flags */}
              <div
                className="p-3.5 rounded-lg space-y-2.5 text-xs"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Auto-cut thermal paper (GS V)</span>
                  <input
                    type="checkbox"
                    checked={printer.settings.autoCutPaper}
                    onChange={(e) => printer.updateSettings({ autoCutPaper: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Kick RJ11 cash drawer on Cash bills</span>
                  <input
                    type="checkbox"
                    checked={printer.settings.kickCashDrawerOnCash}
                    onChange={(e) =>
                      printer.updateSettings({ kickCashDrawerOnCash: e.target.checked })
                    }
                  />
                </label>
                {documentPayload.docType === 'GST_RECEIPT' && (
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>Include UPI QR & batch IDs</span>
                    <input
                      type="checkbox"
                      checked={printer.settings.includeUpiQr}
                      onChange={(e) =>
                        printer.updateSettings({
                          includeUpiQr: e.target.checked,
                          includeBatchTraceability: e.target.checked,
                        })
                      }
                    />
                  </label>
                )}
              </div>

              {/* Quick Hardware Pairing */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span style={{ color: 'var(--text-muted)' }}>
                  {printer.hardwareDeviceName
                    ? `Paired: ${printer.hardwareDeviceName}`
                    : 'No USB/Serial hardware paired'}
                </span>
                <button
                  type="button"
                  onClick={printer.connectWebUsb}
                  className="px-2.5 py-1 rounded border text-xs font-semibold flex items-center gap-1"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  <Usb className="w-3.5 h-3.5" />
                  <span>Pair USB</span>
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2.5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={handlePrintNow}
                className="w-full py-3 rounded-xl text-sm font-semibold matrics-accent-btn flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Thermal Ticket Now</span>
              </button>

              {request.whatsappShare && (
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={buildWhatsAppUrl(
                      request.whatsappShare.phone,
                      request.whatsappShare.message
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="thermal-whatsapp-send-link"
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{request.whatsappShare.label || 'WhatsApp Bill'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(request.whatsappShare!.message);
                        setCopiedWa(true);
                        window.setTimeout(() => setCopiedWa(false), 2000);
                      } catch {
                        // ignore clipboard errors
                      }
                    }}
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    {copiedWa ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedWa ? 'Copied!' : 'Copy Bill Text'}</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleExportBin}
                className="w-full py-2.5 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 cursor-pointer"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Raw ESC/POS (.bin)</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
