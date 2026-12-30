import * as THREE from 'three';
import {
  preloadAllProps,
  createNormalizedProp,
  buildHospitalDoorAssembly,
  buildElevatorAssembly,
  createWeatheredSignTexture,
  createWeatheredPropMaterialKit,
  buildSecurityDesk,
  buildArticulatedDeskLamp,
  buildOverturnedSwivelChair,
  buildCorkboardAndKeyRack,
  buildIVDripStand,
  buildMedicalTrayTable,
  buildMedicalUtilityCart,
  buildRollingStool,
  buildPrivacyCurtainFrame,
  buildMedicalChartPaper,
  buildWallBreakerBox,
  buildIndustrialWorkbench,
  buildFloorPowerCables,
  buildAngleIronShelfRack,
  buildBarrelPalletAssembly,
  buildMopBucketAndBroom,
  buildPipeValveWheel,
  buildWallJunctionBox,
  buildPadlockChainHardware,
  buildDetailedPickupMesh,
  buildWallBatteryCharger,
  buildFuelCanMesh,
  buildGeneratorStartLever,
  buildElevatorCallPanel,
} from './props.js';
import { createEmpFlareMesh, createBottleMesh } from './throwables.js';

export const CELL_SIZE = 3.2;
export const WALL_HEIGHT = 3.4;

/**
 * 19x16 Abandoned Hospital Basement Grid
 * 0 = Walkable floor (corridors, rooms, and carved openable doorways)
 * 1 = Solid concrete wall
 * 2 = Exit Elevator shaft at (9, 0) — recessed cab facing South into Lobby (9, 1)
 */
const RAW_MAP = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1], // R0
  [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1], // R1  EXAM 01 | Elevator Lobby | GENERATOR
  [1, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1], // R2  (4,2)=EXAM 01 door, (14,2)=GENERATOR door
  [1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1], // R3
  [1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1], // R4
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], // R5  North Main Cross Corridor
  [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1], // R6
  [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1], // R7  Central Ward Loop
  [1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1], // R8  Central Pillar (9, 8)
  [1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1], // R9
  [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1], // R10 South Cross Corridor + (9,10) Bulkhead Door
  [1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1], // R11
  [1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1], // R12 SECURITY | Entry Hall | STORAGE
  [1, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1], // R13 (4,13)=SECURITY door, (14,13)=STORAGE door
  [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1], // R14 South Perimeter Corridor
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], // R15
];

export const GRID_ROWS = RAW_MAP.length;
export const GRID_COLS = RAW_MAP[0].length;

// Clean binary grid (0 = walkable including doorways, 1 = blocked) for Phase 3 A* pathfinding
export const NAV_GRID = RAW_MAP.map((row) => row.map((cell) => (cell === 0 ? 0 : 1)));

export const ROOMS = [
  { id: 'exam-01', name: 'EXAM 01', minCol: 1, maxCol: 3, minRow: 1, maxRow: 3, doorId: 'door-exam' },
  { id: 'generator', name: 'GENERATOR', minCol: 15, maxCol: 17, minRow: 1, maxRow: 3, doorId: 'door-generator' },
  { id: 'security', name: 'SECURITY', minCol: 1, maxCol: 3, minRow: 12, maxRow: 14, doorId: 'door-security' },
  { id: 'storage', name: 'STORAGE', minCol: 15, maxCol: 17, minRow: 12, maxRow: 14, doorId: 'door-storage' },
  { id: 'elevator-lobby', name: 'EXIT ELEVATOR', minCol: 5, maxCol: 13, minRow: 0, maxRow: 1, doorId: null },
  { id: 'central-ward', name: 'CENTRAL WARD', minCol: 7, maxCol: 11, minRow: 7, maxRow: 9, doorId: 'door-ward' },
  { id: 'entry-hall', name: 'ENTRY HALL', minCol: 7, maxCol: 11, minRow: 12, maxRow: 14, doorId: null },
];

