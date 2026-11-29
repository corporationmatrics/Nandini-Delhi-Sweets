import { useEffect, useRef, useState } from 'react';
import { WORLD_CONTINENT_POLYGONS } from '../engine/earthGeometry';
import {
  buildGreatCircleArcPoints,
  latLonToVec3,
  type GlobeArcKind,
  type GlobeNode,
  type SweetShopGlobeNetwork,
} from '../engine/globeNetwork';
import type { ThemeMode } from '../engine/types';

interface CommerceGlobe3DProps {
  network: SweetShopGlobeNetwork;
  theme: ThemeMode;
  selectedNodeId: string | null;
  onSelectNode?: (node: GlobeNode) => void;
  className?: string;
}

interface GlobePalette {
  oceanLight: string;
  oceanMid: string;
  oceanDeep: string;
  halo: string;
  graticule: string;
  landFill: string;
  landStroke: string;
  arcSupply: string;
  arcTransfer: string;
  arcRetail: string;
  spark: string;
  hqPin: string;
  branchPin: string;
  supplierPin: string;
  labelBg: string;
  labelText: string;
}

const GLOBE_PALETTES: Record<ThemeMode, GlobePalette> = {
  studio: {
    oceanLight: '#F3822B',
    oceanMid: '#CC4B08',
    oceanDeep: '#842602',
    halo: 'rgba(255, 206, 128, 0.36)',
    graticule: 'rgba(255, 228, 181, 0.14)',
    landFill: '#F7A94F',
    landStroke: 'rgba(255, 236, 196, 0.52)',
    arcSupply: 'rgba(255, 213, 132, 0.72)',
    arcTransfer: 'rgba(255, 255, 255, 0.88)',
    arcRetail: 'rgba(255, 226, 166, 0.78)',
    spark: '#FFFFFF',
    hqPin: '#FFFFFF',
    branchPin: '#FFF0B8',
    supplierPin: '#FFD07A',
    labelBg: 'rgba(28, 11, 4, 0.78)',
    labelText: '#FFF8EE',
  },
  dark: {
    oceanLight: '#1F3556',
    oceanMid: '#121F33',
    oceanDeep: '#09111D',
    halo: 'rgba(246, 114, 14, 0.34)',
    graticule: 'rgba(246, 114, 14, 0.16)',
    landFill: '#C25312',
    landStroke: 'rgba(255, 196, 112, 0.55)',
    arcSupply: 'rgba(246, 114, 14, 0.76)',
    arcTransfer: 'rgba(255, 228, 160, 0.9)',
    arcRetail: 'rgba(255, 166, 66, 0.78)',
    spark: '#FFF2CC',
    hqPin: '#FFF7E0',
    branchPin: '#FFC45E',
    supplierPin: '#F6720E',
    labelBg: 'rgba(11, 15, 23, 0.84)',
    labelText: '#FFF4E6',
  },
  light: {
    oceanLight: '#FBE6D1',
    oceanMid: '#E9C5A4',
    oceanDeep: '#C89468',
    halo: 'rgba(234, 88, 4, 0.22)',
    graticule: 'rgba(120, 53, 15, 0.14)',
    landFill: '#DF6519',
    landStroke: 'rgba(124, 45, 18, 0.42)',
    arcSupply: 'rgba(194, 65, 12, 0.72)',
    arcTransfer: 'rgba(124, 45, 18, 0.88)',
    arcRetail: 'rgba(234, 88, 12, 0.76)',
    spark: '#7C2D12',
    hqPin: '#7C2D12',
    branchPin: '#C2410C',
    supplierPin: '#EA580C',
    labelBg: 'rgba(255, 251, 247, 0.92)',
    labelText: '#1F140E',
  },
};

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function rotatePoint(p: Vec3, yaw: number, pitch: number): Vec3 {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x1 = p.x * cosY + p.z * sinY;
  const z1 = -p.x * sinY + p.z * cosY;

  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y2 = p.y * cosP - z1 * sinP;
  const z2 = p.y * sinP + z1 * cosP;

  return { x: x1, y: y2, z: z2 };
}

