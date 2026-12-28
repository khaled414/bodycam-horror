import * as THREE from 'three';

/**
 * Zero-Hitch Pre-Allocated & Pooled Throwable System (EMP FLARE + BOTTLE)
 * - ZERO runtime PointLight add/remove or .visible toggles (prevents ANGLE/D3D11 PBR shader recompilation freezes!)
 * - Pre-allocated & pooled projectiles, spark particles, glass shards, flash spheres,
 *   EMP slow-field rings, and acoustic ripple rings (zero runtime Geometry/Material creation or .dispose()!)
 * - Strictly capped physics sub-steps (<= 5) and clamped dt (<= 0.05s) for guaranteed freeze-free corner bounces
 * - Clean Phase 3/4 Monster AI hooks: activeSlowZones, registerThrowImpactListener, registerNoiseListener, querySlowFactorAt
 */

const GRAVITY = -17.5;
const SUBSTEP_MAX_DIST = 0.09;
const MAX_SUBSTEPS = 5;

const MAX_PROJECTILES_PER_TYPE = 6;
const MAX_SPARK_PARTICLES = 64;
const MAX_SHARD_PARTICLES = 54;
const MAX_EMP_FLASHES = 3;
const MAX_EMP_FIELDS = 3;
const MAX_ACOUSTIC_RINGS = 4;
const MAX_SLOW_ZONES = 4;

// Exported live slow/stun zones for Monster AI
export const activeSlowZones = [];

const impactListeners = new Set();
const noiseListeners = new Set();

export function registerThrowImpactListener(fn) {
  impactListeners.add(fn);
  return () => impactListeners.delete(fn);
}

export function registerNoiseListener(fn) {
  noiseListeners.add(fn);
  return () => noiseListeners.delete(fn);
}

/**
 * Returns the strongest (lowest) active slow multiplier at a given world Vector3 (1.0 = un-slowed).
 */
export function querySlowFactorAt(pos) {
  let factor = 1.0;
  for (let i = 0; i < activeSlowZones.length; i++) {
    const z = activeSlowZones[i];
    const dx = pos.x - z.position.x;
    const dz = pos.z - z.position.z;
    if (dx * dx + dz * dz <= z.radius * z.radius) {
      if (z.slowFactor < factor) factor = z.slowFactor;
    }
  }
  return factor;
}

function emitImpact(payload) {
  for (const fn of impactListeners) {
    try {
      fn(payload);
    } catch (err) {
      console.warn('[Throwables] Impact listener error:', err);
    }
  }
}

function emitNoise(payload) {
  for (const fn of noiseListeners) {
    try {
      fn(payload);
    } catch (err) {
      console.warn('[Throwables] Noise listener error:', err);
    }
  }
}

// Shared cached geometries & materials for EMP FLARE and BOTTLE (created once, reused everywhere)
let sharedEmpAssets = null;
let sharedBottleAssets = null;

function getEmpAssets(kit = null) {
  if (!sharedEmpAssets) {
    sharedEmpAssets = {
      bodyGeo: new THREE.CylinderGeometry(0.034, 0.034, 0.185, 12),
      bandGeo: new THREE.CylinderGeometry(0.036, 0.036, 0.044, 12),
      ventGeo: new THREE.CylinderGeometry(0.0355, 0.0355, 0.014, 12),
      capTopGeo: new THREE.CylinderGeometry(0.03, 0.034, 0.024, 12),
      capBotGeo: new THREE.CylinderGeometry(0.034, 0.032, 0.02, 12),
      pinGeo: new THREE.TorusGeometry(0.018, 0.0035, 5, 10),
      bodyMat:
        kit?.darkSteel ||
        new THREE.MeshStandardMaterial({ color: 0x262c2e, roughness: 0.56, metalness: 0.65 }),
      bandMat: new THREE.MeshStandardMaterial({
        color: 0x2f6c80,
        emissive: 0x164a5c,
        emissiveIntensity: 0.65,
        roughness: 0.45,
        metalness: 0.3,
      }),
      ventMat: new THREE.MeshStandardMaterial({
        color: 0x8de6ff,
        emissive: 0x3ec8f5,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      }),
      capMat:
        kit?.wornChrome ||
        new THREE.MeshStandardMaterial({ color: 0x6c7472, roughness: 0.36, metalness: 0.82 }),
    };
  }
  return sharedEmpAssets;
}

