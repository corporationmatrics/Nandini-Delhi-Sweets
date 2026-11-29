import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Cpu,
  Loader2,
  Mic,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeMonthlyProfitabilityTrends,
  computeWasteByBranchData,
} from '../engine/intelligenceCharts';
import {
  computeCampaignROI,
  computeMultiLevelProfitability,
  computeProductionForecast,
  computeRawMaterialPurchasePlan,
  deriveFinishedGoodsByBatch,
  generateProactiveInsights,
} from '../engine/ledger';
import type { BusinessState, ForecastScenario, ModuleId } from '../engine/types';
import {
  parseVoiceMetricQuery,
  type VoiceMetricResult,
} from '../engine/voiceQueryEngine';
import { IntelligenceChartsDashboard } from './IntelligenceChartsDashboard';
import { VoiceCommandPanel } from './VoiceCommandPanel';

interface IntelligenceViewProps {
  state: BusinessState;
  scenario: ForecastScenario;
  onNavigate: (id: ModuleId) => void;
}

interface IntelligenceExchange {
  id: string;
  query: string;
  source: 'voice' | 'text';
  timestamp: string;
  metricCard: VoiceMetricResult | null;
  aiAnswer?: string;
  aiError?: string;
  aiPending: boolean;
}

function toneClass(tone?: 'positive' | 'warning' | 'negative' | 'neutral'): string {
  if (tone === 'positive') return 'text-emerald-600 dark:text-emerald-400';
  if (tone === 'negative') return 'text-red-600 dark:text-red-400';
  if (tone === 'warning') return 'text-amber-600 dark:text-amber-400';
  return '';
}

