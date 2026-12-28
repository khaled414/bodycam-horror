import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const BASE_URL = import.meta.env.BASE_URL || './';

// Single-fetch cache: each .glb is fetched & parsed strictly ONCE
const glbCache = new Map();

export const PROP_PATHS = {
  crtMonitor: `${BASE_URL}models/props/crt_monitor.glb`,
  dieselGenerator: `${BASE_URL}models/props/diesel_generator.glb`,
  wheelchair: `${BASE_URL}models/props/dirty_and_ripped_wheelchair.glb`,
  elevator: `${BASE_URL}models/props/elevator.glb`,
  hospitalDoor: `${BASE_URL}models/props/hospital_door.glb`,
  medicineCupboard: `${BASE_URL}models/props/medicine_wall_cupboard_hospital.glb`,
  fireExtinguisher: `${BASE_URL}models/props/neglected_fire_extinguisher.glb`,
  filingCabinet: `${BASE_URL}models/props/old_filing_cabinet.glb`,
  examTable: `${BASE_URL}models/props/post_apocalyptic_examination_table.glb`,
};

/**
 * Loads a GLB file once and caches its parsed glTF scene.
 * Subsequent calls share the exact same geometries & textures.
 */
export function loadGLBOnce(url) {
  if (!glbCache.has(url)) {
    const promise = loader
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        return gltf.scene;
      })
      .catch((err) => {
        console.warn(`[Props] Failed to load GLB "${url}":`, err);
        return null;
      });
    glbCache.set(url, promise);
  }
  return glbCache.get(url);
}

/**
 * Traverses a model clone to configure shadow flags and realistic PBR environment response.
 */
export function tunePropMaterials(
  root,
  {
    castShadow = false,
    receiveShadow = true,
    envMapIntensity = 0.52,
    colorMultiplyHex = null,
    minRoughness = null,
    cloneMaterials = false,
  } = {}
) {
  const tintColor = colorMultiplyHex !== null ? new THREE.Color(colorMultiplyHex) : null;
  const processed = new Set();

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = castShadow;
    obj.receiveShadow = receiveShadow;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      const mat = cloneMaterials ? m.clone() : m;
      if (processed.has(mat)) return mat;
      processed.add(mat);

      if ('envMapIntensity' in mat) {
        mat.envMapIntensity = envMapIntensity;
      }
      if (tintColor && mat.color) {
        mat.color.multiply(tintColor);
      }
      if (minRoughness !== null && typeof mat.roughness === 'number') {
        mat.roughness = Math.max(mat.roughness, minRoughness);
      }
      mat.needsUpdate = true;
      return mat;
    });

    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });
}

/**
 * Wraps a cloned GLB inside a normalized pivot group:
 * - Uniformly scales to targetHeight (or targetLengthZ)
 * - Aligns bottom cleanly to Y=0 ('floor') or flushes rear face to Z=0 ('wall-back-z')
 */
export function createNormalizedProp(
  template,
  {
    targetHeight = null,
    targetLengthZ = null,
    align = 'floor',
    preRotationY = 0,
    castShadow = false,
    receiveShadow = true,
    envMapIntensity = 0.52,
    colorMultiplyHex = null,
    minRoughness = null,
    cloneMaterials = false,
  } = {}
) {
  const clone = template.clone(true);

  const preGroup = new THREE.Group();
  if (preRotationY !== 0) {
    clone.rotation.y = preRotationY;
  }
  preGroup.add(clone);
  preGroup.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(preGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  let scale = 1;
  if (targetHeight !== null && size.y > 1e-5) {
    scale = targetHeight / size.y;
  } else if (targetLengthZ !== null && size.z > 1e-5) {
    scale = targetLengthZ / size.z;
  }

  preGroup.scale.setScalar(scale);
  preGroup.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(preGroup);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  if (align === 'floor') {
    preGroup.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
  } else if (align === 'wall-back-z') {
    preGroup.position.set(-scaledCenter.x, -scaledCenter.y, -scaledBox.min.z);
  } else {
    preGroup.position.set(-scaledCenter.x, -scaledCenter.y, -scaledCenter.z);
  }

  const wrapper = new THREE.Group();
  wrapper.add(preGroup);

  tunePropMaterials(wrapper, {
    castShadow,
    receiveShadow,
    envMapIntensity,
    colorMultiplyHex,
    minRoughness,
    cloneMaterials,
  });

  const finalSize = new THREE.Vector3();
  wrapper.updateMatrixWorld(true);
  new THREE.Box3().setFromObject(wrapper).getSize(finalSize);

  return { group: wrapper, size: finalSize };
}

// Cached split BufferGeometries for hospital_door.glb (computed strictly ONCE and shared across all 5 doors)
let cachedSplitDoorParts = null;

/**
 * Splits a BufferGeometry cleanly by triangle centroid along local Z relative to splitZ (0),
 * remapping indices so vertices are only referenced by their side (zero floating triangles!).
 */
function splitGeometryByCentroidZ(geo, splitZ = 0) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  const negIndices = [];
  const posIndices = [];

  if (idx) {
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      if (cz < splitZ) {
        negIndices.push(a, b, c);
      } else {
        posIndices.push(a, b, c);
      }
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      if (cz < splitZ) {
        negIndices.push(i, i + 1, i + 2);
      } else {
        posIndices.push(i, i + 1, i + 2);
      }
    }
  }

  function buildSide(triIndices) {
    if (triIndices.length === 0) return null;
    const g = geo.clone();
    g.setIndex(triIndices);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  return {
    negGeo: buildSide(negIndices),
    posGeo: buildSide(posIndices),
  };
}

/**
 * Extracts and caches the static frame + cleanly split -Z and +Z leaf meshes from hospital_door.glb.
 * Inspected hospital_door.glb exact bounds (in meters after RootNode 0.01 scale):
 * - door_Frame: static outer jambs/header (Z in [-0.996, +1.053], Y in [0, 2.386])
 * - door1_doors_0: 296 negZ tris [-0.984..-0.005] + 2633 posZ tris [+0.005..+0.984] (0 straddle!)
 * - door2_doors_0: 2335 negZ tris [-0.984..-0.005] (0 straddle!)
 * - DoorHandle_MetalParts: 2240 negZ tris + 2240 posZ tris (0 straddle!)
 * - Metal_parts (overhead closer bars): 2106 negZ tris + 2106 posZ tris -> split onto leaves so zero bars float in open doorway!
 */
function getSplitHospitalDoorParts(template) {
  if (cachedSplitDoorParts) return cachedSplitDoorParts;

  template.updateMatrixWorld(true);
  const frameItems = [];
  const negLeafItems = [];
  const posLeafItems = [];

  template.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const name = obj.name;

    // Bake world transform of each sub-mesh directly into a shared clone geometry once
    const bakedGeo = obj.geometry.clone();
    bakedGeo.applyMatrix4(obj.matrixWorld);
    bakedGeo.computeBoundingBox();
    const mat = obj.material;

    if (name.includes('door_Frame')) {
      frameItems.push({ geo: bakedGeo, mat, castShadow: false });
    } else if (name.includes('door2')) {
      negLeafItems.push({ geo: bakedGeo, mat, castShadow: true });
    } else if (name.includes('door1') || name.includes('DoorHandle') || name.includes('Metal_parts')) {
      // Only main door leaf slabs cast shadows (cuts ~53K high-poly knob/closer shadow triangles across 5 doors!)
      const isLeafPanel = name.includes('door1');
      const { negGeo, posGeo } = splitGeometryByCentroidZ(bakedGeo, 0);
      bakedGeo.dispose();
      if (negGeo) negLeafItems.push({ geo: negGeo, mat, castShadow: isLeafPanel });
      if (posGeo) posLeafItems.push({ geo: posGeo, mat, castShadow: isLeafPanel });
    }
  });

  cachedSplitDoorParts = { frameItems, negLeafItems, posLeafItems };
  return cachedSplitDoorParts;
}

/**
 * Builds a proper CENTER-PARTING double-leaf hospital door from hospital_door.glb:
 * - frameHolder stays static in the concrete doorway opening.
 * - negLeafHolder pivots on the outer -Z jamb edge (rawHingeNegZ = -0.984m).
 * - posLeafHolder pivots on the outer +Z jamb edge (rawHingePosZ = +0.984m).
 * Both handles and overhead closer hardware are split cleanly onto their own leaves!
 */
