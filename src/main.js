import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { createBasementMap } from './map.js';
import { createPlayer } from './player.js';
import { createInventory } from './inventory.js';
import { createThrowablesSystem } from './throwables.js';
import { createBodycamPostFX } from './postfx.js';
import { createAudioEngine } from './audio.js';
import { createSpiderMonster } from './monster.js';
import {
  createCoopNetwork,
  formatRoomCode,
  sanitizeRoomCode,
  getTurnConfig,
  saveTurnConfig,
  clearTurnConfig,
} from './coop.js';
import { createRemotePartner, createTacticalPingSystem } from './remotePlayer.js';

// --- DOM References ---
const appContainer = document.getElementById('app');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingStatusEl = document.getElementById('loading-status');
const loadingBarEl = document.getElementById('loading-bar');

const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const lobbyTermDot = document.getElementById('lobby-term-dot');
const lobbyTermText = document.getElementById('lobby-term-text');
const lobbyMainActions = document.getElementById('lobby-main-actions');
const lobbyPauseActions = document.getElementById('lobby-pause-actions');
const btnSoloDeploy = document.getElementById('btn-solo-deploy');
const btnHostDuo = document.getElementById('btn-host-duo');
const btnJoinDuo = document.getElementById('btn-join-duo');
const btnResumeFeed = document.getElementById('btn-resume-feed');
const btnPauseBriefing = document.getElementById('btn-pause-briefing');
const btnPauseLeave = document.getElementById('btn-pause-leave');
const btnOpenBriefing = document.getElementById('btn-open-briefing');

const diffPickerEl = document.getElementById('difficulty-picker');
const diffDescEl = document.getElementById('diff-desc');
const diffBtnEls = Array.from(document.querySelectorAll('.diff-btn'));

const btnTurnToggle = document.getElementById('btn-turn-toggle');
const turnDrawer = document.getElementById('turn-drawer');
const turnBadgeEl = document.getElementById('turn-badge');
const turnUrlInput = document.getElementById('turn-url');
const turnUserInput = document.getElementById('turn-user');
const turnCredInput = document.getElementById('turn-cred');
const btnTurnSave = document.getElementById('btn-turn-save');
const btnTurnClear = document.getElementById('btn-turn-clear');

const briefingOverlayEl = document.getElementById('briefing-overlay');
const btnBriefingClose = document.getElementById('btn-briefing-close');

const hostPanel = document.getElementById('host-panel');
const hostRoomCodeEl = document.getElementById('host-room-code');
const btnCopyInvite = document.getElementById('btn-copy-invite');
const hostStatusEl = document.getElementById('host-status');
const hostDiagEl = document.getElementById('host-diag');
const btnHostStart = document.getElementById('btn-host-start');
const btnHostCancel = document.getElementById('btn-host-cancel');

const joinPanel = document.getElementById('join-panel');
const joinCodeInput = document.getElementById('join-code-input');
const btnJoinConnect = document.getElementById('btn-join-connect');
const joinStatusEl = document.getElementById('join-status');
const joinDiagEl = document.getElementById('join-diag');
const btnJoinCancel = document.getElementById('btn-join-cancel');

const btnCreditsToggle = document.getElementById('btn-credits-toggle');
const creditsBox = document.getElementById('credits-box');

const hud = document.getElementById('hud');
const hudCamId = document.getElementById('hud-cam-id');
const hudDifficultyEl = document.getElementById('hud-difficulty');
const hudPartnerRow = document.getElementById('hud-partner-row');
const hudPartnerState = document.getElementById('hud-partner-state');
const hudPartnerRoom = document.getElementById('hud-partner-room');
const downedBannerEl = document.getElementById('downed-banner');

const debugPanel = document.getElementById('debug-panel');
const dbgFps = document.getElementById('dbg-fps');
const dbgMaxDt = document.getElementById('dbg-maxdt');
const dbgRefl = document.getElementById('dbg-refl');
const dbgZones = document.getElementById('dbg-zones');
const dbgSnd = document.getElementById('dbg-snd');
const dbgMonster = document.getElementById('dbg-monster');
const dbgGpu = document.getElementById('dbg-gpu');
const dbgImpact = document.getElementById('dbg-impact');
const hotbarSlotEls = Array.from(document.querySelectorAll('#hotbar .hotbar-slot'));
const hotbarBadgeEls = hotbarSlotEls.map((_, i) => document.getElementById(`slot-badge-${i}`));

const hudClock = document.getElementById('hud-clock');
const hudLocation = document.getElementById('hud-location');
const hudObjective = document.getElementById('hud-objective');
const hudPower = document.getElementById('hud-power');
const hudFusesHeld = document.getElementById('hud-fuses-held');
const hudFusesInstalled = document.getElementById('hud-fuses-installed');
const hudFuelStatus = document.getElementById('hud-fuel-status');
const hudKeysRow = document.getElementById('hud-keys-row');
const hudKeys = document.getElementById('hud-keys');
const hudSndState = document.getElementById('hud-snd-state');
const hudLightState = document.getElementById('hud-light-state');
const hudBatteryFill = document.getElementById('hud-battery-fill');
const hudBatteryPct = document.getElementById('hud-battery-pct');
const hudStaminaFill = document.getElementById('hud-stamina-fill');
const staminaWrap = document.getElementById('stamina-wrap');
const hudStance = document.getElementById('hud-stance');
const interactPromptEl = document.getElementById('interact-prompt');
const statusToastEl = document.getElementById('status-toast');
const escapeFadeEl = document.getElementById('escape-fade');
const escapeOverlayEl = document.getElementById('escape-overlay');
const statModeEl = document.getElementById('stat-mode');
const statDifficultyEl = document.getElementById('stat-difficulty');
const statTimeEl = document.getElementById('stat-time');
const statFusesEl = document.getElementById('stat-fuses');
const statFuelEl = document.getElementById('stat-fuel');
const statPowerEl = document.getElementById('stat-power');
const statKeysEl = document.getElementById('stat-keys');
const playAgainBtn = document.getElementById('play-again-btn');
const escapeLeaveBtn = document.getElementById('escape-leave-btn');

const deathOverlayEl = document.getElementById('death-overlay');
const deathStatModeEl = document.getElementById('death-stat-mode');
const deathStatDifficultyEl = document.getElementById('death-stat-difficulty');
const deathStatTimeEl = document.getElementById('death-stat-time');
const deathStatSectorEl = document.getElementById('death-stat-sector');
const deathStatFusesEl = document.getElementById('death-stat-fuses');
const deathStatFuelEl = document.getElementById('death-stat-fuel');
const deathStatPowerEl = document.getElementById('death-stat-power');
const deathPlayAgainBtn = document.getElementById('death-play-again-btn');
const deathLeaveBtn = document.getElementById('death-leave-btn');

const urlParams = new URLSearchParams(window.location.search);
const inspectPreset = urlParams.get('inspect');
const roomParam = sanitizeRoomCode(urlParams.get('room'));
const forceRelayParam = urlParams.get('relay') === '1';

// --- Initial Asset Loading Progress Tracker (2 4K textures + 9 GLBs + 1 spider GLTF = 12) ---
const TOTAL_ASSETS = 12;
const loadedAssetKeys = new Set();
let assetsReady = false;

function markAssetLoaded(key) {
  if (loadedAssetKeys.has(key)) return;
  loadedAssetKeys.add(key);
  const done = Math.min(TOTAL_ASSETS, loadedAssetKeys.size);
  const pct = Math.round((done / TOTAL_ASSETS) * 100);
  if (loadingStatusEl) loadingStatusEl.textContent = `LOADING BASEMENT ASSETS (${done} / ${TOTAL_ASSETS})`;
  if (loadingBarEl) loadingBarEl.style.width = `${Math.max(8, pct)}%`;
  if (done >= TOTAL_ASSETS) {
    finishLoadingScreen();
  }
}

function finishLoadingScreen() {
  if (assetsReady) return;
  assetsReady = true;
  if (loadingOverlay) loadingOverlay.classList.add('hidden');
  if (!inspectPreset) {
    overlay.classList.remove('hidden');
    if (roomParam) {
      openJoinPanel(roomParam);
    }
  }
}

// Failsafe timeout so loading overlay can never trap the user even on degraded networks
window.setTimeout(finishLoadingScreen, 12000);

// --- Renderer (capped pixelRatio <= 1.5, fast PCFShadowMap; single ACESFilmicToneMapping in OutputPass) ---
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.outputColorSpace = THREE.SRGBColorSpace;
appContainer.appendChild(renderer.domElement);

// --- Active WebGL GPU Renderer Diagnostics ---
function detectGpuRenderer(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const unmasked = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      if (unmasked) return String(unmasked);
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return fallback ? String(fallback) : 'Unknown WebGL Renderer';
  } catch {
    return 'WebGL Renderer Unavailable';
  }
}

const gpuRendererString = detectGpuRenderer(renderer.getContext());
dbgGpu.textContent = `GPU: ${gpuRendererString}`;

// --- Scene & Atmosphere ---
const FOG_COLOR = 0x070a0d;
const FOG_DENSITY = 0.054;

const scene = new THREE.Scene();
scene.background = new THREE.Color(FOG_COLOR);
scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