// --- Seamless Periodic Multi-Octave Value Noise / FBM (Zero ctx.arc / polka-dots!) ---
function hash2D(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep01(t) {
  return t * t * (3 - 2 * t);
}

function valueNoisePeriodic(x, y, periodX, periodY, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep01(x - x0);
  const fy = smoothstep01(y - y0);

  const ix0 = ((x0 % periodX) + periodX) % periodX;
  const iy0 = ((y0 % periodY) + periodY) % periodY;
  const ix1 = (ix0 + 1) % periodX;
  const iy1 = (iy0 + 1) % periodY;

  const v00 = hash2D(ix0, iy0, seed);
  const v10 = hash2D(ix1, iy0, seed);
  const v01 = hash2D(ix0, iy1, seed);
  const v11 = hash2D(ix1, iy1, seed);

  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fy;
}

function fbmPeriodic(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoisePeriodic(u * period, v * period, period, period, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function makeCanvas(w = 512, h = w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function configureTexture(
  canvas,
  { isColor = false, repeatX = 1, repeatY = 1, wrap = THREE.RepeatWrapping, anisotropy = 4 } = {}
) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared soft radial glow sprite texture (zero-cost emissive halo for keys/fuses/LEDs)
 */
function createGlowSpriteTexture() {
  const { canvas, ctx } = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return configureTexture(canvas, { isColor: true, wrap: THREE.ClampToEdgeWrapping });
}

/**
 * Organic multi-octave FBM clearcoatRoughnessMap for wet floor puddles
 * Dry tiles stay ~0.95 (no artificial plastic sheen); organic irregular puddles drop to ~0.05-0.11.
 */
function createOrganicPuddleClearcoatMap(anisotropy = 4) {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Domain-warped organic FBM for natural irregular puddle edges
      const warpX = fbmPeriodic(u, v, 4, 3, 191) * 0.14;
      const warpY = fbmPeriodic(u + 0.37, v + 0.19, 4, 3, 317) * 0.14;
      const n = fbmPeriodic(u + warpX, v + warpY, 4, 4, 521);

      // Puddles appear where noise > 0.56 with crisp shoreline falloff
      let wetness = (n - 0.53) / 0.11;
      wetness = Math.max(0, Math.min(1, wetness));
      wetness = smoothstep01(wetness);

      // Low value (12..28) = mirror-glossy wet water; High value (244) = dry tile
      const roughVal = Math.round(244 - wetness * 230);
      const idx = (y * size + x) * 4;
      data[idx] = roughVal;
      data[idx + 1] = roughVal;
      data[idx + 2] = roughVal;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, {
    isColor: false,
    repeatX: 0.72,
    repeatY: 0.72,
    anisotropy,
  });
}

/**
 * Crisp 1024x1024 Two-Tone Institutional Hospital Basement Wall PBR
 * - Lower wainscot band (0..1.18m): muted cool slate-sage painted plaster with subtle bottom scuffing
 * - Crisp dark painted chair-rail trim stripe separating lower and upper wall (~1.16..1.24m)
 * - Upper wall (~1.24..3.40m): weathered muted concrete/plaster with fine smooth multi-octave grain
 * - Zero coarse blotches, zero vertical barcode streaks, zero circles/dots, zero drawn cracks
 *
 * NOTE: Drop real Poly Haven wall JPG maps into `bodycam/public/textures/wall/` to swap in photo walls later.
 */
function createConcreteWallTextures(anisotropy = 4) {
  const size = 1024;
  const { canvas: cAlb, ctx: albCtx } = makeCanvas(size);
  const { canvas: cBmp, ctx: bmpCtx } = makeCanvas(size);
  const { canvas: cRgh, ctx: rghCtx } = makeCanvas(size);

  const albImg = albCtx.createImageData(size, size);
  const bmpImg = bmpCtx.createImageData(size, size);
  const rghImg = rghCtx.createImageData(size, size);

  const aD = albImg.data;
  const bD = bmpImg.data;
  const rD = rghImg.data;

  // Height mapping: v = 0 is ceiling (3.4m), v = 1 is floor (0.0m)
  // Chair-rail sits at y ≈ 1.18m -> v ≈ 1 - 1.18 / 3.4 = 0.653
  const railTop = 0.635;
  const railBot = 0.662;

  for (let y = 0; y < size; y++) {
    const v = y / size;

    // Gentle damp darkening right near ceiling joint and baseboard joint
    const ceilShade = smoothstep01(Math.max(0, Math.min(1, (0.08 - v) / 0.08)));
    const floorShade = smoothstep01(Math.max(0, Math.min(1, (v - 0.88) / 0.12)));

    // Crisp chair-rail stripe mask with soft 2-pixel anti-aliased bevel
    const inRail = v >= railTop && v <= railBot;
    const isLower = v > railBot;
    const railEdge =
      Math.abs(v - railTop) < 0.004 || Math.abs(v - railBot) < 0.004;

    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Subtle broad tonal plaster variation + crisp fine mineral plaster micro-grit
      const broad = fbmPeriodic(u, v, 4, 3, 211);
      const med = fbmPeriodic(u, v, 14, 3, 463);
      const fine = fbmPeriodic(u, v, 48, 2, 787);

      const plasterVar = (broad - 0.5) * 14 + (med - 0.5) * 7 + (fine - 0.5) * 6;

      // Very subtle architectural panel seam at tile center
      const isSeam = x === 0 || x === size - 1;
      const seamDip = isSeam ? 7 : 0;

      let r, g, b, rough, bump;

      if (inRail) {
        // Dark muted slate-charcoal institutional chair-rail stripe
        const trimShade = railEdge ? -8 : 0;
        r = 56 + trimShade + (fine - 0.5) * 6;
        g = 64 + trimShade + (fine - 0.5) * 6;
        b = 64 + trimShade + (fine - 0.5) * 6;
        rough = 152 + (fine - 0.5) * 14;
        bump = railEdge ? 92 : 178 + (fine - 0.5) * 18;
      } else if (isLower) {
        // Lower institutional painted wainscot (cool muted gray-olive/slate)
        const scuff = floorShade * (0.65 + med * 0.6);
        r = 86 + plasterVar * 0.85 - scuff * 24;
        g = 98 + plasterVar * 0.85 - scuff * 24;
        b = 94 + plasterVar * 0.85 - scuff * 22;
        // Satin institutional paint: slightly smoother than raw upper plaster
        rough = 166 + (fine - 0.5) * 18 + scuff * 36;
        bump = 126 + (med - 0.5) * 18 + (fine - 0.5) * 28;
      } else {
        // Upper weathered off-gray institutional plaster/concrete
        r = 122 + plasterVar - ceilShade * 18;
        g = 127 + plasterVar - ceilShade * 18;
        b = 124 + plasterVar - ceilShade * 16;
        rough = 216 + (fine - 0.5) * 18 - ceilShade * 10;
        bump = 128 + (broad - 0.5) * 16 + (med - 0.5) * 24 + (fine - 0.5) * 34;
      }

      const idx = (y * size + x) * 4;
      aD[idx] = Math.max(18, Math.min(230, Math.round(r - seamDip)));
      aD[idx + 1] = Math.max(18, Math.min(230, Math.round(g - seamDip)));
      aD[idx + 2] = Math.max(18, Math.min(230, Math.round(b - seamDip)));
      aD[idx + 3] = 255;

      const bVal = Math.max(15, Math.min(240, Math.round(bump - seamDip * 3)));
      bD[idx] = bVal;
      bD[idx + 1] = bVal;
      bD[idx + 2] = bVal;
      bD[idx + 3] = 255;

      const rVal = Math.max(110, Math.min(248, Math.round(rough)));
      rD[idx] = rVal;
      rD[idx + 1] = rVal;
      rD[idx + 2] = rVal;
      rD[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  return {
    map: configureTexture(cAlb, { isColor: true, anisotropy }),
    bumpMap: configureTexture(cBmp, { anisotropy }),
    roughnessMap: configureTexture(cRgh, { anisotropy }),
  };
}

/**
 * Clean FBM stained concrete ceiling slabs (zero circles/ovals)
 */
function createCeilingTextures(anisotropy = 4) {
  const size = 256;
  const { canvas: cAlb, ctx: albCtx } = makeCanvas(size);
  const { canvas: cBmp, ctx: bmpCtx } = makeCanvas(size);
  const { canvas: cRgh, ctx: rghCtx } = makeCanvas(size);

  const albImg = albCtx.createImageData(size, size);
  const bmpImg = bmpCtx.createImageData(size, size);
  const rghImg = rghCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isHSeam = y < 2 || Math.abs(y - size / 2) < 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const isVSeam = x < 2;
      const seam = isHSeam || isVSeam ? 22 : 0;

      const n = fbmPeriodic(u, v, 5, 4, 881);
      const fine = fbmPeriodic(u, v, 20, 2, 919);

      const base = Math.max(12, Math.round(38 + n * 28 + (fine - 0.5) * 10 - seam));
      const bump = Math.max(12, Math.round(126 + (fine - 0.5) * 56 - seam * 3));
      const rough = Math.max(180, Math.min(246, Math.round(225 + (fine - 0.5) * 20)));

      const idx = (y * size + x) * 4;
      albImg.data[idx] = base;
      albImg.data[idx + 1] = base + 2;
      albImg.data[idx + 2] = base + 1;
      albImg.data[idx + 3] = 255;

      bmpImg.data[idx] = bump;
      bmpImg.data[idx + 1] = bump;
      bmpImg.data[idx + 2] = bump;
      bmpImg.data[idx + 3] = 255;

      rghImg.data[idx] = rough;
      rghImg.data[idx + 1] = rough;
      rghImg.data[idx + 2] = rough;
      rghImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  return {
    map: configureTexture(cAlb, { isColor: true, anisotropy }),
    bumpMap: configureTexture(cBmp, { anisotropy }),
    roughnessMap: configureTexture(cRgh, { anisotropy }),
  };
}

/**
 * Clean FBM rusted industrial steel texture for procedural desks, shelves, breaker box, crates
 */
function createRustedMetalTextures(anisotropy = 4) {
  const size = 256;
  const { canvas: cAlb, ctx: albCtx } = makeCanvas(size);
  const { canvas: cBmp, ctx: bmpCtx } = makeCanvas(size);
  const { canvas: cRgh, ctx: rghCtx } = makeCanvas(size);

  const albImg = albCtx.createImageData(size, size);
  const bmpImg = bmpCtx.createImageData(size, size);
  const rghImg = rghCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const rustNoise = fbmPeriodic(u, v, 6, 4, 1451);
      const grit = fbmPeriodic(u, v, 24, 2, 1609);
      const rust = smoothstep01(Math.max(0, Math.min(1, (rustNoise - 0.48) / 0.2)));

      const paintR = 48 + grit * 14;
      const paintG = 58 + grit * 14;
      const paintB = 55 + grit * 14;

      const rustR = 92 + grit * 26;
      const rustG = 46 + grit * 14;
      const rustB = 24 + grit * 8;

      const idx = (y * size + x) * 4;
      albImg.data[idx] = Math.round(paintR + (rustR - paintR) * rust);
      albImg.data[idx + 1] = Math.round(paintG + (rustG - paintG) * rust);
      albImg.data[idx + 2] = Math.round(paintB + (rustB - paintB) * rust);
      albImg.data[idx + 3] = 255;

      const bmp = Math.round(128 + (grit - 0.5) * 48 - rust * 24);
      bmpImg.data[idx] = bmp;
      bmpImg.data[idx + 1] = bmp;
      bmpImg.data[idx + 2] = bmp;
      bmpImg.data[idx + 3] = 255;

      const rgh = Math.round(120 + rust * 112 + (grit - 0.5) * 18);
      rghImg.data[idx] = rgh;
      rghImg.data[idx + 1] = rgh;
      rghImg.data[idx + 2] = rgh;
      rghImg.data[idx + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  bmpCtx.putImageData(bmpImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  return {
    map: configureTexture(cAlb, { isColor: true, anisotropy }),
    bumpMap: configureTexture(cBmp, { anisotropy }),
    roughnessMap: configureTexture(cRgh, { anisotropy }),
  };
}

/**
 * Clean FBM surface generator for aged wood / cardboard / fabric (zero ctx.arc)
 */
function createWeatheredSurfaceTexture(baseRgb, darkRgb, seed) {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbmPeriodic(u, v, 6, 3, seed);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(darkRgb[0] + (baseRgb[0] - darkRgb[0]) * n);
      img.data[idx + 1] = Math.round(darkRgb[1] + (baseRgb[1] - darkRgb[1]) * n);
      img.data[idx + 2] = Math.round(darkRgb[2] + (baseRgb[2] - darkRgb[2]) * n);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, { isColor: true });
}

/**
 * Painted hospital sign / directional placard texture (weathered screwed-on stencil plate)
 */
function createSignTexture(text, opts = {}) {
  return createWeatheredSignTexture(text, opts);
}

/**
 * Yellow/black diagonal industrial hazard stripe texture
 */
function createHazardStripeTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#9e7418';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#141615';
  for (let i = -256; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 32, 0);
    ctx.lineTo(i - 224, 256);
    ctx.lineTo(i - 256, 256);
    ctx.closePath();
    ctx.fill();
  }

  const wash = ctx.createLinearGradient(0, 0, 256, 256);
  wash.addColorStop(0, 'rgba(16, 14, 12, 0.3)');
  wash.addColorStop(0.5, 'rgba(0, 0, 0, 0.08)');
  wash.addColorStop(1, 'rgba(16, 14, 12, 0.34)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 256, 256);

  return configureTexture(canvas, { isColor: true });
}

/**
 * Grid/world conversion helpers (exported for Phase 3 A* pathfinding)
 */
export function gridToWorld(col, row, y = 0) {
  return new THREE.Vector3((col + 0.5) * CELL_SIZE, y, (row + 0.5) * CELL_SIZE);
}

export function worldToGrid(x, z) {
  return {
    col: Math.floor(x / CELL_SIZE),
    row: Math.floor(z / CELL_SIZE),
  };
}

export function isWalkable(col, row) {
  if (row < 0 || row >= GRID_ROWS || col < 0 || col >= GRID_COLS) return false;
  return NAV_GRID[row][col] === 0;
}

export function getWalkableNeighbors(col, row, allowDiagonal = false) {
  const dirs = [
    [0, -1, 1],
    [1, 0, 1],
    [0, 1, 1],
    [-1, 0, 1],
  ];
  if (allowDiagonal) {
    dirs.push([1, -1, Math.SQRT2], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]);
  }
  const result = [];
  for (const [dc, dr, cost] of dirs) {
    const nc = col + dc;
    const nr = row + dr;
    if (!isWalkable(nc, nr)) continue;
    if (dc !== 0 && dr !== 0 && (!isWalkable(col + dc, row) || !isWalkable(col, row + dr))) {
      continue;
    }
    result.push({ col: nc, row: nr, cost });
  }
  return result;
}

export function getRoomNameAt(x, z) {
  const { col, row } = worldToGrid(x, z);
  for (const r of ROOMS) {
    if (col >= r.minCol && col <= r.maxCol && row >= r.minRow && row <= r.maxRow) {
      return r.name;
    }
  }
  return 'CORRIDOR';
}

function hasAdjacentWalkable(col, row) {
  return (
    isWalkable(col + 1, row) ||
    isWalkable(col - 1, row) ||
    isWalkable(col, row + 1) ||
    isWalkable(col, row - 1)
  );
}

/**
 * Builds the upgraded hospital basement map with real 4K PBR floor tiles,
 * smooth FBM concrete walls, ceiling fluorescent reflector troughs,
 * and all 9 real GLB props (loaded once & cloned cleanly).
 */
export function createBasementMap(scene, { maxAnisotropy = 8, onAssetLoaded = null } = {}) {
  const root = new THREE.Group();
  root.name = 'HospitalBasementMap';
  scene.add(root);

  const BASE_URL = import.meta.env.BASE_URL || './';
  const texLoader = new THREE.TextureLoader();

  // --- Real 4K PBR Floor Tiles (floor_tiles_06_diff_4k.jpg & floor_tiles_06_rough_4k.jpg) ---
  const floorDiffMap = texLoader.load(
    `${BASE_URL}textures/floor/floor_tiles_06_diff_4k.jpg`,
    () => onAssetLoaded?.('floor_diff'),
    undefined,
    () => onAssetLoaded?.('floor_diff')
  );
  floorDiffMap.colorSpace = THREE.SRGBColorSpace;
  floorDiffMap.wrapS = THREE.RepeatWrapping;
  floorDiffMap.wrapT = THREE.RepeatWrapping;
  floorDiffMap.repeat.set(1.15, 1.15); // ~2.78m repeat per 3.2m cell
  floorDiffMap.anisotropy = maxAnisotropy;

  const floorRoughMap = texLoader.load(
    `${BASE_URL}textures/floor/floor_tiles_06_rough_4k.jpg`,
    () => onAssetLoaded?.('floor_rough'),
    undefined,
    () => onAssetLoaded?.('floor_rough')
  );
  floorRoughMap.wrapS = THREE.RepeatWrapping;
  floorRoughMap.wrapT = THREE.RepeatWrapping;
  floorRoughMap.repeat.set(1.15, 1.15);
  floorRoughMap.anisotropy = maxAnisotropy;

  const floorPuddleClearcoatMap = createOrganicPuddleClearcoatMap(maxAnisotropy);

  // --- Smooth FBM Procedural Materials (walls, ceiling, and remaining procedural props) ---
  const concreteTex = createConcreteWallTextures(maxAnisotropy);
  const ceilingTex = createCeilingTextures(maxAnisotropy);
  const rustedMetalTex = createRustedMetalTextures(maxAnisotropy);
  const hazardTex = createHazardStripeTexture();
  const glowSpriteTex = createGlowSpriteTexture();

  const woodTex = createWeatheredSurfaceTexture([98, 76, 54], [46, 34, 24], 8822);
  const cardboardTex = createWeatheredSurfaceTexture([118, 96, 68], [62, 48, 34], 9933);
  const fabricTex = createWeatheredSurfaceTexture([136, 134, 120], [72, 68, 58], 7711);

  const propKit = createWeatheredPropMaterialKit(maxAnisotropy);

  const materials = {
    propKit,
    wall: new THREE.MeshStandardMaterial({
      map: concreteTex.map,
      bumpMap: concreteTex.bumpMap,
      bumpScale: 0.022,
      roughnessMap: concreteTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.34,
    }),
    baseboard: new THREE.MeshStandardMaterial({
      color: 0x1a1e20,
      roughness: 0.62,
      metalness: 0.12,
      envMapIntensity: 0.38,
    }),
    floor: new THREE.MeshPhysicalMaterial({
      map: floorDiffMap,
      roughnessMap: floorRoughMap,
      roughness: 0.92,
      bumpMap: floorRoughMap,
      bumpScale: 0.018,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 1.0,
      clearcoatRoughnessMap: floorPuddleClearcoatMap,
      envMapIntensity: 0.92,
    }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilingTex.map,
      bumpMap: ceilingTex.bumpMap,
      bumpScale: 0.024,
      roughnessMap: ceilingTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.03,
      envMapIntensity: 0.24,
    }),
    rustedMetal: new THREE.MeshStandardMaterial({
      map: rustedMetalTex.map,
      bumpMap: rustedMetalTex.bumpMap,
      bumpScale: 0.03,
      roughnessMap: rustedMetalTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.65,
      envMapIntensity: 0.78,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x202527,
      roughness: 0.5,
      metalness: 0.76,
      envMapIntensity: 0.75,
    }),
    troughReflector: new THREE.MeshStandardMaterial({
      color: 0x5c6360,
      roughness: 0.62,
      metalness: 0.35,
      envMapIntensity: 0.45,
    }),
    pipe: new THREE.MeshStandardMaterial({
      color: 0x4b4038,
      roughness: 0.56,
      metalness: 0.74,
      envMapIntensity: 0.75,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0x9aa4a2,
      roughness: 0.24,
      metalness: 0.9,
      envMapIntensity: 1.05,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc99c42,
      roughness: 0.28,
      metalness: 0.9,
      envMapIntensity: 1.1,
    }),
    deadTube: new THREE.MeshStandardMaterial({
      color: 0x5b635f,
      roughness: 0.28,
      metalness: 0.08,
      emissive: 0x050706,
      envMapIntensity: 0.38,
    }),
    fabric: new THREE.MeshStandardMaterial({
      map: fabricTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.16,
    }),
    wood: new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.2,
    }),
    cardboard: new THREE.MeshStandardMaterial({
      map: cardboardTex,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.16,
    }),
    plastic: new THREE.MeshStandardMaterial({
      color: 0x3b4240,
      roughness: 0.58,
      metalness: 0.08,
      envMapIntensity: 0.32,
    }),
    redMetal: new THREE.MeshStandardMaterial({
      color: 0x761d19,
      roughness: 0.46,
      metalness: 0.55,
      envMapIntensity: 0.65,
    }),
    hazard: new THREE.MeshStandardMaterial({
      map: hazardTex,
      roughness: 0.74,
      metalness: 0.14,
      envMapIntensity: 0.35,
    }),
    paper: new THREE.MeshStandardMaterial({
      color: 0xb4b1a2,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.14,
    }),
    crtGlow: new THREE.MeshStandardMaterial({
      color: 0x10221e,
      emissive: 0x42a88d,
      emissiveIntensity: 1.38,
      roughness: 0.16,
      metalness: 0.1,
      transparent: true,
      opacity: 0.78,
    }),
    lampGlow: new THREE.MeshStandardMaterial({
      color: 0x66583a,
      emissive: 0xc29c52,
      emissiveIntensity: 1.15,
      roughness: 0.3,
    }),
    cable: new THREE.MeshStandardMaterial({
      color: 0x151718,
      roughness: 0.62,
      metalness: 0.18,
      envMapIntensity: 0.35,
    }),
  };

  function makeGlowSprite(hexColor, scale = 0.42, opacity = 0.52) {
    const spMat = new THREE.SpriteMaterial({
      map: glowSpriteTex,
      color: hexColor,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spMat);
    sprite.scale.set(scale, scale, 1);
    return sprite;
  }

  // --- Collision Storage ---
  const wallCells = [];
  const walkableCells = [];
  const wallBoxes = [];
  const wallGridLookup = new Map();
  const staticColliders = [];
  const dynamicDoorColliders = [];

  function addStaticBoxCollider(minX, maxX, minZ, maxZ, label = 'prop') {
    const box = { minX, maxX, minZ, maxZ, label };
    staticColliders.push(box);
    return box;
  }

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const cell = RAW_MAP[row][col];
      if (cell === 0) {
        walkableCells.push({ col, row });
      } else if (cell === 2) {
        // Exit Elevator shaft (9, 0): recessed walk-in cab!
        // Do NOT fill with solid wall box; instead, we add back/side shaft enclosure + dynamic threshold gate.
        walkableCells.push({ col, row });
      } else {
        const minX = col * CELL_SIZE;
        const maxX = (col + 1) * CELL_SIZE;
        const minZ = row * CELL_SIZE;
        const maxZ = (row + 1) * CELL_SIZE;
        const box = { minX, maxX, minZ, maxZ, col, row };
        wallBoxes.push(box);
        wallGridLookup.set(`${col},${row}`, box);

        if (hasAdjacentWalkable(col, row)) {
          wallCells.push({ col, row, cell });
        }
      }
    }
  }

  // 1) Solid Wall Boxes via InstancedMesh
  const wallGeo = new THREE.BoxGeometry(CELL_SIZE, WALL_HEIGHT, CELL_SIZE);
  const wallMesh = new THREE.InstancedMesh(wallGeo, materials.wall, wallCells.length);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  wallCells.forEach(({ col, row }, i) => {
    dummy.position.set((col + 0.5) * CELL_SIZE, WALL_HEIGHT * 0.5, (row + 0.5) * CELL_SIZE);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    wallMesh.setMatrixAt(i, dummy.matrix);
  });
  wallMesh.instanceMatrix.needsUpdate = true;
  root.add(wallMesh);

  // 1b) Physical Dark Hospital Baseboard Molding (~0.11m tall) along every wall/floor seam (InstancedMesh)
  const baseboardTransforms = [];
  const halfCell = CELL_SIZE * 0.5;
  const trimDepth = 0.034;
  for (const { col, row } of walkableCells) {
    if (RAW_MAP[row][col] === 2) continue;
    const cx = (col + 0.5) * CELL_SIZE;
    const cz = (row + 0.5) * CELL_SIZE;
    // Check 4 cardinal neighbors for solid wall cells (RAW_MAP === 1)
    if (row > 0 && RAW_MAP[row - 1][col] === 1) {
      baseboardTransforms.push({ x: cx, z: cz - halfCell + trimDepth * 0.5, rotY: 0 });
    }
    if (row < GRID_ROWS - 1 && RAW_MAP[row + 1][col] === 1) {
      baseboardTransforms.push({ x: cx, z: cz + halfCell - trimDepth * 0.5, rotY: 0 });
    }
    if (col > 0 && RAW_MAP[row][col - 1] === 1) {
      baseboardTransforms.push({ x: cx - halfCell + trimDepth * 0.5, z: cz, rotY: Math.PI / 2 });
    }
    if (col < GRID_COLS - 1 && RAW_MAP[row][col + 1] === 1) {
      baseboardTransforms.push({ x: cx + halfCell - trimDepth * 0.5, z: cz, rotY: Math.PI / 2 });
    }
  }
  const baseboardGeo = new THREE.BoxGeometry(CELL_SIZE, 0.11, trimDepth);
  const baseboardMesh = new THREE.InstancedMesh(baseboardGeo, materials.baseboard, baseboardTransforms.length);
  baseboardMesh.castShadow = false;
  baseboardMesh.receiveShadow = true;
  baseboardTransforms.forEach((t, i) => {
    dummy.position.set(t.x, 0.055, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    baseboardMesh.setMatrixAt(i, dummy.matrix);
  });
  baseboardMesh.instanceMatrix.needsUpdate = true;
  root.add(baseboardMesh);

  // 2) Real 4K PBR Wet Tiled Floor (MeshPhysicalMaterial + FBM puddle clearcoat)
  const floorGeo = new THREE.PlaneGeometry(CELL_SIZE, CELL_SIZE);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.InstancedMesh(floorGeo, materials.floor, walkableCells.length);
  floorMesh.receiveShadow = true;
  floorMesh.castShadow = false;

  walkableCells.forEach(({ col, row }, i) => {
    dummy.position.set((col + 0.5) * CELL_SIZE, 0, (row + 0.5) * CELL_SIZE);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    floorMesh.setMatrixAt(i, dummy.matrix);
  });
  floorMesh.instanceMatrix.needsUpdate = true;
  root.add(floorMesh);

  // 3) Stained Concrete Ceiling
  const ceilingGeo = new THREE.PlaneGeometry(CELL_SIZE, CELL_SIZE);
  ceilingGeo.rotateX(Math.PI / 2);
  const ceilingMesh = new THREE.InstancedMesh(ceilingGeo, materials.ceiling, walkableCells.length);
  ceilingMesh.receiveShadow = true;
  ceilingMesh.castShadow = false;

  walkableCells.forEach(({ col, row }, i) => {
    dummy.position.set((col + 0.5) * CELL_SIZE, WALL_HEIGHT, (row + 0.5) * CELL_SIZE);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ceilingMesh.setMatrixAt(i, dummy.matrix);
  });
  ceilingMesh.instanceMatrix.needsUpdate = true;
  root.add(ceilingMesh);

  // 4) Exposed Ceiling Pipes & Brackets (castShadow = false)
  const pipeTransforms = [];
  const bracketTransforms = [];

  for (const { col, row } of walkableCells) {
    if (RAW_MAP[row][col] === 2) continue;
    const cx = (col + 0.5) * CELL_SIZE;
    const cz = (row + 0.5) * CELL_SIZE;
    const openNS = isWalkable(col, row - 1) || isWalkable(col, row + 1);
    const openEW = isWalkable(col - 1, row) || isWalkable(col + 1, row);

    if (openNS) {
      pipeTransforms.push({ x: cx - CELL_SIZE * 0.35, y: WALL_HEIGHT - 0.16, z: cz, rotY: 0, radius: 1.0 });
      pipeTransforms.push({ x: cx - CELL_SIZE * 0.26, y: WALL_HEIGHT - 0.24, z: cz, rotY: 0, radius: 0.72 });
      bracketTransforms.push({ x: cx - CELL_SIZE * 0.3, y: WALL_HEIGHT - 0.13, z: cz, rotY: 0 });
    }
    if (openEW) {
      pipeTransforms.push({ x: cx, y: WALL_HEIGHT - 0.19, z: cz - CELL_SIZE * 0.35, rotY: Math.PI / 2, radius: 0.9 });
      bracketTransforms.push({ x: cx, y: WALL_HEIGHT - 0.13, z: cz - CELL_SIZE * 0.35, rotY: Math.PI / 2 });
    }
  }

  const pipeGeo = new THREE.CylinderGeometry(0.06, 0.06, CELL_SIZE, 6);
  pipeGeo.rotateX(Math.PI / 2);
  const pipeInstanced = new THREE.InstancedMesh(pipeGeo, materials.pipe, pipeTransforms.length);
  pipeInstanced.castShadow = false;
  pipeInstanced.receiveShadow = true;

  pipeTransforms.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.radius, p.radius, 1);
    dummy.updateMatrix();
    pipeInstanced.setMatrixAt(i, dummy.matrix);
  });
  pipeInstanced.instanceMatrix.needsUpdate = true;
  root.add(pipeInstanced);

  const bracketGeo = new THREE.BoxGeometry(0.36, 0.1, 0.05);
  const bracketInstanced = new THREE.InstancedMesh(bracketGeo, materials.darkMetal, bracketTransforms.length);
  bracketInstanced.castShadow = false;
  bracketTransforms.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bracketInstanced.setMatrixAt(i, dummy.matrix);
  });
  bracketInstanced.instanceMatrix.needsUpdate = true;

  // Pipe coupling flanges along overhead pipe runs (InstancedMesh, castShadow = false)
  const flangeGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.042, 8);
  flangeGeo.rotateX(Math.PI / 2);
  const flangeInstanced = new THREE.InstancedMesh(flangeGeo, materials.darkMetal, pipeTransforms.length);
  flangeInstanced.castShadow = false;
  pipeTransforms.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.radius, p.radius, 1);
    dummy.updateMatrix();
    flangeInstanced.setMatrixAt(i, dummy.matrix);
  });
  flangeInstanced.instanceMatrix.needsUpdate = true;

  // Spoked red-rusted industrial valve wheels mounted on select corridor pipe runs
  for (const [vc, vr] of [[9, 12], [5, 5], [13, 5], [9, 2]]) {
    const vp = gridToWorld(vc, vr, 0);
    const valve = buildPipeValveWheel(materials.propKit);
    valve.position.set(vp.x - CELL_SIZE * 0.35, WALL_HEIGHT - 0.2, vp.z + 0.35);
    root.add(valve);
  }

  root.add(pipeInstanced, bracketInstanced, flangeInstanced);

  // 5) Proper Ceiling-Bolted Sheet-Metal Fluorescent Reflector Troughs + Seated Straight Twin Tubes
  const flickeringKeys = new Set(['9,12', '9,7', '5,6', '9,2']);
  const fixtureCells = walkableCells.filter(
    ({ col, row }) => RAW_MAP[row][col] === 0 && ((col + row) % 2 === 0 || flickeringKeys.has(`${col},${row}`))
  );
  const deadFixtureCells = fixtureCells.filter(({ col, row }) => !flickeringKeys.has(`${col},${row}`));

  const troughTopGeo = new THREE.BoxGeometry(0.42, 0.03, 1.44);
  const troughSideGeo = new THREE.BoxGeometry(0.022, 0.095, 1.44);
  const troughEndGeo = new THREE.BoxGeometry(0.42, 0.095, 0.03);
  const reflectorInnerGeo = new THREE.BoxGeometry(0.36, 0.014, 1.36);
  const tubeGeo = new THREE.CylinderGeometry(0.019, 0.019, 1.3, 8);
  tubeGeo.rotateX(Math.PI / 2);

  const totalFix = fixtureCells.length;
  const topInst = new THREE.InstancedMesh(troughTopGeo, materials.darkMetal, totalFix);
  const sideInst = new THREE.InstancedMesh(troughSideGeo, materials.rustedMetal, totalFix * 2);
  const endInst = new THREE.InstancedMesh(troughEndGeo, materials.darkMetal, totalFix * 2);
  const reflInst = new THREE.InstancedMesh(reflectorInnerGeo, materials.troughReflector, totalFix);
  const deadTubeInst = new THREE.InstancedMesh(tubeGeo, materials.deadTube, deadFixtureCells.length * 2);

  topInst.castShadow = false;
  sideInst.castShadow = false;
  endInst.castShadow = false;
  reflInst.castShadow = false;
  deadTubeInst.castShadow = false;

  const flickeringStrips = [];
  let deadIdx = 0;

  fixtureCells.forEach(({ col, row }, i) => {
    const cx = (col + 0.5) * CELL_SIZE;
    const cz = (row + 0.5) * CELL_SIZE;
    const openEW = isWalkable(col - 1, row) && isWalkable(col + 1, row);
    const openNS = isWalkable(col, row - 1) && isWalkable(col, row + 1);
    const rotY = openEW && !openNS ? Math.PI / 2 : 0;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);

    function setLocalPart(inst, idx, lx, ly, lz) {
      const wx = cx + lx * cosR + lz * sinR;
      const wz = cz - lx * sinR + lz * cosR;
      dummy.position.set(wx, WALL_HEIGHT + ly, wz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    }

    // Flush ceiling mounting plate + inner reflector + two side skirts + two end-caps
    setLocalPart(topInst, i, 0, -0.015, 0);
    setLocalPart(reflInst, i, 0, -0.034, 0);
    setLocalPart(sideInst, i * 2, -0.2, -0.052, 0);
    setLocalPart(sideInst, i * 2 + 1, 0.2, -0.052, 0);
    setLocalPart(endInst, i * 2, 0, -0.052, -0.705);
    setLocalPart(endInst, i * 2 + 1, 0, -0.052, 0.705);

    if (flickeringKeys.has(`${col},${row}`)) {
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0xa4bebc,
        emissive: 0x9ec7c2,
        emissiveIntensity: 1.5,
        roughness: 0.25,
      });
      const stripGroup = new THREE.Group();
      stripGroup.position.set(cx, WALL_HEIGHT - 0.066, cz);
      stripGroup.rotation.y = rotY;

      // Twin straight tubes seated snugly INSIDE the reflector trough
      const t1 = new THREE.Mesh(tubeGeo, stripMat);
      t1.position.x = -0.085;
      const t2 = new THREE.Mesh(tubeGeo, stripMat);
      t2.position.x = 0.085;
      stripGroup.add(t1, t2);

      const halo = makeGlowSprite(0xa8d6d0, 1.15, 0.14);
      halo.position.set(0, -0.04, 0);
      stripGroup.add(halo);
      root.add(stripGroup);

      // Keep real PointLight budget lean (only 2 key ceiling fill lights: Entry Hall & Elevator Lobby;
      // other fixtures rely on HDR emissive tubes + UnrealBloomPass + PMREM puddle reflections!)
      let pointLight = null;
      if ((col === 9 && row === 12) || (col === 9 && row === 2)) {
        pointLight = new THREE.PointLight(0xaecad2, 0.92, 9.0, 2.0);
        pointLight.castShadow = false;
        pointLight.position.set(cx, WALL_HEIGHT - 0.32, cz);
        root.add(pointLight);
      }

      flickeringStrips.push({
        mat: stripMat,
        halo,
        pointLight,
        baseLightIntensity: 0.92,
        phase: (col * 3.1 + row * 1.7) % 10,
      });
    } else {
      setLocalPart(deadTubeInst, deadIdx++, -0.085, -0.066, 0);
      setLocalPart(deadTubeInst, deadIdx++, 0.085, -0.066, 0);
    }
  });

  topInst.instanceMatrix.needsUpdate = true;
  sideInst.instanceMatrix.needsUpdate = true;
  endInst.instanceMatrix.needsUpdate = true;
  reflInst.instanceMatrix.needsUpdate = true;
  deadTubeInst.instanceMatrix.needsUpdate = true;
  root.add(topInst, sideInst, endInst, reflInst, deadTubeInst);

  // 6) All 5 Interactive Openable Hinged Doors (real hospital_door.glb cloned onto hinge pivots)
  const doorConfigs = [
    {
      id: 'door-ward',
      roomName: 'CENTRAL WARD',
      col: 9,
      row: 10,
      axis: 'x',
      swingAngle: 1.66, // swings North (-Z) into Central Ward
      isLocked: false,
      requiredKey: null,
      requiredKeyLabel: null,
      signFront: 'CENTRAL WARD',
      signBack: 'ENTRY HALL',
    },
    {
      id: 'door-security',
      roomName: 'SECURITY',
      col: 4,
      row: 13,
      axis: 'z',
      swingAngle: -1.66, // swings inward West (-X) into SECURITY
      isLocked: false,
      requiredKey: null,
      requiredKeyLabel: null,
      signFront: 'SECURITY',
      signBack: 'CORRIDOR',
    },
    {
      id: 'door-exam',
      roomName: 'EXAM 01',
      col: 4,
      row: 2,
      axis: 'z',
      swingAngle: -1.66, // swings inward West (-X) into EXAM 01
      isLocked: false,
      requiredKey: null,
      requiredKeyLabel: null,
      signFront: 'EXAM 01',
      signBack: 'CORRIDOR',
    },
    {
      id: 'door-generator',
      roomName: 'GENERATOR',
      col: 14,
      row: 2,
      axis: 'z',
      swingAngle: 1.66, // swings inward East (+X) into GENERATOR
      isLocked: true,
      requiredKey: 'generator_key',
      requiredKeyLabel: 'Generator Key',
      signFront: 'GENERATOR',
      signBack: 'CORRIDOR',
    },
    {
      id: 'door-storage',
      roomName: 'STORAGE',
      col: 14,
      row: 13,
      axis: 'z',
      swingAngle: 1.66, // swings inward East (+X) into STORAGE
      isLocked: true,
      requiredKey: 'storage_key',
      requiredKeyLabel: 'Storage Key',
      signFront: 'STORAGE',
      signBack: 'CORRIDOR',
    },
  ];

  const doors = doorConfigs.map((cfg) =>
    buildOpenableDoor(root, cfg, materials, makeGlowSprite, addStaticBoxCollider, dynamicDoorColliders)
  );

  // 7) Exit Elevator Shaft (9, 0) + Power Status & Call Button Panel + Walk-in Escape Trigger
  const elevator = buildExitElevator(root, materials, makeGlowSprite, addStaticBoxCollider, dynamicDoorColliders);

  // 8) Room & Corridor Mount Anchors + GENERATOR Fuse Panel / Fuel Inlet / Start Lever / Battery Charger / Briefing Board
  const { anchors: propAnchors, batteryCharger, generator, briefingBoard } = buildRoomAndCorridorStructure(
    root,
    materials,
    addStaticBoxCollider,
    makeGlowSprite
  );

  // 9) Pickups: 3 Fuses, 2 Mandatory Keys, Fuel Can (in STORAGE), 4 Batteries, 3 EMP Flares, 5 Bottles
  const pickups = buildPickups(root, materials, makeGlowSprite);

  // 10) Load all 9 real GLBs strictly ONCE and mount/clone them cleanly into every anchor
  const propsReady = mountAllRealGLBProps(doors, elevator, propAnchors, materials, makeGlowSprite, onAssetLoaded);

  // --- Facility Electricity Restoration State (triggered ONLY when Generator starts with 3/3 Fuses + Fuel) ---
  let powerRestored = false;
  let powerRamp = 0; // smooth 0..1 visual power-up fade across all ceiling fluorescents
  const powerListeners = [];

  // Lightweight pooled exhaust puff spheres for running diesel generator (castShadow = false)
  const exhaustPuffs = [];
  const exhaustGeo = new THREE.SphereGeometry(0.08, 6, 6);
  const exhaustMat = new THREE.MeshBasicMaterial({
    color: 0x3b4245,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  let exhaustSpawnAccum = 0;

  generator.onStarted = () => {
    if (powerRestored) return;
    powerRestored = true;
    elevator.setPowerRestored(true);
    for (const fn of powerListeners) fn(true);
  };

  // --- Solid AABB Collision with Smooth Multi-Iteration Sliding ---
  function resolveBoxPush(pos, radius, box) {
    const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const overlap = radius - dist;
        pos.x += (dx / dist) * overlap;
        pos.z += (dz / dist) * overlap;
      } else {
        const penLeft = Math.abs(pos.x - box.minX);
        const penRight = Math.abs(box.maxX - pos.x);
        const penTop = Math.abs(pos.z - box.minZ);
        const penBottom = Math.abs(box.maxZ - pos.z);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
        if (minPen === penLeft) pos.x = box.minX - radius;
        else if (minPen === penRight) pos.x = box.maxX + radius;
        else if (minPen === penTop) pos.z = box.minZ - radius;
        else pos.z = box.maxZ + radius;
      }
    }
  }

  function resolveCircleCollision(pos, radius = 0.36) {
    const col = Math.floor(pos.x / CELL_SIZE);
    const row = Math.floor(pos.z / CELL_SIZE);

    for (let iter = 0; iter < 2; iter++) {
      for (let r = row - 1; r <= row + 1; r++) {
        for (let c = col - 1; c <= col + 1; c++) {
          const box = wallGridLookup.get(`${c},${r}`);
          if (box) resolveBoxPush(pos, radius, box);
        }
      }
      for (let i = 0; i < staticColliders.length; i++) {
        resolveBoxPush(pos, radius, staticColliders[i]);
      }
      for (let i = 0; i < dynamicDoorColliders.length; i++) {
        const dBox = dynamicDoorColliders[i];
        if (dBox.active) resolveBoxPush(pos, radius, dBox);
      }
    }
  }

  const spawnPosition = gridToWorld(9, 13, 0);
  const spawnPositionGuest = spawnPosition.clone().add(new THREE.Vector3(0.85, 0, 0.25));

  function update(dt, elapsed) {
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (p.collected) continue;
      if (!p.staticGround) {
        p.mesh.position.y = p.baseY + Math.sin(elapsed * 2.2 + p.phase) * 0.02;
        p.mesh.rotation.y += dt * 0.75;
      }
      if (p.sprite) {
        p.sprite.material.opacity = p.baseSpriteOpacity * (0.82 + 0.18 * Math.sin(elapsed * 3.4 + p.phase));
      }
    }

    // Animate CENTER-PARTING double-leaf doors (negPivot + posPivot swing in opposite directions!)
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      const target = d.isOpen ? 1 : 0;
      d.openProgress += (target - d.openProgress) * (1 - Math.exp(-7.5 * dt));
      if (Math.abs(target - d.openProgress) < 0.002) d.openProgress = target;

      let rattleOffset = 0;
      if (d.rattleTimer > 0) {
        d.rattleTimer = Math.max(0, d.rattleTimer - dt);
        rattleOffset = Math.sin(d.rattleTimer * 68) * 0.032 * (d.rattleTimer / 0.32);
      }

      const angle = d.openProgress * d.swingAngle + rattleOffset;
      d.negPivot.rotation.y = angle;
      d.posPivot.rotation.y = -angle;
      if (d.padlockGroup && d.padlockGroup.visible) {
        d.padlockGroup.rotation.z = rattleOffset * 1.4;
      }
      d.collider.active = d.openProgress < 0.45;
    }

    // Smooth Facility Power Restoration ramp across all ceiling fluorescent tubes & fills (HDR bloom-safe!)
    if (powerRestored && powerRamp < 1) {
      powerRamp = Math.min(1, powerRamp + dt * 0.85);
      // Clean cool-white institutional glow on previously dead tubes without white bloom wash
      materials.deadTube.emissive.setRGB(
        0.02 + powerRamp * 0.62,
        0.028 + powerRamp * 0.74,
        0.024 + powerRamp * 0.72
      );
      materials.deadTube.emissiveIntensity = 0.2 + powerRamp * 1.05;
    }

    for (let i = 0; i < flickeringStrips.length; i++) {
      const f = flickeringStrips[i];
      if (powerRestored) {
        // Steady healthy institutional glow once facility power is restored
        const subtleHum = 0.97 + 0.03 * Math.sin(elapsed * 24 + f.phase);
        f.mat.emissiveIntensity = (1.35 + powerRamp * 0.16) * subtleHum;
        f.halo.material.opacity = 0.18 * subtleHum;
        if (f.pointLight) {
          f.pointLight.intensity = (0.92 + powerRamp * 0.98) * subtleHum;
        }
      } else {
        const wave =
          Math.sin(elapsed * 19.3 + f.phase) *
          Math.sin(elapsed * 7.1 + f.phase * 1.7) *
          Math.sin(elapsed * 2.3 + f.phase);
        const dip = wave > 0.62 ? 0.52 : 0.9 + 0.1 * Math.sin(elapsed * 4.2 + f.phase);
        f.mat.emissiveIntensity = 1.35 * dip;
        f.halo.material.opacity = 0.16 * dip;
        if (f.pointLight) {
          f.pointLight.intensity = f.baseLightIntensity * dip;
        }
      }
    }

    // Animate Generator Start Lever, subtle running vibration, green running LED & exhaust puffs
    generator.update(dt, elapsed);
    if (generator.running && propAnchors.dieselGenerator) {
      const vibX = Math.sin(elapsed * 62) * 0.004;
      const vibZ = Math.cos(elapsed * 54) * 0.004;
      propAnchors.dieselGenerator.position.x = generator.baseAnchorX + vibX;
      propAnchors.dieselGenerator.position.z = generator.baseAnchorZ + vibZ;

      exhaustSpawnAccum += dt;
      if (exhaustSpawnAccum >= 0.28 && exhaustPuffs.length < 10) {
        exhaustSpawnAccum = 0;
        const puff = new THREE.Mesh(exhaustGeo, exhaustMat);
        puff.position.set(
          generator.baseAnchorX - 0.15 + (Math.random() - 0.5) * 0.1,
          1.72,
          generator.baseAnchorZ + 0.55 + (Math.random() - 0.5) * 0.1
        );
        puff.castShadow = false;
        root.add(puff);
        exhaustPuffs.push({ mesh: puff, age: 0, maxAge: 1.4 });
      }
    }
    for (let i = exhaustPuffs.length - 1; i >= 0; i--) {
      const ep = exhaustPuffs[i];
      ep.age += dt;
      if (ep.age >= ep.maxAge) {
        root.remove(ep.mesh);
        exhaustPuffs.splice(i, 1);
        continue;
      }
      const t = ep.age / ep.maxAge;
      ep.mesh.position.y += dt * 0.55;
      ep.mesh.position.x -= dt * 0.12;
      ep.mesh.scale.setScalar(1 + t * 2.4);
    }

    // Elevator emergency beacon pulse & 4-door open/close animation
    const beaconPulse = 0.72 + 0.28 * Math.sin(elapsed * 3.1);
    elevator.beaconMat.emissiveIntensity = (elevator.powerRestored ? 1.9 : 1.55) * beaconPulse;
    elevator.beaconLight.intensity = (elevator.powerRestored ? 1.85 : 1.35) * beaconPulse;

    const elevTargetOpen = elevator.closingForEscape ? 0 : elevator.called ? 1 : 0;
    if (Math.abs(elevator.openProgress - elevTargetOpen) > 0.002) {
      const speed = elevator.closingForEscape ? 0.9 : 0.55;
      if (elevator.openProgress < elevTargetOpen) {
        elevator.openProgress = Math.min(elevTargetOpen, elevator.openProgress + dt * speed);
      } else {
        elevator.openProgress = Math.max(elevTargetOpen, elevator.openProgress - dt * speed);
      }
      elevator.applyOpenProgress(elevator.openProgress);
    }
  }

  // Fast lookup map for door cells (used by A* & Line-Of-Sight)
  const doorByCell = new Map();
  const doorById = new Map();
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    doorByCell.set(`${d.col},${d.row}`, d);
    doorById.set(d.id, d);
  }

  function getDoorAtCell(col, row) {
    return doorByCell.get(`${col},${row}`) || null;
  }

  function getDoorById(id) {
    return doorById.get(id) || null;
  }

  function isCellPassableForMonster(col, row, allowLockedDoors = false) {
    if (!isWalkable(col, row)) return false;
    if (!allowLockedDoors) {
      const door = doorByCell.get(`${col},${row}`);
      if (door && door.isLocked) return false;
    }
    return true;
  }

  // Zero-GC reusable typed buffers for fast 19x16 A* pathfinding (< 0.05ms)
  const TOTAL_CELLS = GRID_COLS * GRID_ROWS;
  const astarG = new Float32Array(TOTAL_CELLS);
  const astarF = new Float32Array(TOTAL_CELLS);
  const astarParent = new Int32Array(TOTAL_CELLS);
  const astarState = new Uint8Array(TOTAL_CELLS); // 0=unvisited, 1=open, 2=closed
  const astarOpen = new Int32Array(TOTAL_CELLS);

  function findPathAStar(startCol, startRow, goalCol, goalRow, { allowLockedDoors = false } = {}) {
    if (startCol === goalCol && startRow === goalRow) return [];
    if (!isCellPassableForMonster(goalCol, goalRow, allowLockedDoors)) return null;

    astarG.fill(1e9);
    astarF.fill(1e9);
    astarParent.fill(-1);
    astarState.fill(0);

    const startIdx = startRow * GRID_COLS + startCol;
    const goalIdx = goalRow * GRID_COLS + goalCol;

    astarG[startIdx] = 0;
    astarF[startIdx] = Math.abs(goalCol - startCol) + Math.abs(goalRow - startRow);
    astarState[startIdx] = 1;
    let openLen = 1;
    astarOpen[0] = startIdx;

    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];

    while (openLen > 0) {
      let bestPos = 0;
      let bestF = astarF[astarOpen[0]];
      for (let i = 1; i < openLen; i++) {
        const f = astarF[astarOpen[i]];
        if (f < bestF) {
          bestF = f;
          bestPos = i;
        }
      }

      const cur = astarOpen[bestPos];
      openLen -= 1;
      astarOpen[bestPos] = astarOpen[openLen];

      if (cur === goalIdx) {
        const path = [];
        let node = cur;
        while (node !== -1 && node !== startIdx) {
          const r = Math.floor(node / GRID_COLS);
          const c = node - r * GRID_COLS;
          path.push({ col: c, row: r });
          node = astarParent[node];
        }
        path.reverse();
        return path;
      }

      astarState[cur] = 2;
      const cc = cur % GRID_COLS;
      const cr = Math.floor(cur / GRID_COLS);
      const curG = astarG[cur];

      for (let d = 0; d < 4; d++) {
        const nc = cc + dirs[d][0];
        const nr = cr + dirs[d][1];
        if (!isCellPassableForMonster(nc, nr, allowLockedDoors)) continue;

        const nIdx = nr * GRID_COLS + nc;
        if (astarState[nIdx] === 2) continue;

        // Slight cost penalty for stepping through a closed door so open routes are preferred when equal
        const door = doorByCell.get(`${nc},${nr}`);
        const stepCost = door && !door.isOpen ? 1.45 : 1.0;
        const tentativeG = curG + stepCost;

        if (tentativeG < astarG[nIdx]) {
          astarParent[nIdx] = cur;
          astarG[nIdx] = tentativeG;
          astarF[nIdx] = tentativeG + Math.abs(goalCol - nc) + Math.abs(goalRow - nr);
          if (astarState[nIdx] !== 1) {
            astarState[nIdx] = 1;
            astarOpen[openLen++] = nIdx;
          }
        }
      }
    }

    return null;
  }

  /**
   * 2D Segment Line-Of-Sight check against solid walls and closed doors (fast ray-step)
   */
  function hasLineOfSight(fromX, fromZ, toX, toZ, { maxDist = 20, blockClosedDoors = true } = {}) {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) return false;
    if (dist < 0.25) return true;

    const steps = Math.ceil(dist / 0.24);
    const invSteps = 1 / steps;

    for (let i = 1; i < steps; i++) {
      const t = i * invSteps;
      const px = fromX + dx * t;
      const pz = fromZ + dz * t;
      const c = Math.floor(px / CELL_SIZE);
      const r = Math.floor(pz / CELL_SIZE);
      if (r < 0 || r >= GRID_ROWS || c < 0 || c >= GRID_COLS) return false;
      const cell = RAW_MAP[r][c];
      if (cell === 1) return false;

      if (blockClosedDoors) {
        const door = doorByCell.get(`${c},${r}`);
        if (door && door.collider.active) {
          const b = door.collider;
          if (px >= b.minX && px <= b.maxX && pz >= b.minZ && pz <= b.maxZ) {
            return false;
          }
        }
        if (cell === 2 && elevator.thresholdCollider.active) {
          const b = elevator.thresholdCollider;
          if (px >= b.minX && px <= b.maxX && pz >= b.minZ && pz <= b.maxZ) {
            return false;
          }
        }
      }
    }
    return true;
  }

  // --- Phase 4 Co-op Ready Serializable World State Snapshot & Applier ---
  function getWorldState() {
    return {
      doors: doors.map((d) => ({ id: d.id, isLocked: d.isLocked, isOpen: d.isOpen })),
      pickupsCollected: pickups.filter((p) => p.collected).map((p) => p.id),
      generator: {
        fusesInstalled: generator.fusesInstalled,
        fueled: generator.fueled,
        running: generator.running,
      },
      powerRestored,
      elevator: {
        called: elevator.called,
        isOpen: elevator.isOpen,
        closingForEscape: elevator.closingForEscape,
      },
    };
  }

  function applyWorldState(snap) {
    if (!snap) return;
    if (Array.isArray(snap.doors)) {
      for (const ds of snap.doors) {
        const door = doorById.get(ds.id);
        if (!door) continue;
        if (door.isLocked && !ds.isLocked) door.unlock();
        door.isOpen = Boolean(ds.isOpen);
      }
    }
    if (Array.isArray(snap.pickupsCollected)) {
      const set = new Set(snap.pickupsCollected);
      for (const p of pickups) {
        if (set.has(p.id) && !p.collected) p.collect();
      }
    }
    if (snap.generator) {
      while (generator.fusesInstalled < (snap.generator.fusesInstalled || 0)) {
        generator.installFuse();
      }
      if (snap.generator.fueled && !generator.fueled) generator.markFueled();
      if (snap.generator.running && !generator.running) generator.start();
    }
    if (snap.powerRestored && !powerRestored) {
      powerRestored = true;
      elevator.setPowerRestored(true);
      for (const fn of powerListeners) fn(true);
    }
    if (snap.elevator) {
      if (snap.elevator.called && !elevator.called) elevator.callElevator();
      if (snap.elevator.closingForEscape) elevator.closeForEscape();
    }
  }

  let activeDifficultyId = 'operative';

  function applyDifficulty(diffId = 'operative') {
    activeDifficultyId = diffId;
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      let disabled = false;
      if (p.recruitOnly && diffId !== 'recruit') disabled = true;
      if (p.nightmareRemoved && diffId === 'nightmare') disabled = true;
      p.setDifficultyDisabled(disabled);
    }
  }
  applyDifficulty('operative');

  function reset() {
    powerRestored = false;
    powerRamp = 0;
    materials.deadTube.emissive.setHex(0x050706);
    materials.deadTube.emissiveIntensity = 1.0;

    for (let i = 0; i < exhaustPuffs.length; i++) root.remove(exhaustPuffs[i].mesh);
    exhaustPuffs.length = 0;
    exhaustSpawnAccum = 0;

    if (propAnchors.dieselGenerator) {
      propAnchors.dieselGenerator.position.x = generator.baseAnchorX;
      propAnchors.dieselGenerator.position.z = generator.baseAnchorZ;
    }

    generator.reset();
    elevator.reset();
    for (let i = 0; i < doors.length; i++) doors[i].reset();
    for (let i = 0; i < pickups.length; i++) pickups[i].reset();
    applyDifficulty(activeDifficultyId);
    for (const fn of powerListeners) fn(false);
  }

  return {
    root,
    grid: NAV_GRID,
    rawMap: RAW_MAP,
    rooms: ROOMS,
    doors,
    cellSize: CELL_SIZE,
    wallHeight: WALL_HEIGHT,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    wallBoxes,
    staticColliders,
    spawnPosition,
    spawnPositionGuest,
    spawnYaw: 0,
    elevator,
    generator,
    batteryCharger,
    briefingBoard,
    pickups,
    propsReady,
    applyDifficulty,
    isPowerRestored: () => powerRestored,
    getPowerRamp: () => powerRamp,
    onPowerRestored: (fn) => powerListeners.push(fn),
    getDoorAtCell,
    getDoorById,
    isCellPassableForMonster,
    findPathAStar,
    hasLineOfSight,
    getWorldState,
    applyWorldState,
    reset,
    gridToWorld,
    worldToGrid,
    isWalkable,
    getWalkableNeighbors,
    getRoomNameAt,
    resolveCircleCollision,
    update,
  };
}