function getBottleAssets(kit = null) {
  if (!sharedBottleAssets) {
    sharedBottleAssets = {
      bodyGeo: new THREE.CylinderGeometry(0.042, 0.044, 0.15, 12),
      shoulderGeo: new THREE.CylinderGeometry(0.017, 0.042, 0.055, 12),
      neckGeo: new THREE.CylinderGeometry(0.016, 0.017, 0.068, 10),
      lipGeo: new THREE.TorusGeometry(0.017, 0.004, 6, 12),
      labelGeo: new THREE.CylinderGeometry(0.0435, 0.0445, 0.072, 12, 1, true),
      glassMat: new THREE.MeshStandardMaterial({
        color: 0x314a39,
        roughness: 0.24,
        metalness: 0.08,
        transparent: true,
        opacity: 0.82,
        envMapIntensity: 0.72,
      }),
      labelMat:
        kit?.agedPaper ||
        new THREE.MeshStandardMaterial({ color: 0x7b7668, roughness: 0.94, metalness: 0.0 }),
    };
  }
  return sharedBottleAssets;
}

export function createEmpFlareMesh(kit = null) {
  const a = getEmpAssets(kit);
  const g = new THREE.Group();

  const body = new THREE.Mesh(a.bodyGeo, a.bodyMat);
  const band = new THREE.Mesh(a.bandGeo, a.bandMat);
  band.position.y = 0.02;
  const ventRing = new THREE.Mesh(a.ventGeo, a.ventMat);
  ventRing.position.y = 0.068;
  const capTop = new THREE.Mesh(a.capTopGeo, a.capMat);
  capTop.position.y = 0.102;
  const capBot = new THREE.Mesh(a.capBotGeo, a.bodyMat);
  capBot.position.y = -0.1;
  const pinRing = new THREE.Mesh(a.pinGeo, a.capMat);
  pinRing.position.set(0.022, 0.114, 0);

  g.add(body, band, ventRing, capTop, capBot, pinRing);
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  return g;
}

export function createBottleMesh(kit = null) {
  const a = getBottleAssets(kit);
  const g = new THREE.Group();

  const body = new THREE.Mesh(a.bodyGeo, a.glassMat);
  body.position.y = -0.04;
  const shoulder = new THREE.Mesh(a.shoulderGeo, a.glassMat);
  shoulder.position.y = 0.062;
  const neck = new THREE.Mesh(a.neckGeo, a.glassMat);
  neck.position.y = 0.122;
  const lip = new THREE.Mesh(a.lipGeo, a.glassMat);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = 0.156;
  const label = new THREE.Mesh(a.labelGeo, a.labelMat);
  label.position.y = -0.035;

  g.add(body, shoulder, neck, lip, label);
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  return g;
}

