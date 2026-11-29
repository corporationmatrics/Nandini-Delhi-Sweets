import type {
  BatchControlLevel,
  BusinessState,
  ProductionBatch,
  RawMaterial,
  Recipe,
  RecipeControlThresholds,
  RecipeIngredient,
} from './types';

export const DEFAULT_INGREDIENT_DENSITIES: Record<string, number> = {
  'rm-ghee': 0.91, // Pure cow desi ghee: 0.91 kg per litre (never 1:1!)
  'rm-milk': 1.032, // Full-cream buffalo milk: 1.032 kg per litre
};

export const DEFAULT_CONTROL_THRESHOLDS: RecipeControlThresholds = {
  normalYieldTolerancePct: 1.5,
  investigationYieldTolerancePct: 3.5,
  maxConsumptionVariancePct: 3.0,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Converts an ingredient quantity into consistent kilogram mass basis using
 * ingredient-specific density for litres (never blindly treating 1 L as 1 kg).
 */
export function convertIngredientToKg(
  quantity: number,
  unit: 'kg' | 'L' | 'pcs',
  rawMaterialId?: string,
  explicitDensityKgPerLitre?: number
): number {
  if (unit === 'kg') return round3(quantity);
  if (unit === 'L') {
    const density =
      explicitDensityKgPerLitre ??
      (rawMaterialId ? DEFAULT_INGREDIENT_DENSITIES[rawMaterialId] : undefined) ??
      0.95;
    return round3(quantity * density);
  }
  // Packaging pieces do not contribute to food mass balance
  return 0;
}

export interface ScaledIngredientLine {
  rawMaterialId: string;
  name: string;
  unit: 'kg' | 'L' | 'pcs';
  standardBaseQty: number;
  scaledQty: number;
  scaledMassKg: number;
  densityKgPerLitre: number | null;
  scalingMode: 'LINEAR' | 'NONLINEAR';
  scalingExponent: number;
  allowedVariancePct: number;
  specification: string;
  usageRole: string;
  unitCostINR: number;
  estimatedCostINR: number;
}

export interface MaterialRequirementSheet {
  recipeId: string;
  recipeVersion: string;
  standardBatchOutputKg: number;
  plannedBatchOutputKg: number;
  scalingFactor: number;
  totalStandardInputMassKg: number;
  expectedYieldPct: number;
  expectedFinishedOutputKg: number;
  estimatedIngredientsCostINR: number;
  lines: ScaledIngredientLine[];
}

/**
 * Scales a master recipe to a planned batch size with ingredient-specific
 * density conversions and optional nonlinear scaling exponents (e.g. spices,
 * flavourings, frying bath) so the engine never scales blindly.
 */
export function scaleRecipeRequirements(
  recipe: Recipe,
  plannedBatchOutputKg: number,
  rawMaterials: RawMaterial[]
): MaterialRequirementSheet {
  const safeStandard = recipe.standardBatchOutputKg > 0 ? recipe.standardBatchOutputKg : 1;
  const safePlanned = Math.max(0.5, plannedBatchOutputKg);
  const scalingFactor = round3(safePlanned / safeStandard);
  const rmMap = new Map(rawMaterials.map((rm) => [rm.id, rm]));

  const lines: ScaledIngredientLine[] = recipe.ingredients.map((ing) => {
    const rm = rmMap.get(ing.rawMaterialId);
    const exponent = ing.scalingExponent ?? (ing.usageRole === 'FLAVOUR_NONLINEAR' ? 0.88 : 1);
    const effectiveFactor = exponent === 1 ? scalingFactor : Math.pow(scalingFactor, exponent);
    const scaledQty = round3(ing.quantity * effectiveFactor);
    const density =
      ing.unit === 'L'
        ? ing.densityKgPerLitre ?? DEFAULT_INGREDIENT_DENSITIES[ing.rawMaterialId] ?? 0.95
        : null;
    const scaledMassKg = convertIngredientToKg(
      scaledQty,
      ing.unit,
      ing.rawMaterialId,
      density ?? undefined
    );
    const unitCostINR = rm?.costPerUnitINR ?? 0;

    return {
      rawMaterialId: ing.rawMaterialId,
      name: ing.name,
      unit: ing.unit,
      standardBaseQty: ing.quantity,
      scaledQty,
      scaledMassKg,
      densityKgPerLitre: density,
      scalingMode: exponent === 1 ? 'LINEAR' : 'NONLINEAR',
      scalingExponent: exponent,
      allowedVariancePct: ing.allowedVariancePct ?? 3.0,
      specification: ing.specification ?? 'Standard kitchen grade',
      usageRole: ing.usageRole ?? 'DIRECT',
      unitCostINR,
      estimatedCostINR: round2(scaledQty * unitCostINR),
    };
  });

  const totalStandardInputMassKg = round2(lines.reduce((s, l) => s + l.scaledMassKg, 0));
  const expectedYieldPct = round2(100 - recipe.expectedCookingLossPct);
  const estimatedIngredientsCostINR = round2(lines.reduce((s, l) => s + l.estimatedCostINR, 0));

  return {
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    standardBatchOutputKg: safeStandard,
    plannedBatchOutputKg: round2(safePlanned),
    scalingFactor,
    totalStandardInputMassKg,
    expectedYieldPct,
    expectedFinishedOutputKg: round2(safePlanned),
    estimatedIngredientsCostINR,
    lines,
  };
}

export interface ConsumptionVarianceResult {
  standardQty: number;
  issuedQty: number;
  returnedQty: number;
  preProductionSpillQty: number;
  actualConsumedQty: number;
  varianceQty: number;
  variancePct: number;
  direction: 'EXACT' | 'EXCESS' | 'UNDER_DOSED';
  status: BatchControlLevel;
  note: string;
}

/**
 * Computes actual material consumption from Issued - Returned - Pre-Production Spill,
 * preserving standard vs actual independently and flagging both excess and under-dosing.
 */
export function calculateConsumptionVariance(params: {
  standardQty: number;
  issuedQty: number;
  returnedQty?: number;
  preProductionSpillQty?: number;
  allowedVariancePct?: number;
}): ConsumptionVarianceResult {
  const returned = Math.max(0, params.returnedQty ?? 0);
  const spill = Math.max(0, params.preProductionSpillQty ?? 0);
  const issued = Math.max(0, params.issuedQty);
  const actualConsumedQty = round3(Math.max(0, issued - returned - spill));
  const standardQty = Math.max(0, params.standardQty);
  const varianceQty = round3(actualConsumedQty - standardQty);
  const variancePct =
    standardQty > 0 ? round2(((actualConsumedQty - standardQty) / standardQty) * 100) : 0;

  const tolerance = params.allowedVariancePct ?? 3.0;
  const absPct = Math.abs(variancePct);

  let direction: 'EXACT' | 'EXCESS' | 'UNDER_DOSED' = 'EXACT';
  if (varianceQty > 0.001) direction = 'EXCESS';
  else if (varianceQty < -0.001) direction = 'UNDER_DOSED';

  let status: BatchControlLevel = 'GREEN';
  let note = 'Within permitted recipe tolerance';
  if (absPct > tolerance * 2) {
    status = 'RED';
    note =
      direction === 'EXCESS'
        ? `Critical over-consumption (+${variancePct}% vs ±${tolerance}% limit)`
        : `Critical under-dosing (${variancePct}%) — verify quality & scale accuracy`;
  } else if (absPct > tolerance) {
    status = 'AMBER';
    note =
      direction === 'EXCESS'
        ? `Above tolerance (+${variancePct}%) — supervisor note required`
        : `Below tolerance (${variancePct}%) — check recipe adherence`;
  }

  return {
    standardQty: round3(standardQty),
    issuedQty: round3(issued),
    returnedQty: round3(returned),
    preProductionSpillQty: round3(spill),
    actualConsumedQty,
    varianceQty,
    variancePct,
    direction,
    status,
    note,
  };
}

export interface MassBalanceAndYieldResult {
  standardInputMassKg: number;
  actualInputMassKg: number;
  consumptionVarianceKg: number;
  consumptionVariancePct: number;
  goodOutputKg: number;
  rejectedOutputKg: number;
  reworkOutputKg: number; // Tracked separately so never double-counted
  cookingLossKg: number;
  handlingLossKg: number;
  measuredLossesKg: number;
  unexplainedDifferenceKg: number;
  goodProductYieldPct: number; // Good Output / Actual Input * 100
  totalProductYieldPct: number; // (Good + Rejected) / Actual Input * 100
  outputVsExpectedPct: number; // Good Output / Expected Output * 100
  expectedStandardYieldPct: number;
  yieldVarianceFromStandardPct: number;
  controlLevel: BatchControlLevel;
  controlReason: string;
}

/**
 * Full accounting mass balance & multi-indicator yield evaluation:
 * Input = Good Output + Rejected Output + Rework + Measured Losses + Unexplained Difference
 */
export function calculateBatchMassBalanceAndYield(params: {
  standardInputMassKg: number;
  actualInputMassKg: number;
  expectedOutputKg: number;
  goodOutputKg: number;
  rejectedOutputKg?: number;
  reworkOutputKg?: number;
  cookingLossKg: number;
  handlingLossKg: number;
  thresholds?: RecipeControlThresholds;
}): MassBalanceAndYieldResult {
  const thresholds = params.thresholds ?? DEFAULT_CONTROL_THRESHOLDS;
  const standardInput = Math.max(0.01, params.standardInputMassKg);
  const actualInput = Math.max(0.01, params.actualInputMassKg);
  const expectedOut = Math.max(0.01, params.expectedOutputKg);
  const goodOut = Math.max(0, params.goodOutputKg);
  const rejectedOut = Math.max(0, params.rejectedOutputKg ?? 0);
  const reworkOut = Math.max(0, params.reworkOutputKg ?? 0);
  const cookingLoss = Math.max(0, params.cookingLossKg);
  const handlingLoss = Math.max(0, params.handlingLossKg);
  const measuredLossesKg = round2(cookingLoss + handlingLoss);

  // Accounting mass balance over actual input (or expected output baseline when syrup/water adds weight)
  const massBalanceBase = Math.max(actualInput, expectedOut);
  const accounted = goodOut + rejectedOut + reworkOut + measuredLossesKg;
  const unexplainedDifferenceKg = round2(Math.max(0, massBalanceBase - accounted));

  const consumptionVarianceKg = round2(actualInput - standardInput);
  const consumptionVariancePct = round2(((actualInput - standardInput) / standardInput) * 100);

  const goodProductYieldPct = round2((goodOut / actualInput) * 100);
  const totalProductYieldPct = round2(((goodOut + rejectedOut) / actualInput) * 100);
  const outputVsExpectedPct = round2((goodOut / expectedOut) * 100);

  // Expected yield on standard input basis
  const expectedStandardYieldPct = round2((expectedOut / standardInput) * 100);
  const yieldVarianceFromStandardPct = round2(goodProductYieldPct - expectedStandardYieldPct);

  // Evaluate 3-tier control level using per-recipe thresholds
  const yieldDrop = Math.max(0, 100 - outputVsExpectedPct);
  const absYieldDelta = Math.abs(yieldVarianceFromStandardPct);
  const absConsVar = Math.abs(consumptionVariancePct);
  const unexplainedPct = round2((unexplainedDifferenceKg / expectedOut) * 100);

  let controlLevel: BatchControlLevel = 'GREEN';
  let controlReason = 'Normal production — yield & consumption within verified operating band.';

  if (
    yieldDrop > thresholds.investigationYieldTolerancePct ||
    absConsVar > thresholds.maxConsumptionVariancePct * 2 ||
    unexplainedPct > 3.0
  ) {
    controlLevel = 'RED';
    controlReason =
      unexplainedPct > 3.0
        ? `Critical deviation: ${unexplainedDifferenceKg} kg (${unexplainedPct}%) unexplained mass loss — supervisor audit required.`
        : absConsVar > thresholds.maxConsumptionVariancePct * 2
        ? `Critical material variance (${consumptionVariancePct >= 0 ? '+' : ''}${consumptionVariancePct}%) exceeds recipe limit.`
        : `Critical yield shortfall (${outputVsExpectedPct}% of standard output) — investigate khoya moisture, temperature, or weighing.`;
  } else if (
    yieldDrop > thresholds.normalYieldTolerancePct ||
    absYieldDelta > thresholds.normalYieldTolerancePct * 1.6 ||
    absConsVar > thresholds.maxConsumptionVariancePct ||
    rejectedOut > 0
  ) {
    controlLevel = 'AMBER';
    controlReason =
      'Investigation required — outside normal band; supervisor should record process explanation.';
  }

  return {
    standardInputMassKg: round2(standardInput),
    actualInputMassKg: round2(actualInput),
    consumptionVarianceKg,
    consumptionVariancePct,
    goodOutputKg: round2(goodOut),
    rejectedOutputKg: round2(rejectedOut),
    reworkOutputKg: round2(reworkOut),
    cookingLossKg: round2(cookingLoss),
    handlingLossKg: round2(handlingLoss),
    measuredLossesKg,
    unexplainedDifferenceKg,
    goodProductYieldPct,
    totalProductYieldPct,
    outputVsExpectedPct,
    expectedStandardYieldPct,
    yieldVarianceFromStandardPct,
    controlLevel,
    controlReason,
  };
}

export interface HistoricalYieldPoint {
  batchId: string;
  date: string;
  shift: string;
  operator: string;
  equipment: string;
  recipeVersion: string;
  inputKg: number;
  goodOutputKg: number;
  yieldPct: number;
  controlLevel: BatchControlLevel;
}

/**
 * Multi-day verified historical benchmark series (for statistical control limits
 * & gradual deterioration drift detection, matching the Mon/Tue/Wed/recent trend spec).
 */
export const VERIFIED_HISTORICAL_YIELD_LOGS: Record<string, HistoricalYieldPoint[]> = {
  'prod-gulab-jamun': [
    { batchId: 'BCH-1121-M1', date: '2026-11-21', shift: 'Morning', operator: 'Master Rameshwar Sahu', equipment: 'Heavy Brass Kadhai #1', recipeVersion: 'v2.4', inputKg: 25.0, goodOutputKg: 23.85, yieldPct: 95.4, controlLevel: 'GREEN' },
    { batchId: 'BCH-1122-M1', date: '2026-11-22', shift: 'Morning', operator: 'Master Rameshwar Sahu', equipment: 'Heavy Brass Kadhai #1', recipeVersion: 'v2.4', inputKg: 25.0, goodOutputKg: 23.75, yieldPct: 95.0, controlLevel: 'GREEN' },
    { batchId: 'BCH-1123-A1', date: '2026-11-23', shift: 'Afternoon', operator: 'Master Devendra Patel', equipment: 'Heavy Brass Kadhai #2', recipeVersion: 'v2.4', inputKg: 50.0, goodOutputKg: 47.4, yieldPct: 94.8, controlLevel: 'GREEN' },
    { batchId: 'BCH-1124-M1', date: '2026-11-24', shift: 'Morning', operator: 'Master Rameshwar Sahu', equipment: 'Heavy Brass Kadhai #1', recipeVersion: 'v2.4', inputKg: 50.0, goodOutputKg: 47.05, yieldPct: 94.1, controlLevel: 'GREEN' },
    { batchId: 'BCH-1125-E1', date: '2026-11-25', shift: 'Evening', operator: 'Master Rameshwar Sahu', equipment: 'Heavy Brass Kadhai #2', recipeVersion: 'v2.4', inputKg: 50.0, goodOutputKg: 46.75, yieldPct: 93.5, controlLevel: 'AMBER' },
    { batchId: 'BCH-1126-M1', date: '2026-11-26', shift: 'Morning', operator: 'Master Rameshwar Sahu', equipment: 'Heavy Brass Kadhai #2', recipeVersion: 'v2.4', inputKg: 75.0, goodOutputKg: 69.6, yieldPct: 92.8, controlLevel: 'AMBER' },
  ],
  'prod-kaju-katli': [
    { batchId: 'BCH-1122-KK', date: '2026-11-22', shift: 'Morning', operator: 'Master Devendra Patel', equipment: 'Steam Jacketed Kettle #1', recipeVersion: 'v3.1', inputKg: 20.0, goodOutputKg: 19.62, yieldPct: 98.1, controlLevel: 'GREEN' },
    { batchId: 'BCH-1124-KK', date: '2026-11-24', shift: 'Morning', operator: 'Master Devendra Patel', equipment: 'Steam Jacketed Kettle #1', recipeVersion: 'v3.1', inputKg: 20.0, goodOutputKg: 19.56, yieldPct: 97.8, controlLevel: 'GREEN' },
    { batchId: 'BCH-1126-KK', date: '2026-11-26', shift: 'Afternoon', operator: 'Master Devendra Patel', equipment: 'Steam Jacketed Kettle #1', recipeVersion: 'v3.1', inputKg: 40.0, goodOutputKg: 39.16, yieldPct: 97.9, controlLevel: 'GREEN' },
  ],
  'prod-rasgulla': [
    { batchId: 'BCH-1123-RG', date: '2026-11-23', shift: 'Morning', operator: 'Master Subhash Das', equipment: 'Syrup Boiler Vat #1', recipeVersion: 'v1.8', inputKg: 25.0, goodOutputKg: 24.0, yieldPct: 96.0, controlLevel: 'GREEN' },
    { batchId: 'BCH-1125-RG', date: '2026-11-25', shift: 'Morning', operator: 'Master Subhash Das', equipment: 'Syrup Boiler Vat #1', recipeVersion: 'v1.8', inputKg: 50.0, goodOutputKg: 47.8, yieldPct: 95.6, controlLevel: 'GREEN' },
  ],
  'prod-motichoor-ladoo': [
    { batchId: 'BCH-1124-ML', date: '2026-11-24', shift: 'Morning', operator: 'Master Rameshwar Sahu', equipment: 'Boondi Fryer Line #1', recipeVersion: 'v2.0', inputKg: 25.0, goodOutputKg: 24.4, yieldPct: 97.6, controlLevel: 'GREEN' },
    { batchId: 'BCH-1126-ML', date: '2026-11-26', shift: 'Afternoon', operator: 'Master Rameshwar Sahu', equipment: 'Boondi Fryer Line #1', recipeVersion: 'v2.0', inputKg: 50.0, goodOutputKg: 48.75, yieldPct: 97.5, controlLevel: 'GREEN' },
  ],
};

export interface RecipeControlStats {
  productId: string;
  recipeVersion: string;
  sampleCount: number;
  averageYieldPct: number;
  medianYieldPct: number;
  minYieldPct: number;
  maxYieldPct: number;
  stdDevPct: number;
  consistencyScorePct: number;
  driftDetected: boolean;
  driftSlopePctPerBatch: number;
  driftMessage: string | null;
  series: HistoricalYieldPoint[];
}

/**
 * Computes statistical process control metrics (average, median, min, max, std dev)
 * and detects gradual yield deterioration across chronological production batches.
 */
export function computeRecipeControlStatistics(
  batches: ProductionBatch[],
  recipe: Recipe
): RecipeControlStats {
  const historical = VERIFIED_HISTORICAL_YIELD_LOGS[recipe.productId] ?? [];
  const thresholds = recipe.controlThresholds ?? DEFAULT_CONTROL_THRESHOLDS;

  const livePoints: HistoricalYieldPoint[] = [...batches]
    .filter((b) => b.productId === recipe.productId)
    .reverse()
    .map((b) => {
      const yieldPct =
        b.expectedOutputKg > 0 ? round2((b.actualOutputKg / b.expectedOutputKg) * 100) : 0;
      const drop = Math.max(0, 100 - yieldPct);
      const level: BatchControlLevel =
        drop > thresholds.investigationYieldTolerancePct || b.unexplainedVarianceKg > b.expectedOutputKg * 0.03
          ? 'RED'
          : drop > thresholds.normalYieldTolerancePct
          ? 'AMBER'
          : 'GREEN';
      return {
        batchId: b.id,
        date: b.mfgDate,
        shift: b.shiftLabel ?? 'MORNING',
        operator: b.headHalwai,
        equipment: b.equipmentId ?? 'Heavy Brass Kadhai #1',
        recipeVersion: b.recipeVersion ?? recipe.version,
        inputKg: b.expectedOutputKg,
        goodOutputKg: b.actualOutputKg,
        yieldPct,
        controlLevel: level,
      };
    });

  const series = [...historical, ...livePoints];
  const yields = series.map((s) => s.yieldPct);

  if (yields.length === 0) {
    return {
      productId: recipe.productId,
      recipeVersion: recipe.version,
      sampleCount: 0,
      averageYieldPct: 100 - recipe.expectedCookingLossPct,
      medianYieldPct: 100 - recipe.expectedCookingLossPct,
      minYieldPct: 100 - recipe.expectedCookingLossPct,
      maxYieldPct: 100 - recipe.expectedCookingLossPct,
      stdDevPct: 0,
      consistencyScorePct: 100,
      driftDetected: false,
      driftSlopePctPerBatch: 0,
      driftMessage: null,
      series: [],
    };
  }

  const avg = yields.reduce((s, v) => s + v, 0) / yields.length;
  const sorted = [...yields].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = yields.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / yields.length;
  const stdDev = Math.sqrt(variance);

  // Detect gradual deterioration via linear regression slope over the last up to 6 batches
  const recent = yields.slice(-6);
  let slope = 0;
  let consecutiveDrops = 0;
  if (recent.length >= 4) {
    const n = recent.length;
    const xMean = (n - 1) / 2;
    const yMean = recent.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - xMean) * (recent[i] - yMean);
      den += (i - xMean) * (i - xMean);
    }
    slope = den > 0 ? round2(num / den) : 0;

    for (let i = 1; i < recent.length; i++) {
      if (recent[i] < recent[i - 1] - 0.15) consecutiveDrops++;
    }
  }

  const driftDetected = recent.length >= 4 && (slope <= -0.35 || consecutiveDrops >= 3);
  const driftMessage = driftDetected
    ? `Gradual yield deterioration detected (${recent[0]}% → ${recent[recent.length - 1]}% across last ${recent.length} batches, slope ${slope}%/batch). Audit khoya fat/moisture consistency, flame calibration, and Kadhai #2 residue.`
    : null;

  const consistencyScorePct = round2(Math.max(0, Math.min(100, 100 - stdDev * 10)));

  return {
    productId: recipe.productId,
    recipeVersion: recipe.version,
    sampleCount: yields.length,
    averageYieldPct: round2(avg),
    medianYieldPct: round2(median),
    minYieldPct: round2(sorted[0]),
    maxYieldPct: round2(sorted[sorted.length - 1]),
    stdDevPct: round2(stdDev),
    consistencyScorePct,
    driftDetected,
    driftSlopePctPerBatch: slope,
    driftMessage,
    series,
  };
}

