import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  IndianRupee,
  PackagePlus,
  Truck,
  UserPlus,
} from 'lucide-react';
import {
  computeRawMaterialPurchasePlan,
  formatINR,
  SCENARIO_MULTIPLIERS,
} from '../engine/ledger';
import { computeGwalaDues } from '../engine/shopOperations';
import type {
  BranchId,
  BusinessState,
  ForecastScenario,
  GwalaProfile,
} from '../engine/types';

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
  onAddGwala: (params: Omit<GwalaProfile, 'id'>) => GwalaProfile;
  onRecordMilkDelivery: (params: {
    gwalaId: string;
    shift: 'MORNING' | 'EVENING';
    litres: number;
    fatPct: number;
    snfPct: number;
    ratePerLitreINR?: number;
    branchId?: BranchId;
    note?: string;
  }) => void;
  onRecordGwalaPayout: (params: {
    gwalaId: string;
    amountINR: number;
    paymentMode: 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER';
    note?: string;
    actor?: string;
  }) => void;
}

export function RawMaterialsView({
  state,
  scenario,
  onRecordGRN,
  onAddGwala,
  onRecordMilkDelivery,
  onRecordGwalaPayout,
}: RawMaterialsViewProps) {
  const [subTab, setSubTab] = useState<'planner' | 'milk-register'>('planner');

  // GRN state
  const [selectedRmId, setSelectedRmId] = useState(state.rawMaterials[0]?.id ?? 'rm-milk');
  const [grnQty, setGrnQty] = useState(50);
  const [grnRate, setGrnRate] = useState(state.rawMaterials[0]?.costPerUnitINR ?? 64);
  const [grnNote, setGrnNote] = useState('');
  const [grnSuccess, setGrnSuccess] = useState('');

  // Daily Milk Register state
  const [milkGwalaId, setMilkGwalaId] = useState(state.gwalas[0]?.id ?? '');
  const [milkShift, setMilkShift] = useState<'MORNING' | 'EVENING'>('MORNING');
  const [milkBranchId, setMilkBranchId] = useState<BranchId>(state.branches[0]?.id ?? 'MAIN');
  const [milkLitres, setMilkLitres] = useState(40);
  const [milkFatPct, setMilkFatPct] = useState(6.6);
  const [milkSnfPct, setMilkSnfPct] = useState(8.8);
  const [milkRate, setMilkRate] = useState(state.gwalas[0]?.ratePerLitreINR ?? 64);
  const [milkNote, setMilkNote] = useState('');
  const [milkSuccess, setMilkSuccess] = useState('');

  // Gwala Payout state
  const [payoutGwalaId, setPayoutGwalaId] = useState(state.gwalas[0]?.id ?? '');
  const [payoutAmount, setPayoutAmount] = useState(2500);
  const [payoutMode, setPayoutMode] = useState<'UPI' | 'CASH' | 'BANK_TRANSFER'>('UPI');
  const [payoutRef, setPayoutRef] = useState('Weekly dairy settlement');
  const [payoutSuccess, setPayoutSuccess] = useState('');

  // Add Gwala form
  const [showAddGwala, setShowAddGwala] = useState(false);
  const [newGwalaName, setNewGwalaName] = useState('');
  const [newGwalaPhone, setNewGwalaPhone] = useState('');
  const [newGwalaVillage, setNewGwalaVillage] = useState('');
  const [newGwalaMilkType, setNewGwalaMilkType] = useState<GwalaProfile['milkType']>('BUFFALO');
  const [newGwalaRate, setNewGwalaRate] = useState(64);

  const purchasePlan = useMemo(
    () => computeRawMaterialPurchasePlan(state, scenario),
    [state, scenario]
  );

  const totalPurchaseEstimate = purchasePlan.reduce((s, p) => s + p.estimatedCostINR, 0);

  const gwalaDuesReport = useMemo(
    () => computeGwalaDues(state.gwalas, state.milkRegister, state.gwalaPayouts),
    [state.gwalas, state.milkRegister, state.gwalaPayouts]
  );

  const milkStats = useMemo(() => {
    const todayLitres = state.milkRegister
      .filter((m) => m.date === state.todayDate)
      .reduce((s, m) => s + m.litres, 0);
    return {
      todayLitres: Math.round(todayLitres * 10) / 10,
      totalLitres: gwalaDuesReport.totalLitresAll,
      totalOwedINR: gwalaDuesReport.totalOwedINR,
      totalPaidINR: gwalaDuesReport.totalPaidINR,
    };
  }, [state.milkRegister, state.todayDate, gwalaDuesReport]);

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

  const handleSelectMilkGwala = (id: string) => {
    setMilkGwalaId(id);
    const g = state.gwalas.find((item) => item.id === id);
    if (g) setMilkRate(g.ratePerLitreINR);
  };

  const handleMilkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!milkGwalaId || milkLitres <= 0) return;
    const gwala = state.gwalas.find((g) => g.id === milkGwalaId);
    onRecordMilkDelivery({
      gwalaId: milkGwalaId,
      shift: milkShift,
      branchId: milkBranchId,
      litres: milkLitres,
      fatPct: milkFatPct,
      snfPct: milkSnfPct,
      ratePerLitreINR: milkRate,
      note: milkNote,
    });
    setMilkSuccess(
      `Logged ${milkLitres} L from ${gwala?.name ?? 'Gwala'} (${formatINR(Math.round(milkLitres * milkRate))}) — credited to Milk Stock & Gwala Ledger.`
    );
    setMilkNote('');
    setTimeout(() => setMilkSuccess(''), 4000);
  };

  const handlePayoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutGwalaId || payoutAmount <= 0) return;
    const gwala = state.gwalas.find((g) => g.id === payoutGwalaId);
    onRecordGwalaPayout({
      gwalaId: payoutGwalaId,
      amountINR: payoutAmount,
      paymentMode: payoutMode,
      note: payoutRef.trim() || 'Milk dues settlement',
    });
    setPayoutSuccess(`Paid ${formatINR(payoutAmount)} to ${gwala?.name ?? 'Gwala'} via ${payoutMode}.`);
    setTimeout(() => setPayoutSuccess(''), 4000);
  };

  const handleAddGwalaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGwalaName.trim() || !newGwalaPhone.trim()) return;
    const created = onAddGwala({
      name: newGwalaName.trim(),
      phone: newGwalaPhone.trim(),
      village: newGwalaVillage.trim() || 'Raipur Rural Dairy Route',
      milkType: newGwalaMilkType,
      ratePerLitreINR: newGwalaRate,
      active: true,
    });
    setMilkGwalaId(created.id);
    setMilkRate(created.ratePerLitreINR);
    setPayoutGwalaId(created.id);
    setNewGwalaName('');
    setNewGwalaPhone('');
    setNewGwalaVillage('');
    setShowAddGwala(false);
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center p-1 rounded-lg border"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setSubTab('planner')}
            data-testid="rm-tab-planner"
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            style={
              subTab === 'planner'
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            Purchase Planner &amp; GRN ({state.rawMaterials.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('milk-register')}
            data-testid="rm-tab-milk"
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
            style={
              subTab === 'milk-register'
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <Droplets className="w-3.5 h-3.5" />
            <span>Daily Milk &amp; Gwala Register ({state.gwalas.length})</span>
          </button>
        </div>

        {subTab === 'milk-register' && (
          <button
            type="button"
            onClick={() => setShowAddGwala((v) => !v)}
            className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{showAddGwala ? 'Close Gwala Form' : 'Add New Gwala'}</span>
          </button>
        )}
      </div>

      {subTab === 'planner' && (
        <>
          {/* Smart Purchase Planner */}
          <section className="matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h2 className="font-display font-bold text-lg">
                  How Much Milk, Sugar, Khoya &amp; Ghee Should We Purchase?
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
                Record GRN &amp; Credit Raw Stock ({formatINR(grnQty * grnRate)})
              </button>
            </form>

            {/* Supplier Performance Directory */}
            <div className="lg:col-span-7 matrics-surface rounded-xl overflow-hidden">
              <div className="p-5 border-b flex items-center gap-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                <Truck className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <h3 className="font-display font-bold text-base">Supplier Directory &amp; Performance</h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Purchase rates, delivery reliability &amp; quality consistency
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
        </>
      )}

      {subTab === 'milk-register' && (
        <div className="space-y-6">
          {/* KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="matrics-surface rounded-xl p-5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Today&apos;s Milk ({state.todayDate})
              </div>
              <div className="font-mono-num text-2xl font-bold mt-1.5">
                {milkStats.todayLitres} L
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Morning &amp; evening cans logged
              </div>
            </div>
            <div className="matrics-surface rounded-xl p-5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Total Milk Recorded
              </div>
              <div className="font-mono-num text-2xl font-bold mt-1.5">
                {milkStats.totalLitres} L
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Across {state.gwalas.length} active gwalas
              </div>
            </div>
            <div className="matrics-surface rounded-xl p-5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Total Owed to Gwalas
              </div>
              <div
                data-testid="gwala-total-owed"
                className="font-mono-num text-2xl font-bold mt-1.5 text-amber-600 dark:text-amber-400"
              >
                {formatINR(milkStats.totalOwedINR)}
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Net unpaid dairy balance
              </div>
            </div>
            <div className="matrics-surface rounded-xl p-5">
              <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                Paid to Gwalas
              </div>
              <div className="font-mono-num text-2xl font-bold mt-1.5 text-emerald-600 dark:text-emerald-400">
                {formatINR(milkStats.totalPaidINR)}
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {state.gwalaPayouts.length} payout vouchers
              </div>
            </div>
          </section>

          {/* Optional Add New Gwala Drawer */}
          {showAddGwala && (
            <form onSubmit={handleAddGwalaSubmit} className="matrics-surface rounded-xl p-5 space-y-4">
              <h3 className="font-display font-bold text-base">Register New Gwala / Dairy Supplier</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="text"
                  required
                  value={newGwalaName}
                  onChange={(e) => setNewGwalaName(e.target.value)}
                  placeholder="Gwala Name *"
                  className="matrics-input rounded-lg px-3 py-2 text-xs"
                />
                <input
                  type="tel"
                  required
                  value={newGwalaPhone}
                  onChange={(e) => setNewGwalaPhone(e.target.value)}
                  placeholder="Phone *"
                  className="matrics-input rounded-lg px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={newGwalaVillage}
                  onChange={(e) => setNewGwalaVillage(e.target.value)}
                  placeholder="Village / Route (e.g. Arang)"
                  className="matrics-input rounded-lg px-3 py-2 text-xs"
                />
                <select
                  value={newGwalaMilkType}
                  onChange={(e) => setNewGwalaMilkType(e.target.value as GwalaProfile['milkType'])}
                  className="matrics-input rounded-lg px-3 py-2 text-xs font-semibold"
                >
                  <option value="BUFFALO">Buffalo Milk</option>
                  <option value="COW">Cow Milk</option>
                  <option value="MIXED">Mixed Dairy</option>
                </select>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={30}
                    value={newGwalaRate}
                    onChange={(e) => setNewGwalaRate(Number(e.target.value) || 60)}
                    placeholder="₹/L"
                    className="matrics-input w-24 rounded-lg px-3 py-2 text-xs font-mono-num"
                  />
                  <button type="submit" className="flex-1 rounded-lg text-xs font-semibold matrics-accent-btn">
                    Save
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Gwala Balances Table */}
          <section className="matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h2 className="font-display font-bold text-base">Gwala Account Balances (What Each Milkman Is Owed)</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Opening balance + every morning/evening milk delivery minus payouts made
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Gwala &amp; Village</th>
                    <th className="py-3 px-3 font-semibold">Milk Type &amp; Rate</th>
                    <th className="py-3 px-3 font-semibold text-right">Supplied (L)</th>
                    <th className="py-3 px-3 font-semibold text-right">Avg Fat %</th>
                    <th className="py-3 px-3 font-semibold text-right">Gross Bill</th>
                    <th className="py-3 px-3 font-semibold text-right">Paid</th>
                    <th className="py-3 px-3 font-semibold text-right">Balance Owed</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {gwalaDuesReport.summaries.map((row) => (
                    <tr key={row.gwalaId} data-testid={`gwala-row-${row.gwalaId}`}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-sm">{row.name}</div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {row.village} · {row.phone}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono-num">
                        {row.milkType} · {formatINR(row.ratePerLitreINR)}/L
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-semibold">
                        {row.totalLitresSupplied} L
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num">
                        {row.avgFatPct > 0 ? `${row.avgFatPct}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num">
                        {formatINR(row.grossPayableINR)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-emerald-600 dark:text-emerald-400">
                        {formatINR(row.totalPaidINR)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-600 dark:text-amber-400">
                        {formatINR(row.balanceOwedINR)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setPayoutGwalaId(row.gwalaId);
                            setPayoutAmount(Math.max(500, row.balanceOwedINR));
                          }}
                          className="px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          Pay Owed
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Two-Column Action Forms: Log Daily Milk Entry + Record Gwala Payout */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleMilkSubmit} className="lg:col-span-6 matrics-surface rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Droplets className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <h3 className="font-display font-bold text-base">Log Daily Milk Delivery</h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Auto-credits Full-Cream Milk (rm-milk) stock &amp; updates Gwala payable balance
                  </p>
                </div>
              </div>

              {milkSuccess && (
                <div
                  data-testid="milk-entry-success"
                  className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{milkSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="milk-gwala" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Gwala / Supplier
                  </label>
                  <select
                    id="milk-gwala"
                    value={milkGwalaId}
                    onChange={(e) => handleSelectMilkGwala(e.target.value)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                  >
                    {state.gwalas.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.milkType})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="milk-shift" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Shift &amp; Branch
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      id="milk-shift"
                      value={milkShift}
                      onChange={(e) => setMilkShift(e.target.value as 'MORNING' | 'EVENING')}
                      className="matrics-input rounded-lg px-2 py-2 text-xs font-semibold"
                    >
                      <option value="MORNING">Morning</option>
                      <option value="EVENING">Evening</option>
                    </select>
                    <select
                      aria-label="Milk receiving branch"
                      value={milkBranchId}
                      onChange={(e) => setMilkBranchId(e.target.value)}
                      className="matrics-input rounded-lg px-2 py-2 text-xs font-semibold"
                    >
                      {state.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="milk-litres" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Litres (L)
                  </label>
                  <input
                    id="milk-litres"
                    type="number"
                    min={1}
                    step="0.5"
                    value={milkLitres}
                    onChange={(e) => setMilkLitres(Number(e.target.value) || 0)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="milk-fat" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Fat %
                  </label>
                  <input
                    id="milk-fat"
                    type="number"
                    min={2}
                    max={12}
                    step="0.1"
                    value={milkFatPct}
                    onChange={(e) => setMilkFatPct(Number(e.target.value) || 0)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="milk-snf" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    SNF %
                  </label>
                  <input
                    id="milk-snf"
                    type="number"
                    min={5}
                    max={12}
                    step="0.1"
                    value={milkSnfPct}
                    onChange={(e) => setMilkSnfPct(Number(e.target.value) || 0)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="milk-rate" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Rate (₹/L)
                  </label>
                  <input
                    id="milk-rate"
                    type="number"
                    min={20}
                    value={milkRate}
                    onChange={(e) => setMilkRate(Number(e.target.value) || 0)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
                  />
                </div>
              </div>

              <input
                type="text"
                value={milkNote}
                onChange={(e) => setMilkNote(e.target.value)}
                placeholder="Lactometer / can seal note (optional)"
                className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
              />

              <button
                type="submit"
                data-testid="milk-log-submit-btn"
                className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn cursor-pointer"
              >
                Log {milkLitres} L Milk Entry ({formatINR(Math.round(milkLitres * milkRate))})
              </button>
            </form>

            <form onSubmit={handlePayoutSubmit} className="lg:col-span-6 matrics-surface rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <IndianRupee className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
                <div>
                  <h3 className="font-display font-bold text-base">Record Gwala Payout</h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Settle weekly or partial cash/UPI payments to reduce balance owed
                  </p>
                </div>
              </div>

              {payoutSuccess && (
                <div
                  data-testid="gwala-payout-success"
                  className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{payoutSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="payout-gwala" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Select Gwala
                  </label>
                  <select
                    id="payout-gwala"
                    value={payoutGwalaId}
                    onChange={(e) => setPayoutGwalaId(e.target.value)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                  >
                    {gwalaDuesReport.summaries.map((d) => (
                      <option key={d.gwalaId} value={d.gwalaId}>
                        {d.name} (Owed {formatINR(d.balanceOwedINR)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="payout-mode" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Payment Mode
                  </label>
                  <select
                    id="payout-mode"
                    value={payoutMode}
                    onChange={(e) => setPayoutMode(e.target.value as 'UPI' | 'CASH' | 'BANK_TRANSFER')}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="UPI">UPI Transfer</option>
                    <option value="CASH">Cash Counter</option>
                    <option value="BANK_TRANSFER">NEFT / Bank</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="payout-amount" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Payout Amount (₹)
                  </label>
                  <input
                    id="payout-amount"
                    type="number"
                    min={1}
                    value={payoutAmount}
                    onChange={(e) => setPayoutAmount(Number(e.target.value) || 0)}
                    className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="payout-ref" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Reference / Slip No.
                  </label>
                  <input
                    id="payout-ref"
                    type="text"
                    value={payoutRef}
                    onChange={(e) => setPayoutRef(e.target.value)}
                    className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                data-testid="gwala-payout-submit-btn"
                className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn cursor-pointer"
              >
                Post Gwala Payout ({formatINR(payoutAmount)})
              </button>
            </form>
          </section>

          {/* Recent Daily Milk Deliveries Table */}
          <section className="matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <h3 className="font-display font-bold text-base">Recent Daily Milk Register Entries</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2.5 px-4 font-semibold">Date &amp; Shift</th>
                    <th className="py-2.5 px-3 font-semibold">Gwala</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Litres</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Fat / SNF</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Rate</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {state.milkRegister.slice(0, 20).map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 px-4 font-mono-num">
                        {entry.date} · {entry.shift}
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{entry.gwalaName}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold">{entry.litres} L</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        {entry.fatPct}% / {entry.snfPct}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        {formatINR(entry.ratePerLitreINR)}/L
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-bold">
                        {formatINR(entry.amountINR)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