// --- Procedural Dark Hospital Environment Map (built ONCE at startup via PMREMGenerator) ---
function createHospitalEnvironmentMap(glRenderer) {
  const pmrem = new THREE.PMREMGenerator(glRenderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x06080a);

  const shellGeo = new THREE.BoxGeometry(12, 3.8, 16);
  const shellMat = new THREE.MeshBasicMaterial({ color: 0x0d1216, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(shellGeo, shellMat));

  const stripGeo = new THREE.PlaneGeometry(0.5, 3.2);
  const stripMat = new THREE.MeshBasicMaterial({ color: 0x86aeb4, side: THREE.DoubleSide });
  for (const z of [-4.8, 0, 4.8]) {
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(0, 1.84, z);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  const redGeo = new THREE.PlaneGeometry(2.2, 0.28);
  const redMat = new THREE.MeshBasicMaterial({ color: 0xa6201c, side: THREE.DoubleSide });
  const redBar = new THREE.Mesh(redGeo, redMat);
  redBar.position.set(0, 1.45, -7.85);
  envScene.add(redBar);

  const sideGeo = new THREE.PlaneGeometry(14, 1.4);
  const sideMat = new THREE.MeshBasicMaterial({ color: 0x151c20, side: THREE.DoubleSide });
  const sideL = new THREE.Mesh(sideGeo, sideMat);
  sideL.position.set(-5.9, 0.2, 0);
  sideL.rotation.y = Math.PI / 2;
  const sideR = sideL.clone();
  sideR.position.x = 5.9;
  envScene.add(sideL, sideR);

  const envRT = pmrem.fromScene(envScene, 0.035);

  shellGeo.dispose();
  shellMat.dispose();
  stripGeo.dispose();
  stripMat.dispose();
  redGeo.dispose();
  redMat.dispose();
  sideGeo.dispose();
  sideMat.dispose();
  pmrem.dispose();

  return envRT;
}

const envRenderTarget = createHospitalEnvironmentMap(renderer);
scene.environment = envRenderTarget.texture;
scene.environmentIntensity = 0.44;

const ambientLight = new THREE.AmbientLight(0x202b34, 0.13);
const hemiLight = new THREE.HemisphereLight(0x32424f, 0x101418, 0.16);
scene.add(ambientLight, hemiLight);

// --- Camera ---
const BASE_CAMERA_FOV = 72;
const JUMPSCARE_CAMERA_FOV = 48;
const camera = new THREE.PerspectiveCamera(BASE_CAMERA_FOV, window.innerWidth / window.innerHeight, 0.08, 45);

// --- Build Level, Reflector & Core Subsystems ---
const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
const map = createBasementMap(scene, {
  maxAnisotropy,
  onAssetLoaded: markAssetLoaded,
});

// Pure Linear HDR Planar Reflector (Default OFF, toggle with R)
const LinearPlanarReflectorShader = {
  name: 'LinearPlanarReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    void main() {
      vec4 base = texture2DProj(tDiffuse, vUv);
      vec3 lin = clamp(base.rgb, 0.0, 2.0) * color;
      gl_FragColor = vec4(lin, 0.22);
    }
  `,
};

const mapWidth = map.cols * map.cellSize;
const mapDepth = map.rows * map.cellSize;
const planarGeo = new THREE.PlaneGeometry(mapWidth, mapDepth);
const planarReflector = new Reflector(planarGeo, {
  clipBias: 0.004,
  textureWidth: 512,
  textureHeight: 512,
  multisample: 0,
  color: 0x5c6b72,
  shader: LinearPlanarReflectorShader,
});
planarReflector.rotation.x = -Math.PI / 2;
planarReflector.position.set(mapWidth * 0.5, 0.005, mapDepth * 0.5);
planarReflector.material.transparent = true;
planarReflector.material.depthWrite = false;
planarReflector.visible = false;
scene.add(planarReflector);

let toastTimeout = null;
function showToast(message) {
  statusToastEl.textContent = message;
  statusToastEl.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    statusToastEl.classList.add('hidden');
  }, 3200);
}

const audio = createAudioEngine();
const inventory = createInventory();
const throwables = createThrowablesSystem({ scene, map, audio });
const remotePartner = createRemotePartner(scene);
const pingSystem = createTacticalPingSystem(scene);

function syncAudioHud(isMuted) {
  const txt = isMuted ? 'OFF' : 'ON';
  if (hudSndState) {
    hudSndState.textContent = txt;
    hudSndState.classList.toggle('snd-muted', isMuted);
  }
  if (dbgSnd) dbgSnd.textContent = txt;
}
syncAudioHud(audio.isMuted());
audio.onMuteChange(syncAudioHud);

function renderHotbar(snap) {
  for (let i = 0; i < hotbarSlotEls.length; i++) {
    const slot = snap.slots[i];
    const el = hotbarSlotEls[i];
    el.classList.toggle('active', i === snap.activeIndex);
    el.classList.toggle('empty', slot.count === 0);
    if (hotbarBadgeEls[i]) {
      hotbarBadgeEls[i].textContent = slot.badge;
    }
  }
}
renderHotbar(inventory.getSnapshot());
inventory.onChange(renderHotbar);

throwables.registerThrowImpactListener((payload) => {
  const tag = payload.type === 'emp_flare' ? 'EMP FLARE' : 'BOTTLE';
  const x = payload.position.x.toFixed(1);
  const z = payload.position.z.toFixed(1);
  dbgImpact.textContent = `LAST IMPACT: ${tag} (${x}, ${z}) R=${payload.soundRadius}m`;
});

// --- 3 Data-Driven Difficulty Presets (Host-selected & synced in Duo Co-op) ---
const DIFFICULTY_PRESETS = {
  recruit: {
    id: 'recruit',
    label: 'RECRUIT',
    desc: 'SLOWER ENTITY · LONGER EMP · EXTRA SUPPLIES',
    speedMult: 0.82,
    detectMult: 0.8,
    hearMult: 0.8,
    empStun: 2.1,
    empSlow: 5.8,
    doorBash: 1.45,
    batteryDrainMult: 0.7,
    staminaRegenMult: 1.25,
    glitchMult: 0.85,
  },
  operative: {
    id: 'operative',
    label: 'OPERATIVE',
    desc: 'BALANCED SURVIVAL BASELINE',
    speedMult: 1.0,
    detectMult: 1.0,
    hearMult: 1.0,
    empStun: 1.5,
    empSlow: 4.5,
    doorBash: 1.0,
    batteryDrainMult: 1.0,
    staminaRegenMult: 1.0,
    glitchMult: 1.0,
  },
  nightmare: {
    id: 'nightmare',
    label: 'NIGHTMARE',
    desc: 'RELENTLESS ENTITY · SCARCE SUPPLIES · HEAVY INTERFERENCE',
    speedMult: 1.18,
    detectMult: 1.28,
    hearMult: 1.28,
    empStun: 1.1,
    empSlow: 3.2,
    doorBash: 0.65,
    batteryDrainMult: 1.3,
    staminaRegenMult: 0.85,
    glitchMult: 1.35,
  },
};

let activeDifficulty = DIFFICULTY_PRESETS.operative;

// --- Match & Co-op State ---
let inMatch = false;
let briefingOpen = false;
let briefingOpenedFromMatch = false;
let escapeTriggered = false;
let escapeTimer = 0;
let deathTriggered = false;
let deathTimer = 0;
let localDowned = false;
let localDownedHitFlash = 0;
let localDownedFovTimer = 0;
let partnerInElevator = false;
let localInElevator = false;
let waitingElevatorToastShown = false;
const JUMPSCARE_DURATION = 1.15;

let monster = null;

// --- Tactical `G` Ping Raycast Helper (zero per-frame alloc) ---
const tmpPingPos = new THREE.Vector3();
function triggerLocalPing(origin, dir) {
  let hitX = origin.x + dir.x * 8.0;
  let hitY = 0.05;
  let hitZ = origin.z + dir.z * 8.0;
  let colorHex = 0x58e2ff;
  let label = 'PING';

  // Ray-step up to 16m for solid walls, floor, or Spider Monster proximity
  for (let d = 0.6; d <= 16.0; d += 0.35) {
    const px = origin.x + dir.x * d;
    const py = origin.y + dir.y * d;
    const pz = origin.z + dir.z * d;

    if (monster) {
      const mDx = px - monster.position.x;
      const mDz = pz - monster.position.z;
      if (mDx * mDx + mDz * mDz < 0.72 && py >= 0 && py <= 2.1) {
        hitX = monster.position.x;
        hitY = 0.05;
        hitZ = monster.position.z;
        colorHex = 0xff4c42;
        label = 'HOSTILE';
        break;
      }
    }
    if (py <= 0.05) {
      hitX = px;
      hitY = 0.05;
      hitZ = pz;
      break;
    }
    const g = map.worldToGrid(px, pz);
    if (g.row < 0 || g.row >= map.rows || g.col < 0 || g.col >= map.cols || map.rawMap[g.row][g.col] === 1) {
      hitX = origin.x + dir.x * Math.max(0.5, d - 0.35);
      hitY = 0.05;
      hitZ = origin.z + dir.z * Math.max(0.5, d - 0.35);
      break;
    }
    hitX = px;
    hitZ = pz;
  }

  pingSystem.spawnPing(hitX, hitY, hitZ, colorHex);
  tmpPingPos.set(hitX, hitY + 0.6, hitZ);
  audio.playPingBlip(tmpPingPos);

  if (coop.isConnected()) {
    coop.sendEvent('PING', {
      pos: [Number(hitX.toFixed(2)), Number(hitY.toFixed(2)), Number(hitZ.toFixed(2))],
      color: colorHex,
      label,
      by: coop.isHost() ? 'CAM-04' : 'CAM-05',
    });
  }
}

const player = createPlayer({
  camera,
  domElement: renderer.domElement,
  scene,
  map,
  inventory,
  throwables,
  audio,
  onToast: showToast,
  onPlayerNoise: (pos, radius) => {
    if (coop.isGuest()) {
      coop.sendEvent('PLAYER_NOISE', { pos: [pos.x, pos.z], radius });
    } else if (monster) {
      monster.notifyPlayerNoise(pos, radius);
    }
  },
  getReviveTarget: () => {
    if (!coop.isConnected()) return null;
    const rs = remotePartner.getState();
    return {
      canRevive: Boolean(rs.downed && rs.alive),
      position: remotePartner.position,
    };
  },
  onReviveComplete: () => {
    if (!coop.isConnected()) return;
    if (coop.isHost()) {
      const rs = remotePartner.getState();
      rs.downed = false;
      coop.sendEvent('PLAYER_REVIVED', { target: 'guest' });
      showToast('PARTNER REVIVED [CAM-05]');
    } else if (coop.isGuest()) {
      coop.sendEvent('REVIVE_REQ', { target: 'host' });
      showToast('REVIVING PARTNER [CAM-04]...');
    }
  },
  onPing: triggerLocalPing,
  onOpenBriefing: () => openBriefing(true),
});

// --- Multi-Target Registry for Spider Monster AI (Host evaluates BOTH Host & Guest!) ---
const localTargetEntry = {
  id: 'local',
  position: player.position,
  eyePosition: camera.position,
  isCrouching: false,
  isSprinting: false,
  flashlightOn: true,
  isAlive: true,
  isEscaped: false,
};

const remoteEyePos = new THREE.Vector3();
const remoteTargetEntry = {
  id: 'remote',
  position: remotePartner.position,
  eyePosition: remoteEyePos,
  isCrouching: false,
  isSprinting: false,
  flashlightOn: true,
  isAlive: false,
  isEscaped: false,
};

const activeTargetsList = [];

function getPlayerTargets() {
  const st = player.getState();
  activeTargetsList.length = 0;

  localTargetEntry.isCrouching = st.isCrouching;
  localTargetEntry.isSprinting = st.isSprinting;
  localTargetEntry.flashlightOn = st.flashlightOn;
  localTargetEntry.isAlive = !deathTriggered && !st.gameDead && !localDowned;
  localTargetEntry.isEscaped = escapeTriggered || st.gameEscaped;
  if (localTargetEntry.isAlive && !localTargetEntry.isEscaped) {
    activeTargetsList.push(localTargetEntry);
  }

  if (coop.isHost() && coop.isConnected()) {
    const rs = remotePartner.getState();
    remoteEyePos.set(remotePartner.position.x, rs.crouch ? 1.04 : 1.66, remotePartner.position.z);
    remoteTargetEntry.isCrouching = rs.crouch;
    remoteTargetEntry.isSprinting = false;
    remoteTargetEntry.flashlightOn = rs.flashlightOn;
    remoteTargetEntry.isAlive = Boolean(rs.alive && !rs.downed);
    remoteTargetEntry.isEscaped = escapeTriggered;
    if (remoteTargetEntry.isAlive && !remoteTargetEntry.isEscaped) {
      activeTargetsList.push(remoteTargetEntry);
    }
  }

  return activeTargetsList;
}

// --- Phase 3 Spider Monster AI (`lexor2.gltf`) ---
monster = createSpiderMonster({
  scene,
  map,
  throwables,
  audio,
  getPlayerTargets,
  onAssetLoaded: markAssetLoaded,
  onDoorForced: (door) => {
    if (coop.isHost() && coop.isConnected()) {
      coop.sendEvent('DOOR_STATE', {
        doorId: door.id,
        isLocked: door.isLocked,
        isOpen: door.isOpen,
        action: 'force',
      });
    }
  },
  onCatchPlayer: (target) => {
    handleHostCatchTarget(target);
  },
});

// --- Phase 2 HDR Bodycam Post-Processing Pipeline ---
const postfx = createBodycamPostFX({
  renderer,
  scene,
  camera,
  viewmodelScene: player.viewmodelScene,
  viewmodelCamera: player.viewmodelCamera,
});

map.onPowerRestored((enabled) => {
  postfx.setPowerMode(enabled);
  audio.setPowerRestored(enabled, map.generator?.fuelInletWorldPos);
  if (enabled && monster && !coop.isGuest()) {
    monster.notifyPowerRestored();
  }
});

// One-time startup GPU program warmup so the very first EMP Flare / Bottle throw compiles ZERO shaders!
throwables.warmup(renderer, camera);

function applyDifficultyPreset(diffId) {
  const preset = DIFFICULTY_PRESETS[diffId] || DIFFICULTY_PRESETS.operative;
  activeDifficulty = preset;
  monster.setDifficulty(preset);
  player.setDifficulty(preset);
  map.applyDifficulty(preset.id);

  if (diffDescEl) diffDescEl.textContent = preset.desc;
  for (const btn of diffBtnEls) {
    btn.classList.toggle('active', btn.dataset.diff === preset.id);
  }
  if (hudDifficultyEl) {
    hudDifficultyEl.textContent = preset.label;
    hudDifficultyEl.className = `diff-badge-${preset.id}`;
  }
  if (statDifficultyEl) statDifficultyEl.textContent = preset.label;
  if (deathStatDifficultyEl) deathStatDifficultyEl.textContent = preset.label;
}
applyDifficultyPreset('operative');

for (const btn of diffBtnEls) {
  btn.addEventListener('click', () => {
    if (coop.isGuest()) return;
    applyDifficultyPreset(btn.dataset.diff);
  });
}

// --- Operations Briefing Modal (Lobby, [I], Pause Menu, or Entry Hall Wall Board) ---
function openBriefing(fromMatch = false) {
  if (briefingOpen || escapeTriggered || deathTriggered) return;
  briefingOpen = true;
  briefingOpenedFromMatch = Boolean(fromMatch && inMatch);
  if (briefingOpenedFromMatch) {
    player.releasePointerLock();
    if (!coop.isDuo()) audio.setPaused(true);
    interactPromptEl.classList.add('hidden');
  }
  briefingOverlayEl.classList.remove('hidden');
}

function closeBriefing() {
  if (!briefingOpen) return;
  briefingOpen = false;
  briefingOverlayEl.classList.add('hidden');
  if (briefingOpenedFromMatch && inMatch && !escapeTriggered && !deathTriggered) {
    overlay.classList.add('hidden');
    hud.classList.remove('hidden');
    audio.setPaused(false);
    player.requestPlay();
  }
}

btnOpenBriefing.addEventListener('click', () => openBriefing(false));
btnPauseBriefing.addEventListener('click', () => openBriefing(true));
btnBriefingClose.addEventListener('click', closeBriefing);

// --- Local-Only NETWORK / TURN Relay Settings Drawer (`localStorage`) ---
function syncTurnUi() {
  const cfg = getTurnConfig();
  if (turnUrlInput) turnUrlInput.value = cfg.url;
  if (turnUserInput) turnUserInput.value = cfg.username;
  if (turnCredInput) turnCredInput.value = cfg.credential;
  const active = Boolean(cfg.url);
  if (turnBadgeEl) {
    turnBadgeEl.textContent = active ? 'CUSTOM ACTIVE' : 'NONE';
    turnBadgeEl.classList.toggle('active', active);
  }
}
syncTurnUi();

btnTurnToggle.addEventListener('click', () => {
  turnDrawer.classList.toggle('hidden');
  syncTurnUi();
});

btnTurnSave.addEventListener('click', () => {
  const saved = saveTurnConfig({
    url: turnUrlInput.value,
    username: turnUserInput.value,
    credential: turnCredInput.value,
  });
  syncTurnUi();
  showToast(saved.url ? 'CUSTOM TURN RELAY SAVED (LOCAL BROWSER)' : 'CUSTOM TURN CLEARED');
});

btnTurnClear.addEventListener('click', () => {
  clearTurnConfig();
  syncTurnUi();
  showToast('CUSTOM TURN CLEARED');
});

// --- Phase 4 Free P2P WebRTC Duo Co-op Networking (`src/coop.js`) ---
const tmpNetOrigin = new THREE.Vector3();
const tmpNetDir = new THREE.Vector3();
const tmpNetPos = new THREE.Vector3();

function setLocalDowned(flag) {
  localDowned = Boolean(flag);
  player.setDowned(localDowned);
  if (downedBannerEl) downedBannerEl.classList.toggle('hidden', !localDowned);
  if (localDowned) {
    localDownedHitFlash = 1.0;
    localDownedFovTimer = 0.45;
    player.triggerDownedLunge();
    audio.playDownedHit();
    showToast('DOWNED — CRAWL CLEAR & AWAIT PARTNER REVIVE [E]');
  } else {
    localDownedHitFlash = 0;
    localDownedFovTimer = 0;
    camera.fov = BASE_CAMERA_FOV;
    camera.updateProjectionMatrix();
  }
}

function handleHostCatchTarget(target) {
  if (deathTriggered || escapeTriggered) return;

  // SOLO or Host without connected partner -> immediate jumpscare & K.I.A.
  if (!coop.isHost() || !coop.isConnected()) {
    triggerDeathSequence();
    return;
  }

  const rs = remotePartner.getState();
  const isCatchingHost = target.id === 'local';

  if (isCatchingHost) {
    // If Guest is still alive and NOT downed -> Host drops into DOWNED; monster backs off 3.0s!
    if (rs.alive && !rs.downed) {
      setLocalDowned(true);
      monster.enterPostDownGrace(3.0);
      coop.sendEvent('PLAYER_DOWNED', { target: 'host' });
      return;
    }
  } else {
    // Catching Guest: if Host is still alive and NOT downed -> Guest drops into DOWNED; monster backs off 3.0s!
    if (!localDowned) {
      rs.downed = true;
      monster.enterPostDownGrace(3.0);
      coop.sendEvent('PLAYER_DOWNED', { target: 'guest' });
      showToast('PARTNER DOWNED [CAM-05] — HOLD [E] NEAR THEM TO REVIVE!');
      return;
    }
  }

  // BOTH players are now down -> Full jumpscare + SIGNAL LOST — K.I.A. for BOTH!
  coop.sendEvent('GAME_OVER_KIA', { elapsedSec: hudElapsedSec });
  triggerDeathSequence();
}

function updateNetworkDelegate() {
  if (!coop.isDuo()) {
    player.setNetworkDelegate(null);
    return;
  }

  if (coop.isHost()) {
    player.setNetworkDelegate({
      isGuest: false,
      onHostPickupClaimed(pickup, by) {
        if (!coop.isConnected()) return;
        coop.sendEvent('PICKUP_CLAIMED', {
          pickupId: pickup.id,
          by,
          type: pickup.type,
          keyId: pickup.keyId,
          keyShortName: pickup.keyShortName,
          label: pickup.label,
        });
      },
      onHostDoorChanged(door, action) {
        if (!coop.isConnected()) return;
        coop.sendEvent('DOOR_STATE', {
          doorId: door.id,
          isLocked: door.isLocked,
          isOpen: door.isOpen,
          action,
        });
      },
      onHostFuseInstalled(fusesInstalled) {
        if (!coop.isConnected()) return;
        coop.sendEvent('FUSE_INSTALLED', { fusesInstalled });
      },
      onHostFuelPoured() {
        if (!coop.isConnected()) return;
        coop.sendEvent('FUEL_POURED', {});
      },
      onHostGeneratorStarted() {
        if (!coop.isConnected()) return;
        coop.sendEvent('GEN_STARTED', {});
      },
      onHostElevatorCalled() {
        if (!coop.isConnected()) return;
        coop.sendEvent('ELEVATOR_CALLED', {});
      },
      onLocalThrow(type, origin, dir) {
        if (!coop.isConnected()) return;
        coop.sendEvent('THROW_SPAWN', {
          type,
          origin: [origin.x, origin.y, origin.z],
          dir: [dir.x, dir.y, dir.z],
        });
      },
    });
  } else {
    player.setNetworkDelegate({
      isGuest: true,
      requestPickup(pickupId) {
        coop.sendEvent('PICKUP_REQ', { pickupId });
      },
      requestToggleDoor(doorId) {
        coop.sendEvent('DOOR_TOGGLE_REQ', { doorId });
      },
      requestUnlockDoor(doorId) {
        coop.sendEvent('DOOR_UNLOCK_REQ', { doorId });
      },
      requestInstallFuse() {
        coop.sendEvent('FUSE_INSTALL_REQ', {});
      },
      requestPourFuel() {
        coop.sendEvent('FUEL_POUR_REQ', {});
      },
      requestStartGenerator() {
        coop.sendEvent('GEN_START_REQ', {});
      },
      requestCallElevator() {
        coop.sendEvent('ELEVATOR_CALL_REQ', {});
      },
      onLocalThrow(type, origin, dir) {
        coop.sendEvent('THROW_SPAWN', {
          type,
          origin: [origin.x, origin.y, origin.z],
          dir: [dir.x, dir.y, dir.z],
        });
      },
    });
  }
}

function handleCoopSnapshot(snap) {
  if (!snap) return;
  if (snap.p) {
    remotePartner.applySnapshot(snap.p);
    partnerInElevator = Boolean(snap.p.inElevator);
  }
  if (coop.isGuest()) {
    if (snap.m) {
      monster.applyRemoteSnapshot(snap.m);
    }
    if (snap.g) {
      // Gentle self-healing world parity for fuses/fuel/power/elevator
      while (map.generator.fusesInstalled < (snap.g.fusesInstalled || 0)) {
        map.generator.installFuse();
      }
      if (snap.g.fueled && !map.generator.fueled) map.generator.markFueled();
      if (snap.g.running && !map.generator.running) map.generator.start();
      if (snap.g.elevCalled && !map.elevator.called) map.elevator.callElevator();
    }
  }
}

function handleCoopEvent(type, data = {}) {
  if (type === 'ROOM_FULL') {
    showToast('ROOM FULL (2/2 OPERATIVES)');
    coop.leaveRoom();
    return;
  }

  // --- Shared Tactical Ping ---
  if (type === 'PING' && Array.isArray(data.pos)) {
    pingSystem.spawnPing(data.pos[0], data.pos[1], data.pos[2], data.color || 0x58e2ff);
    tmpNetPos.set(data.pos[0], data.pos[1] + 0.6, data.pos[2]);
    audio.playPingBlip(tmpNetPos);
    showToast(`${data.by || 'PARTNER'} PINGED ${data.label || 'LOCATION'}`);
    return;
  }

  // --- Shared Throwable Projectile Spawn (pooled, ZERO shader recompiles!) ---
  if (type === 'THROW_SPAWN' && Array.isArray(data.origin) && Array.isArray(data.dir)) {
    tmpNetOrigin.set(data.origin[0], data.origin[1], data.origin[2]);
    tmpNetDir.set(data.dir[0], data.dir[1], data.dir[2]);
    throwables.throwItem(data.type, tmpNetOrigin, tmpNetDir);
    return;
  }

  // =========================================================================
  // HOST-ONLY: Authoritative Handlers for Guest Requests
  // =========================================================================
  if (coop.isHost()) {
    if (type === 'PICKUP_REQ') {
      const pickup = map.pickups.find((p) => p.id === data.pickupId);
      if (!pickup || pickup.collected) return; // Prevents simultaneous duplicate pickup race!
      pickup.collect();
      if (pickup.type === 'key') {
        inventory.addKey(pickup.keyId, pickup.keyShortName || pickup.label.toUpperCase());
        audio.playPickup('key');
        showToast(`PARTNER FOUND ${pickup.label.toUpperCase()} (SHARED)`);
      }
      coop.sendEvent('PICKUP_CLAIMED', {
        pickupId: pickup.id,
        by: 'guest',
        type: pickup.type,
        keyId: pickup.keyId,
        keyShortName: pickup.keyShortName,
        label: pickup.label,
      });
    } else if (type === 'DOOR_TOGGLE_REQ') {
      const door = map.getDoorById(data.doorId);
      if (!door || door.isLocked) return;
      door.toggle();
      audio.playDoorToggle(door.isOpen, door.interactPos);
      coop.sendEvent('DOOR_STATE', {
        doorId: door.id,
        isLocked: door.isLocked,
        isOpen: door.isOpen,
        action: 'toggle',
      });
    } else if (type === 'DOOR_UNLOCK_REQ') {
      const door = map.getDoorById(data.doorId);
      if (!door || !door.isLocked) return;
      if (door.requiredKey && !inventory.hasKey(door.requiredKey)) return;
      door.unlock();
      audio.playDoorUnlock(door.interactPos);
      showToast(`PARTNER UNLOCKED ${door.roomName}`);
      coop.sendEvent('DOOR_STATE', {
        doorId: door.id,
        isLocked: false,
        isOpen: true,
        action: 'unlock',
      });
    } else if (type === 'FUSE_INSTALL_REQ') {
      if (map.generator.installFuse()) {
        audio.playFuseInstall(map.generator.fusesInstalled);
        coop.sendEvent('FUSE_INSTALLED', { fusesInstalled: map.generator.fusesInstalled });
        showToast(`PARTNER INSTALLED FUSE (${map.generator.fusesInstalled}/3)`);
      }
    } else if (type === 'FUEL_POUR_REQ') {
      if (map.generator.markFueled()) {
        audio.playPickup('fuse');
        coop.sendEvent('FUEL_POURED', {});
        showToast('PARTNER FUELED GENERATOR');
      }
    } else if (type === 'GEN_START_REQ') {
      if (map.generator.start()) {
        audio.playGeneratorStart(map.generator.fuelInletWorldPos);
        coop.sendEvent('GEN_STARTED', {});
        showToast('PARTNER STARTED GENERATOR — FACILITY POWER ONLINE!');
      }
    } else if (type === 'ELEVATOR_CALL_REQ') {
      if (map.elevator.callElevator()) {
        audio.playElevatorCall(map.elevator.callPanelWorldPos);
        coop.sendEvent('ELEVATOR_CALLED', {});
        showToast('PARTNER CALLED EXIT ELEVATOR — GET INSIDE!');
      }
    } else if (type === 'PLAYER_NOISE' && Array.isArray(data.pos)) {
      tmpNetPos.set(data.pos[0], 0, data.pos[1]);
      monster.notifyPlayerNoise(tmpNetPos, data.radius || 8.0);
    } else if (type === 'REVIVE_REQ' && data.target === 'host') {
      if (localDowned) {
        setLocalDowned(false);
        audio.playReviveComplete();
        showToast('REVIVED BY PARTNER [CAM-05]!');
        coop.sendEvent('PLAYER_REVIVED', { target: 'host' });
      }
    }
    return;
  }

  // =========================================================================
  // GUEST-ONLY: Confirmed World State Events from Host
  // =========================================================================
  if (coop.isGuest()) {
    if (type === 'FULL_SYNC') {
      if (data.difficulty) applyDifficultyPreset(data.difficulty);
      if (data.world) map.applyWorldState(data.world);
      if (Array.isArray(data.keys)) {
        for (let i = 0; i < data.keys.length; i++) {
          inventory.addKey(data.keys[i], data.keyShorts?.[i] || data.keys[i].toUpperCase());
        }
      }
      if (data.monster) monster.applyRemoteSnapshot(data.monster);
      if (data.inMatch && !inMatch) {
        deployAsGuest();
      }
    } else if (type === 'MATCH_START') {
      if (data.difficulty) applyDifficultyPreset(data.difficulty);
      if (!inMatch) deployAsGuest();
    } else if (type === 'PICKUP_CLAIMED') {
      const pickup = map.pickups.find((p) => p.id === data.pickupId);
      if (pickup && !pickup.collected) pickup.collect();
      if (data.type === 'key' && data.keyId) {
        inventory.addKey(data.keyId, data.keyShortName || data.label?.toUpperCase());
        audio.playPickup('key');
        showToast(
          data.by === 'guest'
            ? `Picked up ${data.label} (Shared)`
            : `PARTNER FOUND ${data.label?.toUpperCase()} (SHARED)`
        );
      } else if (data.by === 'guest') {
        inventory.addItem(data.type, 1);
        audio.playPickup(data.type);
        showToast(`Picked up ${data.label || data.type.toUpperCase()}`);
      }
    } else if (type === 'DOOR_STATE') {
      const door = map.getDoorById(data.doorId);
      if (!door) return;
      if (door.isLocked && !data.isLocked) door.unlock();
      door.isOpen = Boolean(data.isOpen);
      if (data.action === 'force') {
        door.rattle();
        monster.triggerRemoteDoorBashAnim();
        audio.playMonsterDoorForce(door.interactPos);
      } else if (data.action === 'unlock') {
        audio.playDoorUnlock(door.interactPos);
      } else {
        audio.playDoorToggle(door.isOpen, door.interactPos);
      }
    } else if (type === 'FUSE_INSTALLED') {
      while (map.generator.fusesInstalled < (data.fusesInstalled || 0)) {
        map.generator.installFuse();
      }
      audio.playFuseInstall(map.generator.fusesInstalled);
      showToast(`GENERATOR FUSES: ${map.generator.fusesInstalled}/3`);
    } else if (type === 'FUEL_POURED') {
      if (!map.generator.fueled) map.generator.markFueled();
      showToast('GENERATOR FUELED');
    } else if (type === 'GEN_STARTED') {
      if (!map.generator.running) map.generator.start();
      audio.playGeneratorStart(map.generator.fuelInletWorldPos);
      showToast('GENERATOR ONLINE — FACILITY POWER RESTORED!');
    } else if (type === 'ELEVATOR_CALLED') {
      if (!map.elevator.called) map.elevator.callElevator();
      audio.playElevatorCall(map.elevator.callPanelWorldPos);
      showToast('EXIT ELEVATOR OPEN — GET INSIDE WITH PARTNER!');
    } else if (type === 'PLAYER_DOWNED') {
      if (data.target === 'guest') {
        setLocalDowned(true);
      } else if (data.target === 'host') {
        remotePartner.getState().downed = true;
        showToast('PARTNER DOWNED [CAM-04] — HOLD [E] NEAR THEM TO REVIVE!');
      }
    } else if (type === 'PLAYER_REVIVED') {
      if (data.target === 'guest') {
        setLocalDowned(false);
        audio.playReviveComplete();
        showToast('REVIVED BY PARTNER [CAM-04]!');
      } else if (data.target === 'host') {
        remotePartner.getState().downed = false;
        showToast('PARTNER REVIVED [CAM-04]');
      }
    } else if (type === 'GAME_ESCAPED') {
      if (typeof data.elapsedSec === 'number') hudElapsedSec = data.elapsedSec;
      triggerEscapeEnding();
    } else if (type === 'GAME_OVER_KIA') {
      if (typeof data.elapsedSec === 'number') hudElapsedSec = data.elapsedSec;
      triggerDeathSequence();
    } else if (type === 'RESET_GAME') {
      if (data.difficulty) applyDifficultyPreset(data.difficulty);
      resetGame({
        keepCoop: true,
        autoDeploy: true,
        forcedSpawnIndex: typeof data.spawnIndex === 'number' ? data.spawnIndex : null,
      });
      showToast('HOST RESTARTED MISSION');
    }
  }
}

const coop = createCoopNetwork({
  onStatus: (st) => {
    const isErr = st.state === 'ERROR' || st.state === 'DISCONNECTED';
    const isLinked = st.state === 'LINKED';

    if (hostRoomCodeEl && st.formattedCode) {
      hostRoomCodeEl.textContent = st.formattedCode;
    }
    if (hostStatusEl && coop.isHost()) {
      hostStatusEl.textContent = st.message;
      hostStatusEl.classList.toggle('status-linked', isLinked);
      hostStatusEl.classList.toggle('status-error', isErr);
    }
    if (hostDiagEl && st.diagnostics) {
      hostDiagEl.textContent = st.diagnostics.summary;
    }
    if (joinStatusEl && (coop.isGuest() || !joinPanel.classList.contains('hidden'))) {
      joinStatusEl.textContent = st.message;
      joinStatusEl.classList.toggle('status-linked', isLinked);
      joinStatusEl.classList.toggle('status-error', isErr);
    }
    if (joinDiagEl && st.diagnostics) {
      joinDiagEl.textContent = st.diagnostics.summary;
    }

    if (st.state === 'DISCONNECTED' && inMatch) {
      showToast(st.message);
      if (coop.isGuest()) {
        // Never leave Guest trapped in broken pointer lock when Host disconnects
        player.releasePointerLock();
        leaveCoopToLobby('HOST DISCONNECTED');
      }
    }
  },
  onSnapshot: handleCoopSnapshot,
  onEvent: handleCoopEvent,
  onPartnerLinked: (role) => {
    updateNetworkDelegate();
    const isHost = role === 'host';
    hudCamId.textContent = isHost ? 'CAM-04' : 'CAM-05';
    remotePartner.setCallsign(isHost ? 'CAM-05' : 'CAM-04');
    remotePartner.reset(isHost ? map.spawnPositionGuest : map.spawnPosition);
    remotePartner.setVisible(true);
    hudPartnerRow.classList.remove('hidden');

    if (isHost) {
      showToast('PARTNER LINKED [CAM-05]');
      coop.sendEvent('FULL_SYNC', {
        difficulty: activeDifficulty.id,
        world: map.getWorldState(),
        keys: inventory.getKeys(),
        keyShorts: inventory.getKeyShortNames(),
        monster: monster.getState(),
        inMatch,
      });
    } else {
      player.setSpawnPosition(map.spawnPositionGuest);
      deployAsGuest();
    }
  },
  onPartnerLeft: () => {
    remotePartner.setVisible(false);
    partnerInElevator = false;
    if (coop.isHost()) {
      showToast('PARTNER DISCONNECTED — CONTINUING AS HOST');
    }
  },
});

// --- Lobby & Pause UI Handlers ---
function showLobbyMain() {
  inMatch = false;
  overlayTitle.textContent = 'SUB-LEVEL B2';
  lobbyTermDot.className = 'term-dot red';
  lobbyTermText.textContent = 'AXON-TYPE BODYCAM // SUB-LEVEL B2 // STANDBY';
  diffPickerEl.classList.remove('hidden');
  lobbyMainActions.classList.remove('hidden');
  lobbyPauseActions.classList.add('hidden');
  hostPanel.classList.add('hidden');
  joinPanel.classList.add('hidden');
  overlay.classList.remove('hidden');
}

function showPauseOverlay() {
  overlayTitle.textContent = 'PAUSED';
  lobbyTermDot.className = 'term-dot amber';
  lobbyTermText.textContent = coop.isDuo()
    ? `AXON-TYPE BODYCAM // ${coop.getFormattedCode()} // PAUSED`
    : 'AXON-TYPE BODYCAM // SUB-LEVEL B2 // PAUSED';
  diffPickerEl.classList.add('hidden');
  turnDrawer.classList.add('hidden');
  lobbyMainActions.classList.add('hidden');
  hostPanel.classList.add('hidden');
  joinPanel.classList.add('hidden');
  lobbyPauseActions.classList.remove('hidden');
  btnPauseLeave.classList.toggle('hidden', !coop.isDuo());
  overlay.classList.remove('hidden');
}

function openJoinPanel(prefillCode = '') {
  diffPickerEl.classList.add('hidden');
  lobbyMainActions.classList.add('hidden');
  lobbyPauseActions.classList.add('hidden');
  hostPanel.classList.add('hidden');
  joinPanel.classList.remove('hidden');
  joinStatusEl.classList.remove('status-error', 'status-linked');
  if (prefillCode) {
    joinCodeInput.value = formatRoomCode(prefillCode);
    joinStatusEl.textContent = `INVITE DETECTED — CLICK CONNECT TO JOIN ${formatRoomCode(prefillCode)}`;
  } else {
    joinStatusEl.textContent = 'ENTER PARTNER ROOM CODE';
  }
  joinCodeInput.focus();
}

function deployAsSolo() {
  coop.leaveRoom();
  updateNetworkDelegate();
  inMatch = true;
  hudCamId.textContent = 'CAM-04';
  hudPartnerRow.classList.add('hidden');
  remotePartner.setVisible(false);
  player.setSpawnPosition(null);
  audio.unlock();
  audio.setPaused(false);
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');
  player.requestPlay();
}

function deployAsHost() {
  updateNetworkDelegate();
  inMatch = true;
  hudCamId.textContent = 'CAM-04';
  hudPartnerRow.classList.remove('hidden');
  player.setSpawnPosition(null);
  if (coop.isConnected()) {
    coop.sendEvent('MATCH_START', { difficulty: activeDifficulty.id });
  }
  audio.unlock();
  audio.setPaused(false);
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');
  player.requestPlay();
}

function deployAsGuest() {
  updateNetworkDelegate();
  inMatch = true;
  hudCamId.textContent = 'CAM-05';
  hudPartnerRow.classList.remove('hidden');
  player.setSpawnPosition(map.spawnPositionGuest);
  audio.unlock();
  audio.setPaused(false);
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');
  player.requestPlay();
  showToast('LINKED TO HOST [CAM-04] — DEPLOYED');
}

function leaveCoopToLobby(reason = '') {
  coop.leaveRoom();
  resetGame({ keepCoop: false, autoDeploy: false });
  if (reason) showToast(reason);
}

btnSoloDeploy.addEventListener('click', deployAsSolo);

btnHostDuo.addEventListener('click', () => {
  lobbyMainActions.classList.add('hidden');
  joinPanel.classList.add('hidden');
  hostPanel.classList.remove('hidden');
  coop.hostRoom();
  updateNetworkDelegate();
});

btnCopyInvite.addEventListener('click', () => {
  const url = coop.getInviteUrl();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(url)
      .then(() => {
        btnCopyInvite.textContent = 'COPIED!';
        window.setTimeout(() => {
          btnCopyInvite.textContent = 'COPY INVITE LINK';
        }, 1600);
      })
      .catch(() => showToast(`SHARE URL: ${url}`));
  } else {
    showToast(`SHARE URL: ${url}`);
  }
});