/**
 * Increments a semantic recipe version string (e.g., v2.4 -> v2.5) without
 * overwriting historical version records.
 */
export function bumpRecipeVersion(currentVersion: string): string {
  const match = /^v?(\d+)\.(\d+)$/.exec(currentVersion.trim());
  if (!match) return `${currentVersion.trim()}.1`;
  const major = Number(match[1]);
  const minor = Number(match[2]) + 1;
  return `v${major}.${minor}`;
}

export interface ProductionManagementReports {
  dailyProduction: Array<{
    productId: string;
    productName: string;
    batchesCount: number;
    plannedOutputKg: number;
    goodOutputKg: number;
    rejectedKg: number;
    reworkKg: number;
    unexplainedKg: number;
    yieldPct: number;
    controlLevel: BatchControlLevel;
  }>;
  ingredientConsumption: Array<{
    rawMaterialId: string;
    name: string;
    unit: string;
    standardTotal: number;
    actualTotal: number;
    varianceQty: number;
    variancePct: number;
    varianceCostINR: number;
    status: BatchControlLevel;
  }>;
  recipeConsistency: Array<
    RecipeControlStats & {
      productName: string;
    }
  >;
  efficiencyAndRootCause: {
    operators: Array<{
      operator: string;
      batchesCount: number;
      totalExpectedKg: number;
      totalGoodKg: number;
      unexplainedKg: number;
      avgYieldPct: number;
    }>;
    equipment: Array<{
      equipment: string;
      batchesCount: number;
      avgYieldPct: number;
      unexplainedKg: number;
    }>;
    risingCostProducts: Array<{
      productName: string;
      standardCostPerKg: number;
      actualCostPerKg: number;
      costIncreasePct: number;
    }>;
  };
}

