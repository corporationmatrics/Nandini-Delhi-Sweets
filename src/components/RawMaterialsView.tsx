import { useMemo, useState } from 'react';
import { CheckCircle2, PackagePlus, Truck } from 'lucide-react';
import {
  computeRawMaterialPurchasePlan,
  formatINR,
  SCENARIO_MULTIPLIERS,
} from '../engine/ledger';
import type { BusinessState, ForecastScenario } from '../engine/types';

interface RawMaterialsViewProps {
  state: BusinessState;
  scenario: ForecastScenario;
  onRecordGRN: (params: {
    rawMaterialId: string;
    quantity: number;
    unitCostINR: number;
    supplierName: string;
    note?: string;
  }) => void;
}

export function RawMaterialsView({
  state,
  scenario,
  onRecordGRN,
}: RawMaterialsViewProps) {
  const [selectedRmId, setSelectedRmId] = useState(state.rawMaterials[0].id);
  const [grnQty, setGrnQty] = useState(50);
  const [grnRate, setGrnRate] = useState(state.rawMaterials[0].costPerUnitINR);
  const [grnNote, setGrnNote] = useState('');
  const [grnSuccess, setGrnSuccess] = useState('');

  const purchasePlan = useMemo(
    () => computeRawMaterialPurchasePlan(state, scenario),
    [state, scenario]
  );

  const totalPurchaseEstimate = purchasePlan.reduce((s, p) => s + p.estimatedCostINR, 0);

  const handleSelectRm = (rmId: string) => {
    setSelectedRmId(rmId);
    const rm = state.rawMaterials.find((r) => r.id === rmId);
    if (rm) setGrnRate(rm.costPerUnitINR);
    const rec = purchasePlan.find((p) => p.rawMaterialId === rmId);
    if (rec && rec.recommendedPurchaseQty > 0) {
      setGrnQty(rec.recommendedPurchaseQty);
    }
  };

  const handleReceiveGRN = (e: React.FormEvent) => {
    e.preventDefault();
    const rm = state.rawMaterials.find((r) => r.id === selectedRmId);
    if (!rm || grnQty <= 0) return;
    const sup = state.suppliers.find((s) => s.id === rm.preferredSupplierId);
    onRecordGRN({
      rawMaterialId: rm.id,
      quantity: grnQty,
      unitCostINR: grnRate,
      supplierName: sup?.name ?? 'Direct Market',
      note: grnNote,
    });
    setGrnSuccess(`Received ${grnQty} ${rm.unit} of ${rm.name} — ledger updated.`);
    setGrnNote('');
    setTimeout(() => setGrnSuccess(''), 3500);
  };

  return (
    <div className="space-y-6">
      {/* Smart Purchase Planner */}
      <section className="matrics-surface rounded-xl overflow-hidden">
        <div className="p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h2 className="font-display font-bold text-lg">
              How Much Milk, Sugar, Khoya & Ghee Should We Purchase?
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Stock derived strictly from ledger movements · Purchase plan aligned with{' '}
              <strong>{SCENARIO_MULTIPLIERS[scenario].label}</strong> tomorrow production BOM
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Total Recommended PO</div>
            <div className="font-mono-num text-xl font-bold" style={{ color: 'var(--accent-primary)' }}>
              {formatINR(totalPurchaseEstimate)}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <th className="py-3 px-4 font-semibold">Raw Material / Packaging</th>
                <th className="py-3 px-3 font-semibold text-right">Derived Stock</th>
                <th className="py-3 px-3 font-semibold text-right">Tomorrow BOM Need</th>
                <th className="py-3 px-3 font-semibold text-right">Safety Buffer</th>
                <th className="py-3 px-3 font-semibold text-right">Buy Tomorrow</th>
                <th className="py-3 px-3 font-semibold text-right">Est. Cost</th>
                <th className="py-3 px-3 font-semibold">Preferred Supplier</th>
                <th className="py-3 px-4 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {purchasePlan.map((item) => (
                <tr key={item.rawMaterialId}>
                  <td className="py-3 px-4 font-semibold text-sm">{item.name}</td>
                  <td className="py-3 px-3 text-right font-mono-num">
                    {item.currentStock} {item.unit}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num">
                    {item.requiredForTomorrow} {item.unit}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    {item.safetyBuffer} {item.unit}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num font-bold" style={{ color: item.recommendedPurchaseQty > 0 ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                    {item.recommendedPurchaseQty > 0 ? `${item.recommendedPurchaseQty} ${item.unit}` : 'Sufficient'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num font-semibold">
                    {item.estimatedCostINR > 0 ? formatINR(item.estimatedCostINR) : '—'}
                  </td>
                  <td className="py-3 px-3">{item.supplierName}</td>
                  <td className="py-3 px-4 text-right font-semibold">
                    <span
                      className={
                        item.urgency === 'CRITICAL'
                          ? 'text-red-600 dark:text-red-400'
                          : item.urgency === 'REORDER'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      {item.urgency}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Split: Receive Goods (GRN) + Supplier Performance */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleReceiveGRN} className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center">
              <PackagePlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Receive Purchase (GRN)</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Writes an immutable PURCHASE_RECEIPT transaction to the ledger
              </p>
            </div>
          </div>

          {grnSuccess && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{grnSuccess}</span>
            </div>
          )}

          <div>
            <label htmlFor="grn-material" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Raw Material / Packaging Item
            </label>
            <select
              id="grn-material"
              value={selectedRmId}
              onChange={(e) => handleSelectRm(e.target.value)}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-semibold"
            >
              {state.rawMaterials.map((rm) => (
                <option key={rm.id} value={rm.id}>
                  {rm.name} ({rm.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="grn-qty" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Quantity Received
              </label>
              <input
                id="grn-qty"
                type="number"
                min="1"
                step="0.5"
                value={grnQty}
                onChange={(e) => setGrnQty(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="grn-rate" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Purchase Rate (₹/unit)
              </label>
              <input
                id="grn-rate"
                type="number"
                min="1"
                value={grnRate}
                onChange={(e) => setGrnRate(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <div>
            <label htmlFor="grn-note" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Quality / Challan Note
            </label>
            <input
              id="grn-note"
              type="text"
              value={grnNote}
              onChange={(e) => setGrnNote(e.target.value)}
              placeholder="e.g., Morning fat test 6.8% passed"
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>

          <button type="submit" className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn">
            Record GRN & Credit Raw Stock ({formatINR(grnQty * grnRate)})
          </button>
        </form>

        {/* Supplier Performance Directory */}
        <div className="lg:col-span-7 matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center gap-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <Truck className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
            <div>
              <h3 className="font-display font-bold text-base">Supplier Directory & Performance</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Purchase rates, delivery reliability & quality consistency
              </p>
            </div>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {state.suppliers.map((sup) => (
              <div key={sup.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">{sup.name}</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {sup.category} · {sup.city} · {sup.phone}
                  </div>
                </div>
                <div className="flex items-center gap-5 text-xs font-mono-num shrink-0">
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>On-time</div>
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">{sup.onTimeRatePct}%</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Quality</div>
                    <div className="font-bold">{sup.qualityScorePct}%</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Terms</div>
                    <div className="font-semibold">{sup.paymentTerms}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
