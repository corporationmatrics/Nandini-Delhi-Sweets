import { useCallback, useEffect, useRef, useState } from 'react';
import {
  calculateShiftReconciliation,
  computeExpectedBranchShiftTotals,
} from '../engine/accountingExport';
import type { StaffRole } from '../engine/firestoreValidation';
import { addDays, analyzeBatchVariance, calculateStandardRecipeCost } from '../engine/ledger';
import { bumpRecipeVersion } from '../engine/productionControl';
import { INITIAL_BUSINESS_STATE } from '../engine/seedData';
import type {
  BatchReviewStatus,
  BatchStageMeasurement,
  BranchId,
  BranchTransfer,
  BulkOrder,
  BusinessState,
  ExpenseRecord,
  MarketingCampaign,
  PaymentMethod,
  Product,
  ProductionBatch,
  Recipe,
  SaleLineItem,
  SalesChannel,
  SalesInvoice,
  ShiftClosingLabel,
  ShiftClosingRecord,
  StockLedgerEntry,
  ThemeMode,
} from '../engine/types';
import {
  cloudAddBulkOrder,
  cloudAddCampaign,
  cloudAddExpense,
  cloudConfirmTransferReceipt,
  cloudCreateProductAndRecipe,
  cloudCreateTransfer,
  cloudDispatchTransfer,
  cloudRecordLedgerEntry,
  cloudRecordProductionBatch,
  cloudRecordPurchaseGRN,
  cloudRecordSale,
  cloudRecordShiftClosing,
  cloudResetShopToSeed,
  cloudReviewProductionBatch,
  cloudToggleRecipeLock,
  cloudUpdateBulkOrderStatus,
  cloudUpdateRecipe,
  subscribeToShopState,
  type ShopAuthContext,
} from '../lib/firestoreRepo';

const STORAGE_KEY = 'mithaimatrics_erp_state_v1';
const THEME_KEY = 'mithaimatrics_theme_v1';

export interface CloudSyncOptions {
  shopAuthContext: ShopAuthContext | null;
  role: StaffRole | null;
  isBootstrappedOwner: boolean;
  onSyncError?: (message: string) => void;
}

function loadInitialState(): BusinessState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BusinessState;
      if (parsed && Array.isArray(parsed.ledger) && Array.isArray(parsed.products)) {
        const seedRecipeMap = new Map(INITIAL_BUSINESS_STATE.recipes.map((r) => [r.id, r]));
        const hydratedRecipes = parsed.recipes.map((r) => {
          const seed = seedRecipeMap.get(r.id);
          if (!seed) return r;
          return {
            ...seed,
            ...r,
            processSteps: r.processSteps ?? seed.processSteps,
            qualityStandards: r.qualityStandards ?? seed.qualityStandards,
            controlThresholds: r.controlThresholds ?? seed.controlThresholds,
            versionHistory: r.versionHistory ?? seed.versionHistory,
          };
        });
        return {
          ...parsed,
          recipes: hydratedRecipes,
          shiftClosings: Array.isArray(parsed.shiftClosings)
            ? parsed.shiftClosings
            : INITIAL_BUSINESS_STATE.shiftClosings,
        };
      }
    }
  } catch {
    // Fallback to deterministic seed data
  }
  return INITIAL_BUSINESS_STATE;
}