export function IntelligenceView({
  state,
  scenario,
  onNavigate,
}: IntelligenceViewProps) {
  const [exchanges, setExchanges] = useState<IntelligenceExchange[]>([]);
  const [loading, setLoading] = useState(false);

  const insights = useMemo(() => generateProactiveInsights(state), [state]);
  const wasteChartSeries = useMemo(() => computeWasteByBranchData(state), [state]);
  const profitabilityTrendSeries = useMemo(
    () => computeMonthlyProfitabilityTrends(state, 'ALL'),
    [state]
  );

  const liveSnapshot = useMemo(() => {
    const profitability = computeMultiLevelProfitability(state);
    const forecast = computeProductionForecast(state, scenario);
    const purchasePlan = computeRawMaterialPurchasePlan(state, scenario);
    const finishedLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate);
    const campaigns = state.campaigns.map((c) => ({
      name: c.name,
      channel: c.channel,
      spendINR: c.spendINR,
      revenueINR: c.revenueINR,
      ...computeCampaignROI(c),
    }));

    return {
      todayDate: state.todayDate,
      activeScenario: scenario,
      totals: profitability.totals,
      branchProfitability: profitability.branches,
      productProfitability: profitability.products,
      channelProfitability: profitability.channels,
      tomorrowProductionForecast: forecast,
      rawMaterialPurchasePlan: purchasePlan,
      recentProductionBatches: state.batches.map((b) => ({
        id: b.id,
        product: b.productName,
        expectedKg: b.expectedOutputKg,
        actualKg: b.actualOutputKg,
        cookingLossKg: b.cookingLossKg,
        handlingLossKg: b.handlingLossKg,
        unexplainedVarianceKg: b.unexplainedVarianceKg,
        actualCostPerKg: b.actualCostPerKg,
      })),
      finishedLotsAtRisk: finishedLots.filter((l) => l.freshness !== 'FRESH'),
      campaigns,
      proactiveAlerts: insights.map((i) => ({
        category: i.category,
        title: i.title,
        detail: i.detail,
      })),
    };
  }, [state, scenario, insights]);

  const handleMetricQuery = async (promptText: string, source: 'voice' | 'text') => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const exchangeId = `ex-${Date.now()}`;
    const now = new Date();
    const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    // 1. Instant grounded structured metric card computed directly from the central ledger
    const metricCard = parseVoiceMetricQuery(trimmed, state, scenario);

    const initialExchange: IntelligenceExchange = {
      id: exchangeId,
      query: trimmed,
      source,
      timestamp: ts,
      metricCard,
      aiPending: true,
    };

    setExchanges((prev) => [initialExchange, ...prev]);
    setLoading(true);

    // 2. Request deeper Gemini executive analysis from server-side /api/intelligence/ask
    try {
      const response = await fetch('/api/intelligence/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          businessSnapshot: liveSnapshot,
          languageHint: /[\u0900-\u097F]/.test(trimmed) ? 'Hindi (Devanagari)' : 'English',
        }),
      });
      const data = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || !data.answer) {
        throw new Error(data.error || `Request failed with status ${response.status}`);
      }
      setExchanges((prev) =>
        prev.map((ex) =>
          ex.id === exchangeId
            ? { ...ex, aiAnswer: data.answer, aiPending: false }
            : ex
        )
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to reach the AI advisor right now.';
      setExchanges((prev) =>
        prev.map((ex) =>
          ex.id === exchangeId
            ? { ...ex, aiError: msg, aiPending: false }
            : ex
        )
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Primary Above-the-Fold Recharts Dashboards: Waste by Branch (BarChart) & Monthly Profitability Trends (LineChart) */}
      <IntelligenceChartsDashboard
        state={state}
        onNavigate={onNavigate}
      />

      {/* Voice-to-Text Natural Language Metric Console */}
      <VoiceCommandPanel
        loadingQuery={loading}
        onSubmitQuery={handleMetricQuery}
      />

      {/* Main Split: Live Metric Answers Feed + Proactive Daily Business Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Primary: Voice & Natural-Language Query Results */}
        <section className="lg:col-span-7 matrics-surface rounded-xl flex flex-col overflow-hidden">
          <div
            className="p-5 border-b flex items-center justify-between gap-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
                <Cpu className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base">
                  Live Metric Query Results &amp; Executive Briefs
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Structured central-ledger KPIs paired with bilingual Gemini advisory reasoning
                </p>
              </div>
            </div>
            {exchanges.length > 0 && (
              <button
                type="button"
                onClick={() => setExchanges([])}
                className="text-xs font-medium flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border whitespace-nowrap"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Feed</span>
              </button>
            )}
          </div>

          <div className="p-5 space-y-5">
            {exchanges.length === 0 ? (
              <div
                className="rounded-xl p-8 text-center space-y-2"
                style={{ backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <div className="text-sm font-semibold">
                  Ready for spoken or typed business metric queries
                </div>
                <p className="text-xs max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Press <strong>Start Voice Query</strong> above or choose a sample question about{' '}
                  <strong>profitability</strong>, <strong>waste levels</strong>,{' '}
                  <strong>raw materials</strong>, or <strong>branch performance</strong> to inspect live ledger cards instantly.
                </p>
              </div>
            ) : (
              exchanges.map((ex) => (
                <article
                  key={ex.id}
                  className="rounded-xl p-5 space-y-4"
                  style={{
                    backgroundColor: 'var(--bg-surface-muted)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {/* Query Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        {ex.source === 'voice' && (
                          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--accent-primary)' }}>
                            <Mic className="w-3 h-3" />
                            <span>Voice Transcript</span>
                          </span>
                        )}
                        {ex.source === 'text' && <span>Natural Language Query</span>}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{ex.timestamp}</span>
                      </div>
                      <div className="font-display font-bold text-base leading-snug">
                        &ldquo;{ex.query}&rdquo;
                      </div>
                    </div>
                  </div>

                  {/* Instant Grounded Ledger Metric Card */}
                  {ex.metricCard && (
                    <div
                      className="rounded-xl p-4 space-y-4"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <div>
                          <div className="text-[11px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
                            {ex.metricCard.badge}
                          </div>
                          <div className="font-display font-bold text-sm mt-0.5">
                            {ex.metricCard.title}
                          </div>
                        </div>
                        <div className="sm:text-right">
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {ex.metricCard.headlineLabel}
                          </div>
                          <div className={`font-mono-num text-lg font-bold ${toneClass(ex.metricCard.headlineTone)}`}>
                            {ex.metricCard.headlineValue}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {ex.metricCard.summary}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {ex.metricCard.metrics.map((m) => (
                          <div
                            key={m.label}
                            className="p-3 rounded-lg"
                            style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                          >
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {m.label}
                            </div>
                            <div className={`font-mono-num text-sm font-bold mt-1 ${toneClass(m.tone)}`}>
                              {m.value}
                            </div>
                            {m.sub && (
                              <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                                {m.sub}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Inline Recharts Visual for Waste or Profitability Queries */}
                      {(ex.metricCard.intent === 'WASTE_LEVELS' ||
                        ex.metricCard.intent === 'BRANCH_COMPARISON') && (
                        <div className="h-[150px] w-full pt-1">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={wasteChartSeries} margin={{ top: 6, right: 8, left: 0, bottom: 2 }} barSize={32}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                              <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                              <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} width={44} tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`} />
                              <Tooltip />
                              <Bar dataKey="spoilageINR" name="Spoilage (₹)" stackId="w" fill="#E11D48" isAnimationActive={false} />
                              <Bar dataKey="transitLossINR" name="Transit (₹)" stackId="w" fill="#F6720E" isAnimationActive={false} />
                              <Bar dataKey="expiryRiskINR" name="Expiry Risk (₹)" stackId="w" fill="#F59E0B" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}

                      {ex.metricCard.intent === 'PROFITABILITY' && (
                        <div className="h-[150px] w-full pt-1">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={profitabilityTrendSeries} margin={{ top: 6, right: 8, left: 0, bottom: 2 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-subtle)" />
                              <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                              <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} width={44} tickFormatter={(v: number) => `${v}%`} />
                              <Tooltip />
                              <Line type="monotone" dataKey="netMarginPct" name="Net Margin %" stroke="#2563EB" strokeWidth={2.5} dot={{ r: 3.5, fill: '#2563EB' }} isAnimationActive={false} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => onNavigate(ex.metricCard!.targetModule)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          <span>{ex.metricCard.targetLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Server-Side Gemini AI Advisory Response */}
                  {ex.aiPending && (
                    <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent-primary)' }} />
                      <span>Fetching Gemini executive commentary...</span>
                    </div>
                  )}

                  {ex.aiAnswer && (
                    <div
                      className="rounded-lg p-3.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--text-muted)' }}>
                        Executive AI Narrative
                      </div>
                      {ex.aiAnswer}
                    </div>
                  )}

                  {ex.aiError && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2" style={{ color: 'var(--text-secondary)' }}>
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        <strong>AI narrative unavailable:</strong> {ex.aiError}
                      </span>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </section>

        {/* Right: Proactive Daily Business Intelligence Feed */}
        <section className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-4">
          <div>
            <h3 className="font-display font-bold text-lg">Proactive Daily Intelligence</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Continuous audit of recipes, batch yield, expiry risk &amp; branch profitability
            </p>
          </div>

          <div className="space-y-3">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="p-4 rounded-xl space-y-2"
                style={{
                  backgroundColor: 'var(--bg-surface-muted)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between text-xs">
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
                  <span className="font-mono-num font-bold">{ins.metricHighlight}</span>
                </div>
                <div className="text-sm font-semibold leading-snug">{ins.title}</div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {ins.detail}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate(ins.targetModule)}
                  className="inline-flex items-center gap-1 text-xs font-semibold pt-1"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <span>{ins.recommendedAction}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
