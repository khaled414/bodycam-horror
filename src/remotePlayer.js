import * as THREE from 'three';

/**
 * Visible Remote Partner Operative (`CAM-05` / `CAM-04`) + Pooled Tactical `G` Ping Beacons
 * - Built procedurally with crisp weathered dark-tactical gear (~1.76m tall, ZERO 404s)
 * - Strictly castShadow = false on operative & volumetric flashlight cone (ZERO shader recompiles!)
 * - Smooth network interpolation (position lerp, angle slerp, articulated walk/crouch/downed poses)
 * - Pre-allocated pool of 4 tactical world-space `G` ping markers (zero runtime allocations)
 */

function createCallsignTexture(text, bg = 'rgba(6, 10, 12, 0.78)', fg = '#d8ece2', border = '#6ea88f') {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 68;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = bg;
  ctx.fillRect(4, 6, 312, 56);
  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 6, 312, 56);

  ctx.fillStyle = fg;
  ctx.font = 'bold 25px Consolas, "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 160, 35, 296);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createVolumetricConeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(225, 238, 248, 0.42)');
  grad.addColorStop(0.25, 'rgba(210, 228, 240, 0.22)');
  grad.addColorStop(0.7, 'rgba(188, 212, 228, 0.06)');
  grad.addColorStop(1.0, 'rgba(170, 200, 220, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createRemotePartner(scene) {
  const root = new THREE.Group();
  root.name = 'RemotePartnerOperative';
  root.visible = false;
  scene.add(root);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Weathered dark-tactical PBR materials (castShadow = false everywhere!)
  const uniformMat = new THREE.MeshStandardMaterial({
    color: 0x262c30,
    roughness: 0.86,
    metalness: 0.08,
    envMapIntensity: 0.35,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    color: 0x191d1f,
    roughness: 0.74,
    metalness: 0.22,
    envMapIntensity: 0.42,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: 0x1e2426,
    roughness: 0.56,
    metalness: 0.32,
    envMapIntensity: 0.5,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x10181d,
    roughness: 0.18,
    metalness: 0.82,
    envMapIntensity: 0.9,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x141618,
    roughness: 0.82,
    metalness: 0.12,
  });
  const flashlightMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e21,
    roughness: 0.44,
    metalness: 0.76,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x22282d,
    emissive: 0xfff4e0,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  const chestLedMat = new THREE.MeshStandardMaterial({
    color: 0x164a28,
    emissive: 0x36e682,
    emissiveIntensity: 1.85,
    roughness: 0.25,
  });

  // --- Articulated Legs (Y = 0 -> 0.86m) ---
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.11, 0.86, 0);
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.11, 0.86, 0);

  const legGeo = new THREE.CylinderGeometry(0.072, 0.058, 0.78, 8);
  const bootGeo = new THREE.BoxGeometry(0.11, 0.12, 0.22);

  for (const pivot of [leftLegPivot, rightLegPivot]) {
    const leg = new THREE.Mesh(legGeo, uniformMat);
    leg.position.y = -0.39;
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -0.8, -0.04);
    pivot.add(leg, boot);
  }
  bodyPivot.add(leftLegPivot, rightLegPivot);

  // --- Torso, Tactical Plate Carrier & Chest Bodycam (Y = 0.86 -> 1.46m) ---
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.86, 0);
  bodyPivot.add(upperBody);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.22), uniformMat);
  pelvis.position.y = 0.05;

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.23), uniformMat);
  torso.position.y = 0.34;

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.42, 0.27), vestMat);
  vest.position.y = 0.35;

  // Front utility pouches + chest AXON bodycam with tiny LED
  const pouchL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.055), vestMat);
  pouchL.position.set(-0.1, 0.24, -0.155);
  const pouchR = pouchL.clone();
  pouchR.position.x = 0.1;

  const chestCam = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.095, 0.036), helmetMat);
  chestCam.position.set(0, 0.45, -0.15);
  const chestLed = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 6), chestLedMat);
  chestLed.position.set(0.018, 0.48, -0.17);

  // Rear radio pack
  const backPack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.13), vestMat);
  backPack.position.set(0, 0.37, 0.18);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.3, 6), helmetMat);
  antenna.position.set(0.1, 0.65, 0.2);

  upperBody.add(pelvis, torso, vest, pouchL, pouchR, chestCam, chestLed, backPack, antenna);

  // --- Head, Tactical Helmet, Visor & Headset (Y = 1.46 -> 1.76m) ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.61, 0);
  upperBody.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.08, 8), uniformMat);
  neck.position.y = 0.02;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 10), uniformMat);
  head.position.y = 0.14;
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.132, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetMat
  );
  helmet.position.y = 0.155;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.058, 0.075), visorMat);
  visor.position.set(0, 0.145, -0.098);
  const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.032, 8), helmetMat);
  earL.rotation.z = Math.PI / 2;
  earL.position.set(-0.128, 0.135, 0);
  const earR = earL.clone();
  earR.position.x = 0.128;
  headPivot.add(neck, head, helmet, visor, earL, earR);

  // --- Left & Right Articulated Arms (Right arm carries tactical flashlight + volumetric cone) ---
  const armGeo = new THREE.CylinderGeometry(0.052, 0.044, 0.56, 8);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.245, 0.52, 0);
  const leftArm = new THREE.Mesh(armGeo, uniformMat);
  leftArm.position.y = -0.25;
  leftArmPivot.add(leftArm);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.245, 0.52, 0);
  const rightArm = new THREE.Mesh(armGeo, uniformMat);
  rightArm.position.set(0, -0.18, -0.14);
  rightArm.rotation.x = Math.PI * 0.34;

  // Compact handheld tactical flashlight pointing forward (-Z)
  const flGroup = new THREE.Group();
  flGroup.position.set(0, -0.27, -0.34);
  const flBody = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.18, 10), flashlightMat);
  flBody.rotation.x = Math.PI / 2;
  const flLens = new THREE.Mesh(new THREE.CircleGeometry(0.02, 10), lensMat);
  flLens.rotation.y = Math.PI;
  flLens.position.z = -0.092;

  // Lightweight volumetric flashlight beam cone (castShadow = false, ZERO dynamic SpotLight!)
  const coneLen = 6.2;
  const coneGeo = new THREE.ConeGeometry(1.45, coneLen, 16, 1, true);
  // Orient apex at flashlight lens (z=0), expanding forward along -Z
  coneGeo.translate(0, -coneLen * 0.5, 0);
  coneGeo.rotateX(Math.PI / 2);

  const coneMat = new THREE.MeshBasicMaterial({
    map: createVolumetricConeTexture(),
    color: 0xdcecf8,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lightCone = new THREE.Mesh(coneGeo, coneMat);
  lightCone.position.z = -0.1;

  flGroup.add(flBody, flLens, lightCone);
  rightArmPivot.add(rightArm, flGroup);
  upperBody.add(leftArmPivot, rightArmPivot);

  // Enforce castShadow = false on all partner meshes for rock-solid RTX 5070 FPS
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = o !== lightCone;
    }
  });

  // --- Floating World-Space Callsign Sprite (`CAM-05` / `CAM-04` / `DOWNED — [E] REVIVE` / `IN LIFT`) ---
  const tagTextures = {
    cam05: createCallsignTexture('CAM-05', 'rgba(6, 10, 12, 0.78)', '#d8ece2', '#5f9c82'),
    cam04: createCallsignTexture('CAM-04', 'rgba(6, 10, 12, 0.78)', '#d8ece2', '#5f9c82'),
    downed: createCallsignTexture('DOWNED — [E] REVIVE', 'rgba(42, 8, 8, 0.88)', '#ffd2cc', '#e8483c'),
    inLift: createCallsignTexture('IN ELEVATOR', 'rgba(8, 34, 20, 0.85)', '#bef5d4', '#46de86'),
  };

  const tagMat = new THREE.SpriteMaterial({
    map: tagTextures.cam05,
    transparent: true,
    opacity: 0.85,
    depthTest: true,
    depthWrite: false,
  });
  const tagSprite = new THREE.Sprite(tagMat);
  tagSprite.scale.set(0.76, 0.165, 1);
  tagSprite.position.set(0, 2.02, 0);
  root.add(tagSprite);

  // --- Networked Interpolation State ---
  let active = false;
  let callsignKey = 'cam05';
  let currentTagMode = 'normal';

  const currentPos = new THREE.Vector3();
  const targetPos = new THREE.Vector3();
  const prevPos = new THREE.Vector3();
  let currentYaw = 0;
  let targetYaw = 0;
  let currentPitch = 0;
  let targetPitch = 0;
  let crouchBlend = 0;
  let downedBlend = 0;
  let walkCycle = 0;

  const state = {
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

  function lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  function setCallsign(label) {
    callsignKey = label === 'CAM-04' ? 'cam04' : 'cam05';
    if (currentTagMode === 'normal') {
      tagMat.map = tagTextures[callsignKey];
      tagMat.needsUpdate = true;
    }
  }

  function setVisible(flag) {
    active = Boolean(flag);
    root.visible = active;
  }

  function applySnapshot(snap, snapImmediate = false) {
    if (!snap) return;
    if (typeof snap.x === 'number') state.x = snap.x;
    if (typeof snap.y === 'number') state.y = snap.y;
    if (typeof snap.z === 'number') state.z = snap.z;
    if (typeof snap.yaw === 'number') state.yaw = snap.yaw;
    if (typeof snap.pitch === 'number') state.pitch = snap.pitch;
    if (typeof snap.crouch === 'boolean') state.crouch = snap.crouch;
    if (typeof snap.flashlightOn === 'boolean') state.flashlightOn = snap.flashlightOn;
    if (typeof snap.heldSlot === 'number') state.heldSlot = snap.heldSlot;
    if (typeof snap.alive === 'boolean') state.alive = snap.alive;
    if (typeof snap.downed === 'boolean') state.downed = snap.downed;
    if (typeof snap.inElevator === 'boolean') state.inElevator = snap.inElevator;
    if (typeof snap.roomName === 'string') state.roomName = snap.roomName;

    targetPos.set(state.x, 0, state.z);
    targetYaw = state.yaw;
    targetPitch = state.pitch;

    if (snapImmediate || !active) {
      currentPos.copy(targetPos);
      prevPos.copy(targetPos);
      currentYaw = targetYaw;
      currentPitch = targetPitch;
      root.position.copy(currentPos);
      root.rotation.y = currentYaw;
    }
  }

  function update(dt, elapsed, localCameraPos) {
    if (!active) return;

    const blend = 1 - Math.exp(-14.0 * dt);
    prevPos.copy(currentPos);
    currentPos.lerp(targetPos, blend);
    currentYaw = lerpAngle(currentYaw, targetYaw, blend);
    currentPitch += (targetPitch - currentPitch) * blend;

    const moveSpeed = Math.hypot(currentPos.x - prevPos.x, currentPos.z - prevPos.z) / Math.max(dt, 1e-4);

    root.position.set(currentPos.x, 0, currentPos.z);
    root.rotation.y = currentYaw;

    // Smooth crouch & downed posture transitions
    const targetCrouch = state.crouch ? 1 : 0;
    const targetDowned = state.downed ? 1 : 0;
    crouchBlend += (targetCrouch - crouchBlend) * (1 - Math.exp(-11 * dt));
    downedBlend += (targetDowned - downedBlend) * (1 - Math.exp(-9 * dt));

    bodyPivot.position.y = -crouchBlend * 0.42 - downedBlend * 0.72;
    bodyPivot.rotation.x = downedBlend * 0.65;
    upperBody.rotation.x = crouchBlend * 0.22;

    // Head & flashlight arm pitch sync
    headPivot.rotation.x = Math.max(-0.8, Math.min(0.8, currentPitch * 0.75));
    rightArmPivot.rotation.x = Math.max(-0.75, Math.min(0.75, currentPitch * 0.85));

    // Articulated limb swing based on interpolated walk speed
    if (moveSpeed > 0.15 && !state.downed) {
      walkCycle += dt * (moveSpeed > 3.8 ? 11.5 : 7.6);
      const amp = Math.min(0.65, moveSpeed * 0.14);
      leftLegPivot.rotation.x = Math.sin(walkCycle) * amp;
      rightLegPivot.rotation.x = -Math.sin(walkCycle) * amp;
      leftArmPivot.rotation.x = -Math.sin(walkCycle) * amp * 0.75;
    } else {
      leftLegPivot.rotation.x *= 0.85;
      rightLegPivot.rotation.x *= 0.85;
      leftArmPivot.rotation.x *= 0.85;
    }

    // Flashlight cone & lens toggle (pure mesh visibility — ZERO dynamic SpotLight!)
    const lightActive = state.flashlightOn && state.alive && !state.downed;
    lightCone.visible = lightActive;
    lensMat.emissiveIntensity = lightActive ? 1.55 : 0.0;

    // Chest LED & floating callsign tag mode
    let nextTagMode = 'normal';
    if (state.downed) {
      nextTagMode = 'downed';
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * 8.5);
      chestLedMat.emissive.setHex(0xe83228);
      chestLedMat.emissiveIntensity = 2.4 * pulse;
    } else if (state.inElevator) {
      nextTagMode = 'inLift';
      chestLedMat.emissive.setHex(0x46f092);
      chestLedMat.emissiveIntensity = 2.1;
    } else {
      chestLedMat.emissive.setHex(0x36e682);
      chestLedMat.emissiveIntensity = 1.75;
    }

    if (nextTagMode !== currentTagMode) {
      currentTagMode = nextTagMode;
      tagMat.map =
        nextTagMode === 'downed'
          ? tagTextures.downed
          : nextTagMode === 'inLift'
            ? tagTextures.inLift
            : tagTextures[callsignKey];
      tagMat.needsUpdate = true;
      tagSprite.scale.set(nextTagMode === 'downed' ? 1.05 : 0.76, 0.165, 1);
    }

    tagSprite.position.y = 2.02 - crouchBlend * 0.42 - downedBlend * 0.72;
    if (localCameraPos) {
      const dist = localCameraPos.distanceTo(currentPos);
      // Keep DOWNED revive tag clearly visible; fade normal callsign gently when far
      tagMat.opacity =
        nextTagMode === 'downed'
          ? 0.96
          : Math.max(0.28, Math.min(0.88, 1.0 - (dist - 4.0) / 18.0));
    }
  }

  function getPosition() {
    return currentPos;
  }

  function getState() {
    return state;
  }

  function reset(spawnPos) {
    state.crouch = false;
    state.flashlightOn = true;
    state.alive = true;
    state.downed = false;
    state.inElevator = false;
    state.roomName = 'ENTRY HALL';
    if (spawnPos) {
      state.x = spawnPos.x;
      state.z = spawnPos.z;
      currentPos.set(spawnPos.x, 0, spawnPos.z);
      targetPos.copy(currentPos);
      prevPos.copy(currentPos);
    }
    crouchBlend = 0;
    downedBlend = 0;
    root.position.copy(currentPos);
  }

  return {
    root,
    position: currentPos,
    setCallsign,
    setVisible,
    applySnapshot,
    update,
    getPosition,
    getState,
    reset,
  };
}

