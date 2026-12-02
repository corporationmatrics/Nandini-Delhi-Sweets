import { useCallback, useEffect, useRef, useState } from 'react';
import {
  calculateShiftReconciliation,
  computeExpectedBranchShiftTotals,
} from '../engine/accountingExport';
import { getTodayIsoDate } from '../engine/dateUtils';
import {
  emailToInviteId,
  normalizeInviteEmail,
  type StaffRole,
} from '../engine/firestoreValidation';
import { addDays, analyzeBatchVariance, calculateStandardRecipeCost } from '../engine/ledger';
import { bumpRecipeVersion } from '../engine/productionControl';
import { buildPublicCatalogSnapshot, isValidRazorpayUrl } from '../engine/publicCatalog';
import { buildInitialBusinessState } from '../engine/seedData';
import { calculateInvoiceTax, generateBranchIdFromName } from '../engine/shopOperations';
import {
  buildClearedGoLiveState,
  formatInvoiceId,
  sanitizeInvoicePrefix,
  type GoLiveClearOptions,
} from '../engine/shopSetup';
import type {
  BatchReviewStatus,
  BatchStageMeasurement,
  Branch,
  BranchId,
  BranchTransfer,
  BulkOrder,
  BusinessState,
  CustomerProfile,
  ExpenseRecord,
  GwalaPayoutEntry,
  GwalaProfile,
  MarketingCampaign,
  MilkDeliveryEntry,
  PaymentMethod,
  Product,
  ProductionBatch,
  RawMaterial,
  Recipe,
  SaleLineItem,
  SalesChannel,
  SalesInvoice,
  ShiftClosingLabel,
  ShiftClosingRecord,
  StaffInviteRecord,
  StockLedgerEntry,
  StorefrontOrder,
  StorefrontPaymentMode,
  StorefrontPaymentStatus,
  Supplier,
  TaxScheme,
  ThemeMode,
  UdhaarTransaction,
} from '../engine/types';
import type {
  ShopAuthContext,
  ShopProfileUpdatePayload,
} from '../lib/firestoreRepo';

type FirestoreRepoModule = typeof import('../lib/firestoreRepo');
let firestoreRepoPromise: Promise<FirestoreRepoModule> | null = null;
function loadFirestoreRepo(): Promise<FirestoreRepoModule> {
  if (!firestoreRepoPromise) {
    firestoreRepoPromise = import('../lib/firestoreRepo');
  }
  return firestoreRepoPromise;
}

const STORAGE_KEY = 'mithaimatrics_erp_state_v2';
const THEME_KEY = 'mithaimatrics_theme_v1';

export interface CloudSyncOptions {
  shopAuthContext: ShopAuthContext | null;
  role: StaffRole | null;
  isBootstrappedOwner: boolean;
  onSyncError?: (message: string) => void;
}

function loadInitialState(): BusinessState {
  const liveToday = getTodayIsoDate();
  const freshSeed = buildInitialBusinessState(liveToday);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BusinessState;
      if (parsed && Array.isArray(parsed.ledger) && Array.isArray(parsed.products)) {
        const seedRecipeMap = new Map(freshSeed.recipes.map((r) => [r.id, r]));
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
          ...freshSeed,
          ...parsed,
          todayDate: liveToday, // Always move forward with the real calendar date!
          recipes: hydratedRecipes,
          taxScheme: parsed.taxScheme ?? freshSeed.taxScheme,
          compositionTaxRatePct: parsed.compositionTaxRatePct ?? freshSeed.compositionTaxRatePct,
          udhaarLedger: Array.isArray(parsed.udhaarLedger) ? parsed.udhaarLedger : freshSeed.udhaarLedger,
          gwalas: Array.isArray(parsed.gwalas) ? parsed.gwalas : freshSeed.gwalas,
          milkRegister: Array.isArray(parsed.milkRegister) ? parsed.milkRegister : freshSeed.milkRegister,
          gwalaPayouts: Array.isArray(parsed.gwalaPayouts) ? parsed.gwalaPayouts : freshSeed.gwalaPayouts,
          storefrontOrders: Array.isArray(parsed.storefrontOrders)
            ? parsed.storefrontOrders
            : freshSeed.storefrontOrders,
          shiftClosings: Array.isArray(parsed.shiftClosings)
            ? parsed.shiftClosings
            : freshSeed.shiftClosings,
        };
      }
    }
  } catch {
    // Fallback to live-date seed data
  }
  return freshSeed;
}