export function buildHospitalDoorAssembly(template, { openingW, doorH, axis }) {
  const parts = getSplitHospitalDoorParts(template);

  const rawW = 2.049;
  const rawH = 2.386;
  const scaleY = doorH / rawH;
  const scaleW = openingW / rawW;

  const rawCenterZ = 0.0285;
  const rawHingeNegZ = -0.984;
  const rawHingePosZ = 0.984;

  function makePartGroup(items, zShiftMeters, envIntensity) {
    const inner = new THREE.Group();
    for (const item of items) {
      const m = new THREE.Mesh(item.geo, item.mat);
      m.castShadow = Boolean(item.castShadow);
      m.receiveShadow = true;
      if (item.mat && 'envMapIntensity' in item.mat) {
        item.mat.envMapIntensity = envIntensity;
      }
      inner.add(m);
    }
    inner.scale.set(1.0, scaleY, scaleW);
    inner.position.set(0, 0, zShiftMeters * scaleW);

    const outer = new THREE.Group();
    outer.add(inner);
    if (axis === 'x') {
      // Maps model +Z to world +X
      outer.rotation.y = Math.PI / 2;
    }
    return outer;
  }

  const frameHolder = makePartGroup(parts.frameItems, -rawCenterZ, 0.55);
  const negLeafHolder = makePartGroup(parts.negLeafItems, -rawHingeNegZ, 0.6);
  const posLeafHolder = makePartGroup(parts.posLeafItems, -rawHingePosZ, 0.6);

  return {
    frameHolder,
    negLeafHolder,
    posLeafHolder,
    negPivotOffset: (rawHingeNegZ - rawCenterZ) * scaleW,
    posPivotOffset: (rawHingePosZ - rawCenterZ) * scaleW,
  };
}

/**
 * Configures elevator.glb for the recessed Exit Elevator shaft at (9, 0):
 * removes studio backdrop Wall_2_7 & Plane_16_42 and animates all 4 sliding doors.
 */
export function buildElevatorAssembly(template) {
  const clone = template.clone(true);

  const doorNodes = { leftOut: null, rightOut: null, leftIn: null, rightIn: null };
  let emissionMat = null;

  const studioNodes = [];
  clone.traverse((obj) => {
    if (obj.name === 'Wall_2_7' || obj.name === 'Plane_16_42') {
      studioNodes.push(obj);
      return;
    }
    if (obj.name === 'LeftOutsideDoor_0_3') doorNodes.leftOut = obj;
    else if (obj.name === 'RightOutsideDoor_1_5') doorNodes.rightOut = obj;
    else if (obj.name === 'LeftInteriorDoor_8_26') doorNodes.leftIn = obj;
    else if (obj.name === 'RightInteriorDoor_10_31') doorNodes.rightIn = obj;
  });
  studioNodes.forEach((o) => o.removeFromParent());

  clone.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    obj.castShadow = false;
    obj.receiveShadow = true;

    const mat = obj.material;
    if (!mat) return;
    if (mat.name === 'Emission') {
      if (!emissionMat) {
        emissionMat = mat.clone();
        emissionMat.color.setHex(0x281010);
        emissionMat.emissive = new THREE.Color(0x661212);
        emissionMat.emissiveIntensity = 0.55;
      }
      obj.material = emissionMat;
    } else if ('envMapIntensity' in mat) {
      mat.envMapIntensity = mat.name === 'Mirror' ? 1.0 : 0.62;
    }
  });

  const baseZ = {
    leftOut: doorNodes.leftOut ? doorNodes.leftOut.position.z : 0,
    rightOut: doorNodes.rightOut ? doorNodes.rightOut.position.z : 0,
    leftIn: doorNodes.leftIn ? doorNodes.leftIn.position.z : 0,
    rightIn: doorNodes.rightIn ? doorNodes.rightIn.position.z : 0,
  };

  const SCALE = 0.78;
  const root = new THREE.Group();
  clone.scale.setScalar(SCALE);
  clone.rotation.y = -Math.PI / 2;
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const center = new THREE.Vector3();
  box.getCenter(center);
  clone.position.set(-center.x, -box.min.y, -box.max.z + 0.08);
  root.add(clone);

  return {
    root,
    hasSeparateDoors: Boolean(doorNodes.leftOut && doorNodes.rightOut),
    setOpenProgress(t) {
      const slideOut = t * 0.78;
      const slideIn = t * 0.92;
      if (doorNodes.leftOut) doorNodes.leftOut.position.z = baseZ.leftOut + slideOut;
      if (doorNodes.rightOut) doorNodes.rightOut.position.z = baseZ.rightOut - slideOut;
      if (doorNodes.leftIn) doorNodes.leftIn.position.z = baseZ.leftIn + slideIn;
      if (doorNodes.rightIn) doorNodes.rightIn.position.z = baseZ.rightIn - slideIn;
    },
    setPowered(unlocked) {
      if (!emissionMat) return;
      if (unlocked) {
        emissionMat.color.setHex(0x9ed8bc);
        emissionMat.emissive.setHex(0x4ac98c);
        emissionMat.emissiveIntensity = 1.45;
      } else {
        emissionMat.color.setHex(0x281010);
        emissionMat.emissive.setHex(0x661212);
        emissionMat.emissiveIntensity = 0.55;
      }
    },
  };
}

/**
 * Preloads all 9 real GLB props in parallel (each fetched strictly once).
 * Optional onItemLoaded(key) callback feeds the Phase 4 asset loading progress bar.
 */
export function preloadAllProps(onItemLoaded = null) {
  const entries = Object.entries(PROP_PATHS);
  return Promise.all(
    entries.map(async ([key, url]) => {
      const scene = await loadGLBOnce(url);
      if (typeof onItemLoaded === 'function') onItemLoaded(key);
      return [key, scene];
    })
  ).then((pairs) => Object.fromEntries(pairs));
}

// ============================================================================
// WEATHERED PROCEDURAL PBR TEXTURES & MULTI-PART PROP ASSEMBLIES
// Built to visually match the grunge, roughness & realism of the 9 real GLBs.
// All decorative meshes strictly keep castShadow = false, receiveShadow = true.
// ============================================================================