/**
 * Builds an interactive hinged doorway opening sized for hospital_door.glb (1.72m x 2.34m),
 * with concrete side piers, header lintel, room placards, optional padlock/LED, and dynamic AABB.
 */
function buildOpenableDoor(root, cfg, materials, makeGlowSprite, addStaticBoxCollider, dynamicDoorColliders) {
  const OPENING_W = 1.72;
  const DOOR_H = 2.34;
  const FRAME_DEPTH = 0.36;
  const PIER_W = (CELL_SIZE - OPENING_W) * 0.5; // 0.74m solid wall pier on each side

  const cellCenter = gridToWorld(cfg.col, cfg.row, 0);
  const group = new THREE.Group();
  group.position.set(cellCenter.x, 0, cellCenter.z);
  root.add(group);

  const isZAxis = cfg.axis === 'z';
  const frameContainer = new THREE.Group();
  if (isZAxis) {
    frameContainer.rotation.y = Math.PI / 2;
  }
  group.add(frameContainer);

  // Left & Right concrete side piers + concrete lintel header
  const pierGeo = new THREE.BoxGeometry(PIER_W, WALL_HEIGHT, FRAME_DEPTH);
  const leftPier = new THREE.Mesh(pierGeo, materials.wall);
  leftPier.position.set(-(OPENING_W * 0.5 + PIER_W * 0.5), WALL_HEIGHT * 0.5, 0);
  leftPier.castShadow = true;
  leftPier.receiveShadow = true;

  const rightPier = new THREE.Mesh(pierGeo, materials.wall);
  rightPier.position.set(OPENING_W * 0.5 + PIER_W * 0.5, WALL_HEIGHT * 0.5, 0);
  rightPier.castShadow = true;
  rightPier.receiveShadow = true;

  const headerH = WALL_HEIGHT - DOOR_H;
  const headerMesh = new THREE.Mesh(
    new THREE.BoxGeometry(OPENING_W + 0.04, headerH, FRAME_DEPTH),
    materials.wall
  );
  headerMesh.position.set(0, DOOR_H + headerH * 0.5, 0);
  headerMesh.castShadow = true;
  headerMesh.receiveShadow = true;

  // Slim steel outer jamb trim framing the hospital_door.glb inset
  const jambGeo = new THREE.BoxGeometry(0.05, DOOR_H, FRAME_DEPTH + 0.04);
  const leftJamb = new THREE.Mesh(jambGeo, materials.darkMetal);
  leftJamb.position.set(-OPENING_W * 0.5 + 0.015, DOOR_H * 0.5, 0);
  const rightJamb = new THREE.Mesh(jambGeo, materials.darkMetal);
  rightJamb.position.set(OPENING_W * 0.5 - 0.015, DOOR_H * 0.5, 0);
  const topJamb = new THREE.Mesh(
    new THREE.BoxGeometry(OPENING_W, 0.05, FRAME_DEPTH + 0.04),
    materials.darkMetal
  );
  topJamb.position.set(0, DOOR_H - 0.015, 0);

  frameContainer.add(leftPier, rightPier, headerMesh, leftJamb, rightJamb, topJamb);

  // Painted Room Sign Placards above doorway
  if (cfg.signFront) {
    const signTex = createSignTexture(cfg.signFront, {
      accent: cfg.isLocked ? '#6b1c18' : '#263830',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.72,
      metalness: 0.14,
      envMapIntensity: 0.28,
    });
    const signGeo = new THREE.BoxGeometry(1.14, 0.3, 0.03);
    const corridorLocalZ = !isZAxis ? 1 : cfg.col < 9 ? 1 : -1;

    const signFrontMesh = new THREE.Mesh(signGeo, signMat);
    signFrontMesh.position.set(0, DOOR_H + 0.36, corridorLocalZ * (FRAME_DEPTH * 0.5 + 0.02));
    if (corridorLocalZ < 0) signFrontMesh.rotation.y = Math.PI;
    frameContainer.add(signFrontMesh);

    if (cfg.signBack) {
      const backTex = createSignTexture(cfg.signBack, { accent: '#232c28' });
      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        roughness: 0.72,
        metalness: 0.14,
        envMapIntensity: 0.28,
      });
      const signBackMesh = new THREE.Mesh(signGeo, backMat);
      signBackMesh.position.set(0, DOOR_H + 0.36, -corridorLocalZ * (FRAME_DEPTH * 0.5 + 0.02));
      if (corridorLocalZ > 0) signBackMesh.rotation.y = Math.PI;
      frameContainer.add(signBackMesh);
    }
  }

  // Static AABBs for left & right concrete piers
  const halfCell = CELL_SIZE * 0.5;
  const halfDepth = FRAME_DEPTH * 0.5;
  if (!isZAxis) {
    addStaticBoxCollider(
      cellCenter.x - halfCell,
      cellCenter.x - OPENING_W * 0.5,
      cellCenter.z - halfDepth,
      cellCenter.z + halfDepth,
      `${cfg.id}-pierL`
    );
    addStaticBoxCollider(
      cellCenter.x + OPENING_W * 0.5,
      cellCenter.x + halfCell,
      cellCenter.z - halfDepth,
      cellCenter.z + halfDepth,
      `${cfg.id}-pierR`
    );
  } else {
    addStaticBoxCollider(
      cellCenter.x - halfDepth,
      cellCenter.x + halfDepth,
      cellCenter.z - halfCell,
      cellCenter.z - OPENING_W * 0.5,
      `${cfg.id}-pierN`
    );
    addStaticBoxCollider(
      cellCenter.x - halfDepth,
      cellCenter.x + halfDepth,
      cellCenter.z + OPENING_W * 0.5,
      cellCenter.z + halfCell,
      `${cfg.id}-pierS`
    );
  }

  // --- Dual Center-Parting Hinge Pivots (negPivot on left/north jamb, posPivot on right/south jamb) ---
  const glbFrameMount = new THREE.Group();
  group.add(glbFrameMount);

  const negPivot = new THREE.Group();
  const posPivot = new THREE.Group();
  const halfOpen = OPENING_W * 0.5 - 0.025;
  if (!isZAxis) {
    negPivot.position.set(-halfOpen, 0, 0);
    posPivot.position.set(halfOpen, 0, 0);
  } else {
    negPivot.position.set(0, 0, -halfOpen);
    posPivot.position.set(0, 0, halfOpen);
  }
  group.add(negPivot, posPivot);

  // Minimal fallback half-leaves (replaced immediately once hospital_door.glb resolves)
  const fallbackNegGroup = new THREE.Group();
  const fallbackPosGroup = new THREE.Group();
  const halfLeafW = halfOpen - 0.01;
  const leafH = DOOR_H - 0.04;
  const fbNegMesh = !isZAxis
    ? new THREE.Mesh(new THREE.BoxGeometry(halfLeafW, leafH, 0.07), materials.rustedMetal)
    : new THREE.Mesh(new THREE.BoxGeometry(0.07, leafH, halfLeafW), materials.rustedMetal);
  fbNegMesh.position.set(!isZAxis ? halfLeafW * 0.5 : 0, leafH * 0.5, isZAxis ? halfLeafW * 0.5 : 0);
  fbNegMesh.castShadow = true;
  fbNegMesh.receiveShadow = true;
  fallbackNegGroup.add(fbNegMesh);
  negPivot.add(fallbackNegGroup);

  const fbPosMesh = !isZAxis
    ? new THREE.Mesh(new THREE.BoxGeometry(halfLeafW, leafH, 0.07), materials.rustedMetal)
    : new THREE.Mesh(new THREE.BoxGeometry(0.07, leafH, halfLeafW), materials.rustedMetal);
  fbPosMesh.position.set(!isZAxis ? -halfLeafW * 0.5 : 0, leafH * 0.5, isZAxis ? -halfLeafW * 0.5 : 0);
  fbPosMesh.castShadow = true;
  fbPosMesh.receiveShadow = true;
  fallbackPosGroup.add(fbPosMesh);
  posPivot.add(fallbackPosGroup);

  // Physical Padlock/Chain across the exact CENTER SEAM & Red->Green LED Bezel on Locked Doors
  let padlockGroup = null;
  let ledMat = null;
  let ledSprite = null;

  if (cfg.isLocked) {
    padlockGroup = buildPadlockChainHardware(materials.propKit);
    const corridorDirX = cfg.col > 9 ? -1 : 1;
    if (isZAxis) {
      // Exact center seam where both leaves meet (z = 0)
      padlockGroup.position.set(corridorDirX * 0.085, 1.04, 0);
      if (corridorDirX < 0) padlockGroup.rotation.y = Math.PI;
    } else {
      padlockGroup.position.set(0, 1.04, 0.085);
      padlockGroup.rotation.y = -Math.PI / 2;
    }
    group.add(padlockGroup);

    // Small recessed steel LED bezel beside doorway frame (red locked -> green unlocked)
    ledMat = new THREE.MeshStandardMaterial({
      color: 0x3b0b0b,
      emissive: 0xd92626,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    });
    const ledBox = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.055), materials.propKit.darkSteel);
    const ledRim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 6, 12), materials.propKit.chippedSteel);
    ledRim.position.z = 0.03;
    const ledBulb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), ledMat);
    ledBulb.position.z = 0.028;
    ledSprite = makeGlowSprite(0xff332b, 0.28, 0.52);
    ledSprite.position.z = 0.055;

    const ledHousing = new THREE.Group();
    ledHousing.add(ledBox, ledRim, ledBulb, ledSprite);
    const corridorLocalZ = !isZAxis ? 1 : cfg.col < 9 ? 1 : -1;
    ledHousing.position.set(OPENING_W * 0.5 + 0.18, 1.42, corridorLocalZ * (FRAME_DEPTH * 0.5 + 0.03));
    if (corridorLocalZ < 0) ledHousing.rotation.y = Math.PI;
    frameContainer.add(ledHousing);
  }

  const doorThickHalf = 0.14;
  const collider = !isZAxis
    ? {
        minX: cellCenter.x - OPENING_W * 0.5,
        maxX: cellCenter.x + OPENING_W * 0.5,
        minZ: cellCenter.z - doorThickHalf,
        maxZ: cellCenter.z + doorThickHalf,
        active: true,
        doorId: cfg.id,
      }
    : {
        minX: cellCenter.x - doorThickHalf,
        maxX: cellCenter.x + doorThickHalf,
        minZ: cellCenter.z - OPENING_W * 0.5,
        maxZ: cellCenter.z + OPENING_W * 0.5,
        active: true,
        doorId: cfg.id,
      };
  dynamicDoorColliders.push(collider);

  const interactPos = new THREE.Vector3(cellCenter.x, 1.25, cellCenter.z);

  return {
    id: cfg.id,
    roomName: cfg.roomName,
    col: cfg.col,
    row: cfg.row,
    axis: cfg.axis,
    openingW: OPENING_W,
    doorH: DOOR_H,
    swingAngle: cfg.swingAngle,
    isLocked: cfg.isLocked,
    requiredKey: cfg.requiredKey,
    requiredKeyLabel: cfg.requiredKeyLabel,
    isOpen: false,
    openProgress: 0,
    rattleTimer: 0,
    negPivot,
    posPivot,
    padlockGroup,
    glbFrameMount,
    collider,
    interactPos,
    attachGLBDoor(template) {
      const built = buildHospitalDoorAssembly(template, {
        openingW: OPENING_W,
        doorH: DOOR_H,
        axis: cfg.axis,
      });
      // Anchor left/right pivots cleanly to the exact outer jamb edges of hospital_door.glb
      if (!isZAxis) {
        negPivot.position.set(built.negPivotOffset, 0, 0);
        posPivot.position.set(built.posPivotOffset, 0, 0);
      } else {
        negPivot.position.set(0, 0, built.negPivotOffset);
        posPivot.position.set(0, 0, built.posPivotOffset);
      }
      glbFrameMount.add(built.frameHolder);
      fallbackNegGroup.visible = false;
      fallbackPosGroup.visible = false;
      negPivot.add(built.negLeafHolder);
      posPivot.add(built.posLeafHolder);
    },
    toggle() {
      if (this.isLocked) return false;
      this.isOpen = !this.isOpen;
      return true;
    },
    forceOpen() {
      if (this.isLocked) return false;
      if (this.isOpen) return false;
      this.isOpen = true;
      this.rattleTimer = 0.25;
      return true;
    },
    unlock() {
      if (!this.isLocked) return false;
      this.isLocked = false;
      if (padlockGroup) padlockGroup.visible = false;
      if (ledMat) {
        ledMat.color.setHex(0x134224);
        ledMat.emissive.setHex(0x32eb7e);
      }
      if (ledSprite) {
        ledSprite.material.color.setHex(0x32eb7e);
      }
      this.isOpen = true;
      return true;
    },
    rattle() {
      this.rattleTimer = 0.32;
    },
    reset() {
      this.isLocked = cfg.isLocked;
      this.isOpen = false;
      this.openProgress = 0;
      this.rattleTimer = 0;
      negPivot.rotation.y = 0;
      posPivot.rotation.y = 0;
      collider.active = true;
      if (padlockGroup) {
        padlockGroup.visible = cfg.isLocked;
        padlockGroup.rotation.z = 0;
      }
      if (ledMat) {
        ledMat.color.setHex(0x3b0b0b);
        ledMat.emissive.setHex(0xd92626);
      }
      if (ledSprite) {
        ledSprite.material.color.setHex(0xff332b);
      }
    },
  };
}

