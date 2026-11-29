import { getTodayIsoDate } from './dateUtils';
import type { BusinessState } from './types';

export interface ValidationResult {
  valid: boolean;
  normalized: string;
  message?: string;
}

export interface GoLiveClearOptions {
  keepCatalogAndRecipes: boolean;
  keepBranches: boolean;
  keepSuppliersAndGwalas: boolean;
  startingInvoiceNumber: number;
}

export interface GoLiveChecklistItem {
  id: string;
  label: string;
  done: boolean;
  detail: string;
  targetTab: 'profile' | 'branches' | 'catalog' | 'inventory' | 'golive';
}

export interface GoLiveReadinessReport {
  completedCount: number;
  totalCount: number;
  percent: number;
  isLiveMode: boolean;
  items: GoLiveChecklistItem[];
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const FSSAI_REGEX = /^[0-9]{14}$/;
const UPI_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/;

/**
 * Validates an Indian 15-character GSTIN (empty string is allowed for unregistered shops).
 */
export function validateGstin(raw: string): ValidationResult {
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      message: 'GSTIN must be 15 alphanumeric characters (e.g., 22AABCN4821D1Z5).',
    };
  }
  return { valid: true, normalized };
}

/**
 * Validates a 14-digit Indian FSSAI registration/license number (optional if blank).
 */
export function validateFssai(raw: string): ValidationResult {
  const normalized = raw.trim().replace(/[\s-]+/g, '');
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  if (!FSSAI_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      message: 'FSSAI number must be exactly 14 digits (e.g., 10524014000892).',
    };
  }
  return { valid: true, normalized };
}

/**
 * Validates a UPI VPA handle (e.g. myshop@icici) for customer receipt QR codes.
 */
export function validateUpiVpa(raw: string): ValidationResult {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  if (!UPI_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      message: 'Enter a valid UPI ID such as yourshop@icici or 9826100450@ybl.',
    };
  }
  return { valid: true, normalized };
}

/**
 * Sanitizes an invoice prefix so generated invoice IDs remain Firestore-safe (`^[a-zA-Z0-9_-]+$`).
 */
export function sanitizeInvoicePrefix(raw?: string): string {
  const cleaned = (raw ?? 'INV')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .replace(/-+$/, '')
    .slice(0, 12);
  return cleaned || 'INV';
}

/**
 * Formats the next sequential invoice ID using the configured shop prefix, year, and counter.
 */
export function formatInvoiceId(
  prefix?: string,
  nextNumber?: number,
  todayIso: string = getTodayIsoDate()
): string {
  const safePrefix = sanitizeInvoicePrefix(prefix);
  const year = /^\d{4}/.test(todayIso) ? todayIso.slice(0, 4) : String(new Date().getFullYear());
  const seq = Math.max(1, Math.floor(Number.isFinite(nextNumber) ? Number(nextNumber) : 1));
  const padded = String(seq).padStart(4, '0');
  return `${safePrefix}-${year}-${padded}`;
}

/**
 * Pure transformation that wipes sample/demo operational records for real-shop Go-Live
 * while preserving the shop profile and user-selected master data (catalog, branches, vendors).
 */
export function buildClearedGoLiveState(
  current: BusinessState,
  options: GoLiveClearOptions,
  todayIso: string = getTodayIsoDate()
): BusinessState {
  const safeStartNo = Math.max(1, Math.floor(Number(options.startingInvoiceNumber) || 1));

  // Always preserve at least one primary branch so POS, Production & Inventory remain functional
  const preservedBranches = options.keepBranches
    ? current.branches
    : current.branches.length > 0
      ? [current.branches[0]]
      : [
          {
            id: 'MAIN',
            code: 'MAIN',
            name: 'Main Shop & Kitchen',
            location: current.shopAddress || 'Main Market',
            type: 'CENTRAL_KITCHEN' as const,
            manager: 'Shop Owner',
            dailyOverheadINR: 0,
            monthlyRentINR: 0,
          },
        ];

  return {
    ...current,
    todayDate: todayIso,
    isLiveMode: true,
    nextInvoiceNumber: safeStartNo,
    branches: preservedBranches,
    products: options.keepCatalogAndRecipes ? current.products : [],
    recipes: options.keepCatalogAndRecipes ? current.recipes : [],
    rawMaterials: options.keepCatalogAndRecipes ? current.rawMaterials : [],
    suppliers: options.keepSuppliersAndGwalas ? current.suppliers : [],
    gwalas: options.keepSuppliersAndGwalas ? current.gwalas : [],
    // Clear all sample transactional history cleanly
    ledger: [],
    batches: [],
    transfers: [],
    sales: [],
    bulkOrders: [],
    campaigns: [],
    expenses: [],
    customers: [],
    udhaarLedger: [],
    milkRegister: [],
    gwalaPayouts: [],
    storefrontOrders: [],
    shiftClosings: [],
  };
}