function hash2D(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep01(t) {
  return t * t * (3 - 2 * t);
}

function fbm2D(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const x = u * p;
    const y = v * p;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smoothstep01(x - x0);
    const fy = smoothstep01(y - y0);
    const ix0 = ((x0 % p) + p) % p;
    const iy0 = ((y0 % p) + p) % p;
    const ix1 = (ix0 + 1) % p;
    const iy1 = (iy0 + 1) % p;
    const s = seed + o * 101;
    const v00 = hash2D(ix0, iy0, s);
    const v10 = hash2D(ix1, iy0, s);
    const v01 = hash2D(ix0, iy1, s);
    const v11 = hash2D(ix1, iy1, s);
    sum += amp * (v00 + (v10 - v00) * fx + ((v01 + (v11 - v01) * fx) - (v00 + (v10 - v00) * fx)) * fy);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function makeCanvas(w, h = w) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finishTex(canvas, { isColor = false, repeat = 1, anisotropy = 4, clamp = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeFbmPBR({ size = 256, baseRgb, accentRgb, accentThreshold = 0.52, baseRough = 160, accentRough = 232, seed = 100, anisotropy = 4 }) {
  const { canvas: cA, ctx: ctxA } = makeCanvas(size);
  const { canvas: cB, ctx: ctxB } = makeCanvas(size);
  const { canvas: cR, ctx: ctxR } = makeCanvas(size);
  const iA = ctxA.createImageData(size, size);
  const iB = ctxB.createImageData(size, size);
  const iR = ctxR.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = fbm2D(u, v, 5, 4, seed);
      const fine = fbm2D(u, v, 24, 2, seed + 517);
      const mask = smoothstep01(Math.max(0, Math.min(1, (n1 - accentThreshold) / 0.18)));
      const grain = (fine - 0.5) * 22;

      const idx = (y * size + x) * 4;
      iA.data[idx] = Math.max(8, Math.min(240, Math.round(baseRgb[0] + (accentRgb[0] - baseRgb[0]) * mask + grain)));
      iA.data[idx + 1] = Math.max(8, Math.min(240, Math.round(baseRgb[1] + (accentRgb[1] - baseRgb[1]) * mask + grain)));
      iA.data[idx + 2] = Math.max(8, Math.min(240, Math.round(baseRgb[2] + (accentRgb[2] - baseRgb[2]) * mask + grain)));
      iA.data[idx + 3] = 255;

      const bVal = Math.max(10, Math.min(245, Math.round(128 + (fine - 0.5) * 60 - mask * 26)));
      iB.data[idx] = bVal;
      iB.data[idx + 1] = bVal;
      iB.data[idx + 2] = bVal;
      iB.data[idx + 3] = 255;

      const rVal = Math.max(50, Math.min(250, Math.round(baseRough + (accentRough - baseRough) * mask + (fine - 0.5) * 20)));
      iR.data[idx] = rVal;
      iR.data[idx + 1] = rVal;
      iR.data[idx + 2] = rVal;
      iR.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(iA, 0, 0);
  ctxB.putImageData(iB, 0, 0);
  ctxR.putImageData(iR, 0, 0);

  return {
    map: finishTex(cA, { isColor: true, anisotropy }),
    bumpMap: finishTex(cB, { anisotropy }),
    roughnessMap: finishTex(cR, { anisotropy }),
  };
}

/**
 * Weathered corrugated taped cardboard texture with stencil markings
 */
function createCorrugatedBoxTextures(anisotropy = 4) {
  const { canvas: cA, ctx: a } = makeCanvas(256);
  const { canvas: cB, ctx: b } = makeCanvas(256);

  a.fillStyle = '#5e4c38';
  a.fillRect(0, 0, 256, 256);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, 256, 256);

  // Subtle horizontal corrugated flute lines
  for (let y = 0; y < 256; y += 4) {
    a.fillStyle = y % 8 === 0 ? 'rgba(20,14,9,0.14)' : 'rgba(130,108,82,0.06)';
    a.fillRect(0, y, 256, 2);
    b.fillStyle = y % 8 === 0 ? '#686868' : '#969696';
    b.fillRect(0, y, 256, 2);
  }

  // Water/damp edge grime gradient
  const grad = a.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(22,18,12,0.38)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.04)');
  grad.addColorStop(1, 'rgba(20,16,12,0.48)');
  a.fillStyle = grad;
  a.fillRect(0, 0, 256, 256);

  // Box flap seam & yellowed packing tape strip across top/center
  a.fillStyle = 'rgba(22,16,10,0.65)';
  a.fillRect(0, 126, 256, 4);
  a.fillStyle = 'rgba(138,118,78,0.62)';
  a.fillRect(0, 114, 256, 28);
  b.fillStyle = '#a8a8a8';
  b.fillRect(0, 114, 256, 28);

  // Faded black hospital supply stencil
  a.fillStyle = 'rgba(20, 22, 18, 0.62)';
  a.font = 'bold 20px Consolas, monospace';
  a.fillText('WARD B2 // MED', 22, 54);
  a.font = 'bold 14px Consolas, monospace';
  a.fillText('HANDLE WITH CARE', 22, 78);
  a.strokeStyle = 'rgba(20, 22, 18, 0.5)';
  a.lineWidth = 3;
  a.strokeRect(14, 28, 196, 62);

  return {
    map: finishTex(cA, { isColor: true, anisotropy }),
    bumpMap: finishTex(cB, { anisotropy }),
  };
}

/**
 * Aged stained hospital chart paper texture (muted tan/gray — never bright pure white)
 */
function createAgedChartPaperTexture() {
  const { canvas, ctx } = makeCanvas(256, 320);
  ctx.fillStyle = '#7f7b6d';
  ctx.fillRect(0, 0, 256, 320);

  const stain = ctx.createLinearGradient(0, 0, 256, 320);
  stain.addColorStop(0, 'rgba(42,36,24,0.28)');
  stain.addColorStop(0.6, 'rgba(66,56,36,0.12)');
  stain.addColorStop(1, 'rgba(34,28,18,0.42)');
  ctx.fillStyle = stain;
  ctx.fillRect(0, 0, 256, 320);

  // Faint printed hospital chart header & form lines
  ctx.fillStyle = 'rgba(28, 30, 28, 0.55)';
  ctx.fillRect(24, 28, 160, 10);
  ctx.fillStyle = 'rgba(32, 34, 30, 0.32)';
  for (let y = 62; y < 290; y += 18) {
    ctx.fillRect(24, y, 208, 3);
  }
  ctx.strokeStyle = 'rgba(26, 28, 25, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 224, 288);

  return finishTex(canvas, { isColor: true, clamp: true });
}

/**
 * Weathered screwed-on enamel stencil room placard texture (chipped edges, screws, rust drips)
 */
export function createWeatheredSignTexture(
  text,
  { bg = '#1c2320', fg = '#bfc9c2', border = '#46524b', accent = '#26342d' } = {}
) {
  const { canvas, ctx } = makeCanvas(512, 144);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 144);

  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 512, 18);
    ctx.fillRect(0, 126, 512, 18);
  }

  ctx.strokeStyle = border;
  ctx.lineWidth = 7;
  ctx.strokeRect(7, 7, 498, 130);

  ctx.fillStyle = fg;
  ctx.font = 'bold 40px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 74, 430);

  // Corner mounting screws + faint vertical rust drip trails under screws
  const screws = [
    [26, 26],
    [486, 26],
    [26, 118],
    [486, 118],
  ];
  for (const [sx, sy] of screws) {
    const drip = ctx.createLinearGradient(sx, sy, sx, sy + 52);
    drip.addColorStop(0, 'rgba(72, 36, 16, 0.55)');
    drip.addColorStop(1, 'rgba(72, 36, 16, 0)');
    ctx.fillStyle = drip;
    ctx.fillRect(sx - 5, sy, 10, 52);

    ctx.fillStyle = '#383e3c';
    ctx.fillRect(sx - 5, sy - 5, 10, 10);
    ctx.fillStyle = '#141716';
    ctx.fillRect(sx - 4, sy - 1, 8, 2);
  }

  // Aged grime wash & chipped top/bottom edge wear
  const wash = ctx.createLinearGradient(0, 0, 0, 144);
  wash.addColorStop(0, 'rgba(18, 16, 12, 0.45)');
  wash.addColorStop(0.45, 'rgba(10, 12, 10, 0.14)');
  wash.addColorStop(1, 'rgba(20, 16, 12, 0.52)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 512, 144);

  return finishTex(canvas, { isColor: true, clamp: true });
}

/**
 * Shared cached weathered PBR material kit matching the 9 downloaded GLBs
 */