/**
 * Recessed Exit Elevator at (9, 0) facing South (+Z) into Elevator Lobby (9, 1):
 * - Houses real walk-in elevator.glb (with 4 animated sliding doors) inside the (9, 0) shaft.
 * - Includes concrete shaft back wall, side jamb infill, top bulkhead, 3-slot Fuse Panel,
 *   yellow/black hazard tape, and faint pulsing red emergency beacon.
 */
function buildExitElevator(root, materials, makeGlowSprite, addStaticBoxCollider, dynamicDoorColliders) {
  const elevGroup = new THREE.Group();
  const elevCell = gridToWorld(9, 0, 0);
  const southThresholdZ = elevCell.z + CELL_SIZE * 0.5;
  elevGroup.position.set(elevCell.x, 0, southThresholdZ);
  root.add(elevGroup);

  // Concrete shaft enclosure behind/around the recessed 2.28m x 3.10m elevator.glb cab
  const OPENING_W = 2.26;
  const PIER_W = (CELL_SIZE - OPENING_W) * 0.5; // 0.47m concrete infill on each side
  const pierGeo = new THREE.BoxGeometry(PIER_W, WALL_HEIGHT, 0.38);
  const leftPier = new THREE.Mesh(pierGeo, materials.wall);
  leftPier.position.set(-(OPENING_W * 0.5 + PIER_W * 0.5), WALL_HEIGHT * 0.5, -0.15);
  leftPier.receiveShadow = true;
  const rightPier = new THREE.Mesh(pierGeo, materials.wall);
  rightPier.position.set(OPENING_W * 0.5 + PIER_W * 0.5, WALL_HEIGHT * 0.5, -0.15);
  rightPier.receiveShadow = true;

  // Back concrete wall of the (9, 0) elevator shaft
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE, WALL_HEIGHT, 0.25), materials.wall);
  backWall.position.set(0, WALL_HEIGHT * 0.5, -CELL_SIZE + 0.12);

  // Top header bulkhead above elevator opening
  const topBulkhead = new THREE.Mesh(new THREE.BoxGeometry(OPENING_W + 0.08, 0.34, 0.38), materials.wall);
  topBulkhead.position.set(0, WALL_HEIGHT - 0.17, -0.15);

  elevGroup.add(leftPier, rightPier, backWall, topBulkhead);

  // Static colliders for elevator shaft interior walls (left, right, back) so player can safely step into cab
  addStaticBoxCollider(
    elevCell.x - CELL_SIZE * 0.5,
    elevCell.x - OPENING_W * 0.5 + 0.12,
    southThresholdZ - CELL_SIZE,
    southThresholdZ + 0.08,
    'elev-shaft-L'
  );
  addStaticBoxCollider(
    elevCell.x + OPENING_W * 0.5 - 0.12,
    elevCell.x + CELL_SIZE * 0.5,
    southThresholdZ - CELL_SIZE,
    southThresholdZ + 0.08,
    'elev-shaft-R'
  );
  addStaticBoxCollider(
    elevCell.x - CELL_SIZE * 0.5,
    elevCell.x + CELL_SIZE * 0.5,
    southThresholdZ - 2.32,
    southThresholdZ - 2.05,
    'elev-shaft-back'
  );

  // Dynamic threshold collider: blocks entry while locked; opens once 3/3 fuses slide doors apart!
  const thresholdCollider = {
    minX: elevCell.x - OPENING_W * 0.5,
    maxX: elevCell.x + OPENING_W * 0.5,
    minZ: southThresholdZ - 0.16,
    maxZ: southThresholdZ + 0.14,
    active: true,
    doorId: 'exit-elevator-doors',
  };
  dynamicDoorColliders.push(thresholdCollider);

  // Minimal fallback doors (hidden automatically the instant elevator.glb loads)
  const fallbackGroup = new THREE.Group();
  const fbDoorGeo = new THREE.BoxGeometry(1.1, 2.58, 0.08);
  const fbLeftDoor = new THREE.Mesh(fbDoorGeo, materials.rustedMetal);
  fbLeftDoor.position.set(-0.56, 1.29, 0.02);
  const fbRightDoor = new THREE.Mesh(fbDoorGeo, materials.rustedMetal);
  fbRightDoor.position.set(0.56, 1.29, 0.02);
  fallbackGroup.add(fbLeftDoor, fbRightDoor);
  elevGroup.add(fallbackGroup);

  const glbMount = new THREE.Group();
  elevGroup.add(glbMount);

  // Painted EXIT ELEVATOR sign above shaft header
  const elevSignMat = new THREE.MeshStandardMaterial({
    map: createSignTexture('EXIT ELEVATOR', { accent: '#6b1c18' }),
    roughness: 0.7,
    metalness: 0.15,
  });
  const elevSign = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 0.04), elevSignMat);
  elevSign.position.set(0, 3.2, 0.08);

  // Faint Red Emergency Beacon Dome + 1 real PointLight (castShadow = false)
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x450b0b,
    emissive: 0xe62424,
    emissiveIntensity: 1.7,
    roughness: 0.25,
  });
  const beaconCage = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.08, 10), materials.darkMetal);
  beaconCage.position.set(0.95, 3.16, 0.1);
  beaconCage.rotation.x = Math.PI / 2;

  const beaconDome = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), beaconMat);
  beaconDome.position.set(0.95, 3.16, 0.15);

  const beaconSprite = makeGlowSprite(0xff2e24, 0.85, 0.55);
  beaconSprite.position.set(0.95, 3.16, 0.2);

  const beaconLight = new THREE.PointLight(0xd92420, 1.35, 8.0, 2.0);
  beaconLight.castShadow = false;
  beaconLight.position.set(0, 2.75, 0.85);

  // Yellow/black floor hazard tape strip directly in front of the Exit Elevator
  const hazardTape = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 0.42), materials.hazard);
  hazardTape.rotation.x = -Math.PI / 2;
  hazardTape.position.set(0, 0.008, 0.62);

  elevGroup.add(elevSign, beaconCage, beaconDome, beaconSprite, beaconLight, hazardTape);

  // Clean Elevator Power Status & Call Button Panel beside the elevator (replaces old Fuse Panel!)
  const callPanel = buildElevatorCallPanel(materials.propKit, makeGlowSprite);
  callPanel.group.position.set(-1.75, 1.38, 0.02);
  elevGroup.add(callPanel.group);

  const callPanelWorldPos = new THREE.Vector3();
  callPanel.group.getWorldPosition(callPanelWorldPos);

  let glbElevatorCtrl = null;

  const state = {
    group: elevGroup,
    callPanelWorldPos,
    beaconMat,
    beaconLight,
    thresholdCollider,
    powerRestored: false,
    called: false,
    isOpen: false,
    closingForEscape: false,
    openProgress: 0,
    attachGLBElevator(template) {
      glbElevatorCtrl = buildElevatorAssembly(template);
      fallbackGroup.visible = false;
      glbMount.add(glbElevatorCtrl.root);
      glbElevatorCtrl.setPowered(this.powerRestored);
      glbElevatorCtrl.setOpenProgress(this.openProgress);
    },
    applyOpenProgress(t) {
      if (glbElevatorCtrl) {
        glbElevatorCtrl.setOpenProgress(t);
      } else {
        const slide = t * 0.65;
        fbLeftDoor.position.x = -0.56 - slide;
        fbRightDoor.position.x = 0.56 + slide;
      }
      this.isOpen = t >= 0.55 && !this.closingForEscape;
      // Allow stepping inside the walk-in cab only when doors are open
      thresholdCollider.active = t < 0.55;
    },
    setPowerRestored(enabled) {
      this.powerRestored = Boolean(enabled);
      if (enabled) {
        beaconMat.color.setHex(0x144524);
        beaconMat.emissive.setHex(0x36f088);
        beaconSprite.material.color.setHex(0x36f088);
        beaconLight.color.setHex(0x36f088);
        callPanel.statusMat.color.setHex(0x144524);
        callPanel.statusMat.emissive.setHex(0x36f088);
        callPanel.btnMat.color.setHex(0x184a2a);
        callPanel.btnMat.emissive.setHex(0x2ee078);
        callPanel.btnMat.emissiveIntensity = 1.4;
        callPanel.ledSprite.material.color.setHex(0x36f088);
      } else {
        beaconMat.color.setHex(0x450b0b);
        beaconMat.emissive.setHex(0xe62424);
        beaconSprite.material.color.setHex(0xff2e24);
        beaconLight.color.setHex(0xd92420);
        callPanel.statusMat.color.setHex(0x3a0c0c);
        callPanel.statusMat.emissive.setHex(0xd92626);
        callPanel.btnMat.color.setHex(0x2a1414);
        callPanel.btnMat.emissive.setHex(0x8a1c1c);
        callPanel.btnMat.emissiveIntensity = 0.8;
        callPanel.ledSprite.material.color.setHex(0xff3028);
      }
      if (glbElevatorCtrl) glbElevatorCtrl.setPowered(enabled);
    },
    callElevator() {
      if (!this.powerRestored || this.called) return false;
      this.called = true;
      return true;
    },
    closeForEscape() {
      this.closingForEscape = true;
      this.isOpen = false;
    },
    reset() {
      this.called = false;
      this.isOpen = false;
      this.closingForEscape = false;
      this.openProgress = 0;
      this.setPowerRestored(false);
      this.applyOpenProgress(0);
    },
    isPlayerInsideCab(pos) {
      return (
        pos.x >= elevCell.x - 1.05 &&
        pos.x <= elevCell.x + 1.05 &&
        pos.z < southThresholdZ - 0.52 &&
        pos.z > southThresholdZ - 2.35
      );
    },
  };

  return state;
}

