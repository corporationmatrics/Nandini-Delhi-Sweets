import { deriveFinishedGoodsByBatch } from './ledger';
import type {
  BranchId,
  BusinessState,
  ProductCategory,
  SaleUnit,
  StorefrontOrder,
  TaxScheme,
} from './types';

export interface PublicCatalogBranch {
  id: BranchId;
  code: string;
  name: string;
  location: string;
  type: 'CENTRAL_KITCHEN' | 'RETAIL_BRANCH';
}

export interface PublicCatalogProduct {
  id: string;
  sku: string;
  name: string;
  hindiName: string;
  category: ProductCategory;
  sellingPricePerKg: number;
  pricePerPieceINR: number;
  piecesPerKg: number;
  defaultSaleUnit: SaleUnit;
  shelfLifeDays: number;
  description?: string;
  imageUrl?: string;
  isChhattisgarhi?: boolean;
  totalAvailableKg: number;
  inStock: boolean;
  stockByBranch: Record<string, number>;
}

export interface PublicCatalogSnapshot {
  shopId: string;
  firmName: string;
  shopAddress: string;
  shopPhone: string;
  shopGstin: string;
  upiVpa: string;
  razorpayPaymentLink?: string;
  advanceMinOrderINR: number;
  defaultAdvancePct: number;
  taxScheme: TaxScheme;
  compositionTaxRatePct: number;
  todayDate: string;
  publishedAt: string;
  branches: PublicCatalogBranch[];
  products: PublicCatalogProduct[];
}

export interface AdvancePaymentCalculation {
  recommended: boolean;
  advancePct: number;
  advanceAmountINR: number;
  balanceOnPickupINR: number;
}

const DEFAULT_MIN_ADVANCE_ORDER_INR = 1500;
const DEFAULT_ADVANCE_PCT = 25;

/**
 * Validates an optional shop-configured Razorpay Payment Page / Payment Link URL.
 * Strictly requires HTTPS (rejects javascript:, http:, and malformed URLs).
 */
export function isValidRazorpayUrl(url: string | undefined | null): boolean {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return true;
  if (trimmed.length > 240) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return Boolean(host && host.includes('.'));
  } catch {
    return false;
  }
}

/**
 * Normalizes a Razorpay payment link and appends `?amount=` when supported (e.g. razorpay.me/slug).
 */
