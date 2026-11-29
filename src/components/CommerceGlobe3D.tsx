import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  WORLD_CONTINENT_POLYGONS,
  fbmPeriodic,
  lonLatToEquirectangular,
} from '../engine/earthGeometry';
import {
  buildGreatCircleArcPoints,
  latLonToVec3,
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

interface EarthThemePalette {
  oceanDeep: string;
  oceanMid: string;
  oceanGlow: string;
  coastGlow: string;
  landBase: string;
  landHighlight: string;
  landStroke: string;
  polarIce: string;
  cloudTint: number;
  cloudOpacity: number;
  emissive: number;
  emissiveIntensity: number;
  wireColor: number;
  wireOpacity: number;
  arcSupply: number;
  arcTransfer: number;
  arcRetail: number;
  sparkColor: number;
  hqPinColor: string;
  branchPinColor: string;
  supplierPinColor: string;
  haloColor: number;
  haloIntensity: number;
  keyLightColor: number;
  keyLightIntensity: number;
  fillLightColor: number;
  fillLightIntensity: number;
  rimLightColor: number;
  rimLightIntensity: number;
}

const EARTH_PALETTES: Record<ThemeMode, EarthThemePalette> = {
  // Matches matricscorporation.com Studio: compact glowing amber-orange Earth with rich sunlit gold continents & wispy white clouds
  studio: {
    oceanDeep: '#9E3103',
    oceanMid: '#CC4B08',
    oceanGlow: '#EB741E',
    coastGlow: 'rgba(255, 224, 162, 0.42)',
    landBase: '#F6A044',
    landHighlight: '#FFE09E',
    landStroke: 'rgba(255, 232, 184, 0.46)',
    polarIce: 'rgba(255, 250, 240, 0.88)',
    cloudTint: 0xffffff,
    cloudOpacity: 0.68,
    emissive: 0x8f2e04,
    emissiveIntensity: 0.16,
    wireColor: 0xffe4b5,
    wireOpacity: 0.15,
    arcSupply: 0xffd584,
    arcTransfer: 0xffffff,
    arcRetail: 0xffe2a6,
    sparkColor: 0xffffff,
    hqPinColor: '#FFFFFF',
    branchPinColor: '#FFF0B8',
    supplierPinColor: '#FFD07A',
    haloColor: 0xffc670,
    haloIntensity: 0.44,
    keyLightColor: 0xfff3de,
    keyLightIntensity: 1.55,
    fillLightColor: 0xffa85c,
    fillLightIntensity: 0.62,
    rimLightColor: 0xffcc78,
    rimLightIntensity: 1.35,
  },
  dark: {
    oceanDeep: '#0B1320',
    oceanMid: '#121F33',
    oceanGlow: '#1B2D47',
    coastGlow: 'rgba(246, 114, 14, 0.45)',
    landBase: '#BA4D0E',
    landHighlight: '#EE8A2E',
    landStroke: 'rgba(255, 196, 112, 0.55)',
    polarIce: 'rgba(232, 238, 248, 0.72)',
    cloudTint: 0xffe8d2,
    cloudOpacity: 0.46,
    emissive: 0x220b03,
    emissiveIntensity: 0.2,
    wireColor: 0xf6720e,
    wireOpacity: 0.18,
    arcSupply: 0xf6720e,
    arcTransfer: 0xffe4a0,
    arcRetail: 0xffa642,
    sparkColor: 0xfff2cc,
    hqPinColor: '#FFF7E0',
    branchPinColor: '#FFC45E',
    supplierPinColor: '#F6720E',
    haloColor: 0xf6720e,
    haloIntensity: 0.5,
    keyLightColor: 0xffedd6,
    keyLightIntensity: 1.75,
    fillLightColor: 0x8eb8ff,
    fillLightIntensity: 0.65,
    rimLightColor: 0xff7b1c,
    rimLightIntensity: 1.55,
  },
  light: {
    oceanDeep: '#DEC9B6',
    oceanMid: '#EAD8C8',
    oceanGlow: '#F5E8DC',
    coastGlow: 'rgba(217, 78, 8, 0.35)',
    landBase: '#D9641E',
    landHighlight: '#F2944B',
    landStroke: 'rgba(154, 52, 18, 0.58)',
    polarIce: 'rgba(255, 252, 248, 0.85)',
    cloudTint: 0xffffff,
    cloudOpacity: 0.62,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.06,
    wireColor: 0xc2410c,
    wireOpacity: 0.16,
    arcSupply: 0xd94e08,
    arcTransfer: 0x7c2d12,
    arcRetail: 0xea580c,
    sparkColor: 0x431407,
    hqPinColor: '#7C2D12',
    branchPinColor: '#D94E08',
    supplierPinColor: '#EA580C',
    haloColor: 0xff9a44,
    haloIntensity: 0.28,
    keyLightColor: 0xfffaf2,
    keyLightIntensity: 2.2,
    fillLightColor: 0xdbeafe,
    fillLightIntensity: 0.9,
    rimLightColor: 0xf97316,
    rimLightIntensity: 1.15,
  },
};

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '') : '';
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