export function createWeatheredPropMaterialKit(anisotropy = 4) {
  const chippedSteel = makeFbmPBR({
    baseRgb: [58, 66, 62],
    accentRgb: [86, 44, 24],
    accentThreshold: 0.54,
    baseRough: 148,
    accentRough: 235,
    seed: 1201,
    anisotropy,
  });

  const darkRustedSteel = makeFbmPBR({
    baseRgb: [36, 40, 41],
    accentRgb: [78, 38, 19],
    accentThreshold: 0.52,
    baseRough: 136,
    accentRough: 236,
    seed: 2203,
    anisotropy,
  });

  const scuffedWood = makeFbmPBR({
    baseRgb: [78, 60, 42],
    accentRgb: [38, 28, 19],
    accentThreshold: 0.48,
    baseRough: 214,
    accentRough: 244,
    seed: 3307,
    anisotropy,
  });

  const grimePlastic = makeFbmPBR({
    baseRgb: [56, 62, 60],
    accentRgb: [32, 34, 30],
    accentThreshold: 0.5,
    baseRough: 175,
    accentRough: 228,
    seed: 4409,
    anisotropy,
  });

  const stainedCloth = makeFbmPBR({
    baseRgb: [108, 106, 94],
    accentRgb: [62, 54, 40],
    accentThreshold: 0.46,
    baseRough: 235,
    accentRough: 250,
    seed: 5501,
    anisotropy,
  });

  const rustedRed = makeFbmPBR({
    baseRgb: [92, 30, 24],
    accentRgb: [54, 26, 15],
    accentThreshold: 0.48,
    baseRough: 152,
    accentRough: 236,
    seed: 6607,
    anisotropy,
  });

  const cork = makeFbmPBR({
    baseRgb: [96, 72, 46],
    accentRgb: [62, 45, 28],
    accentThreshold: 0.5,
    baseRough: 232,
    accentRough: 248,
    seed: 7703,
    anisotropy,
  });

  const boxTex = createCorrugatedBoxTextures(anisotropy);
  const paperTex = createAgedChartPaperTexture();

  return {
    chippedSteel: new THREE.MeshStandardMaterial({
      map: chippedSteel.map,
      bumpMap: chippedSteel.bumpMap,
      bumpScale: 0.025,
      roughnessMap: chippedSteel.roughnessMap,
      roughness: 1.0,
      metalness: 0.58,
      envMapIntensity: 0.52,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      map: darkRustedSteel.map,
      bumpMap: darkRustedSteel.bumpMap,
      bumpScale: 0.024,
      roughnessMap: darkRustedSteel.roughnessMap,
      roughness: 1.0,
      metalness: 0.68,
      envMapIntensity: 0.56,
    }),
    scuffedWood: new THREE.MeshStandardMaterial({
      map: scuffedWood.map,
      bumpMap: scuffedWood.bumpMap,
      bumpScale: 0.028,
      roughnessMap: scuffedWood.roughnessMap,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.25,
    }),
    grimePlastic: new THREE.MeshStandardMaterial({
      map: grimePlastic.map,
      bumpMap: grimePlastic.bumpMap,
      bumpScale: 0.018,
      roughnessMap: grimePlastic.roughnessMap,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 0.34,
    }),
    stainedCloth: new THREE.MeshStandardMaterial({
      map: stainedCloth.map,
      bumpMap: stainedCloth.bumpMap,
      bumpScale: 0.02,
      roughness: 0.95,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.2,
    }),
    rustedRed: new THREE.MeshStandardMaterial({
      map: rustedRed.map,
      bumpMap: rustedRed.bumpMap,
      bumpScale: 0.028,
      roughnessMap: rustedRed.roughnessMap,
      roughness: 1.0,
      metalness: 0.52,
      envMapIntensity: 0.48,
    }),
    cardboard: new THREE.MeshStandardMaterial({
      map: boxTex.map,
      bumpMap: boxTex.bumpMap,
      bumpScale: 0.022,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
    cork: new THREE.MeshStandardMaterial({
      map: cork.map,
      bumpMap: cork.bumpMap,
      bumpScale: 0.026,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.18,
    }),
    agedPaper: new THREE.MeshStandardMaterial({
      map: paperTex,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.18,
    }),
    wornChrome: new THREE.MeshStandardMaterial({
      color: 0x7a8380,
      roughness: 0.34,
      metalness: 0.85,
      envMapIntensity: 0.72,
    }),
    tarnishedBrass: new THREE.MeshStandardMaterial({
      color: 0xa27e38,
      roughness: 0.36,
      metalness: 0.86,
      envMapIntensity: 0.78,
    }),
    darkRubber: new THREE.MeshStandardMaterial({
      color: 0x16191a,
      roughness: 0.78,
      metalness: 0.08,
      envMapIntensity: 0.28,
    }),
    salineBag: new THREE.MeshStandardMaterial({
      color: 0x8ea09c,
      roughness: 0.32,
      metalness: 0.04,
      transparent: true,
      opacity: 0.62,
      envMapIntensity: 0.45,
    }),
    wornVinyl: new THREE.MeshStandardMaterial({
      color: 0x2a2f2e,
      roughness: 0.76,
      metalness: 0.06,
      envMapIntensity: 0.3,
    }),
    dirtyYellowPlastic: new THREE.MeshStandardMaterial({
      color: 0x7e6d2c,
      roughness: 0.72,
      metalness: 0.05,
      envMapIntensity: 0.28,
    }),
  };
}

function disableShadowsOnTree(obj) {
  obj.traverse((c) => {
    if (c.isMesh) {
      c.castShadow = false;
      c.receiveShadow = true;
    }
  });
  return obj;
}

// --- SECURITY ROOM DETAILED PROPS ---

export function buildSecurityDesk(kit) {
  const g = new THREE.Group();

  // Beveled scuffed steel desktop with front rubber bumper edge
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.055, 1.94), kit.chippedSteel);
  top.position.y = 0.785;
  const trimFront = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.062, 1.95), kit.darkRubber);
  trimFront.position.set(0.47, 0.785, 0);
  const subApron = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.07, 1.82), kit.darkSteel);
  subApron.position.y = 0.725;
  // Modesty panel closing knee space at back
  const modesty = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 0.92), kit.chippedSteel);
  modesty.position.set(-0.36, 0.42, 0);
  g.add(top, trimFront, subApron, modesty);

  // Dual drawer pedestals with recessed drawer fronts, steel pulls & rubber feet
  for (const sideZ of [-0.66, 0.66]) {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.68, 0.46), kit.darkSteel);
    bank.position.set(0, 0.38, sideZ);
    g.add(bank);

    for (const dy of [0.22, 0.44, 0.64]) {
      const face = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.18, 0.4), kit.chippedSteel);
      face.position.set(0.415, dy, sideZ);
      const pull = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.11), kit.wornChrome);
      pull.position.set(0.44, dy, sideZ);
      g.add(face, pull);
    }

    // 4 rubber leveling feet per pedestal
    for (const fx of [-0.34, 0.34]) {
      for (const fz of [-0.18, 0.18]) {
        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.045, 6), kit.darkRubber);
        foot.position.set(fx, 0.022, sideZ + fz);
        g.add(foot);
      }
    }
  }

  return disableShadowsOnTree(g);
}


export function buildArticulatedDeskLamp(kit, lampGlowMat, makeGlowSprite) {
  const g = new THREE.Group();

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.115, 0.035, 12), kit.darkSteel);
  base.position.y = 0.018;
  const sw = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.014), kit.rustedRed);
  sw.position.set(0.055, 0.042, 0);

  // Lower articulated arm + knuckle joint + upper arm
  const arm1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.28, 8), kit.wornChrome);
  arm1.position.set(-0.04, 0.15, 0);
  arm1.rotation.z = 0.35;
  const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), kit.darkSteel);
  joint.rotation.x = Math.PI / 2;
  joint.position.set(-0.085, 0.275, 0);
  const arm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.011, 0.26, 8), kit.wornChrome);
  arm2.position.set(0.025, 0.355, 0);
  arm2.rotation.z = -0.92;

  // Spun-metal conical shade + frosted bulb
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.13, 12, 1, true), kit.chippedSteel);
  shade.material.side = THREE.DoubleSide;
  shade.position.set(0.145, 0.375, 0);
  shade.rotation.z = -0.35;
  const shadeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.05, 10), kit.darkSteel);
  shadeCap.position.set(0.125, 0.435, 0);
  shadeCap.rotation.z = -0.35;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), lampGlowMat);
  bulb.position.set(0.15, 0.34, 0);
  const halo = makeGlowSprite(0xdcb464, 0.38, 0.26);
  halo.position.set(0.16, 0.32, 0);

  g.add(base, sw, arm1, joint, arm2, shade, shadeCap, bulb, halo);
  return disableShadowsOnTree(g);
}


export function buildOverturnedSwivelChair(kit) {
  const g = new THREE.Group();

  // 5-star caster base + wheels
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.08, 8), kit.darkSteel);
  hub.position.y = -0.36;
  g.add(hub);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.026, 0.028), kit.darkSteel);
    spoke.position.set(Math.cos(ang) * 0.14, -0.38, Math.sin(ang) * 0.14);
    spoke.rotation.y = -ang;
    const caster = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.022, 8), kit.darkRubber);
    caster.rotation.z = Math.PI / 2;
    caster.position.set(Math.cos(ang) * 0.27, -0.415, Math.sin(ang) * 0.27);
    g.add(spoke, caster);
  }

  // Pneumatic cylinder, contoured vinyl seat, curved tubular backrest spine & backrest pad
  const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.36, 8), kit.wornChrome);
  piston.position.y = -0.18;
  const seatPan = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.44), kit.wornVinyl);
  const spine1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.28), kit.darkSteel);
  spine1.position.set(0, -0.04, -0.12);
  const spine2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.025), kit.darkSteel);
  spine2.position.set(0, 0.12, -0.25);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.055), kit.wornVinyl);
  backrest.position.set(0, 0.28, -0.22);

  g.add(piston, seatPan, spine1, spine2, backrest);
  return disableShadowsOnTree(g);
}