export function buildRazorpayAdvanceUrl(
  baseUrl: string | undefined | null,
  amountINR: number
): string {
  const trimmed = (baseUrl ?? '').trim();
  if (!trimmed || !isValidRazorpayUrl(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    const safeAmt = Math.max(1, Math.round(amountINR));
    if (parsed.hostname.toLowerCase().endsWith('razorpay.me') && safeAmt > 0) {
      parsed.searchParams.set('amount', String(safeAmt));
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Computes advance payment breakdown (25–50% advance) for weddings, gift boxes, and large orders.
 */
export function calculateAdvancePayment(params: {
  orderTotalINR: number;
  orderType: StorefrontOrder['type'];
  advancePct: number;
  minOrderForAdvanceINR?: number;
}): AdvancePaymentCalculation {
  const total = Math.max(0, Math.round(Number(params.orderTotalINR) || 0));
  const clampedPct = Math.max(0, Math.min(100, Math.round(Number(params.advancePct) || 0)));
  const threshold = Math.max(
    0,
    Math.round(params.minOrderForAdvanceINR ?? DEFAULT_MIN_ADVANCE_ORDER_INR)
  );
  const recommended =
    total > 0 &&
    (params.orderType === 'WEDDING_ENQUIRY' ||
      params.orderType === 'GIFT_BOX' ||
      total >= threshold);
  const advanceAmountINR = clampedPct > 0 ? Math.round((total * clampedPct) / 100) : 0;
  const balanceOnPickupINR = Math.max(0, total - advanceAmountINR);

  return {
    recommended,
    advancePct: clampedPct,
    advanceAmountINR,
    balanceOnPickupINR,
  };
}

/**
 * Builds a strictly non-PII public storefront snapshot containing live menu prices,
 * branch locations, payment settings, and live non-expired stock quantities per branch.
 */
export function buildPublicCatalogSnapshot(
  state: BusinessState,
  publishedAtIso?: string
): PublicCatalogSnapshot {
  const activeLots = deriveFinishedGoodsByBatch(state.ledger, state.todayDate).filter(
    (lot) => lot.freshness !== 'EXPIRED' && lot.quantityKg > 0
  );

  const stockByProductAndBranch = new Map<string, Record<string, number>>();
  for (const lot of activeLots) {
    const map = stockByProductAndBranch.get(lot.productId) ?? {};
    map[lot.branchId] = Math.round(((map[lot.branchId] ?? 0) + lot.quantityKg) * 100) / 100;
    stockByProductAndBranch.set(lot.productId, map);
  }

  const branches: PublicCatalogBranch[] = state.branches.slice(0, 20).map((b) => ({
    id: b.id,
    code: b.code.slice(0, 24),
    name: b.name.slice(0, 100),
    location: b.location.slice(0, 140),
    type: b.type,
  }));

  const products: PublicCatalogProduct[] = state.products.slice(0, 80).map((p) => {
    const branchMap = stockByProductAndBranch.get(p.id) ?? {};
    const totalAvailableKg =
      Math.round(Object.values(branchMap).reduce((sum, qty) => sum + qty, 0) * 100) / 100;
    const piecesPerKg = p.piecesPerKg ?? 24;
    const pricePerPieceINR =
      p.pricePerPieceINR ?? Math.round(p.sellingPricePerKg / Math.max(1, piecesPerKg));

    return {
      id: p.id,
      sku: p.sku.slice(0, 40),
      name: p.name.slice(0, 100),
      hindiName: (p.hindiName || p.name).slice(0, 100),
      category: p.category,
      sellingPricePerKg: Math.max(0, Math.round(p.sellingPricePerKg)),
      pricePerPieceINR: Math.max(0, Math.round(pricePerPieceINR)),
      piecesPerKg: Math.max(1, Math.round(piecesPerKg)),
      defaultSaleUnit: p.defaultSaleUnit ?? 'kg',
      shelfLifeDays: Math.max(1, Math.round(p.shelfLifeDays)),
      ...(p.description ? { description: p.description.slice(0, 240) } : {}),
      ...(p.imageUrl ? { imageUrl: p.imageUrl.slice(0, 240) } : {}),
      ...(p.isChhattisgarhi !== undefined ? { isChhattisgarhi: Boolean(p.isChhattisgarhi) } : {}),
      totalAvailableKg,
      inStock: totalAvailableKg > 0.05,
      stockByBranch: branchMap,
    };
  });

  const cleanRazorpay = (state.razorpayPaymentLink ?? '').trim();

  return {
    shopId: state.shopId || 'nandini-delhi-sweets',
    firmName: (state.firmName || 'Nandini Delhi Sweets').slice(0, 120),
    shopAddress: (state.shopAddress || 'Jaistambh Chowk, Raipur, Chhattisgarh').slice(0, 240),
    shopPhone: (state.shopPhone || '+91 98261 00450').slice(0, 32),
    shopGstin: (state.shopGstin || '').slice(0, 24),
    upiVpa: (state.upiVpa || '').slice(0, 100),
    ...(cleanRazorpay && isValidRazorpayUrl(cleanRazorpay)
      ? { razorpayPaymentLink: cleanRazorpay.slice(0, 240) }
      : {}),
    advanceMinOrderINR: Math.max(
      0,
      Math.round(state.advanceMinOrderINR ?? DEFAULT_MIN_ADVANCE_ORDER_INR)
    ),
    defaultAdvancePct: Math.max(
      10,
      Math.min(100, Math.round(state.defaultAdvancePct ?? DEFAULT_ADVANCE_PCT))
    ),
    taxScheme: state.taxScheme,
    compositionTaxRatePct: state.compositionTaxRatePct,
    todayDate: state.todayDate,
    publishedAt: publishedAtIso || new Date().toISOString(),
    branches,
    products,
  };
}