function traceContinentPath(
  ctx: CanvasRenderingContext2D,
  points: readonly (readonly [number, number])[],
  w: number,
  h: number
) {
  ctx.beginPath();
  points.forEach(([lon, lat], idx) => {
    const p = lonLatToEquirectangular(lon, lat, w, h);
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}

function createEarthColorTexture(palette: EarthThemePalette): THREE.CanvasTexture {
  const w = 1536;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. Shaded Ocean Gradient (equatorial warmth + deeper polar oceans)
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
    oceanGrad.addColorStop(0, palette.oceanDeep);
    oceanGrad.addColorStop(0.24, palette.oceanMid);
    oceanGrad.addColorStop(0.5, palette.oceanGlow);
    oceanGrad.addColorStop(0.76, palette.oceanMid);
    oceanGrad.addColorStop(1, palette.oceanDeep);
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ocean bathymetry variation (soft deterministic bands)
    ctx.save();
    for (let i = 0; i < 42; i++) {
      const u = (i * 0.6180339) % 1;
      const v = 0.14 + ((i * 0.37) % 0.72);
      const r = 45 + (i % 5) * 28;
      const g = ctx.createRadialGradient(u * w, v * h, 4, u * w, v * h, r);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.05)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(u * w, v * h, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. Soft coastal shelf halo around each continent
    ctx.save();
    ctx.shadowColor = palette.coastGlow;
    ctx.shadowBlur = 14;
    ctx.fillStyle = palette.landBase;
    for (const poly of WORLD_CONTINENT_POLYGONS) {
      if (poly.id === 'antarctica') continue;
      traceContinentPath(ctx, poly.points, w, h);
      ctx.fill();
    }
    ctx.restore();

    // 3. Organic satellite-style landmass fills with clipped topographic relief mottling
    for (const poly of WORLD_CONTINENT_POLYGONS) {
      traceContinentPath(ctx, poly.points, w, h);
      if (poly.id === 'antarctica') {
        ctx.fillStyle = palette.polarIce;
        ctx.fill();
      } else {
        const landGrad = ctx.createLinearGradient(0, h * 0.12, 0, h * 0.86);
        landGrad.addColorStop(0, palette.landHighlight);
        landGrad.addColorStop(0.42, palette.landBase);
        landGrad.addColorStop(0.75, palette.landHighlight);
        landGrad.addColorStop(1, palette.landBase);
        ctx.fillStyle = landGrad;
        ctx.fill();

        // Soft feathered coastal outline (drawn while path is still the continent polygon)
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = palette.landStroke;
        ctx.stroke();

        // Clipped deterministic terrain variation (highlands, basins, plains)
        ctx.save();
        ctx.clip();
        for (let k = 0; k < 22; k++) {
          const idxSeed = poly.id.charCodeAt(0) + k * 13;
          const pt = poly.points[k % poly.points.length];
          const p = lonLatToEquirectangular(pt[0], pt[1], w, h);
          const jitterX = (Math.sin(idxSeed * 1.7) * 0.5) * 44;
          const jitterY = (Math.cos(idxSeed * 2.3) * 0.5) * 32;
          const rad = 18 + (idxSeed % 5) * 14;
          const reliefGrad = ctx.createRadialGradient(
            p.x + jitterX,
            p.y + jitterY,
            2,
            p.x + jitterX,
            p.y + jitterY,
            rad
          );
          const bright = k % 2 === 0;
          reliefGrad.addColorStop(
            0,
            bright ? 'rgba(255, 248, 226, 0.24)' : 'rgba(92, 32, 6, 0.16)'
          );
          reliefGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = reliefGrad;
          ctx.beginPath();
          ctx.arc(p.x + jitterX, p.y + jitterY, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 4. Arctic polar ice rim at top of map (matches Matrics frosty top cap)
    const arcticGrad = ctx.createLinearGradient(0, 0, 0, h * 0.13);
    arcticGrad.addColorStop(0, palette.polarIce);
    arcticGrad.addColorStop(0.6, 'rgba(255, 250, 242, 0.28)');
    arcticGrad.addColorStop(1, 'rgba(255, 250, 242, 0)');
    ctx.fillStyle = arcticGrad;
    ctx.fillRect(0, 0, w, h * 0.13);

    // 5. Subtle geographic graticule (very faint so Earth continents dominate)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 12; i++) {
      const y = (i / 12) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    for (let i = 0; i < 24; i++) {
      const x = (i / 24) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates paired roughness & bump textures:
 * - Oceans are smooth/glossy (low roughness -> crisp specular sun glint)
 * - Continents are slightly raised & matte/satin (higher roughness + subtle relief)
 */
function createEarthSurfaceMaps(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 512;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  if (rCtx && bCtx) {
    // Ocean: glossy (roughness ~0.22 -> RGB 56), low elevation (RGB 40)
    rCtx.fillStyle = 'rgb(58, 58, 58)';
    rCtx.fillRect(0, 0, w, h);
    bCtx.fillStyle = 'rgb(42, 42, 42)';
    bCtx.fillRect(0, 0, w, h);

    // Landmasses: matte-satin (roughness ~0.64 -> RGB 165), raised elevation (RGB 190)
    rCtx.fillStyle = 'rgb(165, 165, 165)';
    bCtx.shadowColor = 'rgb(180, 180, 180)';
    bCtx.shadowBlur = 6;
    bCtx.fillStyle = 'rgb(196, 196, 196)';

    for (const poly of WORLD_CONTINENT_POLYGONS) {
      traceContinentPath(rCtx, poly.points, w, h);
      rCtx.fill();
      traceContinentPath(bCtx, poly.points, w, h);
      bCtx.fill();
    }
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { roughnessMap, bumpMap };
}

/**
 * Generates deterministic swirling wispy white cloud cover with polar caps
 * and delicate equatorial trade-wind streaks (transparent alpha channel).
 */
function createEarthCloudTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(w, h);
    const data = img.data;

    for (let y = 0; y < h; y++) {
      const v = y / (h - 1);
      const latAbs = Math.abs(v - 0.5) * 2; // 0 at equator, 1 at poles

      for (let x = 0; x < w; x++) {
        const u = x / w;
        // Domain-warped seamless periodic fBM for realistic swirling weather wisps
        const warpU = u + (fbmPeriodic(u, v, 4, 2, 3, 11) - 0.5) * 0.14;
        const warpV = v + (fbmPeriodic(u, v, 6, 3, 3, 29) - 0.5) * 0.08;
        const n = fbmPeriodic(warpU, warpV, 8, 5, 4, 47);

        // Keep mid-latitudes partially clear so India & continents remain clearly legible,
        // while adding crisp Matrics-style wispy cloud bands along poles & oceans
        const polarBoost = latAbs > 0.78 ? (latAbs - 0.78) * 3.2 : 0;
        const density = Math.max(0, Math.min(1, (n - 0.54) * 3.1 + polarBoost));
        const alpha = Math.round(Math.pow(density, 1.35) * 240);

        const idx = (y * w + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 252;
        data[idx + 2] = 248;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createPinGlowTexture(hexColor: string): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 1, cx, cx, cx);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.22, hexColor);
    grad.addColorStop(0.55, `${hexColor}66`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface ThemeBindings {
  earthMat: THREE.MeshPhysicalMaterial;
  cloudMat: THREE.MeshStandardMaterial;
  wireMat: THREE.LineBasicMaterial;
  arcSupplyMat: THREE.MeshBasicMaterial;
  arcTransferMat: THREE.MeshBasicMaterial;
  arcRetailMat: THREE.MeshBasicMaterial;
  sparkMat: THREE.MeshBasicMaterial;
  haloUniforms: {
    uColor: { value: THREE.Color };
    uIntensity: { value: number };
  };
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  currentEarthTexture: THREE.CanvasTexture | null;
  pinTextures: {
    hq: THREE.CanvasTexture;
    branch: THREE.CanvasTexture;
    supplier: THREE.CanvasTexture;
  };
  pinSpritesByRole: {
    hq: THREE.Sprite[];
    branch: THREE.Sprite[];
    supplier: THREE.Sprite[];
  };
}

export function CommerceGlobe3D({
  network,
  theme,
  selectedNodeId,
  onSelectNode,
  className = '',
}: CommerceGlobe3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [isReady, setIsReady] = useState(false);

  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;

  const networkRef = useRef<SweetShopGlobeNetwork>(network);
  networkRef.current = network;

  const selectedNodeIdRef = useRef<string | null>(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;

  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const bindingsRef = useRef<ThemeBindings | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const palette = EARTH_PALETTES[themeRef.current];
    const initialNetwork = networkRef.current;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // RoomEnvironment reflections via PMREM on every device for glossy glass-Earth sheen
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.62;
    roomEnv.dispose();
    pmrem.dispose();

    // Compact Matrics-proportioned Earth framing (~38% viewport height, matches matricscorporation.com)
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(0, 0.12, 8.5);
    camera.lookAt(0, 0.06, 0);

    // Warm sunlit key + soft fill + backlit atmospheric rim light
    const fillLight = new THREE.HemisphereLight(
      palette.fillLightColor,
      0x3a1404,
      palette.fillLightIntensity
    );
    scene.add(fillLight);

    const keyLight = new THREE.DirectionalLight(palette.keyLightColor, palette.keyLightIntensity);
    keyLight.position.set(4.5, 4.2, 6.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(palette.rimLightColor, palette.rimLightIntensity);
    rimLight.position.set(-5.0, -2.5, -4.5);
    scene.add(rimLight);

    // Earth axial tilt rig (centered slightly above dock with generous studio whitespace)
    const globeTiltRig = new THREE.Group();
    globeTiltRig.position.y = 0.22;
    globeTiltRig.rotation.z = THREE.MathUtils.degToRad(12);
    globeTiltRig.rotation.x = THREE.MathUtils.degToRad(14);
    scene.add(globeTiltRig);

    const globeGroup = new THREE.Group();
    const GLOBE_RADIUS = 1.12;

    // Orient Raipur / India (21.25N, 81.63E) directly toward the front camera on load!
    const indiaPos = latLonToVec3(21.25, 81.63, GLOBE_RADIUS);
    globeGroup.rotation.y = Math.PI + Math.atan2(indiaPos.x, -indiaPos.z);
    globeTiltRig.add(globeGroup);

    // 1. Glossy Sunlit Earth Sphere (Real Continents + Ocean Roughness + Topographic Bump)
    const earthColorTex = createEarthColorTexture(palette);
    const { roughnessMap, bumpMap } = createEarthSurfaceMaps();
    const earthGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 64, 48);
    const earthMat = new THREE.MeshPhysicalMaterial({
      map: earthColorTex,
      roughnessMap,
      bumpMap,
      bumpScale: 0.028,
      emissive: palette.emissive,
      emissiveIntensity: palette.emissiveIntensity,
      metalness: 0.08,
      roughness: 0.52,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    globeGroup.add(earthMesh);

    // 2. Drifting Translucent Wispy White Cloud Layer (signature Matrics Earth look)
    const cloudTex = createEarthCloudTexture();
    const cloudGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.018, 56, 40);
    const cloudMat = new THREE.MeshStandardMaterial({
      map: cloudTex,
      color: palette.cloudTint,
      transparent: true,
      opacity: palette.cloudOpacity,
      roughness: 0.92,
      metalness: 0.0,
      depthWrite: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    globeGroup.add(cloudMesh);

    // 3. Delicate Hairline Outer Geodesic Wireframe Shell (subtle Matrics commerce mesh)
    const wireIco = new THREE.IcosahedronGeometry(GLOBE_RADIUS * 1.044, 2);
    const wireGeo = new THREE.WireframeGeometry(wireIco);
    wireIco.dispose();
    const wireMat = new THREE.LineBasicMaterial({
      color: palette.wireColor,
      transparent: true,
      opacity: palette.wireOpacity,
    });
    const wireLines = new THREE.LineSegments(wireGeo, wireMat);
    globeGroup.add(wireLines);

    // 4. Soft Backlit Atmospheric Rim Glow (flush with outer cloud limb, zero hard outer ring)
    const haloUniforms = {
      uColor: { value: new THREE.Color(palette.haloColor) },
      uIntensity: { value: palette.haloIntensity },
    };
    const haloGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.032, 48, 36);
    const haloMat = new THREE.ShaderMaterial({
      uniforms: haloUniforms,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPosition;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewPosition = -mvPosition.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec3 vNormal;
        varying vec3 vViewPosition;
        void main() {
          vec3 viewDir = normalize(vViewPosition);
          float rim = 1.0 - max(0.0, dot(vNormal, viewDir));
          float glow = pow(rim, 3.0) * uIntensity;
          gl_FragColor = vec4(uColor, glow);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    globeTiltRig.add(haloMesh);

    // 5. Crisp Pinpoint City/Hub Light Sprites + Invisible Interactive Click Targets
    const pinTextures = {
      hq: createPinGlowTexture(palette.hqPinColor),
      branch: createPinGlowTexture(palette.branchPinColor),
      supplier: createPinGlowTexture(palette.supplierPinColor),
    };
    const pinSpritesByRole = {
      hq: [] as THREE.Sprite[],
      branch: [] as THREE.Sprite[],
      supplier: [] as THREE.Sprite[],
    };
    const pinSpriteByNodeId = new Map<string, { sprite: THREE.Sprite; baseSize: number }>();

    const hitSphereGeo = new THREE.SphereGeometry(0.14, 10, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const interactiveHitMeshes: THREE.Mesh[] = [];
    const nodePositions = new Map<string, THREE.Vector3>();

    for (const node of initialNetwork.nodes) {
      const posObj = latLonToVec3(node.lat, node.lon, GLOBE_RADIUS * 1.024);
      const pos = new THREE.Vector3(posObj.x, posObj.y, posObj.z);
      nodePositions.set(node.id, pos);

      const roleKey =
        node.role === 'CENTRAL_KITCHEN'
          ? 'hq'
          : node.role === 'RETAIL_BRANCH'
          ? 'branch'
          : 'supplier';
      const spriteMat = new THREE.SpriteMaterial({
        map: pinTextures[roleKey],
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.copy(pos);
      const baseSize =
        node.role === 'CENTRAL_KITCHEN'
          ? 0.24
          : node.role === 'RETAIL_BRANCH'
          ? 0.16
          : 0.13;
      sprite.scale.set(baseSize, baseSize, 1);
      globeGroup.add(sprite);

      pinSpritesByRole[roleKey].push(sprite);
      pinSpriteByNodeId.set(node.id, { sprite, baseSize });

      const hitTarget = new THREE.Mesh(hitSphereGeo, hitMat);
      hitTarget.position.copy(pos);
      hitTarget.userData.nodeId = node.id;
      globeGroup.add(hitTarget);
      interactiveHitMeshes.push(hitTarget);
    }

    // 6. Delicate Hairline Curved Trade Arcs + Subtle Moving Sparks
    const arcSupplyMat = new THREE.MeshBasicMaterial({
      color: palette.arcSupply,
      transparent: true,
      opacity: 0.56,
    });
    const arcTransferMat = new THREE.MeshBasicMaterial({
      color: palette.arcTransfer,
      transparent: true,
      opacity: 0.82,
    });
    const arcRetailMat = new THREE.MeshBasicMaterial({
      color: palette.arcRetail,
      transparent: true,
      opacity: 0.5,
    });
    const sparkMat = new THREE.MeshBasicMaterial({ color: palette.sparkColor });

    interface AnimatedSpark {
      mesh: THREE.Mesh;
      curve: THREE.CatmullRomCurve3;
      phase: number;
      speed: number;
    }

    const animatedSparks: AnimatedSpark[] = [];
    const sparkGeo = new THREE.SphereGeometry(0.014, 8, 8);

    initialNetwork.arcs.forEach((arc, idx) => {
      const fromPos = nodePositions.get(arc.fromId);
      const toPos = nodePositions.get(arc.toId);
      if (!fromPos || !toPos) return;

      const dist = fromPos.distanceTo(toPos);
      // Proportional graceful lift so nearby Indian arcs stay low and intercontinental arcs arch cleanly
      const scaledAltitude = Math.min(0.42, Math.max(0.09, dist * 0.16));

      const rawPts = buildGreatCircleArcPoints(
        { x: fromPos.x, y: fromPos.y, z: fromPos.z },
        { x: toPos.x, y: toPos.y, z: toPos.z },
        GLOBE_RADIUS * 1.022,
        scaledAltitude,
        28
      );
      const curvePts = rawPts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      const curve = new THREE.CatmullRomCurve3(curvePts);

      const tubeRadius = arc.kind === 'BRANCH_TRANSFER' ? 0.0055 : 0.0038;
      const tubeGeo = new THREE.TubeGeometry(curve, 36, tubeRadius, 5, false);
      const arcMat =
        arc.kind === 'BRANCH_TRANSFER'
          ? arcTransferMat
          : arc.kind === 'RAW_SUPPLY'
          ? arcSupplyMat
          : arcRetailMat;
      const arcMesh = new THREE.Mesh(tubeGeo, arcMat);
      globeGroup.add(arcMesh);

      const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
      globeGroup.add(sparkMesh);
      animatedSparks.push({
        mesh: sparkMesh,
        curve,
        phase: (idx * 0.23) % 1,
        speed: arc.kind === 'BRANCH_TRANSFER' ? 0.22 : 0.16,
      });
    });

    bindingsRef.current = {
      earthMat,
      cloudMat,
      wireMat,
      arcSupplyMat,
      arcTransferMat,
      arcRetailMat,
      sparkMat,
      haloUniforms,
      keyLight,
      fillLight,
      rimLight,
      currentEarthTexture: earthColorTex,
      pinTextures,
      pinSpritesByRole,
    };

    // Interactive orbit & click-to-inspect state
    let isDragging = false;
    let dragDistance = 0;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let targetYaw = globeGroup.rotation.y;
    let targetPitch = globeTiltRig.rotation.x;
    let currentYaw = targetYaw;
    let currentPitch = targetPitch;

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const scratchPoint = new THREE.Vector3();

    const pickNodeAtClientPoint = (clientX: number, clientY: number): GlobeNode | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(interactiveHitMeshes, false);
      if (hits.length === 0) return null;
      const hitNodeId = hits[0].object.userData.nodeId as string | undefined;
      if (!hitNodeId) return null;
      return networkRef.current.nodes.find((n) => n.id === hitNodeId) ?? null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragDistance = 0;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        targetYaw += dx * 0.007;
        targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.005, -0.65, 0.72);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      renderer.domElement.style.cursor = 'grab';
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release failure
      }
      if (dragDistance < 8) {
        const hitNode = pickNodeAtClientPoint(e.clientX, e.clientY);
        if (hitNode && onSelectNodeRef.current) {
          onSelectNodeRef.current(hitNode);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 280);
        const h = Math.max(Math.floor(entry.contentRect.height), 280);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        renderer.render(scene, camera);
      }
    });
    resizeObserver.observe(container);

    // Software-WebGL fence pacing helper
    let disposed = false;
    let rafId = 0;
    let pollTimerId = 0;
    const gl2 = renderer.getContext() as WebGL2RenderingContext;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      if (isSoftwareGl && typeof gl2.fenceSync === 'function') {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        if (sync) {
          const poll = () => {
            if (disposed) {
              gl2.deleteSync(sync);
              return;
            }
            if (gl2.getSyncParameter(sync, gl2.SYNC_STATUS) === gl2.SIGNALED) {
              gl2.deleteSync(sync);
              pollTimerId = window.setTimeout(cb, 80);
            } else {
              pollTimerId = window.setTimeout(poll, 16);
            }
          };
          pollTimerId = window.setTimeout(poll, 16);
          return;
        }
      }
      rafId = window.requestAnimationFrame(cb);
    };

    let lastTime = performance.now();
    let elapsed = 0;
    let firstFrameDone = false;

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      elapsed += dt;

      if (!isDragging) {
        targetYaw += dt * 0.13;
      }

      currentYaw = THREE.MathUtils.damp(currentYaw, targetYaw, 6, dt);
      currentPitch = THREE.MathUtils.damp(currentPitch, targetPitch, 6, dt);

      globeGroup.rotation.y = currentYaw;
      globeTiltRig.rotation.x = currentPitch;

      // Subtle independent atmospheric cloud drift
      cloudMesh.rotation.y = elapsed * 0.025;

      // Advance delicate commerce sparks along arcs (zero GC)
      for (let i = 0; i < animatedSparks.length; i++) {
        const sp = animatedSparks[i];
        const t = (sp.phase + elapsed * sp.speed) % 1;
        sp.curve.getPointAt(t, scratchPoint);
        sp.mesh.position.copy(scratchPoint);
      }

      // Gently emphasize selected hub light sprite
      const activeId = selectedNodeIdRef.current;
      pinSpriteByNodeId.forEach(({ sprite, baseSize }, id) => {
        const targetSize = id === activeId ? baseSize * 1.45 : baseSize;
        const nextSize = THREE.MathUtils.damp(sprite.scale.x, targetSize, 8, dt);
        sprite.scale.set(nextSize, nextSize, 1);
      });

      renderer.render(scene, camera);

      if (!firstFrameDone) {
        firstFrameDone = true;
        setIsReady(true);
      }

      afterDraw(tick);
    };

    tick();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (pollTimerId) window.clearTimeout(pollTimerId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            m.dispose();
          }
        }
      });
      bindingsRef.current?.currentEarthTexture?.dispose();
      bindingsRef.current?.pinTextures.hq.dispose();
      bindingsRef.current?.pinTextures.branch.dispose();
      bindingsRef.current?.pinTextures.supplier.dispose();
      bindingsRef.current = null;
      roughnessMap.dispose();
      bumpMap.dispose();
      cloudTex.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update Earth textures & materials instantaneously when theme changes
  useEffect(() => {
    const bindings = bindingsRef.current;
    if (!bindings) return;
    const palette = EARTH_PALETTES[theme];

    const nextEarthTex = createEarthColorTexture(palette);
    bindings.currentEarthTexture?.dispose();
    bindings.currentEarthTexture = nextEarthTex;

    bindings.earthMat.map = nextEarthTex;
    bindings.earthMat.emissive.setHex(palette.emissive);
    bindings.earthMat.emissiveIntensity = palette.emissiveIntensity;
    bindings.earthMat.needsUpdate = true;

    bindings.cloudMat.color.setHex(palette.cloudTint);
    bindings.cloudMat.opacity = palette.cloudOpacity;

    bindings.wireMat.color.setHex(palette.wireColor);
    bindings.wireMat.opacity = palette.wireOpacity;

    bindings.arcSupplyMat.color.setHex(palette.arcSupply);
    bindings.arcTransferMat.color.setHex(palette.arcTransfer);
    bindings.arcRetailMat.color.setHex(palette.arcRetail);
    bindings.sparkMat.color.setHex(palette.sparkColor);

    const nextHqTex = createPinGlowTexture(palette.hqPinColor);
    const nextBranchTex = createPinGlowTexture(palette.branchPinColor);
    const nextSupplierTex = createPinGlowTexture(palette.supplierPinColor);

    bindings.pinTextures.hq.dispose();
    bindings.pinTextures.branch.dispose();
    bindings.pinTextures.supplier.dispose();
    bindings.pinTextures = {
      hq: nextHqTex,
      branch: nextBranchTex,
      supplier: nextSupplierTex,
    };

    bindings.pinSpritesByRole.hq.forEach((s) => {
      s.material.map = nextHqTex;
      s.material.needsUpdate = true;
    });
    bindings.pinSpritesByRole.branch.forEach((s) => {
      s.material.map = nextBranchTex;
      s.material.needsUpdate = true;
    });
    bindings.pinSpritesByRole.supplier.forEach((s) => {
      s.material.map = nextSupplierTex;
      s.material.needsUpdate = true;
    });

    bindings.haloUniforms.uColor.value.setHex(palette.haloColor);
    bindings.haloUniforms.uIntensity.value = palette.haloIntensity;

    bindings.keyLight.color.setHex(palette.keyLightColor);
    bindings.keyLight.intensity = palette.keyLightIntensity;
    bindings.fillLight.color.setHex(palette.fillLightColor);
    bindings.fillLight.intensity = palette.fillLightIntensity;
    bindings.rimLight.color.setHex(palette.rimLightColor);
    bindings.rimLight.intensity = palette.rimLightIntensity;
  }, [theme]);

  return (
    <div
      ref={mountRef}
      data-testid="globe-3d-canvas"
      data-globe-ready={isReady ? 'true' : 'false'}
      aria-label="Interactive 3D MithaiMatrics Earth Commerce Globe"
      className={`w-full h-full select-none ${className}`}
    />
  );
}
