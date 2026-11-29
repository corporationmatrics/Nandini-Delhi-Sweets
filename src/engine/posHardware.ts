import type { Product, SaleUnit } from './types';

export interface BarcodeScanMatch {
  ok: true;
  product: Product;
  saleUnit: SaleUnit;
  quantity: number;
  source: 'SKU' | 'SKU_QTY' | 'EAN13_WEIGHT' | 'PRODUCT_ID';
  rawCode: string;
}

export interface BarcodeScanError {
  ok: false;
  rawCode: string;
  reason: string;
}

export type BarcodeScanResult = BarcodeScanMatch | BarcodeScanError;

export interface WeighingScaleReading {
  weightKg: number;
  stable: boolean;
  unit: 'kg' | 'g';
  raw: string;
  timestamp: number;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeToken(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Resolves USB/Bluetooth HID barcode scans into a POS cart item:
 * 1. Explicit qty barcode: `SW-KK-01*0.5`, `SW-KK-01*250G`, `SW-RG-01*6PCS`
 * 2. Weight-embedded EAN-13 scale barcode: `20`–`29` + 5-digit PLU (matches product index or numeric SKU) + 5-digit grams + 1 check digit
 * 3. Direct SKU (`SW-KK-01` / `SWKK01`) or Product ID (`kaju-katli`)
 */
export function parseBarcodeScan(rawInput: string, products: Product[]): BarcodeScanResult {
  const cleaned = String(rawInput || '')
    .replace(/[\r\n\t]/g, '')
    .trim();

  if (!cleaned) {
    return { ok: false, rawCode: '', reason: 'Empty barcode input.' };
  }

  // Case 1: SKU*QTY syntax (e.g., SW-KK-01*0.5, SW-KK-01*250G, SW-RG-01*6PCS)
  const starParts = cleaned.split('*');
  if (starParts.length === 2) {
    const codePart = starParts[0].trim();
    const qtyPart = starParts[1].trim().toUpperCase();
    const product = findProductByCode(codePart, products);
    if (!product) {
      return {
        ok: false,
        rawCode: cleaned,
        reason: `No sweet matched SKU "${codePart}".`,
      };
    }

    const qtyMatch = qtyPart.match(/^(\d+(?:\.\d+)?)\s*(KG|G|GM|GMS|PC|PCS)?$/);
    if (!qtyMatch) {
      return {
        ok: false,
        rawCode: cleaned,
        reason: `Invalid quantity suffix "${qtyPart}". Use e.g. *0.5, *250G, or *6PCS.`,
      };
    }

    const numericQty = Number(qtyMatch[1]);
    const unitToken = qtyMatch[2] || '';
    if (!Number.isFinite(numericQty) || numericQty <= 0) {
      return { ok: false, rawCode: cleaned, reason: 'Scanned quantity must be greater than zero.' };
    }

    if (unitToken === 'PC' || unitToken === 'PCS') {
      return {
        ok: true,
        product,
        saleUnit: 'pcs',
        quantity: Math.max(1, Math.round(numericQty)),
        source: 'SKU_QTY',
        rawCode: cleaned,
      };
    }

    if (unitToken === 'G' || unitToken === 'GM' || unitToken === 'GMS') {
      return {
        ok: true,
        product,
        saleUnit: 'kg',
        quantity: Math.max(0.05, round3(numericQty / 1000)),
        source: 'SKU_QTY',
        rawCode: cleaned,
      };
    }

    if (unitToken === 'KG') {
      return {
        ok: true,
        product,
        saleUnit: 'kg',
        quantity: Math.max(0.05, round3(numericQty)),
        source: 'SKU_QTY',
        rawCode: cleaned,
      };
    }

    // No explicit unit suffix: decimal weights (e.g. *0.5) always mean kg; otherwise infer from product defaultSaleUnit
    const isDecimalWeight = qtyMatch[1].includes('.') || !Number.isInteger(numericQty);
    const inferredUnit: SaleUnit =
      !isDecimalWeight && product.defaultSaleUnit === 'pcs' ? 'pcs' : 'kg';
    return {
      ok: true,
      product,
      saleUnit: inferredUnit,
      quantity:
        inferredUnit === 'pcs'
          ? Math.max(1, Math.round(numericQty))
          : Math.max(0.05, round3(numericQty)),
      source: 'SKU_QTY',
      rawCode: cleaned,
    };
  }

  // Case 2: Standard retail weighing scale EAN-13 weight-embedded barcode (20-29 + 5-digit PLU + 5-digit grams + check digit)
  if (/^2[0-9]\d{11}$/.test(cleaned)) {
    const pluStr = cleaned.slice(2, 7);
    const gramsStr = cleaned.slice(7, 12);
    const pluNum = parseInt(pluStr, 10);
    const grams = parseInt(gramsStr, 10);

    if (grams > 0) {
      // Match by 1-based catalog index OR trailing numeric code in SKU (e.g., SW-KK-01 -> 1)
      const matched =
        products.find((p) => {
          const digits = p.sku.replace(/\D/g, '');
          return digits.length > 0 && parseInt(digits, 10) === pluNum;
        }) ??
        (pluNum >= 1 && pluNum <= products.length ? products[pluNum - 1] : undefined);

      if (matched) {
        return {
          ok: true,
          product: matched,
          saleUnit: 'kg',
          quantity: Math.max(0.05, round3(grams / 1000)),
          source: 'EAN13_WEIGHT',
          rawCode: cleaned,
        };
      }
    }
  }

  // Case 3: Direct SKU or Product ID lookup
  const direct = findProductByCode(cleaned, products);
  if (direct) {
    const isIdMatch = normalizeToken(direct.id) === normalizeToken(cleaned);
    const defaultUnit: SaleUnit = direct.defaultSaleUnit === 'pcs' ? 'pcs' : 'kg';
    return {
      ok: true,
      product: direct,
      saleUnit: defaultUnit,
      quantity: defaultUnit === 'pcs' ? 2 : 0.5,
      source: isIdMatch ? 'PRODUCT_ID' : 'SKU',
      rawCode: cleaned,
    };
  }

  return {
    ok: false,
    rawCode: cleaned,
    reason: `Barcode "${cleaned}" did not match any sweet SKU. Try e.g. SW-KK-01 or SW-KK-01*0.5.`,
  };
}

function findProductByCode(code: string, products: Product[]): Product | undefined {
  const exactUpper = code.trim().toUpperCase();
  const normalized = normalizeToken(code);
  if (!normalized) return undefined;

  return (
    products.find((p) => p.sku.trim().toUpperCase() === exactUpper) ??
    products.find((p) => normalizeToken(p.sku) === normalized) ??
    products.find((p) => p.id.trim().toUpperCase() === exactUpper) ??
    products.find((p) => normalizeToken(p.id) === normalized)
  );
}

/**
 * Parses ASCII serial weight frames emitted by Indian digital sweet counter scales
 * (Essae DS-252/SI-810, Mettler Toledo, Sansui, Eagle, CAS).
 *
 * Examples:
 *  - `ST,GS,+000.520kg` -> { weightKg: 0.52, stable: true, unit: 'kg' }
 *  - `US,NT,+001.250 kg` -> { weightKg: 1.25, stable: false, unit: 'kg' }
 *  - `S   520 g` -> { weightKg: 0.52, stable: true, unit: 'g' }
 *  - `WT: 0.750 KG` -> { weightKg: 0.75, stable: true, unit: 'kg' }
 */
export function parseWeighingScaleReading(
  rawLine: string,
  nowMs = Date.now()
): WeighingScaleReading | null {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  const isUnstable =
    upper.startsWith('US') ||
    upper.includes('UNSTABLE') ||
    /^D\s+/.test(upper) ||
    upper.includes('OL') ||
    upper.includes('ERR');

  // Extract first signed decimal/integer and optional kg/g unit
  const match = upper.match(/([+-]?\s*\d+(?:\.\d+)?)\s*(KG|KGS|G|GM|GMS)?/);
  if (!match) return null;

  const numericStr = match[1].replace(/\s+/g, '');
  const numericVal = Number(numericStr);
  if (!Number.isFinite(numericVal)) return null;

  const unitToken = match[2] || 'KG';
  const isGrams = unitToken === 'G' || unitToken === 'GM' || unitToken === 'GMS';
  const rawKg = isGrams ? numericVal / 1000 : numericVal;

  // Reject impossible readings (> 500 kg on a sweet counter scale)
  if (rawKg > 500) return null;

  return {
    weightKg: Math.max(0, round3(rawKg)),
    stable: !isUnstable,
    unit: isGrams ? 'g' : 'kg',
    raw: trimmed,
    timestamp: nowMs,
  };
}