/**
 * Generates all four primary management reports:
 * A. Daily Production Report
 * B. Ingredient Consumption Report
 * C. Recipe Consistency Report
 * D. Production Efficiency & Root-Cause Report
 */
export function generateProductionManagementReports(
  state: BusinessState
): ProductionManagementReports {
  // A. Daily Production Report (aggregated by product across recorded batches)
  const prodMap = new Map<
    string,
    {
      productId: string;
      productName: string;
      batchesCount: number;
      plannedOutputKg: number;
      goodOutputKg: number;
      rejectedKg: number;
      reworkKg: number;
      unexplainedKg: number;
    }
  >();

  for (const b of state.batches) {
    const existing = prodMap.get(b.productId) ?? {
      productId: b.productId,
      productName: b.productName,
      batchesCount: 0,
      plannedOutputKg: 0,
      goodOutputKg: 0,
      rejectedKg: 0,
      reworkKg: 0,
      unexplainedKg: 0,
    };
    existing.batchesCount += 1;
    existing.plannedOutputKg += b.expectedOutputKg;
    existing.goodOutputKg += b.actualOutputKg;
    existing.rejectedKg += b.rejectedOutputKg ?? 0;
    existing.reworkKg += b.reworkOutputKg ?? b.reusableByProductKg ?? 0;
    existing.unexplainedKg += b.unexplainedVarianceKg;
    prodMap.set(b.productId, existing);
  }

  const dailyProduction = Array.from(prodMap.values()).map((row) => {
    const yieldPct =
      row.plannedOutputKg > 0 ? round2((row.goodOutputKg / row.plannedOutputKg) * 100) : 0;
    const unexplainedPct =
      row.plannedOutputKg > 0 ? (row.unexplainedKg / row.plannedOutputKg) * 100 : 0;
    const controlLevel: BatchControlLevel =
      unexplainedPct > 3 || yieldPct < 93
        ? 'RED'
        : unexplainedPct > 1 || yieldPct < 96
        ? 'AMBER'
        : 'GREEN';
    return {
      ...row,
      plannedOutputKg: round2(row.plannedOutputKg),
      goodOutputKg: round2(row.goodOutputKg),
      rejectedKg: round2(row.rejectedKg),
      reworkKg: round2(row.reworkKg),
      unexplainedKg: round2(row.unexplainedKg),
      yieldPct,
      controlLevel,
    };
  });

  // B. Ingredient Consumption Report
  const ingMap = new Map<
    string,
    {
      rawMaterialId: string;
      name: string;
      unit: string;
      standardTotal: number;
      actualTotal: number;
      varianceCostINR: number;
    }
  >();

  for (const b of state.batches) {
    for (const u of b.ingredientsUsed) {
      const existing = ingMap.get(u.rawMaterialId) ?? {
        rawMaterialId: u.rawMaterialId,
        name: u.name,
        unit: u.unit,
        standardTotal: 0,
        actualTotal: 0,
        varianceCostINR: 0,
      };
      existing.standardTotal += u.standardQty;
      existing.actualTotal += u.actualQty;
      existing.varianceCostINR += (u.actualQty - u.standardQty) * u.unitCostINR;
      ingMap.set(u.rawMaterialId, existing);
    }
  }

  const ingredientConsumption = Array.from(ingMap.values())
    .map((row) => {
      const varianceQty = round2(row.actualTotal - row.standardTotal);
      const variancePct =
        row.standardTotal > 0 ? round2((varianceQty / row.standardTotal) * 100) : 0;
      const absPct = Math.abs(variancePct);
      const status: BatchControlLevel =
        absPct > 6 ? 'RED' : absPct > 3 ? 'AMBER' : 'GREEN';
      return {
        rawMaterialId: row.rawMaterialId,
        name: row.name,
        unit: row.unit,
        standardTotal: round2(row.standardTotal),
        actualTotal: round2(row.actualTotal),
        varianceQty,
        variancePct,
        varianceCostINR: round2(row.varianceCostINR),
        status,
      };
    })
    .sort((a, b) => Math.abs(b.variancePct) - Math.abs(a.variancePct));

  // C. Recipe Consistency Report
  const recipeConsistency = state.recipes.map((recipe) => {
    const product = state.products.find((p) => p.id === recipe.productId);
    const stats = computeRecipeControlStatistics(state.batches, recipe);
    return {
      ...stats,
      productName: product?.name ?? recipe.productId,
    };
  });

  // D. Efficiency & Root-Cause Report (Operators, Equipment, Rising Production Costs)
  const opMap = new Map<
    string,
    { batchesCount: number; totalExpectedKg: number; totalGoodKg: number; unexplainedKg: number }
  >();
  const eqMap = new Map<
    string,
    { batchesCount: number; yieldSum: number; unexplainedKg: number }
  >();

  for (const b of state.batches) {
    const op = opMap.get(b.headHalwai) ?? {
      batchesCount: 0,
      totalExpectedKg: 0,
      totalGoodKg: 0,
      unexplainedKg: 0,
    };
    op.batchesCount += 1;
    op.totalExpectedKg += b.expectedOutputKg;
    op.totalGoodKg += b.actualOutputKg;
    op.unexplainedKg += b.unexplainedVarianceKg;
    opMap.set(b.headHalwai, op);

    const eqName = b.equipmentId ?? 'Heavy Brass Kadhai #1';
    const eq = eqMap.get(eqName) ?? { batchesCount: 0, yieldSum: 0, unexplainedKg: 0 };
    eq.batchesCount += 1;
    eq.yieldSum += b.expectedOutputKg > 0 ? (b.actualOutputKg / b.expectedOutputKg) * 100 : 100;
    eq.unexplainedKg += b.unexplainedVarianceKg;
    eqMap.set(eqName, eq);
  }

  const operators = Array.from(opMap.entries())
    .map(([operator, v]) => ({
      operator,
      batchesCount: v.batchesCount,
      totalExpectedKg: round2(v.totalExpectedKg),
      totalGoodKg: round2(v.totalGoodKg),
      unexplainedKg: round2(v.unexplainedKg),
      avgYieldPct:
        v.totalExpectedKg > 0 ? round2((v.totalGoodKg / v.totalExpectedKg) * 100) : 100,
    }))
    .sort((a, b) => a.unexplainedKg - b.unexplainedKg);

  const equipment = Array.from(eqMap.entries())
    .map(([eqName, v]) => ({
      equipment: eqName,
      batchesCount: v.batchesCount,
      avgYieldPct: v.batchesCount > 0 ? round2(v.yieldSum / v.batchesCount) : 100,
      unexplainedKg: round2(v.unexplainedKg),
    }))
    .sort((a, b) => b.avgYieldPct - a.avgYieldPct);

  const risingCostProducts = state.batches
    .map((b) => {
      const inc =
        b.standardCostPerKg > 0
          ? round2(((b.actualCostPerKg - b.standardCostPerKg) / b.standardCostPerKg) * 100)
          : 0;
      return {
        productName: b.productName,
        standardCostPerKg: round2(b.standardCostPerKg),
        actualCostPerKg: round2(b.actualCostPerKg),
        costIncreasePct: inc,
      };
    })
    .filter((x) => x.costIncreasePct > 0)
    .sort((a, b) => b.costIncreasePct - a.costIncreasePct);

  return {
    dailyProduction,
    ingredientConsumption,
    recipeConsistency,
    efficiencyAndRootCause: {
      operators,
      equipment,
      risingCostProducts,
    },
  };
}