btnHostStart.addEventListener('click', deployAsHost);

btnHostCancel.addEventListener('click', () => {
  coop.leaveRoom();
  updateNetworkDelegate();
  showLobbyMain();
});

btnJoinDuo.addEventListener('click', () => openJoinPanel(roomParam));

btnJoinConnect.addEventListener('click', () => {
  audio.unlock();
  coop.joinRoom(joinCodeInput.value, { forceRelayOnly: forceRelayParam });
  updateNetworkDelegate();
});

joinCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    audio.unlock();
    coop.joinRoom(joinCodeInput.value, { forceRelayOnly: forceRelayParam });
    updateNetworkDelegate();
  }
});

btnJoinCancel.addEventListener('click', () => {
  coop.leaveRoom();
  updateNetworkDelegate();
  showLobbyMain();
});

btnResumeFeed.addEventListener('click', () => {
  audio.unlock();
  audio.setPaused(false);
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');
  player.requestPlay();
});

btnPauseLeave.addEventListener('click', () => leaveCoopToLobby('LEFT DUO ROOM'));

btnCreditsToggle.addEventListener('click', () => {
  creditsBox.classList.toggle('hidden');
});

// --- Subtle Floating Dust Motes ---
function createDustMotes() {
  const count = 760;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  const walkable = [];
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (map.isWalkable(c, r)) walkable.push({ c, r });
    }
  }

  for (let i = 0; i < count; i++) {
    const cell = walkable[i % walkable.length];
    const world = map.gridToWorld(cell.c, cell.r, 0);
    positions[i * 3] = world.x + (Math.random() - 0.5) * (map.cellSize - 0.3);
    positions[i * 3 + 1] = 0.25 + Math.random() * (map.wallHeight - 0.55);
    positions[i * 3 + 2] = world.z + (Math.random() - 0.5) * (map.cellSize - 0.3);
    phases[i] = Math.random() * Math.PI * 2;
    sizes[i] = 10.0 + Math.random() * 13.0;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uLightPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0, 0, -1) },
      uLightStrength: { value: 1.0 },
      uFogDensity: { value: FOG_DENSITY },
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform vec3 uLightPos;
      uniform vec3 uLightDir;
      uniform float uLightStrength;
      uniform float uFogDensity;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.28 + aPhase) * 0.14;
        p.y += sin(uTime * 0.22 + aPhase * 1.7) * 0.11;
        p.z += cos(uTime * 0.25 + aPhase * 0.9) * 0.14;

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float camDist = max(0.5, -mvPosition.z);

        vec3 toMote = p - uLightPos;
        float lightDist = length(toMote);
        vec3 dirToMote = toMote / max(lightDist, 0.001);
        float cosAng = dot(dirToMote, normalize(uLightDir));
        float cone = smoothstep(0.76, 0.96, cosAng);
        float atten = 1.0 / (1.0 + lightDist * lightDist * 0.08);
        float fogFactor = exp(-pow(camDist * uFogDensity, 2.0));

        float lit = cone * atten * uLightStrength * 0.48;
        float baseAmbient = 0.022;
        vAlpha = clamp((baseAmbient + lit) * fogFactor, 0.0, 0.42);

        gl_PointSize = clamp(aSize / camDist, 1.0, 6.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(0.76, 0.82, 0.80, soft * vAlpha);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  return { points, material };
}