/**
 * Computes a deterministic Go-Live readiness checklist for the Shop Settings dashboard.
 */
export function computeGoLiveReadiness(state: BusinessState): GoLiveReadinessReport {
  const gstCheck = validateGstin(state.shopGstin ?? '');
  const fssaiCheck = validateFssai(state.fssaiNo ?? '');
  const upiCheck = validateUpiVpa(state.upiVpa ?? '');

  const hasCustomName =
    Boolean(state.firmName?.trim()) && state.firmName?.trim() !== 'Nandini Delhi Sweets';
  const hasRealTaxSetup =
    Boolean(state.firmName?.trim()) &&
    (state.taxScheme === 'COMPOSITION_SCHEME' ||
      (Boolean(state.shopGstin?.trim()) && gstCheck.valid));

  const hasFssaiAndUpi =
    Boolean(state.fssaiNo?.trim()) &&
    fssaiCheck.valid &&
    Boolean(state.upiVpa?.trim()) &&
    upiCheck.valid;

  const hasBranches = state.branches.length >= 1;
  const isLive = Boolean(state.isLiveMode);
  const hasOpeningStock = isLive
    ? state.ledger.length > 0
    : state.ledger.some((e) => Boolean(e.referenceId?.startsWith('OPEN-')));
  const hasMasterCatalog =
    state.products.length > 0 && state.recipes.length > 0 && state.suppliers.length > 0;

  const items: GoLiveChecklistItem[] = [
    {
      id: 'shop-profile',
      label: 'Shop Name, GSTIN & Tax Regime',
      done: hasRealTaxSetup && (hasCustomName || isLive),
      detail: hasCustomName
        ? `${state.firmName} · ${state.taxScheme === 'COMPOSITION_SCHEME' ? 'Composition Scheme' : state.shopGstin || 'Regular GST'}`
        : 'Update sample shop name & verify GSTIN / Composition scheme',
      targetTab: 'profile',
    },
    {
      id: 'fssai-upi',
      label: 'FSSAI License, UPI QR & Invoice Numbering',
      done: hasFssaiAndUpi && Boolean(state.invoicePrefix),
      detail: hasFssaiAndUpi
        ? `FSSAI ${state.fssaiNo} · UPI ${state.upiVpa} · Next ${formatInvoiceId(state.invoicePrefix, state.nextInvoiceNumber, state.todayDate)}`
        : 'Set your 14-digit FSSAI number and UPI ID for printed receipts',
      targetTab: 'profile',
    },
    {
      id: 'branches',
      label: 'Branches & Counters Configured',
      done: hasBranches,
      detail: `${state.branches.length} ${state.branches.length === 1 ? 'branch' : 'branches'} configured`,
      targetTab: 'branches',
    },
    {
      id: 'catalog',
      label: 'Products, Recipes & Suppliers Ready',
      done: hasMasterCatalog,
      detail: `${state.products.length} sweets · ${state.recipes.length} recipes · ${state.suppliers.length} suppliers`,
      targetTab: 'catalog',
    },
    {
      id: 'clear-sample',
      label: 'Sample Demo Data Cleared (Live Mode)',
      done: isLive,
      detail: isLive
        ? 'Live Shop Mode active — all transactions are real'
        : `${state.sales.length} sample bills & ${state.batches.length} sample batches still loaded`,
      targetTab: 'golive',
    },
    {
      id: 'opening-stock',
      label: 'Opening Stock Posted',
      done: hasOpeningStock,
      detail: hasOpeningStock
        ? 'Opening raw material / sweet stock recorded in ledger'
        : 'Post your real opening stock counts for raw materials & counters',
      targetTab: 'inventory',
    },
  ];

  const completedCount = items.filter((i) => i.done).length;
  const totalCount = items.length;
  const percent = Math.round((completedCount / totalCount) * 100);

  return {
    completedCount,
    totalCount,
    percent,
    isLiveMode: isLive,
    items,
  };
}
