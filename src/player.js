import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { createEmpFlareMesh, createBottleMesh } from './throwables.js';
import { buildFuelCanMesh } from './props.js';

const PLAYER_RADIUS = 0.36;
const STAND_HEIGHT = 1.66;
const CROUCH_HEIGHT = 1.04;
const DOWNED_HEIGHT = 0.62;

const WALK_SPEED = 3.1;
const SPRINT_SPEED = 5.15;
const CROUCH_SPEED = 1.65;
const DOWNED_SPEED = 0.78;
const REVIVE_DURATION = 2.5;

const STAMINA_DRAIN = 21;
const STAMINA_REGEN = 21;
const STAMINA_REGEN_DELAY = 0.52;

const BATTERY_DRAIN_PER_SEC = 1.25;
const CHARGER_RECHARGE_PER_SEC = 24.0;
const RELOAD_DURATION = 0.65;
const THROW_ANIM_DURATION = 0.34;

// Controlled FPS look sensitivity & spike-rejection bounds (prevents Chromium/Windows PointerLock snaps)
const MOUSE_SENSITIVITY = 0.00155;
const SPIKE_REJECT_PX = 120;
const DELTA_CLAMP_PX = 55;
const PITCH_LIMIT = Math.PI / 2 - 0.08;

export function createPlayer({
  camera,
  domElement,
  scene,
  map,
  inventory,
  throwables,
  audio = null,
  onToast,
  onPlayerNoise,
  getReviveTarget = null,
  onReviveComplete = null,
  onPing = null,
  onOpenBriefing = null,
}) {
  camera.rotation.order = 'YXZ';

  const controls = new PointerLockControls(camera, domElement);
  // Detach Three.js's raw unfiltered mousemove handler so we safely reject Windows/Chrome PointerLock spikes
  if (controls._onMouseMove) {
    domElement.ownerDocument.removeEventListener('mousemove', controls._onMouseMove);
  }

  const position = map.spawnPosition.clone();
  position.y = 0;

  let yaw = map.spawnYaw ?? 0;
  let pitch = 0;
  let ignoreLockEvents = 0;

  camera.position.set(position.x, STAND_HEIGHT, position.z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');

  // Movement & action state
  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    crouch: false,
    interactHeld: false,
  };

  let fallbackActive = false;
  let isDraggingLook = false;
  let dragMovedDist = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let lastWheelTime = 0;
  const activeListeners = { lock: [], unlock: [] };

  function isControlActive() {
    return controls.isLocked || fallbackActive;
  }

  function emitLifecycle(type) {
    for (let i = 0; i < activeListeners[type].length; i++) {
      activeListeners[type][i]();
    }
  }

  function requestPlay() {
    if (controls.isLocked || fallbackActive) return;

    const enableFallback = () => {
      if (controls.isLocked || fallbackActive) return;
      fallbackActive = true;
      emitLifecycle('lock');
    };

    if (typeof domElement.requestPointerLock !== 'function') {
      enableFallback();
      return;
    }

    try {
      const maybePromise = domElement.requestPointerLock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          enableFallback();
        });
      }
    } catch {
      enableFallback();
    }
  }

  function onPointerLockError() {
    if (!controls.isLocked && !fallbackActive) {
      fallbackActive = true;
      emitLifecycle('lock');
    }
  }

  document.addEventListener('pointerlockerror', onPointerLockError);

  controls.addEventListener('lock', () => {
    fallbackActive = false;
    ignoreLockEvents = 3;
    emitLifecycle('lock');
  });

  controls.addEventListener('unlock', () => {
    clearInputs();
    emitLifecycle('unlock');
  });

  // --- Mouse Look & Left-Click Primary Use / Throw ---
  function onMouseDown(e) {
    if (e.button !== 0) return;

    if (controls.isLocked) {
      triggerPrimaryAction();
      return;
    }

    if (!fallbackActive) return;
    isDraggingLook = true;
    dragMovedDist = 0;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
  }

  function onMouseMove(e) {
    if (controls.isLocked) {
      if (ignoreLockEvents > 0) {
        ignoreLockEvents -= 1;
        return;
      }
      const rawX = e.movementX || 0;
      const rawY = e.movementY || 0;
      if (Math.abs(rawX) > SPIKE_REJECT_PX || Math.abs(rawY) > SPIKE_REJECT_PX) {
        return;
      }
      const dx = Math.max(-DELTA_CLAMP_PX, Math.min(DELTA_CLAMP_PX, rawX));
      const dy = Math.max(-DELTA_CLAMP_PX, Math.min(DELTA_CLAMP_PX, rawY));
      yaw -= dx * MOUSE_SENSITIVITY;
      pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - dy * MOUSE_SENSITIVITY));
      return;
    }

    if (!fallbackActive || !isDraggingLook) return;
    const rawX = e.clientX - lastDragX;
    const rawY = e.clientY - lastDragY;
    lastDragX = e.clientX;
    lastDragY = e.clientY;
    dragMovedDist += Math.hypot(rawX, rawY);

    const dx = Math.max(-DELTA_CLAMP_PX, Math.min(DELTA_CLAMP_PX, rawX));
    const dy = Math.max(-DELTA_CLAMP_PX, Math.min(DELTA_CLAMP_PX, rawY));
    yaw -= dx * MOUSE_SENSITIVITY * 1.2;
    pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - dy * MOUSE_SENSITIVITY * 1.2));
  }

  function onMouseUp(e) {
    if (e.button === 0 && fallbackActive && !controls.isLocked && isDraggingLook) {
      // Short click (not a drag-look) triggers primary slot action in fallback mode
      if (dragMovedDist < 6) {
        triggerPrimaryAction();
      }
    }
    isDraggingLook = false;
  }

  function onWheel(e) {
    if (!isControlActive() || gameEscaped || gameDead || !inventory) return;
    const now = performance.now();
    if (now - lastWheelTime < 75) return;
    if (Math.abs(e.deltaY) < 4) return;
    lastWheelTime = now;
    inventory.cycleSlot(e.deltaY > 0 ? 1 : -1);
    if (audio) audio.playSlotSwitch();
  }

  domElement.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('wheel', onWheel, { passive: true });

  let velocityX = 0;
  let velocityZ = 0;
  let currentEyeHeight = STAND_HEIGHT;
  let currentRoll = 0;

  let bobPhase = 0;
  let bobWeight = 0;

  let stamina = 100;
  let staminaDelay = 0;
  let staminaExhausted = false;

  // Flashlight, reload, throw, footsteps & charging state
  let flashlightOn = true;
  let battery = 100;
  let reloadTimer = 0;
  let reloadRefilled = false;
  let throwAnimTimer = 0;
  let chargeBeepAccum = 0;
  let fuelingTimer = 0;
  let fuelGlugAccum = 0;
  let footstepAccum = 0;
  let nervousFlickerAmount = 0; // Subtle nervous flashlight flicker when monster < 6.5m
  let jumpscareFlickerMult = 1; // Rapid strobe multiplier during death jumpscare
  const FUELING_DURATION = 1.2;
  let gameEscaped = false;
  let gameDead = false;
  let gameDowned = false;
  let reviveProgress = 0;
  let customSpawnPosition = null;
  let networkDelegate = null;
  let batteryDrainMult = 1.0;
  let staminaRegenMult = 1.0;
  let downedLungeTimer = 0;
  const DOWNED_LUNGE_DURATION = 0.45;

  let activePrompt = '';
  let activePromptLocked = false;
  let activeTarget = null;

  // --- Realistic Balanced Tactical Flashlight Beam (zero close-wall white blowout) ---
  const MAIN_SPOT_INTENSITY = 19;
  const SPILL_SPOT_INTENSITY = 3.4;
  const BOUNCE_LIGHT_INTENSITY = 0.35;

  const mainSpot = new THREE.SpotLight(0xe6ebf0, MAIN_SPOT_INTENSITY, 24, Math.PI / 4.2, 0.65, 2.0);
  mainSpot.castShadow = true;
  mainSpot.shadow.mapSize.set(1024, 1024);
  mainSpot.shadow.camera.near = 0.18;
  mainSpot.shadow.camera.far = 24;
  mainSpot.shadow.bias = -0.0004;
  mainSpot.shadow.normalBias = 0.025;
  scene.add(mainSpot);
  scene.add(mainSpot.target);

  const spillSpot = new THREE.SpotLight(0xcdd9e6, SPILL_SPOT_INTENSITY, 11, Math.PI / 2.2, 0.9, 2.0);
  spillSpot.castShadow = false;
  scene.add(spillSpot);
  scene.add(spillSpot.target);

  const bounceLight = new THREE.PointLight(0xd2dee8, BOUNCE_LIGHT_INTENSITY, 4.2, 2.0);
  bounceLight.castShadow = false;
  scene.add(bounceLight);

  // --- Dedicated Depth-Cleared Viewmodel Scene (3D Flashlight right + compact Held Item left) ---
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(55, camera.aspect, 0.02, 4.0);

  const vmAmbient = new THREE.AmbientLight(0x3a4954, 0.54);
  const vmKey = new THREE.DirectionalLight(0xb8cad8, 0.85);
  vmKey.position.set(-0.6, 1.2, 0.8);
  const vmBounce = new THREE.PointLight(0xd8e4ee, 0.45, 2.5, 2.0);
  vmBounce.position.set(0.18, -0.1, -0.6);
  viewmodelScene.add(vmAmbient, vmKey, vmBounce);

  // Right-hand 3D anodized tactical flashlight
  const {
    viewmodelRoot: flashlightViewmodel,
    lensMat: flashlightLensMat,
    reflectorMat: flashlightReflectorMat,
  } = createTacticalFlashlightViewmodel();
  viewmodelScene.add(flashlightViewmodel);

  // Compact lower-left held item viewmodel (EMP Flare, Bottle, or Spare Battery when active & count > 0)
  const leftHandRig = new THREE.Group();
  const heldEmpMesh = createEmpFlareMesh();
  heldEmpMesh.scale.setScalar(0.82);
  heldEmpMesh.rotation.set(0.24, 0.3, -0.18);

  const heldBottleMesh = createBottleMesh();
  heldBottleMesh.scale.setScalar(0.76);
  heldBottleMesh.rotation.set(0.18, 0.25, -0.14);

  const heldBatteryMesh = createHeldBatteryMesh();
  heldBatteryMesh.scale.setScalar(0.8);
  heldBatteryMesh.rotation.set(0.28, 0.4, -0.2);

  const heldFuelMesh = buildFuelCanMesh(null);
  heldFuelMesh.scale.setScalar(0.42);
  heldFuelMesh.position.set(0.02, -0.09, 0.02);
  heldFuelMesh.rotation.set(0.12, 0.52, -0.1);

  for (const m of [heldEmpMesh, heldBottleMesh, heldBatteryMesh, heldFuelMesh]) {
    m.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    m.visible = false;
    leftHandRig.add(m);
  }
  viewmodelScene.add(leftHandRig);

  const vmBasePos = new THREE.Vector3(0.195, -0.175, -0.34);
  const vmBaseRot = new THREE.Euler(0.035, 0.085, -0.04, 'YXZ');
  const leftBasePos = new THREE.Vector3(-0.215, -0.195, -0.37);
  const tmpCamQuatInv = new THREE.Quaternion();
  const tmpRelLagQuat = new THREE.Quaternion();
  const tmpVmBaseQuat = new THREE.Quaternion().setFromEuler(vmBaseRot);
  const tmpReloadQuat = new THREE.Quaternion();
  const tmpReloadEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Subtle calm flashlight lag
  const flashlightQuat = camera.quaternion.clone();
  const flashlightPos = new THREE.Vector3();
  const flashlightDir = new THREE.Vector3(0, 0, -1);
  const localRigOffset = new THREE.Vector3(0.17, -0.18, -0.16);

  // Pre-allocated scratch objects
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpDesiredRigPos = new THREE.Vector3();
  const tmpBobRigOffset = new THREE.Vector3();
  const tmpCameraDir = new THREE.Vector3();
  const tmpToTarget = new THREE.Vector3();
  const tmpThrowOrigin = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  function syncHeldItemVisibility() {
    if (!inventory) return;
    const slot = inventory.getActiveSlot();
    heldEmpMesh.visible = slot.id === 'emp_flare' && slot.count > 0;
    heldBottleMesh.visible = slot.id === 'bottle' && slot.count > 0;
    heldBatteryMesh.visible = slot.id === 'battery' && slot.count > 0;
    heldFuelMesh.visible = slot.id === 'fuel' && slot.count > 0;
  }
  syncHeldItemVisibility();
  if (inventory) {
    inventory.onChange(syncHeldItemVisibility);
  }

  function syncFlashlightImmediate() {
    camera.quaternion.setFromEuler(tmpEuler.set(pitch, yaw, currentRoll, 'YXZ'));
    flashlightQuat.copy(camera.quaternion);
    flashlightPos.copy(localRigOffset).applyQuaternion(camera.quaternion).add(camera.position);
    flashlightDir.set(0, 0, -1).applyQuaternion(flashlightQuat).normalize();

    mainSpot.position.copy(flashlightPos);
    mainSpot.target.position.copy(flashlightPos).addScaledVector(flashlightDir, 14);
    mainSpot.target.updateMatrixWorld();

    spillSpot.position.copy(flashlightPos);
    spillSpot.target.position.copy(flashlightPos).addScaledVector(flashlightDir, 12);
    spillSpot.target.updateMatrixWorld();

    bounceLight.position.copy(flashlightPos).addScaledVector(flashlightDir, 0.45);
  }
  syncFlashlightImmediate();

  function setLookAngles(newYaw, newPitch = 0) {
    yaw = newYaw;
    pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, newPitch));
    syncFlashlightImmediate();
  }

  function setFlashlightEnabled(enabled) {
    flashlightOn = Boolean(enabled);
  }

  function setBatteryLevel(pct) {
    battery = Math.max(0, Math.min(100, pct));
  }

  function setCrouching(flag) {
    keys.crouch = Boolean(flag);
    currentEyeHeight = keys.crouch ? CROUCH_HEIGHT : STAND_HEIGHT;
  }

  function setNervousFlicker(amount) {
    nervousFlickerAmount = Math.max(0, Math.min(1, amount));
  }

  function setJumpscareFlicker(mult) {
    jumpscareFlickerMult = Math.max(0, Math.min(1.6, mult));
  }

  function setEscaped(flag) {
    gameEscaped = Boolean(flag);
    if (gameEscaped) {
      clearInputs();
      fallbackActive = false;
      isDraggingLook = false;
      try {
        if (document.pointerLockElement) document.exitPointerLock();
      } catch {
        // Ignore if pointer lock is not active
      }
    }
  }

  function setDead(flag) {
    gameDead = Boolean(flag);
    if (gameDead) {
      gameDowned = false;
      reviveProgress = 0;
      clearInputs();
      fallbackActive = false;
      isDraggingLook = false;
    }
  }

  function setDowned(flag) {
    gameDowned = Boolean(flag);
    if (gameDowned) {
      reviveProgress = 0;
      fuelingTimer = 0;
      reloadTimer = 0;
      keys.sprint = false;
      keys.interactHeld = false;
    }
  }

  function setSpawnPosition(pos) {
    customSpawnPosition = pos ? pos.clone() : null;
    if (customSpawnPosition) {
      position.set(customSpawnPosition.x, 0, customSpawnPosition.z);
      camera.position.set(position.x, currentEyeHeight, position.z);
      syncFlashlightImmediate();
    }
  }

  function setNetworkDelegate(delegate) {
    networkDelegate = delegate || null;
  }

  function setDifficulty(preset) {
    if (!preset) return;
    batteryDrainMult = preset.batteryDrainMult ?? 1.0;
    staminaRegenMult = preset.staminaRegenMult ?? 1.0;
  }

  function triggerDownedLunge() {
    downedLungeTimer = DOWNED_LUNGE_DURATION;
  }

  function releasePointerLock() {
    fallbackActive = false;
    isDraggingLook = false;
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch {
      // Ignore
    }
  }

  function reset() {
    clearInputs();
    gameEscaped = false;
    gameDead = false;
    gameDowned = false;
    reviveProgress = 0;
    fallbackActive = false;
    isDraggingLook = false;
    const spawnBase = customSpawnPosition || map.spawnPosition;
    position.copy(spawnBase);
    position.y = 0;
    yaw = map.spawnYaw ?? 0;
    pitch = 0;
    velocityX = 0;
    velocityZ = 0;
    currentEyeHeight = STAND_HEIGHT;
    currentRoll = 0;
    bobPhase = 0;
    bobWeight = 0;
    stamina = 100;
    staminaDelay = 0;
    staminaExhausted = false;
    flashlightOn = true;
    battery = 100;
    reloadTimer = 0;
    reloadRefilled = false;
    throwAnimTimer = 0;
    chargeBeepAccum = 0;
    fuelingTimer = 0;
    fuelGlugAccum = 0;
    footstepAccum = 0;
    nervousFlickerAmount = 0;
    jumpscareFlickerMult = 1;
    downedLungeTimer = 0;
    activePrompt = '';
    activePromptLocked = false;
    activeTarget = null;
    camera.position.set(position.x, STAND_HEIGHT, position.z);
    syncHeldItemVisibility();
    syncFlashlightImmediate();
  }

  function notify(msg) {
    if (typeof onToast === 'function') onToast(msg);
  }

  // --- Manual Battery Reload (Slot 1 + LMB, or B from any slot) ---
  function triggerBatteryReload() {
    if (gameEscaped || gameDead || gameDowned || !inventory) return false;
    if (reloadTimer > 0) return false;
    if (battery >= 95) {
      notify('BATTERY FULL');
      if (audio) audio.playDenied();
      return false;
    }
    if (inventory.getCount('battery') <= 0) {
      notify('NO SPARE BATTERY');
      if (audio) audio.playDenied();
      return false;
    }
    inventory.consumeItem('battery', 1);
    reloadTimer = RELOAD_DURATION;
    reloadRefilled = false;
    if (audio) audio.playBatteryReload();
    notify('Reloading Flashlight Battery...');
    return true;
  }

  // --- Phase 4 Co-op Ready Callable World Actions (Host-authoritative via optional networkDelegate) ---
  const actions = {
    collectPickup(pickupId) {
      const pickup = map.pickups.find((p) => p.id === pickupId);
      if (!pickup || pickup.collected) return false;
      if (networkDelegate && networkDelegate.isGuest) {
        networkDelegate.requestPickup(pickupId);
        return true;
      }
      if (pickup.type === 'fuse') {
        if (!inventory.addItem('fuse', 1)) {
          notify('Fuse inventory full');
          return false;
        }
        pickup.collect();
        if (audio) audio.playPickup('fuse');
        notify(`Picked up Industrial Fuse (${inventory.getCount('fuse')}/3)`);
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      if (pickup.type === 'fuel') {
        if (!inventory.addItem('fuel', 1)) {
          notify('Already carrying Fuel Can');
          return false;
        }
        pickup.collect();
        if (audio) audio.playPickup('fuel');
        notify('Picked up Fuel Can (Slot 5) — Pour into GENERATOR');
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      if (pickup.type === 'key') {
        pickup.collect();
        inventory.addKey(pickup.keyId, pickup.keyShortName || pickup.label.toUpperCase());
        if (audio) audio.playPickup('key');
        notify(`Picked up ${pickup.label}`);
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      if (pickup.type === 'battery') {
        if (!inventory.addItem('battery', 1)) {
          notify('Battery stack full (max 9)');
          return false;
        }
        pickup.collect();
        if (audio) audio.playPickup('battery');
        notify(`Picked up Spare Battery (Slot 1: x${inventory.getCount('battery')})`);
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      if (pickup.type === 'emp_flare') {
        if (!inventory.addItem('emp_flare', 1)) {
          notify('EMP Flare stack full');
          return false;
        }
        pickup.collect();
        if (audio) audio.playPickup('emp_flare');
        notify(`Picked up EMP Flare (Slot 2: x${inventory.getCount('emp_flare')})`);
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      if (pickup.type === 'bottle') {
        if (!inventory.addItem('bottle', 1)) {
          notify('Bottle stack full');
          return false;
        }
        pickup.collect();
        if (audio) audio.playPickup('bottle');
        notify(`Picked up Glass Bottle (Slot 3: x${inventory.getCount('bottle')})`);
        networkDelegate?.onHostPickupClaimed?.(pickup, 'host');
        return true;
      }
      return false;
    },

    installFuse() {
      const gen = map.generator;
      if (gen.fusesInstalled >= gen.maxFuses) {
        notify('All 3 fuses are already installed in the Generator');
        return false;
      }
      if (inventory.getCount('fuse') <= 0) {
        notify(`FUSE PANEL: ${gen.fusesInstalled}/3 — Find remaining fuses`);
        if (audio) audio.playDenied();
        return false;
      }
      if (networkDelegate && networkDelegate.isGuest) {
        inventory.consumeItem('fuse', 1);
        networkDelegate.requestInstallFuse();
        if (audio) audio.playFuseInstall(gen.fusesInstalled + 1);
        return true;
      }
      inventory.consumeItem('fuse', 1);
      gen.installFuse();
      if (audio) audio.playFuseInstall(gen.fusesInstalled);
      networkDelegate?.onHostFuseInstalled?.(gen.fusesInstalled);
      if (gen.fusesInstalled >= gen.maxFuses) {
        notify(
          gen.fueled
            ? '3/3 Fuses Installed — Flip Generator Start Lever!'
            : '3/3 Fuses Installed — Now pour Fuel Can into Generator'
        );
      } else {
        notify(`Fuse Installed in Generator (${gen.fusesInstalled}/${gen.maxFuses})`);
      }
      return true;
    },

    pourFuel() {
      const gen = map.generator;
      if (gen.fueled) {
        notify('Generator fuel tank is already full');
        return false;
      }
      if (fuelingTimer > 0) return false;
      if (inventory.getCount('fuel') <= 0) {
        notify('FUEL EMPTY — Find Fuel Can in STORAGE');
        if (audio) audio.playDenied();
        return false;
      }
      fuelingTimer = FUELING_DURATION;
      fuelGlugAccum = 0;
      if (audio) audio.playFuelPourTick();
      notify('Pouring Fuel into Generator...');
      return true;
    },

    startGenerator() {
      const gen = map.generator;
      if (gen.running) {
        notify('Generator is already running — Call the Exit Elevator');
        return false;
      }
      if (gen.fusesInstalled < gen.maxFuses && !gen.fueled) {
        if (audio) audio.playDenied();
        notify('CANNOT START — Needs 3/3 Fuses & Fuel');
        return false;
      }
      if (gen.fusesInstalled < gen.maxFuses) {
        if (audio) audio.playDenied();
        notify(`CANNOT START — Requires 3/3 Fuses (${gen.fusesInstalled}/3 installed)`);
        return false;
      }
      if (!gen.fueled) {
        if (audio) audio.playDenied();
        notify('CANNOT START — Generator Out of Fuel');
        return false;
      }
      if (networkDelegate && networkDelegate.isGuest) {
        networkDelegate.requestStartGenerator();
        return true;
      }
      gen.start();
      if (audio) audio.playGeneratorStart(gen.fuelInletWorldPos);
      networkDelegate?.onHostGeneratorStarted?.();
      notify('GENERATOR ONLINE — FACILITY POWER RESTORED. CALL THE EXIT ELEVATOR.');
      return true;
    },

    callElevator() {
      const elev = map.elevator;
      if (!elev.powerRestored) {
        if (audio) audio.playDenied();
        notify('NO POWER — Restore Fuses & Fuel in GENERATOR');
        return false;
      }
      if (elev.called) {
        notify('Elevator doors are open — Step inside to escape');
        return false;
      }
      if (networkDelegate && networkDelegate.isGuest) {
        networkDelegate.requestCallElevator();
        return true;
      }
      elev.callElevator();
      if (audio) audio.playElevatorCall(elev.callPanelWorldPos);
      networkDelegate?.onHostElevatorCalled?.();
      notify('EXIT ELEVATOR OPEN — STEP INSIDE TO ESCAPE');
      return true;
    },

    toggleOrUnlockDoor(doorId) {
      const door = map.getDoorById ? map.getDoorById(doorId) : map.doors.find((d) => d.id === doorId);
      if (!door) return false;
      if (door.isLocked) {
        if (door.requiredKey && inventory.hasKey(door.requiredKey)) {
          if (networkDelegate && networkDelegate.isGuest) {
            networkDelegate.requestUnlockDoor(doorId);
            return true;
          }
          door.unlock();
          if (audio) audio.playDoorUnlock(door.interactPos);
          networkDelegate?.onHostDoorChanged?.(door, 'unlock');
          notify(`Unlocked ${door.roomName} with ${door.requiredKeyLabel}`);
          return true;
        }
        door.rattle();
        if (audio) audio.playDoorLockedRattle(door.interactPos);
        notify(`Locked — Requires ${door.requiredKeyLabel}`);
        return false;
      }
      if (networkDelegate && networkDelegate.isGuest) {
        networkDelegate.requestToggleDoor(doorId);
        return true;
      }
      door.toggle();
      if (audio) audio.playDoorToggle(door.isOpen, door.interactPos);
      networkDelegate?.onHostDoorChanged?.(door, 'toggle');
      return true;
    },

    throwItem(type, origin, dir) {
      if (!throwables) return false;
      throwables.throwItem(type, origin, dir);
      networkDelegate?.onLocalThrow?.(type, origin, dir);
      return true;
    },
  };

  // --- Primary Left-Click Action (Reload on Slot 1, Throw on Slot 2 EMP / Slot 3 Bottle) ---
  function triggerPrimaryAction() {
    if (gameEscaped || gameDead || gameDowned || !inventory) return false;
    const slot = inventory.getActiveSlot();

    if (slot.id === 'battery') {
      return triggerBatteryReload();
    }

    if (slot.id === 'emp_flare' || slot.id === 'bottle') {
      if (throwAnimTimer > 0.12) return false;
      if (slot.count <= 0) {
        notify(`NO ${slot.label} LEFT`);
        if (audio) audio.playDenied();
        return false;
      }
      if (!throwables) return false;

      inventory.consumeItem(slot.id, 1);
      throwAnimTimer = THROW_ANIM_DURATION;

      camera.getWorldDirection(tmpCameraDir);
      tmpRight.crossVectors(tmpCameraDir, upAxis).normalize();
      tmpThrowOrigin
        .copy(camera.position)
        .addScaledVector(tmpCameraDir, 0.32)
        .addScaledVector(tmpRight, 0.12);
      tmpThrowOrigin.y -= 0.12;

      actions.throwItem(slot.id, tmpThrowOrigin, tmpCameraDir);
      return true;
    }

    return false;
  }

  function tryInteract() {
    if (gameEscaped || gameDead || gameDowned || !activeTarget) return false;
    if (activeTarget.kind === 'revivePartner') return true;

    if (activeTarget.kind === 'pickup') {
      return actions.collectPickup(activeTarget.pickup.id);
    }
    if (activeTarget.kind === 'generatorFusePanel') {
      return actions.installFuse();
    }
    if (activeTarget.kind === 'generatorFuelInlet') {
      return actions.pourFuel();
    }
    if (activeTarget.kind === 'generatorStartLever') {
      return actions.startGenerator();
    }
    if (activeTarget.kind === 'elevatorCallPanel') {
      return actions.callElevator();
    }
    if (activeTarget.kind === 'briefingBoard') {
      if (typeof onOpenBriefing === 'function') onOpenBriefing();
      return true;
    }
    if (activeTarget.kind === 'batteryCharger') {
      if (battery >= 99.5) {
        notify('BATTERY FULL');
      }
      return true;
    }
    if (activeTarget.kind === 'door') {
      return actions.toggleOrUnlockDoor(activeTarget.door.id);
    }
    return false;
  }

  function onKeyDown(e) {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.sprint = true;
        break;
      case 'ControlLeft':
      case 'ControlRight':
      case 'KeyC':
        keys.crouch = true;
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
      case 'Digit4':
      case 'Digit5':
      case 'Digit6':
        if (isControlActive() && !gameEscaped && !gameDead && inventory && !e.repeat) {
          const idx = Number(e.code.slice(5)) - 1;
          if (inventory.selectSlot(idx) && audio) {
            audio.playSlotSwitch();
          }
        }
        break;
      case 'KeyB':
        if (isControlActive() && !gameEscaped && !gameDead && !e.repeat) {
          triggerBatteryReload();
        }
        break;
      case 'KeyF':
        if (isControlActive() && !gameEscaped && !gameDead && !e.repeat) {
          if (!flashlightOn && battery <= 0) {
            if (audio) audio.playDenied();
            notify('Flashlight battery depleted — press B to reload or find a battery');
          } else {
            flashlightOn = !flashlightOn;
            if (audio) audio.playFlashlightClick(flashlightOn);
          }
        }
        break;
      case 'KeyE':
        keys.interactHeld = true;
        if (isControlActive() && !gameEscaped && !gameDead && !gameDowned && !e.repeat) {
          tryInteract();
        }
        break;
      case 'KeyG':
        if (isControlActive() && !gameEscaped && !gameDead && !e.repeat) {
          if (typeof onPing === 'function') {
            camera.getWorldDirection(tmpCameraDir);
            onPing(camera.position, tmpCameraDir);
          }
        }
        break;
      case 'Escape':
        if (fallbackActive && !controls.isLocked) {
          fallbackActive = false;
          isDraggingLook = false;
          clearInputs();
          emitLifecycle('unlock');
        }
        break;
      default:
        break;
    }
  }

  function onKeyUp(e) {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.sprint = false;
        break;
      case 'ControlLeft':
      case 'ControlRight':
      case 'KeyC':
        keys.crouch = false;
        break;
      case 'KeyE':
        keys.interactHeld = false;
        break;
      default:
        break;
    }
  }

  function clearInputs() {
    keys.forward = false;
    keys.backward = false;
    keys.left = false;
    keys.right = false;
    keys.sprint = false;
    keys.crouch = false;
    keys.interactHeld = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearInputs);

  /**
   * Interaction Priority:
   * 1) Pickups / Keys  >  2) Elevator Fuse Panel & Wall Battery Charger  >  3) Doors
   */
  function updateInteractables() {
    activeTarget = null;
    activePrompt = '';
    activePromptLocked = false;

    if (gameDowned) {
      activePrompt = 'DOWNED — AWAITING PARTNER REVIVE [E]';
      activePromptLocked = true;
      return;
    }

    camera.getWorldDirection(tmpCameraDir);

    // Priority 0: Revive Downed Duo Partner (within 2.15m)
    if (typeof getReviveTarget === 'function') {
      const partner = getReviveTarget();
      if (partner && partner.canRevive && partner.position) {
        const dx = partner.position.x - position.x;
        const dz = partner.position.z - position.z;
        if (Math.hypot(dx, dz) <= 2.15) {
          activeTarget = { kind: 'revivePartner', partner };
          if (reviveProgress > 0.01) {
            const pct = Math.min(100, Math.round((reviveProgress / REVIVE_DURATION) * 100));
            activePrompt = `REVIVING PARTNER... (${pct}%)`;
          } else {
            activePrompt = '[E] Hold to Revive Partner';
          }
          return;
        }
      }
    }

    // Priority 1: Pickups & Keys
    let bestPickupScore = Infinity;
    let bestPickup = null;

    for (let i = 0; i < map.pickups.length; i++) {
      const pickup = map.pickups[i];
      if (pickup.collected) continue;
      tmpToTarget.subVectors(pickup.position, camera.position);
      const dist = tmpToTarget.length();
      if (dist > 2.6) continue;

      tmpToTarget.divideScalar(dist || 1);
      const align = tmpCameraDir.dot(tmpToTarget);
      if (align < 0.42 && dist > 1.35) continue;

      const score = dist - align * 0.7;
      if (score < bestPickupScore) {
        bestPickupScore = score;
        bestPickup = pickup;
      }
    }

    if (bestPickup) {
      activeTarget = { kind: 'pickup', pickup: bestPickup };
      if (bestPickup.type === 'fuse') {
        activePrompt = '[E] Pick up Industrial Fuse (Slot 4)';
      } else if (bestPickup.type === 'fuel') {
        activePrompt = '[E] Pick up Fuel Can (Slot 5)';
      } else if (bestPickup.type === 'key') {
        activePrompt = `[E] Pick up ${bestPickup.label}`;
      } else if (bestPickup.type === 'battery') {
        activePrompt = '[E] Pick up Spare Battery (Slot 1)';
      } else if (bestPickup.type === 'emp_flare') {
        activePrompt = '[E] Pick up EMP Flare (Slot 2)';
      } else if (bestPickup.type === 'bottle') {
        activePrompt = '[E] Pick up Glass Bottle (Slot 3)';
      }
      return;
    }

    // Priority 2: Closest Interactive Station (Generator Fuse Panel, Fuel Inlet, Start Lever, Elevator Call Panel, Wall Charger)
    let bestStationScore = Infinity;
    let bestStation = null;

    function considerStation(kind, worldPos, maxDist) {
      tmpToTarget.subVectors(worldPos, camera.position);
      const dist = tmpToTarget.length();
      if (dist > maxDist) return;
      tmpToTarget.divideScalar(dist || 1);
      const align = tmpCameraDir.dot(tmpToTarget);
      if (align < 0.35 && dist > 1.45) return;
      const score = dist - align * 0.85;
      if (score < bestStationScore) {
        bestStationScore = score;
        bestStation = kind;
      }
    }

    if (map.generator) {
      considerStation('generatorFusePanel', map.generator.fusePanelWorldPos, 2.75);
      considerStation('generatorFuelInlet', map.generator.fuelInletWorldPos, 2.65);
      considerStation('generatorStartLever', map.generator.startLeverWorldPos, 2.65);
    }
    if (map.elevator) {
      considerStation('elevatorCallPanel', map.elevator.callPanelWorldPos, 2.75);
    }
    if (map.batteryCharger) {
      considerStation('batteryCharger', map.batteryCharger.worldPos, 2.55);
    }
    if (map.briefingBoard) {
      considerStation('briefingBoard', map.briefingBoard.worldPos, 2.65);
    }

    if (bestStation) {
      activeTarget = { kind: bestStation };
      const gen = map.generator;
      const elev = map.elevator;

      if (bestStation === 'generatorFusePanel') {
        if (gen.fusesInstalled >= gen.maxFuses) {
          activePrompt = 'Generator Fuse Panel (3/3 Installed)';
        } else if (inventory.getCount('fuse') > 0) {
          activePrompt = `[E] Install Fuse (${gen.fusesInstalled}/${gen.maxFuses})`;
        } else {
          activePrompt = `[FUSE PANEL: ${gen.fusesInstalled}/3 — Find remaining fuses]`;
          activePromptLocked = true;
        }
      } else if (bestStation === 'generatorFuelInlet') {
        if (gen.fueled) {
          activePrompt = 'Generator Fuel Tank: FULL';
        } else if (fuelingTimer > 0) {
          const pct = Math.round((1 - fuelingTimer / FUELING_DURATION) * 100);
          activePrompt = `POURING FUEL... (${pct}%)`;
        } else if (inventory.getCount('fuel') > 0) {
          activePrompt = '[E] Pour Fuel into Generator';
        } else {
          activePrompt = '[FUEL EMPTY — Find Fuel Can in STORAGE]';
          activePromptLocked = true;
        }
      } else if (bestStation === 'generatorStartLever') {
        if (gen.running) {
          activePrompt = 'Generator Running — Facility Power Online';
        } else if (gen.fusesInstalled < gen.maxFuses && !gen.fueled) {
          activePrompt = '[CANNOT START — Needs 3/3 Fuses & Fuel]';
          activePromptLocked = true;
        } else if (gen.fusesInstalled < gen.maxFuses) {
          activePrompt = `[CANNOT START — Requires 3/3 Fuses (${gen.fusesInstalled}/3 installed)]`;
          activePromptLocked = true;
        } else if (!gen.fueled) {
          activePrompt = '[CANNOT START — Generator Out of Fuel]';
          activePromptLocked = true;
        } else {
          activePrompt = '[E] Start Generator';
        }
      } else if (bestStation === 'elevatorCallPanel') {
        if (!elev.powerRestored) {
          activePrompt = '[NO POWER — Restore Fuses & Fuel in GENERATOR]';
          activePromptLocked = true;
        } else if (!elev.called) {
          activePrompt = '[E] Call Elevator';
        } else {
          activePrompt = 'Exit Elevator Open — Step Inside to Escape';
        }
      } else if (bestStation === 'batteryCharger') {
        if (battery >= 99.5) {
          activePrompt = 'Wall Battery Charger — Battery Full (100%)';
        } else if (keys.interactHeld) {
          activePrompt = `RECHARGING FLASHLIGHT... (${Math.round(battery)}%)`;
        } else {
          activePrompt = `[E] Hold to Recharge Flashlight (${Math.round(battery)}%)`;
        }
      } else if (bestStation === 'briefingBoard') {
        activePrompt = '[E] Read Operations Briefing';
      }
      return;
    }

    // Priority 3: Interactive Hinged Doors
    let bestDoorScore = Infinity;
    let bestDoor = null;

    for (let i = 0; i < map.doors.length; i++) {
      const door = map.doors[i];
      tmpToTarget.subVectors(door.interactPos, camera.position);
      const dist = tmpToTarget.length();
      if (dist > 2.65) continue;

      tmpToTarget.divideScalar(dist || 1);
      const align = tmpCameraDir.dot(tmpToTarget);
      if (align < 0.32 && dist > 1.5) continue;

      const score = dist - align * 0.65;
      if (score < bestDoorScore) {
        bestDoorScore = score;
        bestDoor = door;
      }
    }

    if (bestDoor) {
      activeTarget = { kind: 'door', door: bestDoor };
      if (bestDoor.isLocked) {
        if (bestDoor.requiredKey && inventory.hasKey(bestDoor.requiredKey)) {
          activePrompt = `[E] Unlock & Open Door (${bestDoor.roomName})`;
        } else {
          activePrompt = `[LOCKED — Requires ${bestDoor.requiredKeyLabel}]`;
          activePromptLocked = true;
        }
      } else {
        activePrompt = bestDoor.isOpen ? '[E] Close Door' : '[E] Open Door';
      }
    }
  }

  function update(dt, elapsed) {
    const active = isControlActive() && !gameEscaped && !gameDead;
    const moveForward = (keys.forward ? 1 : 0) - (keys.backward ? 1 : 0);
    const moveStrafe = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const isMovingInput = active && (moveForward !== 0 || moveStrafe !== 0);
    const isCrouching = active && keys.crouch;

    // Sprint & stamina (disabled while DOWNED)
    const wantsSprint =
      active && !gameDowned && keys.sprint && !isCrouching && isMovingInput && moveForward >= 0;
    const isSprinting = wantsSprint && !staminaExhausted && stamina > 0;

    if (isSprinting) {
      stamina = Math.max(0, stamina - STAMINA_DRAIN * dt);
      staminaDelay = STAMINA_REGEN_DELAY;
      if (stamina <= 0) staminaExhausted = true;
    } else {
      if (staminaDelay > 0) {
        staminaDelay = Math.max(0, staminaDelay - dt);
      } else {
        stamina = Math.min(100, stamina + STAMINA_REGEN * staminaRegenMult * dt);
        if (staminaExhausted && stamina >= 22) staminaExhausted = false;
      }
    }

    let targetSpeed = WALK_SPEED;
    if (gameDowned) targetSpeed = DOWNED_SPEED;
    else if (isCrouching) targetSpeed = CROUCH_SPEED;
    else if (isSprinting) targetSpeed = SPRINT_SPEED;

    tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    tmpRight.crossVectors(tmpForward, upAxis).normalize();

    let targetVX = 0;
    let targetVZ = 0;
    if (isMovingInput) {
      const len = Math.hypot(moveForward, moveStrafe) || 1;
      const nf = moveForward / len;
      const ns = moveStrafe / len;

      targetVX = (tmpForward.x * nf + tmpRight.x * ns) * targetSpeed;
      targetVZ = (tmpForward.z * nf + tmpRight.z * ns) * targetSpeed;
    }

    const blend = 1 - Math.exp(-(isMovingInput ? 13.0 : 15.0) * dt);
    velocityX += (targetVX - velocityX) * blend;
    velocityZ += (targetVZ - velocityZ) * blend;

    const prevX = position.x;
    const prevZ = position.z;
    position.x += velocityX * dt;
    position.z += velocityZ * dt;

    map.resolveCircleCollision(position, PLAYER_RADIUS);

    const actualSpeed = Math.hypot(position.x - prevX, position.z - prevZ) / Math.max(dt, 1e-4);

    // Smooth crouch / downed height transition
    const targetEyeHeight = gameDowned ? DOWNED_HEIGHT : isCrouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    currentEyeHeight += (targetEyeHeight - currentEyeHeight) * (1 - Math.exp(-11 * dt));

    // Calm grounded head-bob & subtle breathing
    const movingRatio = Math.min(1, actualSpeed / WALK_SPEED);
    bobWeight += (movingRatio - bobWeight) * (1 - Math.exp(-10 * dt));

    const bobFreq = isSprinting ? 12.2 : isCrouching ? 5.8 : 8.2;
    const bobAmpY = isSprinting ? 0.02 : isCrouching ? 0.006 : 0.011;
    const bobAmpX = isSprinting ? 0.007 : isCrouching ? 0.002 : 0.004;

    if (actualSpeed > 0.15) {
      bobPhase += dt * bobFreq;
      // Footstep foley & sprint noise emission for Spider Monster AI
      footstepAccum += actualSpeed * dt;
      const stepStride = isSprinting ? 1.85 : isCrouching ? 1.35 : 1.55;
      if (footstepAccum >= stepStride) {
        footstepAccum = 0;
        const mode = isCrouching ? 'crouch' : isSprinting ? 'sprint' : 'walk';
        if (audio) audio.playFootstep(mode);
        if (isSprinting && typeof onPlayerNoise === 'function') {
          onPlayerNoise(position, 8.0);
        }
      }
    } else {
      footstepAccum = 0.65;
    }

    const bobY = Math.sin(bobPhase * 2) * bobAmpY * bobWeight + Math.sin(elapsed * 1.25) * 0.0018;
    const bobX = Math.cos(bobPhase) * bobAmpX * bobWeight + Math.sin(elapsed * 0.65) * 0.0008;

    if (!gameDead) {
      let lungeShakeX = 0;
      let lungeShakeY = 0;
      let lungeRoll = 0;
      if (downedLungeTimer > 0) {
        downedLungeTimer = Math.max(0, downedLungeTimer - dt);
        const lt = downedLungeTimer / DOWNED_LUNGE_DURATION;
        lungeShakeX = (Math.random() - 0.5) * 0.09 * lt;
        lungeShakeY = (Math.random() - 0.5) * 0.09 * lt;
        lungeRoll = Math.sin(lt * Math.PI * 3.5) * 0.24 * lt;
      }

      camera.position.set(
        position.x + tmpRight.x * bobX + lungeShakeX,
        currentEyeHeight + bobY + lungeShakeY,
        position.z + tmpRight.z * bobX
      );

      const strafeRoll = active ? -moveStrafe * 0.005 : 0;
      const bobRoll = Math.cos(bobPhase) * (isSprinting ? 0.0028 : 0.0014) * bobWeight;
      currentRoll += (strafeRoll + bobRoll - currentRoll) * (1 - Math.exp(-12 * dt));

      tmpEuler.set(pitch, yaw, currentRoll + lungeRoll, 'YXZ');
      camera.quaternion.setFromEuler(tmpEuler);
    }

    // Proximity interactables first so wall-charger holding works smoothly this frame
    if (active) {
      updateInteractables();
    } else {
      activePrompt = '';
      activePromptLocked = false;
      activeTarget = null;
    }

    // Wall Battery Charger station (GENERATOR room) — Hold E to recharge ~24%/sec
    let isChargingAtWall = false;
    if (active && activeTarget?.kind === 'batteryCharger' && keys.interactHeld && battery < 99.5) {
      isChargingAtWall = true;
      battery = Math.min(100, battery + CHARGER_RECHARGE_PER_SEC * dt);
      chargeBeepAccum += dt;
      if (chargeBeepAccum >= 0.35) {
        chargeBeepAccum = 0;
        if (audio) audio.playChargerTick(battery);
      }
      if (battery >= 99.5) {
        battery = 100;
        notify('Flashlight Battery Fully Recharged (100%)');
        if (audio) audio.playChargerTick(100);
      }
    } else {
      chargeBeepAccum = 0;
    }

    if (map.batteryCharger) {
      map.batteryCharger.setCharging(isChargingAtWall, battery >= 99.5, elapsed);
    }

    // Hold E near downed Duo Partner for 2.5s to revive!
    if (active && !gameDowned && activeTarget?.kind === 'revivePartner' && keys.interactHeld) {
      reviveProgress += dt;
      if (reviveProgress >= REVIVE_DURATION) {
        reviveProgress = 0;
        if (audio) audio.playReviveComplete();
        if (typeof onReviveComplete === 'function') onReviveComplete();
      }
    } else {
      reviveProgress = Math.max(0, reviveProgress - dt * 2.5);
    }

    // Smooth Fuel Pouring Progress (~1.2s) with procedural glug pulses
    if (fuelingTimer > 0) {
      fuelingTimer = Math.max(0, fuelingTimer - dt);
      fuelGlugAccum += dt;
      if (fuelGlugAccum >= 0.24) {
        fuelGlugAccum = 0;
        if (audio) audio.playFuelPourTick();
      }
      if (fuelingTimer <= 0 && map.generator && !map.generator.fueled) {
        inventory.consumeItem('fuel', 1);
        if (networkDelegate && networkDelegate.isGuest) {
          networkDelegate.requestPourFuel();
          if (audio) audio.playPickup('fuse');
        } else {
          map.generator.markFueled();
          if (audio) audio.playPickup('fuse');
          networkDelegate?.onHostFuelPoured?.();
          notify(
            map.generator.fusesInstalled >= map.generator.maxFuses
              ? 'GENERATOR FUELED — Flip Generator Start Lever!'
              : `GENERATOR FUELED — Now install 3/3 Fuses (${map.generator.fusesInstalled}/3)`
          );
        }
      }
    }

    // Smooth 3D Flashlight Battery Reload Dip Animation (~0.65s)
    let reloadDip = 0;
    if (reloadTimer > 0) {
      reloadTimer = Math.max(0, reloadTimer - dt);
      const progress = 1 - reloadTimer / RELOAD_DURATION;
      reloadDip = Math.sin(progress * Math.PI); // 0 -> 1 at midpoint -> 0 at end
      if (progress >= 0.5 && !reloadRefilled) {
        reloadRefilled = true;
        battery = 100;
        flashlightOn = true;
        notify('Flashlight Battery Reloaded (100%)');
      }
    }

    // Flashlight battery drain (paused while charging or reloading, scaled by Difficulty)
    if (active && flashlightOn && battery > 0 && !isChargingAtWall && reloadTimer <= 0) {
      battery = Math.max(0, battery - BATTERY_DRAIN_PER_SEC * batteryDrainMult * dt);
      if (battery <= 0) {
        flashlightOn = false;
        if (audio) audio.playFlashlightClick(false);
        notify('Flashlight battery depleted — press B to reload');
      }
    }

    let lightFactor = flashlightOn && battery > 0 ? 1 : 0;
    if (gameDead) {
      // Rapid strobe flashlight flicker during jumpscare lunge
      lightFactor = Math.max(0.15, lightFactor) * jumpscareFlickerMult;
    } else if (reloadDip > 0) {
      // Dim beam cleanly during battery swap dip
      lightFactor *= 1 - reloadDip * 0.85;
    } else if (lightFactor > 0 && battery < 18) {
      const lowRatio = battery / 18;
      const flickerWave =
        Math.sin(elapsed * 37.0) * Math.sin(elapsed * 13.7) * Math.sin(elapsed * 7.3);
      if (flickerWave > 0.45 + lowRatio * 0.35) {
        lightFactor = 0.25 + lowRatio * 0.4;
      } else {
        lightFactor = 0.72 + lowRatio * 0.28;
      }
    } else if (lightFactor > 0 && nervousFlickerAmount > 0.01) {
      // Subtle nervous flashlight micro-flicker when Spider Monster is < 6.5m
      const wave = Math.sin(elapsed * 43.0) * Math.sin(elapsed * 17.3) * Math.sin(elapsed * 6.7);
      if (wave > 0.78 - nervousFlickerAmount * 0.32) {
        lightFactor *= 1 - nervousFlickerAmount * 0.32;
      }
    }

    mainSpot.intensity = MAIN_SPOT_INTENSITY * lightFactor;
    spillSpot.intensity = SPILL_SPOT_INTENSITY * lightFactor;
    bounceLight.intensity = BOUNCE_LIGHT_INTENSITY * lightFactor;

    flashlightLensMat.emissiveIntensity = 1.65 * lightFactor;
    flashlightReflectorMat.emissiveIntensity = 0.45 * lightFactor;
    vmBounce.intensity = 0.12 + 0.55 * lightFactor;

    // Calm, tightly damped flashlight inertia
    const rotDamp = 1 - Math.exp(-19.0 * dt);
    const posDamp = 1 - Math.exp(-24.0 * dt);
    flashlightQuat.slerp(camera.quaternion, rotDamp);
    const lagAngle = flashlightQuat.angleTo(camera.quaternion);
    if (lagAngle > 0.11) {
      flashlightQuat.rotateTowards(camera.quaternion, lagAngle - 0.11);
    }

    tmpBobRigOffset.set(
      localRigOffset.x + Math.cos(bobPhase) * 0.003 * bobWeight,
      localRigOffset.y + Math.sin(bobPhase * 2) * 0.004 * bobWeight - reloadDip * 0.08,
      localRigOffset.z
    );
    tmpDesiredRigPos.copy(tmpBobRigOffset).applyQuaternion(flashlightQuat).add(camera.position);

    flashlightPos.lerp(tmpDesiredRigPos, posDamp);
    flashlightDir.set(0, 0, -1).applyQuaternion(flashlightQuat).normalize();
    if (reloadDip > 0) {
      flashlightDir.y -= reloadDip * 0.32;
      flashlightDir.normalize();
    }

    // Drive right-hand 3D tactical flashlight viewmodel (lag + reload dip/tilt)
    tmpCamQuatInv.copy(camera.quaternion).invert();
    tmpRelLagQuat.copy(tmpCamQuatInv).multiply(flashlightQuat);
    tmpReloadEuler.set(-reloadDip * 0.38, reloadDip * 0.22, reloadDip * 0.18, 'YXZ');
    tmpReloadQuat.setFromEuler(tmpReloadEuler);

    flashlightViewmodel.quaternion
      .copy(tmpRelLagQuat)
      .multiply(tmpVmBaseQuat)
      .multiply(tmpReloadQuat);
    flashlightViewmodel.position.set(
      vmBasePos.x + Math.cos(bobPhase) * 0.0045 * bobWeight + (active ? -moveStrafe * 0.008 : 0) - reloadDip * 0.03,
      vmBasePos.y + Math.sin(bobPhase * 2) * 0.0055 * bobWeight + Math.sin(elapsed * 1.25) * 0.0014 - reloadDip * 0.075,
      vmBasePos.z + reloadDip * 0.035
    );

    // Drive left-hand compact held item viewmodel (throw pull-back/toss motion + subtle bob)
    let tossOffsetZ = 0;
    let tossOffsetY = 0;
    let tossRotX = 0;
    if (throwAnimTimer > 0) {
      throwAnimTimer = Math.max(0, throwAnimTimer - dt);
      const t = 1 - throwAnimTimer / THROW_ANIM_DURATION;
      if (t < 0.35) {
        const pull = t / 0.35;
        tossOffsetZ = pull * 0.07;
        tossOffsetY = -pull * 0.03;
        tossRotX = pull * 0.35;
      } else {
        const push = (t - 0.35) / 0.65;
        tossOffsetZ = (1 - push) * 0.07 - Math.sin(push * Math.PI) * 0.14;
        tossOffsetY = Math.sin(push * Math.PI) * 0.05;
        tossRotX = -Math.sin(push * Math.PI) * 0.6;
      }
    }

    leftHandRig.position.set(
      leftBasePos.x - Math.cos(bobPhase) * 0.004 * bobWeight + (active ? -moveStrafe * 0.007 : 0),
      leftBasePos.y + Math.sin(bobPhase * 2) * 0.0045 * bobWeight + Math.sin(elapsed * 1.25 + 1.1) * 0.0014 + tossOffsetY,
      leftBasePos.z + tossOffsetZ
    );
    leftHandRig.rotation.set(tossRotX, 0, 0);

    mainSpot.position.copy(flashlightPos);
    mainSpot.target.position.copy(flashlightPos).addScaledVector(flashlightDir, 14);
    mainSpot.target.updateMatrixWorld();

    spillSpot.position.copy(flashlightPos);
    spillSpot.target.position.copy(flashlightPos).addScaledVector(flashlightDir, 12);
    spillSpot.target.updateMatrixWorld();

    bounceLight.position.copy(flashlightPos).addScaledVector(flashlightDir, 0.45);
  }

  function getState() {
    const gen = map.generator;
    const elev = map.elevator;
    return {
      position,
      yaw,
      pitch,
      roomName: map.getRoomNameAt(position.x, position.z),
      flashlightOn: flashlightOn && battery > 0,
      flashlightPos,
      flashlightDir,
      flashlightFactor: mainSpot.intensity / MAIN_SPOT_INTENSITY,
      battery,
      stamina,
      fusesHeld: inventory ? inventory.getCount('fuse') : 0,
      fusesInstalled: gen ? gen.fusesInstalled : 0,
      maxFuses: gen ? gen.maxFuses : 3,
      hasFuelCan: inventory ? inventory.getCount('fuel') > 0 : false,
      generatorFueled: gen ? gen.fueled : false,
      generatorRunning: gen ? gen.running : false,
      powerRestored: map.isPowerRestored ? map.isPowerRestored() : false,
      elevatorCalled: elev ? elev.called : false,
      elevatorOpen: elev ? elev.isOpen : false,
      gameEscaped,
      gameDead,
      gameDowned,
      reviveProgress,
      collectedKeys: inventory ? inventory.getKeys() : [],
      collectedKeyNames: inventory ? inventory.getKeyShortNames() : [],
      isReloading: reloadTimer > 0,
      isCrouching: keys.crouch,
      isSprinting: keys.sprint && !keys.crouch && !staminaExhausted && stamina > 0,
      activePrompt,
      activePromptLocked,
      isLocked: isControlActive(),
    };
  }

  function onLock(fn) {
    activeListeners.lock.push(fn);
  }

  function onUnlock(fn) {
    activeListeners.unlock.push(fn);
  }

  function dispose() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearInputs);
    document.removeEventListener('pointerlockerror', onPointerLockError);
    domElement.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('wheel', onWheel);
    controls.dispose();
  }

  function syncViewmodelAspect() {
    if (viewmodelCamera.aspect !== camera.aspect) {
      viewmodelCamera.aspect = camera.aspect;
      viewmodelCamera.updateProjectionMatrix();
    }
  }

  function renderViewmodel(renderer) {
    syncViewmodelAspect();
    renderer.render(viewmodelScene, viewmodelCamera);
  }

  return {
    controls,
    position,
    viewmodelScene,
    viewmodelCamera,
    syncViewmodelAspect,
    requestPlay,
    setLookAngles,
    setFlashlightEnabled,
    setBatteryLevel,
    setCrouching,
    setNervousFlicker,
    setJumpscareFlicker,
    setEscaped,
    setDead,
    setDowned,
    setDifficulty,
    triggerDownedLunge,
    setSpawnPosition,
    setNetworkDelegate,
    releasePointerLock,
    reset,
    actions,
    triggerBatteryReload,
    triggerPrimaryAction,
    tryInteract,
    onLock,
    onUnlock,
    update,
    renderViewmodel,
    getState,
    dispose,
  };
}

