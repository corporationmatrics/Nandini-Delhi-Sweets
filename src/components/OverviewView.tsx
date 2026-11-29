import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Database,
  Factory,
  Globe,
  Package,
  ShoppingBag,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  computeMultiLevelProfitability,
  computeProductionForecast,
  computeRawMaterialPurchasePlan,
  deriveFinishedGoodsByBatch,
  formatINR,
  generateProactiveInsights,
} from '../engine/ledger';
import type { BusinessState, ModuleId, ThemeMode } from '../engine/types';
import { NAV_MODULES } from './Layout';

interface OverviewViewProps {
  state: BusinessState;
  theme: ThemeMode;
  onNavigate: (moduleId: ModuleId) => void;
  onOpenGlobe?: () => void;
}

export function OverviewView({ state, theme, onNavigate, onOpenGlobe }: OverviewViewProps) {
  const profitability = computeMultiLevelProfitability(state);
  const insights = generateProactiveInsights(state);
  const forecast = computeProductionForecast(state, 'weekday');
  const purchasePlan = computeRawMaterialPurchasePlan(state, 'weekday');
  const finishedLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate);

  const totalTomorrowProductionKg = forecast.reduce((s, f) => s + f.suggestedProductionKg, 0);
  const criticalPurchases = purchasePlan.filter((p) => p.recommendedPurchaseQty > 0);
  const totalPurchaseEstINR = criticalPurchases.reduce((s, p) => s + p.estimatedCostINR, 0);
  const activeStockKg = finishedLots
    .filter((l) => l.freshness !== 'EXPIRED')
    .reduce((s, l) => s + l.quantityKg, 0);

  const mostProfitableBranch = [...profitability.branches].sort(
    (a, b) => b.netProfitINR - a.netProfitINR
  )[0];

  const traceabilitySteps = [
    { step: 'STEP 01', title: 'Raw Purchase', sub: `${state.rawMaterials.length} SKUs tracked`, icon: Package, target: 'raw-materials' as ModuleId },
    { step: 'STEP 02', title: 'Recipe BOM', sub: `${state.recipes.length} std formulas`, icon: Database, target: 'recipes' as ModuleId },
    { step: 'STEP 03', title: 'Production Batch', sub: `${state.batches.length} traced lots`, icon: Factory, target: 'production' as ModuleId },
    { step: 'STEP 04', title: 'Branch Transfer', sub: `${state.transfers.length} manifests`, icon: Truck, target: 'transfers' as ModuleId },
    { step: 'STEP 05', title: 'Counter POS', sub: `${state.sales.length} GST invoices`, icon: ShoppingBag, target: 'pos' as ModuleId },
    { step: 'STEP 06', title: 'Realized Profit', sub: `${profitability.totals.realizedNetMarginPct}% net margin`, icon: TrendingUp, target: 'profitability' as ModuleId },
  ];

  return (
    <div className="space-y-8">
      {/* Matrics-Style Architectural Command Band */}
      <section
        className="rounded-2xl p-6 sm:p-8 relative overflow-hidden"
        style={{
          background: 'var(--hero-band-bg)',
          color: 'var(--hero-band-text)',
          border: theme === 'light' ? '1px solid var(--border-subtle)' : '1px solid rgba(255,255,255,0.12)',
        }}
      >
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div
              className="text-xs font-semibold tracking-wider"
              style={{ color: theme === 'light' ? 'var(--accent-primary)' : 'rgba(255,255,255,0.82)' }}
            >
              {state.firmName || 'Nandini Delhi Sweets'} · {state.branches.length}{' '}
              {state.branches.length === 1 ? 'Branch' : 'Branches'} · {state.todayDate}
              {state.isLiveMode ? ' · LIVE SHOP MODE' : ''}
            </div>
            <h2 className="font-display italic font-extrabold text-3xl sm:text-4xl tracking-tight leading-tight text-balance">
              SWEET SHOP INTELLIGENCE SYSTEM
            </h2>
            <p className="text-sm sm:text-[15px] leading-relaxed" style={{ color: 'var(--hero-band-muted)' }}>
              Unified manufacturing ERP and central ledger connecting raw material GRNs, recipe BOMs, batch yield variance, inter-branch transfers, counter POS, and true realized profitability.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('production')}
              className="px-4 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: theme === 'light' ? '#18181B' : '#FFFFFF',
                color: theme === 'light' ? '#FFFFFF' : '#180E08',
              }}
            >
              Plan Tomorrow&apos;s Production
            </button>
            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="px-4 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                border: theme === 'light' ? '1px solid var(--border-strong)' : '1px solid rgba(255,255,255,0.35)',
                color: 'var(--hero-band-text)',
              }}
            >
              Ask Hindi / English Advisor
            </button>
            {onOpenGlobe && (
              <button
                type="button"
                data-testid="overview-open-globe-btn"
                onClick={onOpenGlobe}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                style={{
                  border: theme === 'light' ? '1px solid var(--border-strong)' : '1px solid rgba(255,255,255,0.35)',
                  backgroundColor:
                    theme === 'light' ? 'rgba(219, 83, 25, 0.08)' : 'rgba(20, 9, 3, 0.34)',
                  color: 'var(--hero-band-text)',
                }}
              >
                <Globe className="w-3.5 h-3.5" />
                3D Network Globe
              </button>
            )}
          </div>
        </div>

        {/* Matrics Signature 6-Step Horizontal Synchronized Event Lineage */}
        <div
          className="mt-8 pt-6"
          style={{
            borderTop: theme === 'light' ? '1px solid var(--border-subtle)' : '1px solid rgba(255,255,255,0.18)',
          }}
        >
          <div className="flex items-center justify-between mb-4 text-xs font-medium" style={{ color: 'var(--hero-band-muted)' }}>
            <span>Central Business Database · Synchronized Event Lineage</span>
            <span className="font-mono-num">{state.ledger.length} immutable ledger movements</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {traceabilitySteps.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => onNavigate(s.target)}
                  className="group text-left p-3 rounded-xl transition-colors"
                  style={{
                    backgroundColor:
                      theme === 'light' ? 'rgba(219, 83, 25, 0.05)' : 'rgba(18, 9, 4, 0.28)',
                    border:
                      theme === 'light'
                        ? '1px solid rgba(219, 83, 25, 0.16)'
                        : '1px solid rgba(255, 255, 255, 0.14)',
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono-num text-[11px] font-semibold opacity-75">{s.step}</span>
                    <Icon className="w-4 h-4 opacity-85 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="font-display font-bold text-sm leading-snug">{s.title}</div>
                  <div className="text-[11.5px] mt-0.5 opacity-80 truncate">{s.sub}</div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Executive 4-KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Realized Net Profit (Sold Qty)
          </div>
          <div
            className={`font-mono-num text-2xl font-bold mt-2 ${
              profitability.totals.realizedNetProfitINR >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatINR(profitability.totals.realizedNetProfitINR)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="truncate">On {formatINR(profitability.totals.totalRevenueINR)} net sales</span>
            <span
              className={`font-mono-num font-semibold shrink-0 ${
                profitability.totals.realizedNetMarginPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {profitability.totals.realizedNetMarginPct}%
            </span>
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Wastage & Transit Losses
          </div>
          <div className="font-mono-num text-2xl font-bold mt-2 text-red-600 dark:text-red-400">
            {formatINR(profitability.totals.totalWastageLossINR)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="truncate">
              {(() => {
                if (profitability.totals.totalWastageLossINR <= 0) {
                  return 'Zero wastage recorded';
                }
                const topWasted = [...profitability.products].sort(
                  (a, b) => b.wastageLossINR - a.wastageLossINR
                )[0];
                return topWasted && topWasted.wastageLossINR > 0
                  ? `Top driver: ${topWasted.productName}`
                  : 'Transit & expiry losses';
              })()}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('finished-goods')}
              className="font-semibold hover:underline shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              Inspect
            </button>
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Tomorrow&apos;s Suggested Production
          </div>
          <div className="font-mono-num text-2xl font-bold mt-2">
            {totalTomorrowProductionKg} kg
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="truncate">Fresh stock: {activeStockKg.toFixed(1)} kg</span>
            <button
              type="button"
              onClick={() => onNavigate('production')}
              className="font-semibold hover:underline shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              Schedule
            </button>
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-5">
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Raw Material Purchase Needed
          </div>
          <div className="font-mono-num text-2xl font-bold mt-2">
            {formatINR(totalPurchaseEstINR)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="truncate">{criticalPurchases.length} items below BOM</span>
            <button
              type="button"
              onClick={() => onNavigate('raw-materials')}
              className="font-semibold hover:underline shrink-0"
              style={{ color: 'var(--accent-primary)' }}
            >
              Purchase
            </button>
          </div>
        </div>
      </section>

      {/* Main Split: Proactive Daily Business Intelligence + Branch Profitability Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Proactive Alerts */}
        <div className="lg:col-span-7 matrics-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg">Daily Business Intelligence</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Computed automatically from live ledger variances, expiry risk, and margin traps
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              style={{ color: 'var(--accent-primary)' }}
            >
              <span>Open Advisor</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="py-4 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        ins.severity === 'HIGH'
                          ? 'text-red-600 dark:text-red-400'
                          : ins.severity === 'MEDIUM'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {ins.category}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }} aria-hidden="true">·</span>
                    <span className="font-mono-num font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {ins.metricHighlight}
                    </span>
                  </div>
                  <div className="text-sm font-semibold leading-snug">{ins.title}</div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {ins.detail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(ins.targetModule)}
                  className="self-start shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {ins.recommendedAction}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Branch Profitability & High-Sales Margin Trap Watch */}
        <div className="lg:col-span-5 space-y-6">
          <div className="matrics-surface rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-lg">Which Branch Is Profitable?</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Net profit after sold COGS, wastage, transit loss & overhead
                </p>
              </div>
              <span className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                Top: {mostProfitableBranch?.branchName.split('—')[0]}
              </span>
            </div>

            <div className="space-y-3">
              {profitability.branches.map((b) => {
                const isProfit = b.netProfitINR >= 0;
                return (
                  <div
                    key={b.branchId}
                    className="p-3.5 rounded-lg"
                    style={{
                      backgroundColor: 'var(--bg-surface-muted)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold truncate">{b.branchName}</span>
                      <span
                        className={`font-mono-num text-sm font-bold ${
                          isProfit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatINR(b.netProfitINR)} ({b.netMarginPct}%)
                      </span>
                    </div>
                    <div
                      className="mt-1.5 flex items-center justify-between text-xs font-mono-num"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>Sales {formatINR(b.revenueINR)}</span>
                      <span>Wastage {formatINR(b.wastageAndTransitLossINR)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="matrics-surface rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3 className="font-display font-bold text-base">Selling Well vs Realized Profit</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('profitability')}
                className="text-xs font-semibold hover:underline shrink-0"
                style={{ color: 'var(--accent-primary)' }}
              >
                All {profitability.products.length} sweets →
              </button>
            </div>
            <div className="space-y-2.5">
              {[...profitability.products]
                .sort(
                  (a, b) =>
                    b.soldQtyKg * 500 +
                    Math.abs(b.realizedNetProfitINR) +
                    b.wastedQtyKg * 300 -
                    (a.soldQtyKg * 500 + Math.abs(a.realizedNetProfitINR) + a.wastedQtyKg * 300)
                )
                .slice(0, 8)
                .map((p) => (
                  <div
                    key={p.productId}
                    className="flex items-center justify-between text-xs py-2 border-b last:border-b-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm flex items-center gap-2">
                        <span className="truncate">{p.productName}</span>
                        {p.trapFlag && (
                          <span className="text-[11px] font-semibold text-red-600 dark:text-red-400 shrink-0">
                            Low realized profit
                          </span>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        Sold {p.soldQtyKg} kg · Wasted {p.wastedQtyKg} kg · Gross {p.grossMarginPct}%
                      </div>
                    </div>
                    <div className="text-right font-mono-num shrink-0">
                      <div
                        className={`font-bold ${
                          p.realizedNetProfitINR >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatINR(p.realizedNetProfitINR)}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>{p.realizedNetMarginPct}% net</div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </section>

      {/* Interconnected Architecture Modules Directory */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-lg">
              {NAV_MODULES.length - 1} Interconnected ERP Modules
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Every module reads and writes through the shared central business ledger
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {NAV_MODULES.filter((m) => m.id !== 'overview').map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigate(mod.id)}
                className="matrics-surface rounded-xl p-4 text-left group transition-colors hover:border-orange-500/60"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="font-mono-num text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                    {mod.num}
                  </span>
                </div>
                <div className="font-display font-bold text-sm flex items-center justify-between gap-1">
                  <span className="truncate">{mod.label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" style={{ color: 'var(--accent-primary)' }} />
                </div>
                <div className="text-xs mt-1 truncate" style={{ color: 'var(--text-muted)' }}>
                  {mod.shortDesc}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