export function buildCorkboardAndKeyRack(kit) {
  const g = new THREE.Group();

  // Mitered wood frame + cork backing + pinned yellowed notes
  const corkPane = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.82, 0.026), kit.cork);
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.05), kit.scuffedWood);
  frameTop.position.y = 0.425;
  const frameBot = frameTop.clone();
  frameBot.position.y = -0.425;
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.05), kit.scuffedWood);
  frameL.position.x = -0.675;
  const frameR = frameL.clone();
  frameR.position.x = 0.675;
  g.add(corkPane, frameTop, frameBot, frameL, frameR);

  // Aged pinned memos (muted chart papers, slightly rotated, tiny pushpin heads)
  const noteCoords = [
    [-0.42, 0.14, 0.08],
    [-0.08, -0.1, -0.06],
    [0.28, 0.12, 0.12],
    [0.44, -0.16, -0.1],
  ];
  for (const [nx, ny, rot] of noteCoords) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.26), kit.agedPaper);
    note.position.set(nx, ny, -0.018);
    note.rotation.set(0, Math.PI, rot);
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), kit.rustedRed);
    pin.position.set(nx, ny + 0.1, -0.024);
    g.add(note, pin);
  }

  // Steel key cabinet rack mounted beside corkboard with 5 brass hooks
  const rack = new THREE.Group();
  rack.position.set(-1.02, -0.06, 0);
  const rackBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.06), kit.darkSteel);
  const rackTrim = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.02), kit.chippedSteel);
  rackTrim.position.set(0, 0.07, -0.035);
  rack.add(rackBox, rackTrim);
  for (let i = -2; i <= 2; i++) {
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 5, 8, Math.PI), kit.tarnishedBrass);
    hook.position.set(i * 0.075, 0.055, -0.044);
    hook.rotation.z = Math.PI;
    rack.add(hook);
  }
  g.add(rack);

  return disableShadowsOnTree(g);
}


// --- EXAM 01 DETAILED PROPS ---

export function buildIVDripStand(kit) {
  const g = new THREE.Group();

  // 4-spoke caster base
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.024, 0.026), kit.darkSteel);
    leg.position.set(Math.cos(ang) * 0.13, 0.045, Math.sin(ang) * 0.13);
    leg.rotation.y = -ang;
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 8), kit.darkRubber);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.cos(ang) * 0.25, 0.022, Math.sin(ang) * 0.25);
    g.add(leg, wheel);
  }

  // Telescoping pole + locking collar + curved dual J-hooks
  const lowerPole = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 1.12, 8), kit.chippedSteel);
  lowerPole.position.y = 0.6;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.055, 8), kit.darkRubber);
  collar.position.y = 1.15;
  const upperPole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.82, 8), kit.wornChrome);
  upperPole.position.y = 1.56;
  const crossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 6), kit.wornChrome);
  crossBar.rotation.z = Math.PI / 2;
  crossBar.position.y = 1.94;

  // Hanging translucent saline bag + curved drip tubing
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.19, 0.04), kit.salineBag);
  bag.position.set(0.11, 1.78, 0);
  const dripCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.11, 1.68, 0),
    new THREE.Vector3(0.15, 1.38, 0.05),
    new THREE.Vector3(0.07, 1.05, 0.08),
    new THREE.Vector3(0.02, 0.82, 0.02),
  ]);
  const tubing = new THREE.Mesh(new THREE.TubeGeometry(dripCurve, 12, 0.005, 5, false), kit.salineBag);

  g.add(lowerPole, collar, upperPole, crossBar, bag, tubing);
  return disableShadowsOnTree(g);
}


export function buildMedicalTrayTable(kit) {
  const g = new THREE.Group();

  // Tubular 4-leg frame with caster feet & lower brace
  const legGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.8, 8);
  for (const lx of [-0.43, 0.43]) {
    for (const lz of [-0.24, 0.24]) {
      const leg = new THREE.Mesh(legGeo, kit.wornChrome);
      leg.position.set(lx, 0.42, lz);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 8), kit.darkRubber);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(lx, 0.022, lz);
      g.add(leg, wheel);
    }
  }

  // Lipped stainless upper & lower steel trays
  function addLippedTray(y) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.024, 0.54), kit.wornChrome);
    deck.position.y = y;
    const lipF = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.055, 0.018), kit.chippedSteel);
    lipF.position.set(0, y + 0.02, 0.27);
    const lipB = lipF.clone();
    lipB.position.z = -0.27;
    const lipL = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.54), kit.chippedSteel);
    lipL.position.set(-0.46, y + 0.02, 0);
    const lipR = lipL.clone();
    lipR.position.x = 0.46;
    g.add(deck, lipF, lipB, lipL, lipR);
  }
  addLippedTray(0.81);
  addLippedTray(0.28);

  // Small stainless medical instruments resting on upper tray (kidney dish + specimen vials)
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.075, 0.032, 12), kit.wornChrome);
  dish.scale.set(1.25, 1, 0.72);
  dish.position.set(-0.27, 0.838, -0.06);
  const vial1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 8), kit.salineBag);
  vial1.position.set(0.3, 0.865, -0.1);
  const cap1 = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.018, 8), kit.darkRubber);
  cap1.position.set(0.3, 0.915, -0.1);
  const forceps = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.018), kit.wornChrome);
  forceps.position.set(-0.24, 0.828, 0.12);
  forceps.rotation.y = 0.38;

  g.add(dish, vial1, cap1, forceps);
  return disableShadowsOnTree(g);
}


export function buildMedicalUtilityCart(kit) {
  const g = new THREE.Group();
  const base = buildMedicalTrayTable(kit);
  base.scale.set(0.95, 0.96, 1.0);
  g.add(base);

  // Tubular push handle bar on left side of cart
  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.16, 6), kit.wornChrome);
  postL.position.set(-0.44, 0.86, -0.2);
  const postR = postL.clone();
  postR.position.z = 0.2;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.44, 8), kit.darkRubber);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(-0.44, 0.94, 0);
  g.add(postL, postR, bar);
  return disableShadowsOnTree(g);
}


export function buildRollingStool(kit) {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.022), kit.darkSteel);
    leg.position.set(Math.cos(ang) * 0.11, 0.045, Math.sin(ang) * 0.11);
    leg.rotation.y = -ang;
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.018, 8), kit.darkRubber);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.cos(ang) * 0.21, 0.02, Math.sin(ang) * 0.21);
    g.add(leg, wheel);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.46, 8), kit.wornChrome);
  stem.position.y = 0.28;
  const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.01, 6, 14), kit.wornChrome);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.18;
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.075, 14), kit.wornVinyl);
  cushion.position.y = 0.54;
  g.add(stem, footRing, cushion);
  return disableShadowsOnTree(g);
}


export function buildPrivacyCurtainFrame(kit) {
  const g = new THREE.Group();
  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.72, 8), kit.wornChrome);
  postL.position.set(-0.78, 0.86, 0);
  const postR = postL.clone();
  postR.position.x = 0.78;
  const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.6, 8), kit.wornChrome);
  topBar.rotation.z = Math.PI / 2;
  topBar.position.y = 1.7;
  const footBarL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.48), kit.darkSteel);
  footBarL.position.set(-0.78, 0.02, 0);
  const footBarR = footBarL.clone();
  footBarR.position.x = 0.78;

  // Pleated stained hospital curtain drape
  const drapeGeo = new THREE.PlaneGeometry(1.48, 1.38, 12, 4);
  const posAttr = drapeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    posAttr.setZ(i, Math.sin(x * 16) * 0.032);
  }
  drapeGeo.computeVertexNormals();
  const drape = new THREE.Mesh(drapeGeo, kit.stainedCloth);
  drape.position.set(0, 0.96, 0);

  g.add(postL, postR, topBar, footBarL, footBarR, drape);
  return disableShadowsOnTree(g);
}


export function buildMedicalChartPaper(kit) {
  // Slightly crinkled/curled rectangular chart sheet (muted aged tan/gray)
  const geo = new THREE.PlaneGeometry(0.24, 0.31, 3, 3);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, (x * x + z * z) * 0.35);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, kit.agedPaper);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

// --- GENERATOR ROOM DETAILED PROPS ---

