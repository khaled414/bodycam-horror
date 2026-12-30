import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE_URL = import.meta.env.BASE_URL || './';
const MONSTER_GLTF_URL = `${BASE_URL}models/monster-spider/lexor2.gltf`;

// Single-fetch promise cache so lexor2.gltf + lexor2.bin + PNGs are fetched strictly ONCE
let monsterGltfPromise = null;
const gltfLoader = new GLTFLoader();

function loadMonsterGLTFOnce() {
  if (!monsterGltfPromise) {
    monsterGltfPromise = gltfLoader
      .loadAsync(MONSTER_GLTF_URL)
      .catch((err) => {
        console.warn('[Monster] Failed to load lexor2.gltf:', err);
        return null;
      });
  }
  return monsterGltfPromise;
}

const MONSTER_RADIUS = 0.42;
const TARGET_HEIGHT = 1.86; // Fits cleanly through 1.72m x 2.34m double-leaf doorways
const CATCH_DISTANCE = 1.2;
const DETECT_TELEGRAPH_TIME = 0.65;
const LOS_LOSS_MEMORY = 3.6;
const INVESTIGATE_SCAN_TIME = 3.8;

// OPERATIVE (Normal) baseline speeds (scaled dynamically by active Difficulty preset!)
const BASE_PATROL_SPEED = 2.05;
const BASE_INVESTIGATE_SPEED = 2.45;
const BASE_CHASE_SPEED = 3.55;

// 6 Curated Safe Randomized Spawn Candidates (all strictly >= 18m from Entry Hall & outside locked rooms)
export const MONSTER_SPAWN_CANDIDATES = [
  { col: 9, row: 5, name: 'NORTH CROSS CORRIDOR' }, // ~25.6m
  { col: 7, row: 7, name: 'CENTRAL WARD WEST' },    // ~20.2m
  { col: 11, row: 7, name: 'CENTRAL WARD EAST' },   // ~20.2m
  { col: 13, row: 5, name: 'EAST CORRIDOR NORTH' }, // ~28.6m
  { col: 5, row: 5, name: 'WEST CORRIDOR NORTH' },  // ~28.6m
  { col: 5, row: 2, name: 'EXAM 01 OUTER CORNER' }, // ~37.4m
];

const PATROL_WAYPOINTS = [
  { col: 9, row: 5 },
  { col: 5, row: 5 },
  { col: 5, row: 9 },
  { col: 7, row: 7 },
  { col: 11, row: 7 },
  { col: 13, row: 5 },
  { col: 9, row: 1 },
  { col: 13, row: 9 },
  { col: 13, row: 13 },
  { col: 5, row: 13 },
  { col: 2, row: 2 },
  { col: 2, row: 13 },
];

// --- Cached Procedural Horror Textures (generated ONCE at module init, zero runtime allocations!) ---
let cachedChitinMaps = null;
let cachedIchorDecalTex = null;
let cachedSporeTex = null;

function getChitinHorrorMaps() {
  if (cachedChitinMaps) return cachedChitinMaps;
  const size = 256;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  function hash(x, y, s) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Organic wet-chitin streaks & mottled dried-ichor folds
      const sx = Math.floor(x / 8);
      const sy = Math.floor(y / 14);
      const coarse = hash(sx, sy, 31) * 0.5 + hash(Math.floor(x / 4), Math.floor(y / 6), 97) * 0.3 + hash(x, y, 173) * 0.2;
      const vein = Math.sin(x * 0.17 + coarse * 5.2) * Math.cos(y * 0.11 - coarse * 4.1);
      // Roughness ranges from glistening wet 0.26 (66) to crusty dry grime 0.86 (220)
      const roughByte = Math.max(66, Math.min(225, Math.round(148 + vein * 54 + (coarse - 0.5) * 62)));
      const bumpByte = Math.max(20, Math.min(240, Math.round(128 + vein * 72 + (coarse - 0.5) * 58)));
      const idx = (y * size + x) * 4;
      rImg.data[idx] = roughByte;
      rImg.data[idx + 1] = roughByte;
      rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;

      bImg.data[idx] = bumpByte;
      bImg.data[idx + 1] = bumpByte;
      bImg.data[idx + 2] = bumpByte;
      bImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const roughMap = new THREE.CanvasTexture(rCanvas);
  roughMap.wrapS = THREE.RepeatWrapping;
  roughMap.wrapT = THREE.RepeatWrapping;
  roughMap.repeat.set(3, 3);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);

  cachedChitinMaps = { roughMap, bumpMap };
  return cachedChitinMaps;
}

/**
 * Jagged dark glistening ichor & claw-scuff floor decal texture (ZERO circles/polka-dots!)
 */
