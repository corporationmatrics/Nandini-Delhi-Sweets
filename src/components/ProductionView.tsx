import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  Layers,
  PlusCircle,
  Printer,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  UserCheck,
} from 'lucide-react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeProductionForecast,
  formatINR,
  SCENARIO_MULTIPLIERS,
} from '../engine/ledger';
import {
  buildDefaultStageMeasurements,
  calculateBatchMassBalanceAndYield,
  calculateConsumptionVariance,
  computeRecipeControlStatistics,
  convertIngredientToKg,
  DEFAULT_CONTROL_THRESHOLDS,
  generateProductionManagementReports,
  scaleRecipeRequirements,
  type HistoricalYieldPoint,
} from '../engine/productionControl';
import { buildBatchLabelDocument } from '../engine/thermalPrinter';
import type {
  BatchControlLevel,
  BatchReviewStatus,
  BatchStageMeasurement,
  BusinessState,
  ForecastScenario,
  ProductionBatch,
} from '../engine/types';
import type { ThermalPrinterController } from '../hooks/useThermalPrinter';
import type { ThermalPrintRequest } from './ThermalPrinterModal';

interface ProductionViewProps {
  state: BusinessState;
  scenario: ForecastScenario;
  onChangeScenario: (s: ForecastScenario) => void;
  onRecordBatch: (params: {
    productId: string;
    headHalwai: string;
    shiftLabel?: 'MORNING' | 'AFTERNOON' | 'EVENING';
    equipmentId?: string;
    tareWeightKg?: number;
    scaleCalibrated?: boolean;
    expectedOutputKg: number;
    actualOutputKg: number;
    rejectedOutputKg?: number;
    reworkOutputKg?: number;
    cookingLossKg: number;
    handlingLossKg: number;
    reusableByProductKg: number;
    processDeviationNote?: string;
    stageMeasurements?: BatchStageMeasurement[];
    actualIngredients: Array<{
      rawMaterialId: string;
      actualQty: number;
      issuedQty?: number;
      returnedQty?: number;
      preProductionSpillQty?: number;
      materialLotId?: string;
    }>;
  }) => string;
  onReviewBatch: (
    batchId: string,
    reviewStatus: BatchReviewStatus,
    supervisorName: string,
    supervisorNote: string
  ) => void;
  printer: ThermalPrinterController;
  onOpenThermalPreview: (req: ThermalPrintRequest) => void;
}

type ProductionMode = 'capture' | 'control' | 'reports';

interface IngredientEntryState {
  issuedQty: number;
  returnedQty: number;
  preProductionSpillQty: number;
  materialLotId: string;
}

const CONTROL_BADGE_STYLES: Record<BatchControlLevel, { label: string; className: string }> = {
  GREEN: {
    label: 'Normal',
    className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  AMBER: {
    label: 'Investigate',
    className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  RED: {
    label: 'Critical',
    className: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  },
};

const EQUIPMENT_OPTIONS = [
  'Heavy Brass Kadhai #1',
  'Heavy Brass Kadhai #2',
  'Steam Jacketed Kettle #1',
  'Syrup Boiler Vat #1',
  'Boondi Fryer Line #1',
  'Flat Jalebi Tawa #1',
];

const DATA_TRUST_CONTROLS = [
  { title: 'Digital Weighing', detail: 'Consistent kg basis with liquid density factor' },
  { title: 'Tare Weight Logged', detail: 'Vessel weight subtracted before net entry' },
  { title: 'Material Lot IDs', detail: 'Every ingredient links to supplier batch' },
  { title: 'Master Recipe Lock', detail: 'Standard BOM protected from floor edits' },
  { title: 'Unique Batch IDs', detail: 'Distinct run tracking per shift & vessel' },
  { title: 'Supervisor Approval', detail: 'Variance alerts require sign-off & cause' },
  { title: 'Immutable History', detail: 'Standard vs actual stored separately' },
  { title: 'Scale Calibration', detail: 'Shift check confirmed before batch start' },
];

interface YieldTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: HistoricalYieldPoint }>;
}

function YieldControlTooltip({ active, payload }: YieldTooltipProps) {
  const pt = payload?.[0]?.payload;
  if (!active || !pt) return null;
  return (
    <div
      className="rounded-xl p-3 shadow-xl text-xs space-y-1.5 min-w-[205px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="font-mono-num font-bold flex items-center justify-between gap-3 border-b pb-1" style={{ borderColor: 'var(--border-subtle)' }}>
        <span>{pt.batchId}</span>
        <span>{pt.date}</span>
      </div>
      <div className="flex justify-between">
        <span style={{ color: 'var(--text-muted)' }}>Yield</span>
        <span className="font-mono-num font-bold">{pt.yieldPct}%</span>
      </div>
      <div className="flex justify-between">
        <span style={{ color: 'var(--text-muted)' }}>Good Output</span>
        <span className="font-mono-num">{pt.goodOutputKg} / {pt.inputKg} kg</span>
      </div>
      <div className="flex justify-between">
        <span style={{ color: 'var(--text-muted)' }}>Shift / Vessel</span>
        <span>{pt.shift} · {pt.equipment}</span>
      </div>
      <div className="flex justify-between">
        <span style={{ color: 'var(--text-muted)' }}>Operator</span>
        <span>{pt.operator}</span>
      </div>
    </div>
  );
}

