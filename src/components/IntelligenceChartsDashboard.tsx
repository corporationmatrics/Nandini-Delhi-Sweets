import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Flame, RotateCcw, TrendingUp } from 'lucide-react';
import {
  computeMonthlyProfitabilityTrends,
  computeWasteByBranchData,
  type BranchWasteChartDatum,
  type MonthlyProfitabilityDatum,
} from '../engine/intelligenceCharts';
import { formatINR } from '../engine/ledger';
import type { BranchId, BusinessState, ModuleId } from '../engine/types';

interface IntelligenceChartsDashboardProps {
  state: BusinessState;
  onNavigate: (id: ModuleId) => void;
}

type WasteBarLayout = 'stacked' | 'grouped';
type WasteSeriesKey = 'spoilage' | 'transit' | 'expiry';
type TrendSeriesKey = 'revenue' | 'profit' | 'wastage' | 'margin';

function formatCompactINR(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${Math.round(abs / 1000)}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

interface WasteTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: BranchWasteChartDatum }>;
  unitMode: 'inr' | 'kg';
}

function WasteBranchTooltip({ active, payload, unitMode }: WasteTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div
      className="rounded-xl p-3.5 shadow-xl text-xs space-y-2 min-w-[225px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="border-b pb-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="font-display font-bold text-sm">{row.branchName}</div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Top driver: {row.topWastedProduct} · {row.wastePctOfRevenue}% of revenue
        </div>
      </div>
      <div className="space-y-1 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#E11D48]" />
            Spoilage
          </span>
          <span className="font-semibold">
            {unitMode === 'inr' ? formatINR(row.spoilageINR) : `${row.spoilageKg} kg`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F6720E]" />
            Transit Loss
          </span>
          <span className="font-semibold">
            {unitMode === 'inr' ? formatINR(row.transitLossINR) : `${row.transitLossKg} kg`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B]" />
            Expiry At-Risk
          </span>
          <span className="font-semibold">
            {unitMode === 'inr' ? formatINR(row.expiryRiskINR) : `${row.expiryRiskKg} kg`}
          </span>
        </div>
      </div>
      <div
        className="pt-1.5 border-t flex items-center justify-between font-mono-num font-bold"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span>Total Exposure</span>
        <span>
          {unitMode === 'inr' ? formatINR(row.totalWasteImpactINR) : `${row.totalWasteKg} kg`}
        </span>
      </div>
      <div className="text-[10px]" style={{ color: 'var(--accent-primary)' }}>
        Click bar to cross-filter Profitability Trends →
      </div>
    </div>
  );
}

interface ProfitTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyProfitabilityDatum }>;
}