/**
 * Builds remaining crisp procedural room/corridor furniture (items without GLBs)
 * and creates cleanly positioned anchors + colliders for all 7 non-door/elevator GLBs.
 * Every doorway retains >2m clear entrance space.
 */
function buildRoomAndCorridorStructure(root, materials, addStaticBoxCollider, makeGlowSprite) {
  function placePropCollider(cx, cz, halfW, halfD, label) {
    addStaticBoxCollider(cx - halfW, cx + halfW, cz - halfD, cz + halfD, label);
  }

  const anchors = {
    examTable: null,
    medicineCupboards: [],
    crtMonitor: null,
    filingCabinets: [],
    dieselGenerator: null,
    wheelchair: null,
    fireExtinguishers: [],
  };

  // Helper: mount a wall-attached prop (front = +Z, rear face = Z=0) strictly on a VERIFIED solid wall cell.
  // Embeds the rear face slightly (embed = 0.012m) INTO the solid wall surface so ZERO floating gap is possible.
  function createSolidWallMount({ openCol, openRow, wallFace, mountY, slideAlong = 0, embed = 0.012, label = 'wall-prop' }) {
    const dc = wallFace === 'east' ? 1 : wallFace === 'west' ? -1 : 0;
    const dr = wallFace === 'south' ? 1 : wallFace === 'north' ? -1 : 0;
    const wCol = openCol + dc;
    const wRow = openRow + dr;

    if (
      wRow < 0 || wRow >= GRID_ROWS || wCol < 0 || wCol >= GRID_COLS ||
      RAW_MAP[wRow][wCol] !== 1 || RAW_MAP[openRow]?.[openCol] !== 0
    ) {
      console.warn(`[Map] Invalid wall mount "${label}" at open(${openCol},${openRow}) -> wall(${wCol},${wRow})`);
    }

    const anchor = new THREE.Group();
    const cellCx = (openCol + 0.5) * CELL_SIZE;
    const cellCz = (openRow + 0.5) * CELL_SIZE;

    if (wallFace === 'east') {
      // Solid wall inner face is x = (openCol + 1) * CELL_SIZE; front faces West (-X)
      const wallInnerX = (openCol + 1) * CELL_SIZE;
      anchor.position.set(wallInnerX + embed, mountY, cellCz + slideAlong);
      anchor.rotation.y = -Math.PI / 2;
    } else if (wallFace === 'west') {
      // Solid wall inner face is x = openCol * CELL_SIZE; front faces East (+X)
      const wallInnerX = openCol * CELL_SIZE;
      anchor.position.set(wallInnerX - embed, mountY, cellCz + slideAlong);
      anchor.rotation.y = Math.PI / 2;
    } else if (wallFace === 'north') {
      // Solid wall inner face is z = openRow * CELL_SIZE; front faces South (+Z)
      const wallInnerZ = openRow * CELL_SIZE;
      anchor.position.set(cellCx + slideAlong, mountY, wallInnerZ - embed);
      anchor.rotation.y = 0;
    } else if (wallFace === 'south') {
      // Solid wall inner face is z = (openRow + 1) * CELL_SIZE; front faces North (-Z)
      const wallInnerZ = (openRow + 1) * CELL_SIZE;
      anchor.position.set(cellCx + slideAlong, mountY, wallInnerZ + embed);
      anchor.rotation.y = Math.PI;
    }

    root.add(anchor);
    return anchor;
  }

  // =========================================================================
  // 1) EXAM 01 (cols 1..3, rows 1..3 — Doorway at (4, 2), cell (3, 2) 100% clear)
  // =========================================================================
  {
    // Anchor for post_apocalyptic_examination_table.glb near West wall (1, 2)
    const bedPos = gridToWorld(1, 2, 0);
    bedPos.x -= 0.4;
    const examTableAnchor = new THREE.Group();
    examTableAnchor.position.copy(bedPos);
    root.add(examTableAnchor);
    anchors.examTable = examTableAnchor;
    placePropCollider(bedPos.x, bedPos.z, 0.52, 1.04, 'exam-table');

    // medicine_wall_cupboard_hospital.glb flush-embedded on North solid wall (1, 0) inside EXAM 01 (1, 1)
    const cupExamAnchor = createSolidWallMount({
      openCol: 1,
      openRow: 1,
      wallFace: 'north',
      mountY: 1.5,
      slideAlong: 0.1,
      embed: 0.012,
      label: 'cupboard-exam',
    });
    anchors.medicineCupboards.push(cupExamAnchor);

    // Welded IV drip stand with 4-spoke caster base, saline bag & curved drip tubing
    const iv = buildIVDripStand(materials.propKit);
    iv.position.set(bedPos.x + 0.88, 0, bedPos.z - 0.88);
    root.add(iv);

    // 5-spoke rolling medical stool
    const stoolPos = gridToWorld(2, 2, 0);
    const stool = buildRollingStool(materials.propKit);
    stool.position.set(stoolPos.x - 0.35, 0, stoolPos.z + 1.12);
    root.add(stool);

    // Tipped privacy curtain frame with pleated stained cloth drape in NW corner (1, 1)
    const curtPos = gridToWorld(1, 1, 0);
    const curtain = buildPrivacyCurtainFrame(materials.propKit);
    curtain.position.set(curtPos.x - 0.35, 0.18, curtPos.z - 0.35);
    curtain.rotation.set(0.32, 0.62, 1.36);
    root.add(curtain);

    // Lipped stainless medical side tray table against South wall (1, 3) — holds instruments & Storage Key
    const trayPos = gridToWorld(1, 3, 0);
    trayPos.set(trayPos.x + 0.15, 0, trayPos.z + 0.85);
    const trayTable = buildMedicalTrayTable(materials.propKit);
    trayTable.position.copy(trayPos);
    root.add(trayTable);
    placePropCollider(trayPos.x, trayPos.z, 0.5, 0.32, 'exam-tray-table');

    // Wheeled medical utility cart against North wall (2, 1) — holds Fuse #1
    const cartPos = gridToWorld(2, 1, 0);
    cartPos.z -= 0.95;
    const cart = buildMedicalUtilityCart(materials.propKit);
    cart.position.set(cartPos.x, 0, cartPos.z);
    root.add(cart);
    placePropCollider(cartPos.x, cartPos.z, 0.48, 0.3, 'exam-cart');

    // Crinkled/stained aged hospital chart papers (never bright white squares)
    const examCenter = gridToWorld(2, 2, 0.01);
    for (const [ox, oz, rot] of [
      [-0.4, -0.8, 0.4],
      [-0.1, -0.5, 1.2],
      [0.35, 0.65, -0.7],
      [-0.75, 0.9, 2.1],
    ]) {
      const sheet = buildMedicalChartPaper(materials.propKit);
      sheet.position.set(examCenter.x + ox, 0.01, examCenter.z + oz);
      sheet.rotation.y = rot;
      root.add(sheet);
    }
  }

  // =========================================================================
  // 2) SECURITY (cols 1..3, rows 12..14 — Doorway at (4, 13), cell (3, 13) 100% clear)
  // =========================================================================
  {
    // Reinforced multi-part weathered steel security desk near West wall (1, 13)
    const deskPos = gridToWorld(1, 13, 0);
    deskPos.x -= 0.25;
    const desk = buildSecurityDesk(materials.propKit);
    desk.position.copy(deskPos);

    // Anchor for crt_monitor.glb on desk (desktop surface Y = 0.815), angled toward doorway approach
    const crtAnchor = new THREE.Group();
    crtAnchor.position.set(-0.04, 0.815, -0.5);
    crtAnchor.rotation.y = 0.26;
    desk.add(crtAnchor);
    anchors.crtMonitor = crtAnchor;

    // Articulated metal desk lamp with weighted base, hinged arms & frosted bulb
    const lamp = buildArticulatedDeskLamp(materials.propKit, materials.lampGlow, makeGlowSprite);
    lamp.position.set(-0.18, 0.815, 0.58);
    desk.add(lamp);

    root.add(desk);
    placePropCollider(deskPos.x, deskPos.z, 0.52, 1.0, 'security-desk');

    // Anchors for 2 cloned old_filing_cabinet.glb flush against North wall of SECURITY (1..2, 12)
    const cabBasePos = gridToWorld(1, 12, 0);
    cabBasePos.set(cabBasePos.x - 0.52, 0, cabBasePos.z - 1.15);

    const cabAnchor1 = new THREE.Group();
    cabAnchor1.position.set(cabBasePos.x, 0, cabBasePos.z);
    cabAnchor1.rotation.y = 0;
    root.add(cabAnchor1);

    const cabAnchor2 = new THREE.Group();
    cabAnchor2.position.set(cabBasePos.x + 0.78, 0, cabBasePos.z + 0.04);
    cabAnchor2.rotation.y = -0.14;
    root.add(cabAnchor2);

    anchors.filingCabinets.push(cabAnchor1, cabAnchor2);
    placePropCollider(cabBasePos.x + 0.39, cabBasePos.z, 0.78, 0.38, 'security-filing-cabinets');

    // Weathered overturned 5-star swivel chair near South-Center (2, 14)
    const chairPos = gridToWorld(2, 14, 0);
    const chair = buildOverturnedSwivelChair(materials.propKit);
    chair.position.set(chairPos.x - 0.2, 0.24, chairPos.z + 0.25);
    chair.rotation.set(1.38, 0.55, 0.32);
    root.add(chair);

    // Mitered wood corkboard with aged pinned memos + steel key rack on South wall (2, 14)
    const boardPos = gridToWorld(2, 14, 1.54);
    const corkAssembly = buildCorkboardAndKeyRack(materials.propKit);
    corkAssembly.position.set(boardPos.x, 1.54, boardPos.z + CELL_SIZE * 0.5 - 0.035);
    root.add(corkAssembly);

    // Corner weathered steel supply locker at SW (1, 14) — holds Battery #1
    const swCabPos = gridToWorld(1, 14, 0);
    swCabPos.set(swCabPos.x - 0.85, 0, swCabPos.z + 0.85);
    const swCab = new THREE.Group();
    swCab.position.set(swCabPos.x, 0, swCabPos.z);
    const swBody = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.7, 0.64), materials.propKit.darkSteel);
    swBody.position.y = 0.35;
    const swTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.04, 0.68), materials.propKit.chippedSteel);
    swTop.position.y = 0.71;
    swCab.add(swBody, swTop);
    root.add(swCab);
    placePropCollider(swCabPos.x, swCabPos.z, 0.36, 0.36, 'security-sw-cabinet');
  }

  // =========================================================================
  // 3) GENERATOR (cols 15..17, rows 1..3 — Doorway at (14, 2), cell (15, 2) 100% clear)
  // =========================================================================
  {
    const genPos = gridToWorld(17, 2, 0);
    genPos.x += 0.36;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.2, 2.28), materials.hazard);
    plinth.position.set(genPos.x, 0.1, genPos.z);
    plinth.receiveShadow = true;
    root.add(plinth);

    const genAnchor = new THREE.Group();
    genAnchor.position.set(genPos.x, 0.2, genPos.z);
    genAnchor.rotation.y = -Math.PI / 2;
    root.add(genAnchor);
    anchors.dieselGenerator = genAnchor;
    placePropCollider(genPos.x, genPos.z, 0.68, 1.18, 'generator-unit');

    const cautionMat = new THREE.MeshStandardMaterial({
      map: createSignTexture('HIGH VOLTAGE', {
        bg: '#211c0c',
        fg: '#c49b2c',
        border: '#8c6d1b',
        accent: '#785c16',
      }),
      roughness: 0.72,
    });
    const cautionSign = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.38, 1.2), cautionMat);
    cautionSign.position.set(genPos.x + 1.18, 2.22, genPos.z);
    root.add(cautionSign);

    // Detailed recessed wall breaker box on North wall (16, 1) — NOW HOUSES THE 3-SLOT GENERATOR FUSE PANEL!
    const breakerPos = gridToWorld(16, 1, 0);
    const breakerZ = breakerPos.z - CELL_SIZE * 0.5 + 0.12;
    const breakerBox = buildWallBreakerBox(materials.propKit, materials.pipe, makeGlowSprite);
    breakerBox.position.set(breakerPos.x, 1.52, breakerZ);
    root.add(breakerBox);

    // Mount physical 3-Slot Fuse Bays + Red->Green LEDs right on the Generator Breaker Box face
    const fuseSlotLeds = [];
    const fuseSlotSprites = [];
    const fuseSlotMeshes = [];
    const insertedFuseMat = new THREE.MeshStandardMaterial({
      color: 0x7ce3ff,
      emissive: 0x26b48a,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    const slotXs = [-0.22, 0, 0.22];
    for (let i = 0; i < 3; i++) {
      const sx = slotXs[i];
      const bay = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.3, 0.04), materials.propKit.darkRubber);
      bay.position.set(sx, -0.14, 0.16);
      const clipT = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.03, 0.05), materials.propKit.tarnishedBrass);
      clipT.position.set(sx, -0.02, 0.175);
      const clipB = clipT.clone();
      clipB.position.y = -0.26;
      breakerBox.add(bay, clipT, clipB);

      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x3a0c0c,
        emissive: 0xd92626,
        emissiveIntensity: 2.0,
        roughness: 0.25,
      });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), ledMat);
      led.position.set(sx, 0.09, 0.165);
      const ledSp = makeGlowSprite(0xff3028, 0.2, 0.52);
      ledSp.position.set(sx, 0.09, 0.19);
      breakerBox.add(led, ledSp);
      fuseSlotLeds.push(ledMat);
      fuseSlotSprites.push(ledSp);

      const fuseUnit = new THREE.Group();
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.17, 8), insertedFuseMat);
      const capT = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 8), materials.propKit.tarnishedBrass);
      capT.position.y = 0.095;
      const capB = capT.clone();
      capB.position.y = -0.095;
      fuseUnit.add(glass, capT, capB);
      fuseUnit.position.set(sx, -0.14, 0.19);
      fuseUnit.visible = false;
      breakerBox.add(fuseUnit);
      fuseSlotMeshes.push(fuseUnit);
    }

    const fusePanelWorldPos = new THREE.Vector3(breakerPos.x, 1.44, breakerZ + 0.2);

    // Physical Fuel Tank Inlet Collar & Fuel Gauge LED on front-west edge of diesel_generator.glb plinth
    const fuelInletGroup = new THREE.Group();
    fuelInletGroup.position.set(genPos.x - 0.62, 0.92, genPos.z + 0.18);
    const inletPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.16, 10), materials.propKit.darkSteel);
    inletPipe.rotation.z = 0.55;
    const inletCap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.032, 10), materials.propKit.rustedRed);
    inletCap.position.set(-0.045, 0.068, 0);
    inletCap.rotation.z = 0.55;
    const fuelGaugeLedMat = new THREE.MeshStandardMaterial({
      color: 0x3b0b0b,
      emissive: 0xd92626,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    });
    const fuelGaugeLed = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), fuelGaugeLedMat);
    fuelGaugeLed.position.set(-0.04, 0.16, 0);
    const fuelGaugeSprite = makeGlowSprite(0xff3028, 0.26, 0.54);
    fuelGaugeSprite.position.set(-0.08, 0.16, 0);
    fuelInletGroup.add(inletPipe, inletCap, fuelGaugeLed, fuelGaugeSprite);
    root.add(fuelInletGroup);
    const fuelInletWorldPos = new THREE.Vector3();
    fuelInletGroup.getWorldPosition(fuelInletWorldPos);

    // Wall-Mounted Physical Generator Start Lever / Switch beside breaker box on North wall (17, 1)
    const startLeverMount = createSolidWallMount({
      openCol: 17,
      openRow: 1,
      wallFace: 'north',
      mountY: 1.44,
      slideAlong: -0.45,
      embed: 0.012,
      label: 'generator-start-lever',
    });
    const startLeverParts = buildGeneratorStartLever(materials.propKit, makeGlowSprite);
    startLeverMount.add(startLeverParts.group);
    const startLeverWorldPos = new THREE.Vector3();
    startLeverMount.getWorldPosition(startLeverWorldPos);

    // Heavy dark rubber TubeGeometry floor power cables with steel floor clamp collars
    root.add(buildFloorPowerCables(materials.propKit, genPos, breakerPos, breakerZ));

    // Generator interactive state machine (STRICT prerequisites: 3/3 Fuses AND Fuel!)
    let leverAnim = 0;
    anchors.generator = {
      baseAnchorX: genPos.x,
      baseAnchorZ: genPos.z,
      fusePanelWorldPos,
      fuelInletWorldPos,
      startLeverWorldPos,
      fusesInstalled: 0,
      maxFuses: 3,
      fueled: false,
      running: false,
      onStarted: null,
      installFuse() {
        if (this.fusesInstalled >= this.maxFuses) return false;
        const idx = this.fusesInstalled;
        fuseSlotMeshes[idx].visible = true;
        fuseSlotLeds[idx].color.setHex(0x164a28);
        fuseSlotLeds[idx].emissive.setHex(0x2ee67a);
        fuseSlotSprites[idx].material.color.setHex(0x2ee67a);
        this.fusesInstalled += 1;
        this.syncReadyLed();
        return true;
      },
      markFueled() {
        if (this.fueled) return false;
        this.fueled = true;
        fuelGaugeLedMat.color.setHex(0x144524);
        fuelGaugeLedMat.emissive.setHex(0x32eb7e);
        fuelGaugeSprite.material.color.setHex(0x32eb7e);
        this.syncReadyLed();
        return true;
      },
      syncReadyLed() {
        if (this.running) return;
        if (this.fusesInstalled >= this.maxFuses && this.fueled) {
          startLeverParts.ledMat.color.setHex(0x3b2c08);
          startLeverParts.ledMat.emissive.setHex(0xf0b22e);
          startLeverParts.ledSprite.material.color.setHex(0xf0b22e);
        }
      },
      canStart() {
        return !this.running && this.fusesInstalled >= this.maxFuses && this.fueled;
      },
      start() {
        if (!this.canStart()) return false;
        this.running = true;
        startLeverParts.ledMat.color.setHex(0x144524);
        startLeverParts.ledMat.emissive.setHex(0x36f088);
        startLeverParts.ledSprite.material.color.setHex(0x36f088);
        if (typeof this.onStarted === 'function') this.onStarted();
        return true;
      },
      update(dt, elapsed) {
        const target = this.running ? 1 : 0;
        leverAnim += (target - leverAnim) * (1 - Math.exp(-9 * dt));
        startLeverParts.leverPivot.rotation.x = -0.58 + leverAnim * 1.16;
        if (this.running) {
          const pulse = 0.72 + 0.28 * Math.sin(elapsed * 8.5);
          startLeverParts.ledMat.emissiveIntensity = 2.4 * pulse;
        }
      },
      reset() {
        this.fusesInstalled = 0;
        this.fueled = false;
        this.running = false;
        leverAnim = 0;
        startLeverParts.leverPivot.rotation.x = -0.58;
        for (let i = 0; i < fuseSlotMeshes.length; i++) {
          fuseSlotMeshes[i].visible = false;
          fuseSlotLeds[i].color.setHex(0x3b0b0b);
          fuseSlotLeds[i].emissive.setHex(0xd92626);
          fuseSlotSprites[i].material.color.setHex(0xff332b);
        }
        fuelGaugeLedMat.color.setHex(0x3b0b0b);
        fuelGaugeLedMat.emissive.setHex(0xd92626);
        fuelGaugeSprite.material.color.setHex(0xff332b);
        startLeverParts.ledMat.color.setHex(0x3b0b0b);
        startLeverParts.ledMat.emissive.setHex(0xd92626);
        startLeverParts.ledMat.emissiveIntensity = 1.9;
        startLeverParts.ledSprite.material.color.setHex(0xff332b);
      },
    };

    // Bolted industrial workbench with lower shelf, pegboard, hanging tools & toolbox — holds Fuse #2
    const benchPos = gridToWorld(16, 3, 0);
    benchPos.z += 0.92;
    const bench = buildIndustrialWorkbench(materials.propKit);
    bench.position.copy(benchPos);
    root.add(bench);
    placePropCollider(benchPos.x, benchPos.z, 0.92, 0.4, 'generator-workbench');

    // Weathered Wall Battery Charger Station mounted flush on GENERATOR South wall beside workbench
    const chargerMount = createSolidWallMount({
      openCol: 17,
      openRow: 3,
      wallFace: 'south',
      mountY: 1.32,
      slideAlong: -0.35,
      embed: 0.012,
      label: 'generator-battery-charger',
    });
    const chargerParts = buildWallBatteryCharger(materials.propKit, makeGlowSprite);
    chargerMount.add(chargerParts.group);
    const chargerWorldPos = new THREE.Vector3();
    chargerMount.getWorldPosition(chargerWorldPos);
    anchors.batteryCharger = {
      worldPos: chargerWorldPos,
      setCharging(isCharging, isFull = false, elapsed = 0) {
        if (isFull) {
          chargerParts.ledMat.color.setHex(0x134224);
          chargerParts.ledMat.emissive.setHex(0x32e078);
          chargerParts.ledMat.emissiveIntensity = 1.8;
          chargerParts.ledSprite.material.color.setHex(0x32e078);
        } else if (isCharging) {
          const pulse = 0.65 + 0.35 * Math.sin(elapsed * 10);
          chargerParts.ledMat.color.setHex(0x134224);
          chargerParts.ledMat.emissive.setHex(0x36f088);
          chargerParts.ledMat.emissiveIntensity = 2.4 * pulse;
          chargerParts.ledSprite.material.color.setHex(0x36f088);
        } else {
          chargerParts.ledMat.color.setHex(0x3b2a08);
          chargerParts.ledMat.emissive.setHex(0xd99220);
          chargerParts.ledMat.emissiveIntensity = 1.6;
          chargerParts.ledSprite.material.color.setHex(0xf0a62e);
        }
      },
    };
  }

  // =========================================================================
  // 4) STORAGE (cols 15..17, rows 12..14 — Doorway at (14, 13), cell (15, 13) 100% clear)
  // =========================================================================
  {
    const shelfN = gridToWorld(16, 12, 0);
    shelfN.z -= 1.12;
    const rackN = buildAngleIronShelfRack(materials.propKit);
    rackN.position.set(shelfN.x, 0, shelfN.z);
    root.add(rackN);
    placePropCollider(shelfN.x, shelfN.z, 1.0, 0.34, 'storage-shelf-north');

    const shelfE = gridToWorld(17, 13, 0);
    shelfE.x += 1.12;
    const rackE = buildAngleIronShelfRack(materials.propKit);
    rackE.position.set(shelfE.x, 0, shelfE.z);
    rackE.rotation.y = Math.PI / 2;
    root.add(rackE);
    placePropCollider(shelfE.x, shelfE.z, 0.34, 1.0, 'storage-shelf-east');

    // Ribbed 55-gallon rusted drums on slatted wooden pallet in SE corner (17, 14)
    const barrelArea = gridToWorld(17, 14, 0);
    const barrelPallet = buildBarrelPalletAssembly(materials.propKit);
    barrelPallet.position.set(barrelArea.x + 0.55, 0, barrelArea.z + 0.55);
    root.add(barrelPallet);
    placePropCollider(barrelArea.x + 0.55, barrelArea.z + 0.55, 0.62, 0.62, 'storage-barrels');

    // Worn plastic mop bucket with wringer & leaning wooden broom near South wall (16, 14)
    const mopPos = gridToWorld(16, 14, 0);
    const mopAssembly = buildMopBucketAndBroom(materials.propKit);
    mopAssembly.position.set(mopPos.x, 0, mopPos.z + 0.95);
    root.add(mopAssembly);

    // Weathered supply box beside north shelf holding Battery #2
    const batCratePos = gridToWorld(16, 12, 0);
    batCratePos.set(batCratePos.x - 1.22, 0, batCratePos.z - 0.95);
    const batCrate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.64, 0.54), materials.propKit.cardboard);
    batCrate.position.set(batCratePos.x, 0.32, batCratePos.z);
    root.add(batCrate);
    placePropCollider(batCratePos.x, batCratePos.z, 0.3, 0.3, 'storage-battery-crate');
  }

  // =========================================================================
  // 5) CORRIDORS, CENTRAL WARD & ELEVATOR LOBBY ANCHORS (ZERO polka-dot decals!)
  // =========================================================================
  {
    // Second medicine_wall_cupboard_hospital.glb flush-embedded on Central Ward pillar (9, 8) facing South into (9, 9)
    const cupWardAnchor = createSolidWallMount({
      openCol: 9,
      openRow: 9,
      wallFace: 'north',
      mountY: 1.5,
      embed: 0.012,
      label: 'cupboard-ward',
    });
    anchors.medicineCupboards.push(cupWardAnchor);

    // Anchor for dirty_and_ripped_wheelchair.glb in main Entry Hall corridor (11, 14) parked askew (>1.8m clearance)
    const wcPos = gridToWorld(11, 14, 0);
    wcPos.set(wcPos.x + 0.45, 0, wcPos.z + 0.55);
    const wcAnchor = new THREE.Group();
    wcAnchor.position.copy(wcPos);
    wcAnchor.rotation.y = 2.48; // Front (+X) faces diagonally NW into the corridor
    root.add(wcAnchor);
    anchors.wheelchair = wcAnchor;
    placePropCollider(wcPos.x, wcPos.z, 0.42, 0.42, 'corridor-wheelchair');

    // All 3 neglected_fire_extinguisher.glb mounts verified against SOLID WALL CELLS at chest reach (Y=1.26m, embedded 12mm into wall):
    // 1) Entry Hall (9, 11) -> solid East wall (10, 11), facing West (-X)
    const fxEntryAnchor = createSolidWallMount({
      openCol: 9,
      openRow: 11,
      wallFace: 'east',
      mountY: 1.26,
      slideAlong: 0.15,
      embed: 0.014,
      label: 'extinguisher-entry-hall',
    });

    // 2) West Corridor (5, 8) -> solid West wall (4, 8), facing East (+X)
    const fxWestAnchor = createSolidWallMount({
      openCol: 5,
      openRow: 8,
      wallFace: 'west',
      mountY: 1.26,
      embed: 0.014,
      label: 'extinguisher-west-corridor',
    });

    // 3) East Corridor (13, 8) -> solid East wall (14, 8), facing West (-X)
    const fxEastAnchor = createSolidWallMount({
      openCol: 13,
      openRow: 8,
      wallFace: 'east',
      mountY: 1.26,
      embed: 0.014,
      label: 'extinguisher-east-corridor',
    });

    anchors.fireExtinguishers.push(fxEntryAnchor, fxWestAnchor, fxEastAnchor);

    // Recessed corridor wall electrical junction boxes with vertical conduit on verified solid walls
    const jboxSpecs = [
      { openCol: 9, openRow: 11, wallFace: 'west', slideAlong: -0.4 },
      { openCol: 5, openRow: 3, wallFace: 'west', slideAlong: 0 },
      { openCol: 13, openRow: 3, wallFace: 'east', slideAlong: 0 },
    ];
    for (const jb of jboxSpecs) {
      const mount = createSolidWallMount({
        openCol: jb.openCol,
        openRow: jb.openRow,
        wallFace: jb.wallFace,
        mountY: 1.56,
        slideAlong: jb.slideAlong,
        embed: 0.01,
        label: 'wall-junction-box',
      });
      mount.add(buildWallJunctionBox(materials.propKit, materials.pipe));
    }

    // Fallen ceiling tiles & small concrete rubble tucked cleanly in corners
    const debrisSpots = [
      { col: 7, row: 14, ox: -0.9, oz: 0.95 },
      { col: 11, row: 5, ox: 0.85, oz: -0.9 },
      { col: 5, row: 5, ox: -0.85, oz: -0.85 },
      { col: 13, row: 9, ox: 0.9, oz: 0.85 },
      { col: 7, row: 1, ox: -0.85, oz: -0.85 },
    ];
    const tileSlabGeo = new THREE.BoxGeometry(0.62, 0.03, 0.58);
    const rubbleGeo = new THREE.DodecahedronGeometry(0.085, 0);

    for (const spot of debrisSpots) {
      const p = gridToWorld(spot.col, spot.row, 0);
      const tile1 = new THREE.Mesh(tileSlabGeo, materials.ceiling);
      tile1.position.set(p.x + spot.ox, 0.018, p.z + spot.oz);
      tile1.rotation.y = 0.45;
      const tile2 = new THREE.Mesh(tileSlabGeo, materials.ceiling);
      tile2.position.set(p.x + spot.ox + 0.18, 0.048, p.z + spot.oz - 0.12);
      tile2.rotation.set(0.08, -0.35, 0.06);
      const chunk = new THREE.Mesh(rubbleGeo, materials.wall);
      chunk.position.set(p.x + spot.ox - 0.25, 0.06, p.z + spot.oz + 0.14);
      root.add(tile1, tile2, chunk);
    }

    // Tactile Wall-Mounted Entry Hall Ops Briefing Clipboard / Notice Board on solid West wall (8, 13)
    const briefingMount = createSolidWallMount({
      openCol: 9,
      openRow: 13,
      wallFace: 'west',
      mountY: 1.44,
      slideAlong: 0.1,
      embed: 0.012,
      label: 'entry-briefing-board',
    });
    const boardGroup = new THREE.Group();
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.62, 0.036), materials.propKit.darkSteel);
    boardFrame.position.z = 0.018;
    const boardBacking = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.54, 0.016), materials.propKit.cork);
    boardBacking.position.z = 0.034;
    const boardTitleTex = createSignTexture('OPS BRIEFING [E]', {
      bg: '#16201c',
      fg: '#dfeee5',
      border: '#5a786b',
      accent: '#274236',
    });
    const boardHeader = new THREE.Mesh(
      new THREE.PlaneGeometry(0.74, 0.16),
      new THREE.MeshStandardMaterial({ map: boardTitleTex, roughness: 0.68, metalness: 0.12 })
    );
    boardHeader.position.set(0, 0.17, 0.045);
    const sheetL = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.3), materials.propKit.agedPaper);
    sheetL.position.set(-0.18, -0.07, 0.044);
    sheetL.rotation.z = 0.04;
    const sheetR = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.3), materials.propKit.agedPaper);
    sheetR.position.set(0.17, -0.08, 0.044);
    sheetR.rotation.z = -0.05;
    const clipBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.032, 0.018), materials.propKit.wornChrome);
    clipBar.position.set(-0.18, 0.075, 0.05);
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a08,
      emissive: 0xe6a832,
      emissiveIntensity: 1.55,
      roughness: 0.25,
    });
    const ledBulb = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), ledMat);
    ledBulb.position.set(0.35, 0.24, 0.046);
    const ledSprite = makeGlowSprite(0xf0b23a, 0.28, 0.42);
    ledSprite.position.set(0.35, 0.24, 0.07);
    boardGroup.add(boardFrame, boardBacking, boardHeader, sheetL, sheetR, clipBar, ledBulb, ledSprite);
    boardGroup.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    briefingMount.add(boardGroup);
    const briefingWorldPos = new THREE.Vector3();
    briefingMount.getWorldPosition(briefingWorldPos);
    anchors.briefingBoard = { worldPos: briefingWorldPos };

    // Painted Directional Corridor Signs
    const dirSignSpecs = [
      { text: '← SECURITY   ELEVATOR ↑', col: 8, row: 11, face: 'south' },
      { text: '← EXAM 01   ELEVATOR ↑', col: 4, row: 4, face: 'south' },
      { text: 'GENERATOR →', col: 14, row: 4, face: 'south' },
      { text: 'STORAGE →', col: 14, row: 11, face: 'north' },
      { text: 'ELEVATOR →', col: 4, row: 1, face: 'east' },
    ];

    const signGeo = new THREE.BoxGeometry(1.28, 0.3, 0.03);
    for (const s of dirSignSpecs) {
      const mat = new THREE.MeshStandardMaterial({
        map: createSignTexture(s.text, { bg: '#19211d', fg: '#cfd9d2', accent: '#273830' }),
        roughness: 0.72,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(signGeo, mat);
      const p = gridToWorld(s.col, s.row, 1.98);
      if (s.face === 'south') {
        mesh.position.set(p.x, 1.98, p.z + CELL_SIZE * 0.5 + 0.03);
        mesh.rotation.y = 0;
      } else if (s.face === 'north') {
        mesh.position.set(p.x, 1.98, p.z - CELL_SIZE * 0.5 - 0.03);
        mesh.rotation.y = Math.PI;
      } else if (s.face === 'east') {
        mesh.position.set(p.x + CELL_SIZE * 0.5 + 0.03, 1.98, p.z);
        mesh.rotation.y = Math.PI / 2;
      }
      root.add(mesh);
    }
  }

  return {
    anchors,
    batteryCharger: anchors.batteryCharger,
    generator: anchors.generator,
    briefingBoard: anchors.briefingBoard,
  };
}

