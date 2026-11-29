import { useState } from 'react';
import { CheckCircle2, Megaphone, PlusCircle, TrendingUp } from 'lucide-react';
import { computeCampaignROI, formatINR } from '../engine/ledger';
import { shiftIsoDate } from '../engine/dateUtils';
import type { BranchId, BusinessState, MarketingCampaign } from '../engine/types';

interface MarketingViewProps {
  state: BusinessState;
  onAddCampaign: (campaign: Omit<MarketingCampaign, 'id'>) => void;
}

export function MarketingView({ state, onAddCampaign }: MarketingViewProps) {
  const [selectedCampaignId, setSelectedCampaignId] = useState(state.campaigns[0]?.id ?? '');
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<MarketingCampaign['channel']>('WHATSAPP');
  const [spendINR, setSpendINR] = useState(6000);
  const [ordersAttributed, setOrdersAttributed] = useState(95);
  const [revenueINR, setRevenueINR] = useState(58000);
  const [baselineExpectedRevenueINR, setBaselineExpectedRevenueINR] = useState(24000);
  const [createdMsg, setCreatedMsg] = useState('');

  const selectedCampaign =
    state.campaigns.find((c) => c.id === selectedCampaignId) ?? state.campaigns[0];
  const selectedMetrics = selectedCampaign ? computeCampaignROI(selectedCampaign) : null;

  const handleCreateCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || spendINR <= 0) return;
    const productCostINR = Math.round(revenueINR * 0.61);
    const otherVariableCostsINR = Math.round(revenueINR * 0.085);
    onAddCampaign({
      name: name.trim(),
      channel,
      startDate: state.todayDate,
      endDate: shiftIsoDate(state.todayDate, 12),
      status: 'ACTIVE',
      spendINR,
      ordersAttributed,
      revenueINR,
      baselineExpectedRevenueINR,
      productCostINR,
      otherVariableCostsINR,
      newCustomers: Math.round(ordersAttributed * 0.38),
      returningCustomers: Math.round(ordersAttributed * 0.62),
      attributionConfidencePct: channel === 'WHATSAPP' ? 89 : 74,
      topProductId: state.products[0]?.id ?? 'prod-kaju-katli',
      bestBranchId: (state.branches[1]?.id ?? state.branches[0]?.id ?? 'MAIN') as BranchId,
    });
    setCreatedMsg(`Campaign "${name.trim()}" added to Marketing Intelligence.`);
    setName('');
    setTimeout(() => setCreatedMsg(''), 3500);
  };

  return (
    <div className="space-y-6">
      {/* Selected Campaign Waterfall Analysis (Default: Diwali ₹10k spend -> ₹17k net contribution) */}
      {selectedCampaign && selectedMetrics && (
        <section className="matrics-surface rounded-xl p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                Incremental Profit & Attribution Audit
              </div>
              <h2 className="font-display font-bold text-lg mt-0.5">
                {selectedCampaign.name}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Separates attributed revenue ({formatINR(selectedCampaign.revenueINR)}) from baseline normal demand ({formatINR(selectedCampaign.baselineExpectedRevenueINR)}) · Attribution confidence: {selectedCampaign.attributionConfidencePct}%
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {state.campaigns.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCampaignId(c.id)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap"
                  style={
                    selectedCampaign.id === c.id
                      ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF', borderColor: 'var(--accent-primary)' }
                      : { borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }
                  }
                >
                  {c.name.split(' ').slice(0, 2).join(' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Exact Waterfall Table */}
            <div className="lg:col-span-6 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2.5 pr-4 font-semibold">Campaign Metric</th>
                    <th className="py-2.5 pl-4 font-semibold text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  <tr>
                    <td className="py-2.5 pr-4">Campaign Expenditure</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num font-semibold">{formatINR(selectedCampaign.spendINR)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Orders Attributed</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num font-semibold">{selectedCampaign.ordersAttributed}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Attributed Revenue</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num font-semibold">{formatINR(selectedCampaign.revenueINR)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Product Manufacturing Cost</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num text-red-600 dark:text-red-400">-{formatINR(selectedCampaign.productCostINR)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4">Other Variable Costs (Packaging, delivery, discounts)</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num text-red-600 dark:text-red-400">-{formatINR(selectedCampaign.otherVariableCostsINR)}</td>
                  </tr>
                  <tr className="font-semibold">
                    <td className="py-2.5 pr-4">Contribution Before Advertising</td>
                    <td className="py-2.5 pl-4 text-right font-mono-num">{formatINR(selectedMetrics.contributionBeforeAdsINR)}</td>
                  </tr>
                  <tr className="font-bold text-sm">
                    <td className="py-3 pr-4">Contribution After Advertising</td>
                    <td
                      className={`py-3 pl-4 text-right font-mono-num ${
                        selectedMetrics.contributionAfterAdsINR >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatINR(selectedMetrics.contributionAfterAdsINR)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Incremental Lift & Customer Response Cards */}
            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              <div className="p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>True Incremental Revenue</div>
                <div className="font-mono-num text-2xl font-bold mt-1.5">
                  {formatINR(selectedMetrics.incrementalRevenueINR)}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Above {formatINR(selectedCampaign.baselineExpectedRevenueINR)} normal baseline
                </div>
              </div>
              <div className="p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>True Incremental Profit</div>
                <div
                  className={`font-mono-num text-2xl font-bold mt-1.5 ${
                    selectedMetrics.incrementalProfitINR >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {formatINR(selectedMetrics.incrementalProfitINR)}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  Net ROI on ad spend: {selectedMetrics.netRoiPct}%
                </div>
              </div>
              <div className="p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Average Order Value</div>
                <div className="font-mono-num text-2xl font-bold mt-1.5">
                  {formatINR(selectedMetrics.avgOrderValueINR)}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  ROAS: {selectedMetrics.roas}x · Top branch: {state.branches.find((b) => b.id === selectedCampaign.bestBranchId)?.code}
                </div>
              </div>
              <div className="p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>New vs Returning Buyers</div>
                <div className="font-mono-num text-2xl font-bold mt-1.5">
                  {selectedCampaign.newCustomers} / {selectedCampaign.returningCustomers}
                </div>
                <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  {selectedMetrics.repeatCustomerSharePct}% repeat purchase share
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Split: All Campaigns Comparison + Launch Campaign Modeler */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <TrendingUp className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
            <h3 className="font-display font-bold text-base">Which Advertising Campaign Generated Real Profit?</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-3 px-4 font-semibold">Campaign</th>
                  <th className="py-3 px-3 font-semibold text-right">Spend</th>
                  <th className="py-3 px-3 font-semibold text-right">Revenue</th>
                  <th className="py-3 px-3 font-semibold text-right">Net After Ads</th>
                  <th className="py-3 px-3 font-semibold text-right">Incremental Profit</th>
                  <th className="py-3 px-4 font-semibold text-right">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {state.campaigns.map((c) => {
                  const m = computeCampaignROI(c);
                  return (
                    <tr key={c.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-sm">{c.name}</div>
                        <div style={{ color: 'var(--text-muted)' }}>{c.channel} · {c.ordersAttributed} orders</div>
                      </td>
                      <td className="py-3 px-3 font-mono-num text-right">{formatINR(c.spendINR)}</td>
                      <td className="py-3 px-3 font-mono-num text-right">{formatINR(c.revenueINR)}</td>
                      <td
                        className={`py-3 px-3 font-mono-num text-right font-bold ${
                          m.contributionAfterAdsINR >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatINR(m.contributionAfterAdsINR)}
                      </td>
                      <td
                        className={`py-3 px-3 font-mono-num text-right font-bold ${
                          m.incrementalProfitINR >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatINR(m.incrementalProfitINR)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-right">{c.attributionConfidencePct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <form onSubmit={handleCreateCampaign} className="lg:col-span-4 matrics-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center">
              <Megaphone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Launch / Track Campaign</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Model net contribution & incremental lift
              </p>
            </div>
          </div>

          {createdMsg && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{createdMsg}</span>
            </div>
          )}

          <div>
            <label htmlFor="cmp-name" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Campaign Name
            </label>
            <input
              id="cmp-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Winter Gond Ladoo WhatsApp Push"
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cmp-channel" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Channel
              </label>
              <select
                id="cmp-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as MarketingCampaign['channel'])}
                className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-semibold"
              >
                <option value="WHATSAPP">WhatsApp Promo</option>
                <option value="FESTIVAL">Festival Campaign</option>
                <option value="SOCIAL_ADS">Social Media Ads</option>
                <option value="LOYALTY">Customer Loyalty</option>
                <option value="CORPORATE">Corporate Gifting</option>
                <option value="LOCAL_BANNER">Local Banner</option>
              </select>
            </div>
            <div>
              <label htmlFor="cmp-spend" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Ad Spend (₹)
              </label>
              <input
                id="cmp-spend"
                type="number"
                value={spendINR}
                onChange={(e) => setSpendINR(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="cmp-orders" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Orders Attributed
              </label>
              <input
                id="cmp-orders"
                type="number"
                value={ordersAttributed}
                onChange={(e) => setOrdersAttributed(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="cmp-rev" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Attributed Rev (₹)
              </label>
              <input
                id="cmp-rev"
                type="number"
                value={revenueINR}
                onChange={(e) => setRevenueINR(Number(e.target.value) || 0)}
                className="matrics-input w-full rounded-lg px-2.5 py-2 text-xs font-mono-num"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cmp-base" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Normal Baseline Demand Revenue (₹)
            </label>
            <input
              id="cmp-base"
              type="number"
              value={baselineExpectedRevenueINR}
              onChange={(e) => setBaselineExpectedRevenueINR(Number(e.target.value) || 0)}
              className="matrics-input w-full rounded-lg px-3 py-2 text-xs font-mono-num"
            />
          </div>

          <button type="submit" className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-1.5">
            <PlusCircle className="w-4 h-4" />
            <span>Add Campaign to ROI Ledger</span>
          </button>
        </form>
      </div>
    </div>
  );
}