/**
 * Compact weathered spare battery cell mesh for lower-left viewmodel when Slot 1 is selected
 */
function createHeldBatteryMesh() {
  const g = new THREE.Group();
  const cellMat = new THREE.MeshStandardMaterial({ color: 0x22272a, roughness: 0.62, metalness: 0.35 });
  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0xa87a24,
    emissive: 0x523608,
    emissiveIntensity: 0.45,
    roughness: 0.52,
  });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x8e9694, roughness: 0.35, metalness: 0.82 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 12), cellMat);
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.034, 12), wrapMat);
  wrap.position.y = 0.015;
  const terminal = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.014, 8), capMat);
  terminal.position.y = 0.062;
  g.add(body, wrap, terminal);
  return g;
}

/**
 * Builds a compact, realistic dark anodized-aluminum tactical flashlight viewmodel:
 * knurled grip barrel, machined cooling fins, flared strike bezel, recessed parabolic
 * reflector cone, coated glass lens disc, and rear tail-cap switch (castShadow = false).
 */
function createTacticalFlashlightViewmodel() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#555555';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#d4d4d4';
  ctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 128, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
  }
  const knurlBump = new THREE.CanvasTexture(canvas);
  knurlBump.wrapS = THREE.RepeatWrapping;
  knurlBump.wrapT = THREE.RepeatWrapping;
  knurlBump.repeat.set(3, 2);

  const anodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e21,
    roughness: 0.46,
    metalness: 0.74,
    envMapIntensity: 0.4,
  });

  const knurledGripMat = new THREE.MeshStandardMaterial({
    color: 0x171a1d,
    bumpMap: knurlBump,
    bumpScale: 0.008,
    roughness: 0.58,
    metalness: 0.68,
    envMapIntensity: 0.35,
  });

  const wornEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x3b4045,
    roughness: 0.36,
    metalness: 0.85,
    envMapIntensity: 0.55,
  });

  const rubberSwitchMat = new THREE.MeshStandardMaterial({
    color: 0x121416,
    roughness: 0.85,
    metalness: 0.05,
  });

  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0x6c747a,
    emissive: 0xdce4ee,
    emissiveIntensity: 0.45,
    roughness: 0.16,
    metalness: 0.92,
    side: THREE.DoubleSide,
  });

  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x1e242a,
    emissive: 0xfff5e2,
    emissiveIntensity: 1.65,
    roughness: 0.1,
    metalness: 0.4,
  });

  // Align flashlight cylinder along -Z (lens end at local +Y maps to world -Z forward!)
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.rotation.x = -Math.PI / 2;
  root.add(bodyGroup);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.145, 16), knurledGripMat);
  barrel.position.y = -0.015;
  bodyGroup.add(barrel);

  for (const cy of [-0.068, 0.048]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.012, 16), anodizedMat);
    collar.position.y = cy;
    bodyGroup.add(collar);
  }

  const tailCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.018, 0.028, 16), anodizedMat);
  tailCap.position.y = -0.098;
  const tailSwitch = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.009, 0.008, 12), rubberSwitchMat);
  tailSwitch.position.y = -0.114;
  bodyGroup.add(tailCap, tailSwitch);

  const neckCore = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.044, 16), anodizedMat);
  neckCore.position.y = 0.075;
  bodyGroup.add(neckCore);
  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.0042, 16), wornEdgeMat);
    fin.position.y = 0.058 + i * 0.0085;
    bodyGroup.add(fin);
  }

  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0275, 0.0215, 0.044, 18), anodizedMat);
  head.position.y = 0.118;
  const bezelRing = new THREE.Mesh(new THREE.TorusGeometry(0.0262, 0.0028, 8, 20), wornEdgeMat);
  bezelRing.rotation.x = Math.PI / 2;
  bezelRing.position.y = 0.141;
  bodyGroup.add(head, bezelRing);

  const reflector = new THREE.Mesh(new THREE.CylinderGeometry(0.0245, 0.007, 0.022, 16, 1, true), reflectorMat);
  reflector.position.y = 0.129;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 16), lensMat);
  lens.rotation.x = -Math.PI / 2;
  lens.position.y = 0.138;
  bodyGroup.add(reflector, lens);

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  return { viewmodelRoot: root, lensMat, reflectorMat };
}