const dust = createDustMotes();

// --- Global Utility Hotkeys (P = Debug, R = Planar Refl, M = Mute, I = Briefing) ---
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

  if (e.code === 'KeyI') {
    if (briefingOpen) {
      closeBriefing();
    } else if (!escapeTriggered && !deathTriggered) {
      openBriefing(inMatch);
    }
    return;
  }
  if (e.code === 'Escape' && briefingOpen) {
    closeBriefing();
    return;
  }
  if (e.code === 'KeyP') {
    debugPanel.classList.toggle('hidden');
  } else if (e.code === 'KeyR') {
    planarReflector.visible = !planarReflector.visible;
    dbgRefl.textContent = planarReflector.visible ? 'PLANAR 512' : 'ENV';
    showToast(
      planarReflector.visible
        ? 'Planar Floor Reflection (512x512): ON'
        : 'Planar Floor Reflection: OFF (PMREM Env Active)'
    );
  } else if (e.code === 'KeyM') {
    const nowMuted = audio.toggleMute();
    showToast(nowMuted ? 'Audio: MUTED' : 'Audio: ON');
  }
});

// --- Pointer Lock Lifecycle ---
player.onLock(() => {
  if (escapeTriggered || deathTriggered) return;
  audio.unlock();
  audio.setPaused(false);
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');
});