/**
 * Pooled Tactical `G` Ping Markers (visible to both teammates for ~4.0s, castShadow = false)
 */
export function createTacticalPingSystem(scene) {
  const MAX_PINGS = 4;
  const PING_LIFETIME = 4.0;

  const group = new THREE.Group();
  group.name = 'TacticalPings';
  scene.add(group);

  const ringGeo = new THREE.RingGeometry(0.28, 0.36, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const diamondGeo = new THREE.OctahedronGeometry(0.11, 0);
  const beamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.3, 6);

  const pool = [];
  let cursor = 0;

  for (let i = 0; i < MAX_PINGS; i++) {
    const holder = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x58e2ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const diaMat = new THREE.MeshBasicMaterial({
      color: 0x9cf0ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x58e2ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    const diamond = new THREE.Mesh(diamondGeo, diaMat);
    diamond.position.y = 1.15;
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 0.65;

    holder.add(ring, diamond, beam);
    holder.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
    holder.visible = false;
    group.add(holder);

    pool.push({
      active: false,
      holder,
      ring,
      diamond,
      ringMat,
      diaMat,
      beamMat,
      age: 0,
      maxAge: PING_LIFETIME,
    });
  }

  function spawnPing(x, y, z, colorHex = 0x58e2ff) {
    const slot = pool[cursor];
    cursor = (cursor + 1) % MAX_PINGS;
    slot.active = true;
    slot.age = 0;
    slot.holder.visible = true;
    slot.holder.position.set(x, Math.max(0.02, y), z);
    slot.ringMat.color.setHex(colorHex);
    slot.diaMat.color.setHex(colorHex);
    slot.beamMat.color.setHex(colorHex);
  }

  function update(dt) {
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.holder.visible = false;
        continue;
      }
      const t = p.age / p.maxAge;
      const fade = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1.0;
      const pulse = 0.78 + 0.22 * Math.sin(p.age * 9.0);

      p.ring.scale.setScalar(0.85 + Math.sin(p.age * 6.0) * 0.22);
      p.diamond.rotation.y += dt * 3.2;
      p.diamond.position.y = 1.05 + Math.sin(p.age * 5.0) * 0.1;

      p.ringMat.opacity = 0.78 * fade * pulse;
      p.diaMat.opacity = 0.9 * fade;
      p.beamMat.opacity = 0.26 * fade * pulse;
    }
  }

  function reset() {
    for (let i = 0; i < pool.length; i++) {
      pool[i].active = false;
      pool[i].holder.visible = false;
    }
  }

  return {
    spawnPing,
    update,
    reset,
  };
}
