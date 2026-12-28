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
const DOOR_FORCE_PAUSE = 1.0; // Rattles & pounds closed unlocked door for 1.0s before bashing open
const DETECT_TELEGRAPH_TIME = 0.65; // Terrifying split-second twitch/hiss warning before sprinting
const LOS_LOSS_MEMORY = 3.6;
const INVESTIGATE_SCAN_TIME = 3.8;

// Fair, scary speeds (m/s) — chase stays meaningfully slower than player sprint (5.15 m/s) even at POWER: ON!
const BASE_PATROL_SPEED = 2.05;
const BASE_INVESTIGATE_SPEED = 2.45;
const BASE_CHASE_SPEED = 3.55;

// Interconnected basement patrol loop (starts far from Entry Hall (9,13))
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
  { col: 2, row: 2 }, // EXAM 01 (unlocked)
  { col: 2, row: 13 }, // SECURITY (unlocked)
];

/**
 * Spider Monster AI & Animated `lexor2.gltf` Controller
 * - Uses `getPlayerTargets()` abstraction for Phase 4 2-player co-op readiness
 * - Centralized serializable state (`getState` / `applyState`) for WebRTC syncing
 * - Strictly castShadow = false for high RTX 5070 FPS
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

  // Permanently mounted stun flash light (visible = true ALWAYS, intensity = 0 when idle -> ZERO shader recompile!)
  const stunLight = new THREE.PointLight(0x74dfff, 0, 7.5, 2.0);
  stunLight.position.set(0, 1.35, 0.25);
  stunLight.castShadow = false;
  stunLight.visible = true;
  root.add(stunLight);

  let mixer = null;
  let mainAction = null;
  let eyeMaterial = null;
  let headBone = null;
  let modelLoaded = false;

  // Spawn safely in North Main Cross Corridor (9, 5) — ~26m from Entry Hall (9, 13)
  const spawnWorld = map.gridToWorld(9, 5, 0);
  const position = spawnWorld.clone();
  let rotationY = 0;

  // Core serializable AI state
  let state = 'PATROL'; // 'PATROL' | 'INVESTIGATE' | 'CHASE' | 'STUNNED' | 'ATTACK'
  let active = true;
  let disarmed = false;
  let alertBoost = 1.0; // 1.0 normally -> 1.18 when powerRestored === true

  let stunTimer = 0;
  let slowTimer = 0;
  let hitSlowFactor = 1.0;
  let currentSpeedScale = 1.0;
  let actualSpeed = 0;

  let patrolIndex = 1;
  let currentPath = [];
  let pathIndex = 0;
  let repathTimer = 0;
  let doorForceTimer = 0;
  let doorSecondPoundDone = false;
  let pendingDoor = null;
  let telegraphTimer = 0;
  let postDownGraceTimer = 0;

  // Remote interpolation state (used ONLY on Guest receiving ~19Hz snapshots from Host)
  const remoteTargetPos = position.clone();
  let remoteTargetYaw = 0;
  let prevRemoteState = 'PATROL';

  const targetPos = new THREE.Vector3(position.x, 0, position.z);
  const lastKnownPos = new THREE.Vector3();
  let hasTargetPos = false;
  let losLostTimer = 0;
  let scanTimer = 0;
  let stepAccum = 0;
  let distanceToNearest = 999;
  let inspectFrozen = false;

  // Reusable scratch vectors (zero per-frame GC)
  const tmpGoal = new THREE.Vector3();
  const tmpHead = new THREE.Vector3();
  const tmpTargetWorld = new THREE.Vector3();
  const tmpColorPatrol = new THREE.Color(0xebd8b8);
  const tmpColorChase = new THREE.Color(0xff382c);
  const tmpColorStun = new THREE.Color(0x6ee6ff);

  // Load `lexor2.gltf` strictly ONCE
  const ready = loadMonsterGLTFOnce().then((gltf) => {
    if (typeof onAssetLoaded === 'function') onAssetLoaded('monster_spider');
    if (!gltf) return false;

    const model = gltf.scene;
    model.updateMatrixWorld(true);

    // Hide/remove Blender empty rig control shapes (cs_grp) if present
    const csGrp = model.getObjectByName('cs_grp');
    if (csGrp) csGrp.visible = false;

    // Inspect raw bounds and normalize to ~1.86m tall grounded strictly at Y=0
    const rawBox = new THREE.Box3().setFromObject(model);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const scale = rawSize.y > 0.1 ? TARGET_HEIGHT / rawSize.y : 0.89;

    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    // Align X center & bottom Y=0 cleanly; shift Z slightly so torso/head center sits on pivot
    model.position.set(-scaledCenter.x, -scaledBox.min.y, 0.28);

    // Tune PBR materials: castShadow = false, frustumCulled = false on SkinnedMeshes, calm HDR eyes
    model.traverse((obj) => {
      if (obj.isBone && obj.name === 'mixamorig:Head') {
        headBone = obj;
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
          // Glowing eye material: tone down raw 11.9 HDR strength so it blooms eerily without exploding!
          eyeMaterial = m;
          m.color.setHex(0xffffff);
          m.emissive.copy(tmpColorPatrol);
          m.emissiveIntensity = 1.95;
          m.roughness = 0.2;
          m.metalness = 0.0;
        } else {
          // Organic dark carapace/skin: catches flashlight & emergency LEDs eerily without glossy plastic look
          m.roughness = 0.64;
          m.metalness = Math.min(m.metalness ?? 0.3, 0.28);
          if ('envMapIntensity' in m) {
            m.envMapIntensity = 0.54;
          }
        }
        m.needsUpdate = true;
      }
    });

    modelPivot.add(model);

    // Wire THREE.AnimationMixer with Armature.001Action (3.333s, 61 animated spine/arm/spider-leg channels)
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

  function setState(nextState) {
    if (state === nextState) return;
    const prev = state;
    state = nextState;
    if (nextState === 'CHASE' && prev !== 'CHASE' && prev !== 'ATTACK') {
      // 0.65s terrifying hesitation/twitch telegraph with hiss before sprinting
      telegraphTimer = DETECT_TELEGRAPH_TIME;
      if (audio) audio.playMonsterDetect(position);
    }
  }

  function computePathToWorld(wx, wz) {
    const start = map.worldToGrid(position.x, position.z);
    const goal = map.worldToGrid(wx, wz);

    // Clamp goal to nearest passable cell if slightly inside a corner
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

  // --- External Event Hooks (Throwables EMP/Bottle, Sprint Noise, Power-On Escalation) ---
  function handleNoiseEvent(worldPos, soundRadius, { priority = false } = {}) {
    if (!active || disarmed || state === 'ATTACK') return;
    const dist = Math.hypot(worldPos.x - position.x, worldPos.z - position.z);
    if (dist > soundRadius) return;

    // Bottle decoy or generator roar can pull monster from PATROL, INVESTIGATE, or out-of-LOS CHASE
    if (state === 'CHASE' && losLostTimer < 1.2 && !priority) {
      return;
    }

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
        stunTimer = Math.max(stunTimer, payload.stunDuration || 1.5);
        slowTimer = Math.max(slowTimer, (payload.stunDuration || 1.5) + (payload.slowDuration || 4.5));
        hitSlowFactor = Math.min(hitSlowFactor, payload.slowFactor || 0.28);
        setState('STUNNED');
        if (audio) audio.playMonsterEmpStun(position);
      } else if (dist <= (payload.soundRadius || 12.0)) {
        handleNoiseEvent(payload.position, payload.soundRadius || 12.0);
      }
    } else if (payload.type === 'bottle') {
      // Direct hit slow (~1.4m radius -> 2.0s at 0.5x)
      if (dist <= (payload.directHitRadius || 1.4) + 0.25) {
        slowTimer = Math.max(slowTimer, payload.directHitSlowDuration || 2.0);
        hitSlowFactor = Math.min(hitSlowFactor, payload.slowFactor || 0.5);
      }
      // Strong 18m decoy lure
      handleNoiseEvent(payload.position, payload.soundRadius || 18.0, { priority: true });
    }
  }

  if (throwables) {
    throwables.registerThrowImpactListener(handleThrowImpact);
  }

  function notifyPlayerNoise(worldPos, radius = 11.0) {
    handleNoiseEvent(worldPos, radius, { priority: false });
  }

  function notifyPowerRestored() {
    alertBoost = 1.18;
    // Facility-wide noise draws monster aggressively toward GENERATOR room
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

      // Fair, scary stealth detection ranges (flashlight OFF + crouch genuinely hides you!)
      let detectRange;
      if (t.flashlightOn && !t.isCrouching) detectRange = 9.5;
      else if (t.flashlightOn && t.isCrouching) detectRange = 7.0;
      else if (!t.flashlightOn && !t.isCrouching) detectRange = 4.8;
      else detectRange = 3.0;

      if (alertBoost > 1.0) detectRange *= 1.1;
      if (dist > detectRange) continue;

      // Field of view cone (~130° forward) OR tight proximity sense behind monster
      const nx = dx / (dist || 1);
      const nz = dz / (dist || 1);
      const dot = nx * fwdX + nz * fwdZ;
      const closeSenseDist = t.isCrouching ? 0.95 : 1.5;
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

    // Check if an unlocked closed door sits right ahead on our trajectory
    const aheadX = position.x + (dx / dist) * Math.min(dist, 1.35);
    const aheadZ = position.z + (dz / dist) * Math.min(dist, 1.35);
    const aheadCell = map.worldToGrid(aheadX, aheadZ);
    const door = map.getDoorAtCell(aheadCell.col, aheadCell.row);
    if (door && !door.isOpen) {
      if (door.isLocked) {
        // Locked doors remain strictly blocked until unlocked by a player
        actualSpeed = 0;
        currentPath = [];
        return false;
      }
      // Unlocked closed door -> 1.0s door bash/rattle delay so slamming doors buys real escape time!
      pendingDoor = door;
      doorForceTimer = DOOR_FORCE_PAUSE;
      doorSecondPoundDone = false;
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

    // Smooth yaw facing direction (+Z is lexor2.gltf's front)
    const desiredYaw = Math.atan2(dx, dz);
    rotationY = lerpAngle(rotationY, desiredYaw, 1 - Math.exp(-9.5 * dt));

    return dist <= 0.35;
  }

  function lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  function followCurrentPath(moveSpeed, dt) {
    if (!currentPath || pathIndex >= currentPath.length) {
      actualSpeed = 0;
      return true;
    }

    // Simple LOS waypoint skip for smooth corner cutting
    if (pathIndex + 1 < currentPath.length) {
      const nextCell = currentPath[pathIndex + 1];
      const nextW = map.gridToWorld(nextCell.col, nextCell.row, 0);
      const doorNext = map.getDoorAtCell(nextCell.col, nextCell.row);
      if (
        (!doorNext || doorNext.isOpen) &&
        map.hasLineOfSight(position.x, position.z, nextW.x, nextW.z, { maxDist: 6.5 })
      ) {
        // Ensure we don't clip tight doorway piers by keeping skip conservative
        const curCell = currentPath[pathIndex];
        const doorCur = map.getDoorAtCell(curCell.col, curCell.row);
        if (!doorCur) {
          pathIndex += 1;
        }
      }
    }

    const wpCell = currentPath[pathIndex];
    const wpWorld = map.gridToWorld(wpCell.col, wpCell.row, 0);
    const reached = steerToward(wpWorld.x, wpWorld.z, moveSpeed, dt);
    if (reached) {
      pathIndex += 1;
    }
    return pathIndex >= currentPath.length;
  }

  function updateVisualsAndAudio(dt, elapsed) {
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;

    const isStunned = state === 'STUNNED' || stunTimer > 0;
    const isChasing = state === 'CHASE' || state === 'ATTACK';

    // Update SkinnedMesh AnimationMixer speed dynamically with movement & slowFactor
    if (mixer && mainAction) {
      if (isStunned) {
        mainAction.timeScale = 0.06;
      } else if (state === 'ATTACK') {
        mainAction.timeScale = 2.85;
      } else if (telegraphTimer > 0) {
        mainAction.timeScale = 1.9;
      } else if (actualSpeed > 0.12) {
        const speedNorm = actualSpeed / BASE_PATROL_SPEED;
        mainAction.timeScale = Math.max(0.35, Math.min(2.2, speedNorm * 1.15));
      } else {
        mainAction.timeScale = 0.42; // eerie breathing/idle writhe
      }
      mixer.update(dt);
    }

    // Layered creepy procedural motion (stalking bob, telegraph twitch, jumpscare lunge, EMP shiver)
    if (isStunned) {
      const jitterX = (Math.random() - 0.5) * 0.075;
      const jitterZ = (Math.random() - 0.5) * 0.075;
      modelPivot.position.set(jitterX, Math.abs(Math.sin(elapsed * 42)) * 0.04, jitterZ);
      modelPivot.rotation.set(
        -0.14 + Math.sin(elapsed * 38) * 0.08,
        Math.cos(elapsed * 47) * 0.14,
        Math.sin(elapsed * 53) * 0.1
      );
      stunLight.intensity = 6.5 + Math.sin(elapsed * 44) * 3.5;
    } else if (state === 'ATTACK') {
      // Aggressive close-up chest-cam jumpscare lunge & violent head snap
      stunLight.intensity = 0;
      modelPivot.position.set(
        (Math.random() - 0.5) * 0.055,
        Math.sin(elapsed * 48) * 0.035,
        0.08 + Math.sin(elapsed * 34) * 0.045
      );
      modelPivot.rotation.set(
        0.22 + Math.sin(elapsed * 36) * 0.1,
        (Math.random() - 0.5) * 0.12,
        Math.sin(elapsed * 44) * 0.12
      );
    } else if (telegraphTimer > 0) {
      // 0.65s predatory twitch warning before sprinting
      stunLight.intensity = 0;
      modelPivot.position.set((Math.random() - 0.5) * 0.03, 0.02, 0);
      modelPivot.rotation.set(0.14, Math.sin(elapsed * 50) * 0.07, Math.cos(elapsed * 44) * 0.06);
    } else {
      stunLight.intensity = 0;
      const gaitFreq = isChasing ? 11.2 : 6.6;
      const moveAmt = Math.min(1, actualSpeed / BASE_PATROL_SPEED);
      const bobY = Math.abs(Math.sin(elapsed * gaitFreq)) * 0.055 * moveAmt;
      const swayZ = Math.sin(elapsed * gaitFreq * 0.5) * 0.045 * moveAmt;
      const lungePitch = isChasing ? 0.12 : 0.03;

      modelPivot.position.set(0, bobY, 0);
      modelPivot.rotation.set(lungePitch, 0, swayZ);
    }

    // Eye glow color reflects AI threat state (subtle bloom — flares crimson in telegraph/chase/jumpscare)
    if (eyeMaterial) {
      if (isStunned) {
        eyeMaterial.emissive.copy(tmpColorStun);
        eyeMaterial.emissiveIntensity = 1.6 + Math.abs(Math.sin(elapsed * 32)) * 1.6;
      } else if (state === 'ATTACK') {
        eyeMaterial.emissive.copy(tmpColorChase);
        eyeMaterial.emissiveIntensity = 3.25;
      } else if (isChasing || telegraphTimer > 0) {
        eyeMaterial.emissive.copy(tmpColorChase);
        eyeMaterial.emissiveIntensity = 2.45;
      } else {
        eyeMaterial.emissive.copy(tmpColorPatrol);
        eyeMaterial.emissiveIntensity = 1.85;
      }
    }

    // Spatialized skittering spider footsteps synced to movement & slowFactor
    if (!isStunned && !inspectFrozen && actualSpeed > 0.35 && state !== 'ATTACK') {
      stepAccum += actualSpeed * dt;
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

    // Compute active slow factor (EMP lingering hit slow + continuous floor slow zone)
    if (slowTimer > 0) {
      slowTimer = Math.max(0, slowTimer - dt);
      if (slowTimer <= 0) hitSlowFactor = 1.0;
    }
    const zoneSlow = throwables ? throwables.querySlowFactorAt(position) : 1.0;
    currentSpeedScale = Math.min(hitSlowFactor, zoneSlow);

    // 1) Stunned state (EMP Flare 1.5s stun)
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

    // 2) Disarmed (e.g. player safely inside escaping elevator) or already in ATTACK jumpscare
    if (disarmed || state === 'ATTACK') {
      actualSpeed = 0;
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    // 3) 1.0s door bash/rattle sequence on unlocked closed doors
    if (doorForceTimer > 0) {
      doorForceTimer = Math.max(0, doorForceTimer - dt);
      actualSpeed = 0;
      if (!doorSecondPoundDone && doorForceTimer <= DOOR_FORCE_PAUSE * 0.52 && pendingDoor) {
        doorSecondPoundDone = true;
        pendingDoor.rattle();
        if (audio) audio.playMonsterDoorPound(pendingDoor.interactPos);
      }
      if (doorForceTimer <= 0 && pendingDoor) {
        if (pendingDoor.forceOpen()) {
          if (audio) audio.playMonsterDoorForce(pendingDoor.interactPos);
          if (typeof onDoorForced === 'function') onDoorForced(pendingDoor);
        }
        pendingDoor = null;
      }
      updateVisualsAndAudio(dt, elapsed);
      return;
    }

    // 3b) Post-down grace timer in Duo Co-op (monster backs off / picks next patrol or surviving target!)
    if (postDownGraceTimer > 0) {
      postDownGraceTimer = Math.max(0, postDownGraceTimer - dt);
    }

    // 4) Vision / Target Detection (Phase 4 multi-target via getPlayerTargets)
    const seen = selectBestVisibleTarget();
    if (seen) {
      const { target, dist } = seen;
      lastKnownPos.copy(target.position);
      targetPos.copy(target.position);
      hasTargetPos = true;
      losLostTimer = 0;

      // Catch check (never catches during 0.65s initial detection telegraph or post-down grace!)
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

    // 4b) 0.65s Detection Telegraph pause — twitches facing player before sprinting!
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

    // 5) State Execution
    repathTimer -= dt;

    if (state === 'CHASE') {
      const speed = BASE_CHASE_SPEED * alertBoost * currentSpeedScale;
      if (seen) {
        // Direct steer if clear LOS without closed doors; otherwise A* around corners
        if (
          seen.dist < 5.5 &&
          map.hasLineOfSight(position.x, position.z, seen.target.position.x, seen.target.position.z, {
            maxDist: 6.0,
          })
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
        // Lost LOS -> pursue last known position for LOS_LOSS_MEMORY (5.5s), then INVESTIGATE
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
      const speed = BASE_INVESTIGATE_SPEED * alertBoost * currentSpeedScale;
      if (hasTargetPos && currentPath.length > 0 && pathIndex < currentPath.length) {
        followCurrentPath(speed, dt);
      } else {
        actualSpeed = 0;
        scanTimer -= dt;
        // Creepy slow scanning head turn
        rotationY += Math.sin(elapsed * 1.9) * dt * 0.85;
        if (scanTimer <= 0) {
          setState('PATROL');
          pickNextPatrolWaypoint();
        }
      }
    } else {
      // PATROL
      const speed = BASE_PATROL_SPEED * alertBoost * currentSpeedScale;
      if (!currentPath || pathIndex >= currentPath.length) {
        pickNextPatrolWaypoint();
      }
      const reached = followCurrentPath(speed, dt);
      if (reached) {
        pickNextPatrolWaypoint();
      }
    }

    updateVisualsAndAudio(dt, elapsed);
  }

  function getHeadWorldPosition(out = tmpHead) {
    root.updateMatrixWorld(true);
    if (headBone) {
      headBone.getWorldPosition(out);
      return out;
    }
    return out.set(position.x, 1.62, position.z);
  }

  function setDisarmed(flag) {
    disarmed = Boolean(flag);
    if (disarmed) {
      actualSpeed = 0;
      stunLight.intensity = 0;
    }
  }

  /**
   * Snaps the Spider Monster directly in front of the chest-cam lens (~0.62m away)
   * facing straight at the camera for an unmistakable close-up jumpscare lunge!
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
    const dist = 0.62;
    position.set(cameraPos.x + fx * dist, 0, cameraPos.z + fz * dist);
    // Face straight back at the camera (+Z is lexor2.gltf's front)
    rotationY = Math.atan2(cameraPos.x - position.x, cameraPos.z - position.z);
    state = 'ATTACK';
    telegraphTimer = 0;
    stunTimer = 0;
    inspectFrozen = false;
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
    root.updateMatrixWorld(true);
  }

  function setInspectPose(worldPos, yawRad = 0, freeze = true) {
    position.set(worldPos.x, 0, worldPos.z);
    rotationY = yawRad;
    inspectFrozen = freeze;
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
  }

  /**
   * Duo Co-op Grace: after downing one player while partner is alive, monster backs off
   * for ~3.0s and switches toward a patrol loop / surviving target instead of instant-camping!
   */
  function enterPostDownGrace(seconds = 3.0) {
    postDownGraceTimer = Math.max(postDownGraceTimer, seconds);
    state = 'PATROL';
    telegraphTimer = 0;
    losLostTimer = 0;
    pickNextPatrolWaypoint();
  }

  /**
   * Guest-Side Smooth Visual Interpolation (does NOT run Host AI pathfinding)
   */
  function applyRemoteSnapshot(snap) {
    if (!snap) return;
    if (Array.isArray(snap.position)) {
      remoteTargetPos.set(snap.position[0], 0, snap.position[2]);
    }
    if (typeof snap.rotationY === 'number') remoteTargetYaw = snap.rotationY;
    if (typeof snap.state === 'string') {
      if (snap.state === 'CHASE' && prevRemoteState !== 'CHASE' && prevRemoteState !== 'ATTACK') {
        if (audio) audio.playMonsterDetect(position);
      } else if (snap.state === 'STUNNED' && prevRemoteState !== 'STUNNED') {
        if (audio) audio.playMonsterEmpStun(position);
      }
      prevRemoteState = snap.state;
      state = snap.state;
    }
    if (typeof snap.stunTimer === 'number') stunTimer = snap.stunTimer;
    if (typeof snap.slowTimer === 'number') slowTimer = snap.slowTimer;
    if (typeof snap.speedScale === 'number') currentSpeedScale = snap.speedScale;
    if (typeof snap.alertBoost === 'number') alertBoost = snap.alertBoost;
    if (typeof snap.active === 'boolean') active = snap.active;
    if (typeof snap.disarmed === 'boolean') disarmed = snap.disarmed;
  }

  function updateRemoteVisuals(dt, elapsed, localPlayerPos = null) {
    if (!active) return;
    const prevX = position.x;
    const prevZ = position.z;
    const blend = 1 - Math.exp(-14.0 * dt);
    // Snap directly if teleported (e.g. reset or jumpscare)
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

  function reset() {
    position.copy(spawnWorld);
    remoteTargetPos.copy(spawnWorld);
    rotationY = 0;
    remoteTargetYaw = 0;
    prevRemoteState = 'PATROL';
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
    patrolIndex = 1;
    currentPath = [];
    pathIndex = 0;
    repathTimer = 0;
    doorForceTimer = 0;
    doorSecondPoundDone = false;
    pendingDoor = null;
    telegraphTimer = 0;
    postDownGraceTimer = 0;
    hasTargetPos = false;
    losLostTimer = 0;
    scanTimer = 0;
    stepAccum = 0;
    distanceToNearest = 999;
    stunLight.intensity = 0;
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

  // Serializable Phase 4 state getter & applier (for Host -> Guest WebRTC snapshot syncing)
  function getState() {
    return {
      position: [position.x, position.y, position.z],
      rotationY,
      state,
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
    if (Array.isArray(snap.position)) {
      position.set(snap.position[0], snap.position[1] || 0, snap.position[2]);
    }
    if (typeof snap.rotationY === 'number') rotationY = snap.rotationY;
    if (typeof snap.state === 'string') state = snap.state;
    if (Array.isArray(snap.targetPos)) {
      targetPos.set(snap.targetPos[0], snap.targetPos[1] || 0, snap.targetPos[2]);
      hasTargetPos = true;
    }
    if (typeof snap.stunTimer === 'number') stunTimer = snap.stunTimer;
    if (typeof snap.slowTimer === 'number') slowTimer = snap.slowTimer;
    if (typeof snap.speedScale === 'number') currentSpeedScale = snap.speedScale;
    if (typeof snap.alertBoost === 'number') alertBoost = snap.alertBoost;
    if (typeof snap.active === 'boolean') active = snap.active;
    if (typeof snap.disarmed === 'boolean') disarmed = snap.disarmed;
    root.position.set(position.x, 0, position.z);
    root.rotation.y = rotationY;
  }

  // Kick off initial patrol path
  pickNextPatrolWaypoint();

  return {
    root,
    position,
    ready,
    update,
    updateRemoteVisuals,
    applyRemoteSnapshot,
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