export function buildWallBreakerBox(kit, pipeMat, makeGlowSprite) {
  const g = new THREE.Group();

  // Heavy recessed beveled steel cabinet bolted to wall
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.94, 1.18, 0.24), kit.darkSteel);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.24, 0.04), kit.chippedSteel);
  bezel.position.z = 0.1;
  const doorFace = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.06, 0.035), kit.chippedSteel);
  doorFace.position.z = 0.125;

  // Warning stencil plate & side breaker lever handle
  const warnTex = createWeatheredSignTexture('480V BREAKER', {
    bg: '#231e0e',
    fg: '#c49b2c',
    border: '#7d631c',
    accent: '#6b5418',
  });
  const warnPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.16, 0.015),
    new THREE.MeshStandardMaterial({ map: warnTex, roughness: 0.72, metalness: 0.15 })
  );
  warnPlate.position.set(0, 0.32, 0.148);

  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.26, 0.075), kit.rustedRed);
  lever.position.set(0.32, 0.02, 0.165);

  // Small recessed bank of toggle switches
  for (let r = 0; r < 2; r++) {
    for (let c = -2; c <= 1; c++) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.03), kit.darkRubber);
      sw.position.set(c * 0.11 - 0.04, -0.08 - r * 0.16, 0.15);
      g.add(sw);
    }
  }

  // Dim amber standby indicator LED
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 6, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b2408, emissive: 0xc97b1c, emissiveIntensity: 1.6 })
  );
  led.position.set(-0.32, 0.32, 0.15);
  const ledGlow = makeGlowSprite(0xe08d24, 0.18, 0.45);
  ledGlow.position.set(-0.32, 0.32, 0.175);

  // Vertical steel conduits running all the way up to ceiling + down to floor cables
  for (const cx of [-0.24, 0.24]) {
    const upPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.35, 8), pipeMat);
    upPipe.position.set(cx, 1.25, 0);
    const downPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 8), pipeMat);
    downPipe.position.set(cx, -1.04, 0);
    const clamp1 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.09), kit.darkSteel);
    clamp1.position.set(cx, 0.88, -0.02);
    const clamp2 = clamp1.clone();
    clamp2.position.y = -0.88;
    g.add(upPipe, downPipe, clamp1, clamp2);
  }

  g.add(body, bezel, doorFace, warnPlate, lever, led, ledGlow);
  return disableShadowsOnTree(g);
}


export function buildIndustrialWorkbench(kit) {
  const g = new THREE.Group();

  // Heavy scarred wooden benchtop with front steel channel lip
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.075, 0.74), kit.scuffedWood);
  top.position.y = 0.84;
  const frontLip = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.082, 0.03), kit.darkSteel);
  frontLip.position.set(0, 0.84, -0.37);
  // Lower storage shelf
  const lowerShelf = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.035, 0.64), kit.chippedSteel);
  lowerShelf.position.y = 0.24;
  g.add(top, frontLip, lowerShelf);

  // 4 bolted L-angle steel legs with footplates
  for (const lx of [-0.84, 0.84]) {
    for (const lz of [-0.31, 0.31]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.82, 0.055), kit.darkSteel);
      leg.position.set(lx, 0.41, lz);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.018, 0.11), kit.darkSteel);
      plate.position.set(lx, 0.009, lz);
      g.add(leg, plate);
    }
  }

  // Wall-mounted steel pegboard + hanging wrench & screwdriver tools
  const pegboard = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.68, 0.035), kit.chippedSteel);
  pegboard.position.set(0, 1.48, 0.56);
  const pegTrim = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.04, 0.05), kit.darkSteel);
  pegTrim.position.set(0, 1.82, 0.56);
  // Hanging wrenches
  for (let i = 0; i < 3; i++) {
    const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.22 + i * 0.04, 0.012), kit.wornChrome);
    wrench.position.set(-0.42 + i * 0.13, 1.5, 0.53);
    g.add(wrench);
  }
  const driverHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.1, 6), kit.rustedRed);
  driverHandle.position.set(0.32, 1.56, 0.53);
  const driverShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 6), kit.wornChrome);
  driverShaft.position.set(0.32, 1.44, 0.53);
  // Small metal toolbox resting on lower shelf
  const toolbox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.19, 0.2), kit.rustedRed);
  toolbox.position.set(-0.45, 0.35, 0.04);
  toolbox.rotation.y = 0.18;

  g.add(pegboard, pegTrim, driverHandle, driverShaft, toolbox);
  return disableShadowsOnTree(g);
}


export function buildFloorPowerCables(kit, genPos, breakerPos, breakerZ) {
  const g = new THREE.Group();

  const curve1 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(genPos.x - 0.55, 0.16, genPos.z - 0.72),
    new THREE.Vector3(genPos.x - 1.35, 0.034, genPos.z - 1.25),
    new THREE.Vector3(breakerPos.x + 0.45, 0.034, breakerZ + 1.15),
    new THREE.Vector3(breakerPos.x + 0.24, 0.05, breakerZ + 0.06),
  ]);
  const curve2 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(genPos.x - 0.55, 0.14, genPos.z - 0.48),
    new THREE.Vector3(genPos.x - 1.58, 0.028, genPos.z - 0.92),
    new THREE.Vector3(breakerPos.x - 0.05, 0.028, breakerZ + 1.38),
    new THREE.Vector3(breakerPos.x - 0.24, 0.045, breakerZ + 0.06),
  ]);

  const cable1 = new THREE.Mesh(new THREE.TubeGeometry(curve1, 20, 0.036, 6, false), kit.darkRubber);
  const cable2 = new THREE.Mesh(new THREE.TubeGeometry(curve2, 20, 0.028, 6, false), kit.darkRubber);
  g.add(cable1, cable2);

  // Heavy steel cable clamp collars pinning cables neatly to the floor
  for (const t of [0.35, 0.7]) {
    const p = curve1.getPoint(t);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.12), kit.darkSteel);
    collar.position.set(p.x, 0.028, p.z);
    g.add(collar);
  }
  return disableShadowsOnTree(g);
}


// --- STORAGE ROOM DETAILED PROPS ---

export function buildAngleIronShelfRack(kit) {
  const g = new THREE.Group();

  // Upright slotted L-angle corner posts
  for (const lx of [-0.95, 0.95]) {
    for (const lz of [-0.28, 0.28]) {
      const postA = new THREE.Mesh(new THREE.BoxGeometry(0.045, 2.24, 0.012), kit.darkSteel);
      postA.position.set(lx, 1.12, lz);
      const postB = new THREE.Mesh(new THREE.BoxGeometry(0.012, 2.24, 0.045), kit.darkSteel);
      postB.position.set(lx, 1.12, lz);
      g.add(postA, postB);
    }
  }

  // Diagonal steel cross-bracing on back side
  const brace1 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.022, 0.01), kit.darkSteel);
  brace1.position.set(0, 1.12, -0.28);
  brace1.rotation.z = 0.78;
  const brace2 = brace1.clone();
  brace2.rotation.z = -0.78;
  g.add(brace1, brace2);

  // 4 lipped rusted steel shelves
  for (const sy of [0.22, 0.88, 1.52, 2.16]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.028, 0.58), kit.chippedSteel);
    deck.position.y = sy;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.048, 0.016), kit.darkSteel);
    lip.position.set(0, sy - 0.008, 0.29);
    g.add(deck, lip);
  }

  // Varied weathered taped cardboard boxes stacked organically
  const boxes = [
    { x: -0.56, y: 1.09, z: 0.02, w: 0.52, h: 0.38, d: 0.44, rot: 0.06 },
    { x: 0.44, y: 1.07, z: -0.02, w: 0.46, h: 0.34, d: 0.42, rot: -0.08 },
    { x: -0.14, y: 1.74, z: 0.01, w: 0.6, h: 0.42, d: 0.46, rot: 0.04 },
    { x: 0.58, y: 0.46, z: 0.02, w: 0.44, h: 0.44, d: 0.42, rot: -0.05 },
    { x: -0.44, y: 0.41, z: -0.03, w: 0.48, h: 0.34, d: 0.38, rot: 0.1 },
  ];
  for (const b of boxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), kit.cardboard);
    m.position.set(b.x, b.y, b.z);
    m.rotation.y = b.rot;
    g.add(m);
  }

  return disableShadowsOnTree(g);
}


