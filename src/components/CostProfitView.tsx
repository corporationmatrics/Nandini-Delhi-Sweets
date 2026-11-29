import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Grid2x2,
  Layers,
  PieChart,
  Scale,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  calculateStandardRecipeCost,
  computeMultiLevelProfitability,
  formatINR,
} from '../engine/ledger';
import {
  computeProductMonthlyTrend,
  computeProductPerformanceAnalysis,
  PERIOD_MULTIPLIERS,
  QUADRANT_META,
  type AnalysisPeriod,
  type PerformanceQuadrant,
  type ProductMonthlyTrendPoint,
  type ProductPerformanceRow,
} from '../engine/productPerformance';
import type { BranchId, BusinessState } from '../engine/types';

interface CostProfitViewProps {
  state: BusinessState;
}

type CostProfitTab = 'matrix' | 'composition' | 'branches';

function formatCompactINR(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${Math.round(abs / 1000)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function shortSweetLabel(name: string): string {
  const stripped = name.replace(/\s*\([^)]*\)/g, '').trim();
  if (stripped === 'Motichoor Ladoo') return 'Motichoor';
  return stripped.length > 14 ? stripped.slice(0, 14) : stripped;
}

interface MatrixTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ProductPerformanceRow }>;
}

function MatrixScatterTooltip({ active, payload }: MatrixTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const qMeta = QUADRANT_META[row.quadrant];
  return (
    <div
      className="rounded-xl p-3.5 shadow-xl text-xs space-y-1.5 min-w-[235px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="border-b pb-1.5 flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <span className="font-display font-bold text-sm">{row.productName}</span>
        <span className="font-mono-num text-[11px] font-bold" style={{ color: qMeta.color }}>
          {row.abcXyzCode} · {qMeta.label}
        </span>
      </div>
      <div className="space-y-1 font-mono-num">
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Sales Value</span>
          <span className="font-semibold">{formatINR(row.netRevenueINR)}</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Realized Profit</span>
          <span className={row.totalRealizedProfitINR >= 0 ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-red-600 dark:text-red-400'}>
            {formatINR(row.totalRealizedProfitINR)} ({row.realizedProfitMarginPct}%)
          </span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Profit per kg</span>
          <span className="font-semibold">{formatINR(row.realizedProfitPerKg, 2)}/kg</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Sold / Wasted</span>
          <span>{row.soldQtyKg} kg / {row.wastedQtyKg} kg</span>
        </div>
      </div>
      <div className="pt-1 border-t text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
        <strong>Action:</strong> {row.suggestedAction}
      </div>
    </div>
  );
}

interface TrendTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ProductMonthlyTrendPoint }>;
}

function ProductTrendTooltip({ active, payload }: TrendTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div
      className="rounded-xl p-3.5 shadow-xl text-xs space-y-1.5 min-w-[225px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="border-b pb-1 flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
        <span className="font-display font-bold">{row.monthLabel} 2026</span>
        <span className="text-[11px]" style={{ color: 'var(--accent-primary)' }}>{row.seasonTag}</span>
      </div>
      <div className="space-y-1 font-mono-num">
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Revenue</span>
          <span className="font-semibold">{formatINR(row.revenueINR)}</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Realized Profit</span>
          <span className={row.realizedProfitINR >= 0 ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-red-600 dark:text-red-400'}>
            {formatINR(row.realizedProfitINR)} ({row.profitMarginPct}%)
          </span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Raw Material Cost</span>
          <span className="font-semibold">{formatINR(row.rawMaterialCostPerKg, 2)}/kg</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--text-muted)' }}>Volume</span>
          <span>{row.soldKg} kg</span>
        </div>
      </div>
    </div>
  );
}

