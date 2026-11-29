import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Printer,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { deriveFinishedGoodsByBatch, formatINR } from '../engine/ledger';
import { buildTransferGatePassDocument } from '../engine/thermalPrinter';
import type { BranchId, BranchTransfer, BusinessState } from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface BranchTransfersViewProps {
  state: BusinessState;
  onCreateRequest: (params: {
    toBranchId: BranchId;
    productId: string;
    batchId: string;
    mfgDate: string;
    expiryDate: string;
    requestedQtyKg: number;
    transferCostINR: number;
    requestedBy: string;
  }) => void;
  onApproveDispatch: (transferId: string, dispatchedQtyKg: number, approvedBy: string) => void;
  onConfirmReceipt: (
    transferId: string,
    receivedQtyKg: number,
    receivedBy: string,
    disputeNote?: string
  ) => void;
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

export function BranchTransfersView({
  state,
  onCreateRequest,
  onApproveDispatch,
  onConfirmReceipt,
  printer,
  onOpenThermalPreview,
}: BranchTransfersViewProps) {
  const mainFreshLots = useMemo(
    () =>
      deriveFinishedGoodsByBatch(state.ledger, state.todayDate, 'MAIN').filter(
        (l) => l.freshness !== 'EXPIRED'
      ),
    [state.ledger, state.todayDate]
  );

  const [toBranchId, setToBranchId] = useState<BranchId>(
    () => state.branches.find((b) => b.id !== 'MAIN')?.id ?? state.branches[0]?.id ?? 'MAIN'
  );
  const [selectedLotIndex, setSelectedLotIndex] = useState(0);
  const [reqQtyKg, setReqQtyKg] = useState(12);
  const [transferCostINR, setTransferCostINR] = useState(280);
  const [activeConfirmId, setActiveConfirmId] = useState<string | null>(null);
  const [receivedInputKg, setReceivedInputKg] = useState<number>(0);
  const [disputeNote, setDisputeNote] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const selectedLot = mainFreshLots[selectedLotIndex] ?? mainFreshLots[0];

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLot || reqQtyKg <= 0) return;
    const destBranch = state.branches.find((b) => b.id === toBranchId);
    onCreateRequest({
      toBranchId,
      productId: selectedLot.productId,
      batchId: selectedLot.batchId,
      mfgDate: selectedLot.mfgDate,
      expiryDate: selectedLot.expiryDate,
      requestedQtyKg: Math.min(selectedLot.quantityKg, reqQtyKg),
      transferCostINR,
      requestedBy: destBranch?.manager ?? 'Branch Manager',
    });
    setToastMsg(
      `Transfer request raised for ${destBranch?.name}. Inventory stays unchanged until Central Manager approves & dispatches.`
    );
    setTimeout(() => setToastMsg(''), 4000);
  };

  const openReceiptForm = (trf: BranchTransfer) => {
    setActiveConfirmId(trf.id);
    setReceivedInputKg(trf.dispatchedQtyKg);
    setDisputeNote('');
  };

  const handleConfirmSubmit = (trf: BranchTransfer) => {
    const destBranch = state.branches.find((b) => b.id === trf.toBranchId);
    onConfirmReceipt(
      trf.id,
      receivedInputKg,
      destBranch?.manager ?? 'Branch Receiver',
      disputeNote
    );
    setActiveConfirmId(null);
    const shortage = Math.max(0, trf.dispatchedQtyKg - receivedInputKg);
    setToastMsg(
      shortage > 0
        ? `Transfer ${trf.id} flagged DISPUTED: ${receivedInputKg} kg credited to ${destBranch?.code}, ${shortage} kg logged as Transit Loss.`
        : `Transfer ${trf.id} RECONCILED: ${receivedInputKg} kg credited to ${destBranch?.code} ledger.`
    );
    setTimeout(() => setToastMsg(''), 4500);
  };

  const lifecycleSteps = [
    { step: '01', title: 'Branch Request', sub: 'No stock credited yet' },
    { step: '02', title: 'Central Approval', sub: 'Manager validates yield' },
    { step: '03', title: 'Batch Dispatch', sub: 'Deducted from HQ-01' },
    { step: '04', title: 'Receipt Check', sub: 'Actual kg weighed at gate' },
    { step: '05', title: 'Dual Reconciled', sub: 'Shortage logged as loss' },
  ];

  return (
    <div className="space-y-6">
      {/* Matrics-Style Controlled Transfer Lifecycle Band */}
      <section className="matrics-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-lg">
              Controlled Inter-Branch Transfer Lifecycle
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Anti-inflation governance: receiving branches can never increase inventory unilaterally — stock credits only after central dispatch & verified receipt.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span>Dual-Ledger Protected</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          {lifecycleSteps.map((s) => (
            <div
              key={s.step}
              className="p-3.5 rounded-lg"
              style={{ backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-subtle)' }}
            >
              <div className="font-mono-num text-[11px] font-bold" style={{ color: 'var(--accent-primary)' }}>
                STAGE {s.step}
              </div>
              <div className="font-display font-bold text-sm mt-1">{s.title}</div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{s.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {toastMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Split: Transfer Request Form + Active Transfer Manifest Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleRequestSubmit} className="lg:col-span-4 matrics-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Create Transfer Request</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                From Main Production Centre (HQ-01)
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="trf-dest" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Receiving Branch
            </label>
            <select
              id="trf-dest"
              value={toBranchId}
              onChange={(e) => setToBranchId(e.target.value as BranchId)}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
            >
              {state.branches
                .filter((b) => b.id !== 'MAIN')
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="trf-batch" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Central Kitchen Fresh Batch Lot
            </label>
            <select
              id="trf-batch"
              value={selectedLotIndex}
              onChange={(e) => setSelectedLotIndex(Number(e.target.value))}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
            >
              {mainFreshLots.map((lot, idx) => (
                <option key={`${lot.productId}-${lot.batchId}`} value={idx}>
                  {lot.productName} · {lot.batchId} ({lot.quantityKg} kg avail)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="trf-qty" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Requested Qty (kg)
              </label>
              <input
                id="trf-qty"
                type="number"
                min="1"
                max={selectedLot?.quantityKg ?? 50}
                step="0.5"
                value={reqQtyKg}
                onChange={(e) => setReqQtyKg(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="trf-cost" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Van Transfer Cost (₹)
              </label>
              <input
                id="trf-cost"
                type="number"
                min="0"
                value={transferCostINR}
                onChange={(e) => setTransferCostINR(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!selectedLot}
            className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn disabled:opacity-40"
          >
            Submit Transfer Request
          </button>
        </form>

        {/* Transfer Register & Action Queue */}
        <div className="lg:col-span-8 matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <h3 className="font-display font-bold text-base">Transfer Manifests & Branch Reconciliation</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Approve central dispatches or confirm receiving weights & transit shortages
              </p>
            </div>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {state.transfers.map((trf) => {
              const destName = state.branches.find((b) => b.id === trf.toBranchId)?.name ?? trf.toBranchId;
              const isConfirming = activeConfirmId === trf.id;

              return (
                <div key={trf.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                          {trf.id}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>·</span>
                        <span className="font-mono-num">{trf.batchId}</span>
                        <span style={{ color: 'var(--text-muted)' }}>·</span>
                        <span
                          className={`font-semibold ${
                            trf.status === 'RECONCILED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : trf.status === 'DISPUTED'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {trf.status}
                        </span>
                      </div>
                      <div className="font-display font-bold text-sm mt-1 flex items-center gap-2">
                        <span>{trf.productName}</span>
                        <ArrowRight className="w-3.5 h-3.5 opacity-60" />
                        <span>{destName}</span>
                      </div>
                      <div className="text-xs mt-1 font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        Req: {trf.requestedQtyKg} kg · Dispatched: {trf.dispatchedQtyKg} kg · Received: {trf.receivedQtyKg} kg · Shortage: {trf.shortageOrDamageKg} kg · Cost: {formatINR(trf.transferCostINR)}
                      </div>
                      {trf.disputeNote && (
                        <div className="text-xs mt-1 text-red-600 dark:text-red-400">
                          Transit Note: {trf.disputeNote}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={`Print thermal gate pass for ${trf.id}`}
                        onClick={() => {
                          const fromBranch = state.branches.find((b) => b.id === trf.fromBranchId);
                          const toBranch = state.branches.find((b) => b.id === trf.toBranchId);
                          onOpenThermalPreview({
                            title: `Dispatch Gate Pass · ${trf.id}`,
                            defaultPaperWidth:
                              printer.settings.paperWidth === '50x30mm'
                                ? '80mm'
                                : printer.settings.paperWidth,
                            buildForWidth: (w) =>
                              buildTransferGatePassDocument({
                                transfer: trf,
                                fromBranch,
                                toBranch,
                                settings: printer.settings,
                                paperWidth: w,
                              }),
                          });
                        }}
                        className="px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Gate Pass</span>
                      </button>
                      {trf.status === 'REQUESTED' && (
                        <button
                          type="button"
                          onClick={() =>
                            onApproveDispatch(trf.id, trf.requestedQtyKg, 'Rajeshwari Verma')
                          }
                          className="px-3.5 py-2 rounded-lg text-xs font-semibold matrics-accent-btn whitespace-nowrap"
                        >
                          Approve & Dispatch ({trf.requestedQtyKg} kg)
                        </button>
                      )}
                      {trf.status === 'DISPATCHED' && !isConfirming && (
                        <button
                          type="button"
                          onClick={() => openReceiptForm(trf)}
                          className="px-3.5 py-2 rounded-lg text-xs font-semibold matrics-cta flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>Confirm Receipt</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isConfirming && (
                    <div
                      className="p-4 rounded-lg space-y-3"
                      style={{ backgroundColor: 'var(--bg-surface-muted)', border: '1px solid var(--border-strong)' }}
                    >
                      <div className="text-xs font-semibold">
                        Verify Physical Weight Received (Dispatched: {trf.dispatchedQtyKg} kg — max allowed: {trf.dispatchedQtyKg} kg)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label htmlFor={`rcvd-${trf.id}`} className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                            Actual Received (kg)
                          </label>
                          <input
                            id={`rcvd-${trf.id}`}
                            type="number"
                            step="0.5"
                            min="0"
                            max={trf.dispatchedQtyKg}
                            value={receivedInputKg}
                            onChange={(e) => setReceivedInputKg(Number(e.target.value) || 0)}
                            className="matrics-input w-full rounded px-2.5 py-1.5 text-xs font-mono-num"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`note-${trf.id}`} className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                            Shortage / Damage Reason (if received &lt; dispatched)
                          </label>
                          <input
                            id={`note-${trf.id}`}
                            type="text"
                            value={disputeNote}
                            onChange={(e) => setDisputeNote(e.target.value)}
                            placeholder="e.g., 2 kg crushed trays in tempo transit"
                            className="matrics-input w-full rounded px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-mono-num text-amber-600 dark:text-amber-400">
                          Calculated Transit Shortage: {Math.max(0, trf.dispatchedQtyKg - receivedInputKg)} kg
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveConfirmId(null)}
                            className="px-3 py-1.5 rounded text-xs font-semibold border"
                            style={{ borderColor: 'var(--border-strong)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmSubmit(trf)}
                            className="px-3.5 py-1.5 rounded text-xs font-semibold matrics-accent-btn"
                          >
                            Post Receipt & Reconcile Ledger
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