function getIchorDecalTexture() {
  if (cachedIchorDecalTex) return cachedIchorDecalTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Three jagged spider-claw drag scuffs + dark smeared ichor streaks
  ctx.lineCap = 'round';
  const streaks = [
    { x0: 26, y0: 24, x1: 42, y1: 102, w: 6 },
    { x0: 62, y0: 14, x1: 66, y1: 112, w: 8 },
    { x0: 98, y0: 28, x1: 84, y1: 98, w: 5.5 },
  ];
  for (const s of streaks) {
    const grad = ctx.createLinearGradient(s.x0, s.y0, s.x1, s.y1);
    grad.addColorStop(0, 'rgba(18, 6, 6, 0.0)');
    grad.addColorStop(0.25, 'rgba(26, 7, 7, 0.72)');
    grad.addColorStop(0.75, 'rgba(16, 4, 4, 0.56)');
    grad.addColorStop(1, 'rgba(12, 4, 4, 0.0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(s.x0, s.y0);
    ctx.quadraticCurveTo((s.x0 + s.x1) * 0.5 + 5, (s.y0 + s.y1) * 0.5, s.x1, s.y1);
    ctx.stroke();
  }

  // Fine jagged lateral ichor drag wisps
  ctx.strokeStyle = 'rgba(38, 10, 10, 0.45)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    const y = 32 + i * 11;
    ctx.beginPath();
    ctx.moveTo(30 + (i % 3) * 14, y);
    ctx.lineTo(78 + ((i + 1) % 3) * 8, y + 6);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedIchorDecalTex = tex;
  return tex;
}

function getDarkSporeTexture() {
  if (cachedSporeTex) return cachedSporeTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(18, 10, 12, 0.65)');
  g.addColorStop(0.45, 'rgba(28, 14, 16, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSporeTex = tex;
  return tex;
}

/**
 * Spider Monster AI & Upgraded Animated `lexor2.gltf` Horror Entity
 * - Randomized safe spawn selection across 6 locations (Host picks & syncs to Guest)
 * - 7 distinct layered animation states (Armature.001Action + procedural bone overlays)
 * - Wet-chitin/ichor PBR contrast, head eye-glint cluster, swaying bio-tendrils, pooled spores & claw decals
 * - Calibrated 0.62m head-bone jumpscare framing + reused idle PointLight face strobe (ZERO runtime light adds!)
 * - Clean 3-tier Difficulty preset scaling (`RECRUIT`, `OPERATIVE`, `NIGHTMARE`)
 */
export function createSpiderMonster({
  scene,
  map,
  throwables,
  audio,
  getPlayerTargets,
  onCatchPlayer,
  onDoorForced,
  onAssetLoaded,
}) {
  const root = new THREE.Group();
  root.name = 'SpiderMonster';
  scene.add(root);

  const modelPivot = new THREE.Group();
  root.add(modelPivot);

  // Permanently mounted reusable light (visible = true ALWAYS, intensity = 0 when idle!)
  // Reused for BOTH EMP electric stun cyan flash AND close-up jumpscare face illumination (ZERO shader recompiles!)
  const stunLight = new THREE.PointLight(0x74dfff, 0, 7.5, 2.0);
  stunLight.position.set(0, 1.35, 0.35);
  stunLight.castShadow = false;
  stunLight.visible = true;
  root.add(stunLight);

  // --- Pre-Allocated Pooled Dark Spore/Mist Trail around Monster (14 sprites, zero GC) ---
  const sporeCount = 14;
  const sporeMat = new THREE.SpriteMaterial({
    map: getDarkSporeTexture(),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const spores = [];
  for (let i = 0; i < sporeCount; i++) {
    const sp = new THREE.Sprite(sporeMat);
    const sc = 0.28 + (i % 4) * 0.12;
    sp.scale.set(sc, sc, 1);
    sp.frustumCulled = false;
    root.add(sp);
    spores.push({
      sprite: sp,
      angle: (i / sporeCount) * Math.PI * 2,
      radius: 0.32 + (i % 5) * 0.14,
      baseY: 0.35 + (i % 6) * 0.24,
      speed: 0.65 + (i % 4) * 0.28,
      phase: i * 1.37,
    });
  }

  // --- Pre-Allocated Pooled Wet Ichor / Claw-Scuff Floor Decals (10 meshes, zero GC) ---
  const MAX_DECALS = 10;
  const DECAL_LIFETIME = 14.0;
  const decalGroup = new THREE.Group();
  decalGroup.name = 'MonsterIchorDecals';
  scene.add(decalGroup);

  const decalGeo = new THREE.PlaneGeometry(0.62, 0.82);
  decalGeo.rotateX(-Math.PI / 2);
  const decalTex = getIchorDecalTexture();
  const decalPool = [];
  let decalCursor = 0;
  let decalDistAccum = 0;

  for (let i = 0; i < MAX_DECALS; i++) {
    const mat = new THREE.MeshStandardMaterial({
      map: decalTex,
      roughness: 0.16, // glossy wet ichor catching flashlight glints!
      metalness: 0.08,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(decalGeo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.frustumCulled = false;
    decalGroup.add(mesh);
    decalPool.push({ active: false, mesh, mat, age: 0 });
  }

  function stampIchorDecal(wx, wz, yaw) {
    const slot = decalPool[decalCursor];
    decalCursor = (decalCursor + 1) % MAX_DECALS;
    slot.active = true;
    slot.age = 0;
    slot.mesh.visible = true;
    slot.mesh.position.set(wx, 0.011, wz);
    slot.mesh.rotation.y = yaw + (Math.random() - 0.5) * 0.35;
    slot.mat.opacity = 0.78;
  }

  function updateDecals(dt) {
    for (let i = 0; i < decalPool.length; i++) {
      const d = decalPool[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= DECAL_LIFETIME) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const fade = d.age > DECAL_LIFETIME * 0.55 ? 1 - (d.age - DECAL_LIFETIME * 0.55) / (DECAL_LIFETIME * 0.45) : 1;
      d.mat.opacity = 0.78 * fade;
    }
  }

  // --- Skeleton & Horror Accents References ---
  let mixer = null;
  let mainAction = null;
  let eyeMaterial = null;
  let extraEyeMat = null;
  let headBone = null;
  let neckBone = null;
  let spineBone = null;
  let spine2Bone = null;
  let leftArmBone = null;
  let rightArmBone = null;
  const bioTendrils = [];
  let modelLoaded = false;

  // --- Difficulty Multipliers (Default = OPERATIVE) ---
  let diff = {
    id: 'operative',
    speedMult: 1.0,
    detectMult: 1.0,
    hearMult: 1.0,
    empStun: 1.5,
    empSlow: 4.5,
    doorBash: 1.0,
  };

  // --- Randomized Safe Spawn State ---
  let spawnIndex = Math.floor(Math.random() * MONSTER_SPAWN_CANDIDATES.length);
  function getSpawnWorldForIndex(idx) {
    const safeIdx = ((idx % MONSTER_SPAWN_CANDIDATES.length) + MONSTER_SPAWN_CANDIDATES.length) % MONSTER_SPAWN_CANDIDATES.length;
    const c = MONSTER_SPAWN_CANDIDATES[safeIdx];
    return map.gridToWorld(c.col, c.row, 0);
  }

  const position = getSpawnWorldForIndex(spawnIndex);
  let rotationY = 0;

  // Core serializable AI state
  let state = 'PATROL'; // 'PATROL' | 'INVESTIGATE' | 'CHASE' | 'STUNNED' | 'ATTACK'
  let active = true;
  let disarmed = false;
  let alertBoost = 1.0;

  let stunTimer = 0;
  let slowTimer = 0;
  let hitSlowFactor = 1.0;
  let currentSpeedScale = 1.0;
  let actualSpeed = 0;

  let patrolIndex = (spawnIndex + 2) % PATROL_WAYPOINTS.length;
  let currentPath = [];
  let pathIndex = 0;
  let repathTimer = 0;
  let doorForceTimer = 0;
  let doorSecondPoundDone = false;
  let doorBashPulse = 0;
  let pendingDoor = null;
  let telegraphTimer = 0;
  let postDownGraceTimer = 0;

  // Remote interpolation state (used ONLY on Guest receiving ~19Hz snapshots from Host)
  const remoteTargetPos = position.clone();
  let remoteTargetYaw = 0;
  let prevRemoteState = 'PATROL';
  let remoteTelegraphTimer = 0;
  let remoteDoorBashPulse = 0;

  const targetPos = new THREE.Vector3(position.x, 0, position.z);
  const lastKnownPos = new THREE.Vector3();
  let hasTargetPos = false;
  let losLostTimer = 0;
  let scanTimer = 0;
  let stepAccum = 0;
  let distanceToNearest = 999;
  let inspectFrozen = false;

  // Reusable scratch math objects (zero per-frame allocations!)
  const tmpHead = new THREE.Vector3();
  const tmpBoneQuat = new THREE.Quaternion();
  const tmpBoneEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpColorPatrol = new THREE.Color(0xebd8b8);
  const tmpColorChase = new THREE.Color(0xff3028);
  const tmpColorStun = new THREE.Color(0x6ee6ff);
  const tmpColorJumpscareWhite = new THREE.Color(0xffe0d6);
  const tmpColorJumpscareRed = new THREE.Color(0xff2e24);

  function addBoneOffset(bone, rx, ry, rz) {
    if (!bone) return;
    tmpBoneEuler.set(rx, ry, rz, 'YXZ');
    tmpBoneQuat.setFromEuler(tmpBoneEuler);
    bone.quaternion.multiply(tmpBoneQuat);
  }

  // Load `lexor2.gltf` strictly ONCE and attach procedural horror upgrades
  const ready = loadMonsterGLTFOnce().then((gltf) => {
    if (typeof onAssetLoaded === 'function') onAssetLoaded('monster_spider');
    if (!gltf) return false;

    const model = gltf.scene;
    model.updateMatrixWorld(true);

    const csGrp = model.getObjectByName('cs_grp');
    if (csGrp) csGrp.visible = false;

    const rawBox = new THREE.Box3().setFromObject(model);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const scale = rawSize.y > 0.1 ? TARGET_HEIGHT / rawSize.y : 0.89;

    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    model.position.set(-scaledCenter.x, -scaledBox.min.y, 0.28);

    const { roughMap, bumpMap } = getChitinHorrorMaps();

    model.traverse((obj) => {
      if (obj.isBone) {
        if (obj.name === 'mixamorig:Head') headBone = obj;
        else if (obj.name === 'mixamorig:Neck') neckBone = obj;
        else if (obj.name === 'mixamorig:Spine') spineBone = obj;
        else if (obj.name === 'mixamorig:Spine2') spine2Bone = obj;
        else if (obj.name === 'mixamorig:LeftArm') leftArmBone = obj;
        else if (obj.name === 'mixamorig:RightArm') rightArmBone = obj;
      }
      if (!obj.isMesh) return;
      obj.castShadow = false;
      obj.receiveShadow = true;
      if (obj.isSkinnedMesh) {
        obj.frustumCulled = false;
      }

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.name === 'Material') {
          eyeMaterial = m;
          m.color.setHex(0xffffff);
          m.emissive.copy(tmpColorPatrol);
          m.emissiveIntensity = 2.0;
          m.roughness = 0.16;
          m.metalness = 0.0;
        } else {
          // Upgraded wet-chitin / dried-blood grime PBR contrast (catches glistening flashlight highlights!)
          if (m.color) m.color.setHex(0x9a8f8c);
          m.roughnessMap = roughMap;
          m.roughness = 1.0; // modulated 0.26..0.86 by wet-chitin roughMap
          m.bumpMap = bumpMap;
          m.bumpScale = 0.032;
          m.metalness = 0.24;
          if ('envMapIntensity' in m) {
            m.envMapIntensity = 0.72;
          }
        }
        m.needsUpdate = true;
      }
    });

    modelPivot.add(model);

    // --- Procedural Horror Accents: Clustered Spider Micro-Eyes Seated Exactly on Brow/Temples ---
    extraEyeMat = new THREE.MeshStandardMaterial({
      color: 0xffc8b8,
      emissive: 0xebd8b8,
      emissiveIntensity: 1.85,
      roughness: 0.15,
      metalness: 0.0,
    });
    model.updateMatrixWorld(true);
    const eyeAnchor = headBone || modelPivot;
    const microEyeGeo = new THREE.SphereGeometry(headBone ? 0.0065 / scale : 0.0065, 6, 6);
    // Exact verified raw-glTF brow/temple coordinates around acc 0 eyes (X in [-0.047,+0.040], Y=1.90, Z=+0.09)
    const rawEyeOffsets = [
      [-0.056, 1.918, 0.088],
      [0.056, 1.918, 0.088],
      [-0.072, 1.886, 0.072],
      [0.072, 1.886, 0.072],
      [-0.026, 1.936, 0.094],
      [0.026, 1.936, 0.094],
    ];
    const tmpEyeW = new THREE.Vector3();
    for (const [rx, ry, rz] of rawEyeOffsets) {
      // Transform from raw glTF coordinates -> modelPivot space -> headBone exact local space!
      tmpEyeW.set(
        rx * scale + model.position.x,
        ry * scale + model.position.y,
        rz * scale + model.position.z
      );
      if (headBone) {
        headBone.worldToLocal(tmpEyeW);
      }
      const dot = new THREE.Mesh(microEyeGeo, extraEyeMat);
      dot.position.copy(tmpEyeW);
      dot.castShadow = false;
      dot.receiveShadow = false;
      eyeAnchor.add(dot);
    }

    // 6 Delicate dark hanging bio-tendrils / fleshy cables attached to upper torso/spine2
    const tendrilMat = new THREE.MeshStandardMaterial({
      color: 0x1a1314,
      roughness: 0.34,
      metalness: 0.18,
      envMapIntensity: 0.65,
    });
    const tendrilGeo = new THREE.CylinderGeometry(0.009, 0.003, 0.44, 5);
    tendrilGeo.translate(0, -0.22, 0);

    const tendrilAnchor = spine2Bone || modelPivot;
    const rawTendrilSpots = [
      { x: -0.24, y: 1.56, z: -0.05, phase: 0.2 },
      { x: 0.24, y: 1.56, z: -0.05, phase: 1.4 },
      { x: -0.17, y: 1.62, z: -0.14, phase: 2.6 },
      { x: 0.17, y: 1.62, z: -0.14, phase: 3.8 },
      { x: -0.1, y: 1.44, z: -0.16, phase: 4.9 },
      { x: 0.1, y: 1.44, z: -0.16, phase: 5.7 },
    ];
    for (const ts of rawTendrilSpots) {
      tmpEyeW.set(
        ts.x * scale + model.position.x,
        ts.y * scale + model.position.y,
        ts.z * scale + model.position.z
      );
      if (spine2Bone) {
        spine2Bone.worldToLocal(tmpEyeW);
      }
      const m = new THREE.Mesh(tendrilGeo, tendrilMat);
      if (spine2Bone) m.scale.setScalar(1 / scale);
      m.position.copy(tmpEyeW);
      m.castShadow = false;
      m.receiveShadow = true;
      tendrilAnchor.add(m);
      bioTendrils.push({ mesh: m, phase: ts.phase });
    }

    // Wire THREE.AnimationMixer on the only full-duration clip (Armature.001Action: 3.333s, 61 channels;
    // the other 2 Mixamo layers are 0.03s / 0.00s static poses — procedural bone overlays add 7 distinct states!)
    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(model);
      const primaryClip =
        gltf.animations.find((a) => a.name === 'Armature.001Action') ||
        gltf.animations.reduce((best, cur) => (cur.duration > best.duration ? cur : best), gltf.animations[0]);

      if (primaryClip && primaryClip.duration > 0.2) {
        mainAction = mixer.clipAction(primaryClip);
        mainAction.setLoop(THREE.LoopRepeat, Infinity);
        mainAction.play();
      }
    }

    modelLoaded = true;
    return true;
  });

  function setDifficulty(preset) {
    if (!preset) return;
    diff = {
      id: preset.id || 'operative',
      speedMult: preset.speedMult ?? 1.0,
      detectMult: preset.detectMult ?? 1.0,
      hearMult: preset.hearMult ?? 1.0,
      empStun: preset.empStun ?? 1.5,
      empSlow: preset.empSlow ?? 4.5,
      doorBash: preset.doorBash ?? 1.0,
    };
  }

  function setState(nextState) {
    if (state === nextState) return;
    const prev = state;
    state = nextState;
    if (nextState === 'CHASE' && prev !== 'CHASE' && prev !== 'ATTACK') {
      telegraphTimer = DETECT_TELEGRAPH_TIME;
      if (audio) audio.playMonsterDetect(position);
    }
  }

  function computePathToWorld(wx, wz) {
    const start = map.worldToGrid(position.x, position.z);
    const goal = map.worldToGrid(wx, wz);

    let gc = goal.col;
    let gr = goal.row;
    if (!map.isCellPassableForMonster(gc, gr, false)) {
      const neighbors = map.getWalkableNeighbors(gc, gr, false);
      let found = false;
      for (const n of neighbors) {
        if (map.isCellPassableForMonster(n.col, n.row, false)) {
          gc = n.col;
          gr = n.row;
          found = true;
          break;
        }
      }
      if (!found) return false;
    }

    const path = map.findPathAStar(start.col, start.row, gc, gr, { allowLockedDoors: false });
    if (!path) return false;
    currentPath = path;
    pathIndex = 0;
    return true;
  }

  function pickNextPatrolWaypoint() {
    for (let tries = 0; tries < PATROL_WAYPOINTS.length; tries++) {
      const wp = PATROL_WAYPOINTS[patrolIndex % PATROL_WAYPOINTS.length];
      patrolIndex = (patrolIndex + 1) % PATROL_WAYPOINTS.length;
      if (!map.isCellPassableForMonster(wp.col, wp.row, false)) continue;
      const world = map.gridToWorld(wp.col, wp.row, 0);
      if (computePathToWorld(world.x, world.z)) {
        targetPos.copy(world);
        hasTargetPos = true;
        return;
      }
    }
  }

  // --- External Event Hooks ---
  function handleNoiseEvent(worldPos, soundRadius, { priority = false } = {}) {
    if (!active || disarmed || state === 'ATTACK') return;
    const effectiveRadius = soundRadius * (priority ? 1.0 : diff.hearMult);
    const dist = Math.hypot(worldPos.x - position.x, worldPos.z - position.z);
    if (dist > effectiveRadius) return;

    if (state === 'CHASE' && losLostTimer < 1.2 && !priority) return;

    targetPos.set(worldPos.x, 0, worldPos.z);
    hasTargetPos = true;
    scanTimer = INVESTIGATE_SCAN_TIME;
    if (state !== 'STUNNED') {
      setState('INVESTIGATE');
      computePathToWorld(targetPos.x, targetPos.z);
    }
  }

  function handleThrowImpact(payload) {
    if (!active || disarmed || state === 'ATTACK') return;
    const dx = payload.position.x - position.x;
    const dz = payload.position.z - position.z;
    const dist = Math.hypot(dx, dz);

    if (payload.type === 'emp_flare') {
      const blastHitRadius = (payload.radius || 4.5) + 0.55;
      if (dist <= blastHitRadius) {
        const stunDur = diff.empStun;
        const slowDur = diff.empSlow;
        stunTimer = Math.max(stunTimer, stunDur);
        slowTimer = Math.max(slowTimer, stunDur + slowDur);
        hitSlowFactor = Math.min(hitSlowFactor, payload.slowFactor || 0.28);
        setState('STUNNED');
        if (audio) audio.playMonsterEmpStun(position);
      } else if (dist <= (payload.soundRadius || 12.0)) {
        handleNoiseEvent(payload.position, payload.soundRadius || 12.0);
      }
    } else if (payload.type === 'bottle') {
      if (dist <= (payload.directHitRadius || 1.4) + 0.25) {
        slowTimer = Math.max(slowTimer, payload.directHitSlowDuration || 2.0);
        hitSlowFactor = Math.min(hitSlowFactor, payload.slowFactor || 0.5);
      }
      handleNoiseEvent(payload.position, payload.soundRadius || 18.0, { priority: true });
    }
  }

  if (throwables) {
    throwables.registerThrowImpactListener(handleThrowImpact);
  }

  function notifyPlayerNoise(worldPos, radius = 8.0) {
    handleNoiseEvent(worldPos, radius, { priority: false });
  }

  function notifyPowerRestored() {
    alertBoost = 1.18;
    const genCell = map.gridToWorld(15, 2, 0);
    handleNoiseEvent(genCell, 120.0, { priority: true });
  }

  function selectBestVisibleTarget() {
    const targets = typeof getPlayerTargets === 'function' ? getPlayerTargets() : [];
    let best = null;
    let bestDist = Infinity;
    let nearestAnyDist = Infinity;

    const fwdX = Math.sin(rotationY);
    const fwdZ = Math.cos(rotationY);

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || !t.isAlive || t.isEscaped) continue;

      const dx = t.position.x - position.x;
      const dz = t.position.z - position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < nearestAnyDist) nearestAnyDist = dist;

      let detectRange;
      if (t.flashlightOn && !t.isCrouching) detectRange = 9.5;
      else if (t.flashlightOn && t.isCrouching) detectRange = 7.0;
      else if (!t.flashlightOn && !t.isCrouching) detectRange = 4.8;
      else detectRange = 3.0;

      detectRange *= diff.detectMult;
      if (alertBoost > 1.0) detectRange *= 1.1;
      if (dist > detectRange) continue;

      const nx = dx / (dist || 1);
      const nz = dz / (dist || 1);
      const dot = nx * fwdX + nz * fwdZ;
      const closeSenseDist = (t.isCrouching ? 0.95 : 1.5) * diff.detectMult;
      const inCone = dot > -0.18 || dist <= closeSenseDist || state === 'CHASE';
      if (!inCone) continue;

      if (map.hasLineOfSight(position.x, position.z, t.position.x, t.position.z, { maxDist: detectRange + 0.5 })) {
        if (dist < bestDist) {
          bestDist = dist;
          best = { target: t, dist };
        }
      }
    }

    distanceToNearest = nearestAnyDist;
    return best;
  }

  function steerToward(wx, wz, moveSpeed, dt) {
    const dx = wx - position.x;
    const dz = wz - position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.04) {
      actualSpeed = 0;
      return true;
    }

    const aheadX = position.x + (dx / dist) * Math.min(dist, 1.35);
    const aheadZ = position.z + (dz / dist) * Math.min(dist, 1.35);
    const aheadCell = map.worldToGrid(aheadX, aheadZ);
    const door = map.getDoorAtCell(aheadCell.col, aheadCell.row);
    if (door && !door.isOpen) {
      if (door.isLocked) {
        actualSpeed = 0;
        currentPath = [];
        return false;
      }
      pendingDoor = door;
      doorForceTimer = diff.doorBash;
      doorSecondPoundDone = false;
      doorBashPulse = 1.0;
      door.rattle();
      if (audio) audio.playMonsterDoorPound(door.interactPos);
      actualSpeed = 0;
      const doorYaw = Math.atan2(door.interactPos.x - position.x, door.interactPos.z - position.z);
      rotationY = lerpAngle(rotationY, doorYaw, 1 - Math.exp(-10 * dt));
      return false;
    }

    const step = Math.min(dist, moveSpeed * dt);
    const prevX = position.x;
    const prevZ = position.z;
    position.x += (dx / dist) * step;
    position.z += (dz / dist) * step;
    map.resolveCircleCollision(position, MONSTER_RADIUS);

    actualSpeed = Math.hypot(position.x - prevX, position.z - prevZ) / Math.max(dt, 1e-4);

    const desiredYaw = Math.atan2(dx, dz);
    rotationY = lerpAngle(rotationY, desiredYaw, 1 - Math.exp(-9.5 * dt));

    return dist <= 0.35;
  }

  function lerpAngle(a, b, t) {
    let diffAng = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diffAng < -Math.PI) diffAng += Math.PI * 2;
    return a + diffAng * t;
  }

  function followCurrentPath(moveSpeed, dt) {
    if (!currentPath || pathIndex >= currentPath.length) {
      actualSpeed = 0;
      return true;
    }

    if (pathIndex + 1 < currentPath.length) {
      const nextCell = currentPath[pathIndex + 1];
      const nextW = map.gridToWorld(nextCell.col, nextCell.row, 0);
      const doorNext = map.getDoorAtCell(nextCell.col, nextCell.row);
      if (
        (!doorNext || doorNext.isOpen) &&
        map.hasLineOfSight(position.x, position.z, nextW.x, nextW.z, { maxDist: 6.5 })
      ) {
        const curCell = currentPath[pathIndex];
        const doorCur = map.getDoorAtCell(curCell.col, curCell.row);
        if (!doorCur) pathIndex += 1;
      }
    }

    const wpCell = currentPath[pathIndex];
    const wpWorld = map.gridToWorld(wpCell.col, wpCell.row, 0);
    const reached = steerToward(wpWorld.x, wpWorld.z, moveSpeed, dt);
    if (reached) pathIndex += 1;
    return pathIndex >= currentPath.length;
  }

  function updateVisualsAndAudio(dt, elapsed) {
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;

    const isStunned = state === 'STUNNED' || stunTimer > 0;
    const isChasing = state === 'CHASE' || state === 'ATTACK';
    const activeTelegraph = telegraphTimer > 0 || remoteTelegraphTimer > 0;
    const activeBash = doorForceTimer > 0 || doorBashPulse > 0.02 || remoteDoorBashPulse > 0.02;

    if (doorBashPulse > 0) doorBashPulse = Math.max(0, doorBashPulse - dt * 2.8);
    if (remoteDoorBashPulse > 0) remoteDoorBashPulse = Math.max(0, remoteDoorBashPulse - dt * 2.8);
    if (remoteTelegraphTimer > 0) remoteTelegraphTimer = Math.max(0, remoteTelegraphTimer - dt);

    // 1) Base AnimationMixer speed scaled to state & slowFactor
    if (mixer && mainAction) {
      if (isStunned) {
        mainAction.timeScale = 0.05;
      } else if (state === 'ATTACK') {
        mainAction.timeScale = 3.1;
      } else if (activeTelegraph) {
        mainAction.timeScale = 2.0;
      } else if (activeBash) {
        mainAction.timeScale = 1.6;
      } else if (actualSpeed > 0.12) {
        const speedNorm = actualSpeed / BASE_PATROL_SPEED;
        mainAction.timeScale = Math.max(0.35, Math.min(2.35, speedNorm * 1.15));
      } else {
        mainAction.timeScale = 0.42;
      }
      mixer.update(dt);
    }

    // 2) Expressive Procedural Bone Overlays (7 distinct readable horror states on top of AnimationMixer!)
    if (isStunned) {
      // EMP_STUN: violent rapid spastic shiver & arched recoil twitch
      const jitterX = (Math.random() - 0.5) * 0.075;
      const jitterZ = (Math.random() - 0.5) * 0.075;
      modelPivot.position.set(jitterX, Math.abs(Math.sin(elapsed * 42)) * 0.04, jitterZ);
      modelPivot.rotation.set(-0.14 + Math.sin(elapsed * 38) * 0.08, Math.cos(elapsed * 47) * 0.14, Math.sin(elapsed * 53) * 0.1);
      addBoneOffset(spineBone, -0.22 + Math.sin(elapsed * 48) * 0.12, 0, Math.cos(elapsed * 51) * 0.1);
      addBoneOffset(headBone, -0.28 + Math.sin(elapsed * 60) * 0.18, Math.cos(elapsed * 55) * 0.24, Math.sin(elapsed * 65) * 0.22);
      addBoneOffset(leftArmBone, -0.4 + Math.sin(elapsed * 52) * 0.25, 0, 0.35);
      addBoneOffset(rightArmBone, -0.4 + Math.cos(elapsed * 52) * 0.25, 0, -0.35);

      stunLight.color.copy(tmpColorStun);
      stunLight.position.set(0, 1.35, 0.35);
      stunLight.intensity = 6.5 + Math.sin(elapsed * 44) * 3.5;
    } else if (state === 'ATTACK') {
      // ATTACK / JUMPSCARE: fierce forward claw lunge & snapping head filling chest-cam lens + face strobe light!
      modelPivot.position.set(
        (Math.random() - 0.5) * 0.032,
        Math.sin(elapsed * 46) * 0.022,
        Math.sin(elapsed * 32) * 0.028
      );
      modelPivot.rotation.set(
        0.08 + Math.sin(elapsed * 36) * 0.06,
        (Math.random() - 0.5) * 0.08,
        Math.sin(elapsed * 44) * 0.09
      );
      addBoneOffset(spine2Bone, 0.18, 0, Math.sin(elapsed * 38) * 0.08);
      addBoneOffset(headBone, -0.06 + Math.sin(elapsed * 48) * 0.1, (Math.random() - 0.5) * 0.12, Math.sin(elapsed * 42) * 0.14);
      // Aggressive reaching claw swipes toward camera
      const clawWave = Math.sin(elapsed * 26);
      addBoneOffset(leftArmBone, -0.95 + clawWave * 0.42, 0.25, 0.15);
      addBoneOffset(rightArmBone, -0.95 - clawWave * 0.42, -0.25, -0.15);

      // Reused permanently-mounted light provides dramatic moody horror rim/key lighting on the face
      // (tuned cleanly for 0.62m inverse-square falloff -> sharp skull detail + glowing crimson eyes, ZERO white blowout!)
      const strobeHigh = Math.sin(elapsed * 54) > -0.1;
      stunLight.color.copy(strobeHigh ? tmpColorJumpscareRed : tmpColorJumpscareWhite);
      stunLight.position.set(-0.26, 1.88, 0.88);
      stunLight.intensity = strobeHigh ? 2.1 : 1.15;
    } else if (activeTelegraph) {
      // TELEGRAPH (0.65s pre-chase): abrupt stop, hunched twitch, head snaps upward/forward toward player
      modelPivot.position.set((Math.random() - 0.5) * 0.028, -0.04, 0);
      modelPivot.rotation.set(0.14, Math.sin(elapsed * 50) * 0.06, Math.cos(elapsed * 44) * 0.05);
      addBoneOffset(spineBone, 0.28, 0, 0);
      addBoneOffset(neckBone, -0.22, 0, 0);
      addBoneOffset(headBone, -0.16, Math.sin(elapsed * 56) * 0.09, Math.cos(elapsed * 49) * 0.15);
      addBoneOffset(leftArmBone, -0.35, 0, 0.22);
      addBoneOffset(rightArmBone, -0.35, 0, -0.22);
      stunLight.intensity = 0;
    } else if (activeBash) {
      // DOOR_BASH: visible upper-body & dual-arm lunging slam cycle synced to each door thud
      const p = Math.max(doorBashPulse, remoteDoorBashPulse);
      const lunge = Math.sin(p * Math.PI);
      modelPivot.position.set(0, -lunge * 0.05, lunge * 0.16);
      modelPivot.rotation.set(0.12 + lunge * 0.22, 0, 0);
      addBoneOffset(spine2Bone, 0.15 + lunge * 0.35, 0, 0);
      addBoneOffset(leftArmBone, -0.65 - lunge * 0.55, 0.15, 0);
      addBoneOffset(rightArmBone, -0.65 - lunge * 0.55, -0.15, 0);
      stunLight.intensity = 0;
    } else if (state === 'CHASE') {
      // CHASE: faster hunched aggressive predatory lunge stride + erratic head jitter
      const moveAmt = Math.min(1, actualSpeed / BASE_PATROL_SPEED);
      const bobY = Math.abs(Math.sin(elapsed * 11.4)) * 0.06 * moveAmt;
      const swayZ = Math.sin(elapsed * 5.7) * 0.055 * moveAmt;
      modelPivot.position.set(0, bobY - 0.03, 0);
      modelPivot.rotation.set(0.15, 0, swayZ);
      addBoneOffset(spineBone, 0.24, 0, swayZ * 0.6);
      addBoneOffset(headBone, -0.14 + Math.sin(elapsed * 24) * 0.04, Math.sin(elapsed * 19) * 0.08, Math.cos(elapsed * 21) * 0.12);
      addBoneOffset(leftArmBone, -0.45 + Math.sin(elapsed * 11.4) * 0.28, 0, 0.12);
      addBoneOffset(rightArmBone, -0.45 - Math.sin(elapsed * 11.4) * 0.28, 0, -0.12);
      stunLight.intensity = 0;
    } else if (state === 'INVESTIGATE' && actualSpeed < 0.25) {
      // INVESTIGATE (scan): pause-and-scan jerky snapped head turns looking left/right down corridors
      const snapWave = Math.tanh(Math.sin(elapsed * 2.1) * 3.8); // crisp eerie jerky head snaps!
      modelPivot.position.set(0, Math.sin(elapsed * 2.6) * 0.014, 0);
      modelPivot.rotation.set(0.06, 0, 0);
      addBoneOffset(neckBone, 0.06, snapWave * 0.34, 0);
      addBoneOffset(headBone, 0.04, snapWave * 0.42, snapWave * 0.18);
      stunLight.intensity = 0;
    } else {
      // PATROL: slow creepy stalking sway + subtle cocked head tilt
      const moveAmt = Math.min(1, actualSpeed / BASE_PATROL_SPEED);
      const bobY = Math.abs(Math.sin(elapsed * 6.4)) * 0.048 * moveAmt;
      const swayZ = Math.sin(elapsed * 3.2) * 0.04 * moveAmt;
      modelPivot.position.set(0, bobY, 0);
      modelPivot.rotation.set(0.04, 0, swayZ);
      addBoneOffset(headBone, 0.03, Math.sin(elapsed * 1.1) * 0.12, Math.sin(elapsed * 1.45) * 0.22);
      stunLight.intensity = 0;
    }

    // 3) Swaying bio-tendrils & orbiting dark spore trail
    const tendrilSpeed = isStunned ? 24 : isChasing ? 9.5 : 3.2;
    const tendrilAmp = isStunned ? 0.38 : isChasing ? 0.24 : 0.11;
    for (let i = 0; i < bioTendrils.length; i++) {
      const bt = bioTendrils[i];
      bt.mesh.rotation.x = 0.18 + Math.sin(elapsed * tendrilSpeed + bt.phase) * tendrilAmp;
      bt.mesh.rotation.z = Math.cos(elapsed * tendrilSpeed * 0.8 + bt.phase) * tendrilAmp * 0.85;
    }

    for (let i = 0; i < spores.length; i++) {
      const sp = spores[i];
      const ang = sp.angle + elapsed * sp.speed;
      sp.sprite.position.set(
        Math.cos(ang) * sp.radius,
        sp.baseY + Math.sin(elapsed * 1.7 + sp.phase) * 0.14,
        Math.sin(ang) * sp.radius - 0.18
      );
    }

    // 4) Eye glow color (main eyes + clustered micro spider eyes)
    const targetEyeColor = isStunned ? tmpColorStun : isChasing || activeTelegraph ? tmpColorChase : tmpColorPatrol;
    const targetEyeInt = isStunned
      ? 1.6 + Math.abs(Math.sin(elapsed * 32)) * 1.6
      : state === 'ATTACK'
        ? 3.4
        : isChasing || activeTelegraph
          ? 2.55
          : 1.9;

    if (eyeMaterial) {
      eyeMaterial.emissive.copy(targetEyeColor);
      eyeMaterial.emissiveIntensity = targetEyeInt;
    }
    if (extraEyeMat) {
      extraEyeMat.emissive.copy(targetEyeColor);
      extraEyeMat.emissiveIntensity = targetEyeInt * 0.92;
    }

    // 5) Wet ichor / claw-scuff floor decals & spatialized skittering footsteps
    updateDecals(dt);
    if (!isStunned && !inspectFrozen && actualSpeed > 0.35 && state !== 'ATTACK') {
      const moved = actualSpeed * dt;
      stepAccum += moved;
      decalDistAccum += moved;
      if (decalDistAccum >= 1.85) {
        decalDistAccum = 0;
        stampIchorDecal(position.x, position.z, rotationY);
      }
      const stepStride = isChasing ? 1.15 : 1.35;
      if (stepAccum >= stepStride) {
        stepAccum = 0;
        if (audio) {
          audio.playMonsterStep(position, Math.min(1, actualSpeed / BASE_CHASE_SPEED), currentSpeedScale);
        }
      }
    }
  }

  function update(dt, elapsed) {
    if (!active) return;

    if (inspectFrozen) {
      actualSpeed = 0;
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    if (slowTimer > 0) {
      slowTimer = Math.max(0, slowTimer - dt);
      if (slowTimer <= 0) hitSlowFactor = 1.0;
    }
    const zoneSlow = throwables ? throwables.querySlowFactorAt(position) : 1.0;
    currentSpeedScale = Math.min(hitSlowFactor, zoneSlow);

    if (stunTimer > 0) {
      stunTimer = Math.max(0, stunTimer - dt);
      actualSpeed = 0;
      if (stunTimer <= 0 && state === 'STUNNED') {
        setState('INVESTIGATE');
        scanTimer = 1.5;
      }
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    if (disarmed || state === 'ATTACK') {
      actualSpeed = 0;
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    // Door bash/rattle sequence (scaled by Difficulty preset!)
    if (doorForceTimer > 0) {
      doorForceTimer = Math.max(0, doorForceTimer - dt);
      actualSpeed = 0;
      if (!doorSecondPoundDone && doorForceTimer <= diff.doorBash * 0.52 && pendingDoor) {
        doorSecondPoundDone = true;
        doorBashPulse = 1.0;
        pendingDoor.rattle();
        if (audio) audio.playMonsterDoorPound(pendingDoor.interactPos);
      }
      if (doorForceTimer <= 0 && pendingDoor) {
        doorBashPulse = 1.0;
        if (pendingDoor.forceOpen()) {
          if (audio) audio.playMonsterDoorForce(pendingDoor.interactPos);
          if (typeof onDoorForced === 'function') onDoorForced(pendingDoor);
        }
        pendingDoor = null;
      }
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    if (postDownGraceTimer > 0) {
      postDownGraceTimer = Math.max(0, postDownGraceTimer - dt);
    }

    const seen = selectBestVisibleTarget();
    if (seen) {
      const { target, dist } = seen;
      lastKnownPos.copy(target.position);
      targetPos.copy(target.position);
      hasTargetPos = true;
      losLostTimer = 0;

      if (dist <= CATCH_DISTANCE && telegraphTimer <= 0 && postDownGraceTimer <= 0) {
        setState('ATTACK');
        actualSpeed = 0;
        rotationY = Math.atan2(target.position.x - position.x, target.position.z - position.z);
        updateVisualsAndAudio(dt, elapsed);
        if (typeof onCatchPlayer === 'function') {
          onCatchPlayer(target);
        }
        return;
      }

      setState('CHASE');
    }

    if (telegraphTimer > 0) {
      telegraphTimer = Math.max(0, telegraphTimer - dt);
      actualSpeed = 0;
      if (hasTargetPos) {
        const faceYaw = Math.atan2(targetPos.x - position.x, targetPos.z - position.z);
        rotationY = lerpAngle(rotationY, faceYaw, 1 - Math.exp(-14 * dt));
      }
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    repathTimer -= dt;

    if (state === 'CHASE') {
      const speed = BASE_CHASE_SPEED * diff.speedMult * alertBoost * currentSpeedScale;
      if (seen) {
        if (
          seen.dist < 5.5 &&
          map.hasLineOfSight(position.x, position.z, seen.target.position.x, seen.target.position.z, { maxDist: 6.0 })
        ) {
          steerToward(seen.target.position.x, seen.target.position.z, speed, dt);
        } else {
          if (repathTimer <= 0 || currentPath.length === 0) {
            repathTimer = 0.35;
            computePathToWorld(seen.target.position.x, seen.target.position.z);
          }
          followCurrentPath(speed, dt);
        }
      } else {
        losLostTimer += dt;
        if (repathTimer <= 0 || currentPath.length === 0) {
          repathTimer = 0.55;
          computePathToWorld(lastKnownPos.x, lastKnownPos.z);
        }
        const reachedLast = followCurrentPath(speed * 0.92, dt);
        if (reachedLast || losLostTimer >= LOS_LOSS_MEMORY) {
          setState('INVESTIGATE');
          scanTimer = INVESTIGATE_SCAN_TIME;
          currentPath = [];
        }
      }
    } else if (state === 'INVESTIGATE') {
      const speed = BASE_INVESTIGATE_SPEED * diff.speedMult * alertBoost * currentSpeedScale;
      if (hasTargetPos && currentPath.length > 0 && pathIndex < currentPath.length) {
        followCurrentPath(speed, dt);
      } else {
        actualSpeed = 0;
        scanTimer -= dt;
        rotationY += Math.sin(elapsed * 1.9) * dt * 0.65;
        if (scanTimer <= 0) {
          setState('PATROL');
          pickNextPatrolWaypoint();
        }
      }
    } else {
      const speed = BASE_PATROL_SPEED * diff.speedMult * alertBoost * currentSpeedScale;
      if (!currentPath || pathIndex >= currentPath.length) {
        pickNextPatrolWaypoint();
      }
      const reached = followCurrentPath(speed, dt);
      if (reached) pickNextPatrolWaypoint();
    }

    updateVisualsAndAudio(dt, elapsed);
  }

  function getHeadWorldPosition(out = tmpHead) {
    root.updateMatrixWorld(true);
    if (headBone) {
      headBone.getWorldPosition(out);
      // Offset slightly toward eyes/face front along monster's forward +Z
      out.x += Math.sin(rotationY) * 0.08;
      out.z += Math.cos(rotationY) * 0.08;
      out.y += 0.06;
      return out;
    }
    return out.set(position.x + Math.sin(rotationY) * 0.34, 1.66, position.z + Math.cos(rotationY) * 0.34);
  }

  function setDisarmed(flag) {
    disarmed = Boolean(flag);
    if (disarmed) {
      actualSpeed = 0;
      stunLight.intensity = 0;
    }
  }

  /**
   * Calibrated Killer Jumpscare Snap:
   * Accounts for lexor2.gltf's +0.28m forward offset so the ACTUAL headBone & glowing crimson eyes
   * sit cleanly ~0.62m directly in front of the camera lens (ZERO near-plane clipping, face fills frame!)
   */
  function snapForJumpscare(cameraPos, cameraForward) {
    let fx = cameraForward.x;
    let fz = cameraForward.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen < 1e-4) {
      fx = 0;
      fz = -1;
    } else {
      fx /= fLen;
      fz /= fLen;
    }

    // Place root ~0.94m ahead, facing straight back at camera (+Z is monster front)
    const initialDist = 0.94;
    position.set(cameraPos.x + fx * initialDist, 0, cameraPos.z + fz * initialDist);
    rotationY = Math.atan2(cameraPos.x - position.x, cameraPos.z - position.z);
    state = 'ATTACK';
    telegraphTimer = 0;
    stunTimer = 0;
    inspectFrozen = false;
    modelPivot.position.set(0, 0, 0);
    modelPivot.rotation.set(0, 0, 0);
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
    root.updateMatrixWorld(true);

    // Measure REAL headBone distance from camera and fine-tune so face is strictly 0.62m away!
    const actualHead = getHeadWorldPosition(tmpHead);
    const curHorizDist = Math.hypot(actualHead.x - cameraPos.x, actualHead.z - cameraPos.z);
    const desiredHeadDist = 0.62;
    const adjust = desiredHeadDist - curHorizDist;
    position.x += fx * adjust;
    position.z += fz * adjust;
    root.position.set(position.x, 0, position.z);
    root.updateMatrixWorld(true);
  }

  function enterPostDownGrace(seconds = 3.0) {
    postDownGraceTimer = Math.max(postDownGraceTimer, seconds);
    state = 'PATROL';
    telegraphTimer = 0;
    losLostTimer = 0;
    pickNextPatrolWaypoint();
  }

  function applyRemoteSnapshot(snap) {
    if (!snap) return;
    if (Array.isArray(snap.position)) {
      remoteTargetPos.set(snap.position[0], 0, snap.position[2]);
    }
    if (typeof snap.rotationY === 'number') remoteTargetYaw = snap.rotationY;
    if (typeof snap.state === 'string') {
      if (snap.state === 'CHASE' && prevRemoteState !== 'CHASE' && prevRemoteState !== 'ATTACK') {
        remoteTelegraphTimer = DETECT_TELEGRAPH_TIME;
        if (audio) audio.playMonsterDetect(position);
      } else if (snap.state === 'STUNNED' && prevRemoteState !== 'STUNNED') {
        if (audio) audio.playMonsterEmpStun(position);
      }
      prevRemoteState = snap.state;
      state = snap.state;
    }
    if (typeof snap.spawnIndex === 'number') spawnIndex = snap.spawnIndex;
    if (typeof snap.stunTimer === 'number') stunTimer = snap.stunTimer;
    if (typeof snap.slowTimer === 'number') slowTimer = snap.slowTimer;
    if (typeof snap.speedScale === 'number') currentSpeedScale = snap.speedScale;
    if (typeof snap.alertBoost === 'number') alertBoost = snap.alertBoost;
    if (typeof snap.active === 'boolean') active = snap.active;
    if (typeof snap.disarmed === 'boolean') disarmed = snap.disarmed;
  }

  function triggerRemoteDoorBashAnim() {
    remoteDoorBashPulse = 1.0;
  }

  function updateRemoteVisuals(dt, elapsed, localPlayerPos = null) {
    if (!active) return;
    const prevX = position.x;
    const prevZ = position.z;
    const blend = 1 - Math.exp(-14.0 * dt);
    if (position.distanceToSquared(remoteTargetPos) > 16.0) {
      position.copy(remoteTargetPos);
      rotationY = remoteTargetYaw;
    } else {
      position.lerp(remoteTargetPos, blend);
      rotationY = lerpAngle(rotationY, remoteTargetYaw, blend);
    }
    actualSpeed = Math.hypot(position.x - prevX, position.z - prevZ) / Math.max(dt, 1e-4);
    if (localPlayerPos) {
      distanceToNearest = Math.hypot(position.x - localPlayerPos.x, position.z - localPlayerPos.z);
    }
    updateVisualsAndAudio(dt, elapsed);
  }

  function setInspectPose(worldPos, yawRad = 0, freeze = true) {
    position.set(worldPos.x, 0, worldPos.z);
    rotationY = yawRad;
    inspectFrozen = freeze;
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
  }

  function pickRandomSpawnIndex(avoidPrev = true) {
    const count = MONSTER_SPAWN_CANDIDATES.length;
    if (count <= 1) return 0;
    let next = Math.floor(Math.random() * count);
    if (avoidPrev && next === spawnIndex) {
      next = (next + 1 + Math.floor(Math.random() * (count - 1))) % count;
    }
    return next;
  }

  function reset({ forcedSpawnIndex = null } = {}) {
    spawnIndex =
      typeof forcedSpawnIndex === 'number'
        ? ((forcedSpawnIndex % MONSTER_SPAWN_CANDIDATES.length) + MONSTER_SPAWN_CANDIDATES.length) %
          MONSTER_SPAWN_CANDIDATES.length
        : pickRandomSpawnIndex(true);

    const spawnWorld = getSpawnWorldForIndex(spawnIndex);
    position.copy(spawnWorld);
    remoteTargetPos.copy(spawnWorld);
    rotationY = 0;
    remoteTargetYaw = 0;
    prevRemoteState = 'PATROL';
    remoteTelegraphTimer = 0;
    remoteDoorBashPulse = 0;
    state = 'PATROL';
    active = true;
    disarmed = false;
    inspectFrozen = false;
    alertBoost = 1.0;
    stunTimer = 0;
    slowTimer = 0;
    hitSlowFactor = 1.0;
    currentSpeedScale = 1.0;
    actualSpeed = 0;
    patrolIndex = (spawnIndex + 2) % PATROL_WAYPOINTS.length;
    currentPath = [];
    pathIndex = 0;
    repathTimer = 0;
    doorForceTimer = 0;
    doorSecondPoundDone = false;
    doorBashPulse = 0;
    pendingDoor = null;
    telegraphTimer = 0;
    postDownGraceTimer = 0;
    hasTargetPos = false;
    losLostTimer = 0;
    scanTimer = 0;
    stepAccum = 0;
    decalDistAccum = 0;
    distanceToNearest = 999;

    stunLight.color.copy(tmpColorStun);
    stunLight.position.set(0, 1.35, 0.35);
    stunLight.intensity = 0;

    for (let i = 0; i < decalPool.length; i++) {
      decalPool[i].active = false;
      decalPool[i].mesh.visible = false;
    }

    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
    modelPivot.position.set(0, 0, 0);
    modelPivot.rotation.set(0, 0, 0);
    if (mainAction) {
      mainAction.reset().play();
      mainAction.timeScale = 1.0;
    }
    pickNextPatrolWaypoint();
  }

  function getState() {
    const sp = MONSTER_SPAWN_CANDIDATES[spawnIndex];
    return {
      position: [position.x, position.y, position.z],
      rotationY,
      state,
      spawnIndex,
      spawnName: sp ? sp.name : 'NORTH CROSS CORRIDOR',
      targetPos: hasTargetPos ? [targetPos.x, targetPos.y, targetPos.z] : null,
      stunTimer,
      slowTimer,
      speedScale: currentSpeedScale,
      alertBoost,
      active,
      disarmed,
      modelLoaded,
      distanceToNearest,
    };
  }

  function applyState(snap) {
    if (!snap) return;
    if (Array.isArray(snap.position)) position.set(snap.position[0], snap.position[1] || 0, snap.position[2]);
    if (typeof snap.rotationY === 'number') rotationY = snap.rotationY;
    if (typeof snap.state === 'string') state = snap.state;
    if (typeof snap.spawnIndex === 'number') spawnIndex = snap.spawnIndex;
    if (typeof snap.stunTimer === 'number') stunTimer = snap.stunTimer;
    if (typeof snap.slowTimer === 'number') slowTimer = snap.slowTimer;
    if (typeof snap.speedScale === 'number') currentSpeedScale = snap.speedScale;
    if (typeof snap.alertBoost === 'number') alertBoost = snap.alertBoost;
    if (typeof snap.active === 'boolean') active = snap.active;
    if (typeof snap.disarmed === 'boolean') disarmed = snap.disarmed;
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
  }

  pickNextPatrolWaypoint();

  return {
    root,
    position,
    ready,
    setDifficulty,
    update,
    updateRemoteVisuals,
    applyRemoteSnapshot,
    triggerRemoteDoorBashAnim,
    enterPostDownGrace,
    notifyPlayerNoise,
    notifyPowerRestored,
    handleThrowImpact,
    getHeadWorldPosition,
    snapForJumpscare,
    setDisarmed,
    setInspectPose,
    getState,
    applyState,
    reset,
  };
}
