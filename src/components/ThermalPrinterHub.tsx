import {
  Bluetooth,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Info,
  Printer,
  RefreshCw,
  Tag,
  Trash2,
  Truck,
  Usb,
} from 'lucide-react';
import {
  buildBatchLabelDocument,
  buildCalibrationTestDocument,
  buildGstReceiptDocument,
  buildKotPackingDocument,
  buildTransferGatePassDocument,
  type ThermalPaperWidth,
} from '../engine/thermalPrinter';
import type { BusinessState } from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface ThermalPrinterHubProps {
  state: BusinessState;
  printer: ThermalPrinterController;
  onOpenPreview: (req: ThermalPrintRequest) => void;
}

export function ThermalPrinterHub({
  state,
  printer,
  onOpenPreview,
}: ThermalPrinterHubProps) {
  const latestInvoice = state.sales[0];
  const latestBatch = state.batches[0];
  const latestTransfer = state.transfers[0];

  const handleCalibrationTest = async () => {
    const doc = buildCalibrationTestDocument(printer.settings, printer.settings.paperWidth);
    await printer.printDocument(doc, {
      paperWidth: printer.settings.paperWidth,
      copies: 1,
    });
  };

  const openSampleReceipt = () => {
    if (!latestInvoice) return;
    const branch = state.branches.find((b) => b.id === latestInvoice.branchId);
    onOpenPreview({
      title: `GST Receipt · ${latestInvoice.id}`,
      defaultPaperWidth: printer.settings.paperWidth === '50x30mm' ? '80mm' : printer.settings.paperWidth,
      buildForWidth: (w) =>
        buildGstReceiptDocument({
          invoice: latestInvoice,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const openSampleKot = () => {
    if (!latestInvoice) return;
    const branch = state.branches.find((b) => b.id === latestInvoice.branchId);
    onOpenPreview({
      title: `Packing KOT · ${latestInvoice.id}`,
      defaultPaperWidth: '58mm',
      buildForWidth: (w) =>
        buildKotPackingDocument({
          invoice: latestInvoice,
          branch,
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const openSampleBatchSticker = () => {
    if (!latestBatch) return;
    const product = state.products.find((p) => p.id === latestBatch.productId);
    onOpenPreview({
      title: `Batch Sticker · ${latestBatch.id}`,
      defaultPaperWidth: '50x30mm',
      buildForWidth: (w) =>
        buildBatchLabelDocument({
          batch: latestBatch,
          product,
          branchCode: 'HQ-01',
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const openSampleGatePass = () => {
    if (!latestTransfer) return;
    const fromBranch = state.branches.find((b) => b.id === latestTransfer.fromBranchId);
    const toBranch = state.branches.find((b) => b.id === latestTransfer.toBranchId);
    onOpenPreview({
      title: `Dispatch Gate Pass · ${latestTransfer.id}`,
      defaultPaperWidth: '80mm',
      buildForWidth: (w) =>
        buildTransferGatePassDocument({
          transfer: latestTransfer,
          fromBranch,
          toBranch,
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Hardware Connection & Quick Actions Strip */}
      <section className="matrics-surface rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg">
                Thermal Printer & ESC/POS Hardware Console
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {printer.hardwareStatus} · Supports 80mm counter receipts, 58mm KOT slips, and 50×30mm batch expiry stickers
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={printer.connectWebUsb}
              className="px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <Usb className="w-3.5 h-3.5" />
              <span>Connect USB Printer</span>
            </button>
            <button
              type="button"
              onClick={printer.connectWebSerial}
              className="px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span>Connect Serial / BT</span>
            </button>
            <button
              type="button"
              onClick={printer.kickCashDrawerNow}
              className="px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>Kick Cash Drawer</span>
            </button>
            <button
              type="button"
              onClick={handleCalibrationTest}
              className="px-4 py-2 rounded-lg text-xs font-semibold matrics-accent-btn flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Run Calibration Test Print</span>
            </button>
          </div>
        </div>

        {printer.hardwareNotice && (
          <div
            role="status"
            className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              printer.hardwareNotice.kind === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : printer.hardwareNotice.kind === 'error'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                : 'bg-blue-500/10 border-blue-500/30 text-blue-800 dark:text-blue-300'
            }`}
          >
            {printer.hardwareNotice.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{printer.hardwareNotice.message}</span>
          </div>
        )}

        {/* 4 Sweet Shop Thermal Templates Quick Launch */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <button
            type="button"
            onClick={openSampleReceipt}
            className="p-4 rounded-xl border text-left transition-colors hover:border-orange-500/50 space-y-1.5"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <Printer className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>80mm / 58mm</span>
            </div>
            <div className="font-display font-bold text-sm">GST Counter Receipt</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              HSN 2106 CGST/SGST split, batch lot IDs & UPI QR
            </div>
          </button>

          <button
            type="button"
            onClick={openSampleKot}
            className="p-4 rounded-xl border text-left transition-colors hover:border-orange-500/50 space-y-1.5"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <ClipboardList className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>58mm KOT</span>
            </div>
            <div className="font-display font-bold text-sm">Packing / KOT Slip</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Token number, exact kg & FEFO tray batch to scoop
            </div>
          </button>

          <button
            type="button"
            onClick={openSampleBatchSticker}
            className="p-4 rounded-xl border text-left transition-colors hover:border-orange-500/50 space-y-1.5"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <Tag className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>50×30mm</span>
            </div>
            <div className="font-display font-bold text-sm">Batch Shelf-Life Label</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Mfg/Expiry date, 4°C storage tag & barcode
            </div>
          </button>

          <button
            type="button"
            onClick={openSampleGatePass}
            className="p-4 rounded-xl border text-left transition-colors hover:border-orange-500/50 space-y-1.5"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <Truck className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-muted)' }}>80mm Slip</span>
            </div>
            <div className="font-display font-bold text-sm">Branch Gate Pass</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              HQ dispatch weight & dual sign-off slip
            </div>
          </button>
        </div>
      </section>

      {/* Main Split: Printer Configuration Form + Live Print Spooler Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Printer & Receipt Profile Settings */}
        <section className="lg:col-span-6 matrics-surface rounded-xl p-6 space-y-4">
          <div>
            <h3 className="font-display font-bold text-base">Printer & Receipt Branding Profile</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Saved automatically for counter billing, kitchen KOTs, and batch stickers
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="tp-name" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Printer Profile Name
              </label>
              <input
                id="tp-name"
                type="text"
                value={printer.settings.printerName}
                onChange={(e) => printer.updateSettings({ printerName: e.target.value })}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-medium"
              />
            </div>

            <div>
              <label htmlFor="tp-width" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Default Roll Width
              </label>
              <select
                id="tp-width"
                value={printer.settings.paperWidth}
                onChange={(e) =>
                  printer.updateSettings({ paperWidth: e.target.value as ThermalPaperWidth })
                }
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <option value="80mm">80mm Thermal Roll (48 columns)</option>
                <option value="58mm">58mm Compact Roll (32 columns)</option>
                <option value="50x30mm">50×30mm Adhesive Label (28 columns)</option>
              </select>
            </div>

            <div>
              <label htmlFor="tp-gstin" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Store GSTIN
              </label>
              <input
                id="tp-gstin"
                type="text"
                value={printer.settings.gstin}
                onChange={(e) => printer.updateSettings({ gstin: e.target.value })}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label htmlFor="tp-fssai" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                FSSAI License No.
              </label>
              <input
                id="tp-fssai"
                type="text"
                value={printer.settings.fssaiNo}
                onChange={(e) => printer.updateSettings({ fssaiNo: e.target.value })}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label htmlFor="tp-upi" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Counter UPI VPA (for Receipt QR)
              </label>
              <input
                id="tp-upi"
                type="text"
                value={printer.settings.upiVpa}
                onChange={(e) => printer.updateSettings({ upiVpa: e.target.value })}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>

            <div>
              <label htmlFor="tp-copies" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Default Receipt Copies
              </label>
              <select
                id="tp-copies"
                value={printer.settings.printCopies}
                onChange={(e) =>
                  printer.updateSettings({ printCopies: Number(e.target.value) === 2 ? 2 : 1 })
                }
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
              >
                <option value={1}>1 Copy (Customer only)</option>
                <option value={2}>2 Copies (Customer + Counter Audit)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="tp-footer" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Receipt Footer & Storage Advisory
              </label>
              <input
                id="tp-footer"
                type="text"
                value={printer.settings.footerMessage}
                onChange={(e) => printer.updateSettings({ footerMessage: e.target.value })}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div
            className="p-4 rounded-lg space-y-2.5 text-xs"
            style={{ backgroundColor: 'var(--bg-surface-muted)' }}
          >
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Auto-open thermal receipt after POS checkout</span>
              <input
                type="checkbox"
                checked={printer.settings.autoPrintOnSale}
                onChange={(e) => printer.updateSettings({ autoPrintOnSale: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Send ESC/POS auto-cut command (GS V 66 0)</span>
              <input
                type="checkbox"
                checked={printer.settings.autoCutPaper}
                onChange={(e) => printer.updateSettings({ autoCutPaper: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Kick RJ11 cash drawer on Cash sales (ESC p)</span>
              <input
                type="checkbox"
                checked={printer.settings.kickCashDrawerOnCash}
                onChange={(e) => printer.updateSettings({ kickCashDrawerOnCash: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Print Batch ID traceability & UPI QR on receipts</span>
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
          </div>
        </section>

        {/* Right: Thermal Print Spooler History & Instant Reprint */}
        <section className="lg:col-span-6 matrics-surface rounded-xl overflow-hidden">
          <div
            className="p-5 border-b flex items-center justify-between gap-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h3 className="font-display font-bold text-base">
                Thermal Print Spooler Queue ({printer.printQueue.length})
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Audit trail of printed receipts, KOTs, batch labels, and ESC/POS exports
              </p>
            </div>
            {printer.printQueue.length > 0 && (
              <button
                type="button"
                onClick={printer.clearQueue}
                className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {printer.printQueue.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Printer className="w-8 h-8 mx-auto opacity-30" />
              <div className="text-sm font-semibold">No thermal print jobs queued yet</div>
              <p className="text-xs max-w-sm mx-auto" style={{ color: 'var(--text-muted)' }}>
                Run a calibration test print above, or print any GST receipt, packing KOT, batch label, or dispatch gate pass.
              </p>
            </div>
          ) : (
            <div className="divide-y max-h-[460px] overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
              {printer.printQueue.map((job) => (
                <div key={job.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                        {job.id}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>·</span>
                      <span className="font-semibold truncate">{job.title}</span>
                    </div>
                    <div className="text-[11px] font-mono-num mt-1" style={{ color: 'var(--text-muted)' }}>
                      {job.timestamp} · {job.paperWidth} · {job.copies}x · {job.byteLength}B · {job.status}
                      {job.cashDrawerKicked ? ' · DRAWER KICK' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Reprint ${job.title}`}
                    onClick={() =>
                      onOpenPreview({
                        title: `Reprint · ${job.title}`,
                        defaultPaperWidth: job.paperWidth,
                        buildForWidth: () => ({
                          docType: job.docType,
                          referenceId: job.referenceId,
                          title: job.title,
                          recommendedPaperWidth: job.paperWidth,
                          lines: job.lines,
                          barcodeValue: job.barcodeValue,
                          upiQrPayload: job.upiQrPayload,
                        }),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reprint</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