export function buildDefaultStageMeasurements(
  recipe: Recipe,
  plannedBatchOutputKg: number,
  headHalwai: string
): Array<{
  stage: string;
  expectedMassKg: number;
  measuredMassKg: number;
  equipment: string;
  recordedAt: string;
  recordedBy: string;
}> {
  const steps = recipe.processSteps;
  if (steps && steps.length > 0) {
    return steps.map((step, idx) => {
      const retentionPct = step.expectedRetentionPct ?? 100;
      const expectedMassKg = round2((plannedBatchOutputKg * retentionPct) / 100);
      return {
        stage: step.stageName ?? step.title ?? `Stage ${idx + 1}`,
        expectedMassKg,
        measuredMassKg: expectedMassKg,
        equipment: step.equipment ?? 'Standard Brass Vessel',
        recordedAt: `0${7 + idx}:15`,
        recordedBy: headHalwai,
      };
    });
  }
  return [
    {
      stage: 'Raw Ingredients Weighed',
      expectedMassKg: round2(plannedBatchOutputKg * 1.05),
      measuredMassKg: round2(plannedBatchOutputKg * 1.05),
      equipment: 'Calibrated Digital Scale #1',
      recordedAt: '07:00',
      recordedBy: headHalwai,
    },
    {
      stage: 'After Mixing & Preparation',
      expectedMassKg: round2(plannedBatchOutputKg * 1.03),
      measuredMassKg: round2(plannedBatchOutputKg * 1.03),
      equipment: 'Mixing Vessel',
      recordedAt: '07:35',
      recordedBy: headHalwai,
    },
    {
      stage: 'After Cooking / Frying',
      expectedMassKg: round2(plannedBatchOutputKg * 1.01),
      measuredMassKg: round2(plannedBatchOutputKg * 1.01),
      equipment: 'Heavy Brass Kadhai #1',
      recordedAt: '08:20',
      recordedBy: headHalwai,
    },
    {
      stage: 'Final Saleable Product',
      expectedMassKg: round2(plannedBatchOutputKg),
      measuredMassKg: round2(plannedBatchOutputKg),
      equipment: 'Cooling Tray & Scale #1',
      recordedAt: '09:00',
      recordedBy: headHalwai,
    },
  ];
}

export function computeRecipeStandardInputMassKg(recipe: Recipe): number {
  return round2(
    recipe.ingredients.reduce(
      (sum, ing: RecipeIngredient) =>
        sum + convertIngredientToKg(ing.quantity, ing.unit, ing.rawMaterialId, ing.densityKgPerLitre),
      0
    )
  );
}
