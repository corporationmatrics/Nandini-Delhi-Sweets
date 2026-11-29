import { useMemo, useState } from 'react';
import { AlertOctagon, CheckCircle2, Clock, PackageCheck, Printer, Trash2 } from 'lucide-react';
import { deriveFinishedGoodsByBatch, formatINR } from '../engine/ledger';
import { buildBatchLabelDocument } from '../engine/thermalPrinter';
import type { BranchId, BusinessState } from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface FinishedGoodsViewProps {
  state: BusinessState;
  onRecordWastageOrReturn: (params: {
    type: 'WASTAGE' | 'RETURN';
    branchId: BranchId;
    productId: string;
    batchId: string;
    quantityKg: number;
    unitCostINR: number;
    reason: string;
    actor: string;
  }) => void;
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

export function FinishedGoodsView({
  state,
  onRecordWastageOrReturn,
  printer,
  onOpenThermalPreview,
}: FinishedGoodsViewProps) {
  const [branchFilter, setBranchFilter] = useState<'ALL' | BranchId>('ALL');
  const [selectedLotKey, setSelectedLotKey] = useState('');
  const [logType, setLogType] = useState<'WASTAGE' | 'RETURN'>('WASTAGE');
  const [qtyKg, setQtyKg] = useState(2);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');

  const allLots = useMemo(
    () =>
      deriveFinishedGoodsByBatch(
        state.ledger,
        state.todayDate,
        branchFilter === 'ALL' ? undefined : branchFilter
      ),
    [state.ledger, state.todayDate, branchFilter]
  );

  const selectedLot = useMemo(() => {
    if (!selectedLotKey) return allLots[0] ?? null;
    return (
      allLots.find(
        (l) => `${l.branchId}::${l.productId}::${l.batchId}` === selectedLotKey
      ) ??
      allLots[0] ??
      null
    );
  }, [allLots, selectedLotKey]);

  const totalFreshKg = allLots
    .filter((l) => l.freshness === 'FRESH')
    .reduce((s, l) => s + l.quantityKg, 0);
  const expiringSoonKg = allLots
    .filter((l) => l.freshness === 'EXPIRING_SOON')
    .reduce((s, l) => s + l.quantityKg, 0);
  const expiredKg = allLots
    .filter((l) => l.freshness === 'EXPIRED')
    .reduce((s, l) => s + l.quantityKg, 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLot || qtyKg <= 0) return;
    const clamped = Math.min(selectedLot.quantityKg, qtyKg);
    const branch = state.branches.find((b) => b.id === selectedLot.branchId);
    onRecordWastageOrReturn({
      type: logType,
      branchId: selectedLot.branchId,
      productId: selectedLot.productId,
      batchId: selectedLot.batchId,
      quantityKg: clamped,
      unitCostINR: selectedLot.unitCostINR,
      reason: reason || (logType === 'WASTAGE' ? 'Expired / damaged tray write-off' : 'Customer quality return'),
      actor: branch?.manager ?? 'Branch Manager',
    });
    setNotice(
      `${logType === 'WASTAGE' ? 'Wastage' : 'Return'} of ${clamped} kg (${selectedLot.productName}, ${selectedLot.batchId}) posted to ledger.`
    );
    setReason('');
    setTimeout(() => setNotice(''), 3500);
  };

  return (
    <div className="space-y-6">
      {/* Shelf-Life Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="matrics-surface rounded-xl p-5 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Fresh Saleable Stock</div>
            <div className="font-mono-num text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">
              {totalFreshKg.toFixed(1)} kg
            </div>
          </div>
          <PackageCheck className="w-7 h-7 text-emerald-600 dark:text-emerald-400 opacity-75" />
        </div>
        <div className="matrics-surface rounded-xl p-5 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Expiring Within 24 Hours</div>
            <div className="font-mono-num text-2xl font-bold mt-1 text-amber-600 dark:text-amber-400">
              {expiringSoonKg.toFixed(1)} kg
            </div>
          </div>
          <Clock className="w-7 h-7 text-amber-600 dark:text-amber-400 opacity-75" />
        </div>
        <div className="matrics-surface rounded-xl p-5 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Expired (Blocked at POS)</div>
            <div className="font-mono-num text-2xl font-bold mt-1 text-red-600 dark:text-red-400">
              {expiredKg.toFixed(1)} kg
            </div>
          </div>
          <AlertOctagon className="w-7 h-7 text-red-600 dark:text-red-400 opacity-75" />
        </div>
      </section>

      {/* Main Split: Batch Stock Table + Record Wastage/Return */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <h2 className="font-display font-bold text-base">Finished Goods Batch Inventory & Expiry</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Computed in real time from production, transfer, POS sale, and wastage ledger entries
              </p>
            </div>
            <div
              className="inline-flex items-center p-1 rounded-lg border"
              style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
            >
              {(['ALL', ...state.branches.map((br) => br.id)] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBranchFilter(b)}
                  className="px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap"
                  style={
                    branchFilter === b
                      ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {b === 'ALL' ? 'All Branches' : state.branches.find((br) => br.id === b)?.code ?? b}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Batch ID</th>
                  <th className="py-3 px-3 font-semibold">Branch</th>
                  <th className="py-3 px-3 font-semibold">Sweet</th>
                  <th className="py-3 px-3 font-semibold text-right">Stock</th>
                  <th className="py-3 px-3 font-semibold">Mfg / Expiry</th>
                  <th className="py-3 px-3 font-semibold text-right">Value @ Cost</th>
                  <th className="py-3 px-3 font-semibold text-right">Shelf Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Label</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {allLots.map((lot) => {
                  const key = `${lot.branchId}::${lot.productId}::${lot.batchId}`;
                  const branchCode = state.branches.find((b) => b.id === lot.branchId)?.code ?? lot.branchId;
                  return (
                    <tr key={key}>
                      <td className="py-3 px-4 font-mono-num font-semibold" style={{ color: 'var(--accent-primary)' }}>
                        {lot.batchId}
                      </td>
                      <td className="py-3 px-3 font-medium">
                        {branchCode}
                      </td>
                      <td className="py-3 px-3 font-semibold">{lot.productName}</td>
                      <td className="py-3 px-3 font-mono-num text-right font-bold">{lot.quantityKg} kg</td>
                      <td className="py-3 px-3 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {lot.mfgDate} → {lot.expiryDate}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-right">
                        {formatINR(lot.quantityKg * lot.unitCostINR)}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold">
                        <span
                          className={
                            lot.freshness === 'EXPIRED'
                              ? 'text-red-600 dark:text-red-400'
                              : lot.freshness === 'EXPIRING_SOON'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {lot.freshness === 'EXPIRED'
                            ? 'EXPIRED (LOCKED)'
                            : lot.freshness === 'EXPIRING_SOON'
                            ? `EXPIRING (${lot.daysToExpiry}d)`
                            : `FRESH (${lot.daysToExpiry}d)`}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          aria-label={`Print tray sticker for ${lot.productName} ${lot.batchId}`}
                          onClick={() => {
                            const product = state.products.find((p) => p.id === lot.productId);
                            const batchMeta = state.batches.find((b) => b.id === lot.batchId);
                            onOpenThermalPreview({
                              title: `Tray Label · ${lot.batchId}`,
                              defaultPaperWidth: '50x30mm',
                              buildForWidth: (w) =>
                                buildBatchLabelDocument({
                                  batch: {
                                    id: lot.batchId,
                                    productName: lot.productName,
                                    mfgDate: lot.mfgDate,
                                    expiryDate: lot.expiryDate,
                                    actualOutputKg: lot.quantityKg,
                                    headHalwai: batchMeta?.headHalwai ?? 'Central Kitchen',
                                  },
                                  product,
                                  branchCode,
                                  settings: printer.settings,
                                  paperWidth: w,
                                }),
                            });
                          }}
                          className="px-2 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          <Printer className="w-3 h-3" />
                          <span>Label</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Record Wastage / Customer Return Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-4 matrics-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center">
              <Trash2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Record Wastage or Return</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Deducts from batch & directly impacts branch realized profit
              </p>
            </div>
          </div>

          {notice && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div>
            <label htmlFor="wst-type" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Transaction Type
            </label>
            <select
              id="wst-type"
              value={logType}
              onChange={(e) => setLogType(e.target.value as 'WASTAGE' | 'RETURN')}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <option value="WASTAGE">Wastage / Expiry Write-off</option>
              <option value="RETURN">Customer Quality Return</option>
            </select>
          </div>

          <div>
            <label htmlFor="wst-lot" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Select Branch Batch Lot
            </label>
            <select
              id="wst-lot"
              value={
                selectedLot
                  ? `${selectedLot.branchId}::${selectedLot.productId}::${selectedLot.batchId}`
                  : ''
              }
              onChange={(e) => setSelectedLotKey(e.target.value)}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
            >
              {allLots.map((lot) => {
                const key = `${lot.branchId}::${lot.productId}::${lot.batchId}`;
                return (
                  <option key={key} value={key}>
                    {lot.branchId} · {lot.productName} · {lot.batchId} ({lot.quantityKg} kg)
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label htmlFor="wst-qty" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Quantity (kg)
            </label>
            <input
              id="wst-qty"
              type="number"
              step="0.5"
              min="0.5"
              max={selectedLot?.quantityKg ?? 50}
              value={qtyKg}
              onChange={(e) => setQtyKg(Number(e.target.value) || 0)}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="wst-reason" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Root Cause / Quality Note
            </label>
            <input
              id="wst-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Sour syrup past 48h shelf life"
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={!selectedLot}
            className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn disabled:opacity-40"
          >
            Post {logType === 'WASTAGE' ? 'Wastage Loss' : 'Return'} ({selectedLot ? formatINR(qtyKg * selectedLot.unitCostINR) : '₹0'})
          </button>
        </form>
      </div>
    </div>
  );
}