/**
 * Loads all 9 real GLBs ONCE via props.js and mounts normalized, properly oriented
 * clones into every doorway, elevator shaft, room, and corridor anchor.
 */
async function mountAllRealGLBProps(doors, elevator, anchors, materials, makeGlowSprite, onAssetLoaded = null) {
  const templates = await preloadAllProps(onAssetLoaded);

  // 1) hospital_door.glb -> cloned across all 5 interactive hinged doorways
  if (templates.hospitalDoor) {
    for (const door of doors) {
      door.attachGLBDoor(templates.hospitalDoor);
    }
  }

  // 2) elevator.glb -> recessed walk-in Exit Elevator with 4 animated sliding doors
  if (templates.elevator) {
    elevator.attachGLBElevator(templates.elevator);
  }

  // 3) neglected_fire_extinguisher.glb -> mounted flush-embedded on verified solid corridor walls (bottom ~0.88m, center 1.26m)
  if (templates.fireExtinguisher) {
    for (const anchor of anchors.fireExtinguishers) {
      const { group } = createNormalizedProp(templates.fireExtinguisher, {
        targetHeight: 0.76,
        align: 'wall-back-z',
        castShadow: false,
        receiveShadow: true,
        colorMultiplyHex: 0x9c9e98,
        minRoughness: 0.62,
        envMapIntensity: 0.44,
        cloneMaterials: true,
      });
      anchor.add(group);
    }
  }

  // 4) dirty_and_ripped_wheelchair.glb -> grounded flush on Y=0 in Entry Hall corridor
  if (templates.wheelchair && anchors.wheelchair) {
    const { group } = createNormalizedProp(templates.wheelchair, {
      targetHeight: 0.95,
      align: 'floor',
      castShadow: false,
      receiveShadow: true,
      envMapIntensity: 0.52,
    });
    anchors.wheelchair.add(group);
  }

  // 5) post_apocalyptic_examination_table.glb -> grounded flush on Y=0 in EXAM 01 (~2.02m long)
  if (templates.examTable && anchors.examTable) {
    const { group } = createNormalizedProp(templates.examTable, {
      targetLengthZ: 2.02,
      align: 'floor',
      castShadow: false,
      receiveShadow: true,
      envMapIntensity: 0.52,
    });
    anchors.examTable.add(group);
  }

  // 6) medicine_wall_cupboard_hospital.glb -> wall-mounted in EXAM 01 & CENTRAL WARD with strong grunge pass
  if (templates.medicineCupboard) {
    for (const anchor of anchors.medicineCupboards) {
      const { group } = createNormalizedProp(templates.medicineCupboard, {
        targetHeight: 0.72,
        align: 'wall-back-z',
        castShadow: false,
        receiveShadow: true,
        // Strong grunge pass so even direct close-range flashlight beam stays dingy & aged
        colorMultiplyHex: 0x565952,
        minRoughness: 0.86,
        envMapIntensity: 0.25,
        cloneMaterials: true,
      });
      anchor.add(group);
    }
  }

  // 7) crt_monitor.glb -> grounded on SECURITY desk + subtle phosphor glow inset on front screen (+X)
  if (templates.crtMonitor && anchors.crtMonitor) {
    const { group, size } = createNormalizedProp(templates.crtMonitor, {
      targetHeight: 0.45,
      align: 'floor',
      castShadow: false,
      receiveShadow: true,
      envMapIntensity: 0.55,
    });
    anchors.crtMonitor.add(group);

    // Subtle dim phosphor glow plane inset cleanly against the +X screen glass
    const screenGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.z * 0.62, size.y * 0.52),
      materials.crtGlow
    );
    screenGlow.rotation.y = Math.PI / 2;
    screenGlow.position.set(size.x * 0.46, size.y * 0.56, 0);
    const halo = makeGlowSprite(0x4bc4a4, 0.52, 0.22);
    halo.position.set(size.x * 0.58, size.y * 0.56, 0);
    anchors.crtMonitor.add(screenGlow, halo);
  }

  // 8) old_filing_cabinet.glb -> 2 cabinets flush against SECURITY North wall (correcting baked 13.3 deg yaw!)
  if (templates.filingCabinet) {
    for (const anchor of anchors.filingCabinets) {
      const { group } = createNormalizedProp(templates.filingCabinet, {
        targetHeight: 1.35,
        align: 'floor',
        preRotationY: 0.232, // cancels Sketchfab baked yaw so drawer fronts face exact +Z
        castShadow: false,
        receiveShadow: true,
        envMapIntensity: 0.58,
      });
      anchor.add(group);
    }
  }

  // 9) diesel_generator.glb -> seated on hazard plinth inside GENERATOR with weathered grime tone
  if (templates.dieselGenerator && anchors.dieselGenerator) {
    const { group } = createNormalizedProp(templates.dieselGenerator, {
      targetHeight: 1.48,
      align: 'floor',
      castShadow: false,
      receiveShadow: true,
      colorMultiplyHex: 0x82867e,
      minRoughness: 0.68,
      envMapIntensity: 0.45,
      cloneMaterials: true,
    });
    anchors.dieselGenerator.add(group);
  }

  return Object.fromEntries(
    Object.entries(templates).map(([k, v]) => [k, Boolean(v)])
  );
}