export function ProductionView({
  state,
  scenario,
  onChangeScenario,
  onRecordBatch,
  onReviewBatch,
  printer,
  onOpenThermalPreview,
}: ProductionViewProps) {
  const [activeMode, setActiveMode] = useState<ProductionMode>('capture');

  // Employee Batch Capture state
  const [selectedProductId, setSelectedProductId] = useState<string>(
    state.products[0]?.id ?? 'prod-gulab-jamun'
  );
  const [shiftLabel, setShiftLabel] = useState<'MORNING' | 'AFTERNOON' | 'EVENING'>('MORNING');
  const [headHalwai, setHeadHalwai] = useState('Master Rameshwar Sahu');
  const [equipmentId, setEquipmentId] = useState('Heavy Brass Kadhai #2');
  const [expectedOutputKg, setExpectedOutputKg] = useState(50);
  const [actualOutputKg, setActualOutputKg] = useState(46.5);
  const [rejectedOutputKg, setRejectedOutputKg] = useState(0.5);
  const [reworkOutputKg, setReworkOutputKg] = useState(0.8);
  const [cookingLossKg, setCookingLossKg] = useState(1.4);
  const [handlingLossKg, setHandlingLossKg] = useState(0.5);
  const [tareWeightKg, setTareWeightKg] = useState(3.2);
  const [scaleCalibrated, setScaleCalibrated] = useState(true);
  const [processDeviationNote, setProcessDeviationNote] = useState('');
  const [trackStageMass, setTrackStageMass] = useState(false);
  const [stageOverride, setStageOverride] = useState<Record<number, number>>({});
  const [ingredientOverrides, setIngredientOverrides] = useState<
    Record<string, Partial<IngredientEntryState>>
  >({});
  const [createdBatchId, setCreatedBatchId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  // Manager Control & Supervisor Review modal state
  const [reviewingBatchId, setReviewingBatchId] = useState<string | null>(null);
  const [supervisorName, setSupervisorName] = useState('Rajeshwari Verma');
  const [supervisorNote, setSupervisorNote] = useState('');

  // Reports & Drift Analytics state
  const [chartProductId, setChartProductId] = useState<string>('prod-gulab-jamun');

  const forecast = useMemo(
    () => computeProductionForecast(state, scenario),
    [state, scenario]
  );

  const selectedRecipe = useMemo(
    () => state.recipes.find((r) => r.productId === selectedProductId) ?? state.recipes[0],
    [state.recipes, selectedProductId]
  );

  const scaledSheet = useMemo(
    () => scaleRecipeRequirements(selectedRecipe, expectedOutputKg, state.rawMaterials),
    [selectedRecipe, expectedOutputKg, state.rawMaterials]
  );

  // Merge scaled standard requirements with operator-edited Issued / Returned / Spill / Lot ID
  const ingredientLines = useMemo(() => {
    return scaledSheet.lines.map((line) => {
      const ov = ingredientOverrides[line.rawMaterialId];
      const issuedQty = ov?.issuedQty ?? line.scaledQty;
      const returnedQty = ov?.returnedQty ?? 0;
      const preProductionSpillQty = ov?.preProductionSpillQty ?? 0;
      const materialLotId = ov?.materialLotId ?? `LOT-${state.todayDate.replace(/-/g, '')}`;
      const variance = calculateConsumptionVariance({
        standardQty: line.scaledQty,
        issuedQty,
        returnedQty,
        preProductionSpillQty,
        allowedVariancePct: line.allowedVariancePct,
      });
      const actualMassKg = convertIngredientToKg(
        variance.actualConsumedQty,
        line.unit,
        line.rawMaterialId,
        line.densityKgPerLitre ?? undefined
      );
      return {
        ...line,
        issuedQty,
        returnedQty,
        preProductionSpillQty,
        materialLotId,
        variance,
        actualMassKg,
        actualCostINR: Math.round(variance.actualConsumedQty * line.unitCostINR * 100) / 100,
      };
    });
  }, [scaledSheet, ingredientOverrides, state.todayDate]);

  const stageMeasurements = useMemo(() => {
    const defaults = buildDefaultStageMeasurements(selectedRecipe, expectedOutputKg, headHalwai);
    return defaults.map((s, idx) => ({
      ...s,
      equipment: idx === 1 || idx === 2 ? equipmentId : s.equipment,
      measuredMassKg: stageOverride[idx] ?? s.measuredMassKg,
    }));
  }, [selectedRecipe, expectedOutputKg, headHalwai, equipmentId, stageOverride]);

  const liveMassBalance = useMemo(() => {
    const actualInputMassKg = ingredientLines.reduce((sum, l) => sum + l.actualMassKg, 0);
    return calculateBatchMassBalanceAndYield({
      standardInputMassKg: scaledSheet.totalStandardInputMassKg,
      actualInputMassKg,
      expectedOutputKg,
      goodOutputKg: actualOutputKg,
      rejectedOutputKg,
      reworkOutputKg,
      cookingLossKg,
      handlingLossKg,
      thresholds: selectedRecipe.controlThresholds ?? DEFAULT_CONTROL_THRESHOLDS,
    });
  }, [
    ingredientLines,
    scaledSheet.totalStandardInputMassKg,
    expectedOutputKg,
    actualOutputKg,
    rejectedOutputKg,
    reworkOutputKg,
    cookingLossKg,
    handlingLossKg,
    selectedRecipe.controlThresholds,
  ]);

  const projectedBatchCost = useMemo(() => {
    const ingredientCost = ingredientLines.reduce((s, l) => s + l.actualCostINR, 0);
    const conversionPerKg =
      selectedRecipe.labourCostPerKg +
      selectedRecipe.fuelElectricityPerKg +
      selectedRecipe.packagingCostPerKg +
      selectedRecipe.otherIngredientCostPerKg;
    const total = Math.round(ingredientCost + conversionPerKg * Math.max(0.5, actualOutputKg));
    const perKg = actualOutputKg > 0 ? Math.round((total / actualOutputKg) * 100) / 100 : 0;
    return { total, perKg };
  }, [ingredientLines, selectedRecipe, actualOutputKg]);

  const reports = useMemo(() => generateProductionManagementReports(state), [state]);

  const chartRecipe = useMemo(
    () => state.recipes.find((r) => r.productId === chartProductId) ?? state.recipes[0],
    [state.recipes, chartProductId]
  );

  const chartStats = useMemo(
    () => computeRecipeControlStatistics(state.batches, chartRecipe),
    [state.batches, chartRecipe]
  );

  const pendingReviewsCount = useMemo(
    () =>
      state.batches.filter(
        (b) => b.reviewStatus === 'PENDING_REVIEW' || b.reviewStatus === 'INVESTIGATION_OPEN'
      ).length,
    [state.batches]
  );

  const driftAlertsCount = useMemo(
    () => reports.recipeConsistency.filter((r) => r.driftDetected).length,
    [reports.recipeConsistency]
  );

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    setIngredientOverrides({});
    setStageOverride({});
    setCreatedBatchId(null);
    const rec = state.recipes.find((r) => r.productId === prodId);
    if (rec) {
      const target = Math.max(10, rec.standardBatchOutputKg);
      setExpectedOutputKg(target);
      const cook = Math.round((target * (rec.expectedCookingLossPct / 100)) * 10) / 10;
      setCookingLossKg(cook);
      setHandlingLossKg(Math.round(target * 0.01 * 10) / 10);
      setRejectedOutputKg(0);
      setReworkOutputKg(Math.round(target * 0.01 * 10) / 10);
      setActualOutputKg(Math.round((target - cook * 0.4) * 10) / 10);
      if (rec.processSteps?.[1]?.equipment) {
        setEquipmentId(rec.processSteps[1].equipment);
      }
    }
  };

  const applyForecastToLogger = (productId: string, suggestedKg: number) => {
    setSelectedProductId(productId);
    setIngredientOverrides({});
    setStageOverride({});
    setExpectedOutputKg(suggestedKg);
    const cook = Math.round(suggestedKg * 0.03 * 10) / 10;
    const handle = Math.round(suggestedKg * 0.012 * 10) / 10;
    setCookingLossKg(cook);
    setHandlingLossKg(handle);
    setRejectedOutputKg(0);
    setReworkOutputKg(Math.round(suggestedKg * 0.01 * 10) / 10);
    setActualOutputKg(Math.round((suggestedKg - cook - handle) * 10) / 10);
    setCreatedBatchId(null);
  };

  const updateIngredientField = (
    rawMaterialId: string,
    field: keyof IngredientEntryState,
    value: number | string
  ) => {
    setIngredientOverrides((prev) => ({
      ...prev,
      [rawMaterialId]: {
        ...prev[rawMaterialId],
        [field]: value,
      },
    }));
  };

  const handleLogBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (expectedOutputKg <= 0 || actualOutputKg <= 0) {
      setFormError('Planned and good saleable output must both be greater than zero.');
      return;
    }
    if (actualOutputKg > expectedOutputKg * 1.15) {
      setFormError('Good output cannot exceed 115% of standard BOM output without recipe review.');
      return;
    }
    setFormError('');
    const id = onRecordBatch({
      productId: selectedProductId,
      headHalwai,
      shiftLabel,
      equipmentId,
      tareWeightKg,
      scaleCalibrated,
      expectedOutputKg,
      actualOutputKg,
      rejectedOutputKg,
      reworkOutputKg,
      cookingLossKg,
      handlingLossKg,
      reusableByProductKg: reworkOutputKg,
      processDeviationNote,
      stageMeasurements: trackStageMass ? stageMeasurements : undefined,
      actualIngredients: ingredientLines.map((line) => ({
        rawMaterialId: line.rawMaterialId,
        actualQty: line.variance.actualConsumedQty,
        issuedQty: line.issuedQty,
        returnedQty: line.returnedQty,
        preProductionSpillQty: line.preProductionSpillQty,
        materialLotId: line.materialLotId,
      })),
    });
    setCreatedBatchId(id);
    setProcessDeviationNote('');
  };

  const openBatchLabel = (batch: ProductionBatch) => {
    const product = state.products.find((p) => p.id === batch.productId);
    onOpenThermalPreview({
      title: `Batch Sticker · ${batch.id}`,
      defaultPaperWidth: '50x30mm',
      buildForWidth: (w) =>
        buildBatchLabelDocument({
          batch,
          product,
          branchCode: 'HQ-01',
          settings: printer.settings,
          paperWidth: w,
        }),
    });
  };

  const createdBatchRecord = useMemo(
    () => (createdBatchId ? state.batches.find((b) => b.id === createdBatchId) ?? null : null),
    [createdBatchId, state.batches]
  );

  const reviewingBatch = useMemo(
    () => (reviewingBatchId ? state.batches.find((b) => b.id === reviewingBatchId) ?? null : null),
    [reviewingBatchId, state.batches]
  );

  const getBatchControlLevel = (b: ProductionBatch): BatchControlLevel => {
    const rec = state.recipes.find((r) => r.productId === b.productId);
    const thresholds = rec?.controlThresholds ?? DEFAULT_CONTROL_THRESHOLDS;
    const yieldPct = b.expectedOutputKg > 0 ? (b.actualOutputKg / b.expectedOutputKg) * 100 : 100;
    const drop = Math.max(0, 100 - yieldPct);
    const unexpPct = b.expectedOutputKg > 0 ? (b.unexplainedVarianceKg / b.expectedOutputKg) * 100 : 0;
    if (drop > thresholds.investigationYieldTolerancePct || unexpPct > 3.0) return 'RED';
    if (drop > thresholds.normalYieldTolerancePct || (b.rejectedOutputKg ?? 0) > 0) return 'AMBER';
    return 'GREEN';
  };

  return (
    <div className="space-y-6">
      {/* Dual-Interface Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Production control workspace mode"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          <button
            role="tab"
            aria-selected={activeMode === 'capture'}
            type="button"
            onClick={() => setActiveMode('capture')}
            className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            style={
              activeMode === 'capture'
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <Factory className="w-3.5 h-3.5" />
            <span>Employee Batch Capture</span>
          </button>

          <button
            role="tab"
            aria-selected={activeMode === 'control'}
            type="button"
            onClick={() => setActiveMode('control')}
            className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            style={
              activeMode === 'control'
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Manager Control &amp; Approvals</span>
            {pendingReviewsCount > 0 && (
              <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                {pendingReviewsCount}
              </span>
            )}
          </button>

          <button
            role="tab"
            aria-selected={activeMode === 'reports'}
            type="button"
            onClick={() => setActiveMode('reports')}
            className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            style={
              activeMode === 'reports'
                ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Reports &amp; Drift Analytics</span>
            {driftAlertsCount > 0 && (
              <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-700 dark:text-red-300">
                {driftAlertsCount} drift
              </span>
            )}
          </button>
        </div>

        <div className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
          Active Standard Recipes: <strong>{state.recipes.length}</strong> · Logged Batches: <strong>{state.batches.length}</strong>
        </div>
      </div>

      {/* =====================================================================
          MODE 1: EMPLOYEE / HALWAI BATCH CAPTURE + LIVE MASS BALANCE
         ===================================================================== */}
      {activeMode === 'capture' && (
        <div className="space-y-6">
          {/* Compact Demand-Driven Tomorrow's Production Planner */}
          <section className="matrics-surface rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Demand-Driven Production Planner</span>
                </div>
                <h2 className="font-display font-bold text-base mt-0.5">
                  Tomorrow&apos;s Recommended Manufacturing Schedule
                </h2>
              </div>

              <div
                role="group"
                aria-label="Demand forecast scenario"
                className="flex flex-wrap items-center gap-1 p-1 rounded-lg border self-start"
                style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
              >
                {(Object.keys(SCENARIO_MULTIPLIERS) as ForecastScenario[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onChangeScenario(key)}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                    style={
                      scenario === key
                        ? { backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {SCENARIO_MULTIPLIERS[key].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-2.5 pr-4 font-semibold">Product</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Yesterday</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Scenario Demand</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Pending Bulk</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Fresh Stock</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Suggested Batch</th>
                    <th className="py-2.5 pl-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {forecast.map((row) => (
                    <tr key={row.productId}>
                      <td className="py-2.5 pr-4 font-semibold">{row.productName}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.yesterdaySalesKg} kg</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.weightedDemandKg} kg</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        {row.pendingBulkKg > 0 ? `${row.pendingBulkKg} kg` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.freshClosingStockKg} kg</td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                        {row.suggestedProductionKg} kg
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => applyForecastToLogger(row.productId, row.suggestedProductionKg)}
                          className="px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          Load Batch
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Guided Production Batch Capture + Live Accounting Mass Balance */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleLogBatch} className="xl:col-span-7 matrics-surface rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
                    <Factory className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-base">
                      Guided Batch Capture ({selectedRecipe.version})
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Records actual issued − returned − spill, separates good / rejected / rework, never overwrites standard BOM
                    </p>
                  </div>
                </div>
              </div>

              {createdBatchId && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      Batch <strong className="font-mono-num">{createdBatchId}</strong> committed to Central Ledger &amp; routed to Supervisor Audit.
                    </span>
                  </div>
                  {createdBatchRecord && (
                    <button
                      type="button"
                      onClick={() => openBatchLabel(createdBatchRecord)}
                      className="px-2.5 py-1 rounded border text-xs font-semibold inline-flex items-center gap-1"
                      style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print 50×30mm Sticker</span>
                    </button>
                  )}
                </div>
              )}

              {formError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
                  {formError}
                </div>
              )}

              {/* Step 1: Run Identity & Digital Scale Trust Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label htmlFor="batch-product" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Sweet Product
                  </label>
                  <select
                    id="batch-product"
                    value={selectedProductId}
                    onChange={(e) => handleSelectProduct(e.target.value)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-semibold"
                  >
                    {state.products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-shift" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Production Shift
                  </label>
                  <select
                    id="batch-shift"
                    value={shiftLabel}
                    onChange={(e) =>
                      setShiftLabel(e.target.value as 'MORNING' | 'AFTERNOON' | 'EVENING')
                    }
                    className="matrics-input w-full rounded-lg px-2.5 py-2"
                  >
                    <option value="MORNING">Morning Shift</option>
                    <option value="AFTERNOON">Afternoon Shift</option>
                    <option value="EVENING">Evening Shift</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="batch-expected" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Planned Batch Output (kg)
                  </label>
                  <input
                    id="batch-expected"
                    type="number"
                    step="1"
                    min="1"
                    value={expectedOutputKg}
                    onChange={(e) => {
                      setExpectedOutputKg(Math.max(1, Number(e.target.value) || 1));
                      setIngredientOverrides({});
                    }}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num font-bold"
                  />
                </div>

                <div>
                  <label htmlFor="batch-halwai" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Head Halwai / Operator
                  </label>
                  <input
                    id="batch-halwai"
                    type="text"
                    value={headHalwai}
                    onChange={(e) => setHeadHalwai(e.target.value)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2"
                  />
                </div>

                <div>
                  <label htmlFor="batch-equipment" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Vessel / Equipment
                  </label>
                  <select
                    id="batch-equipment"
                    value={equipmentId}
                    onChange={(e) => setEquipmentId(e.target.value)}
                    className="matrics-input w-full rounded-lg px-2.5 py-2"
                  >
                    {EQUIPMENT_OPTIONS.map((eq) => (
                      <option key={eq} value={eq}>{eq}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="batch-tare" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                      Tare (kg)
                    </label>
                    <input
                      id="batch-tare"
                      type="number"
                      step="0.1"
                      min="0"
                      value={tareWeightKg}
                      onChange={(e) => setTareWeightKg(Math.max(0, Number(e.target.value) || 0))}
                      className="matrics-input w-full rounded-lg px-2 py-2 font-mono-num"
                    />
                  </div>
                  <div className="flex flex-col justify-end pb-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-medium">
                      <input
                        type="checkbox"
                        checked={scaleCalibrated}
                        onChange={(e) => setScaleCalibrated(e.target.checked)}
                        className="rounded accent-orange-500"
                      />
                      <span>Scale OK</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Step 2: Material Issue, Returns & Pre-Production Spill Table */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                    <span>Material Issue Sheet (Actual = Issued − Returned − Spill)</span>
                  </div>
                  <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    Scale factor: {scaledSheet.scalingFactor}x
                  </span>
                </div>

                <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-subtle)' }}>
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b" style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                        <th className="py-2 px-2.5 font-semibold">Ingredient</th>
                        <th className="py-2 px-2 font-semibold text-right">Std</th>
                        <th className="py-2 px-2 font-semibold text-right">Issued</th>
                        <th className="py-2 px-2 font-semibold text-right">Ret.</th>
                        <th className="py-2 px-2 font-semibold text-right">Spill</th>
                        <th className="py-2 px-2 font-semibold text-right">Actual</th>
                        <th className="py-2 px-2 font-semibold text-right">Var %</th>
                        <th className="py-2 px-2.5 font-semibold">Lot ID</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {ingredientLines.map((line) => (
                        <tr key={line.rawMaterialId}>
                          <td className="py-2 px-2 font-semibold whitespace-nowrap">
                            {line.name}
                            <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                              ({line.unit})
                            </span>
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono-num" style={{ color: 'var(--text-muted)' }}>
                            {line.scaledQty}
                          </td>
                          <td className="py-2 px-1 text-right">
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              aria-label={`${line.name} issued quantity`}
                              value={line.issuedQty}
                              onChange={(e) =>
                                updateIngredientField(
                                  line.rawMaterialId,
                                  'issuedQty',
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="matrics-input w-14 rounded px-1 py-1 text-right font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-1 text-right">
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              aria-label={`${line.name} returned quantity`}
                              value={line.returnedQty}
                              onChange={(e) =>
                                updateIngredientField(
                                  line.rawMaterialId,
                                  'returnedQty',
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="matrics-input w-12 rounded px-1 py-1 text-right font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-1 text-right">
                            <input
                              type="number"
                              step="0.05"
                              min="0"
                              aria-label={`${line.name} pre-production spill`}
                              value={line.preProductionSpillQty}
                              onChange={(e) =>
                                updateIngredientField(
                                  line.rawMaterialId,
                                  'preProductionSpillQty',
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="matrics-input w-12 rounded px-1 py-1 text-right font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-1.5 text-right font-mono-num font-bold">
                            {line.variance.actualConsumedQty}
                          </td>
                          <td
                            className={`py-2 px-1.5 text-right font-mono-num font-bold whitespace-nowrap ${
                              line.variance.status === 'RED'
                                ? 'text-red-600 dark:text-red-400'
                                : line.variance.status === 'AMBER'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                            title={line.variance.note}
                          >
                            {line.variance.variancePct > 0
                              ? `+${line.variance.variancePct}%`
                              : `${line.variance.variancePct}%`}
                          </td>
                          <td className="py-2 px-1.5">
                            <input
                              type="text"
                              aria-label={`${line.name} material lot ID`}
                              value={line.materialLotId}
                              onChange={(e) =>
                                updateIngredientField(
                                  line.rawMaterialId,
                                  'materialLotId',
                                  e.target.value
                                )
                              }
                              className="matrics-input w-[96px] rounded px-1.5 py-1 font-mono-num text-[10px]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Optional Intermediate Stage Mass Checkpoints */}
              <div className="rounded-lg border p-3.5 space-y-2.5" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                <label className="flex items-center justify-between cursor-pointer text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                    <span>Optional Intermediate Stage Mass Tracking (Isolate Exact Loss Stage)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={trackStageMass}
                    onChange={(e) => setTrackStageMass(e.target.checked)}
                    className="accent-orange-500"
                  />
                </label>

                {trackStageMass && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {stageMeasurements.map((st, idx) => (
                      <div
                        key={st.stage}
                        className="p-2.5 rounded-lg border flex items-center justify-between gap-2 text-xs"
                        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{st.stage}</div>
                          <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                            Std: {st.expectedMassKg} kg
                          </div>
                        </div>
                        <input
                          type="number"
                          step="0.2"
                          aria-label={`${st.stage} measured mass kg`}
                          value={st.measuredMassKg}
                          onChange={(e) =>
                            setStageOverride((prev) => ({
                              ...prev,
                              [idx]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="matrics-input w-20 rounded px-2 py-1 text-right font-mono-num text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Step 3: Separated Output Categories & Process Losses */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end text-xs">
                <div>
                  <label htmlFor="batch-good" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Good Saleable (kg)
                  </label>
                  <input
                    id="batch-good"
                    type="number"
                    step="0.2"
                    value={actualOutputKg}
                    onChange={(e) => setActualOutputKg(Math.max(0, Number(e.target.value) || 0))}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num font-bold"
                  />
                </div>
                <div>
                  <label htmlFor="batch-rejected" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Rejected (kg)
                  </label>
                  <input
                    id="batch-rejected"
                    type="number"
                    step="0.1"
                    value={rejectedOutputKg}
                    onChange={(e) => setRejectedOutputKg(Math.max(0, Number(e.target.value) || 0))}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="batch-rework" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Rework / Recov. (kg)
                  </label>
                  <input
                    id="batch-rework"
                    type="number"
                    step="0.1"
                    value={reworkOutputKg}
                    onChange={(e) => setReworkOutputKg(Math.max(0, Number(e.target.value) || 0))}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="batch-cooking-loss" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Cooking Loss (kg)
                  </label>
                  <input
                    id="batch-cooking-loss"
                    type="number"
                    step="0.1"
                    value={cookingLossKg}
                    onChange={(e) => setCookingLossKg(Math.max(0, Number(e.target.value) || 0))}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="batch-handling-loss" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Handling Loss (kg)
                  </label>
                  <input
                    id="batch-handling-loss"
                    type="number"
                    step="0.1"
                    value={handlingLossKg}
                    onChange={(e) => setHandlingLossKg(Math.max(0, Number(e.target.value) || 0))}
                    className="matrics-input w-full rounded-lg px-2.5 py-2 font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="batch-dev-note" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Process Observation / Deviation Note (optional for Normal; recommended for Amber/Red)
                </label>
                <input
                  id="batch-dev-note"
                  type="text"
                  placeholder="e.g., Khoya moisture slightly higher today; extended simmering by 6 mins"
                  value={processDeviationNote}
                  onChange={(e) => setProcessDeviationNote(e.target.value)}
                  className="matrics-input w-full rounded-lg px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl text-xs font-semibold matrics-accent-btn flex items-center justify-center gap-2"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Commit Production Batch to Central Ledger</span>
              </button>
            </form>

            {/* Right: Live Accounting Mass Balance & 3-Tier Control Card */}
            <div className="xl:col-span-5 matrics-surface rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base">Live Mass Balance &amp; Yield Control</h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Input = Good + Rejected + Rework + Measured Losses + Unexplained
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wide ${
                    CONTROL_BADGE_STYLES[liveMassBalance.controlLevel].className
                  }`}
                >
                  {CONTROL_BADGE_STYLES[liveMassBalance.controlLevel].label}
                </span>
              </div>

              {/* Dual Yield KPIs */}
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Good Yield</div>
                  <div className="font-mono-num font-bold text-lg mt-0.5 text-emerald-600 dark:text-emerald-400">
                    {liveMassBalance.goodProductYieldPct}%
                  </div>
                  <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    vs Std {liveMassBalance.expectedStandardYieldPct}%
                  </div>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Total Yield</div>
                  <div className="font-mono-num font-bold text-lg mt-0.5">
                    {liveMassBalance.totalProductYieldPct}%
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Incl. rejected
                  </div>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Input Var.</div>
                  <div
                    className={`font-mono-num font-bold text-lg mt-0.5 ${
                      Math.abs(liveMassBalance.consumptionVariancePct) > 3
                        ? 'text-red-600 dark:text-red-400'
                        : ''
                    }`}
                  >
                    {liveMassBalance.consumptionVariancePct > 0
                      ? `+${liveMassBalance.consumptionVariancePct}%`
                      : `${liveMassBalance.consumptionVariancePct}%`}
                  </div>
                  <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                    {liveMassBalance.actualInputMassKg} / {liveMassBalance.standardInputMassKg} kg
                  </div>
                </div>
              </div>

              {/* Stacked Accounting Mass Balance Bar */}
              <div className="space-y-2">
                {(() => {
                  const base = Math.max(
                    1,
                    liveMassBalance.actualInputMassKg,
                    expectedOutputKg
                  );
                  return (
                    <div className="h-4 w-full rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div
                        style={{ width: `${Math.min(100, (liveMassBalance.goodOutputKg / base) * 100)}%` }}
                        className="bg-emerald-600 h-full"
                        title={`Good saleable: ${liveMassBalance.goodOutputKg} kg`}
                      />
                      <div
                        style={{ width: `${Math.min(100, (liveMassBalance.rejectedOutputKg / base) * 100)}%` }}
                        className="bg-rose-400 h-full"
                        title={`Rejected: ${liveMassBalance.rejectedOutputKg} kg`}
                      />
                      <div
                        style={{ width: `${Math.min(100, (liveMassBalance.reworkOutputKg / base) * 100)}%` }}
                        className="bg-sky-500 h-full"
                        title={`Rework (tracked separately): ${liveMassBalance.reworkOutputKg} kg`}
                      />
                      <div
                        style={{ width: `${Math.min(100, (liveMassBalance.measuredLossesKg / base) * 100)}%` }}
                        className="bg-amber-500 h-full"
                        title={`Measured cooking + handling loss: ${liveMassBalance.measuredLossesKg} kg`}
                      />
                      <div
                        style={{ width: `${Math.min(100, (liveMassBalance.unexplainedDifferenceKg / base) * 100)}%` }}
                        className="bg-red-600 h-full"
                        title={`Unexplained difference: ${liveMassBalance.unexplainedDifferenceKg} kg`}
                      />
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs pt-1">
                  <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Good Saleable</div>
                    <div className="font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                      {liveMassBalance.goodOutputKg} kg
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Rejected</div>
                    <div className="font-mono-num font-bold text-rose-600 dark:text-rose-400">
                      {liveMassBalance.rejectedOutputKg} kg
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Rework (Sep.)</div>
                    <div className="font-mono-num font-bold text-sky-600 dark:text-sky-400">
                      {liveMassBalance.reworkOutputKg} kg
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Measured Loss</div>
                    <div className="font-mono-num font-bold text-amber-600 dark:text-amber-400">
                      {liveMassBalance.measuredLossesKg} kg
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg col-span-2" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Unexplained Difference</div>
                    <div
                      className={`font-mono-num font-bold ${
                        liveMassBalance.unexplainedDifferenceKg > 0.5
                          ? 'text-red-600 dark:text-red-400'
                          : ''
                      }`}
                    >
                      {liveMassBalance.unexplainedDifferenceKg} kg
                    </div>
                  </div>
                </div>
              </div>

              {/* Automated Control Callout */}
              <div
                className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                  CONTROL_BADGE_STYLES[liveMassBalance.controlLevel].className
                }`}
              >
                {liveMassBalance.controlLevel === 'GREEN' ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold">
                    {liveMassBalance.controlLevel === 'GREEN'
                      ? 'Green Band — Repeatable Standard Met'
                      : liveMassBalance.controlLevel === 'AMBER'
                      ? 'Amber Band — Supervisor Review Triggered'
                      : 'Red Band — Critical Variance Audit Required'}
                  </div>
                  <p className="mt-0.5 opacity-90">{liveMassBalance.controlReason}</p>
                </div>
              </div>

              {/* Projected Batch Cost */}
              <div className="pt-3 border-t flex items-center justify-between text-xs font-mono-num" style={{ borderColor: 'var(--border-subtle)' }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  Projected Batch Cost: <strong>{formatINR(projectedBatchCost.total)}</strong>
                </span>
                <span className="font-bold text-sm" style={{ color: 'var(--accent-primary)' }}>
                  {formatINR(projectedBatchCost.perKg, 2)}/kg
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
          MODE 2: MANAGER CONTROL & SUPERVISOR APPROVALS
         ===================================================================== */}
      {activeMode === 'control' && (
        <div className="space-y-6">
          {/* 8-Point Data Trustworthiness Controls Bar */}
          <section className="matrics-surface rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                <h2 className="font-display font-bold text-base">
                  Data Trustworthiness &amp; Floor Control Guardrails
                </h2>
              </div>
              <span className="text-xs font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
                8 / 8 Controls Enforced
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {DATA_TRUST_CONTROLS.map((ctrl) => (
                <div
                  key={ctrl.title}
                  className="p-3 rounded-lg border"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span>{ctrl.title}</span>
                  </div>
                  <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    {ctrl.detail}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Supervisor Batch Audit & Approval Register */}
          <section className="matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display font-bold text-base">
                  Production Batch Traceability &amp; Supervisor Approval Queue
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Every batch links to its immutable recipe version, shift, equipment, and material lots
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Batch / Shift</th>
                    <th className="py-3 px-3 font-semibold">Sweet &amp; Ver.</th>
                    <th className="py-3 px-3 font-semibold">Halwai &amp; Vessel</th>
                    <th className="py-3 px-3 font-semibold text-right">Good / Rej / Rework</th>
                    <th className="py-3 px-3 font-semibold text-right">Unexplained</th>
                    <th className="py-3 px-3 font-semibold text-right">Cost / kg</th>
                    <th className="py-3 px-3 font-semibold">Control Band</th>
                    <th className="py-3 px-3 font-semibold">Review Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {state.batches.map((b) => {
                    const level = getBatchControlLevel(b);
                    const reviewStatus = b.reviewStatus ?? 'APPROVED';
                    return (
                      <tr key={b.id}>
                        <td className="py-3.5 px-4">
                          <div className="font-mono-num font-bold" style={{ color: 'var(--accent-primary)' }}>
                            {b.id}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {b.mfgDate} · {b.shiftLabel ?? 'MORNING'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold">{b.productName}</div>
                          <div className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                            Recipe {b.recipeVersion ?? 'v1.0'} · Exp {b.expiryDate}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-medium">{b.headHalwai}</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {b.equipmentId ?? 'Heavy Brass Kadhai #1'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                          <div className="font-bold">{b.actualOutputKg} / {b.expectedOutputKg} kg</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            Rej {b.rejectedOutputKg ?? 0} · Rew {b.reworkOutputKg ?? b.reusableByProductKg} kg
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num">
                          <span className={b.unexplainedVarianceKg > 1 ? 'text-red-600 dark:text-red-400 font-bold' : ''}>
                            {b.unexplainedVarianceKg} kg
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                          <div className="font-semibold">{formatINR(b.actualCostPerKg, 2)}</div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            Std {formatINR(b.standardCostPerKg, 2)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${CONTROL_BADGE_STYLES[level].className}`}
                          >
                            {CONTROL_BADGE_STYLES[level].label}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-semibold text-[11px]">
                            {reviewStatus === 'APPROVED' && (
                              <span className="text-emerald-600 dark:text-emerald-400">Approved</span>
                            )}
                            {reviewStatus === 'PENDING_REVIEW' && (
                              <span className="text-amber-600 dark:text-amber-400">Pending Review</span>
                            )}
                            {reviewStatus === 'INVESTIGATION_OPEN' && (
                              <span className="text-red-600 dark:text-red-400">Investigation Open</span>
                            )}
                          </div>
                          {b.supervisorNote && (
                            <div className="text-[10px] max-w-[180px] truncate" style={{ color: 'var(--text-muted)' }} title={b.supervisorNote}>
                              {b.supervisorNote}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingBatchId(b.id);
                                setSupervisorNote(b.supervisorNote ?? b.processDeviationNote ?? '');
                              }}
                              className="px-2.5 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1"
                              style={{ borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }}
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Review</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Print shelf-life label for ${b.id}`}
                              onClick={() => openBatchLabel(b)}
                              className="px-2 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1"
                              style={{ borderColor: 'var(--border-strong)' }}
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Inline Supervisor Sign-off Panel */}
          {reviewingBatch && (
            <section
              className="matrics-surface rounded-xl p-5 border-2 space-y-4"
              style={{ borderColor: 'var(--accent-primary)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display font-bold text-base">
                    Supervisor Audit Sign-Off · {reviewingBatch.id} ({reviewingBatch.productName})
                  </h4>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Good: {reviewingBatch.actualOutputKg} kg · Expected: {reviewingBatch.expectedOutputKg} kg · Unexplained: {reviewingBatch.unexplainedVarianceKg} kg
                    {reviewingBatch.processDeviationNote ? ` · Operator note: "${reviewingBatch.processDeviationNote}"` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewingBatchId(null)}
                  className="text-xs font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                <div className="md:col-span-3">
                  <label htmlFor="sup-name" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Supervisor Name
                  </label>
                  <input
                    id="sup-name"
                    type="text"
                    value={supervisorName}
                    onChange={(e) => setSupervisorName(e.target.value)}
                    className="matrics-input w-full rounded-lg px-3 py-2"
                  />
                </div>
                <div className="md:col-span-9">
                  <label htmlFor="sup-note" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Root-Cause Findings &amp; Corrective Action
                  </label>
                  <input
                    id="sup-note"
                    type="text"
                    placeholder="e.g., Verified khoya lot moisture at 34%; recalibrated Kadhai #2 burner before next shift"
                    value={supervisorNote}
                    onChange={(e) => setSupervisorNote(e.target.value)}
                    className="matrics-input w-full rounded-lg px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onReviewBatch(reviewingBatch.id, 'APPROVED', supervisorName, supervisorNote || 'Verified and approved by supervisor');
                    setReviewingBatchId(null);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  Approve Batch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReviewBatch(
                      reviewingBatch.id,
                      'INVESTIGATION_OPEN',
                      supervisorName,
                      supervisorNote || 'Escalated for khoya quality & weighing audit'
                    );
                    setReviewingBatchId(null);
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700"
                >
                  Flag Open Investigation
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* =====================================================================
          MODE 3: STATISTICAL CONTROL, DRIFT ANALYTICS & 4 MANAGEMENT REPORTS
         ===================================================================== */}
      {activeMode === 'reports' && (
        <div className="space-y-6">
          {/* Statistical Yield Control & Gradual Deterioration Chart */}
          <section className="matrics-surface rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  <Activity className="w-4 h-4" />
                  <span>Statistical Process Control &amp; Gradual Drift Monitor</span>
                </div>
                <h2 className="font-display font-bold text-lg mt-0.5">
                  Multi-Day Production Yield Control Chart
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Detects subtle 0.5%–1% progressive deterioration across consecutive runs before it quietly erodes monthly profit
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {state.products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setChartProductId(p.id)}
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap"
                    style={
                      chartProductId === p.id
                        ? { borderColor: 'var(--accent-primary)', backgroundColor: 'var(--accent-primary)', color: '#FFFFFF' }
                        : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }
                    }
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Drift Alert Banner */}
            {chartStats.driftDetected && chartStats.driftMessage && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs flex items-start gap-2.5 text-red-700 dark:text-red-300">
                <TrendingDown className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Gradual Yield Deterioration Drift Alert</div>
                  <p className="mt-0.5">{chartStats.driftMessage}</p>
                </div>
              </div>
            )}

            {/* Statistical KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div style={{ color: 'var(--text-muted)' }}>Avg Yield</div>
                <div className="font-mono-num font-bold text-lg mt-0.5">{chartStats.averageYieldPct}%</div>
              </div>
              <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div style={{ color: 'var(--text-muted)' }}>Median Yield</div>
                <div className="font-mono-num font-bold text-lg mt-0.5">{chartStats.medianYieldPct}%</div>
              </div>
              <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div style={{ color: 'var(--text-muted)' }}>Min / Max Range</div>
                <div className="font-mono-num font-bold text-lg mt-0.5">
                  {chartStats.minYieldPct}%–{chartStats.maxYieldPct}%
                </div>
              </div>
              <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div style={{ color: 'var(--text-muted)' }}>Std Deviation (σ)</div>
                <div className="font-mono-num font-bold text-lg mt-0.5">{chartStats.stdDevPct}%</div>
              </div>
              <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                <div style={{ color: 'var(--text-muted)' }}>Consistency Score</div>
                <div className="font-mono-num font-bold text-lg mt-0.5" style={{ color: 'var(--accent-primary)' }}>
                  {chartStats.consistencyScorePct}/100
                </div>
              </div>
            </div>

            {/* Recharts Control Chart */}
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartStats.series} margin={{ top: 12, right: 24, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                    axisLine={{ stroke: 'var(--border-subtle)' }}
                  />
                  <YAxis
                    domain={[86, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                    axisLine={{ stroke: 'var(--border-subtle)' }}
                  />
                  <Tooltip content={<YieldControlTooltip />} />
                  <ReferenceLine
                    y={100 - (chartRecipe.controlThresholds?.normalYieldTolerancePct ?? 1.5)}
                    stroke="#10B981"
                    strokeDasharray="4 4"
                    label={{ value: 'Normal Limit', position: 'insideTopRight', fontSize: 10, fill: '#10B981' }}
                  />
                  <ReferenceLine
                    y={100 - (chartRecipe.controlThresholds?.investigationYieldTolerancePct ?? 3.5)}
                    stroke="#F59E0B"
                    strokeDasharray="4 4"
                    label={{ value: 'Investigate', position: 'insideTopRight', fontSize: 10, fill: '#F59E0B' }}
                  />
                  <ReferenceLine
                    y={91.5}
                    stroke="#EF4444"
                    strokeDasharray="4 4"
                    label={{ value: 'Critical', position: 'insideBottomRight', fontSize: 10, fill: '#EF4444' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="yieldPct"
                    name="Batch Yield %"
                    stroke="#F6720E"
                    strokeWidth={2.5}
                    isAnimationActive={false}
                    dot={{ r: 4.5, fill: '#F6720E', strokeWidth: 2, stroke: '#FFFFFF' }}
                    activeDot={{ r: 6 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* 4 Primary Management Reports Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Report A: Daily Production Report */}
            <section className="matrics-surface rounded-xl overflow-hidden">
              <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="font-display font-bold text-sm">A. Daily Production Report</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Planned vs good output, rejected, rework, and unexplained variance by product
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="py-2.5 px-4 font-semibold">Product</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Planned</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Good</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Unexp.</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Yield</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {reports.dailyProduction.map((row) => (
                      <tr key={row.productId}>
                        <td className="py-2.5 px-4 font-semibold">{row.productName}</td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num">{row.plannedOutputKg} kg</td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num font-bold">{row.goodOutputKg} kg</td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num text-red-600 dark:text-red-400">
                          {row.unexplainedKg} kg
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-bold">
                          <span className={`px-2 py-0.5 rounded border text-[11px] ${CONTROL_BADGE_STYLES[row.controlLevel].className}`}>
                            {row.yieldPct}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Report B: Ingredient Consumption Report */}
            <section className="matrics-surface rounded-xl overflow-hidden">
              <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="font-display font-bold text-sm">B. Ingredient Consumption Variance Report</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Ranked by absolute deviation from standard BOM (flags both excess and under-dosing)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="py-2.5 px-4 font-semibold">Ingredient</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Standard</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Actual</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Var %</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Cost Impact</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {reports.ingredientConsumption.map((row) => (
                      <tr key={row.rawMaterialId}>
                        <td className="py-2.5 px-4 font-semibold">{row.name}</td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num">
                          {row.standardTotal} {row.unit}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num font-bold">
                          {row.actualTotal} {row.unit}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 text-right font-mono-num font-bold ${
                            row.status === 'RED'
                              ? 'text-red-600 dark:text-red-400'
                              : row.status === 'AMBER'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {row.variancePct > 0 ? `+${row.variancePct}%` : `${row.variancePct}%`}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          {row.varianceCostINR >= 0 ? `+${formatINR(row.varianceCostINR)}` : formatINR(row.varianceCostINR)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Report C: Recipe Consistency Report */}
            <section className="matrics-surface rounded-xl overflow-hidden">
              <div className="p-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <h3 className="font-display font-bold text-sm">C. Recipe Consistency Report</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Statistical repeatability across batches (σ deviation, range &amp; drift alerts)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                      <th className="py-2.5 px-4 font-semibold">Recipe</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Avg / Med</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Std Dev (σ)</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Score</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Trend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {reports.recipeConsistency.map((row) => (
                      <tr key={row.productId}>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold">{row.productName}</div>
                          <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                            {row.recipeVersion} · {row.sampleCount} runs
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num">
                          {row.averageYieldPct}% / {row.medianYieldPct}%
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num">{row.stdDevPct}%</td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num font-bold">
                          {row.consistencyScorePct}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {row.driftDetected ? (
                            <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                              Drift ({row.driftSlopePctPerBatch}%/run)
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Stable
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Report D: Production Efficiency & Root-Cause Attribution */}
            <section className="matrics-surface rounded-xl p-4 space-y-4">
              <div>
                <h3 className="font-display font-bold text-sm">D. Efficiency &amp; Root-Cause Attribution</h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Identifies operator consistency, vessel/equipment yield differences, and rising unit cost pressure
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <div className="font-semibold text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    By Head Halwai / Operator
                  </div>
                  <div className="space-y-1.5">
                    {reports.efficiencyAndRootCause.operators.map((op) => (
                      <div
                        key={op.operator}
                        className="p-2.5 rounded-lg flex items-center justify-between gap-2"
                        style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{op.operator}</div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {op.batchesCount} batch(es) · Unexp {op.unexplainedKg} kg
                          </div>
                        </div>
                        <span className="font-mono-num font-bold shrink-0">{op.avgYieldPct}%</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-semibold text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    By Vessel / Equipment
                  </div>
                  <div className="space-y-1.5">
                    {reports.efficiencyAndRootCause.equipment.map((eq) => (
                      <div
                        key={eq.equipment}
                        className="p-2.5 rounded-lg flex items-center justify-between gap-2"
                        style={{ backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{eq.equipment}</div>
                          <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {eq.batchesCount} run(s) · Unexp {eq.unexplainedKg} kg
                          </div>
                        </div>
                        <span className="font-mono-num font-bold shrink-0">{eq.avgYieldPct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {reports.efficiencyAndRootCause.risingCostProducts.length > 0 && (
                <div className="pt-2 border-t space-y-1.5 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold text-[11px] uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    Rising Unit Cost Alerts (Actual &gt; Standard BOM Cost)
                  </div>
                  {reports.efficiencyAndRootCause.risingCostProducts.slice(0, 3).map((rc, i) => (
                    <div key={`${rc.productName}-${i}`} className="flex items-center justify-between font-mono-num">
                      <span className="font-sans font-semibold">{rc.productName}</span>
                      <span>
                        {formatINR(rc.standardCostPerKg, 2)} → <strong>{formatINR(rc.actualCostPerKg, 2)}/kg</strong>{' '}
                        <span className="text-red-600 dark:text-red-400 font-bold">(+{rc.costIncreasePct}%)</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