function nowTimestamp(todayDate: string): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${todayDate} ${hh}:${mm}`;
}

export function useBusinessStore(cloudOptions?: CloudSyncOptions) {
  const [state, setState] = useState<BusinessState>(loadInitialState);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY) as ThemeMode | null;
      if (saved === 'studio' || saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'studio';
  });

  const cloudCtxRef = useRef<ShopAuthContext | null>(cloudOptions?.shopAuthContext ?? null);
  cloudCtxRef.current = cloudOptions?.shopAuthContext ?? null;

  const onSyncErrorRef = useRef(cloudOptions?.onSyncError);
  onSyncErrorRef.current = cloudOptions?.onSyncError;

  const stateRef = useRef(state);
  stateRef.current = state;

  const runCloudWrite = useCallback((task: () => Promise<void>) => {
    task().catch((err) => {
      const msg = err instanceof Error ? err.message : 'Cloud sync write failed.';
      onSyncErrorRef.current?.(msg);
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist local demo state only when not connected to live Firestore cloud sync
  useEffect(() => {
    if (cloudOptions?.shopAuthContext) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state, cloudOptions?.shopAuthContext]);

  // Subscribe to real-time Firestore collections when signed in as active staff
  const actorUid = cloudOptions?.shopAuthContext?.actorUid ?? null;
  const role = cloudOptions?.role ?? null;
  const isBootstrappedOwner = Boolean(cloudOptions?.isBootstrappedOwner);

  useEffect(() => {
    if (!actorUid || !role) return;
    const unsub = subscribeToShopState(
      actorUid,
      role,
      isBootstrappedOwner,
      (partial) => {
        setState((prev) => ({
          ...prev,
          ...partial,
        }));
      }
    );
    return () => unsub();
  }, [actorUid, role, isBootstrappedOwner]);

  const resetDemoData = useCallback(() => {
    const ctx = cloudCtxRef.current;
    if (ctx) {
      runCloudWrite(() => cloudResetShopToSeed(ctx.ownerUid));
      return;
    }
    setState(INITIAL_BUSINESS_STATE);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [runCloudWrite]);

  /**
   * 1. Record POS Sale -> appends SALE ledger movements & creates SalesInvoice
   */
  const recordSale = useCallback(
    (params: {
      branchId: BranchId;
      channel: SalesChannel;
      customerName: string;
      customerPhone?: string;
      paymentMethod: PaymentMethod;
      cashier: string;
      deliveryAndPackagingExtraINR: number;
      items: SaleLineItem[];
    }) => {
      const prev = stateRef.current;
      const invNum = 408 + prev.sales.length;
      const invoiceId = `INV-2026-${invNum}`;
      const ts = nowTimestamp(prev.todayDate);

      const subtotalINR = Math.round(
        params.items.reduce((s, i) => s + i.quantityKg * i.unitPriceINR, 0)
      );
      const discountINR = Math.round(
        params.items.reduce(
          (s, i) => s + i.quantityKg * i.unitPriceINR * (i.discountPct / 100),
          0
        )
      );
      const taxable = subtotalINR - discountINR;
      const gstINR = Math.round(taxable * 0.05);
      const totalINR = taxable + gstINR;

      const invoice: SalesInvoice = {
        id: invoiceId,
        timestamp: ts,
        branchId: params.branchId,
        channel: params.channel,
        customerName: params.customerName.trim() || 'Walk-in Customer',
        customerPhone: params.customerPhone?.trim() || undefined,
        items: params.items,
        subtotalINR,
        discountINR,
        gstINR,
        deliveryAndPackagingExtraINR: params.deliveryAndPackagingExtraINR,
        totalINR,
        paymentMethod: params.paymentMethod,
        cashier: params.cashier,
      };

      const nowMs = Date.now();
      const newLedgerEntries: StockLedgerEntry[] = params.items.map((item, idx) => ({
        id: `LED-${nowMs}-${idx}`,
        timestamp: ts,
        type: 'SALE',
        itemKind: 'FINISHED_GOOD',
        itemId: item.productId,
        itemName: item.productName,
        branchId: params.branchId,
        quantityDelta: -item.quantityKg,
        unit: 'kg',
        unitCostINR:
          item.quantityKg > 0
            ? Math.round((item.lineCostINR / item.quantityKg) * 100) / 100
            : 0,
        batchId: item.batchId,
        referenceId: invoiceId,
        actor: params.cashier,
        note: `${params.channel} sale to ${invoice.customerName}`,
      }));

      setState((cur) => ({
        ...cur,
        sales: [invoice, ...cur.sales],
        ledger: [...newLedgerEntries, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudRecordSale(ctx, invoice, newLedgerEntries));
      }
      return invoiceId;
    },
    [runCloudWrite]
  );

  /**
   * 2. Record Production Batch -> appends PRODUCTION_CONSUMPTION + PRODUCTION_OUTPUT into central ledger
   */
  const recordProductionBatch = useCallback(
    (params: {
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
    }) => {
      const prev = stateRef.current;
      const product = prev.products.find((p) => p.id === params.productId);
      const recipe = prev.recipes.find((r) => r.productId === params.productId);
      if (!product || !recipe) return '';

      const seq = String(prev.batches.length + 1).padStart(2, '0');
      const batchId = `BCH-${prev.todayDate.replace(/-/g, '')}-${seq}`;
      const ts = nowTimestamp(prev.todayDate);
      const expiryDate = addDays(prev.todayDate, product.shelfLifeDays);
      const scale = params.expectedOutputKg / (recipe.standardBatchOutputKg || 1);

      const rmMap = new Map(prev.rawMaterials.map((rm) => [rm.id, rm]));
      const stdBreakdown = calculateStandardRecipeCost(recipe, product, prev.rawMaterials);

      const ingredientsUsed = recipe.ingredients.map((ing) => {
        const rm = rmMap.get(ing.rawMaterialId);
        const actualEntry = params.actualIngredients.find(
          (a) => a.rawMaterialId === ing.rawMaterialId
        );
        const standardQty = Math.round(ing.quantity * scale * 100) / 100;
        const actualQty = actualEntry ? actualEntry.actualQty : standardQty;
        return {
          rawMaterialId: ing.rawMaterialId,
          name: ing.name,
          unit: ing.unit,
          standardQty,
          issuedQty: actualEntry?.issuedQty ?? actualQty,
          returnedQty: actualEntry?.returnedQty ?? 0,
          preProductionSpillQty: actualEntry?.preProductionSpillQty ?? 0,
          actualQty,
          unitCostINR: rm?.costPerUnitINR ?? 0,
          materialLotId: actualEntry?.materialLotId || `LOT-${prev.todayDate.replace(/-/g, '')}`,
        };
      });

      const ingredientCostsINR = ingredientsUsed.reduce(
        (sum, i) => sum + i.actualQty * i.unitCostINR,
        0
      );
      const conversionPerKg =
        recipe.labourCostPerKg +
        recipe.fuelElectricityPerKg +
        recipe.packagingCostPerKg +
        recipe.otherIngredientCostPerKg;

      const variance = analyzeBatchVariance({
        expectedOutputKg: params.expectedOutputKg,
        actualOutputKg: params.actualOutputKg,
        cookingLossKg: params.cookingLossKg,
        handlingLossKg: params.handlingLossKg,
        ingredientCostsINR,
        conversionCostPerKg: conversionPerKg,
      });

      const rejectedKg = Math.max(0, params.rejectedOutputKg ?? 0);
      const reworkKg = Math.max(0, params.reworkOutputKg ?? params.reusableByProductKg ?? 0);
      const adjustedUnexplained = Math.max(
        0,
        Math.round((variance.unexplainedVarianceKg - rejectedKg - reworkKg) * 100) / 100
      );

      const needsReview =
        adjustedUnexplained > params.expectedOutputKg * 0.02 ||
        rejectedKg > 0 ||
        variance.varianceAlert;

      const batch: ProductionBatch = {
        id: batchId,
        productId: product.id,
        productName: product.name,
        recipeVersion: recipe.version,
        branchId: 'MAIN',
        mfgDate: prev.todayDate,
        expiryDate,
        shiftLabel: params.shiftLabel ?? 'MORNING',
        equipmentId:
          params.equipmentId ?? recipe.processSteps?.[0]?.equipment ?? 'Heavy Brass Kadhai #1',
        headHalwai: params.headHalwai.trim() || 'Master Rameshwar Sahu',
        tareWeightKg: params.tareWeightKg ?? 2.0,
        scaleCalibrated: params.scaleCalibrated ?? true,
        expectedOutputKg: params.expectedOutputKg,
        actualOutputKg: params.actualOutputKg,
        rejectedOutputKg: rejectedKg,
        reworkOutputKg: reworkKg,
        cookingLossKg: params.cookingLossKg,
        handlingLossKg: params.handlingLossKg,
        unexplainedVarianceKg: adjustedUnexplained,
        reusableByProductKg: reworkKg,
        stageMeasurements: params.stageMeasurements,
        processDeviationNote: params.processDeviationNote?.trim() || undefined,
        reviewStatus: needsReview ? 'PENDING_REVIEW' : 'APPROVED',
        ingredientsUsed,
        totalBatchCostINR: variance.totalBatchCostINR,
        actualCostPerKg: variance.actualCostPerKg,
        standardCostPerKg: stdBreakdown.totalProductionCostPerKg,
        status: 'COMPLETED',
      };

      const nowMs = Date.now();
      const consumptionEntries: StockLedgerEntry[] = ingredientsUsed.map((ing, idx) => ({
        id: `LED-${nowMs}-C${idx}`,
        timestamp: ts,
        type: 'PRODUCTION_CONSUMPTION',
        itemKind: 'RAW_MATERIAL',
        itemId: ing.rawMaterialId,
        itemName: ing.name,
        branchId: 'MAIN',
        quantityDelta: -ing.actualQty,
        unit: ing.unit,
        unitCostINR: ing.unitCostINR,
        batchId,
        actor: batch.headHalwai,
        note: `Batch ${batchId} (${product.name} ${recipe.version}) actual consumption (Lot ${ing.materialLotId})`,
      }));

      const outputEntry: StockLedgerEntry = {
        id: `LED-${nowMs}-OUT`,
        timestamp: ts,
        type: 'PRODUCTION_OUTPUT',
        itemKind: 'FINISHED_GOOD',
        itemId: product.id,
        itemName: product.name,
        branchId: 'MAIN',
        quantityDelta: params.actualOutputKg,
        unit: 'kg',
        unitCostINR: variance.actualCostPerKg,
        batchId,
        mfgDate: prev.todayDate,
        expiryDate,
        actor: batch.headHalwai,
        note: `Produced ${params.actualOutputKg} kg good output (Recipe ${recipe.version}, Rejected ${rejectedKg} kg, Rework ${reworkKg} kg, Unexplained ${adjustedUnexplained} kg)`,
      };

      setState((cur) => ({
        ...cur,
        batches: [batch, ...cur.batches],
        ledger: [outputEntry, ...consumptionEntries, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() =>
          cloudRecordProductionBatch(ctx, batch, [outputEntry, ...consumptionEntries])
        );
      }
      return batchId;
    },
    [runCloudWrite]
  );

  const reviewProductionBatch = useCallback(
    (
      batchId: string,
      reviewStatus: BatchReviewStatus,
      supervisorName: string,
      supervisorNote: string
    ) => {
      const cleanName = supervisorName.trim() || 'Rajeshwari Verma';
      const cleanNote = supervisorNote.trim() || undefined;
      setState((prev) => ({
        ...prev,
        batches: prev.batches.map((b) =>
          b.id === batchId
            ? {
                ...b,
                reviewStatus,
                supervisorName: cleanName,
                supervisorNote: cleanNote,
              }
            : b
        ),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite(() =>
          cloudReviewProductionBatch(batchId, reviewStatus, cleanName, cleanNote)
        );
      }
    },
    [runCloudWrite]
  );

  /**
   * 3. Receive Raw Material Purchase (GRN) -> appends PURCHASE_RECEIPT to ledger
   */
  const recordPurchaseGRN = useCallback(
    (params: {
      rawMaterialId: string;
      quantity: number;
      unitCostINR: number;
      supplierName: string;
      note?: string;
    }) => {
      const prev = stateRef.current;
      const rm = prev.rawMaterials.find((r) => r.id === params.rawMaterialId);
      if (!rm || params.quantity <= 0) return;
      const ts = nowTimestamp(prev.todayDate);
      const grnId = `GRN-${905 + prev.ledger.filter((l) => l.type === 'PURCHASE_RECEIPT').length}`;

      const entry: StockLedgerEntry = {
        id: `LED-${Date.now()}-GRN`,
        timestamp: ts,
        type: 'PURCHASE_RECEIPT',
        itemKind: 'RAW_MATERIAL',
        itemId: rm.id,
        itemName: rm.name,
        branchId: 'MAIN',
        quantityDelta: params.quantity,
        unit: rm.unit,
        unitCostINR: params.unitCostINR,
        referenceId: grnId,
        actor: 'Rajeshwari Verma',
        note: params.note?.trim() || `Received from ${params.supplierName}`,
      };

      setState((cur) => ({
        ...cur,
        rawMaterials: cur.rawMaterials.map((item) =>
          item.id === rm.id ? { ...item, costPerUnitINR: params.unitCostINR } : item
        ),
        ledger: [entry, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudRecordPurchaseGRN(ctx, rm.id, params.unitCostINR, entry));
      }
    },
    [runCloudWrite]
  );

  /**
   * 4. Record Wastage or Customer Return -> appends WASTAGE or RETURN to ledger
   */
  const recordWastageOrReturn = useCallback(
    (params: {
      type: 'WASTAGE' | 'RETURN';
      branchId: BranchId;
      productId: string;
      batchId: string;
      quantityKg: number;
      unitCostINR: number;
      reason: string;
      actor: string;
    }) => {
      const prev = stateRef.current;
      const product = prev.products.find((p) => p.id === params.productId);
      if (!product || params.quantityKg <= 0) return;
      const ts = nowTimestamp(prev.todayDate);
      const refPrefix = params.type === 'WASTAGE' ? 'WST' : 'RET';

      const entry: StockLedgerEntry = {
        id: `LED-${Date.now()}-${refPrefix}`,
        timestamp: ts,
        type: params.type,
        itemKind: 'FINISHED_GOOD',
        itemId: product.id,
        itemName: product.name,
        branchId: params.branchId,
        quantityDelta: -params.quantityKg,
        unit: 'kg',
        unitCostINR: params.unitCostINR,
        batchId: params.batchId,
        referenceId: `${refPrefix}-${Math.floor(110 + Math.random() * 880)}`,
        actor: params.actor,
        note: params.reason.trim() || `${params.type} recorded`,
      };

      setState((cur) => ({
        ...cur,
        ledger: [entry, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudRecordLedgerEntry(ctx, entry));
      }
    },
    [runCloudWrite]
  );

  /**
   * 5. Inter-branch Transfer Lifecycle (Strict control: request never alters stock!)
   */
  const createTransferRequest = useCallback(
    (params: {
      toBranchId: BranchId;
      productId: string;
      batchId: string;
      mfgDate: string;
      expiryDate: string;
      requestedQtyKg: number;
      transferCostINR: number;
      requestedBy: string;
    }) => {
      const prev = stateRef.current;
      const product = prev.products.find((p) => p.id === params.productId);
      if (!product || params.requestedQtyKg <= 0) return;
      const seq = String(prev.transfers.length + 1).padStart(2, '0');
      const trf: BranchTransfer = {
        id: `TRF-${prev.todayDate.replace(/-/g, '')}-${seq}`,
        createdAt: nowTimestamp(prev.todayDate),
        fromBranchId: 'MAIN',
        toBranchId: params.toBranchId,
        productId: product.id,
        productName: product.name,
        batchId: params.batchId,
        mfgDate: params.mfgDate,
        expiryDate: params.expiryDate,
        requestedQtyKg: params.requestedQtyKg,
        dispatchedQtyKg: 0,
        receivedQtyKg: 0,
        shortageOrDamageKg: 0,
        transferCostINR: params.transferCostINR,
        status: 'REQUESTED',
        requestedBy: params.requestedBy,
      };

      setState((cur) => ({
        ...cur,
        transfers: [trf, ...cur.transfers],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudCreateTransfer(ctx, trf));
      }
    },
    [runCloudWrite]
  );

  const approveAndDispatchTransfer = useCallback(
    (transferId: string, dispatchedQtyKg: number, approvedBy: string) => {
      const prev = stateRef.current;
      const trf = prev.transfers.find((t) => t.id === transferId);
      if (!trf || trf.status !== 'REQUESTED' || dispatchedQtyKg <= 0) return;
      const ts = nowTimestamp(prev.todayDate);
      const batch = prev.batches.find((b) => b.id === trf.batchId);
      const unitCost = batch?.actualCostPerKg ?? 350;

      const outEntry: StockLedgerEntry = {
        id: `LED-${Date.now()}-TOUT`,
        timestamp: ts,
        type: 'TRANSFER_OUT',
        itemKind: 'FINISHED_GOOD',
        itemId: trf.productId,
        itemName: trf.productName,
        branchId: trf.fromBranchId,
        quantityDelta: -dispatchedQtyKg,
        unit: 'kg',
        unitCostINR: unitCost,
        batchId: trf.batchId,
        mfgDate: trf.mfgDate,
        expiryDate: trf.expiryDate,
        referenceId: trf.id,
        actor: approvedBy,
        note: `Central manager approved & dispatched ${dispatchedQtyKg} kg to ${trf.toBranchId}`,
      };

      setState((cur) => ({
        ...cur,
        transfers: cur.transfers.map((t) =>
          t.id === transferId
            ? {
                ...t,
                dispatchedQtyKg,
                approvedBy,
                status: 'DISPATCHED',
              }
            : t
        ),
        ledger: [outEntry, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() =>
          cloudDispatchTransfer(ctx, transferId, dispatchedQtyKg, approvedBy, outEntry)
        );
      }
    },
    [runCloudWrite]
  );

  const confirmTransferReceipt = useCallback(
    (
      transferId: string,
      receivedQtyKg: number,
      receivedBy: string,
      disputeNote?: string
    ) => {
      const prev = stateRef.current;
      const trf = prev.transfers.find((t) => t.id === transferId);
      if (!trf || trf.status !== 'DISPATCHED') return;
      const clampedReceived = Math.max(0, Math.min(receivedQtyKg, trf.dispatchedQtyKg));
      const shortage = Math.round((trf.dispatchedQtyKg - clampedReceived) * 100) / 100;
      const ts = nowTimestamp(prev.todayDate);
      const batch = prev.batches.find((b) => b.id === trf.batchId);
      const unitCost = batch?.actualCostPerKg ?? 350;

      const nowMs = Date.now();
      const newEntries: StockLedgerEntry[] = [];
      if (clampedReceived > 0) {
        newEntries.push({
          id: `LED-${nowMs}-TIN`,
          timestamp: ts,
          type: 'TRANSFER_IN',
          itemKind: 'FINISHED_GOOD',
          itemId: trf.productId,
          itemName: trf.productName,
          branchId: trf.toBranchId,
          quantityDelta: clampedReceived,
          unit: 'kg',
          unitCostINR: unitCost,
          batchId: trf.batchId,
          mfgDate: trf.mfgDate,
          expiryDate: trf.expiryDate,
          referenceId: trf.id,
          actor: receivedBy,
          note: `Confirmed receipt of ${clampedReceived} kg (of ${trf.dispatchedQtyKg} kg dispatched)`,
        });
      }
      if (shortage > 0) {
        newEntries.push({
          id: `LED-${nowMs}-TLOSS`,
          timestamp: ts,
          type: 'TRANSIT_LOSS',
          itemKind: 'FINISHED_GOOD',
          itemId: trf.productId,
          itemName: trf.productName,
          branchId: trf.toBranchId,
          quantityDelta: -shortage,
          unit: 'kg',
          unitCostINR: unitCost,
          batchId: trf.batchId,
          referenceId: trf.id,
          actor: receivedBy,
          note: disputeNote?.trim() || `Transit shortage / damage (${shortage} kg)`,
        });
      }

      const nextStatus: 'RECONCILED' | 'DISPUTED' = shortage > 0 ? 'DISPUTED' : 'RECONCILED';
      const cleanNote = disputeNote?.trim() || undefined;

      setState((cur) => ({
        ...cur,
        transfers: cur.transfers.map((t) =>
          t.id === transferId
            ? {
                ...t,
                receivedQtyKg: clampedReceived,
                shortageOrDamageKg: shortage,
                receivedBy,
                disputeNote: cleanNote,
                status: nextStatus,
              }
            : t
        ),
        ledger: [...newEntries, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() =>
          cloudConfirmTransferReceipt(
            ctx,
            transferId,
            {
              receivedQtyKg: clampedReceived,
              shortageOrDamageKg: shortage,
              receivedBy,
              disputeNote: cleanNote,
              status: nextStatus,
            },
            newEntries
          )
        );
      }
    },
    [runCloudWrite]
  );

  /**
   * 6. Update Recipe BOM -> Creates a new recipe version & archives prior snapshot
   */
  const updateRecipe = useCallback(
    (updated: Recipe, meta?: { changeReason?: string; approvedBy?: string }) => {
      const prev = stateRef.current;
      const existing = prev.recipes.find((r) => r.id === updated.id);
      if (!existing) return;

      const nextVersion = bumpRecipeVersion(existing.version);
      const archivedRecord = {
        version: existing.version,
        effectiveFrom: prev.todayDate,
        approvedBy: meta?.approvedBy?.trim() || 'Rajeshwari Verma',
        changeReason: meta?.changeReason?.trim() || 'Standard BOM formula update',
        standardBatchOutputKg: existing.standardBatchOutputKg,
        expectedCookingLossPct: existing.expectedCookingLossPct,
        ingredientsSnapshot: existing.ingredients.map((ing) => ({ ...ing })),
      };
      const versionedRecipe: Recipe = {
        ...updated,
        version: nextVersion,
        versionHistory: [archivedRecord, ...(existing.versionHistory ?? [])],
      };

      setState((cur) => ({
        ...cur,
        recipes: cur.recipes.map((r) => (r.id === updated.id ? versionedRecipe : r)),
      }));

      if (cloudCtxRef.current) {
        runCloudWrite(() => cloudUpdateRecipe(versionedRecipe));
      }
    },
    [runCloudWrite]
  );

  const toggleRecipeLock = useCallback(
    (recipeId: string) => {
      const existing = stateRef.current.recipes.find((r) => r.id === recipeId);
      if (!existing) return;
      const nextLocked = !existing.locked;
      setState((cur) => ({
        ...cur,
        recipes: cur.recipes.map((r) => (r.id === recipeId ? { ...r, locked: nextLocked } : r)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite(() => cloudToggleRecipeLock(recipeId, nextLocked));
      }
    },
    [runCloudWrite]
  );

  const createProductAndRecipe = useCallback(
    (params: { product: Omit<Product, 'id'>; recipe: Omit<Recipe, 'id' | 'productId'> }) => {
      const slug = params.product.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const productId = `prod-${slug || Date.now()}-${Math.floor(10 + Math.random() * 89)}`;
      const recipeId = `rec-${slug || Date.now()}-v1`;

      const newProduct: Product = { ...params.product, id: productId };
      const newRecipe: Recipe = {
        ...params.recipe,
        id: recipeId,
        productId,
        version: params.recipe.version || 'v1.0',
        versionHistory: [],
      };

      setState((cur) => ({
        ...cur,
        products: [...cur.products, newProduct],
        recipes: [...cur.recipes, newRecipe],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudCreateProductAndRecipe(ctx, newProduct, newRecipe));
      }
      return productId;
    },
    [runCloudWrite]
  );

  /**
   * 7. Add Marketing Campaign
   */
  const addCampaign = useCallback(
    (campaign: Omit<MarketingCampaign, 'id'>) => {
      const newCampaign: MarketingCampaign = {
        ...campaign,
        id: `cmp-${Date.now()}`,
      };
      setState((cur) => ({
        ...cur,
        campaigns: [newCampaign, ...cur.campaigns],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudAddCampaign(ctx, newCampaign));
      }
    },
    [runCloudWrite]
  );

  /**
   * 8. Record Operating Expense
   */
  const addExpense = useCallback(
    (expense: Omit<ExpenseRecord, 'id'>) => {
      const newExpense: ExpenseRecord = {
        ...expense,
        id: `EXP-${stateRef.current.expenses.length + 10}-${Date.now().toString().slice(-4)}`,
      };
      setState((cur) => ({
        ...cur,
        expenses: [newExpense, ...cur.expenses],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudAddExpense(ctx, newExpense));
      }
    },
    [runCloudWrite]
  );

  /**
   * 9. Book Wedding / Festival Bulk Order & Progress Production Status
   */
  const addBulkOrder = useCallback(
    (params: {
      eventName: string;
      customerName: string;
      branchId: BranchId;
      dueDate: string;
      productId: string;
      quantityKg: number;
      advancePaidINR: number;
    }) => {
      const prev = stateRef.current;
      const product = prev.products.find((p) => p.id === params.productId);
      if (!product || params.quantityKg <= 0) return '';
      const seq = 905 + prev.bulkOrders.length;
      const orderId = `BLK-${seq}-${Date.now().toString().slice(-3)}`;
      const totalValueINR = Math.round(params.quantityKg * product.sellingPricePerKg);
      const clampedAdvance = Math.max(0, Math.min(totalValueINR, Math.round(params.advancePaidINR)));

      const newOrder: BulkOrder = {
        id: orderId,
        eventName: params.eventName.trim() || 'Festival Bulk Order',
        customerName: params.customerName.trim() || 'Walk-in Client',
        branchId: params.branchId,
        dueDate: params.dueDate || prev.todayDate,
        productId: product.id,
        productName: product.name,
        quantityKg: Math.round(params.quantityKg * 100) / 100,
        advancePaidINR: clampedAdvance,
        totalValueINR,
        status: 'CONFIRMED',
      };

      setState((cur) => ({
        ...cur,
        bulkOrders: [newOrder, ...cur.bulkOrders],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudAddBulkOrder(ctx, newOrder));
      }
      return orderId;
    },
    [runCloudWrite]
  );

  const updateBulkOrderStatus = useCallback(
    (orderId: string, status: BulkOrder['status']) => {
      setState((cur) => ({
        ...cur,
        bulkOrders: cur.bulkOrders.map((ord) =>
          ord.id === orderId ? { ...ord, status } : ord
        ),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite(() => cloudUpdateBulkOrderStatus(orderId, status));
      }
    },
    [runCloudWrite]
  );

  /**
   * 10. Post Daily Shift Closing (Z-Report Drawer Reconciliation)
   */
  const recordShiftClosing = useCallback(
    (params: {
      branchId: BranchId;
      dateFilter: string | 'ALL';
      shiftLabel: ShiftClosingLabel;
      closedBy: string;
      openingCashFloatINR: number;
      countedCashINR: number;
      countedUpiINR: number;
      countedCardINR: number;
      notes?: string;
    }): ShiftClosingRecord => {
      const prev = stateRef.current;
      const expected = computeExpectedBranchShiftTotals(
        prev.sales,
        prev.expenses,
        params.branchId,
        params.dateFilter
      );
      const reconciliation = calculateShiftReconciliation({
        openingCashFloatINR: Math.max(0, params.openingCashFloatINR),
        expectedCashSalesINR: expected.expectedCashSalesINR,
        cashExpensesINR: expected.cashExpensesINR,
        countedCashINR: Math.max(0, params.countedCashINR),
        expectedUpiINR: expected.expectedUpiINR,
        expectedCardINR: expected.expectedCardINR,
        countedUpiINR: Math.max(0, params.countedUpiINR),
        countedCardINR: Math.max(0, params.countedCardINR),
      });

      const reportDate = params.dateFilter === 'ALL' ? prev.todayDate : params.dateFilter;
      const seq = String(prev.shiftClosings.length + 1).padStart(2, '0');
      const closing: ShiftClosingRecord = {
        id: `ZRP-${reportDate.replace(/-/g, '')}-${params.branchId}-${seq}`,
        date: reportDate,
        closedAt: nowTimestamp(prev.todayDate),
        branchId: params.branchId,
        shiftLabel: params.shiftLabel,
        closedBy: params.closedBy.trim() || 'Counter Manager',
        openingCashFloatINR: Math.max(0, Math.round(params.openingCashFloatINR)),
        expectedCashSalesINR: expected.expectedCashSalesINR,
        expectedUpiINR: expected.expectedUpiINR,
        expectedCardINR: expected.expectedCardINR,
        expectedBankTransferINR: expected.expectedBankTransferINR,
        cashExpensesINR: expected.cashExpensesINR,
        expectedDrawerCashINR: reconciliation.expectedDrawerCashINR,
        countedCashINR: Math.max(0, Math.round(params.countedCashINR)),
        countedUpiINR: Math.max(0, Math.round(params.countedUpiINR)),
        countedCardINR: Math.max(0, Math.round(params.countedCardINR)),
        cashVarianceINR: reconciliation.cashVarianceINR,
        digitalVarianceINR: reconciliation.digitalVarianceINR,
        totalSalesINR: expected.totalSalesINR,
        totalGstINR: expected.totalGstINR,
        invoiceCount: expected.invoiceCount,
        status: reconciliation.status,
        notes: params.notes?.trim() || undefined,
      };

      setState((cur) => ({
        ...cur,
        shiftClosings: [closing, ...cur.shiftClosings],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite(() => cloudRecordShiftClosing(ctx, closing));
      }
      return closing;
    },
    [runCloudWrite]
  );

  return {
    state,
    theme,
    setTheme,
    resetDemoData,
    recordSale,
    recordProductionBatch,
    reviewProductionBatch,
    recordPurchaseGRN,
    recordWastageOrReturn,
    createTransferRequest,
    approveAndDispatchTransfer,
    confirmTransferReceipt,
    updateRecipe,
    toggleRecipeLock,
    createProductAndRecipe,
    addCampaign,
    addExpense,
    addBulkOrder,
    updateBulkOrderStatus,
    recordShiftClosing,
  };
}
