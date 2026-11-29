export type LonLat = readonly [number, number]; // [longitude (-180..180), latitude (-90..90)]

export interface ContinentPolygon {
  id: string;
  name: string;
  points: readonly LonLat[];
}

/**
 * Converts geographic [longitude, latitude] in degrees to 2D pixel coordinates
 * on an equirectangular world map texture (width x height).
 *
 * Matches Three.js SphereGeometry UV mapping when used with `latLonToVec3`:
 * lon = -180 -> u = 0, lon = 0 -> u = 0.5, lon = +180 -> u = 1
 * lat = +90  -> y = 0, lat = 0 -> y = 0.5, lat = -90  -> y = 1
 */
export function lonLatToEquirectangular(
  lonDeg: number,
  latDeg: number,
  width: number,
  height: number
): { x: number; y: number } {
  const clampedLon = Math.max(-180, Math.min(180, lonDeg));
  const clampedLat = Math.max(-90, Math.min(90, latDeg));
  return {
    x: ((clampedLon + 180) / 360) * width,
    y: ((90 - clampedLat) / 180) * height,
  };
}

/**
 * Ray-casting point-in-polygon test in geographic [lon, lat] space.
 */
export function isPointInPolygon(
  lon: number,
  lat: number,
  polygon: readonly LonLat[]
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Deterministic 2D value noise for subtle topographic relief and wispy cloud bands.
 */
function hash2(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function periodicValueNoise2D(
  x: number,
  y: number,
  periodX: number,
  seed = 1
): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const wrapX = (v: number) => ((v % periodX) + periodX) % periodX;
  const x0 = wrapX(ix);
  const x1 = wrapX(ix + 1);

  const a = hash2(x0, iy, seed);
  const b = hash2(x1, iy, seed);
  const c = hash2(x0, iy + 1, seed);
  const d = hash2(x1, iy + 1, seed);

  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

export function fbmPeriodic(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves = 4,
  seed = 1
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;

  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicValueNoise2D(u * fx, v * fy, fx, seed + o * 19);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

/**
 * Recognizable real-world continent & major island polygons ([lon, lat])
 * with detailed coastlines around India, Arabia, Africa, Europe, Asia,
 * Australia, the Americas, Greenland, Japan, UK, Madagascar, Indonesia, and Antarctica.
 */
export const WORLD_CONTINENT_POLYGONS: readonly ContinentPolygon[] = [
  {
    id: 'eurasia',
    name: 'Eurasia & India',
    points: [
      // Western Europe & Iberian Peninsula
      [-9.5, 37], [-9, 43], [-1.5, 43.5], [-4.5, 48.2], [2, 51], [6.5, 53.5],
      [8.5, 57], [10.5, 55.5], [12.5, 56], [11, 59], [5.5, 60.5], [10, 64],
      [16, 68.5], [25, 71], [31, 70], [41, 67.5], [44, 66], [58, 69],
      // Arctic Siberia
      [69, 72.5], [75, 72], [85, 74], [104, 77.2], [114, 73.5], [128, 72.5],
      [142, 73], [162, 70], [178, 66.5],
      // East Asia & Kamchatka
      [171, 61], [162, 56], [156, 51], [142, 54], [140, 46], [131, 42.5],
      [129, 35.5], [126, 35], [124.5, 40], [119, 39], [122, 37], [120, 34],
      [122, 31], [120, 26], [114, 22], [108, 21.5], [109, 12], [105, 9],
      [101, 13.5], [100, 8], [103.5, 1.3], [100.5, 5], [98, 16], [94.5, 16.5],
      // Bay of Bengal & Indian Subcontinent (crisp triangular Deccan + Gujarat)
      [91.5, 22.2], [88.5, 21.8], [85.8, 19.8], [81.5, 16.2], [80.3, 13],
      [79.5, 9.2], [77.5, 8.1], [75.8, 11], [74, 15.2], [72.8, 19.2],
      [72.6, 21.5], [70.2, 20.8], [68.8, 22.5], [69.5, 23.5], [67, 24.8],
      // Arabian Sea, Persian Gulf & Arabian Peninsula
      [61.5, 25.2], [56.5, 26.8], [50, 29.8], [51, 25.5], [56.2, 25.2],
      [59.5, 22.5], [54, 17], [44, 12.6], [42.5, 16], [39, 21.5], [35, 28],
      [33.8, 29.8], [32.6, 31.2],
      // Levant, Anatolia, Mediterranean & Italy
      [35.5, 33], [36, 36.5], [27, 36.8], [26.5, 40], [23.5, 38], [21.5, 39.5],
      [19.5, 41.5], [14, 45.5], [13.5, 43.5], [18.5, 40.2], [16, 38],
      [12.5, 41.8], [9, 44.3], [5, 43.3], [1, 41], [-1, 37.5], [-5.6, 36],
    ],
  },
  {
    id: 'sri-lanka',
    name: 'Sri Lanka',
    points: [
      [80.0, 9.7], [81.8, 7.8], [81.2, 6.0], [79.8, 6.9], [79.8, 8.6],
    ],
  },
  {
    id: 'africa',
    name: 'Africa',
    points: [
      [-6, 35.8], [3, 36.8], [10.8, 37], [11.5, 33], [15, 32.2], [20, 32.8],
      [25, 31.5], [32.3, 31.2], [34.5, 26.5], [37.5, 21], [40, 15.5],
      [43.4, 12.2], [51.2, 11.8], [49, 6], [41, -1.5], [39.5, -7],
      [40.5, -14], [35, -20], [32.8, -26], [28, -33], [20, -34.8],
      [18.4, -34], [15.2, -26.5], [12, -17], [13.5, -9], [9, -1],
      [9.5, 4], [4, 6.3], [-4, 5.2], [-8, 4.5], [-13.5, 9], [-17.5, 14.8],
      [-16.5, 20.5], [-13, 27.5], [-9.5, 32],
    ],
  },
  {
    id: 'madagascar',
    name: 'Madagascar',
    points: [
      [49.3, -12.1], [50.4, -15.5], [47.2, -25.1], [44.0, -25.0],
      [43.5, -20.0], [46.3, -15.7],
    ],
  },
  {
    id: 'uk',
    name: 'Great Britain',
    points: [
      [-5.5, 50.1], [1.7, 51.4], [1.6, 52.8], [-1.5, 55.6], [-3.1, 58.6],
      [-5.8, 58.2], [-5.2, 54.6], [-4.8, 51.7],
    ],
  },
  {
    id: 'japan',
    name: 'Japan',
    points: [
      [130.5, 31.3], [134.5, 33.5], [140.8, 35.8], [141.8, 41.0],
      [145.5, 43.4], [141.5, 45.2], [139.5, 40.0], [136.5, 36.8],
      [131.0, 34.0],
    ],
  },
  {
    id: 'sumatra',
    name: 'Sumatra',
    points: [
      [95.3, 5.5], [99.5, 3.0], [104.5, -1.5], [105.7, -5.8],
      [102.5, -4.0], [97.5, 1.5],
    ],
  },
  {
    id: 'borneo',
    name: 'Borneo',
    points: [
      [109.2, 1.5], [115.5, 6.2], [118.8, 5.0], [117.5, -1.5],
      [115.5, -3.9], [110.5, -2.5],
    ],
  },
  {
    id: 'australia',
    name: 'Australia',
    points: [
      [114, -22], [122, -17], [130, -12.5], [136.5, -12.2], [136, -15.5],
      [141, -16.5], [142.5, -10.8], [145.5, -15], [150.5, -22.5],
      [153.5, -28], [150, -37.5], [141, -38.2], [135.5, -34.8],
      [129, -31.8], [122, -33.8], [115, -34.2], [113.5, -26],
    ],
  },
  {
    id: 'new-zealand',
    name: 'New Zealand',
    points: [
      [172.8, -34.5], [178.5, -37.7], [175.0, -41.5], [169.5, -46.5],
      [166.5, -45.5], [171.5, -41.0], [174.2, -37.2],
    ],
  },
  {
    id: 'north-america',
    name: 'North America',
    points: [
      [-168, 65.5], [-162, 70], [-141, 70], [-125, 70.5], [-108, 69],
      [-94, 69], [-82, 66], [-78, 62], [-64, 60], [-56, 52], [-60, 46],
      [-67, 45], [-70, 41.8], [-75.5, 35.5], [-81, 31], [-80.5, 25.2],
      [-82.5, 27.5], [-89.5, 29.5], [-97.2, 26], [-96.5, 19.2], [-87, 21.2],
      [-88, 16], [-83.5, 15], [-83, 10], [-78, 8.2], [-80, 7.5], [-85.5, 10.5],
      [-92, 14.5], [-105, 19.5], [-110, 24], [-114, 31], [-117, 32.5],
      [-122.5, 38], [-124.5, 43], [-124, 49], [-131, 54], [-140, 59.5],
      [-152, 59], [-161, 55.5], [-166, 60],
    ],
  },
  {
    id: 'greenland',
    name: 'Greenland',
    points: [
      [-44, 60], [-36, 66], [-20, 70], [-16, 77], [-24, 82.5], [-46, 83],
      [-62, 81], [-72, 77], [-56, 72], [-52, 65],
    ],
  },
  {
    id: 'south-america',
    name: 'South America',
    points: [
      [-78, 8.5], [-75, 10.8], [-71.5, 12], [-62, 10.5], [-52, 4.5],
      [-48.5, -0.5], [-41, -3], [-35, -6], [-35, -9.5], [-39, -15],
      [-41, -22.5], [-48, -26], [-53, -33.5], [-58, -38.5], [-65, -43],
      [-67.5, -52], [-69, -55], [-74, -52], [-73.5, -42], [-71.5, -30],
      [-70.5, -18.5], [-77.5, -12], [-81.3, -4.8], [-79.8, 1],
    ],
  },
  {
    id: 'antarctica',
    name: 'Antarctica',
    points: [
      [-180, -72], [-150, -75], [-120, -73], [-90, -72], [-62, -64.5],
      [-56, -65.5], [-40, -73], [-10, -71], [20, -70], [55, -67.5],
      [85, -67], [120, -66.5], [150, -68], [170, -72], [180, -73],
      [180, -89.5], [-180, -89.5],
    ],
  },
];