export function CostProfitView({ state }: CostProfitViewProps) {
  const [activeTab, setActiveTab] = useState<CostProfitTab>('matrix');
  const [period, setPeriod] = useState<AnalysisPeriod>('MONTHLY');
  const [branchFilter, setBranchFilter] = useState<'ALL' | BranchId>('ALL');
  const [revChartMode, setRevChartMode] = useState<'total' | 'per-kg'>('total');
  const [selectedProductId, setSelectedProductId] = useState<string>('prod-kaju-katli');
  const [sortBy, setSortBy] = useState<'revenue' | 'totalProfit' | 'unitProfit' | 'contribution'>('revenue');

  const analysis = useMemo(
    () => computeProductPerformanceAnalysis(state, period, branchFilter),
    [state, period, branchFilter]
  );

  const profitability = useMemo(() => computeMultiLevelProfitability(state), [state]);

  const product = state.products.find((p) => p.id === selectedProductId) ?? state.products[0];
  const recipe = state.recipes.find((r) => r.productId === product.id) ?? state.recipes[0];
  const unitBreakdown = useMemo(
    () => calculateStandardRecipeCost(recipe, product, state.rawMaterials),
    [recipe, product, state.rawMaterials]
  );

  const selectedPerfRow = useMemo(
    () => analysis.rows.find((r) => r.productId === product.id) ?? analysis.rows[0],
    [analysis.rows, product.id]
  );

  const monthlyProductTrend = useMemo(
    () => computeProductMonthlyTrend(state, product.id, branchFilter),
    [state, product.id, branchFilter]
  );

  const sortedTableRows = useMemo(() => {
    const copy = [...analysis.rows];
    if (sortBy === 'totalProfit') {
      return copy.sort((a, b) => b.totalRealizedProfitINR - a.totalRealizedProfitINR);
    }
    if (sortBy === 'unitProfit') {
      return copy.sort((a, b) => b.realizedProfitPerKg - a.realizedProfitPerKg);
    }
    if (sortBy === 'contribution') {
      return copy.sort((a, b) => b.totalContributionINR - a.totalContributionINR);
    }
    return copy.sort((a, b) => b.netRevenueINR - a.netRevenueINR);
  }, [analysis.rows, sortBy]);

  const costCompositionChartData = useMemo(
    () =>
      analysis.rows.map((r) => ({
        name: shortSweetLabel(r.productName),
        fullName: r.productName,
        rawMaterials: r.costComposition.rawMaterialsPerKg,
        labour: r.costComposition.labourPerKg,
        fuel: r.costComposition.fuelElectricityPerKg,
        packaging: r.costComposition.packagingPerKg,
        productionLoss: r.costComposition.productionLossPerKg,
        otherAllocated: r.costComposition.otherAllocatedPerKg,
      })),
    [analysis.rows]
  );

  const revVsProfitChartData = useMemo(
    () =>
      analysis.rows.map((r) => ({
        name: shortSweetLabel(r.productName),
        fullName: r.productName,
        revenue: revChartMode === 'total' ? r.netRevenueINR : r.sellingPricePerKg,
        contribution: revChartMode === 'total' ? r.totalContributionINR : r.contributionMarginPerKg,
        profit: revChartMode === 'total' ? r.totalRealizedProfitINR : r.realizedProfitPerKg,
      })),
    [analysis.rows, revChartMode]
  );

  const matrixChartData = useMemo(
    () =>
      analysis.rows.map((r) => ({
        ...r,
        shortName: shortSweetLabel(r.productName),
      })),
    [analysis.rows]
  );

  return (
    <div className="space-y-6">
      {/* Top Workspace Controls: Sub-tabs + Period Switcher + Branch Comparison Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Product performance views"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              { id: 'matrix', label: 'ABC-XYZ & Performance Matrix', icon: Grid2x2 },
              { id: 'composition', label: 'Cost Composition & Trends', icon: PieChart },
              { id: 'branches', label: 'Branch & Channel P&L', icon: Building2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={activeTab === t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                style={
                  activeTab === t.id
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Daily / Weekly / Monthly Period Switcher */}
          <div
            role="group"
            aria-label="Analysis comparison period"
            className="inline-flex items-center p-0.5 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            {(Object.keys(PERIOD_MULTIPLIERS) as AnalysisPeriod[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
                className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap"
                style={
                  period === p
                    ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                    : { color: 'var(--text-muted)' }
                }
              >
                {PERIOD_MULTIPLIERS[p].label}
              </button>
            ))}
          </div>

          {/* Branch Comparison Filter */}
          <div
            role="group"
            aria-label="Branch comparison filter"
            className="inline-flex items-center p-0.5 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
          >
            {(
              [
                { id: 'ALL', label: 'All Branches' },
                { id: 'MAIN', label: 'HQ-01' },
                { id: 'BRANCH_A', label: 'BR-A' },
                { id: 'BRANCH_B', label: 'BR-B' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={branchFilter === opt.id}
                onClick={() => setBranchFilter(opt.id)}
                className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap"
                style={
                  branchFilter === opt.id
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Headline Intelligence Strip: Unit Profit vs Total Profit + Capital Tied in Unsold Stock */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="matrics-surface rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Top Total Profit Earner ({PERIOD_MULTIPLIERS[period].label})
          </div>
          <div className="font-display font-bold text-base">
            {analysis.topTotalProfitProduct?.productName ?? '—'}
          </div>
          <div className="font-mono-num text-lg font-bold text-emerald-600 dark:text-emerald-400">
            {formatINR(analysis.topTotalProfitProduct?.totalRealizedProfitINR ?? 0)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {formatINR(analysis.topTotalProfitProduct?.realizedProfitPerKg ?? 0, 2)}/kg × {analysis.topTotalProfitProduct?.soldQtyKg ?? 0} kg sold
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Highest Profit per kg (Unit Margin)
          </div>
          <div className="font-display font-bold text-base">
            {analysis.topUnitProfitProduct?.productName ?? '—'}
          </div>
          <div className="font-mono-num text-lg font-bold" style={{ color: 'var(--accent-primary)' }}>
            {formatINR(analysis.topUnitProfitProduct?.realizedProfitPerKg ?? 0, 2)}/kg
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Total generated: {formatINR(analysis.topUnitProfitProduct?.totalRealizedProfitINR ?? 0)}
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Contribution Pool (Fixed Cost Cover)
          </div>
          <div className="font-mono-num text-2xl font-bold mt-1">
            {formatINR(analysis.totals.totalContributionINR)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            On {formatINR(analysis.totals.totalRevenueINR)} sales · {analysis.totals.totalSoldKg} kg
          </div>
        </div>

        <div className="matrics-surface rounded-xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
            Wastage &amp; Capital Tied in Unsold Stock
          </div>
          <div className="font-mono-num text-2xl font-bold text-red-600 dark:text-red-400 mt-1">
            {formatINR(analysis.totals.totalWastageLossINR)}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Unsold stock capital: <strong className="font-mono-num">{formatINR(analysis.totals.totalUnsoldCapitalINR)}</strong>
          </div>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: ABC-XYZ, REVENUE VS PROFIT CHART & 2x2 PERFORMANCE MATRIX
         ===================================================================== */}
      {activeTab === 'matrix' && (
        <div className="space-y-6">
          {/* Row 1: Chart A (Revenue vs Profit) + Chart C (2x2 Performance Matrix) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            {/* Chart A: Product Revenue vs Contribution vs Realized Profit */}
            <article className="xl:col-span-6 matrics-surface rounded-xl p-6 flex flex-col justify-between space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                    <BarChart3 className="w-4 h-4" />
                    <span>Chart A · Product Revenue vs. Profit</span>
                  </div>
                  <h3 className="font-display font-bold text-base mt-0.5">
                    {revChartMode === 'total'
                      ? 'Total Sales Revenue vs. Realized Profit Generated'
                      : 'Per-kg Selling Price vs. Contribution & Realized Profit'}
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Switch between total business profit (₹) and unit economics (₹/kg)
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Revenue vs profit basis"
                  className="inline-flex items-center p-0.5 rounded-lg border shrink-0"
                  style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    aria-pressed={revChartMode === 'total'}
                    onClick={() => setRevChartMode('total')}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold"
                    style={
                      revChartMode === 'total'
                        ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    Total (₹)
                  </button>
                  <button
                    type="button"
                    aria-pressed={revChartMode === 'per-kg'}
                    onClick={() => setRevChartMode('per-kg')}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold"
                    style={
                      revChartMode === 'per-kg'
                        ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    Per kg (₹/kg)
                  </button>
                </div>
              </div>

              <div className="h-[275px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={revVsProfitChartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tickFormatter={(v: number) =>
                        revChartMode === 'total' ? formatCompactINR(v) : `₹${v}`
                      }
                    />
                    <ReferenceLine y={0} stroke="var(--border-strong)" strokeDasharray="3 3" />
                    <Tooltip
                      formatter={(val, name) => [
                        revChartMode === 'total'
                          ? formatINR(Number(val ?? 0))
                          : `${formatINR(Number(val ?? 0), 2)}/kg`,
                        String(name ?? ''),
                      ]}
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Bar
                      dataKey="revenue"
                      name={revChartMode === 'total' ? 'Net Revenue (₹)' : 'Selling Price (₹/kg)'}
                      fill="#F6720E"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="contribution"
                      name={revChartMode === 'total' ? 'Contribution (₹)' : 'Contribution (₹/kg)'}
                      fill="#2563EB"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="profit"
                      name={revChartMode === 'total' ? 'Realized Profit (₹)' : 'Realized Profit (₹/kg)'}
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    >
                      {revVsProfitChartData.map((entry, idx) => (
                        <Cell
                          key={`p-${idx}`}
                          fill={entry.profit >= 0 ? '#10B981' : '#E11D48'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </article>

            {/* Chart C: 2x2 Product Performance Matrix (ScatterChart) */}
            <article className="xl:col-span-6 matrics-surface rounded-xl p-6 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  <Grid2x2 className="w-4 h-4" />
                  <span>Chart C · 2×2 Product Performance Matrix</span>
                </div>
                <h3 className="font-display font-bold text-base mt-0.5">
                  Sales Value vs. Realized Profit Margin (Sized by Volume)
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Separates Star Products, High-Volume Margin Traps, Potential Growth items, and Weak SKUs
                </p>
              </div>

              <div className="h-[245px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 12, right: 20, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis
                      type="number"
                      dataKey="netRevenueINR"
                      name="Sales Value"
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      tickFormatter={(v: number) => formatCompactINR(v)}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                    />
                    <YAxis
                      type="number"
                      dataKey="realizedProfitMarginPct"
                      name="Realized Margin %"
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      tickFormatter={(v: number) => `${v}%`}
                      width={46}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                    />
                    <ZAxis type="number" dataKey="soldQtyKg" range={[90, 360]} name="Sold kg" />
                    <ReferenceLine
                      x={analysis.revenueThresholdINR}
                      stroke="var(--border-strong)"
                      strokeDasharray="4 4"
                      label={{ value: 'Avg Sales', position: 'insideTopRight', fontSize: 10, fill: 'var(--text-muted)' }}
                    />
                    <ReferenceLine
                      y={analysis.marginThresholdPct}
                      stroke="#10B981"
                      strokeDasharray="4 4"
                      label={{ value: '20% Margin Target', position: 'insideTopLeft', fontSize: 10, fill: '#10B981' }}
                    />
                    <ReferenceLine y={0} stroke="#E11D48" strokeDasharray="2 2" />
                    <Tooltip content={<MatrixScatterTooltip />} />
                    <Scatter
                      data={matrixChartData}
                      isAnimationActive={false}
                      onClick={(pt) => {
                        const raw = pt as { payload?: { productId?: string }; productId?: string } | undefined;
                        const pid = raw?.payload?.productId ?? raw?.productId;
                        if (pid) {
                          setSelectedProductId(pid);
                        }
                      }}
                    >
                      {matrixChartData.map((row) => (
                        <Cell
                          key={row.productId}
                          fill={QUADRANT_META[row.quadrant].color}
                          stroke="#FFFFFF"
                          strokeWidth={2}
                          style={{ cursor: 'pointer' }}
                        />
                      ))}
                      <LabelList
                        dataKey="shortName"
                        position="top"
                        offset={10}
                        style={{ fontSize: 10, fontWeight: 600, fill: 'var(--text-secondary)' }}
                      />
                    </Scatter>
                  </ScatterChart>
                </ResponsiveContainer>
              </div>

              {/* 4 Quadrant Action Legend */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {(Object.keys(QUADRANT_META) as PerformanceQuadrant[]).map((q) => {
                  const meta = QUADRANT_META[q];
                  const count = analysis.rows.filter((r) => r.quadrant === q).length;
                  return (
                    <div
                      key={q}
                      className="px-2.5 py-2 rounded-lg border"
                      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}
                    >
                      <div className="font-bold flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
                          <span>{meta.label}</span>
                        </span>
                        <span className="font-mono-num">{count}</span>
                      </div>
                      <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }} title={meta.action}>
                        {meta.meaning}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          </div>

          {/* Combined ABC-XYZ + Contribution Margin + Unit vs Total Profit + Wastage Master Table */}
          <section className="matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display font-bold text-base">
                  Integrated Product Performance Intelligence Table (ABC · XYZ · Contribution · Wastage)
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Calculated strictly from actual sales, production batch costs, and stock wastage — showing BOTH profit per kg and total profit generated
                </p>
              </div>

              <div className="inline-flex items-center gap-1.5 text-xs">
                <span style={{ color: 'var(--text-muted)' }}>Rank by:</span>
                {(
                  [
                    { id: 'revenue', label: 'ABC Revenue' },
                    { id: 'totalProfit', label: 'Total Profit (₹)' },
                    { id: 'unitProfit', label: 'Profit / kg' },
                    { id: 'contribution', label: 'Contribution' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortBy(s.id)}
                    className="px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap"
                    style={
                      sortBy === s.id
                        ? { borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)', backgroundColor: 'var(--bg-surface-muted)' }
                        : { borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }
                    }
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Product &amp; ABC-XYZ</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Sales Value</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Freq / Sold</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Contrib. / kg</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Profit / kg</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Total Realized Profit</th>
                    <th className="py-3 px-2.5 font-semibold text-right">Wastage / Unsold</th>
                    <th className="py-3 px-4 font-semibold">Matrix Category &amp; Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {sortedTableRows.map((row) => {
                    const qMeta = QUADRANT_META[row.quadrant];
                    return (
                      <tr key={row.productId}>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedProductId(row.productId);
                                setActiveTab('composition');
                              }}
                              className="font-semibold text-sm hover:underline text-left"
                            >
                              {row.productName}
                            </button>
                            <span
                              className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded border"
                              style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-primary)' }}
                              title={`ABC Revenue Class ${row.abcClass} (${row.revenueSharePct}% share, ${row.cumulativeRevenuePct}% cum.) · XYZ Demand Consistency ${row.xyzClass} (CV ${row.demandCvPct}%)`}
                            >
                              {row.abcXyzCode}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {row.revenueSharePct}% rev share · Paper gross {row.paperGrossMarginPct}%
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num font-semibold whitespace-nowrap">
                          {formatINR(row.netRevenueINR)}
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                          <div className="font-semibold">{row.soldQtyKg} kg</div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {row.salesFrequencyLabel} · CV {row.demandCvPct}%
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                          <div className="font-semibold">{formatINR(row.contributionMarginPerKg, 0)}/kg</div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {row.contributionMarginPct}% CM
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                          <div
                            className={`font-bold ${
                              row.realizedProfitPerKg >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {formatINR(row.realizedProfitPerKg, 0)}/kg
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            Unit #{row.rankByUnitProfit}
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                          <div
                            className={`font-bold text-sm ${
                              row.totalRealizedProfitINR >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {formatINR(row.totalRealizedProfitINR)}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {row.realizedProfitMarginPct}% net · Total #{row.rankByTotalProfit}
                          </div>
                        </td>
                        <td className="py-3.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                          <div className={row.wastageLossINR > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                            {row.wastageLossINR > 0 ? `-${formatINR(row.wastageLossINR)}` : '₹0'}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            Unsold: {row.unsoldStockKg} kg
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold flex items-center gap-1.5" style={{ color: qMeta.color }}>
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: qMeta.color }} />
                            <span>{qMeta.label}</span>
                            {row.realizedProfitMarginPct < 5 && (
                              <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                            )}
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {row.suggestedAction}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
          TAB 2: CHART B (6-PART COST COMPOSITION) + CHART D (MONTHLY TRENDS)
         ===================================================================== */}
      {activeTab === 'composition' && (
        <div className="space-y-6">
          {/* Chart B: All-Product 6-Part Cost Composition */}
          <section className="matrics-surface rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  <Scale className="w-4 h-4" />
                  <span>Chart B · Full 6-Component Product Cost Composition (₹/kg)</span>
                </div>
                <h2 className="font-display font-bold text-lg mt-0.5">
                  Raw Materials · Labour · Fuel &amp; Electricity · Packaging · Production Loss · Allocated Overhead
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Incorporates actual production batch yield loss alongside recipe ingredients and conversion costs
                </p>
              </div>
              <div
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border self-start"
                style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
              >
                {state.products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProductId(p.id)}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap"
                    style={
                      product.id === p.id
                        ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Stacked Cost Composition BarChart across all products */}
              <div className="xl:col-span-7 h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={costCompositionChartData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 6 }}
                    barSize={44}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 600 }}
                      axisLine={{ stroke: 'var(--border-subtle)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={50}
                      tickFormatter={(v: number) => `₹${v}`}
                    />
                    <Tooltip
                      formatter={(val, name) => [`${formatINR(Number(val ?? 0), 2)}/kg`, String(name ?? '')]}
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Bar dataKey="rawMaterials" name="Raw Materials" stackId="c" fill="#F6720E" isAnimationActive={false} />
                    <Bar dataKey="labour" name="Labour" stackId="c" fill="#2563EB" isAnimationActive={false} />
                    <Bar dataKey="fuel" name="Fuel & Electricity" stackId="c" fill="#F59E0B" isAnimationActive={false} />
                    <Bar dataKey="packaging" name="Packaging" stackId="c" fill="#10B981" isAnimationActive={false} />
                    <Bar dataKey="productionLoss" name="Production Loss" stackId="c" fill="#E11D48" isAnimationActive={false} />
                    <Bar dataKey="otherAllocated" name="Other Allocated" stackId="c" fill="#8B5CF6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Selected Product Detailed Unit Cost & Contribution Card */}
              <div className="xl:col-span-5 space-y-4">
                <div className="p-4 rounded-xl border space-y-2.5 text-xs" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span className="font-display font-bold text-sm">{product.name} · Cost/kg Breakdown</span>
                    <span className="font-mono-num font-bold">MRP {formatINR(product.sellingPricePerKg)}/kg</span>
                  </div>
                  {[
                    { label: 'Raw Materials (BOM)', val: selectedPerfRow.costComposition.rawMaterialsPerKg, color: '#F6720E' },
                    { label: 'Halwai & Kitchen Labour', val: selectedPerfRow.costComposition.labourPerKg, color: '#2563EB' },
                    { label: 'Fuel, LPG & Electricity', val: selectedPerfRow.costComposition.fuelElectricityPerKg, color: '#F59E0B' },
                    { label: 'Packaging & Box', val: selectedPerfRow.costComposition.packagingPerKg, color: '#10B981' },
                    { label: 'Production Yield Loss', val: selectedPerfRow.costComposition.productionLossPerKg, color: '#E11D48' },
                    { label: 'Other Ingredients & Allocated Overhead', val: selectedPerfRow.costComposition.otherAllocatedPerKg, color: '#8B5CF6' },
                  ].map((item) => {
                    const share =
                      selectedPerfRow.costComposition.totalActualCostPerKg > 0
                        ? Math.round((item.val / selectedPerfRow.costComposition.totalActualCostPerKg) * 1000) / 10
                        : 0;
                    return (
                      <div key={item.label} className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color }} />
                          <span>{item.label}</span>
                        </span>
                        <span className="font-mono-num font-semibold">
                          {formatINR(item.val, 2)} <span style={{ color: 'var(--text-muted)' }}>({share}%)</span>
                        </span>
                      </div>
                    );
                  })}
                  <div className="pt-2 border-t flex items-center justify-between font-bold text-sm font-mono-num" style={{ borderColor: 'var(--border-subtle)' }}>
                    <span>Standard BOM Cost / Full All-In</span>
                    <span>
                      {formatINR(unitBreakdown.totalProductionCostPerKg)} / {formatINR(selectedPerfRow.costComposition.totalActualCostPerKg, 2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div style={{ color: 'var(--text-muted)' }}>Contribution Margin</div>
                    <div className="font-mono-num text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {formatINR(selectedPerfRow.contributionMarginPerKg, 2)}/kg
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {selectedPerfRow.contributionMarginPct}% of selling price
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div style={{ color: 'var(--text-muted)' }}>Actual Realized Margin</div>
                    <div
                      className={`font-mono-num text-lg font-bold mt-0.5 ${
                        selectedPerfRow.realizedProfitMarginPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {selectedPerfRow.realizedProfitMarginPct}%
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Paper BOM gross: {unitBreakdown.grossMarginPct}%
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Chart D: Per-Product Monthly Profitability, Raw Material Inflation & Seasonal Demand Trend */}
          <section className="matrics-surface rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  <TrendingUp className="w-4 h-4" />
                  <span>Chart D · Monthly Product Profitability &amp; Raw Material Cost Pressure</span>
                </div>
                <h3 className="font-display font-bold text-base mt-0.5">
                  {product.name} · 6-Month Margin Trend vs. Raw Material Cost Inflation (Jun–Nov Live)
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Reveals whether rising milk/khoya/ghee/cashew prices are compressing margins and how festival seasons lift demand
                </p>
              </div>
              <div className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                RM Cost Creep: <strong>{formatINR(monthlyProductTrend[0]?.rawMaterialCostPerKg ?? 0, 0)}</strong> →{' '}
                <strong style={{ color: 'var(--accent-primary)' }}>
                  {formatINR(monthlyProductTrend[5]?.rawMaterialCostPerKg ?? 0, 0)}/kg
                </strong>
              </div>
            </div>

            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyProductTrend} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                  <XAxis
                    dataKey="monthLabel"
                    tick={{ fill: 'var(--text-secondary)', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: 'var(--border-subtle)' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="inr"
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                    tickFormatter={(v: number) => formatCompactINR(v)}
                  />
                  <YAxis
                    yAxisId="pct"
                    orientation="right"
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <ReferenceLine yAxisId="pct" y={0} stroke="var(--border-strong)" strokeDasharray="3 3" />
                  <Tooltip content={<ProductTrendTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Line
                    yAxisId="inr"
                    type="monotone"
                    dataKey="revenueINR"
                    name="Monthly Revenue (₹)"
                    stroke="#F6720E"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#F6720E' }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="inr"
                    type="monotone"
                    dataKey="realizedProfitINR"
                    name="Realized Profit (₹)"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#10B981' }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="profitMarginPct"
                    name="Profit Margin %"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#2563EB' }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
          TAB 3: BRANCH-LEVEL P&L & SALES CHANNEL CONTRIBUTION
         ===================================================================== */}
      {activeTab === 'branches' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <Building2 className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display font-bold text-base">Branch-Level Profitability (Daily Live)</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Branch</th>
                    <th className="py-3 px-3 font-semibold text-right">Net Sales</th>
                    <th className="py-3 px-3 font-semibold text-right">Sold COGS</th>
                    <th className="py-3 px-3 font-semibold text-right">Wastage</th>
                    <th className="py-3 px-3 font-semibold text-right">Overhead</th>
                    <th className="py-3 px-4 font-semibold text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {profitability.branches.map((b) => (
                    <tr key={b.branchId}>
                      <td className="py-3 px-4 font-semibold">{b.branchName}</td>
                      <td className="py-3 px-3 font-mono-num text-right">{formatINR(b.revenueINR)}</td>
                      <td className="py-3 px-3 font-mono-num text-right">{formatINR(b.cogsINR)}</td>
                      <td className="py-3 px-3 font-mono-num text-right text-red-600 dark:text-red-400">
                        {formatINR(b.wastageAndTransitLossINR)}
                      </td>
                      <td className="py-3 px-3 font-mono-num text-right">{formatINR(b.branchOverheadINR)}</td>
                      <td
                        className={`py-3 px-4 font-mono-num text-right font-bold ${
                          b.netProfitINR >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatINR(b.netProfitINR)} ({b.netMarginPct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <Layers className="w-4.5 h-4.5" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display font-bold text-base">Sales Channel Contribution</h3>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {profitability.channels.map((c) => (
                <div key={c.channel} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">{c.label}</div>
                    <div className="text-xs font-mono-num mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {c.ordersCount} invoices · Disc &amp; Delivery {formatINR(c.discountsAndDeliveryINR)}
                    </div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="font-bold text-sm">{formatINR(c.netContributionINR)}</div>
                    <div className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                      {c.marginPct}% margin
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