player.onUnlock(() => {
  if (escapeTriggered || deathTriggered || !inMatch || briefingOpen) return;
  // In Duo Co-op, keep network & audio context gently alive so remote updates don't stall
  if (!coop.isDuo()) {
    audio.setPaused(true);
  }
  postfx.setGlitch(0);
  postfx.setDamageFlash(0);
  postfx.setHeartbeatPulse(0);
  interactPromptEl.classList.add('hidden');
  showPauseOverlay();
});

// --- Escape & Death/Jumpscare Ending Sequences + Clean Synced In-Place Reset ---
const tmpMonsterHead = new THREE.Vector3();
const tmpLookMat = new THREE.Matrix4();
const tmpLookQuat = new THREE.Quaternion();
const tmpUpVec = new THREE.Vector3(0, 1, 0);
const tmpCamForward = new THREE.Vector3();
const tmpJumpscareBaseCamPos = new THREE.Vector3();

function formatRunDuration(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(Math.floor(sec % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

function syncEndingButtons() {
  const isGuest = coop.isGuest();
  const isDuo = coop.isDuo();
  const modeLabel = isDuo ? 'DUO CO-OP' : 'SOLO';
  if (statModeEl) statModeEl.textContent = modeLabel;
  if (deathStatModeEl) deathStatModeEl.textContent = modeLabel;

  playAgainBtn.disabled = isGuest;
  playAgainBtn.textContent = isGuest ? 'WAITING FOR HOST TO RESTART...' : 'PLAY AGAIN';
  escapeLeaveBtn.classList.toggle('hidden', !isDuo);

  deathPlayAgainBtn.disabled = isGuest;
  deathPlayAgainBtn.textContent = isGuest ? 'WAITING FOR HOST TO RESTART...' : 'PLAY AGAIN';
  deathLeaveBtn.classList.toggle('hidden', !isDuo);
}

function triggerEscapeEnding() {
  if (escapeTriggered || deathTriggered) return;
  escapeTriggered = true;
  escapeTimer = 0;
  monster.setDisarmed(true);
  player.setNervousFlicker(0);
  postfx.setGlitch(0);
  postfx.setDamageFlash(0);
  postfx.setHeartbeatPulse(0);
  player.setEscaped(true);
  map.elevator.closeForEscape();
  audio.playEscapeChime();
  interactPromptEl.classList.add('hidden');
  statusToastEl.classList.add('hidden');
  if (downedBannerEl) downedBannerEl.classList.add('hidden');
  showToast('ELEVATOR DEPARTING — ESCAPING SUB-LEVEL B2...');
  escapeFadeEl.classList.remove('death-fade');
  escapeFadeEl.classList.add('active');
}

function triggerDeathSequence() {
  if (deathTriggered || escapeTriggered) return;
  deathTriggered = true;
  deathTimer = 0;
  localDowned = false;
  if (downedBannerEl) downedBannerEl.classList.add('hidden');
  player.setDead(true);
  player.setNervousFlicker(0);

  camera.getWorldDirection(tmpCamForward);
  tmpJumpscareBaseCamPos.copy(camera.position);
  monster.snapForJumpscare(camera.position, tmpCamForward);

  audio.playMonsterAttack(monster.position);
  interactPromptEl.classList.add('hidden');
  statusToastEl.classList.add('hidden');
  escapeFadeEl.classList.remove('active', 'death-fade');
}

function resetGame({ keepCoop = false, autoDeploy = false, forcedSpawnIndex = null } = {}) {
  escapeTriggered = false;
  escapeTimer = 0;
  deathTriggered = false;
  deathTimer = 0;
  briefingOpen = false;
  briefingOverlayEl.classList.add('hidden');
  localDowned = false;
  localDownedHitFlash = 0;
  localDownedFovTimer = 0;
  localInElevator = false;
  partnerInElevator = false;
  waitingElevatorToastShown = false;
  hudElapsedSec = 0;
  recentPeakDtMs = 0;
  maxFrameDtMs = 0;

  camera.fov = BASE_CAMERA_FOV;
  camera.updateProjectionMatrix();

  ambientLight.intensity = 0.13;
  hemiLight.intensity = 0.16;
  scene.environmentIntensity = 0.44;

  map.reset();
  inventory.reset();
  throwables.reset();
  pingSystem.reset();
  player.setSpawnPosition(keepCoop && coop.isGuest() ? map.spawnPositionGuest : null);
  player.reset();
  monster.reset({ forcedSpawnIndex });
  applyDifficultyPreset(activeDifficulty.id);
  audio.reset();
  audio.setDeadAirStatic(false);
  postfx.reset();

  if (keepCoop && coop.isConnected()) {
    remotePartner.reset(coop.isHost() ? map.spawnPositionGuest : map.spawnPosition);
    remotePartner.setVisible(true);
  } else if (!keepCoop) {
    remotePartner.setVisible(false);
    hudPartnerRow.classList.add('hidden');
    hudCamId.textContent = 'CAM-04';
    updateNetworkDelegate();
  }

  dbgImpact.textContent = 'LAST IMPACT: NONE';
  if (dbgMaxDt) dbgMaxDt.textContent = '0.0';
  escapeFadeEl.classList.remove('active', 'death-fade');
  escapeOverlayEl.classList.add('hidden');
  deathOverlayEl.classList.add('hidden');
  interactPromptEl.classList.add('hidden');
  statusToastEl.classList.add('hidden');
  if (downedBannerEl) downedBannerEl.classList.add('hidden');

  if (autoDeploy) {
    inMatch = true;
    audio.setPaused(false);
    overlay.classList.add('hidden');
    hud.classList.remove('hidden');
    player.requestPlay();
  } else {
    inMatch = false;
    audio.setPaused(true);
    hud.classList.add('hidden');
    showLobbyMain();
  }

  if (window.location.search && !keepCoop) {
    window.history.replaceState({}, '', window.location.pathname);
  }
}

function handlePlayAgainClick() {
  if (coop.isGuest()) return;
  if (coop.isHost() && coop.isConnected()) {
    resetGame({ keepCoop: true, autoDeploy: true });
    const nextSpawnIdx = monster.getState().spawnIndex;
    coop.sendEvent('RESET_GAME', {
      difficulty: activeDifficulty.id,
      spawnIndex: nextSpawnIdx,
    });
    showToast('MISSION RESTARTED (DUO LINK MAINTAINED)');
  } else {
    resetGame({ keepCoop: false, autoDeploy: false });
  }
}

playAgainBtn.addEventListener('click', handlePlayAgainClick);
deathPlayAgainBtn.addEventListener('click', handlePlayAgainClick);
escapeLeaveBtn.addEventListener('click', () => leaveCoopToLobby('LEFT DUO ROOM'));
deathLeaveBtn.addEventListener('click', () => leaveCoopToLobby('LEFT DUO ROOM'));

// --- HUD & Frame-Time Telemetry ---
let hudElapsedSec = 0;
let fpsFrames = 0;
let fpsAccum = 0;
let measuredFps = 0;
let warmupFramesLeft = 20;
let maxFrameDtMs = 0;
let windowPeakDtMs = 0;
let recentPeakDtMs = 0;

function formatLiveTimestamp() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mo}-${dd} ${hh}:${mm}:${ss}`;
}

function updateHUD(dt, rawDt) {
  const state = player.getState();

  const dtMs = rawDt * 1000;
  if (warmupFramesLeft > 0) {
    warmupFramesLeft -= 1;
  } else {
    if (dtMs > windowPeakDtMs) windowPeakDtMs = dtMs;
    if (dtMs > maxFrameDtMs) maxFrameDtMs = dtMs;
  }

  fpsFrames += 1;
  fpsAccum += rawDt;
  if (fpsAccum >= 0.25) {
    measuredFps = Math.round(fpsFrames / fpsAccum);
    recentPeakDtMs = windowPeakDtMs;
    windowPeakDtMs = 0;
    dbgFps.textContent = String(measuredFps);
    if (dbgMaxDt) dbgMaxDt.textContent = recentPeakDtMs.toFixed(1);
    dbgZones.textContent = String(throwables.activeSlowZones.length);
    if (dbgMonster && monster) {
      const ms = monster.getState();
      const dTxt = ms.distanceToNearest < 500 ? `${ms.distanceToNearest.toFixed(1)}m` : '--m';
      const slowTag = ms.speedScale < 0.99 ? ` [SLOW ${Math.round(ms.speedScale * 100)}%]` : '';
      dbgMonster.textContent = `${ms.state} / ${dTxt}${slowTag} | SPAWN: ${ms.spawnName} | ${activeDifficulty.label}`;
    }
    fpsFrames = 0;
    fpsAccum = 0;
  }

  if (inMatch && !escapeTriggered && !deathTriggered) {
    hudElapsedSec += dt;
  }
  hudClock.textContent = formatLiveTimestamp();
  hudLocation.textContent = `SECTOR: ${state.roomName}`;

  // Duo Partner HUD indicator
  if (coop.isDuo()) {
    hudPartnerRow.classList.remove('hidden');
    if (!coop.isConnected()) {
      hudPartnerState.textContent = 'OFFLINE';
      hudPartnerState.className = 'partner-offline';
      hudPartnerRoom.textContent = coop.getFormattedCode();
    } else {
      const rs = remotePartner.getState();
      hudPartnerRoom.textContent = rs.roomName || 'CORRIDOR';
      if (rs.downed) {
        hudPartnerState.textContent = 'DOWNED';
        hudPartnerState.className = 'partner-downed';
      } else if (rs.inElevator) {
        hudPartnerState.textContent = 'IN LIFT';
        hudPartnerState.className = 'partner-lift';
      } else {
        hudPartnerState.textContent = 'ONLINE';
        hudPartnerState.className = 'partner-online';
      }
    }
  } else {
    hudPartnerRow.classList.add('hidden');
  }

  hudPower.textContent = state.powerRestored ? 'ON' : 'OFF';
  hudPower.className = state.powerRestored ? 'pwr-on' : 'pwr-off';
  hudFusesHeld.textContent = String(state.fusesHeld);
  hudFusesInstalled.textContent = String(state.fusesInstalled);
  hudFuelStatus.textContent = state.generatorFueled
    ? 'IN GENERATOR'
    : state.hasFuelCan
      ? 'CARRYING'
      : 'NONE';

  if (state.gameEscaped) {
    hudObjective.textContent = 'OBJ: ESCAPED';
  } else if (localDowned) {
    hudObjective.textContent = 'OBJ: AWAITING PARTNER REVIVE [E]';
  } else if (state.elevatorOpen) {
    hudObjective.textContent =
      localInElevator && coop.isConnected() && !partnerInElevator
        ? 'OBJ: WAITING FOR PARTNER IN ELEVATOR'
        : 'OBJ: ENTER EXIT ELEVATOR TO ESCAPE';
  } else if (state.powerRestored) {
    hudObjective.textContent = 'OBJ: CALL EXIT ELEVATOR';
  } else if (state.fusesInstalled >= 3 && state.generatorFueled) {
    hudObjective.textContent = 'OBJ: START GENERATOR LEVER';
  } else {
    const needFuses = state.fusesInstalled + state.fusesHeld < 3;
    const needFuel = !state.generatorFueled && !state.hasFuelCan;
    if (needFuses && needFuel) {
      hudObjective.textContent = 'OBJ: FIND 3 FUSES & FUEL CAN (STORAGE)';
    } else if (needFuses) {
      hudObjective.textContent = 'OBJ: FIND REMAINING FUSES & INSTALL IN GENERATOR';
    } else if (needFuel) {
      hudObjective.textContent = 'OBJ: FIND FUEL CAN IN STORAGE';
    } else {
      hudObjective.textContent = 'OBJ: INSTALL FUSES & FUEL IN GENERATOR';
    }
  }

  if (state.collectedKeyNames.length > 0) {
    hudKeysRow.classList.remove('hidden');
    hudKeys.textContent = state.collectedKeyNames.join(', ');
  } else {
    hudKeysRow.classList.add('hidden');
  }

  const batPct = Math.round(state.battery);
  hudBatteryPct.textContent = `${batPct}%`;
  hudBatteryFill.style.width = `${batPct}%`;
  hudBatteryFill.classList.toggle('low', batPct <= 18);
  hudLightState.textContent = state.flashlightOn ? 'ON' : 'OFF';

  const stamPct = Math.round(state.stamina);
  hudStaminaFill.style.width = `${stamPct}%`;
  staminaWrap.classList.toggle('stamina-full', stamPct >= 99.5);

  hudStance.textContent = localDowned
    ? 'DOWNED'
    : state.isCrouching
      ? 'CROUCH'
      : state.isSprinting
        ? 'SPRINT'
        : 'STAND';

  if (state.activePrompt) {
    interactPromptEl.textContent = state.activePrompt;
    interactPromptEl.classList.toggle('locked-prompt', state.activePromptLocked);
    interactPromptEl.classList.remove('hidden');
  } else {
    interactPromptEl.classList.add('hidden');
  }
}

// --- Reusable Zero-GC Snapshot Payload Objects (~19 Hz broadcast) ---
const outboundPlayerSnap = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  crouch: false,
  flashlightOn: true,
  heldSlot: 1,
  alive: true,
  downed: false,
  inElevator: false,
  roomName: 'ENTRY HALL',
};

const outboundGenSnap = {
  fusesInstalled: 0,
  fueled: false,
  running: false,
  powerRestored: false,
  elevCalled: false,
  elevOpen: false,
};

const outboundHostPacket = { p: outboundPlayerSnap, m: null, g: outboundGenSnap };
const outboundGuestPacket = { p: outboundPlayerSnap };

// --- Resize Handling ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  player.syncViewmodelAspect();
  postfx.setSize(window.innerWidth, window.innerHeight);
});

// --- Main Loop ---
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  elapsed += dt;

  player.update(dt, elapsed);
  map.update(dt, elapsed);
  throwables.update(dt);
  pingSystem.update(dt);

  const pState = player.getState();
  const gameRunning = (pState.isLocked || (coop.isDuo() && inMatch)) && !escapeTriggered && !deathTriggered;

  // Update Remote Partner operative smoothly when linked
  if (coop.isConnected()) {
    remotePartner.update(dt, elapsed, camera.position);
  }

  // Host runs authoritative Monster AI; Guest smoothly interpolates remote Host snapshots!
  if (coop.isGuest()) {
    if (gameRunning || (deathTriggered && deathOverlayEl.classList.contains('hidden'))) {
      monster.updateRemoteVisuals(dt, elapsed, player.position);
    }
  } else if (
    (inMatch && !briefingOpen && !escapeTriggered && !deathTriggered) ||
    (deathTriggered && deathOverlayEl.classList.contains('hidden')) ||
    inspectPreset === 'monster' ||
    inspectPreset === 'monster_emp' ||
    inspectPreset === 'stealth' ||
    inspectPreset === 'jumpscare'
  ) {
    monster.update(dt, elapsed);
  }

  const mState = monster.getState();
  const monsterDist = Math.hypot(
    monster.position.x - player.position.x,
    monster.position.z - player.position.z
  );

  // Local personal 3D Web Audio listener, lub-dub heartbeat & ambient drone ducking (per player's own distance!)
  audio.updateListener(camera);
  const hbPulse = audio.update(dt, {
    monsterDist,
    monsterChasing: mState.state === 'CHASE' || mState.state === 'ATTACK',
    monsterStunned: mState.state === 'STUNNED' || mState.stunTimer > 0,
    active: inMatch && !escapeTriggered && !deathTriggered,
  });

  // Bodycam proximity interference + nervous flashlight micro-flicker + downed lunge + killer jumpscare
  if (deathTriggered) {
    deathTimer += dt;
    const t = Math.min(1, deathTimer / JUMPSCARE_DURATION);

    // Punchy FOV snap (72° -> 48°) + lock camera tightly onto exact headBone eyes + multi-axis trauma shake
    const targetFov = BASE_CAMERA_FOV + (JUMPSCARE_CAMERA_FOV - BASE_CAMERA_FOV) * Math.min(1, t * 3.2);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    monster.getHeadWorldPosition(tmpMonsterHead);
    const shakeAmt = 0.036 * (1 - t * 0.2);
    camera.position.set(
      tmpJumpscareBaseCamPos.x + (Math.random() - 0.5) * shakeAmt,
      tmpJumpscareBaseCamPos.y + (Math.random() - 0.5) * shakeAmt,
      tmpJumpscareBaseCamPos.z + (Math.random() - 0.5) * shakeAmt
    );
    tmpLookMat.lookAt(camera.position, tmpMonsterHead, tmpUpVec);
    tmpLookQuat.setFromRotationMatrix(tmpLookMat);
    camera.quaternion.slerp(tmpLookQuat, 1 - Math.exp(-32 * dt));
    // Fierce roll trauma wobble around lens Z-axis
    camera.rotateZ(Math.sin(elapsed * 52) * 0.14 * (1 - t * 0.25));

    // Rapid dimmed strobe flashlight (0.04..0.22 at 0.62m avoids blowing out face white!) + crimson/white flashes
    const strobe = Math.sin(elapsed * 60) > -0.15 ? 0.22 : 0.04;
    const whiteSpike = Math.sin(elapsed * 34) > 0.84 ? 0.16 : 0.0;
    player.setJumpscareFlicker(strobe);
    postfx.setHeartbeatPulse(0);
    postfx.setGlitch(0.62 + 0.34 * Math.abs(Math.sin(elapsed * 48)));
    postfx.setDamageFlash(Math.min(0.85, 0.42 + t * 0.45));
    postfx.setStrobeWhite(whiteSpike);

    if (deathTimer >= JUMPSCARE_DURATION && deathOverlayEl.classList.contains('hidden')) {
      player.releasePointerLock();
      player.setJumpscareFlicker(0);
      audio.setDeadAirStatic(true);
      postfx.setGlitch(0);
      postfx.setDamageFlash(0);
      postfx.setStrobeWhite(0);
      postfx.setHeartbeatPulse(0);
      escapeFadeEl.classList.add('death-fade', 'active');
      syncEndingButtons();
      deathStatTimeEl.textContent = formatRunDuration(hudElapsedSec);
      deathStatSectorEl.textContent = pState.roomName;
      deathStatFusesEl.textContent = `${pState.fusesInstalled} / ${pState.maxFuses}`;
      deathStatFuelEl.textContent = pState.generatorFueled
        ? 'IN GENERATOR'
        : pState.hasFuelCan
          ? 'CARRYING'
          : 'NONE';
      deathStatPowerEl.textContent = pState.powerRestored ? 'ONLINE' : 'OFFLINE';
      hud.classList.add('hidden');
      deathOverlayEl.classList.remove('hidden');
    }
  } else if (escapeTriggered || !inMatch) {
    player.setNervousFlicker(0);
    postfx.setGlitch(0);
    postfx.setDamageFlash(0);
    postfx.setStrobeWhite(0);
    postfx.setHeartbeatPulse(0);
  } else {
    postfx.setStrobeWhite(0);
    if (localDownedHitFlash > 0) {
      localDownedHitFlash = Math.max(0, localDownedHitFlash - dt * 2.1);
    }
    if (localDownedFovTimer > 0) {
      localDownedFovTimer = Math.max(0, localDownedFovTimer - dt);
      const lt = Math.sin((localDownedFovTimer / 0.45) * Math.PI);
      camera.fov = BASE_CAMERA_FOV - lt * 12;
      camera.updateProjectionMatrix();
      if (localDownedFovTimer <= 0) {
        camera.fov = BASE_CAMERA_FOV;
        camera.updateProjectionMatrix();
      }
    }

    if (localDowned) {
      player.setNervousFlicker(0.6);
      postfx.setHeartbeatPulse(0.65);
      const redPulse = 0.24 + 0.14 * Math.sin(elapsed * 4.5) + localDownedHitFlash * 0.45;
      postfx.setDamageFlash(Math.min(0.85, redPulse));
      postfx.setGlitch(0.18 + localDownedHitFlash * 0.5);
    } else {
      if (monsterDist < 6.5 && !mState.disarmed && mState.state !== 'STUNNED') {
        player.setNervousFlicker((6.5 - monsterDist) / 4.5);
        postfx.setHeartbeatPulse(hbPulse);
        postfx.setDamageFlash(hbPulse * 0.085);
      } else {
        player.setNervousFlicker(0);
        postfx.setHeartbeatPulse(0);
        postfx.setDamageFlash(0);
      }

      if (monsterDist < 11.0 && !mState.disarmed) {
        let glitch = 0;
        if (monsterDist < 4.0) {
          const closeT = 1 - Math.max(0, (monsterDist - 1.2) / 2.8);
          glitch = 0.34 + closeT * 0.44;
        } else {
          const farT = 1 - (monsterDist - 4.0) / 7.0;
          glitch = farT * farT * 0.34;
        }
        if (mState.state === 'STUNNED') glitch *= 0.35;
        const pulse = 0.8 + 0.2 * Math.sin(elapsed * 19.0);
        postfx.setGlitch(Math.min(1.0, glitch * pulse * activeDifficulty.glitchMult));
      } else {
        postfx.setGlitch(0);
      }
    }
  }

  // Smoothly lift facility ambient/hemisphere/environment lighting once Generator restores power
  const pRamp = map.getPowerRamp();
  if (pRamp > 0) {
    ambientLight.intensity = 0.13 + pRamp * 0.14;
    hemiLight.intensity = 0.16 + pRamp * 0.17;
    scene.environmentIntensity = 0.44 + pRamp * 0.24;
  }

  // Track walk-in Exit Elevator status (SOLO immediate; DUO requires all living non-downed players inside!)
  localInElevator = Boolean(
    !escapeTriggered &&
      !deathTriggered &&
      !localDowned &&
      map.elevator.powerRestored &&
      map.elevator.isOpen &&
      map.elevator.isPlayerInsideCab(player.position)
  );

  if (!coop.isGuest() && !escapeTriggered && !deathTriggered && map.elevator.powerRestored && map.elevator.isOpen) {
    if (coop.isHost() && coop.isConnected()) {
      const rs = remotePartner.getState();
      const hostNeedsIn = !localDowned;
      const guestNeedsIn = Boolean(rs.alive && !rs.downed);
      const hostReady = !hostNeedsIn || localInElevator;
      const guestReady = !guestNeedsIn || partnerInElevator;
      const someoneIn = (hostNeedsIn && localInElevator) || (guestNeedsIn && partnerInElevator);

      if (someoneIn && hostReady && guestReady) {
        coop.sendEvent('GAME_ESCAPED', { elapsedSec: hudElapsedSec });
        triggerEscapeEnding();
      } else if (localInElevator && guestNeedsIn && !partnerInElevator && !waitingElevatorToastShown) {
        waitingElevatorToastShown = true;
        showToast('WAITING FOR PARTNER IN EXIT ELEVATOR...');
      } else if (!localInElevator) {
        waitingElevatorToastShown = false;
      }
    } else if (localInElevator) {
      triggerEscapeEnding();
    }
  }

  if (escapeTriggered && escapeOverlayEl.classList.contains('hidden')) {
    escapeTimer += dt;
    if (escapeTimer >= 1.2) {
      const st = player.getState();
      syncEndingButtons();
      statTimeEl.textContent = formatRunDuration(hudElapsedSec);
      statFusesEl.textContent = `${st.fusesInstalled} / ${st.maxFuses}`;
      statFuelEl.textContent = st.generatorFueled ? 'FILLED' : 'EMPTY';
      statPowerEl.textContent = st.powerRestored ? 'ONLINE' : 'OFFLINE';
      statKeysEl.textContent =
        st.collectedKeyNames.length > 0 ? st.collectedKeyNames.join(', ') : 'GEN, STR';
      hud.classList.add('hidden');
      escapeOverlayEl.classList.remove('hidden');
    }
  }

  // ~19 Hz Compact Co-op State Snapshot Broadcast (zero allocations in steady state!)
  if (coop.isConnected()) {
    outboundPlayerSnap.x = Number(player.position.x.toFixed(3));
    outboundPlayerSnap.y = 0;
    outboundPlayerSnap.z = Number(player.position.z.toFixed(3));
    outboundPlayerSnap.yaw = Number(pState.yaw.toFixed(3));
    outboundPlayerSnap.pitch = Number(pState.pitch.toFixed(3));
    outboundPlayerSnap.crouch = pState.isCrouching;
    outboundPlayerSnap.flashlightOn = pState.flashlightOn;
    outboundPlayerSnap.heldSlot = inventory.getActiveSlotIndex();
    outboundPlayerSnap.alive = !deathTriggered;
    outboundPlayerSnap.downed = localDowned;
    outboundPlayerSnap.inElevator = localInElevator;
    outboundPlayerSnap.roomName = pState.roomName;

    if (coop.isHost()) {
      outboundGenSnap.fusesInstalled = map.generator.fusesInstalled;
      outboundGenSnap.fueled = map.generator.fueled;
      outboundGenSnap.running = map.generator.running;
      outboundGenSnap.powerRestored = map.isPowerRestored();
      outboundGenSnap.elevCalled = map.elevator.called;
      outboundGenSnap.elevOpen = map.elevator.isOpen;
      outboundHostPacket.m = mState;
      coop.sendSnapshot(outboundHostPacket);
    } else {
      coop.sendSnapshot(outboundGuestPacket);
    }
  }

  dust.material.uniforms.uTime.value = elapsed;
  dust.material.uniforms.uLightPos.value.copy(pState.flashlightPos);
  dust.material.uniforms.uLightDir.value.copy(pState.flashlightDir);
  dust.material.uniforms.uLightStrength.value = pState.flashlightFactor;

  updateHUD(dt, rawDt);
  player.syncViewmodelAspect();
  postfx.render(elapsed);
}

// Inspection & Diagnostics Handle
window.__BODYCAM__ = {
  scene,
  camera,
  renderer,
  postfx,
  map,
  player,
  monster,
  audio,
  inventory,
  throwables,
  coop,
  remotePartner,
  pingSystem,
  planarReflector,
  propsReady: map.propsReady,
  monsterReady: monster.ready,
  resetGame,
  getWorldState: () => map.getWorldState(),
  applyWorldState: (snap) => map.applyWorldState(snap),
  getMonsterState: () => monster.getState(),
  applyMonsterState: (snap) => monster.applyState(snap),
  getDiagnostics: () => ({
    fps: measuredFps,
    recentPeakDtMs: Number(recentPeakDtMs.toFixed(2)),
    maxFrameDtMs: Number(maxFrameDtMs.toFixed(2)),
    gpuRenderer: gpuRendererString,
    planarReflections: planarReflector.visible,
    activeSlowZones: throwables.activeSlowZones.length,
    lastImpact: throwables.getLastImpact(),
    monster: monster.getState(),
    audioMuted: audio.isMuted(),
    heartbeat: audio.getHeartbeatStats(),
    coopRole: coop.getRole(),
    coopConnected: coop.isConnected(),
    coopDiagnostics: coop.getDiagnostics(),
    roomCode: coop.getFormattedCode(),
    difficulty: activeDifficulty.id,
  }),
};

// Optional URL Inspect Presets (strictly inactive during normal play)
if (inspectPreset) {
  inMatch = true;
  if (loadingOverlay) loadingOverlay.classList.add('hidden');
  overlay.classList.add('hidden');
  hud.classList.remove('hidden');

  const setCam = (col, row, yaw, pitch = -0.06, offX = 0, offZ = 0) => {
    const p = map.gridToWorld(col, row, 0);
    player.position.set(p.x + offX, 0, p.z + offZ);
    camera.position.set(p.x + offX, 1.66, p.z + offZ);
    player.setLookAngles(yaw, pitch);
  };

  if (inspectPreset === 'corridor') {
    setCam(9, 13, 0, -0.04);
  } else if (inspectPreset === 'corridor_off') {
    setCam(9, 13, 0, -0.04);
    player.setFlashlightEnabled(false);
  } else if (inspectPreset === 'monster') {
    setCam(9, 13, 0, -0.02);
    const wardDoor = map.doors.find((d) => d.id === 'door-ward');
    if (wardDoor) wardDoor.isOpen = true;
    const mPos = map.gridToWorld(9, 11, 0);
    mPos.z += 1.9;
    monster.setInspectPose(mPos, 0, true);
  } else if (inspectPreset === 'partner') {
    // Showcase procedural weathered Remote Partner Operative (`CAM-05`) + volumetric flashlight cone + tactical ping
    setCam(9, 13, 0, -0.04);
    const pPos = map.gridToWorld(9, 12, 0);
    remotePartner.setCallsign('CAM-05');
    remotePartner.setVisible(true);
    remotePartner.applySnapshot(
      {
        x: pPos.x,
        y: 0,
        z: pPos.z + 0.5,
        yaw: Math.PI + 0.35,
        pitch: -0.06,
        crouch: false,
        flashlightOn: true,
        alive: true,
        downed: false,
        inElevator: false,
      },
      true
    );
    pingSystem.spawnPing(pPos.x - 0.85, 0.05, pPos.z - 0.3, 0x58e2ff);
  } else if (inspectPreset === 'throw_stress') {
    setCam(9, 13, 0.22, -0.08);
    inventory.addItem('emp_flare', 4);
    inventory.addItem('bottle', 5);
    player.requestPlay();
  } else if (inspectPreset === 'stealth') {
    setCam(9, 13, 0, -0.04);
    player.setFlashlightEnabled(false);
    player.setCrouching(true);
    const mPos = map.gridToWorld(9, 11, 0);
    mPos.z += 1.9;
    monster.setInspectPose(mPos, 0, false);
    player.requestPlay();
  } else if (inspectPreset === 'escape_ready') {
    setCam(9, 1, 0.18, -0.05, -0.5, 1.05);
    inventory.addKey('generator_key', 'GEN');
    inventory.addKey('storage_key', 'STR');
    map.generator.installFuse();
    map.generator.installFuse();
    map.generator.installFuse();
    map.generator.markFueled();
    map.generator.start();
    player.requestPlay();
  } else if (inspectPreset === 'death') {
    setCam(9, 13, 0, 0.02);
    player.requestPlay();
    window.setTimeout(() => triggerDeathSequence(), 350);
  } else if (inspectPreset === 'jumpscare') {
    // Live calibrated close-up killer jumpscare inspection (0.62m head-bone distance + moody crimson face strobe)
    setCam(9, 13, 0, 0.02);
    player.setFlashlightEnabled(false); // rely on calibrated monster jumpscare face light (zero white blowout!)
    camera.fov = JUMPSCARE_CAMERA_FOV;
    camera.updateProjectionMatrix();
    camera.getWorldDirection(tmpCamForward);
    monster.ready.then(() => {
      monster.snapForJumpscare(camera.position, tmpCamForward);
      monster.getHeadWorldPosition(tmpMonsterHead);
      camera.lookAt(tmpMonsterHead);
    });
  } else if (inspectPreset === 'briefing_board') {
    // Entry Hall Ops Briefing Board on West solid wall (8, 13)
    setCam(9, 13, Math.PI / 2, -0.05, 0.25, 0);
    player.requestPlay();
  }
}

animate();
