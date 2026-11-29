import { useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Check,
  Clock,
  Edit3,
  Flame,
  History,
  Lock,
  Plus,
  Recycle,
  Save,
  Scale,
  ShieldCheck,
  Sliders,
  Thermometer,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { calculateStandardRecipeCost, formatINR } from '../engine/ledger';
import {
  bumpRecipeVersion,
  computeRecipeStandardInputMassKg,
  DEFAULT_CONTROL_THRESHOLDS,
  DEFAULT_INGREDIENT_DENSITIES,
  scaleRecipeRequirements,
} from '../engine/productionControl';
import type {
  BusinessState,
  IngredientUsageRole,
  Product,
  Recipe,
  RecipeIngredient,
} from '../engine/types';

interface RecipeBomViewProps {
  state: BusinessState;
  onUpdateRecipe: (
    recipe: Recipe,
    meta?: { changeReason?: string; approvedBy?: string }
  ) => void;
  onToggleRecipeLock: (recipeId: string) => void;
  onCreateProductAndRecipe: (params: {
    product: Omit<Product, 'id'>;
    recipe: Omit<Recipe, 'id' | 'productId'>;
  }) => string;
}

type BomSubTab = 'ingredients' | 'process' | 'quality' | 'versions';

const USAGE_ROLE_LABELS: Record<IngredientUsageRole, string> = {
  DIRECT: 'Direct',
  INTERMEDIATE: 'Intermediate Base',
  FLAVOUR_NONLINEAR: 'Non-linear Aromatic',
};

export function RecipeBomView({
  state,
  onUpdateRecipe,
  onToggleRecipeLock,
  onCreateProductAndRecipe,
}: RecipeBomViewProps) {
  const [selectedProductId, setSelectedProductId] = useState<string>(
    state.products[0]?.id ?? 'prod-gulab-jamun'
  );
  const [activeTab, setActiveTab] = useState<BomSubTab>('ingredients');
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [changeReason, setChangeReason] = useState('');
  const [approvedBy, setApprovedBy] = useState('Rajeshwari Verma');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Batch Scaling & Material Requirement Sheet state
  const [plannedBatchKg, setPlannedBatchKg] = useState<number>(25);

  // Generic New Product & Recipe Creator modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newHindiName, setNewHindiName] = useState('');
  const [newCategory, setNewCategory] = useState<Product['category']>('FESTIVE_LADOO');
  const [newPrice, setNewPrice] = useState(520);
  const [newShelfLife, setNewShelfLife] = useState(3);
  const [newStdOutputKg, setNewStdOutputKg] = useState(10);
  const [newCookingLossPct, setNewCookingLossPct] = useState(5);
  const [newDurationMin, setNewDurationMin] = useState(65);
  const [newEquipment, setNewEquipment] = useState('Flat Jalebi Tawa / Brass Kadhai');
  const [newIngredients, setNewIngredients] = useState<
    Array<{
      rawMaterialId: string;
      quantity: number;
      allowedVariancePct: number;
      usageRole: IngredientUsageRole;
    }>
  >(() => [
    { rawMaterialId: state.rawMaterials[2]?.id ?? 'rm-sugar', quantity: 5.5, allowedVariancePct: 2.5, usageRole: 'DIRECT' },
    { rawMaterialId: state.rawMaterials[4]?.id ?? 'rm-maida', quantity: 3.5, allowedVariancePct: 2.0, usageRole: 'INTERMEDIATE' },
    { rawMaterialId: state.rawMaterials[3]?.id ?? 'rm-ghee', quantity: 1.5, allowedVariancePct: 3.5, usageRole: 'DIRECT' },
  ]);
  const [newFormError, setNewFormError] = useState('');

  const product = state.products.find((p) => p.id === selectedProductId) ?? state.products[0];
  const recipe = state.recipes.find((r) => r.productId === product.id) ?? state.recipes[0];
  const activeRecipe = editingRecipe ?? recipe;

  const breakdown = useMemo(
    () => calculateStandardRecipeCost(activeRecipe, product, state.rawMaterials),
    [activeRecipe, product, state.rawMaterials]
  );

  const scaledSheet = useMemo(
    () => scaleRecipeRequirements(activeRecipe, plannedBatchKg, state.rawMaterials),
    [activeRecipe, plannedBatchKg, state.rawMaterials]
  );

  const standardInputMassKg = useMemo(
    () => computeRecipeStandardInputMassKg(activeRecipe),
    [activeRecipe]
  );

  const thresholds = activeRecipe.controlThresholds ?? DEFAULT_CONTROL_THRESHOLDS;
  const expectedYieldPct = Math.round((100 - activeRecipe.expectedCookingLossPct) * 10) / 10;

  const selectProduct = (id: string) => {
    setSelectedProductId(id);
    setEditingRecipe(null);
    const nextRecipe = state.recipes.find((r) => r.productId === id);
    if (nextRecipe) {
      setPlannedBatchKg(nextRecipe.standardBatchOutputKg);
    }
  };

  const startEditing = () => {
    if (recipe.locked) return;
    setEditingRecipe(JSON.parse(JSON.stringify(recipe)) as Recipe);
    setChangeReason('');
    setSavedNotice(null);
  };

  const handleSaveEdit = () => {
    if (!editingRecipe) return;
    const nextVersion = bumpRecipeVersion(recipe.version);
    onUpdateRecipe(editingRecipe, {
      changeReason: changeReason.trim() || 'Master recipe standardization update',
      approvedBy: approvedBy.trim() || 'Rajeshwari Verma',
    });
    setEditingRecipe(null);
    setSavedNotice(
      `Published ${product.name} ${nextVersion}. Previous version ${recipe.version} archived intact for historical batch audit.`
    );
    setTimeout(() => setSavedNotice(null), 5000);
  };

  const handleCreateProductAndRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setNewFormError('Enter a product name (e.g., Kesar Jalebi, Kalakand, or Besan Sev).');
      return;
    }
    const validIngs = newIngredients.filter((i) => i.quantity > 0);
    if (validIngs.length === 0) {
      setNewFormError('Add at least one standard ingredient with a positive quantity.');
      return;
    }
    setNewFormError('');
    const rmMap = new Map(state.rawMaterials.map((rm) => [rm.id, rm]));
    const mappedIngredients: RecipeIngredient[] = validIngs.map((ing) => {
      const rm = rmMap.get(ing.rawMaterialId) ?? state.rawMaterials[0];
      return {
        rawMaterialId: rm.id,
        name: rm.name,
        quantity: ing.quantity,
        unit: rm.unit,
        allowedVariancePct: ing.allowedVariancePct,
        specification: 'Standard verified kitchen grade',
        usageRole: ing.usageRole,
        densityKgPerLitre: rm.unit === 'L' ? DEFAULT_INGREDIENT_DENSITIES[rm.id] ?? 0.92 : undefined,
        scalingExponent: ing.usageRole === 'FLAVOUR_NONLINEAR' ? 0.85 : 1.0,
      };
    });

    const createdProductId = onCreateProductAndRecipe({
      product: {
        sku: `NDS-${newName.trim().slice(0, 3).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`,
        name: newName.trim(),
        hindiName: newHindiName.trim() || newName.trim(),
        category: newCategory,
        sellingPricePerKg: Math.max(50, newPrice),
        shelfLifeDays: Math.max(1, newShelfLife),
        storageType: newCategory === 'BENGALI_SYRUP' ? 'SYRUP_TRAY' : 'AMBIENT_COOL',
        yesterdaySalesKg: 12,
        avg7DaySalesKg: 14,
        avg15DaySalesKg: 13,
        avg30DaySalesKg: 12,
      },
      recipe: {
        version: 'v1.0',
        standardBatchOutputKg: Math.max(1, newStdOutputKg),
        expectedCookingLossPct: Math.max(0.5, newCookingLossPct),
        expectedDurationMin: Math.max(15, newDurationMin),
        locked: false,
        labourCostPerKg: 35,
        fuelElectricityPerKg: 24,
        packagingCostPerKg: 18,
        otherIngredientCostPerKg: 12,
        reusableByProductNote: 'Track trimmings & strained syrup separately in rework bin.',
        ingredients: mappedIngredients,
        processSteps: [
          {
            stepNumber: 1,
            stageName: 'Ingredient Weighing & Prep',
            expectedDurationMin: Math.round(newDurationMin * 0.25),
            equipment: 'Calibrated Digital Scale #1',
            measurementRequired: true,
            expectedRetentionPct: Math.round(100 + newCookingLossPct),
            processNotes: 'Record tare weight of vessel before weighing.',
          },
          {
            stepNumber: 2,
            stageName: 'Thermal Cooking / Frying',
            expectedDurationMin: Math.round(newDurationMin * 0.55),
            tempMinC: 155,
            tempMaxC: 175,
            equipment: newEquipment.trim() || 'Heavy Brass Kadhai #1',
            measurementRequired: true,
            expectedRetentionPct: Math.round(100 + newCookingLossPct * 0.4),
            processNotes: 'Maintain steady flame and log moisture evaporation.',
          },
          {
            stepNumber: 3,
            stageName: 'Cooling, QC & Final Weighing',
            expectedDurationMin: Math.round(newDurationMin * 0.2),
            equipment: 'SS Cooling Tray & Scale #1',
            measurementRequired: true,
            expectedRetentionPct: 100,
            processNotes: 'Separate good saleable output from rejected & rework mass.',
          },
        ],
        qualityStandards: {
          colour: 'Uniform golden / signature finish',
          texture: 'Consistent house standard bite & body',
          sizeOrDimensions: 'Uniform portioned pieces',
          moistureTargetPct: '12–16%',
          tasteProfile: 'Balanced sweetness, zero burnt aftertaste',
          weightPerPieceG: 35,
        },
        controlThresholds: { ...DEFAULT_CONTROL_THRESHOLDS },
      },
    });

    setShowNewModal(false);
    setNewName('');
    setNewHindiName('');
    setSelectedProductId(createdProductId);
    setPlannedBatchKg(Math.max(1, newStdOutputKg));
    setSavedNotice(`Created new standardized master recipe for "${newName.trim()}" (v1.0).`);
    setTimeout(() => setSavedNotice(null), 5000);
  };

  return (
    <div className="space-y-6">
      {/* Top Bar: Product Selector + Lock + Create New + Edit */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          {state.products.map((p) => {
            const pRecipe = state.recipes.find((r) => r.productId === p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProduct(p.id)}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                style={
                  product.id === p.id
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <span>{p.name}</span>
                {pRecipe?.locked && <Lock className="w-3 h-3 opacity-60" />}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onToggleRecipeLock(recipe.id);
              setEditingRecipe(null);
            }}
            className="px-3 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap"
            style={{
              borderColor: recipe.locked ? 'var(--accent-primary)' : 'var(--border-strong)',
              color: recipe.locked ? 'var(--accent-primary)' : 'var(--text-primary)',
            }}
            title={
              recipe.locked
                ? 'Recipe is locked against unauthorized edits. Click to unlock for manager editing.'
                : 'Click to lock master recipe against floor edits.'
            }
          >
            {recipe.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{recipe.locked ? 'Locked Master' : 'Unlocked'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Product &amp; Recipe</span>
          </button>

          {!editingRecipe ? (
            <button
              type="button"
              disabled={Boolean(recipe.locked)}
              onClick={startEditing}
              className="px-4 py-2 rounded-lg text-xs font-semibold matrics-accent-btn inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Standard BOM</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingRecipe(null)}
                className="px-3 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-1"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="px-4 py-2 rounded-lg text-xs font-semibold matrics-accent-btn inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Publish {bumpRecipeVersion(recipe.version)}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline Versioned Save Governance Bar when Editing */}
      {editingRecipe && (
        <div
          className="p-4 rounded-xl border grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--accent-primary)' }}
        >
          <div className="md:col-span-4">
            <div className="text-xs font-bold" style={{ color: 'var(--accent-primary)' }}>
              Immutable Recipe Versioning Active
            </div>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Saving creates <strong className="font-mono-num">{bumpRecipeVersion(recipe.version)}</strong> and preserves <strong className="font-mono-num">{recipe.version}</strong> intact for historical batch comparisons.
            </p>
          </div>
          <div className="md:col-span-5">
            <label htmlFor="recipe-change-reason" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Change Reason (recorded in version history)
            </label>
            <input
              id="recipe-change-reason"
              type="text"
              placeholder="e.g., Adjusted winter khoya fat ratio & ghee absorption standard"
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              className="matrics-input w-full rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="recipe-approver" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
              Approved By
            </label>
            <input
              id="recipe-approver"
              type="text"
              value={approvedBy}
              onChange={(e) => setApprovedBy(e.target.value)}
              className="matrics-input w-full rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
        </div>
      )}

      {savedNotice && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Recipe Header Summary Strip */}
      <div className="matrics-surface rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-full matrics-ring-icon flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display font-bold text-xl">
                {product.name} Master Recipe
              </h2>
              <span
                className="font-mono-num text-xs font-bold px-2 py-0.5 rounded border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-primary)' }}
              >
                {activeRecipe.version}
              </span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {product.hindiName} · SKU {product.sku}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span>
                Standard Input Mass: <strong className="font-mono-num">{standardInputMassKg} kg</strong>
              </span>
              <span>
                Expected Output: <strong className="font-mono-num">{activeRecipe.standardBatchOutputKg} kg</strong>
              </span>
              <span>
                Standard Yield: <strong className="font-mono-num text-emerald-600 dark:text-emerald-400">{expectedYieldPct}%</strong> ({activeRecipe.expectedCookingLossPct}% expected loss)
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <strong className="font-mono-num">{activeRecipe.expectedDurationMin ?? 80} min</strong>
              </span>
              <span>
                Shelf life: <strong className="font-mono-num">{product.shelfLifeDays} days</strong>
              </span>
            </div>
          </div>
        </div>

        {/* 4-Tab Sub Navigation */}
        <div
          role="tablist"
          aria-label="Master recipe sections"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border self-start"
          style={{ backgroundColor: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              { id: 'ingredients', label: 'Ingredients & Scaling', icon: Calculator },
              { id: 'process', label: 'Process & Stage Mass', icon: Flame },
              { id: 'quality', label: 'Quality & Control Bands', icon: ShieldCheck },
              { id: 'versions', label: `Version History (${(recipe.versionHistory?.length ?? 0) + 1})`, icon: History },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeTab === tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                style={
                  activeTab === tab.id
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-muted)' }
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: INGREDIENTS & DYNAMIC BATCH SCALING */}
      {activeTab === 'ingredients' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Master Recipe BOM Specification Table */}
          <div className="xl:col-span-7 matrics-surface rounded-xl overflow-hidden">
            <div className="p-5 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display font-bold text-base">A. Master Ingredient Specifications (BOM)</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Explicit density conversions for liquids (ghee 0.91 kg/L, milk 1.032 kg/L), permitted variation ±%, and scaling exponents
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-3 px-4 font-semibold">Ingredient &amp; Quality Spec</th>
                    <th className="py-3 px-3 font-semibold text-right">Std Qty ({activeRecipe.standardBatchOutputKg} kg)</th>
                    <th className="py-3 px-3 font-semibold text-right">Density / Scaling</th>
                    <th className="py-3 px-3 font-semibold text-right">Tolerance</th>
                    <th className="py-3 px-4 font-semibold text-right">Cost / kg</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {activeRecipe.ingredients.map((ing, idx) => {
                    const rm = state.rawMaterials.find((r) => r.id === ing.rawMaterialId);
                    const rate = rm?.costPerUnitINR ?? 0;
                    const costPerKg = (ing.quantity * rate) / (activeRecipe.standardBatchOutputKg || 1);
                    const role = ing.usageRole ?? 'DIRECT';
                    const exponent = ing.scalingExponent ?? (role === 'FLAVOUR_NONLINEAR' ? 0.88 : 1);
                    const density =
                      ing.unit === 'L'
                        ? ing.densityKgPerLitre ?? DEFAULT_INGREDIENT_DENSITIES[ing.rawMaterialId] ?? 0.95
                        : null;

                    return (
                      <tr key={ing.rawMaterialId}>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-sm">{ing.name}</div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            {ing.specification ?? 'Standard verified kitchen grade'} ·{' '}
                            <span className="font-medium">{USAGE_ROLE_LABELS[role]}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                          {editingRecipe ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                aria-label={`${ing.name} standard quantity`}
                                value={ing.quantity}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  setEditingRecipe((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          ingredients: prev.ingredients.map((item, i) =>
                                            i === idx ? { ...item, quantity: val } : item
                                          ),
                                        }
                                      : null
                                  );
                                }}
                                className="matrics-input w-20 rounded px-2 py-1 text-right text-xs"
                              />
                              <span>{ing.unit}</span>
                            </div>
                          ) : (
                            <span className="font-semibold">
                              {ing.quantity < 1 && ing.unit === 'kg'
                                ? `${Math.round(ing.quantity * 1000)} g`
                                : `${Number(ing.quantity.toFixed(2))} ${ing.unit}`}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          <div>{density ? `${density} kg/L` : '1.00 kg/kg'}</div>
                          <div style={{ color: exponent < 1 ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                            {exponent < 1 ? `Non-linear ^${exponent}` : 'Linear 1.0x'}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono-num">
                          {editingRecipe ? (
                            <input
                              type="number"
                              step="0.5"
                              min="0.5"
                              max="15"
                              aria-label={`${ing.name} permitted variance percent`}
                              value={ing.allowedVariancePct ?? 3}
                              onChange={(e) => {
                                const val = Math.max(0.5, Number(e.target.value) || 3);
                                setEditingRecipe((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        ingredients: prev.ingredients.map((item, i) =>
                                          i === idx ? { ...item, allowedVariancePct: val } : item
                                        ),
                                      }
                                    : null
                                );
                              }}
                              className="matrics-input w-16 rounded px-2 py-1 text-right text-xs"
                            />
                          ) : (
                            <span>±{ing.allowedVariancePct ?? 3}%</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num font-semibold">
                          <div>{formatINR(costPerKg, 2)}</div>
                          <div className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                            @{formatINR(rate)}/{ing.unit}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {activeRecipe.reusableByProductNote && (
              <div
                className="px-5 py-3.5 border-t flex items-center gap-2.5 text-xs"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <Recycle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <span className="font-semibold">Reusable By-Product Policy: </span>
                  <span style={{ color: 'var(--text-secondary)' }}>{activeRecipe.reusableByProductNote}</span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Dynamic Batch Scaling Sheet + Unit Costing Structure */}
          <div className="xl:col-span-5 space-y-6">
            {/* Dynamic Batch Scaling & Material Requirement Sheet */}
            <div className="matrics-surface rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                    <Scale className="w-4 h-4" />
                    <span>Dynamic Batch Scaling &amp; Material Issue Sheet</span>
                  </div>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Auto-scales recipe with density conversions &amp; non-linear spice/frying rules
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="planned-batch-kg" className="text-xs font-semibold">
                  Planned Output (kg):
                </label>
                <input
                  id="planned-batch-kg"
                  type="number"
                  min="1"
                  step="5"
                  value={plannedBatchKg}
                  onChange={(e) => setPlannedBatchKg(Math.max(1, Number(e.target.value) || 1))}
                  className="matrics-input w-24 rounded-lg px-3 py-1.5 text-xs font-mono-num font-bold text-right"
                />
                <div className="inline-flex items-center gap-1 ml-auto">
                  {[10, 25, 50, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPlannedBatchKg(preset)}
                      className="px-2 py-1 rounded border text-[11px] font-mono-num font-semibold"
                      style={
                        plannedBatchKg === preset
                          ? { borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }
                          : { borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }
                      }
                    >
                      {preset} kg
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Scaling Factor</div>
                  <div className="font-mono-num font-bold text-base mt-0.5">{scaledSheet.scalingFactor}x</div>
                </div>
                <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Total Input Mass</div>
                  <div className="font-mono-num font-bold text-base mt-0.5">{scaledSheet.totalStandardInputMassKg} kg</div>
                </div>
                <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Est. Material Cost</div>
                  <div className="font-mono-num font-bold text-base mt-0.5" style={{ color: 'var(--accent-primary)' }}>
                    {formatINR(scaledSheet.estimatedIngredientsCostINR)}
                  </div>
                </div>
              </div>

              <div className="divide-y text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                {scaledSheet.lines.map((line) => (
                  <div key={line.rawMaterialId} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold">{line.name}</span>
                      {line.scalingMode === 'NONLINEAR' && (
                        <span className="ml-2 text-[10px] font-mono-num" style={{ color: 'var(--accent-primary)' }}>
                          [Non-linear ^{line.scalingExponent}]
                        </span>
                      )}
                    </div>
                    <div className="font-mono-num text-right">
                      <span className="font-bold">
                        {line.scaledQty < 1 && line.unit === 'kg'
                          ? `${Math.round(line.scaledQty * 1000)} g`
                          : `${line.scaledQty} ${line.unit}`}
                      </span>
                      {line.unit === 'L' && (
                        <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          (= {line.scaledMassKg} kg)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Standard Cost Structure (per kg) */}
            <div className="matrics-surface rounded-xl p-5 space-y-4">
              <div>
                <h3 className="font-display font-bold text-base">Standard Cost Structure (per kg)</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Baseline unit manufacturing economics before variance
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span>Primary BOM Ingredients</span>
                  <span className="font-mono-num font-semibold">{formatINR(breakdown.ingredientsSubtotalPerKg, 2)}</span>
                </div>
                <div className="flex justify-between py-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span>Other Ingredients (Rose water, silver vark, garnish)</span>
                  <span className="font-mono-num font-semibold">{formatINR(breakdown.otherIngredientsPerKg, 2)}</span>
                </div>
                <div className="flex justify-between items-center py-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span>Halwai &amp; Kitchen Labour</span>
                  {editingRecipe ? (
                    <input
                      type="number"
                      aria-label="Labour cost per kg"
                      value={editingRecipe.labourCostPerKg}
                      onChange={(e) =>
                        setEditingRecipe({ ...editingRecipe, labourCostPerKg: Number(e.target.value) || 0 })
                      }
                      className="matrics-input w-20 rounded px-2 py-1 text-right font-mono-num"
                    />
                  ) : (
                    <span className="font-mono-num font-semibold">{formatINR(breakdown.labourPerKg, 2)}</span>
                  )}
                </div>
                <div className="flex justify-between items-center py-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span>Fuel, LPG &amp; Electricity</span>
                  {editingRecipe ? (
                    <input
                      type="number"
                      aria-label="Fuel cost per kg"
                      value={editingRecipe.fuelElectricityPerKg}
                      onChange={(e) =>
                        setEditingRecipe({ ...editingRecipe, fuelElectricityPerKg: Number(e.target.value) || 0 })
                      }
                      className="matrics-input w-20 rounded px-2 py-1 text-right font-mono-num"
                    />
                  ) : (
                    <span className="font-mono-num font-semibold">{formatINR(breakdown.fuelElectricityPerKg, 2)}</span>
                  )}
                </div>
                <div className="flex justify-between items-center py-1 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span>Packaging (Box, butter paper, tray, label)</span>
                  {editingRecipe ? (
                    <input
                      type="number"
                      aria-label="Packaging cost per kg"
                      value={editingRecipe.packagingCostPerKg}
                      onChange={(e) =>
                        setEditingRecipe({ ...editingRecipe, packagingCostPerKg: Number(e.target.value) || 0 })
                      }
                      className="matrics-input w-20 rounded px-2 py-1 text-right font-mono-num"
                    />
                  ) : (
                    <span className="font-mono-num font-semibold">{formatINR(breakdown.packagingPerKg, 2)}</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Selling Price</div>
                  <div className="font-mono-num text-lg font-bold mt-0.5">{formatINR(breakdown.sellingPricePerKg)}</div>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Total Production Cost</div>
                  <div className="font-mono-num text-lg font-bold mt-0.5">{formatINR(breakdown.totalProductionCostPerKg)}</div>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Gross Contribution</div>
                  <div className="font-mono-num text-lg font-bold mt-0.5 text-emerald-600 dark:text-emerald-400">
                    {formatINR(breakdown.grossContributionPerKg)}
                  </div>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Gross Margin</div>
                  <div className="font-mono-num text-lg font-bold mt-0.5" style={{ color: 'var(--accent-primary)' }}>
                    {breakdown.grossMarginPct}%
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROCESS PARAMETERS & STAGE MASS RETENTION */}
      {activeTab === 'process' && (
        <div className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <div>
              <h3 className="font-display font-bold text-base">C. Production Process Parameters &amp; Stage Mass Tracking</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Defines cooking temperatures, durations, vessel/equipment standards, and expected mass retention at every stage so loss can be isolated to a specific step
              </p>
            </div>
            <div className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
              Total cycle: <strong>{activeRecipe.expectedDurationMin ?? 80} min</strong>
            </div>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {(activeRecipe.processSteps ?? []).map((step, idx) => {
              const stepNum = step.stepNumber ?? step.stepNo ?? idx + 1;
              const stageTitle = step.stageName ?? step.title ?? `Stage ${stepNum}`;
              const durationMin = step.expectedDurationMin ?? step.durationMin ?? 20;
              const retentionPct = step.expectedRetentionPct ?? 100;
              const notes = step.processNotes ?? step.checkpointNote ?? '';
              const tempLabel =
                step.tempMinC != null && step.tempMaxC != null
                  ? `${step.tempMinC}–${step.tempMaxC}°C`
                  : step.targetTempC != null
                  ? `${step.targetTempC}°C`
                  : 'Ambient';
              return (
                <div key={`${stepNum}-${stageTitle}`} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div className="lg:col-span-5 flex items-start gap-3">
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono-num font-bold shrink-0 border"
                      style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-primary)' }}
                    >
                      {stepNum}
                    </div>
                    <div>
                      <div className="font-semibold text-sm flex flex-wrap items-center gap-2">
                        <span>{stageTitle}</span>
                        {step.measurementRequired && (
                          <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded border border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
                            Scale Checkpoint
                          </span>
                        )}
                      </div>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                        {notes}
                      </p>
                    </div>
                  </div>

                  <div className="lg:col-span-4 grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div className="text-[10px] flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                        <Thermometer className="w-3 h-3" /> Temp
                      </div>
                      <div className="font-mono-num font-semibold mt-0.5">{tempLabel}</div>
                    </div>
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div className="text-[10px] flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                        <Clock className="w-3 h-3" /> Duration
                      </div>
                      <div className="font-mono-num font-semibold mt-0.5">{durationMin} min</div>
                    </div>
                    <div className="p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Vessel</div>
                      <div className="font-semibold mt-0.5 truncate" title={step.equipment ?? 'Standard Vessel'}>
                        {step.equipment ?? 'Standard Vessel'}
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span style={{ color: 'var(--text-muted)' }}>Expected Mass vs Final</span>
                      <span className="font-mono-num font-bold">{retentionPct}%</span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, (retentionPct / 130) * 100)}%`,
                          backgroundColor: 'var(--accent-primary)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: QUALITY STANDARDS & 3-TIER CONTROL BANDS */}
      {activeTab === 'quality' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Quality Standards */}
          <div className="lg:col-span-7 matrics-surface rounded-xl p-6 space-y-5">
            <div>
              <h3 className="font-display font-bold text-base">D. Finished Product Quality Standards</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Yield alone is insufficient — every batch must pass sensory, moisture, and piece-weight checks before approval
              </p>
            </div>

            {activeRecipe.qualityStandards ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Colour Standard</div>
                  <div className="mt-1 font-medium text-sm">
                    {activeRecipe.qualityStandards.colour ?? 'Uniform signature golden / house finish'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Texture &amp; Body</div>
                  <div className="mt-1 font-medium text-sm">
                    {activeRecipe.qualityStandards.texture ?? activeRecipe.qualityStandards.textureNote ?? 'Consistent house standard body'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Size / Syrup Brix</div>
                  <div className="mt-1 font-medium text-sm">
                    {activeRecipe.qualityStandards.sizeOrDimensions ??
                      (activeRecipe.qualityStandards.targetSyrupBrix != null
                        ? `${activeRecipe.qualityStandards.targetSyrupBrix}° Brix Syrup`
                        : 'Uniform portioned pieces')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Moisture Target</div>
                  <div className="mt-1 font-mono-num font-bold text-sm">
                    {activeRecipe.qualityStandards.moistureTargetPct ??
                      (activeRecipe.qualityStandards.targetMoisturePct != null
                        ? `${activeRecipe.qualityStandards.targetMoisturePct}%`
                        : '14–22%')}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Taste &amp; Aroma Profile</div>
                  <div className="mt-1 font-medium text-sm">
                    {activeRecipe.qualityStandards.tasteProfile ??
                      activeRecipe.qualityStandards.sensoryNote ??
                      'Clean dairy aroma & balanced sweetness'}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)' }}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Standard Weight / Piece</div>
                  <div className="mt-1 font-mono-num font-bold text-lg" style={{ color: 'var(--accent-primary)' }}>
                    {activeRecipe.qualityStandards.weightPerPieceG ??
                      activeRecipe.qualityStandards.pieceWeightGrams ??
                      35}{' '}
                    g
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No quality benchmark configured yet for this recipe.
              </p>
            )}
          </div>

          {/* 3-Tier Statistical Control Thresholds */}
          <div className="lg:col-span-5 matrics-surface rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display font-bold text-base">Per-Recipe Control Thresholds</h3>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Automated 3-tier classification used by Production Control &amp; Supervisor Audit Queue (each sweet maintains its own evaporation tolerance).
            </p>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                <div className="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-300">
                  <span>Green · Normal Operating Range</span>
                  <span className="font-mono-num">Within ±{thresholds.normalYieldTolerancePct}%</span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Output within {100 - thresholds.normalYieldTolerancePct}%–100% of standard; auto-approved unless rejected units exist.
                </p>
              </div>

              <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10">
                <div className="flex items-center justify-between font-semibold text-amber-700 dark:text-amber-300">
                  <span>Amber · Investigation Required</span>
                  <span className="font-mono-num">±{thresholds.normalYieldTolerancePct}% to ±{thresholds.investigationYieldTolerancePct}%</span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Triggers supervisor review note and ingredient consumption check (ingredient limit ±{thresholds.maxConsumptionVariancePct}%).
                </p>
              </div>

              <div className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/10">
                <div className="flex items-center justify-between font-semibold text-red-700 dark:text-red-300">
                  <span>Red · Critical Deviation</span>
                  <span className="font-mono-num">&gt; ±{thresholds.investigationYieldTolerancePct}%</span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Mandatory management audit: inspect khoya fat/moisture lot, flame duration, scale calibration, or unrecorded transfers.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: IMMUTABLE VERSION HISTORY */}
      {activeTab === 'versions' && (
        <div className="matrics-surface rounded-xl overflow-hidden">
          <div className="p-5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <h3 className="font-display font-bold text-base">E. Immutable Recipe Version Archive</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Every production batch links permanently to the recipe version active on that day. Past versions are never overwritten.
            </p>
          </div>

          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {/* Current Active Version */}
            <div className="p-5 space-y-3" style={{ backgroundColor: 'var(--bg-surface-muted)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-num text-sm font-bold" style={{ color: 'var(--accent-primary)' }}>
                    {recipe.version}
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Active Production Standard
                  </span>
                </div>
                <div className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  Standard Batch: {recipe.standardBatchOutputKg} kg · Expected Loss: {recipe.expectedCookingLossPct}%
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-mono-num">
                {recipe.ingredients.map((i) => (
                  <span
                    key={i.rawMaterialId}
                    className="px-2.5 py-1 rounded border"
                    style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    {i.name}: {i.quantity} {i.unit}
                  </span>
                ))}
              </div>
            </div>

            {/* Archived Versions */}
            {(recipe.versionHistory ?? []).length === 0 ? (
              <div className="p-6 text-xs" style={{ color: 'var(--text-muted)' }}>
                No prior archived versions yet. Unlock and publish an edit to create the next semantic version.
              </div>
            ) : (
              (recipe.versionHistory ?? []).map((ver) => (
                <div key={ver.version} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num text-sm font-bold">{ver.version}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Effective {ver.effectiveFrom} · Approved by {ver.approvedBy}
                      </span>
                    </div>
                    <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                      {ver.standardBatchOutputKg} kg batch · {ver.expectedCookingLossPct}% loss
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <strong>Change Reason:</strong> {ver.changeReason}
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-mono-num">
                    {ver.ingredientsSnapshot.map((i) => (
                      <span
                        key={i.rawMaterialId}
                        className="px-2.5 py-1 rounded border"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                      >
                        {i.name}: {i.quantity} {i.unit}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* GENERIC NEW PRODUCT & RECIPE BUILDER MODAL */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Create new product and master recipe"
        >
          <form
            onSubmit={handleCreateProductAndRecipe}
            className="matrics-surface rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <h3 className="font-display font-bold text-lg">Add New Product &amp; Master Recipe</h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Reusable production engine — configure any sweet, snack, or namkeen (e.g., Kesar Jalebi, Kalakand, Soan Papdi)
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-lg border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {newFormError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
                {newFormError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label htmlFor="new-prod-name" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Product Name
                </label>
                <input
                  id="new-prod-name"
                  type="text"
                  placeholder="e.g., Kesar Jalebi"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="matrics-input w-full rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="new-prod-hindi" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Local / Hindi Name
                </label>
                <input
                  id="new-prod-hindi"
                  type="text"
                  placeholder="e.g., केसर जलेबी"
                  value={newHindiName}
                  onChange={(e) => setNewHindiName(e.target.value)}
                  className="matrics-input w-full rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="new-prod-cat" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Category
                </label>
                <select
                  id="new-prod-cat"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as Product['category'])}
                  className="matrics-input w-full rounded-lg px-3 py-2"
                >
                  <option value="FESTIVE_LADOO">Festive / Fried Sweet</option>
                  <option value="MILK_SWEET">Milk / Khoya Sweet</option>
                  <option value="CASHEW_GHEE">Dry-Fruit / Ghee Sweet</option>
                  <option value="BENGALI_SYRUP">Bengali Syrup Sweet</option>
                </select>
              </div>
              <div>
                <label htmlFor="new-prod-price" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Selling Price (₹/kg)
                </label>
                <input
                  id="new-prod-price"
                  type="number"
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value) || 0)}
                  className="matrics-input w-full rounded-lg px-3 py-2 font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="new-prod-output" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Standard Batch Output (kg)
                </label>
                <input
                  id="new-prod-output"
                  type="number"
                  step="1"
                  value={newStdOutputKg}
                  onChange={(e) => setNewStdOutputKg(Number(e.target.value) || 10)}
                  className="matrics-input w-full rounded-lg px-3 py-2 font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="new-prod-loss" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Expected Process Loss (%)
                </label>
                <input
                  id="new-prod-loss"
                  type="number"
                  step="0.5"
                  value={newCookingLossPct}
                  onChange={(e) => setNewCookingLossPct(Number(e.target.value) || 5)}
                  className="matrics-input w-full rounded-lg px-3 py-2 font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="new-prod-shelf" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Shelf Life (days)
                </label>
                <input
                  id="new-prod-shelf"
                  type="number"
                  value={newShelfLife}
                  onChange={(e) => setNewShelfLife(Number(e.target.value) || 3)}
                  className="matrics-input w-full rounded-lg px-3 py-2 font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="new-prod-eq" className="block font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Primary Equipment / Vessel
                </label>
                <input
                  id="new-prod-eq"
                  type="text"
                  value={newEquipment}
                  onChange={(e) => setNewEquipment(e.target.value)}
                  className="matrics-input w-full rounded-lg px-3 py-2"
                />
              </div>
            </div>

            {/* Dynamic BOM Ingredient Lines */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold">Master BOM Ingredients (for {newStdOutputKg} kg batch)</div>
                <button
                  type="button"
                  onClick={() =>
                    setNewIngredients((prev) => [
                      ...prev,
                      {
                        rawMaterialId: state.rawMaterials[0]?.id ?? 'rm-khoya',
                        quantity: 1,
                        allowedVariancePct: 3,
                        usageRole: 'DIRECT',
                      },
                    ])
                  }
                  className="text-xs font-semibold inline-flex items-center gap-1"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add Ingredient
                </button>
              </div>

              <div className="space-y-2">
                {newIngredients.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      aria-label={`Ingredient ${idx + 1}`}
                      value={row.rawMaterialId}
                      onChange={(e) =>
                        setNewIngredients((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, rawMaterialId: e.target.value } : item
                          )
                        )
                      }
                      className="col-span-5 matrics-input rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      {state.rawMaterials.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.name} ({rm.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.1"
                      aria-label={`Ingredient ${idx + 1} quantity`}
                      value={row.quantity}
                      onChange={(e) =>
                        setNewIngredients((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, quantity: Number(e.target.value) || 0 } : item
                          )
                        )
                      }
                      className="col-span-2 matrics-input rounded-lg px-2 py-1.5 text-xs font-mono-num text-right"
                    />
                    <select
                      aria-label={`Ingredient ${idx + 1} role`}
                      value={row.usageRole}
                      onChange={(e) =>
                        setNewIngredients((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, usageRole: e.target.value as IngredientUsageRole }
                              : item
                          )
                        )
                      }
                      className="col-span-4 matrics-input rounded-lg px-2 py-1.5 text-xs"
                    >
                      <option value="DIRECT">Direct</option>
                      <option value="INTERMEDIATE">Intermediate Base</option>
                      <option value="FLAVOUR_NONLINEAR">Non-linear Aromatic</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove ingredient ${idx + 1}`}
                      onClick={() =>
                        setNewIngredients((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 p-1.5 rounded hover:bg-red-500/10 text-red-600 dark:text-red-400 flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 rounded-lg border text-xs font-semibold"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg text-xs font-semibold matrics-accent-btn"
              >
                Create Master Recipe (v1.0)
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