/**
 * Builds 3 Fuse pickups, 2 Keys (Generator Key in SECURITY, Storage Key in EXAM 01),
 * and 3 Spare Battery pickups (emissive meshes + additive glow sprites, zero extra PointLights).
 */
function buildPickups(root, materials, makeGlowSprite) {
  const pickups = [];

  const examCartPos = gridToWorld(2, 1, 0);
  examCartPos.z -= 0.95;

  const genBenchPos = gridToWorld(16, 3, 0);
  genBenchPos.z += 0.92;

  const wardStandPos = gridToWorld(8, 8, 0);
  wardStandPos.x += 0.72;

  const secDeskPos = gridToWorld(1, 13, 0);
  secDeskPos.x -= 0.2;

  const examTrayPos = gridToWorld(1, 3, 0);
  examTrayPos.set(examTrayPos.x + 0.15, 0, examTrayPos.z + 0.85);

  const secSwCabPos = gridToWorld(1, 14, 0);
  secSwCabPos.set(secSwCabPos.x - 0.85, 0, secSwCabPos.z + 0.85);

  const storBatCratePos = gridToWorld(16, 12, 0);
  storBatCratePos.set(storBatCratePos.x - 1.22, 0, storBatCratePos.z - 0.95);

  const westCorridorBatPos = gridToWorld(1, 5, 0);
  westCorridorBatPos.set(westCorridorBatPos.x - 0.88, 0, westCorridorBatPos.z - 0.85);

  const entryBatPos = gridToWorld(7, 14, 0);
  entryBatPos.set(entryBatPos.x - 0.72, 0, entryBatPos.z + 0.82);

  // Additional coordinates for EMP Flares (3 pickups) & Glass Bottles (5 pickups)
  const examFlarePos = gridToWorld(2, 1, 0);
  examFlarePos.set(examFlarePos.x + 0.28, 0, examFlarePos.z - 0.92);

  const genFlarePos = gridToWorld(16, 3, 0);
  genFlarePos.set(genFlarePos.x - 0.52, 0, genFlarePos.z + 0.92);

  const storFlarePos = gridToWorld(16, 12, 0);
  storFlarePos.set(storFlarePos.x + 0.05, 0, storFlarePos.z - 0.96);

  const entryBottlePos = gridToWorld(9, 12, 0);
  entryBottlePos.set(entryBottlePos.x - 1.15, 0, entryBottlePos.z + 0.55);

  const secBottlePos = gridToWorld(1, 13, 0);
  secBottlePos.set(secBottlePos.x + 0.05, 0, secBottlePos.z + 0.65);

  const examBottlePos = gridToWorld(1, 3, 0);
  examBottlePos.set(examBottlePos.x - 0.3, 0, examBottlePos.z + 0.85);

  const wardBottlePos = gridToWorld(10, 8, 0);
  wardBottlePos.set(wardBottlePos.x - 0.72, 0, wardBottlePos.z + 0.45);

  const storBottlePos = gridToWorld(17, 14, 0);
  storBottlePos.set(storBottlePos.x - 0.25, 0, storBottlePos.z + 0.75);

  // Mandatory 20L Red Gasoline Fuel Can prominently seated inside locked STORAGE (unlocked via Storage Key!)
  const fuelCanPos = gridToWorld(16, 13, 0);
  fuelCanPos.set(fuelCanPos.x + 0.2, 0, fuelCanPos.z + 0.35);

  const standGeo = new THREE.BoxGeometry(0.46, 0.66, 0.46);
  const wardStand = new THREE.Mesh(standGeo, materials.propKit.chippedSteel);
  wardStand.position.set(wardStandPos.x, 0.33, wardStandPos.z);
  const westStand = new THREE.Mesh(standGeo, materials.propKit.chippedSteel);
  westStand.position.set(westCorridorBatPos.x, 0.33, westCorridorBatPos.z);
  const entryStand = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.42), materials.propKit.cardboard);
  entryStand.position.set(entryBatPos.x, 0.27, entryBatPos.z);
  root.add(wardStand, westStand, entryStand);

  const specs = [
    // 3 Required Fuses (EXAM 01, GENERATOR, CENTRAL WARD)
    { id: 'fuse-exam', type: 'fuse', label: 'Industrial Fuse', x: examCartPos.x - 0.16, y: 0.94, z: examCartPos.z },
    { id: 'fuse-generator', type: 'fuse', label: 'Industrial Fuse', x: genBenchPos.x + 0.28, y: 1.04, z: genBenchPos.z },
    { id: 'fuse-ward', type: 'fuse', label: 'Industrial Fuse', x: wardStandPos.x, y: 0.86, z: wardStandPos.z },

    // Mandatory Fuel Can inside locked STORAGE (makes Storage Key essential to escape!)
    { id: 'fuel-storage', type: 'fuel', label: 'Fuel Can (Gasoline)', x: fuelCanPos.x, y: 0.04, z: fuelCanPos.z, staticGround: true },

    // 2 Mandatory Keys (zero unused keys: Storage Key -> STORAGE Fuel Can, Generator Key -> GENERATOR)
    {
      id: 'key-generator',
      type: 'key',
      keyId: 'generator_key',
      keyShortName: 'GEN',
      label: 'Generator Key',
      x: secDeskPos.x + 0.1,
      y: 0.94,
      z: secDeskPos.z + 0.08,
    },
    {
      id: 'key-storage',
      type: 'key',
      keyId: 'storage_key',
      keyShortName: 'STR',
      label: 'Storage Key',
      x: examTrayPos.x + 0.1,
      y: 0.96,
      z: examTrayPos.z,
    },

    // 4 Carryable Spare Batteries (NIGHTMARE hides battery-entry; RECRUIT adds battery-recruit-extra!)
    { id: 'battery-entry', type: 'battery', label: 'Spare Battery', x: entryBatPos.x, y: 0.72, z: entryBatPos.z, nightmareRemoved: true },
    { id: 'battery-security', type: 'battery', label: 'Spare Battery', x: secSwCabPos.x, y: 0.88, z: secSwCabPos.z },
    { id: 'battery-storage', type: 'battery', label: 'Spare Battery', x: storBatCratePos.x, y: 0.8, z: storBatCratePos.z },
    { id: 'battery-corridor', type: 'battery', label: 'Spare Battery', x: westCorridorBatPos.x, y: 0.82, z: westCorridorBatPos.z },
    {
      id: 'battery-recruit-extra',
      type: 'battery',
      label: 'Spare Battery',
      x: gridToWorld(10, 14, 0).x + 0.45,
      y: 0.16,
      z: gridToWorld(10, 14, 0).z + 0.85,
      recruitOnly: true,
    },

    // 3 EMP Flare Pickups (+1 RECRUIT bonus; NIGHTMARE hides emp-storage)
    { id: 'emp-exam', type: 'emp_flare', label: 'EMP Flare', x: examFlarePos.x, y: 0.92, z: examFlarePos.z },
    { id: 'emp-generator', type: 'emp_flare', label: 'EMP Flare', x: genFlarePos.x, y: 0.98, z: genFlarePos.z },
    { id: 'emp-storage', type: 'emp_flare', label: 'EMP Flare', x: storFlarePos.x, y: 0.99, z: storFlarePos.z, nightmareRemoved: true },
    {
      id: 'emp-recruit-extra',
      type: 'emp_flare',
      label: 'EMP Flare',
      x: gridToWorld(2, 14, 0).x,
      y: 0.16,
      z: gridToWorld(2, 14, 0).z + 0.75,
      recruitOnly: true,
    },

    // 5 Heavy Glass Decoy Bottle Pickups (Slot 3)
    { id: 'bottle-entry', type: 'bottle', label: 'Glass Bottle', x: entryBottlePos.x, y: 0.16, z: entryBottlePos.z },
    { id: 'bottle-security', type: 'bottle', label: 'Glass Bottle', x: secBottlePos.x, y: 0.94, z: secBottlePos.z },
    { id: 'bottle-exam', type: 'bottle', label: 'Glass Bottle', x: examBottlePos.x, y: 0.96, z: examBottlePos.z },
    { id: 'bottle-ward', type: 'bottle', label: 'Glass Bottle', x: wardBottlePos.x, y: 0.16, z: wardBottlePos.z },
    { id: 'bottle-storage', type: 'bottle', label: 'Glass Bottle', x: storBottlePos.x, y: 0.16, z: storBottlePos.z },
  ];

  specs.forEach((spec, idx) => {
    let mesh;
    let spriteColor;
    let spriteScale;
    let spriteOpacity;

    if (spec.type === 'fuel') {
      mesh = buildFuelCanMesh(materials.propKit);
      mesh.rotation.y = -0.45;
      spriteColor = 0xe85a3a;
      spriteScale = 0.56;
      spriteOpacity = 0.42;
    } else if (spec.type === 'emp_flare') {
      mesh = createEmpFlareMesh(materials.propKit);
      mesh.rotation.z = 0.25;
      spriteColor = 0x5ad8ff;
      spriteScale = 0.42;
      spriteOpacity = 0.42;
    } else if (spec.type === 'bottle') {
      mesh = createBottleMesh(materials.propKit);
      spriteColor = 0x7cb091;
      spriteScale = 0.34;
      spriteOpacity = 0.26;
    } else {
      mesh = buildDetailedPickupMesh(spec, materials.propKit);
      if (spec.type === 'fuse') {
        spriteColor = 0x3ec8f5;
        spriteScale = 0.52;
        spriteOpacity = 0.42;
      } else if (spec.type === 'key') {
        spriteColor = spec.keyId === 'generator_key' ? 0xf0be54 : 0x52cca2;
        spriteScale = 0.42;
        spriteOpacity = 0.45;
      } else {
        spriteColor = 0xe89b2a;
        spriteScale = 0.44;
        spriteOpacity = 0.38;
      }
    }

    mesh.position.set(spec.x, spec.y, spec.z);
    root.add(mesh);

    const sprite = makeGlowSprite(spriteColor, spriteScale, spriteOpacity);
    sprite.position.set(spec.x, spec.y + (spec.type === 'fuel' ? 0.34 : 0.04), spec.z);
    root.add(sprite);

    pickups.push({
      id: spec.id,
      type: spec.type,
      keyId: spec.keyId || null,
      keyShortName: spec.keyShortName || null,
      label: spec.label,
      position: new THREE.Vector3(spec.x, spec.y + (spec.type === 'fuel' ? 0.25 : 0), spec.z),
      baseY: spec.y,
      staticGround: Boolean(spec.staticGround),
      mesh,
      sprite,
      baseSpriteOpacity: spriteOpacity,
      phase: idx * 1.15,
      recruitOnly: Boolean(spec.recruitOnly),
      nightmareRemoved: Boolean(spec.nightmareRemoved),
      difficultyDisabled: false,
      collected: false,
      collect() {
        if (this.collected) return;
        this.collected = true;
        this.mesh.visible = false;
        this.sprite.visible = false;
      },
      setDifficultyDisabled(flag) {
        this.difficultyDisabled = Boolean(flag);
        if (this.difficultyDisabled) {
          this.collected = true;
          this.mesh.visible = false;
          this.sprite.visible = false;
        }
      },
      reset() {
        this.collected = this.difficultyDisabled;
        this.mesh.visible = !this.difficultyDisabled;
        this.sprite.visible = !this.difficultyDisabled;
        this.mesh.position.y = this.baseY;
      },
    });
  });

  return pickups;
}