export function buildBarrelPalletAssembly(kit) {
  const g = new THREE.Group();

  // Slatted wooden pallet (3 stringer runners + 5 spaced top deck boards)
  for (const sx of [-0.5, 0, 0.5]) {
    const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 1.16), kit.scuffedWood);
    stringer.position.set(sx, 0.05, 0);
    g.add(stringer);
  }
  for (let i = -2; i <= 2; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.028, 0.17), kit.scuffedWood);
    slat.position.set(0, 0.114, i * 0.23);
    g.add(slat);
  }

  // Two ribbed 55-gallon steel drums with rolling hoops, chime rims & bung caps
  function makeDrum(mat) {
    const d = new THREE.Group();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.275, 0.275, 0.88, 14), mat);
    cyl.position.y = 0.44;
    const hoopGeo = new THREE.TorusGeometry(0.282, 0.015, 6, 16);
    const hoop1 = new THREE.Mesh(hoopGeo, mat);
    hoop1.rotation.x = Math.PI / 2;
    hoop1.position.y = 0.28;
    const hoop2 = hoop1.clone();
    hoop2.position.y = 0.6;
    const rimTop = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.014, 6, 16), kit.darkSteel);
    rimTop.rotation.x = Math.PI / 2;
    rimTop.position.y = 0.88;
    const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 8), kit.darkSteel);
    bung.position.set(0.14, 0.89, 0.05);
    d.add(cyl, hoop1, hoop2, rimTop, bung);
    return d;
  }

  const drum1 = makeDrum(kit.chippedSteel);
  drum1.position.set(-0.22, 0.128, 0.18);
  const drum2 = makeDrum(kit.rustedRed);
  drum2.position.set(0.26, 0.128, -0.24);
  g.add(drum1, drum2);

  return disableShadowsOnTree(g);
}


export function buildMopBucketAndBroom(kit) {
  const g = new THREE.Group();

  // Worn janitor bucket with wringer press & wire bail handle
  const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.145, 0.34, 12), kit.dirtyYellowPlastic);
  tub.position.y = 0.17;
  const wringer = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.18), kit.grimePlastic);
  wringer.position.set(-0.08, 0.38, 0);
  const pressHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.28, 6), kit.wornChrome);
  pressHandle.position.set(-0.18, 0.48, 0);
  pressHandle.rotation.z = 0.55;
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.006, 5, 14, Math.PI), kit.wornChrome);
  bail.position.y = 0.34;
  bail.rotation.x = 0.35;

  // Leaning wooden broom with steel ferrule & flared bristles
  const broom = new THREE.Group();
  broom.position.set(0.32, 0, 0.12);
  broom.rotation.x = 0.2;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.44, 8), kit.scuffedWood);
  handle.position.y = 0.78;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.07, 8), kit.darkSteel);
  ferrule.position.y = 0.12;
  const bristles = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.055), kit.stainedCloth);
  bristles.position.y = 0.06;
  broom.add(handle, ferrule, bristles);

  g.add(tub, wringer, pressHandle, bail, broom);
  return disableShadowsOnTree(g);
}


// --- CORRIDOR DETAILS, LOCKS & PICKUPS ---

export function buildPipeValveWheel(kit) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.16, 6), kit.darkSteel);
  stem.position.y = -0.08;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.014, 6, 14), kit.rustedRed);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.15;
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 5), kit.rustedRed);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (i * Math.PI) / 4;
    spoke.position.y = -0.15;
    g.add(spoke);
  }
  g.add(stem, rim);
  return disableShadowsOnTree(g);
}


export function buildWallJunctionBox(kit, pipeMat) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.11), kit.darkSteel);
  box.position.z = 0.055;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.018), kit.chippedSteel);
  lid.position.z = 0.115;
  const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.85, 6), pipeMat);
  conduit.position.set(0, 1.08, 0.045);
  g.add(box, lid, conduit);
  return disableShadowsOnTree(g);
}


export function buildPadlockChainHardware(kit) {
  const g = new THREE.Group();

  // Rusted hasp plate + staple
  const hasp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.18), kit.darkSteel);
  hasp.position.set(-0.02, 0.11, 0);
  // Sculpted brass/iron padlock body + arched steel shackle
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.115, 0.092), kit.tarnishedBrass);
  const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.032, 0.014), kit.darkRubber);
  keyhole.position.set(0.028, -0.01, 0);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.011, 6, 12, Math.PI), kit.darkSteel);
  shackle.rotation.y = Math.PI / 2;
  shackle.position.y = 0.058;

  // Multi-link chain wrap draping around handle seam
  const linkGeo = new THREE.TorusGeometry(0.032, 0.0085, 6, 10);
  for (let i = -2; i <= 2; i++) {
    const link = new THREE.Mesh(linkGeo, kit.darkSteel);
    link.position.set(-0.01, 0.115 + Math.abs(i) * 0.014, i * 0.046);
    link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
    g.add(link);
  }

  g.add(hasp, body, keyhole, shackle);
  return disableShadowsOnTree(g);
}


export function buildDetailedPickupMesh(spec, kit) {
  const g = new THREE.Group();

  if (spec.type === 'fuse') {
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x62b8cf,
      emissive: 0x1d7f9e,
      emissiveIntensity: 1.05,
      roughness: 0.22,
      metalness: 0.12,
      transparent: true,
      opacity: 0.86,
    });
    const filamentMat = new THREE.MeshStandardMaterial({
      color: 0xd4f6ff,
      emissive: 0x45c8e8,
      emissiveIntensity: 1.6,
    });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.25, 12), glassMat);
    const filament = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 6), filamentMat);
    const cap1 = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.058, 12), kit.tarnishedBrass);
    cap1.position.y = 0.145;
    const cap2 = cap1.clone();
    cap2.position.y = -0.145;
    g.add(glass, filament, cap1, cap2);
    g.rotation.z = 0.32;
  } else if (spec.type === 'key') {
    const keyMat = new THREE.MeshStandardMaterial({
      color: 0xc29e4a,
      emissive: 0x523e12,
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.9,
      envMapIntensity: 1.0,
    });
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.013, 6, 12), keyMat);
    bow.position.x = -0.075;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 8), keyMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = 0.035;
    const bit1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.032, 0.014), keyMat);
    bit1.position.set(0.065, -0.02, 0);
    const bit2 = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.014), keyMat);
    bit2.position.set(0.098, -0.016, 0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.005, 5, 10), kit.wornChrome);
    ring.position.set(-0.13, 0, 0);
    ring.rotation.y = Math.PI / 2;
    const tagMat = new THREE.MeshStandardMaterial({
      color: spec.keyId === 'generator_key' ? 0x997024 : 0x387864,
      emissive: spec.keyId === 'generator_key' ? 0x593d0b : 0x1b4739,
      emissiveIntensity: 0.65,
      roughness: 0.55,
      metalness: 0.35,
    });
    const tag = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.042, 0.01), tagMat);
    tag.position.set(-0.185, 0, 0);
    g.add(bow, shaft, bit1, bit2, ring, tag);
    g.rotation.x = 0.45;
  } else {
    // Matte dark industrial tactical battery pack
    const cellMat = new THREE.MeshStandardMaterial({
      color: 0x22272a,
      roughness: 0.62,
      metalness: 0.35,
      envMapIntensity: 0.4,
    });
    const wrapMat = new THREE.MeshStandardMaterial({
      color: 0xa87a24,
      emissive: 0x6e4a0c,
      emissiveIntensity: 0.72,
      roughness: 0.52,
      metalness: 0.15,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.21, 12), cellMat);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.06, 12), wrapMat);
    wrap.position.y = 0.03;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.02, 12), kit.wornChrome);
    collar.position.y = 0.105;
    const terminal = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.024, 8), kit.tarnishedBrass);
    terminal.position.y = 0.125;
    g.add(body, wrap, collar, terminal);
  }

  return disableShadowsOnTree(g);
}

/**
 * Weathered industrial wall-mounted Battery Charger Station for GENERATOR room:
 * dark metal housing, twin battery cradle bay, coiled rubber power cord,
 * and amber/green status LED indicator (castShadow = false).
 */