export function createThrowablesSystem({ scene, map, audio = null }) {
  const group = new THREE.Group();
  group.name = 'ThrowablesSystem';
  scene.add(group);

  let zoneIdCounter = 1;
  let lastImpact = null;

  // CRITICAL: Permanently mounted PointLight with visible = true ALWAYS and intensity = 0 when idle!
  // Never toggle light.visible or scene.add/remove lights at runtime -> ZERO ANGLE/D3D11 shader recompile freezes!
  const empFlashLight = new THREE.PointLight(0x88dcff, 0, 14, 2.0);
  empFlashLight.castShadow = false;
  empFlashLight.visible = true;
  empFlashLight.position.set(0, -50, 0);
  group.add(empFlashLight);
  let empFlashTimer = 0;

  // --- Pre-Allocated Shared Geometries & Materials (Zero runtime allocations!) ---
  const sparkGeo = new THREE.BoxGeometry(0.022, 0.022, 0.022);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0x8de8ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const shardGeo = new THREE.TetrahedronGeometry(0.028, 0);
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0x3b5944,
    roughness: 0.22,
    metalness: 0.1,
    transparent: true,
    opacity: 0.85,
  });

  const ringGeoOuter = new THREE.RingGeometry(0.88, 1.0, 36);
  ringGeoOuter.rotateX(-Math.PI / 2);
  const ringGeoInner = new THREE.RingGeometry(0.45, 0.5, 28);
  ringGeoInner.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1.0, 32);
  discGeo.rotateX(-Math.PI / 2);
  const flashSphereGeo = new THREE.SphereGeometry(1.0, 14, 12);

  // --- Pre-Allocated Object Pools ---
  function buildProjectilePool(type, count) {
    const pool = [];
    for (let i = 0; i < count; i++) {
      const mesh = type === 'emp_flare' ? createEmpFlareMesh() : createBottleMesh();
      mesh.visible = false;
      mesh.frustumCulled = false;
      group.add(mesh);
      pool.push({
        active: false,
        type,
        mesh,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        radius: 0.075,
        age: 0,
        impacted: false,
        impactTimer: 0,
        trailAccum: 0,
      });
    }
    return pool;
  }

  const empPool = buildProjectilePool('emp_flare', MAX_PROJECTILES_PER_TYPE);
  const bottlePool = buildProjectilePool('bottle', MAX_PROJECTILES_PER_TYPE);
  const allProjectiles = [...empPool, ...bottlePool];

  function buildParticlePool(geo, mat, count) {
    const pool = [];
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      mesh.frustumCulled = false;
      group.add(mesh);
      pool.push({
        active: false,
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        rotSpeed: 6,
        bounce: true,
      });
    }
    return pool;
  }

  const sparkPool = buildParticlePool(sparkGeo, sparkMat, MAX_SPARK_PARTICLES);
  const shardPool = buildParticlePool(shardGeo, shardMat, MAX_SHARD_PARTICLES);
  let sparkCursor = 0;
  let shardCursor = 0;

  const empFlashPool = [];
  for (let i = 0; i < MAX_EMP_FLASHES; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa6ecff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(flashSphereGeo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    empFlashPool.push({ active: false, mesh, mat, age: 0, maxAge: 0.38 });
  }
  let empFlashCursor = 0;

  const empFieldPool = [];
  for (let i = 0; i < MAX_EMP_FIELDS; i++) {
    const ringGroup = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x4dd6ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x8beeff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x1a7fa6,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const outerRing = new THREE.Mesh(ringGeoOuter, outerMat);
    const innerRing = new THREE.Mesh(ringGeoInner, innerMat);
    const fillDisc = new THREE.Mesh(discGeo, fillMat);
    ringGroup.add(outerRing, innerRing, fillDisc);
    ringGroup.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
    ringGroup.visible = false;
    group.add(ringGroup);

    empFieldPool.push({
      active: false,
      mesh: ringGroup,
      outerMat,
      innerMat,
      fillMat,
      outerRing,
      innerRing,
      fillDisc,
      age: 0,
      maxAge: 6.0,
    });
  }
  let empFieldCursor = 0;

  const acousticRingPool = [];
  for (let i = 0; i < MAX_ACOUSTIC_RINGS; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xc2d6cc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeoOuter, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    acousticRingPool.push({ active: false, mesh, mat, age: 0, maxAge: 0.72 });
  }
  let acousticCursor = 0;

  // Reusable scratch vectors (zero per-frame allocations!)
  const tmpStepStart = new THREE.Vector3();
  const tmpStepEnd = new THREE.Vector3();
  const tmpDelta = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  const tmpGroundPos = new THREE.Vector3();

  // Route all throwable audio through unified 3D Web Audio engine
  function playBottleShatter(pos) {
    if (audio && typeof audio.playBottleShatter === 'function') {
      audio.playBottleShatter(pos);
    }
  }

  function playEmpBlast(pos) {
    if (audio && typeof audio.playEmpDetonate === 'function') {
      audio.playEmpDetonate(pos);
    }
  }

  function playBounceClink(pos) {
    if (audio && typeof audio.playEmpBounce === 'function') {
      audio.playEmpBounce(pos);
    }
  }

  /**
   * Tests a sphere against solid map walls, closed doors, elevator gate, furniture AABBs, floor, ceiling.
   */
  function testSolidHit(x, y, z, radius, outNormal) {
    if (y - radius <= 0.0) {
      outNormal.set(0, 1, 0);
      return 'floor';
    }
    if (y + radius >= map.wallHeight) {
      outNormal.set(0, -1, 0);
      return 'ceiling';
    }

    const col = Math.floor(x / map.cellSize);
    const row = Math.floor(z / map.cellSize);
    const rSq = radius * radius;

    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = col - 1; c <= col + 1; c++) {
        if (r < 0 || r >= map.rows || c < 0 || c >= map.cols) continue;
        if (map.rawMap[r][c] !== 1) continue;
        const minX = c * map.cellSize;
        const maxX = (c + 1) * map.cellSize;
        const minZ = r * map.cellSize;
        const maxZ = (r + 1) * map.cellSize;
        const cx = Math.max(minX, Math.min(x, maxX));
        const cz = Math.max(minZ, Math.min(z, maxZ));
        const dx = x - cx;
        const dz = z - cz;
        if (dx * dx + dz * dz < rSq) {
          const len = Math.hypot(dx, dz);
          if (len > 1e-5) outNormal.set(dx / len, 0, dz / len);
          else outNormal.set(0, 0, 1);
          return 'wall';
        }
      }
    }

    for (let i = 0; i < map.staticColliders.length; i++) {
      const box = map.staticColliders[i];
      const maxY = box.label && box.label.includes('pier') ? map.wallHeight : 1.35;
      if (y - radius > maxY) continue;
      const cx = Math.max(box.minX, Math.min(x, box.maxX));
      const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < rSq) {
        const len = Math.hypot(dx, dz);
        if (len > 1e-5) outNormal.set(dx / len, 0, dz / len);
        else outNormal.set(0, 1, 0);
        return 'wall';
      }
    }

    for (let i = 0; i < map.doors.length; i++) {
      const dBox = map.doors[i].collider;
      if (!dBox.active) continue;
      const cx = Math.max(dBox.minX, Math.min(x, dBox.maxX));
      const cz = Math.max(dBox.minZ, Math.min(z, dBox.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < rSq) {
        const len = Math.hypot(dx, dz);
        if (len > 1e-5) outNormal.set(dx / len, 0, dz / len);
        else outNormal.set(0, 0, 1);
        return 'door';
      }
    }

    const eBox = map.elevator?.thresholdCollider;
    if (eBox && eBox.active) {
      const cx = Math.max(eBox.minX, Math.min(x, eBox.maxX));
      const cz = Math.max(eBox.minZ, Math.min(z, eBox.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < rSq) {
        outNormal.set(0, 0, 1);
        return 'door';
      }
    }

    return null;
  }

  function spawnSpark(x, y, z, vx, vy, vz, life, rotSpeed, bounce) {
    const pt = sparkPool[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_SPARK_PARTICLES;
    pt.active = true;
    pt.mesh.visible = true;
    pt.mesh.position.set(x, y, z);
    pt.mesh.scale.setScalar(1);
    pt.vel.set(vx, vy, vz);
    pt.life = life;
    pt.maxLife = life;
    pt.rotSpeed = rotSpeed;
    pt.bounce = bounce;
  }

  function spawnShard(x, y, z, vx, vy, vz, life, rotSpeed) {
    const pt = shardPool[shardCursor];
    shardCursor = (shardCursor + 1) % MAX_SHARD_PARTICLES;
    pt.active = true;
    pt.mesh.visible = true;
    pt.mesh.position.set(x, y, z);
    pt.mesh.scale.setScalar(1);
    pt.vel.set(vx, vy, vz);
    pt.life = life;
    pt.maxLife = life;
    pt.rotSpeed = rotSpeed;
    pt.bounce = true;
  }

  function pushSlowZone(zone) {
    if (activeSlowZones.length >= MAX_SLOW_ZONES) {
      activeSlowZones.shift();
    }
    activeSlowZones.push(zone);
  }

  function detonateEmpFlare(pos) {
    playEmpBlast(pos);
    tmpGroundPos.set(pos.x, 0.02, pos.z);

    // Pulse permanently mounted EMP flash light (visible stays true -> ZERO shader recompile!)
    empFlashLight.position.set(pos.x, Math.max(0.35, pos.y + 0.2), pos.z);
    empFlashLight.intensity = 14.0;
    empFlashTimer = 0.45;

    // Acquire pooled flash sphere
    const fl = empFlashPool[empFlashCursor];
    empFlashCursor = (empFlashCursor + 1) % MAX_EMP_FLASHES;
    fl.active = true;
    fl.age = 0;
    fl.maxAge = 0.38;
    fl.mesh.visible = true;
    fl.mesh.position.set(pos.x, Math.max(0.25, pos.y), pos.z);
    fl.mesh.scale.setScalar(0.18);
    fl.mat.opacity = 0.72;

    // Radial electric spark burst (pooled!)
    const sy = Math.max(0.15, pos.y);
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2 + Math.random() * 0.25;
      const spd = 2.4 + Math.random() * 4.0;
      const vy = 1.6 + Math.random() * 3.2;
      spawnSpark(
        pos.x,
        sy,
        pos.z,
        Math.cos(ang) * spd,
        vy,
        Math.sin(ang) * spd,
        0.52 + Math.random() * 0.32,
        8.0,
        true
      );
    }

    // Acquire pooled 4.5m electrical slow-field ring (6.0s lifetime)
    const FIELD_RADIUS = 4.5;
    const FIELD_DURATION = 6.0;
    const ef = empFieldPool[empFieldCursor];
    empFieldCursor = (empFieldCursor + 1) % MAX_EMP_FIELDS;
    ef.active = true;
    ef.age = 0;
    ef.maxAge = FIELD_DURATION;
    ef.mesh.visible = true;
    ef.mesh.position.copy(tmpGroundPos);
    ef.outerRing.scale.setScalar(FIELD_RADIUS);
    ef.innerRing.scale.setScalar(FIELD_RADIUS);
    ef.fillDisc.scale.setScalar(FIELD_RADIUS);

    const groundClone = tmpGroundPos.clone();
    pushSlowZone({
      id: zoneIdCounter++,
      type: 'emp_flare',
      position: groundClone,
      radius: FIELD_RADIUS,
      stunDuration: 1.5,
      slowDuration: 4.5,
      slowFactor: 0.28,
      soundRadius: 12.0,
      remainingTime: FIELD_DURATION,
      maxDuration: FIELD_DURATION,
    });

    const payload = {
      type: 'emp_flare',
      position: groundClone,
      radius: FIELD_RADIUS,
      stunDuration: 1.5,
      slowDuration: 4.5,
      slowFactor: 0.28,
      soundRadius: 12.0,
      timestamp: performance.now(),
    };
    lastImpact = payload;
    emitImpact(payload);
    emitNoise({
      type: 'emp_flare',
      position: groundClone,
      soundRadius: 12.0,
      timestamp: payload.timestamp,
    });
  }

  function shatterBottle(pos) {
    playBottleShatter(pos);
    tmpGroundPos.set(pos.x, 0.025, pos.z);

    // Pooled falling & bouncing glass shards
    const sy = Math.max(0.12, pos.y);
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.1 + Math.random() * 3.1;
      const vy = 0.8 + Math.random() * 2.5;
      spawnShard(
        pos.x,
        sy,
        pos.z,
        Math.cos(ang) * spd,
        vy,
        Math.sin(ang) * spd,
        1.65 + Math.random() * 0.55,
        12.0
      );
    }

    // Pooled expanding acoustic ripple ring
    const ar = acousticRingPool[acousticCursor];
    acousticCursor = (acousticCursor + 1) % MAX_ACOUSTIC_RINGS;
    ar.active = true;
    ar.age = 0;
    ar.maxAge = 0.72;
    ar.mesh.visible = true;
    ar.mesh.position.copy(tmpGroundPos);
    ar.mesh.scale.setScalar(0.25);
    ar.mat.opacity = 0.52;

    const groundClone = tmpGroundPos.clone();
    pushSlowZone({
      id: zoneIdCounter++,
      type: 'bottle',
      position: groundClone,
      radius: 1.4,
      stunDuration: 0,
      slowDuration: 2.0,
      slowFactor: 0.5,
      soundRadius: 18.0,
      remainingTime: 2.0,
      maxDuration: 2.0,
    });

    const payload = {
      type: 'bottle',
      position: groundClone,
      soundRadius: 18.0,
      directHitRadius: 1.4,
      directHitSlowDuration: 2.0,
      slowFactor: 0.5,
      timestamp: performance.now(),
    };
    lastImpact = payload;
    emitImpact(payload);
    emitNoise({
      type: 'bottle',
      position: groundClone,
      soundRadius: 18.0,
      timestamp: payload.timestamp,
    });
  }

  function acquireProjectile(pool) {
    let oldest = pool[0];
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) return pool[i];
      if (pool[i].age > oldest.age) oldest = pool[i];
    }
    return oldest;
  }

  /**
   * Launches an EMP FLARE or BOTTLE projectile from pre-allocated pool (zero runtime allocation!)
   */
  function throwItem(type, origin, aimDir) {
    const isEmp = type === 'emp_flare';
    const p = acquireProjectile(isEmp ? empPool : bottlePool);

    p.pos.copy(origin);
    if (testSolidHit(p.pos.x, p.pos.y, p.pos.z, 0.08, tmpNormal)) {
      p.pos.addScaledVector(aimDir, -0.25);
    }

    const speed = isEmp ? 12.2 : 13.4;
    p.vel.copy(aimDir).normalize().multiplyScalar(speed);
    p.vel.y += 2.35;

    p.spin.set(isEmp ? 8.5 : 11.5, isEmp ? 5.2 : 3.4, isEmp ? 6.0 : 9.0);
    p.age = 0;
    p.impacted = false;
    p.impactTimer = 0;
    p.trailAccum = 0;
    p.active = true;
    p.mesh.position.copy(p.pos);
    p.mesh.rotation.set(0, 0, 0);
    p.mesh.visible = true;
  }

  function updateParticlePool(pool, dt) {
    for (let i = 0; i < pool.length; i++) {
      const pt = pool[i];
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        pt.mesh.visible = false;
        continue;
      }
      pt.vel.y += GRAVITY * 0.75 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      if (pt.bounce && pt.mesh.position.y < 0.02) {
        pt.mesh.position.y = 0.02;
        pt.vel.y = Math.abs(pt.vel.y) * 0.35;
        pt.vel.x *= 0.65;
        pt.vel.z *= 0.65;
      }
      pt.mesh.rotation.x += pt.rotSpeed * dt;
      pt.mesh.rotation.y += pt.rotSpeed * 0.7 * dt;
      pt.mesh.scale.setScalar(Math.max(0.15, pt.life / pt.maxLife));
    }
  }

  function update(rawDt) {
    const dt = Math.min(rawDt, 0.05);

    // 1) EMP transient flash light (intensity decays smoothly to 0; visible stays true always!)
    if (empFlashTimer > 0) {
      empFlashTimer = Math.max(0, empFlashTimer - dt);
      const t = empFlashTimer / 0.45;
      empFlashLight.intensity = 14.0 * t * t;
      if (empFlashTimer <= 0) {
        empFlashLight.intensity = 0;
        empFlashLight.position.set(0, -50, 0);
      }
    }

    // 2) Active thrown projectiles with strictly capped sub-stepping (MAX_SUBSTEPS = 5)
    for (let i = 0; i < allProjectiles.length; i++) {
      const p = allProjectiles[i];
      if (!p.active) continue;

      p.age += dt;
      p.vel.y += GRAVITY * dt;

      tmpDelta.copy(p.vel).multiplyScalar(dt);
      const moveLen = tmpDelta.length();
      const steps = Math.max(1, Math.min(MAX_SUBSTEPS, Math.ceil(moveLen / SUBSTEP_MAX_DIST)));
      const stepDt = dt / steps;

      let destroyed = false;
      for (let s = 0; s < steps; s++) {
        tmpStepStart.copy(p.pos);
        tmpStepEnd.copy(p.pos).addScaledVector(p.vel, stepDt);

        const hitSurface = testSolidHit(tmpStepEnd.x, tmpStepEnd.y, tmpStepEnd.z, p.radius, tmpNormal);
        if (hitSurface) {
          if (p.type === 'bottle') {
            p.pos.copy(tmpStepStart);
            p.active = false;
            p.mesh.visible = false;
            shatterBottle(p.pos);
            destroyed = true;
            break;
          } else {
            p.pos.copy(tmpStepStart).addScaledVector(tmpNormal, 0.015);
            const vn = p.vel.dot(tmpNormal);
            if (vn < 0) {
              const restitution = hitSurface === 'floor' ? 0.36 : 0.48;
              p.vel.addScaledVector(tmpNormal, -(1 + restitution) * vn);
              if (hitSurface === 'floor') {
                p.vel.x *= 0.72;
                p.vel.z *= 0.72;
                if (Math.abs(p.vel.y) < 0.45) p.vel.y = 0;
              }
              if (Math.abs(vn) > 1.2) playBounceClink(p.pos);
            }
            if (!p.impacted) {
              p.impacted = true;
              p.impactTimer = 0.75;
            }
          }
        } else {
          p.pos.copy(tmpStepEnd);
        }
      }

      if (destroyed) continue;

      p.mesh.position.copy(p.pos);
      if (p.vel.lengthSq() > 0.04) {
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.rotation.z += p.spin.z * dt;
      }

      if (p.type === 'emp_flare') {
        p.trailAccum += dt;
        if (p.trailAccum >= 0.036) {
          p.trailAccum = 0;
          spawnSpark(
            p.pos.x,
            p.pos.y,
            p.pos.z,
            (Math.random() - 0.5) * 0.8,
            0.4 + Math.random() * 0.7,
            (Math.random() - 0.5) * 0.8,
            0.22,
            6.0,
            false
          );
        }

        if (p.impacted) p.impactTimer -= dt;
        if ((p.impacted && p.impactTimer <= 0) || p.age >= 1.6) {
          p.active = false;
          p.mesh.visible = false;
          detonateEmpFlare(p.pos);
        }
      } else if (p.age >= 4.0) {
        p.active = false;
        p.mesh.visible = false;
      }
    }

    // 3) Active slow zones
    for (let i = activeSlowZones.length - 1; i >= 0; i--) {
      activeSlowZones[i].remainingTime -= dt;
      if (activeSlowZones[i].remainingTime <= 0) {
        activeSlowZones.splice(i, 1);
      }
    }

    // 4) Pooled EMP flash spheres
    for (let i = 0; i < empFlashPool.length; i++) {
      const fl = empFlashPool[i];
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.maxAge) {
        fl.active = false;
        fl.mesh.visible = false;
        continue;
      }
      const t = fl.age / fl.maxAge;
      fl.mesh.scale.setScalar(0.25 + t * 2.8);
      fl.mat.opacity = 0.72 * (1 - t) * (1 - t);
    }

    // 5) Pooled EMP slow-field floor rings
    for (let i = 0; i < empFieldPool.length; i++) {
      const ef = empFieldPool[i];
      if (!ef.active) continue;
      ef.age += dt;
      if (ef.age >= ef.maxAge) {
        ef.active = false;
        ef.mesh.visible = false;
        continue;
      }
      const t = ef.age / ef.maxAge;
      const fade = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1.0;
      const pulse = 0.82 + 0.18 * Math.sin(ef.age * 9.5);
      ef.outerMat.opacity = 0.58 * fade * pulse;
      ef.innerMat.opacity = 0.34 * fade * (0.75 + 0.25 * Math.cos(ef.age * 13.0));
      ef.fillMat.opacity = 0.13 * fade * pulse;
      ef.innerRing.rotation.y += dt * 1.4;
    }

    // 6) Pooled acoustic ripple rings
    for (let i = 0; i < acousticRingPool.length; i++) {
      const ar = acousticRingPool[i];
      if (!ar.active) continue;
      ar.age += dt;
      if (ar.age >= ar.maxAge) {
        ar.active = false;
        ar.mesh.visible = false;
        continue;
      }
      const t = ar.age / ar.maxAge;
      ar.mesh.scale.setScalar(0.25 + t * 2.4);
      ar.mat.opacity = 0.52 * (1 - t);
    }

    // 7) Pooled sparks & glass shards
    updateParticlePool(sparkPool, dt);
    updateParticlePool(shardPool, dt);
  }

  /**
   * One-time startup GPU program warmup so the very first EMP/Bottle throw compiles ZERO shaders!
   */
  function warmup(renderer, camera) {
    const toggled = [];
    const sampleMeshes = [
      empPool[0].mesh,
      bottlePool[0].mesh,
      sparkPool[0].mesh,
      shardPool[0].mesh,
      empFlashPool[0].mesh,
      empFieldPool[0].mesh,
      acousticRingPool[0].mesh,
    ];
    for (const m of sampleMeshes) {
      if (!m.visible) {
        m.visible = true;
        m.position.set(0, -40, 0);
        toggled.push(m);
      }
    }
    try {
      renderer.compile(scene, camera);
    } catch {
      // Ignore if context unavailable
    }
    for (const m of toggled) {
      m.visible = false;
    }
  }

  function reset() {
    for (let i = 0; i < allProjectiles.length; i++) {
      allProjectiles[i].active = false;
      allProjectiles[i].mesh.visible = false;
    }
    for (let i = 0; i < sparkPool.length; i++) {
      sparkPool[i].active = false;
      sparkPool[i].mesh.visible = false;
    }
    for (let i = 0; i < shardPool.length; i++) {
      shardPool[i].active = false;
      shardPool[i].mesh.visible = false;
    }
    for (let i = 0; i < empFlashPool.length; i++) {
      empFlashPool[i].active = false;
      empFlashPool[i].mesh.visible = false;
    }
    for (let i = 0; i < empFieldPool.length; i++) {
      empFieldPool[i].active = false;
      empFieldPool[i].mesh.visible = false;
    }
    for (let i = 0; i < acousticRingPool.length; i++) {
      acousticRingPool[i].active = false;
      acousticRingPool[i].mesh.visible = false;
    }
    activeSlowZones.length = 0;
    empFlashTimer = 0;
    empFlashLight.intensity = 0;
    empFlashLight.position.set(0, -50, 0);
    lastImpact = null;
  }

  function getActiveCounts() {
    let proj = 0;
    let parts = 0;
    for (let i = 0; i < allProjectiles.length; i++) if (allProjectiles[i].active) proj++;
    for (let i = 0; i < sparkPool.length; i++) if (sparkPool[i].active) parts++;
    for (let i = 0; i < shardPool.length; i++) if (shardPool[i].active) parts++;
    return {
      projectiles: proj,
      slowZones: activeSlowZones.length,
      particles: parts,
    };
  }

  return {
    throwItem,
    update,
    warmup,
    reset,
    activeSlowZones,
    querySlowFactorAt,
    registerThrowImpactListener,
    registerNoiseListener,
    getLastImpact: () => lastImpact,
    getActiveCounts,
  };
}