function targetAnglesForNode(node: GlobeNode): { yaw: number; pitch: number } {
  const p = latLonToVec3(node.lat, node.lon, 1);
  const yaw = -Math.atan2(p.x, p.z);
  const pitch = Math.asin(Math.max(-0.85, Math.min(0.85, p.y))) * 0.72;
  return { yaw, pitch };
}

/**
 * Lightweight 60fps pure HTML5 2D Canvas orthographic 3D globe.
 * Zero Three.js dependency (~573 KB smaller), drag-to-orbit, clickable pins, and animated supply-chain arcs.
 */
export function CommerceGlobe3D({
  network,
  theme,
  selectedNodeId,
  onSelectNode,
  className = '',
}: CommerceGlobe3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const selectedNodeIdRef = useRef(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;

  const themeRef = useRef(theme);
  themeRef.current = theme;

  const networkRef = useRef(network);
  networkRef.current = network;

  const rotRef = useRef({
    yaw: -0.35,
    pitch: 0.34,
    targetYaw: null as number | null,
    targetPitch: null as number | null,
    dragging: false,
    dragMoved: false,
    lastX: 0,
    lastY: 0,
  });

  const projectedPinsRef = useRef<Array<{ node: GlobeNode; sx: number; sy: number; r: number }>>([]);

  // Smoothly focus camera when selected node changes
  useEffect(() => {
    if (!selectedNodeId) return;
    const node = network.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return;
    const target = targetAnglesForNode(node);
    rotRef.current.targetYaw = target.yaw;
    rotRef.current.targetPitch = target.pitch;
  }, [selectedNodeId, network.nodes]);

  // Precompute 3D continent unit vectors and arc polylines once per network change
  const precomputedRef = useRef<{
    continents: Vec3[][];
    arcs: Array<{ kind: GlobeArcKind; points: Vec3[]; phase: number }>;
  }>({ continents: [], arcs: [] });

  useEffect(() => {
    const continents = WORLD_CONTINENT_POLYGONS.map((poly) =>
      poly.points.map(([lon, lat]) => latLonToVec3(lat, lon, 1))
    );
    const nodeMap = new Map(network.nodes.map((n) => [n.id, n]));
    const arcs: Array<{ kind: GlobeArcKind; points: Vec3[]; phase: number }> = [];
    network.arcs.forEach((arc, idx) => {
      const from = nodeMap.get(arc.fromId);
      const to = nodeMap.get(arc.toId);
      if (!from || !to) return;
      arcs.push({
        kind: arc.kind,
        points: buildGreatCircleArcPoints(
          latLonToVec3(from.lat, from.lon, 1),
          latLonToVec3(to.lat, to.lon, 1),
          1,
          Math.max(0.08, arc.altitude || 0.14),
          28
        ),
        phase: (idx * 0.23) % 1,
      });
    });

    precomputedRef.current = { continents, arcs };
  }, [network]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(300, rect.width);
      height = Math.max(300, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const rot = rotRef.current;
      if (!rot.dragging) {
        if (rot.targetYaw !== null && rot.targetPitch !== null) {
          let dYaw = rot.targetYaw - rot.yaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          const dPitch = rot.targetPitch - rot.pitch;
          rot.yaw += dYaw * Math.min(1, dt * 4.5);
          rot.pitch += dPitch * Math.min(1, dt * 4.5);
          if (Math.abs(dYaw) < 0.008 && Math.abs(dPitch) < 0.008) {
            rot.targetYaw = null;
            rot.targetPitch = null;
          }
        } else {
          rot.yaw += dt * 0.14;
        }
      }

      const pal = GLOBE_PALETTES[themeRef.current];
      const cx = width * 0.5;
      const cy = height * 0.48;
      const radius = Math.min(width, height) * 0.34;

      ctx.clearRect(0, 0, width, height);

      // Outer atmospheric rim halo
      const haloGrad = ctx.createRadialGradient(cx, cy, radius * 0.85, cx, cy, radius * 1.24);
      haloGrad.addColorStop(0, pal.halo);
      haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.24, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit spherical ocean body
      const oceanGrad = ctx.createRadialGradient(
        cx - radius * 0.32,
        cy - radius * 0.32,
        radius * 0.1,
        cx,
        cy,
        radius
      );
      oceanGrad.addColorStop(0, pal.oceanLight);
      oceanGrad.addColorStop(0.55, pal.oceanMid);
      oceanGrad.addColorStop(1, pal.oceanDeep);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = oceanGrad;
      ctx.fill();
      ctx.clip();

      // Subtle latitude & longitude wireframe graticule
      ctx.strokeStyle = pal.graticule;
      ctx.lineWidth = 0.8;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let penDown = false;
        for (let lon = -180; lon <= 180; lon += 10) {
          const r = rotatePoint(latLonToVec3(lat, lon, 1), rot.yaw, rot.pitch);
          if (r.z > 0) {
            const sx = cx + r.x * radius;
            const sy = cy - r.y * radius;
            if (!penDown) {
              ctx.moveTo(sx, sy);
              penDown = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            penDown = false;
          }
        }
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath();
        let penDown = false;
        for (let lat = -85; lat <= 85; lat += 10) {
          const r = rotatePoint(latLonToVec3(lat, lon, 1), rot.yaw, rot.pitch);
          if (r.z > 0) {
            const sx = cx + r.x * radius;
            const sy = cy - r.y * radius;
            if (!penDown) {
              ctx.moveTo(sx, sy);
              penDown = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            penDown = false;
          }
        }
        ctx.stroke();
      }

      // Continents (front hemisphere orthographic projection)
      ctx.fillStyle = pal.landFill;
      ctx.strokeStyle = pal.landStroke;
      ctx.lineWidth = 1;
      for (const poly of precomputedRef.current.continents) {
        let visibleCount = 0;
        const pts: Array<{ sx: number; sy: number; z: number }> = [];
        for (const p of poly) {
          const r = rotatePoint(p, rot.yaw, rot.pitch);
          if (r.z > -0.05) visibleCount += 1;
          pts.push({ sx: cx + r.x * radius, sy: cy - r.y * radius, z: r.z });
        }
        if (visibleCount < 2) continue;

        ctx.beginPath();
        let started = false;
        for (const pt of pts) {
          if (pt.z < -0.15) continue;
          if (!started) {
            ctx.moveTo(pt.sx, pt.sy);
            started = true;
          } else {
            ctx.lineTo(pt.sx, pt.sy);
          }
        }
        if (started) {
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      // Inner specular limb highlight
      const rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
      rimGrad.addColorStop(0, 'rgba(255,255,255,0)');
      rimGrad.addColorStop(1, 'rgba(255,235,200,0.16)');
      ctx.fillStyle = rimGrad;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

      ctx.restore();

      // Supply-chain & branch transfer great-circle arcs + animated sparks
      const tSec = now * 0.00035;
      for (const arc of precomputedRef.current.arcs) {
        const stroke =
          arc.kind === 'BRANCH_TRANSFER'
            ? pal.arcTransfer
            : arc.kind === 'RETAIL_FLOW'
              ? pal.arcRetail
              : pal.arcSupply;

        ctx.strokeStyle = stroke;
        ctx.lineWidth = arc.kind === 'BRANCH_TRANSFER' ? 2 : 1.5;
        ctx.beginPath();
        let penDown = false;
        const projPts: Array<{ sx: number; sy: number; z: number }> = [];
        for (const p of arc.points) {
          const r = rotatePoint(p, rot.yaw, rot.pitch);
          const sx = cx + r.x * radius;
          const sy = cy - r.y * radius;
          projPts.push({ sx, sy, z: r.z });
          if (r.z > -0.05) {
            if (!penDown) {
              ctx.moveTo(sx, sy);
              penDown = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          } else {
            penDown = false;
          }
        }
        ctx.stroke();

        // Moving spark along visible portion of arc
        if (projPts.length > 2) {
          const frac = (tSec + arc.phase) % 1;
          const idx = Math.min(projPts.length - 1, Math.floor(frac * (projPts.length - 1)));
          const sp = projPts[idx];
          if (sp.z > 0.02) {
            ctx.fillStyle = pal.spark;
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Interactive branch & supplier pins
      const activeId = selectedNodeIdRef.current;
      const nextPins: Array<{ node: GlobeNode; sx: number; sy: number; r: number }> = [];
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);

      for (const node of networkRef.current.nodes) {
        const vec = latLonToVec3(node.lat, node.lon, 1.01);
        const r = rotatePoint(vec, rot.yaw, rot.pitch);
        if (r.z < 0.02) continue;

        const sx = cx + r.x * radius;
        const sy = cy - r.y * radius;
        const isSelected = node.id === activeId;
        const isHq = node.role === 'CENTRAL_KITCHEN';
        const pinColor = isHq
          ? pal.hqPin
          : node.role === 'RETAIL_BRANCH'
            ? pal.branchPin
            : pal.supplierPin;
        const dotR = isSelected ? 6.5 : isHq ? 5.5 : 4.2;

        nextPins.push({ node, sx, sy, r: dotR + 8 });

        // Pulse ring on selected or HQ pin
        if (isSelected || isHq) {
          ctx.strokeStyle = pinColor;
          ctx.globalAlpha = isSelected ? 0.8 - pulse * 0.55 : 0.45 - pulse * 0.3;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy, dotR + 4 + pulse * 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.fillStyle = pinColor;
        ctx.beginPath();
        ctx.arc(sx, sy, dotR, 0, Math.PI * 2);
        ctx.fill();

        if (isSelected || isHq) {
          const text = node.code;
          ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
          const tw = ctx.measureText(text).width + 10;
          const bx = sx + 9;
          const by = sy - 10;
          ctx.fillStyle = pal.labelBg;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw, 18, 4);
          ctx.fill();
          ctx.fillStyle = pal.labelText;
          ctx.fillText(text, bx + 5, by + 12.5);
        }
      }

      projectedPinsRef.current = nextPins;
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const findPinAt = (clientX: number, clientY: number): GlobeNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (const pin of projectedPinsRef.current) {
      const dx = x - pin.sx;
      const dy = y - pin.sy;
      if (dx * dx + dy * dy <= pin.r * pin.r) return pin.node;
    }
    return null;
  };

  return (
    <canvas
      ref={canvasRef}
      aria-label="Interactive 3D Sweet Shop Network Globe"
      className={`w-full h-full block touch-none ${hoveredNodeId ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${className}`}
      onPointerDown={(e) => {
        rotRef.current.dragging = true;
        rotRef.current.dragMoved = false;
        rotRef.current.targetYaw = null;
        rotRef.current.targetPitch = null;
        rotRef.current.lastX = e.clientX;
        rotRef.current.lastY = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (rotRef.current.dragging) {
          const dx = e.clientX - rotRef.current.lastX;
          const dy = e.clientY - rotRef.current.lastY;
          if (Math.abs(dx) + Math.abs(dy) > 2) rotRef.current.dragMoved = true;
          rotRef.current.yaw += dx * 0.0065;
          rotRef.current.pitch = Math.max(-1.05, Math.min(1.05, rotRef.current.pitch + dy * 0.0055));
          rotRef.current.lastX = e.clientX;
          rotRef.current.lastY = e.clientY;
          return;
        }
        const hit = findPinAt(e.clientX, e.clientY);
        setHoveredNodeId(hit?.id ?? null);
      }}
      onPointerUp={(e) => {
        const wasClick = !rotRef.current.dragMoved;
        rotRef.current.dragging = false;
        if (wasClick) {
          const hit = findPinAt(e.clientX, e.clientY);
          if (hit) onSelectNodeRef.current?.(hit);
        }
      }}
      onPointerLeave={() => {
        rotRef.current.dragging = false;
        setHoveredNodeId(null);
      }}
    />
  );
}