export function buildWallBatteryCharger(kit, makeGlowSprite) {
  const g = new THREE.Group();

  // Heavy bolted backplate & beveled dark steel housing (rear sits at Z = 0, front faces +Z)
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.14), kit.darkSteel);
  housing.position.z = 0.07;
  const frontBezel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.025), kit.chippedSteel);
  frontBezel.position.z = 0.142;

  // Recessed twin battery charging cradle shelf with brass spring contacts
  const cradleBase = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.055, 0.12), kit.darkSteel);
  cradleBase.position.set(0, -0.09, 0.19);
  const cradleBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.03), kit.darkRubber);
  cradleBack.position.set(0, 0.02, 0.155);
  const contactL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.024, 0.045), kit.tarnishedBrass);
  contactL.position.set(-0.07, -0.055, 0.19);
  const contactR = contactL.clone();
  contactR.position.x = 0.07;

  // Coiled rubber power cord looping cleanly from bottom into wall conduit
  const cordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.11, -0.24, 0.08),
    new THREE.Vector3(0.17, -0.36, 0.12),
    new THREE.Vector3(0.1, -0.46, 0.08),
    new THREE.Vector3(0.16, -0.56, 0.11),
    new THREE.Vector3(0.08, -0.66, 0.05),
  ]);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 18, 0.012, 6, false), kit.darkRubber);

  // Stencil header plate
  const labelTex = createWeatheredSignTexture('CELL CHARGER', {
    bg: '#1c2220',
    fg: '#c4b87e',
    border: '#5a573e',
    accent: '#4a4326',
  });
  const labelPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.085, 0.012),
    new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.72, metalness: 0.15 })
  );
  labelPlate.position.set(0, 0.165, 0.158);

  // Status LED bezel (amber standby -> bright pulsing green while charging)
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a08,
    emissive: 0xd99220,
    emissiveIntensity: 1.7,
    roughness: 0.25,
  });
  const ledRim = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 10), kit.darkSteel);
  ledRim.position.set(0.12, 0.075, 0.16);
  const ledBulb = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), ledMat);
  ledBulb.position.set(0.12, 0.075, 0.162);
  const ledSprite = makeGlowSprite(0xf0a62e, 0.22, 0.52);
  ledSprite.position.set(0.12, 0.075, 0.185);

  g.add(housing, frontBezel, cradleBase, cradleBack, contactL, contactR, cord, labelPlate, ledRim, ledBulb, ledSprite);
  disableShadowsOnTree(g);

  return { group: g, ledMat, ledSprite };
}

/**
 * Weathered 20L Rusted Red Metal Gasoline Jerrycan (Fuel Can pickup & held prop):
 * stamped X-rib side reliefs, triple steel carry handle, angled spout/cap, FUEL stencil.
 */
export function buildFuelCanMesh(kit) {
  const g = new THREE.Group();

  const redCanMat =
    kit?.rustedRed ||
    new THREE.MeshStandardMaterial({ color: 0x7a231c, roughness: 0.72, metalness: 0.45 });
  const darkMat =
    kit?.darkSteel ||
    new THREE.MeshStandardMaterial({ color: 0x222628, roughness: 0.6, metalness: 0.72 });
  const brassMat =
    kit?.tarnishedBrass ||
    new THREE.MeshStandardMaterial({ color: 0xa27e38, roughness: 0.38, metalness: 0.84 });

  // Main beveled-look steel tank body (0.16m x 0.36m x 0.28m)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.35, 0.27), redCanMat);
  body.position.y = 0.175;
  // Stamped steel seam flange around perimeter
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.365, 0.285), darkMat);
  seam.position.y = 0.178;

  // Classic jerrycan X-rib stamp reliefs on both broad faces (+X and -X)
  for (const sx of [-0.083, 0.083]) {
    const ribA = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.22, 0.028), redCanMat);
    ribA.position.set(sx, 0.175, 0);
    ribA.rotation.x = 0.72;
    const ribB = ribA.clone();
    ribB.rotation.x = -0.72;
    g.add(ribA, ribB);
  }

  // Faded FUEL stencil badge on side
  const stencilTex = createWeatheredSignTexture('FUEL', {
    bg: '#4b1612',
    fg: '#d4c89e',
    border: '#6b251f',
    accent: null,
  });
  const stencilMat = new THREE.MeshStandardMaterial({
    map: stencilTex,
    roughness: 0.78,
    metalness: 0.15,
  });
  const badgeL = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.055), stencilMat);
  badgeL.position.set(0.083, 0.28, 0);
  badgeL.rotation.y = Math.PI / 2;
  const badgeR = badgeL.clone();
  badgeR.position.x = -0.083;
  badgeR.rotation.y = -Math.PI / 2;

  // Triple tubular steel carry handle on top
  for (const hx of [-0.048, 0, 0.048]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 6), redCanMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(hx, 0.405, -0.02);
    g.add(bar);
  }
  const handlePostF = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.018), redCanMat);
  handlePostF.position.set(0, 0.378, 0.055);
  const handlePostB = handlePostF.clone();
  handlePostB.position.z = -0.095;

  // Angled pouring spout + hinged brass/steel cap
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.075, 10), darkMat);
  spout.position.set(0, 0.375, 0.115);
  spout.rotation.x = 0.48;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 10), brassMat);
  cap.position.set(0, 0.408, 0.132);
  cap.rotation.x = 0.48;

  g.add(body, seam, badgeL, badgeR, handlePostF, handlePostB, spout, cap);
  return disableShadowsOnTree(g);
}

/**
 * Wall-mounted Industrial Generator Start Lever / Switch Box (front faces +Z, rear at Z=0)
 */
export function buildGeneratorStartLever(kit, makeGlowSprite) {
  const g = new THREE.Group();

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.14), kit.darkSteel);
  box.position.z = 0.07;
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.02), kit.chippedSteel);
  face.position.z = 0.145;

  const plateTex = createWeatheredSignTexture('GEN START', {
    bg: '#1c201d',
    fg: '#d4be6a',
    border: '#5c5434',
    accent: '#59201a',
  });
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.085, 0.012),
    new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.72, metalness: 0.15 })
  );
  plate.position.set(0, 0.16, 0.16);

  // Slotted track for physical throwing lever
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.02), kit.darkRubber);
  slot.position.set(0, -0.04, 0.155);

  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, -0.04, 0.14);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.18, 8), kit.wornChrome);
  arm.position.set(0, 0, 0.09);
  arm.rotation.x = Math.PI / 2;
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 10), kit.rustedRed);
  knob.rotation.z = Math.PI / 2;
  knob.position.set(0, 0, 0.18);
  leverPivot.add(arm, knob);
  // Initially tilted UP (OFF) -> flips DOWN (ON) when started!
  leverPivot.rotation.x = -0.58;

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x3b0b0b,
    emissive: 0xd92626,
    emissiveIntensity: 1.9,
    roughness: 0.25,
  });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), ledMat);
  led.position.set(0.1, 0.055, 0.162);
  const ledSprite = makeGlowSprite(0xff332b, 0.24, 0.52);
  ledSprite.position.set(0.1, 0.055, 0.185);

  g.add(box, face, plate, slot, leverPivot, led, ledSprite);
  disableShadowsOnTree(g);
  return { group: g, leverPivot, ledMat, ledSprite };
}

/**
 * Clean Elevator Power Status & Call Button Panel (replaces old Fuse Panel at Elevator Lobby)
 */
export function buildElevatorCallPanel(kit, makeGlowSprite) {
  const g = new THREE.Group();

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.1), kit.darkSteel);
  box.position.z = 0.05;
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.02), kit.chippedSteel);
  face.position.z = 0.105;

  const titleTex = createWeatheredSignTexture('ELEVATOR CALL', {
    bg: '#19201e',
    fg: '#ccd6cf',
    border: '#49544e',
    accent: '#2b3833',
  });
  const titlePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.08, 0.012),
    new THREE.MeshStandardMaterial({ map: titleTex, roughness: 0.72, metalness: 0.15 })
  );
  titlePlate.position.set(0, 0.18, 0.12);

  // Status indicator bar (RED = NO POWER -> GREEN = POWERED)
  const statusMat = new THREE.MeshStandardMaterial({
    color: 0x3a0c0c,
    emissive: 0xd92626,
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });
  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.045, 0.02), statusMat);
  statusBar.position.set(0, 0.075, 0.12);

  // Square illuminated Call Button
  const btnBezel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.025), kit.darkSteel);
  btnBezel.position.set(0, -0.09, 0.118);
  const btnMat = new THREE.MeshStandardMaterial({
    color: 0x2a1414,
    emissive: 0x8a1c1c,
    emissiveIntensity: 0.8,
    roughness: 0.35,
  });
  const btnCap = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.03), btnMat);
  btnCap.position.set(0, -0.09, 0.13);

  const ledSprite = makeGlowSprite(0xff3028, 0.3, 0.52);
  ledSprite.position.set(0, 0.075, 0.15);

  g.add(box, face, titlePlate, statusBar, btnBezel, btnCap, ledSprite);
  disableShadowsOnTree(g);
  return { group: g, statusMat, btnMat, ledSprite };
}
