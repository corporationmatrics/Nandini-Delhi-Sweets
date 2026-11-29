import { computeMultiLevelProfitability, formatINR } from './ledger';
import type { BusinessState } from './types';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type GlobeNodeRole =
  | 'CENTRAL_KITCHEN'
  | 'RETAIL_BRANCH'
  | 'SUPPLIER_HUB'
  | 'DISTRIBUTION';

export interface GlobeNode {
  id: string;
  code: string;
  label: string;
  city: string;
  role: GlobeNodeRole;
  lat: number;
  lon: number;
  metricLabel: string;
  metricValue: string;
  emphasis: number; // 1.0 standard, 1.5 focal HQ
}

export type GlobeArcKind = 'RAW_SUPPLY' | 'BRANCH_TRANSFER' | 'RETAIL_FLOW';

export interface GlobeArc {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  kind: GlobeArcKind;
  volumeLabel: string;
  altitude: number;
}

export interface GlobeNetworkSummary {
  totalSalesINR: number;
  totalSalesFormatted: string;
  realizedNetMarginPct: number;
  branchCount: number;
  supplierCount: number;
  ledgerEventsCount: number;
  totalTransferKg: number;
  todayDate: string;
}

export interface SweetShopGlobeNetwork {
  nodes: GlobeNode[];
  arcs: GlobeArc[];
  summary: GlobeNetworkSummary;
}

const DEG2RAD = Math.PI / 180;

/**
 * Converts geographic latitude & longitude (degrees) into right-handed 3D
 * Cartesian coordinates on a sphere of the given radius.
 */
export function latLonToVec3(latDeg: number, lonDeg: number, radius: number): Vec3 {
  const phi = (90 - latDeg) * DEG2RAD;
  const theta = (lonDeg + 180) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  return {
    x: -radius * sinPhi * Math.cos(theta),
    y: radius * Math.cos(phi),
    z: radius * sinPhi * Math.sin(theta),
  };
}

export function vec3Length(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = vec3Length(v) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Builds an elevated smooth arc between two points on a sphere of `radius`.
 * Endpoints sit directly on the sphere surface; intermediate points lift
 * outward along the normalized interpolated direction up to `radius + altitude`.
 */
export function buildGreatCircleArcPoints(
  from: Vec3,
  to: Vec3,
  radius: number,
  altitude: number,
  segments = 32
): Vec3[] {
  const count = Math.max(4, Math.floor(segments));
  const points: Vec3[] = [];
  const a = normalizeVec3(from);
  const b = normalizeVec3(to);

  // Guard antipodal vectors by nudging mid-normal slightly upward
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    let dir: Vec3;
    if (sinOmega < 1e-4) {
      dir = normalizeVec3({
        x: a.x * (1 - t) + b.x * t,
        y: a.y * (1 - t) + b.y * t + (dot < -0.99 ? 0.25 * Math.sin(Math.PI * t) : 0),
        z: a.z * (1 - t) + b.z * t,
      });
    } else {
      const w0 = Math.sin((1 - t) * omega) / sinOmega;
      const w1 = Math.sin(t * omega) / sinOmega;
      dir = normalizeVec3({
        x: a.x * w0 + b.x * w1,
        y: a.y * w0 + b.y * w1,
        z: a.z * w0 + b.z * w1,
      });
    }

    const lift = Math.sin(Math.PI * t) * altitude;
    const r = radius + lift;
    points.push({
      x: dir.x * r,
      y: dir.y * r,
      z: dir.z * r,
    });
  }

  return points;
}

/**
 * Generates deterministic, evenly distributed points on a sphere using the
 * Fibonacci golden-angle lattice. Zero Math.random() calls.
 */
export function generateFibonacciSpherePoints(count: number, radius: number): Vec3[] {
  const safeCount = Math.max(1, Math.floor(count));
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const points: Vec3[] = [];

  for (let i = 0; i < safeCount; i++) {
    const yNorm = 1 - ((i + 0.5) / safeCount) * 2;
    const radial = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const theta = goldenAngle * i;
    points.push({
      x: Math.cos(theta) * radial * radius,
      y: yNorm * radius,
      z: Math.sin(theta) * radial * radius,
    });
  }

  return points;
}

/**
 * Maps live Sweet Shop ERP data (branches, transfers, suppliers, profitability,
 * central ledger) onto a global commerce-style 3D network inspired by Matrics.
 * Coordinates are spread across the sphere with Central Kitchen HQ-01 as the
 * bright front-hemisphere anchor so the full globe carries active corridors.
 */