function nowTimestamp(todayDate?: string): string {
  const now = new Date();
  const datePart = todayDate || getTodayIsoDate(now);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${datePart} ${hh}:${mm}`;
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

  const runCloudWrite = useCallback((task: (repo: FirestoreRepoModule) => Promise<void>) => {
    loadFirestoreRepo()
      .then((repo) => task(repo))
      .catch((err) => {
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
    let cancelled = false;
    let unsub: (() => void) | null = null;
    loadFirestoreRepo()
      .then((repo) => {
        if (cancelled) return;
        unsub = repo.subscribeToShopState(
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
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Cloud subscription failed.';
          onSyncErrorRef.current?.(msg);
        }
      });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [actorUid, role, isBootstrappedOwner]);

  const resetDemoData = useCallback(() => {
    const ctx = cloudCtxRef.current;
    if (ctx) {
      runCloudWrite((repo) => repo.cloudResetShopToSeed(ctx.ownerUid));
      return;
    }
    setState(buildInitialBusinessState(getTodayIsoDate()));
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [runCloudWrite]);

  /**
   * 1. Record POS Sale -> supports per-piece & kg units, Composition vs Regular 5% GST,
   *    and automatic Udhaar credit ledger posting when paymentMethod === 'UDHAAR'.
   */
  const recordSale = useCallback(
    (params: {
      branchId: BranchId;
      channel: SalesChannel;
      customerId?: string;
      customerName: string;
      customerPhone?: string;
      paymentMethod: PaymentMethod;
      taxScheme?: TaxScheme;
      cashier: string;
      deliveryAndPackagingExtraINR: number;
      items: SaleLineItem[];
    }) => {
      const prev = stateRef.current;
      const liveToday = getTodayIsoDate();
      const currentInvSeq = Math.max(
        1,
        Math.floor(prev.nextInvoiceNumber ?? 408 + prev.sales.length)
      );
      const nextInvSeq = currentInvSeq + 1;
      const invoiceId = formatInvoiceId(prev.invoicePrefix, currentInvSeq, liveToday);
      const ts = nowTimestamp(liveToday);

      // Compute gross subtotal & discount using each item's billed quantity (pcs or kg)
      const subtotalINR = Math.round(
        params.items.reduce((s, i) => {
          const billedQty = i.saleUnit === 'pcs' ? (i.billedQty ?? 1) : i.quantityKg;
          return s + billedQty * i.unitPriceINR;
        }, 0)
      );
      const discountINR = Math.round(
        params.items.reduce((s, i) => {
          const billedQty = i.saleUnit === 'pcs' ? (i.billedQty ?? 1) : i.quantityKg;
          return s + billedQty * i.unitPriceINR * (i.discountPct / 100);
        }, 0)
      );

      const appliedTaxScheme = params.taxScheme ?? prev.taxScheme ?? 'REGULAR_5_PCT';
      const taxCalc = calculateInvoiceTax({
        subtotalINR,
        discountINR,
        taxScheme: appliedTaxScheme,
        compositionRatePct: prev.compositionTaxRatePct,
      });

      const isUdhaar = params.paymentMethod === 'UDHAAR';
      const cleanCustomerName = params.customerName.trim() || 'Walk-in Customer';
      const cleanPhone = params.customerPhone?.trim() || undefined;

      // Resolve or create customer ID for Udhaar tracking
      const matchedCustomer = prev.customers.find(
        (c) =>
          (params.customerId && c.id === params.customerId) ||
          (cleanPhone && c.phone.replace(/\D/g, '') === cleanPhone.replace(/\D/g, '')) ||
          c.name.toLowerCase() === cleanCustomerName.toLowerCase()
      );
      const resolvedCustomerId =
        matchedCustomer?.id ??
        (isUdhaar ? `cust-${Date.now().toString().slice(-6)}` : undefined);

      const invoice: SalesInvoice = {
        id: invoiceId,
        timestamp: ts,
        branchId: params.branchId,
        channel: params.channel,
        customerId: resolvedCustomerId,
        customerName: cleanCustomerName,
        customerPhone: cleanPhone ?? matchedCustomer?.phone,
        taxScheme: appliedTaxScheme,
        items: params.items,
        subtotalINR,
        discountINR,
        gstINR: taxCalc.gstINR,
        deliveryAndPackagingExtraINR: params.deliveryAndPackagingExtraINR,
        totalINR: taxCalc.totalPayableByCustomerINR,
        paidINR: isUdhaar ? 0 : taxCalc.totalPayableByCustomerINR,
        udhaarDueINR: isUdhaar ? taxCalc.totalPayableByCustomerINR : 0,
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
        note: `${params.channel} ${item.saleUnit === 'pcs' ? `${item.billedQty} pcs` : `${item.quantityKg} kg`} sale to ${invoice.customerName}${isUdhaar ? ' (UDHAAR)' : ''}`,
      }));

      let udhaarEntry: UdhaarTransaction | undefined;
      if (isUdhaar && resolvedCustomerId) {
        udhaarEntry = {
          id: `UDH-${nowMs}`,
          date: liveToday,
          timestamp: ts,
          customerId: resolvedCustomerId,
          customerName: cleanCustomerName,
          customerPhone: cleanPhone ?? matchedCustomer?.phone ?? 'Not provided',
          branchId: params.branchId,
          type: 'CREDIT_BILL',
          amountINR: invoice.totalINR,
          invoiceId,
          note: `POS Udhaar Bill ${invoiceId} (${params.items.length} item${params.items.length > 1 ? 's' : ''})`,
          actor: params.cashier,
        };
      }

      setState((cur) => {
        let nextCustomers = cur.customers;
        if (isUdhaar && resolvedCustomerId) {
          if (matchedCustomer) {
            nextCustomers = cur.customers.map((c) =>
              c.id === resolvedCustomerId
                ? {
                    ...c,
                    totalOrders: c.totalOrders + 1,
                    lifetimeSpendINR: c.lifetimeSpendINR + invoice.totalINR,
                    udhaarBalanceINR: (c.udhaarBalanceINR ?? 0) + invoice.totalINR,
                  }
                : c
            );
          } else {
            const newCustomer: CustomerProfile = {
              id: resolvedCustomerId,
              name: cleanCustomerName,
              phone: cleanPhone ?? 'Not provided',
              segment: 'LOYAL_REGULAR',
              totalOrders: 1,
              lifetimeSpendINR: invoice.totalINR,
              loyaltyPoints: Math.round(invoice.totalINR / 100),
              udhaarBalanceINR: invoice.totalINR,
              creditLimitINR: 10000,
              favoriteProduct: params.items[0]?.productName ?? 'Assorted Mithai',
              preferredBranchId: params.branchId,
            };
            nextCustomers = [newCustomer, ...cur.customers];
          }
        }
        return {
          ...cur,
          todayDate: liveToday,
          nextInvoiceNumber: nextInvSeq,
          sales: [invoice, ...cur.sales],
          ledger: [...newLedgerEntries, ...cur.ledger],
          customers: nextCustomers,
          udhaarLedger: udhaarEntry ? [udhaarEntry, ...cur.udhaarLedger] : cur.udhaarLedger,
        };
      });

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) =>
          repo.cloudRecordSale(ctx, invoice, newLedgerEntries, udhaarEntry, nextInvSeq)
        );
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
        runCloudWrite((repo) =>
          repo.cloudRecordProductionBatch(ctx, batch, [outputEntry, ...consumptionEntries])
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
        runCloudWrite((repo) =>
          repo.cloudReviewProductionBatch(batchId, reviewStatus, cleanName, cleanNote)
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
        runCloudWrite((repo) => repo.cloudRecordPurchaseGRN(ctx, rm.id, params.unitCostINR, entry));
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
        runCloudWrite((repo) => repo.cloudRecordLedgerEntry(ctx, entry));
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
        runCloudWrite((repo) => repo.cloudCreateTransfer(ctx, trf));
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
        runCloudWrite((repo) =>
          repo.cloudDispatchTransfer(ctx, transferId, dispatchedQtyKg, approvedBy, outEntry)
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
        runCloudWrite((repo) =>
          repo.cloudConfirmTransferReceipt(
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
        runCloudWrite((repo) => repo.cloudUpdateRecipe(versionedRecipe));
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
        runCloudWrite((repo) => repo.cloudToggleRecipeLock(recipeId, nextLocked));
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
        runCloudWrite((repo) => repo.cloudCreateProductAndRecipe(ctx, newProduct, newRecipe));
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
        runCloudWrite((repo) => repo.cloudAddCampaign(ctx, newCampaign));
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
        runCloudWrite((repo) => repo.cloudAddExpense(ctx, newExpense));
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
        runCloudWrite((repo) => repo.cloudAddBulkOrder(ctx, newOrder));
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
        runCloudWrite((repo) => repo.cloudUpdateBulkOrderStatus(orderId, status));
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
        runCloudWrite((repo) => repo.cloudRecordShiftClosing(ctx, closing));
      }
      return closing;
    },
    [runCloudWrite]
  );

  /**
   * 11. Toggle GST Scheme (Regular 5% GST vs Composition Scheme 0% Bill of Supply)
   */
  const setTaxScheme = useCallback(
    (taxScheme: TaxScheme, compositionTaxRatePct = 1) => {
      setState((cur) => ({
        ...cur,
        taxScheme,
        compositionTaxRatePct,
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateTaxScheme(taxScheme, compositionTaxRatePct));
      }
    },
    [runCloudWrite]
  );

  /**
   * 12. Add New Retail Branch Dynamically (no hardcoded 3-branch limit!)
   */
  const addBranch = useCallback(
    (params: {
      code: string;
      name: string;
      location: string;
      type: Branch['type'];
      manager: string;
      dailyOverheadINR: number;
      monthlyRentINR: number;
    }): Branch => {
      const prev = stateRef.current;
      const newId = generateBranchIdFromName(params.name, prev.branches);
      const newBranch: Branch = {
        id: newId,
        code: params.code.trim().toUpperCase() || `BR-${prev.branches.length + 1}`,
        name: params.name.trim(),
        location: params.location.trim() || 'Raipur, CG',
        type: params.type,
        manager: params.manager.trim() || 'Branch Manager',
        dailyOverheadINR: Math.max(0, Math.round(params.dailyOverheadINR)),
        monthlyRentINR: Math.max(0, Math.round(params.monthlyRentINR)),
      };
      setState((cur) => ({
        ...cur,
        branches: [...cur.branches, newBranch],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudAddBranch(ctx, newBranch));
      }
      return newBranch;
    },
    [runCloudWrite]
  );

  /**
   * 13. Record Customer Udhaar (Credit) Payment / Settlement
   */
  const recordUdhaarPayment = useCallback(
    (params: {
      customerId: string;
      customerName: string;
      customerPhone: string;
      branchId: BranchId;
      amountINR: number;
      paymentMode: Exclude<PaymentMethod, 'UDHAAR'>;
      note?: string;
      actor?: string;
    }) => {
      if (params.amountINR <= 0) return;
      const liveToday = getTodayIsoDate();
      const tx: UdhaarTransaction = {
        id: `UDH-PAY-${Date.now().toString().slice(-6)}`,
        date: liveToday,
        timestamp: nowTimestamp(liveToday),
        customerId: params.customerId,
        customerName: params.customerName,
        customerPhone: params.customerPhone,
        branchId: params.branchId,
        type: 'PAYMENT_RECEIVED',
        amountINR: Math.round(params.amountINR),
        paymentMode: params.paymentMode,
        note: params.note?.trim() || `Udhaar settled via ${params.paymentMode}`,
        actor: params.actor?.trim() || 'Counter Manager',
      };
      setState((cur) => ({
        ...cur,
        udhaarLedger: [tx, ...cur.udhaarLedger],
        customers: cur.customers.map((c) =>
          c.id === params.customerId
            ? { ...c, udhaarBalanceINR: Math.max(0, (c.udhaarBalanceINR ?? 0) - tx.amountINR) }
            : c
        ),
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudRecordUdhaarTransaction(ctx, tx));
      }
    },
    [runCloudWrite]
  );

  /**
   * 14. Daily Milk Register & Gwala (Milkman) Payout Ledger
   */
  const addGwala = useCallback(
    (params: Omit<GwalaProfile, 'id'>) => {
      const gwala: GwalaProfile = {
        ...params,
        id: `GW-${Date.now().toString().slice(-5)}`,
        name: params.name.trim(),
        phone: params.phone.trim(),
        village: params.village.trim() || 'Raipur Rural',
        ratePerLitreINR: Math.max(1, Math.round(params.ratePerLitreINR)),
      };
      setState((cur) => ({
        ...cur,
        gwalas: [...cur.gwalas, gwala],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudAddGwala(ctx, gwala));
      }
      return gwala;
    },
    [runCloudWrite]
  );

  const recordMilkDelivery = useCallback(
    (params: {
      gwalaId: string;
      shift: 'MORNING' | 'EVENING';
      litres: number;
      fatPct: number;
      snfPct: number;
      ratePerLitreINR?: number;
      branchId?: BranchId;
      note?: string;
    }) => {
      const prev = stateRef.current;
      const gwala = prev.gwalas.find((g) => g.id === params.gwalaId);
      if (!gwala || params.litres <= 0) return;

      const liveToday = getTodayIsoDate();
      const rate = params.ratePerLitreINR ?? gwala.ratePerLitreINR;
      const amountINR = Math.round(params.litres * rate);
      const qualityStatus: MilkDeliveryEntry['qualityStatus'] =
        (gwala.milkType === 'BUFFALO' && params.fatPct < 5.8) ||
        (gwala.milkType === 'COW' && params.fatPct < 3.5)
          ? 'LOW_FAT_DEDUCTION'
          : 'ACCEPTED';

      const entryId = `MLK-${Date.now().toString().slice(-6)}`;
      const delivery: MilkDeliveryEntry = {
        id: entryId,
        date: liveToday,
        shift: params.shift,
        gwalaId: gwala.id,
        gwalaName: gwala.name,
        litres: Math.round(params.litres * 10) / 10,
        fatPct: Math.round(params.fatPct * 10) / 10,
        snfPct: Math.round(params.snfPct * 10) / 10,
        ratePerLitreINR: rate,
        amountINR,
        branchId: params.branchId ?? 'MAIN',
        qualityStatus,
        note: params.note?.trim() || undefined,
      };

      // Automatically post raw milk receipt into central stock ledger
      const ledgerEntry: StockLedgerEntry = {
        id: `LED-${Date.now()}-MLK`,
        timestamp: nowTimestamp(liveToday),
        type: 'PURCHASE_RECEIPT',
        itemKind: 'RAW_MATERIAL',
        itemId: 'rm-milk',
        itemName: 'Full Cream Buffalo Milk',
        branchId: delivery.branchId,
        quantityDelta: delivery.litres,
        unit: 'L',
        unitCostINR: rate,
        referenceId: entryId,
        actor: gwala.name,
        note: `${params.shift} milk register (${delivery.litres} L @ ${delivery.fatPct}% fat) from ${gwala.name}`,
      };

      setState((cur) => ({
        ...cur,
        todayDate: liveToday,
        milkRegister: [delivery, ...cur.milkRegister],
        ledger: [ledgerEntry, ...cur.ledger],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudRecordMilkDelivery(ctx, delivery, ledgerEntry));
      }
    },
    [runCloudWrite]
  );

  const recordGwalaPayout = useCallback(
    (params: {
      gwalaId: string;
      amountINR: number;
      paymentMode: Exclude<PaymentMethod, 'UDHAAR'>;
      note?: string;
      actor?: string;
    }) => {
      const prev = stateRef.current;
      const gwala = prev.gwalas.find((g) => g.id === params.gwalaId);
      if (!gwala || params.amountINR <= 0) return;

      const liveToday = getTodayIsoDate();
      const payout: GwalaPayoutEntry = {
        id: `GPAY-${Date.now().toString().slice(-6)}`,
        date: liveToday,
        gwalaId: gwala.id,
        gwalaName: gwala.name,
        amountINR: Math.round(params.amountINR),
        paymentMode: params.paymentMode,
        note: params.note?.trim() || `Milk hisaab payment to ${gwala.name}`,
        actor: params.actor?.trim() || 'Shop Owner',
      };

      setState((cur) => ({
        ...cur,
        gwalaPayouts: [payout, ...cur.gwalaPayouts],
      }));

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudRecordGwalaPayout(ctx, payout));
      }
    },
    [runCloudWrite]
  );

  /**
   * 15. Public Customer Website Orders, Gift Box Hampers & Wedding Enquiries
   */
  const submitStorefrontOrder = useCallback(
    async (params: {
      type: StorefrontOrder['type'];
      customerName: string;
      customerPhone: string;
      deliveryDate: string;
      branchId: BranchId;
      itemsSummary: string;
      estimatedTotalINR: number;
      giftBoxType?: string;
      guestCount?: number;
      note?: string;
      advancePercent?: number;
      advanceAmountINR?: number;
      paymentMode?: StorefrontPaymentMode;
      paymentStatus?: StorefrontPaymentStatus;
      paymentUtr?: string;
    }): Promise<{ order: StorefrontOrder; synced: boolean; error?: string }> => {
      const liveToday = getTodayIsoDate();
      const prefix =
        params.type === 'WEDDING_ENQUIRY'
          ? 'WED'
          : params.type === 'GIFT_BOX'
            ? 'GFT'
            : 'WEB';
      const code = `${prefix}-${505 + stateRef.current.storefrontOrders.length}`;
      const order: StorefrontOrder = {
        id: `${code}-${Date.now().toString().slice(-3)}`,
        orderCode: code,
        createdAt: nowTimestamp(liveToday),
        type: params.type,
        customerName: params.customerName.trim(),
        customerPhone: params.customerPhone.trim(),
        deliveryDate: params.deliveryDate || addDays(liveToday, 1),
        branchId: params.branchId,
        itemsSummary: params.itemsSummary.trim(),
        estimatedTotalINR: Math.max(0, Math.round(params.estimatedTotalINR)),
        giftBoxType: params.giftBoxType,
        guestCount: params.guestCount,
        advancePercent:
          params.advancePercent !== undefined
            ? Math.max(0, Math.min(100, Math.round(params.advancePercent)))
            : undefined,
        advanceAmountINR:
          params.advanceAmountINR !== undefined
            ? Math.max(0, Math.round(params.advanceAmountINR))
            : undefined,
        paymentMode: params.paymentMode ?? 'PAY_ON_PICKUP',
        paymentStatus: params.paymentStatus ?? 'UNPAID',
        paymentUtr: params.paymentUtr?.trim() || undefined,
        status: 'NEW',
        note: params.note?.trim() || undefined,
      };

      setState((cur) => ({
        ...cur,
        storefrontOrders: [order, ...cur.storefrontOrders],
      }));

      try {
        const repo = await loadFirestoreRepo();
        await repo.cloudSubmitStorefrontOrder(order, cloudCtxRef.current);
        return { order, synced: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach shop server.';
        onSyncErrorRef.current?.(msg);
        return { order, synced: false, error: msg };
      }
    },
    []
  );

  const updateStorefrontOrderStatus = useCallback(
    (orderId: string, status: StorefrontOrder['status']) => {
      setState((cur) => ({
        ...cur,
        storefrontOrders: cur.storefrontOrders.map((o) =>
          o.id === orderId ? { ...o, status } : o
        ),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateStorefrontOrderStatus(orderId, status));
      }
    },
    [runCloudWrite]
  );

  const updateStorefrontOrderPaymentStatus = useCallback(
    (orderId: string, paymentStatus: StorefrontPaymentStatus, paymentUtr?: string) => {
      setState((cur) => ({
        ...cur,
        storefrontOrders: cur.storefrontOrders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                paymentStatus,
                ...(paymentUtr !== undefined ? { paymentUtr: paymentUtr.trim() || undefined } : {}),
              }
            : o
        ),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) =>
          repo.cloudUpdateStorefrontOrderPaymentStatus(orderId, paymentStatus, paymentUtr)
        );
      }
    },
    [runCloudWrite]
  );

  const publishPublicCatalog = useCallback(async (): Promise<{
    publishedAt: string;
    synced: boolean;
    inStockCount: number;
    soldOutCount: number;
    error?: string;
  }> => {
    const publishedAt = new Date().toISOString();
    const snapshot = buildPublicCatalogSnapshot(stateRef.current, publishedAt);
    const inStockCount = snapshot.products.filter((p) => p.inStock).length;
    const soldOutCount = snapshot.products.length - inStockCount;

    setState((cur) => ({
      ...cur,
      catalogPublishedAt: publishedAt,
    }));

    if (!cloudCtxRef.current) {
      return { publishedAt, synced: false, inStockCount, soldOutCount };
    }

    try {
      const repo = await loadFirestoreRepo();
      await repo.cloudPublishPublicCatalog(snapshot);
      return { publishedAt, synced: true, inStockCount, soldOutCount };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to publish live menu snapshot.';
      onSyncErrorRef.current?.(msg);
      return { publishedAt, synced: false, inStockCount, soldOutCount, error: msg };
    }
  }, []);

  /**
   * 16. Real-Shop Go-Live Setup: Shop Profile, Master Data CRUD, Opening Stock & Clear Sample Data
   */
  const updateShopProfile = useCallback(
    (patch: ShopProfileUpdatePayload) => {
      const cleanRazorpay = (patch.razorpayPaymentLink ?? '').trim();
      const normalized: ShopProfileUpdatePayload = {
        ...patch,
        firmName: patch.firmName.trim() || 'My Sweet Shop',
        shopGstin: patch.shopGstin.trim().toUpperCase(),
        fssaiNo: patch.fssaiNo.trim().replace(/[\s-]+/g, ''),
        upiVpa: patch.upiVpa.trim().toLowerCase(),
        razorpayPaymentLink:
          cleanRazorpay && isValidRazorpayUrl(cleanRazorpay) ? cleanRazorpay : '',
        advanceMinOrderINR: Math.max(
          0,
          Math.min(1000000, Math.round(Number(patch.advanceMinOrderINR ?? 1500) || 0))
        ),
        defaultAdvancePct: Math.max(
          10,
          Math.min(100, Math.round(Number(patch.defaultAdvancePct ?? 25) || 25))
        ),
        shopPhone: patch.shopPhone.trim(),
        shopAddress: patch.shopAddress.trim(),
        invoicePrefix: sanitizeInvoicePrefix(patch.invoicePrefix),
        nextInvoiceNumber: Math.max(1, Math.floor(Number(patch.nextInvoiceNumber) || 1)),
        compositionTaxRatePct: Math.max(0, Math.min(10, Number(patch.compositionTaxRatePct) || 0)),
      };
      setState((cur) => ({
        ...cur,
        ...normalized,
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateShopProfile(normalized));
      }
    },
    [runCloudWrite]
  );

  const updateBranch = useCallback(
    (branch: Branch) => {
      const cleaned: Branch = {
        ...branch,
        code: branch.code.trim().toUpperCase() || branch.id,
        name: branch.name.trim() || 'Branch',
        location: branch.location.trim() || 'Main Market',
        manager: branch.manager.trim() || 'Manager',
        dailyOverheadINR: Math.max(0, Math.round(branch.dailyOverheadINR || 0)),
        monthlyRentINR: Math.max(0, Math.round(branch.monthlyRentINR || 0)),
      };
      setState((cur) => ({
        ...cur,
        branches: cur.branches.map((b) => (b.id === cleaned.id ? cleaned : b)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateBranch(cleaned));
      }
    },
    [runCloudWrite]
  );

  const deleteBranch = useCallback(
    (branchId: BranchId) => {
      if (stateRef.current.branches.length <= 1) return false;
      setState((cur) => ({
        ...cur,
        branches: cur.branches.filter((b) => b.id !== branchId),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudDeleteBranch(branchId));
      }
      return true;
    },
    [runCloudWrite]
  );

  const updateProduct = useCallback(
    (product: Product) => {
      const cleaned: Product = {
        ...product,
        name: product.name.trim() || 'Sweet',
        hindiName: product.hindiName?.trim() || '',
        sellingPricePerKg: Math.max(1, Math.round(product.sellingPricePerKg)),
        pricePerPieceINR:
          typeof product.pricePerPieceINR === 'number' && product.pricePerPieceINR > 0
            ? Math.round(product.pricePerPieceINR)
            : undefined,
        piecesPerKg:
          typeof product.piecesPerKg === 'number' && product.piecesPerKg > 0
            ? Math.round(product.piecesPerKg)
            : undefined,
        shelfLifeDays: Math.max(1, Math.round(product.shelfLifeDays || 3)),
      };
      setState((cur) => ({
        ...cur,
        products: cur.products.map((p) => (p.id === cleaned.id ? cleaned : p)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateProduct(cleaned));
      }
    },
    [runCloudWrite]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      const linkedRecipe = stateRef.current.recipes.find((r) => r.productId === productId);
      setState((cur) => ({
        ...cur,
        products: cur.products.filter((p) => p.id !== productId),
        recipes: cur.recipes.filter((r) => r.productId !== productId),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudDeleteProduct(productId, linkedRecipe?.id));
      }
    },
    [runCloudWrite]
  );

  const addRawMaterial = useCallback(
    (params: Omit<RawMaterial, 'id'>) => {
      const id = `rm-${Date.now().toString().slice(-6)}`;
      const rm: RawMaterial = {
        ...params,
        id,
        sku: params.sku.trim().toUpperCase() || `RM-${Date.now().toString().slice(-4)}`,
        name: params.name.trim() || 'Raw Material',
        costPerUnitINR: Math.max(0, Number(params.costPerUnitINR) || 0),
        reorderLevel: Math.max(0, Number(params.reorderLevel) || 0),
        safetyBuffer: Math.max(0, Number(params.safetyBuffer) || 0),
      };
      setState((cur) => ({
        ...cur,
        rawMaterials: [...cur.rawMaterials, rm],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudAddRawMaterial(ctx, rm));
      }
      return rm;
    },
    [runCloudWrite]
  );

  const updateRawMaterial = useCallback(
    (rm: RawMaterial) => {
      const cleaned: RawMaterial = {
        ...rm,
        name: rm.name.trim() || 'Raw Material',
        costPerUnitINR: Math.max(0, Number(rm.costPerUnitINR) || 0),
        reorderLevel: Math.max(0, Number(rm.reorderLevel) || 0),
        safetyBuffer: Math.max(0, Number(rm.safetyBuffer) || 0),
      };
      setState((cur) => ({
        ...cur,
        rawMaterials: cur.rawMaterials.map((item) => (item.id === cleaned.id ? cleaned : item)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateRawMaterial(cleaned));
      }
    },
    [runCloudWrite]
  );

  const deleteRawMaterial = useCallback(
    (rmId: string) => {
      setState((cur) => ({
        ...cur,
        rawMaterials: cur.rawMaterials.filter((item) => item.id !== rmId),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudDeleteRawMaterial(rmId));
      }
    },
    [runCloudWrite]
  );

  const addSupplier = useCallback(
    (params: Omit<Supplier, 'id'>) => {
      const sup: Supplier = {
        ...params,
        id: `sup-${Date.now().toString().slice(-6)}`,
        name: params.name.trim() || 'Supplier',
        city: params.city.trim() || 'Raipur',
        category: params.category.trim() || 'General',
        phone: params.phone.trim(),
        paymentTerms: params.paymentTerms.trim() || '7 Days',
      };
      setState((cur) => ({
        ...cur,
        suppliers: [...cur.suppliers, sup],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudAddSupplier(ctx, sup));
      }
      return sup;
    },
    [runCloudWrite]
  );

  const updateSupplier = useCallback(
    (sup: Supplier) => {
      const cleaned: Supplier = {
        ...sup,
        name: sup.name.trim() || 'Supplier',
        city: sup.city.trim() || 'Raipur',
        category: sup.category.trim() || 'General',
        phone: sup.phone.trim(),
        paymentTerms: sup.paymentTerms.trim() || '7 Days',
      };
      setState((cur) => ({
        ...cur,
        suppliers: cur.suppliers.map((item) => (item.id === cleaned.id ? cleaned : item)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateSupplier(cleaned));
      }
    },
    [runCloudWrite]
  );

  const deleteSupplier = useCallback(
    (supId: string) => {
      setState((cur) => ({
        ...cur,
        suppliers: cur.suppliers.filter((item) => item.id !== supId),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudDeleteSupplier(supId));
      }
    },
    [runCloudWrite]
  );

  const updateGwala = useCallback(
    (gwala: GwalaProfile) => {
      const cleaned: GwalaProfile = {
        ...gwala,
        name: gwala.name.trim() || 'Gwala',
        phone: gwala.phone.trim(),
        village: gwala.village.trim() || 'Local',
        ratePerLitreINR: Math.max(1, Math.round(gwala.ratePerLitreINR || 60)),
      };
      setState((cur) => ({
        ...cur,
        gwalas: cur.gwalas.map((g) => (g.id === cleaned.id ? cleaned : g)),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudUpdateGwala(cleaned));
      }
    },
    [runCloudWrite]
  );

  const deleteGwala = useCallback(
    (gwalaId: string) => {
      setState((cur) => ({
        ...cur,
        gwalas: cur.gwalas.filter((g) => g.id !== gwalaId),
      }));
      if (cloudCtxRef.current) {
        runCloudWrite((repo) => repo.cloudDeleteGwala(gwalaId));
      }
    },
    [runCloudWrite]
  );

  const recordOpeningStock = useCallback(
    (params: {
      itemKind: 'RAW_MATERIAL' | 'FINISHED_GOOD';
      itemId: string;
      branchId: BranchId;
      quantity: number;
      unitCostINR: number;
      note?: string;
    }) => {
      const prev = stateRef.current;
      if (params.quantity <= 0) return null;
      const liveToday = getTodayIsoDate();
      const ts = nowTimestamp(liveToday);
      const nowMs = Date.now();

      if (params.itemKind === 'RAW_MATERIAL') {
        const rm = prev.rawMaterials.find((r) => r.id === params.itemId);
        if (!rm) return null;
        const entry: StockLedgerEntry = {
          id: `LED-OPEN-RM-${nowMs}`,
          timestamp: ts,
          type: 'PURCHASE_RECEIPT',
          itemKind: 'RAW_MATERIAL',
          itemId: rm.id,
          itemName: rm.name,
          branchId: params.branchId,
          quantityDelta: Math.round(params.quantity * 100) / 100,
          unit: rm.unit,
          unitCostINR: Math.max(0, Number(params.unitCostINR) || rm.costPerUnitINR),
          referenceId: `OPEN-RM-${nowMs.toString().slice(-5)}`,
          actor: 'Shop Owner',
          note: params.note?.trim() || 'Go-Live Opening Raw Material Stock',
        };
        setState((cur) => ({
          ...cur,
          todayDate: liveToday,
          ledger: [entry, ...cur.ledger],
        }));
        const ctx = cloudCtxRef.current;
        if (ctx) {
          runCloudWrite((repo) => repo.cloudRecordOpeningStock(ctx, entry));
        }
        return entry;
      }

      const product = prev.products.find((p) => p.id === params.itemId);
      if (!product) return null;
      const batchId = `OPEN-${product.sku.replace(/[^A-Z0-9]/gi, '').slice(0, 6)}-${nowMs.toString().slice(-4)}`;
      const entry: StockLedgerEntry = {
        id: `LED-OPEN-FG-${nowMs}`,
        timestamp: ts,
        type: 'PRODUCTION_OUTPUT',
        itemKind: 'FINISHED_GOOD',
        itemId: product.id,
        itemName: product.name,
        branchId: params.branchId,
        quantityDelta: Math.round(params.quantity * 100) / 100,
        unit: 'kg',
        unitCostINR: Math.max(1, Math.round(params.unitCostINR || product.sellingPricePerKg * 0.55)),
        batchId,
        mfgDate: liveToday,
        expiryDate: addDays(liveToday, product.shelfLifeDays),
        referenceId: `OPEN-FG-${nowMs.toString().slice(-5)}`,
        actor: 'Shop Owner',
        note: params.note?.trim() || 'Go-Live Opening Counter Stock',
      };
      setState((cur) => ({
        ...cur,
        todayDate: liveToday,
        ledger: [entry, ...cur.ledger],
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudRecordOpeningStock(ctx, entry));
      }
      return entry;
    },
    [runCloudWrite]
  );

  const clearSampleDataForGoLive = useCallback(
    (options: GoLiveClearOptions) => {
      const current = stateRef.current;
      const liveToday = getTodayIsoDate();
      const cleared = buildClearedGoLiveState(current, options, liveToday);
      setState(cleared);
      if (cloudCtxRef.current) {
        const primaryBranchId = cleared.branches[0]?.id;
        runCloudWrite((repo) => repo.cloudClearSampleData(options, primaryBranchId));
      }
      return cleared;
    },
    [runCloudWrite]
  );

  const upsertStaffInvite = useCallback(
    (params: {
      email: string;
      displayName: string;
      role: StaffInviteRecord['role'];
      branchId: StaffInviteRecord['branchId'];
      phone?: string;
      status?: StaffInviteRecord['status'];
      invitedBy?: string;
    }): StaffInviteRecord | null => {
      const cleanEmail = normalizeInviteEmail(params.email);
      if (!cleanEmail || !cleanEmail.includes('@')) return null;
      const id = emailToInviteId(cleanEmail);
      const existingList = stateRef.current.staffDirectory ?? [];
      const existing = existingList.find((item) => item.id === id || item.email === cleanEmail);

      const record: StaffInviteRecord = {
        id,
        email: cleanEmail,
        displayName: params.displayName.trim() || cleanEmail.split('@')[0] || 'Staff',
        role: params.role,
        branchId: params.branchId,
        phone: params.phone?.trim() || existing?.phone,
        status: params.status ?? existing?.status ?? 'PENDING',
        acceptedUid: existing?.acceptedUid,
        invitedAt: existing?.invitedAt ?? nowTimestamp(stateRef.current.todayDate),
        invitedBy: params.invitedBy?.trim() || existing?.invitedBy || 'Shop Owner',
      };

      setState((cur) => {
        const prevList = cur.staffDirectory ?? [];
        const hasExisting = prevList.some((item) => item.id === record.id);
        return {
          ...cur,
          staffDirectory: hasExisting
            ? prevList.map((item) => (item.id === record.id ? record : item))
            : [record, ...prevList],
        };
      });

      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudUpsertStaffInvite(ctx, record));
      }
      return record;
    },
    [runCloudWrite]
  );

  const deleteStaffInvite = useCallback(
    (inviteId: string) => {
      const existing = (stateRef.current.staffDirectory ?? []).find((s) => s.id === inviteId);
      setState((cur) => ({
        ...cur,
        staffDirectory: (cur.staffDirectory ?? []).filter((s) => s.id !== inviteId),
      }));
      const ctx = cloudCtxRef.current;
      if (ctx) {
        runCloudWrite((repo) => repo.cloudDeleteStaffInvite(ctx.ownerUid, inviteId, existing?.acceptedUid));
      }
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
    setTaxScheme,
    addBranch,
    recordUdhaarPayment,
    addGwala,
    recordMilkDelivery,
    recordGwalaPayout,
    submitStorefrontOrder,
    updateStorefrontOrderStatus,
    updateStorefrontOrderPaymentStatus,
    publishPublicCatalog,
    updateShopProfile,
    updateBranch,
    deleteBranch,
    updateProduct,
    deleteProduct,
    addRawMaterial,
    updateRawMaterial,
    deleteRawMaterial,
    addSupplier,
    updateSupplier,
    deleteSupplier,
    updateGwala,
    deleteGwala,
    recordOpeningStock,
    clearSampleDataForGoLive,
    upsertStaffInvite,
    deleteStaffInvite,
  };
}