function MonthlyProfitTooltip({ active, payload }: ProfitTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div
      className="rounded-xl p-3.5 shadow-xl text-xs space-y-2 min-w-[235px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="border-b pb-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="font-display font-bold text-sm flex items-center justify-between gap-2">
          <span>{row.monthLabel} 2026</span>
          <span className="font-mono-num text-[11px]" style={{ color: 'var(--accent-primary)' }}>
            {row.seasonTag}
          </span>
        </div>
      </div>
      <div className="space-y-1 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-0.5 bg-[#F6720E]" />
            Revenue
          </span>
          <span className="font-semibold">{formatINR(row.revenueINR)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-0.5 bg-[#10B981]" />
            Realized Net Profit
          </span>
          <span
            className={`font-bold ${
              row.netProfitINR >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatINR(row.netProfitINR)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-0.5 bg-[#E11D48]" />
            Wastage &amp; Transit
          </span>
          <span className="text-red-600 dark:text-red-400 font-semibold">
            -{formatINR(row.wastageINR)}
          </span>
        </div>
        <div
          className="pt-1 border-t flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-0.5 bg-[#2563EB]" />
            Net Margin %
          </span>
          <span className="font-bold text-blue-600 dark:text-blue-400">
            {row.netMarginPct}%
          </span>
        </div>
      </div>
    </div>
  );
}

const WASTE_SERIES_META: Array<{
  key: WasteSeriesKey;
  label: string;
  color: string;
}> = [
  { key: 'spoilage', label: 'Spoilage & Wastage', color: '#E11D48' },
  { key: 'transit', label: 'Transit Shortage', color: '#F6720E' },
  { key: 'expiry', label: 'Expiry At-Risk', color: '#F59E0B' },
];

const TREND_SERIES_META: Array<{
  key: TrendSeriesKey;
  label: string;
  color: string;
  dashed?: boolean;
}> = [
  { key: 'revenue', label: 'Revenue (₹)', color: '#F6720E' },
  { key: 'profit', label: 'Net Profit (₹)', color: '#10B981' },
  { key: 'wastage', label: 'Wastage Drag (₹)', color: '#E11D48', dashed: true },
  { key: 'margin', label: 'Net Margin %', color: '#2563EB' },
];

export function IntelligenceChartsDashboard({
  state,
  onNavigate,
}: IntelligenceChartsDashboardProps) {
  const [wasteUnit, setWasteUnit] = useState<'inr' | 'kg'>('inr');
  const [wasteBarLayout, setWasteBarLayout] = useState<WasteBarLayout>('stacked');
  const [profitBranch, setProfitBranch] = useState<'ALL' | BranchId>('ALL');
  const [visibleWasteSeries, setVisibleWasteSeries] = useState<Record<WasteSeriesKey, boolean>>({
    spoilage: true,
    transit: true,
    expiry: true,
  });
  const [visibleTrendSeries, setVisibleTrendSeries] = useState<Record<TrendSeriesKey, boolean>>({
    revenue: true,
    profit: true,
    wastage: true,
    margin: true,
  });

  const wasteByBranch = useMemo(() => computeWasteByBranchData(state), [state]);
  const monthlyTrends = useMemo(
    () => computeMonthlyProfitabilityTrends(state, profitBranch),
    [state, profitBranch]
  );

  const toggleWasteSeries = (key: WasteSeriesKey) => {
    setVisibleWasteSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.spoilage && !next.transit && !next.expiry) return prev;
      return next;
    });
  };

  const toggleTrendSeries = (key: TrendSeriesKey) => {
    setVisibleTrendSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.revenue && !next.profit && !next.wastage && !next.margin) return prev;
      return next;
    });
  };

  const handleBarBranchClick = (branchId?: BranchId) => {
    if (!branchId) return;
    setProfitBranch((prev) => (prev === branchId ? 'ALL' : branchId));
  };

  const totalRealizedWasteINR = wasteByBranch.reduce(
    (sum, b) => sum + b.spoilageINR + b.transitLossINR,
    0
  );
  const totalExpiryRiskINR = wasteByBranch.reduce((sum, b) => sum + b.expiryRiskINR, 0);
  const highestWasteBranch = [...wasteByBranch].sort(
    (a, b) => b.totalWasteImpactINR - a.totalWasteImpactINR
  )[0];

  const liveMonth = monthlyTrends[monthlyTrends.length - 1];
  const peakMonth = [...monthlyTrends].sort((a, b) => b.netProfitINR - a.netProfitINR)[0];
  const activeBranchLabel =
    profitBranch === 'ALL'
      ? 'All Branches'
      : wasteByBranch.find((b) => b.branchId === profitBranch)?.shortName ?? profitBranch;

  const hasInrTrendSeries =
    visibleTrendSeries.revenue || visibleTrendSeries.profit || visibleTrendSeries.wastage;

  return (
    <section
      aria-label="Visual Performance Dashboards"
      className="grid grid-cols-1 xl:grid-cols-2 gap-6"
    >
      {/* Dashboard 1: Waste by Branch (Interactive Recharts BarChart) */}
      <article
        data-testid="waste-by-branch-chart"
        className="matrics-surface rounded-xl p-6 flex flex-col justify-between space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
              <Flame className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Waste by Branch</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Interactive bar chart · click any branch bar to cross-filter profitability trends
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 self-start shrink-0">
            <div
              role="group"
              aria-label="Bar chart layout"
              className="inline-flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {(['stacked', 'grouped'] as const).map((layout) => (
                <button
                  key={layout}
                  type="button"
                  onClick={() => setWasteBarLayout(layout)}
                  aria-pressed={wasteBarLayout === layout}
                  className="px-2 py-1 rounded text-[11px] font-semibold capitalize transition-colors"
                  style={
                    wasteBarLayout === layout
                      ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {layout}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Waste chart metric unit"
              className="inline-flex items-center p-0.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setWasteUnit('inr')}
                aria-pressed={wasteUnit === 'inr'}
                className="px-2.5 py-1 rounded text-[11px] font-semibold transition-colors"
                style={
                  wasteUnit === 'inr'
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                ₹ Value
              </button>
              <button
                type="button"
                onClick={() => setWasteUnit('kg')}
                aria-pressed={wasteUnit === 'kg'}
                className="px-2.5 py-1 rounded text-[11px] font-semibold transition-colors"
                style={
                  wasteUnit === 'kg'
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                kg
              </button>
            </div>
          </div>
        </div>

        {/* Compact Metric Strip */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Realized Loss</div>
            <div className="font-mono-num text-sm font-bold mt-0.5 text-red-600 dark:text-red-400">
              {formatINR(totalRealizedWasteINR)}
            </div>
          </div>
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Expiry At-Risk</div>
            <div className="font-mono-num text-sm font-bold mt-0.5 text-amber-600 dark:text-amber-400">
              {formatINR(totalExpiryRiskINR)}
            </div>
          </div>
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Highest Driver</div>
            <div className="font-display text-sm font-bold mt-0.5 truncate">
              {highestWasteBranch?.shortName ?? '—'}
            </div>
          </div>
        </div>

        {/* Recharts Bar Chart */}
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={wasteByBranch}
              margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
              barSize={wasteBarLayout === 'stacked' ? 46 : 22}
              onClick={(chartState) => {
                const idx =
                  typeof chartState?.activeTooltipIndex === 'number'
                    ? chartState.activeTooltipIndex
                    : -1;
                if (idx >= 0 && wasteByBranch[idx]) {
                  handleBarBranchClick(wasteByBranch[idx].branchId);
                }
              }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border-subtle)"
              />
              <XAxis
                dataKey="shortName"
                tick={{ fill: 'var(--text-secondary)', fontSize: 12, fontWeight: 600 }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={52}
                tickFormatter={(v: number) =>
                  wasteUnit === 'inr' ? formatCompactINR(v) : `${v}kg`
                }
              />
              <Tooltip
                cursor={{ fill: 'var(--accent-soft)' }}
                content={<WasteBranchTooltip unitMode={wasteUnit} />}
              />
              {visibleWasteSeries.spoilage && (
                <Bar
                  dataKey={wasteUnit === 'inr' ? 'spoilageINR' : 'spoilageKg'}
                  name="Spoilage & Wastage"
                  stackId={wasteBarLayout === 'stacked' ? 'waste' : undefined}
                  fill="#E11D48"
                  radius={wasteBarLayout === 'grouped' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                  isAnimationActive={false}
                  style={{ cursor: 'pointer' }}
                >
                  {wasteByBranch.map((entry) => (
                    <Cell
                      key={`spoil-${entry.branchId}`}
                      fill="#E11D48"
                      fillOpacity={
                        profitBranch === 'ALL' || profitBranch === entry.branchId ? 1 : 0.35
                      }
                    />
                  ))}
                </Bar>
              )}
              {visibleWasteSeries.transit && (
                <Bar
                  dataKey={wasteUnit === 'inr' ? 'transitLossINR' : 'transitLossKg'}
                  name="Transit Shortage"
                  stackId={wasteBarLayout === 'stacked' ? 'waste' : undefined}
                  fill="#F6720E"
                  radius={wasteBarLayout === 'grouped' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                  isAnimationActive={false}
                  style={{ cursor: 'pointer' }}
                >
                  {wasteByBranch.map((entry) => (
                    <Cell
                      key={`transit-${entry.branchId}`}
                      fill="#F6720E"
                      fillOpacity={
                        profitBranch === 'ALL' || profitBranch === entry.branchId ? 1 : 0.35
                      }
                    />
                  ))}
                </Bar>
              )}
              {visibleWasteSeries.expiry && (
                <Bar
                  dataKey={wasteUnit === 'inr' ? 'expiryRiskINR' : 'expiryRiskKg'}
                  name="Expiry At-Risk"
                  stackId={wasteBarLayout === 'stacked' ? 'waste' : undefined}
                  fill="#F59E0B"
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                  style={{ cursor: 'pointer' }}
                >
                  {wasteByBranch.map((entry) => (
                    <Cell
                      key={`expiry-${entry.branchId}`}
                      fill="#F59E0B"
                      fillOpacity={
                        profitBranch === 'ALL' || profitBranch === entry.branchId ? 1 : 0.35
                      }
                    />
                  ))}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Interactive Legend Series Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {WASTE_SERIES_META.map((item) => {
              const active = visibleWasteSeries[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleWasteSeries(item.key)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-opacity"
                  style={{
                    borderColor: active ? 'var(--border-strong)' : 'var(--border-subtle)',
                    backgroundColor: active ? 'var(--bg-surface-muted)' : 'transparent',
                    opacity: active ? 1 : 0.45,
                  }}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          {profitBranch !== 'ALL' && (
            <button
              type="button"
              onClick={() => setProfitBranch('ALL')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold"
              style={{ color: 'var(--accent-primary)' }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset ({activeBranchLabel})</span>
            </button>
          )}
        </div>

        <div
          className="pt-3 border-t flex items-center justify-between text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span style={{ color: 'var(--text-muted)' }}>
            Synced live with append-only central stock ledger
          </span>
          <button
            type="button"
            onClick={() => onNavigate('finished-goods')}
            className="inline-flex items-center gap-1 font-semibold hover:underline"
            style={{ color: 'var(--accent-primary)' }}
          >
            <span>Audit Expiring Lots</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>

      {/* Dashboard 2: Monthly Profitability Trends (Interactive Recharts Trend LineChart) */}
      <article
        data-testid="monthly-profitability-chart"
        className="matrics-surface rounded-xl p-6 flex flex-col justify-between space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
              <TrendingUp className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">
                Monthly Profitability Trends
                {profitBranch !== 'ALL' && (
                  <span
                    className="ml-2 text-xs font-mono-num font-semibold"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    · {activeBranchLabel}
                  </span>
                )}
              </h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Interactive 6-month trend lines anchored to live Nov run-rate · toggle any series below
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Profitability branch filter"
            className="inline-flex items-center p-0.5 rounded-lg border self-start shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'MAIN', label: 'HQ-01' },
                { id: 'BRANCH_A', label: 'BR-A' },
                { id: 'BRANCH_B', label: 'BR-B' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setProfitBranch(opt.id)}
                aria-pressed={profitBranch === opt.id}
                className="px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap"
                style={
                  profitBranch === opt.id
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Metric Strip */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Peak Month ({peakMonth?.monthLabel})</div>
            <div
              className={`font-mono-num text-sm font-bold mt-0.5 ${
                (peakMonth?.netProfitINR ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCompactINR(peakMonth?.netProfitINR ?? 0)}
            </div>
          </div>
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Nov Live Run-Rate</div>
            <div
              className={`font-mono-num text-sm font-bold mt-0.5 ${
                (liveMonth?.netProfitINR ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCompactINR(liveMonth?.netProfitINR ?? 0)}
            </div>
          </div>
          <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
            <div style={{ color: 'var(--text-muted)' }}>Nov Net Margin</div>
            <div
              className={`font-mono-num text-sm font-bold mt-0.5 ${
                (liveMonth?.netMarginPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {liveMonth?.netMarginPct ?? 0}%
            </div>
          </div>
        </div>

        {/* Recharts Multi-Series Trend Line Chart */}
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={monthlyTrends}
              margin={{ top: 10, right: 8, left: 0, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border-subtle)"
              />
              <XAxis
                dataKey="monthLabel"
                tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 600 }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              {hasInrTrendSeries && (
                <YAxis
                  yAxisId="inr"
                  tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v: number) => formatCompactINR(v)}
                />
              )}
              {visibleTrendSeries.margin && (
                <YAxis
                  yAxisId="pct"
                  orientation={hasInrTrendSeries ? 'right' : 'left'}
                  tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  tickFormatter={(v: number) => `${v}%`}
                />
              )}
              <ReferenceLine
                yAxisId={hasInrTrendSeries ? 'inr' : 'pct'}
                y={0}
                stroke="var(--border-strong)"
                strokeDasharray="4 4"
              />
              <Tooltip content={<MonthlyProfitTooltip />} />

              {visibleTrendSeries.revenue && (
                <Line
                  yAxisId="inr"
                  type="monotone"
                  dataKey="revenueINR"
                  name="Revenue (₹)"
                  stroke="#F6720E"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#F6720E', strokeWidth: 1.5, stroke: '#FFFFFF' }}
                  activeDot={{ r: 5.5 }}
                  isAnimationActive={false}
                />
              )}

              {visibleTrendSeries.profit && (
                <Line
                  yAxisId="inr"
                  type="monotone"
                  dataKey="netProfitINR"
                  name="Realized Net Profit (₹)"
                  stroke="#10B981"
                  strokeWidth={2.75}
                  dot={{ r: 4, fill: '#10B981', strokeWidth: 1.5, stroke: '#FFFFFF' }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                />
              )}

              {visibleTrendSeries.wastage && (
                <Line
                  yAxisId="inr"
                  type="monotone"
                  dataKey="wastageINR"
                  name="Wastage Drag (₹)"
                  stroke="#E11D48"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 3, fill: '#E11D48' }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              )}

              {visibleTrendSeries.margin && (
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="netMarginPct"
                  name="Net Margin %"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#2563EB', strokeWidth: 1.5, stroke: '#FFFFFF' }}
                  activeDot={{ r: 5.5 }}
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Interactive Trend Line Legend Toggles */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {TREND_SERIES_META.map((item) => {
            const active = visibleTrendSeries[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTrendSeries(item.key)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-opacity"
                style={{
                  borderColor: active ? 'var(--border-strong)' : 'var(--border-subtle)',
                  backgroundColor: active ? 'var(--bg-surface-muted)' : 'transparent',
                  opacity: active ? 1 : 0.45,
                }}
              >
                <span
                  className="w-3 h-0.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: item.color,
                    borderBottom: item.dashed ? `2px dashed ${item.color}` : undefined,
                  }}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div
          className="pt-3 border-t flex items-center justify-between text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span style={{ color: 'var(--text-muted)' }}>
            Nov (Live) recalculates immediately on POS sales &amp; write-offs
          </span>
          <button
            type="button"
            onClick={() => onNavigate('profitability')}
            className="inline-flex items-center gap-1 font-semibold hover:underline"
            style={{ color: 'var(--accent-primary)' }}
          >
            <span>Open Cost &amp; Profit</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    </section>
  );
}