export function buildSweetShopGlobeNetwork(state: BusinessState): SweetShopGlobeNetwork {
  const profitability = computeMultiLevelProfitability(state);
  const mainBranch = state.branches.find((b) => b.id === 'MAIN') ?? state.branches[0];
  const retailBranches = state.branches.filter((b) => b.id !== mainBranch?.id);
  const branchA = retailBranches[0];
  const branchB = retailBranches[1];

  const mainProfit = profitability.branches.find((b) => b.branchId === mainBranch?.id);
  const branchAProfit = profitability.branches.find((b) => b.branchId === branchA?.id);
  const branchBProfit = profitability.branches.find((b) => b.branchId === branchB?.id);

  const totalTransferKg = Math.round(
    state.transfers.reduce((sum, t) => sum + t.dispatchedQtyKg, 0) * 10
  ) / 10;

  const transferToAKg = state.transfers
    .filter((t) => branchA && t.toBranchId === branchA.id)
    .reduce((sum, t) => sum + t.dispatchedQtyKg, 0);

  const transferToBKg = state.transfers
    .filter((t) => branchB && t.toBranchId === branchB.id)
    .reduce((sum, t) => sum + t.dispatchedQtyKg, 0);

  const totalBatchKg = Math.round(
    state.batches.reduce((sum, b) => sum + b.actualOutputKg, 0) * 10
  ) / 10;

  const nodes: GlobeNode[] = [
    {
      id: 'HQ-01',
      code: mainBranch?.code ?? 'HQ-01',
      label: mainBranch?.name ?? 'Main Central Kitchen & Flagship',
      city: 'Raipur, Chhattisgarh (India)',
      role: 'CENTRAL_KITCHEN',
      lat: 21.25,
      lon: 81.63,
      metricLabel: 'Batch Output & Flagship Sales',
      metricValue: `${totalBatchKg} kg · ${formatINR(mainProfit?.revenueINR ?? 0)}`,
      emphasis: 1.45,
    },
    {
      id: 'BR-A',
      code: branchA?.code ?? 'BR-A',
      label: branchA?.name ?? 'Civil Lines Retail Counter',
      city: 'Central India East Corridor',
      role: 'RETAIL_BRANCH',
      lat: 23.6,
      lon: 86.2,
      metricLabel: 'Net Profit / Margin',
      metricValue: `${formatINR(branchAProfit?.netProfitINR ?? 0)} (${branchAProfit?.netMarginPct ?? 0}%)`,
      emphasis: 1.15,
    },
    {
      id: 'BR-B',
      code: branchB?.code ?? 'BR-B',
      label: branchB?.name ?? 'Pandri Market Express',
      city: 'Central India South Corridor',
      role: 'RETAIL_BRANCH',
      lat: 17.4,
      lon: 78.5,
      metricLabel: 'Net Profit / Margin',
      metricValue: `${formatINR(branchBProfit?.netProfitINR ?? 0)} (${branchBProfit?.netMarginPct ?? 0}%)`,
      emphasis: 1.15,
    },
    {
      id: 'SUP-DAIRY',
      code: 'SUP-01',
      label: state.suppliers[0]?.name ?? 'Anand Pure Dairy Collective',
      city: state.suppliers[0]?.city ?? 'Anand, Gujarat',
      role: 'SUPPLIER_HUB',
      lat: 22.56,
      lon: 72.93,
      metricLabel: 'On-Time Dairy Purity',
      metricValue: `${state.suppliers[0]?.qualityScorePct ?? 98}% Quality · Khoya & Milk`,
      emphasis: 1.0,
    },
    {
      id: 'SUP-NUTS',
      code: 'SUP-02',
      label: state.suppliers[1]?.name ?? 'Konkan W240 Cashew & Dry Fruits',
      city: state.suppliers[1]?.city ?? 'Goa / Kollam',
      role: 'SUPPLIER_HUB',
      lat: 15.29,
      lon: 74.12,
      metricLabel: 'Premium Dry-Fruit Supply',
      metricValue: `${state.suppliers[1]?.onTimeRatePct ?? 95}% On-Time · W240 Kaju`,
      emphasis: 0.95,
    },
    {
      id: 'SUP-SAFFRON',
      code: 'SUP-03',
      label: state.suppliers[2]?.name ?? 'Pampore Kesar & Cardamom Guild',
      city: state.suppliers[2]?.city ?? 'Pampore, Kashmir',
      role: 'SUPPLIER_HUB',
      lat: 34.02,
      lon: 74.92,
      metricLabel: 'Spice Traceability',
      metricValue: `${state.suppliers[2]?.qualityScorePct ?? 99}% Grade-A Kesar`,
      emphasis: 0.95,
    },
    {
      id: 'DIST-BULK',
      code: 'BULK-01',
      label: 'Delhi & North Wedding Gifting Desk',
      city: 'New Delhi, India',
      role: 'DISTRIBUTION',
      lat: 28.61,
      lon: 77.21,
      metricLabel: 'Active Bulk Orders',
      metricValue: `${state.bulkOrders.length} Confirmed Events`,
      emphasis: 1.0,
    },
    {
      id: 'DIST-EXPORT',
      code: 'EXP-01',
      label: 'Dubai & Gulf Festive Mithai Hub',
      city: 'Dubai, UAE',
      role: 'DISTRIBUTION',
      lat: 25.2,
      lon: 55.27,
      metricLabel: 'Active Campaigns',
      metricValue: `${state.campaigns.filter((c) => c.status === 'ACTIVE').length} Live Campaigns`,
      emphasis: 0.95,
    },
    {
      id: 'DIST-WEST',
      code: 'HUB-W',
      label: 'London Diaspora Festive Fulfillment',
      city: 'London, UK',
      role: 'DISTRIBUTION',
      lat: 51.5,
      lon: -0.12,
      metricLabel: 'Raw Material SKUs',
      metricValue: `${state.rawMaterials.length} Tracked Inputs`,
      emphasis: 0.9,
    },
    {
      id: 'DIST-EAST',
      code: 'HUB-E',
      label: 'Singapore & APAC Gift-Box Corridor',
      city: 'Singapore',
      role: 'DISTRIBUTION',
      lat: 1.35,
      lon: 103.82,
      metricLabel: 'Finished Lots Active',
      metricValue: `${state.batches.length} Batches Traced`,
      emphasis: 0.9,
    },
  ];

  const arcs: GlobeArc[] = [
    {
      id: 'ARC-DAIRY-HQ',
      fromId: 'SUP-DAIRY',
      toId: 'HQ-01',
      label: 'Fresh Khoya & Full-Cream Milk Cold Chain',
      kind: 'RAW_SUPPLY',
      volumeLabel: 'Daily 05:30 AM GRN',
      altitude: 0.34,
    },
    {
      id: 'ARC-NUTS-HQ',
      fromId: 'SUP-NUTS',
      toId: 'HQ-01',
      label: 'W240 Cashew & Pistachio Inbound',
      kind: 'RAW_SUPPLY',
      volumeLabel: 'Certified Dry Fruits',
      altitude: 0.28,
    },
    {
      id: 'ARC-SAFFRON-HQ',
      fromId: 'SUP-SAFFRON',
      toId: 'HQ-01',
      label: 'Kesar & Green Cardamom Micro-Lot',
      kind: 'RAW_SUPPLY',
      volumeLabel: 'High-Value Spice Trace',
      altitude: 0.26,
    },
    {
      id: 'ARC-WEST-DAIRY',
      fromId: 'DIST-WEST',
      toId: 'SUP-DAIRY',
      label: 'Desi Ghee & Refined Sugar Corridor',
      kind: 'RAW_SUPPLY',
      volumeLabel: 'Bulk Mill Dispatch',
      altitude: 0.32,
    },
    {
      id: 'ARC-HQ-BRA',
      fromId: 'HQ-01',
      toId: 'BR-A',
      label: 'HQ-01 → Civil Lines Daily Mithai Dispatch',
      kind: 'BRANCH_TRANSFER',
      volumeLabel: `${Math.round(transferToAKg * 10) / 10} kg transferred`,
      altitude: 0.26,
    },
    {
      id: 'ARC-HQ-BRB',
      fromId: 'HQ-01',
      toId: 'BR-B',
      label: 'HQ-01 → Pandri Market Express Refill',
      kind: 'BRANCH_TRANSFER',
      volumeLabel: `${Math.round(transferToBKg * 10) / 10} kg transferred`,
      altitude: 0.28,
    },
    {
      id: 'ARC-BRA-BULK',
      fromId: 'BR-A',
      toId: 'DIST-BULK',
      label: 'Wedding Hamper & Corporate Delivery',
      kind: 'RETAIL_FLOW',
      volumeLabel: `${state.bulkOrders.length} active bookings`,
      altitude: 0.42,
    },
    {
      id: 'ARC-BRB-EAST',
      fromId: 'BR-B',
      toId: 'DIST-EAST',
      label: 'Festive Gift-Box & Tin Fulfillment',
      kind: 'RETAIL_FLOW',
      volumeLabel: 'Batch-Tagged Lots',
      altitude: 0.38,
    },
    {
      id: 'ARC-EXPORT-WEST',
      fromId: 'DIST-EXPORT',
      toId: 'SUP-DAIRY',
      label: 'Festive Demand Forecast Signal',
      kind: 'RETAIL_FLOW',
      volumeLabel: 'AI Demand Sync',
      altitude: 0.44,
    },
    {
      id: 'ARC-EAST-EXPORT',
      fromId: 'DIST-EAST',
      toId: 'DIST-EXPORT',
      label: 'Global Festive Mithai Distribution Arc',
      kind: 'RETAIL_FLOW',
      volumeLabel: 'Synchronized Ledger',
      altitude: 0.48,
    },
  ];

  return {
    nodes,
    arcs,
    summary: {
      totalSalesINR: profitability.totals.totalRevenueINR,
      totalSalesFormatted: formatINR(profitability.totals.totalRevenueINR),
      realizedNetMarginPct: profitability.totals.realizedNetMarginPct,
      branchCount: state.branches.length,
      supplierCount: state.suppliers.length,
      ledgerEventsCount: state.ledger.length,
      totalTransferKg,
      todayDate: state.todayDate,
    },
  };
}
