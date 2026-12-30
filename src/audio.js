import * as THREE from 'three';

/**
 * 100% Procedural 3D Web Audio Engine for Sub-Level B2 Bodycam Horror
 * - Master DynamicsCompressorNode limiter prevents clipping under jumpscare & EMP blasts
 * - Pre-generated reusable white & pink noise AudioBuffers (zero runtime buffer allocation!)
 * - Clean node disconnect on playback end (zero orphaned PannerNodes / AudioNodes!)
 * - Realistic multi-shard glass bottle shatter & crackling high-voltage EMP discharge
 * - Distinct organic lub-dub heartbeat (< 9.0m, 72 -> 145 BPM) + kept proximity dread bed
 * - Visceral multi-layered jumpscare stinger cutting cleanly into faint dead-air static
 * - Softened rubber-sole player footsteps (~60% lower) & realistic monster skittering (~50% lower)
 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let whiteNoiseBuf = null;
  let pinkNoiseBuf = null;
  let distortCurve = null;

  let unlocked = false;
  let muted = false;
  let paused = false;
  let powerRestored = false;

  // Ambient persistent nodes
  let ambientGain = null;
  let ballastGain = null;
  let generatorPanner = null;
  let generatorGain = null;
  let dreadGain = null;
  let dreadFilter = null;
  let deadAirGain = null;
  let heartbeatBus = null;

  let ambientCreakTimer = 4.5;
  let ambientDripTimer = 2.8;
  let heartbeatTimer = 0;
  let heartbeatVisualPulse = 0;
  let lastHeartbeatBpm = 0;
  let lastHeartbeatPeak = 0;

  // Active scheduled EMP field crackle timers (cleared cleanly on reset)
  const activeTimeouts = new Set();

  const muteListeners = new Set();

  // Reusable scratch vectors for zero-GC listener updates
  const tmpForward = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();

  // Crystalline glass shard resonant frequencies (Hz)
  const GLASS_PING_FREQS = [3400, 4900, 6300, 7900, 9200];

  function emitMute() {
    for (const fn of muteListeners) fn(muted);
  }

  function scheduleTimeout(fn, ms) {
    const id = window.setTimeout(() => {
      activeTimeouts.delete(id);
      fn();
    }, ms);
    activeTimeouts.add(id);
    return id;
  }

  function clearScheduledTimeouts() {
    for (const id of activeTimeouts) {
      window.clearTimeout(id);
    }
    activeTimeouts.clear();
  }

  function createNoiseBuffers(audioCtx, durationSec = 2.0) {
    const length = Math.floor(audioCtx.sampleRate * durationSec);
    const white = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const pink = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const wData = white.getChannelData(0);
    const pData = pink.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const wn = Math.random() * 2 - 1;
      wData[i] = wn;
      b0 = 0.99886 * b0 + wn * 0.0555179;
      b1 = 0.99332 * b1 + wn * 0.0750759;
      b2 = 0.96900 * b2 + wn * 0.1538520;
      b3 = 0.86650 * b3 + wn * 0.3104856;
      b4 = 0.55000 * b4 + wn * 0.5329522;
      b5 = -0.7616 * b5 - wn * 0.0168980;
      pData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + wn * 0.5362) * 0.12));
      b6 = wn * 0.115926;
    }
    return { white, pink };
  }

  function makeDistortionCurve(amount = 36) {
    const n = 512;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((Math.PI + amount) * x) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  function buildPersistentBeds(audioCtx) {
    // 1) Dark low-frequency basement drone
    ambientGain = audioCtx.createGain();
    ambientGain.gain.value = 0.22;
    ambientGain.connect(masterGain);

    const droneFilter = audioCtx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 115;
    droneFilter.Q.value = 1.6;
    droneFilter.connect(ambientGain);

    const oscA = audioCtx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 37.5;
    const gainA = audioCtx.createGain();
    gainA.gain.value = 0.22;
    oscA.connect(gainA);
    gainA.connect(droneFilter);
    oscA.start();

    const oscB = audioCtx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 56.2;
    const gainB = audioCtx.createGain();
    gainB.gain.value = 0.18;
    oscB.connect(gainB);
    gainB.connect(droneFilter);
    oscB.start();

    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 34;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);
    lfo.start();

    // 2) Power-ON Fluorescent Ballast 120Hz Hum (silent until powerRestored)
    ballastGain = audioCtx.createGain();
    ballastGain.gain.value = 0.0001;
    ballastGain.connect(masterGain);

    const humOsc1 = audioCtx.createOscillator();
    humOsc1.type = 'sine';
    humOsc1.frequency.value = 120;
    const humOsc2 = audioCtx.createOscillator();
    humOsc2.type = 'sawtooth';
    humOsc2.frequency.value = 240;
    const humFilter = audioCtx.createBiquadFilter();
    humFilter.type = 'bandpass';
    humFilter.frequency.value = 180;
    humFilter.Q.value = 2.5;
    const humG2 = audioCtx.createGain();
    humG2.gain.value = 0.22;

    humOsc1.connect(humFilter);
    humOsc2.connect(humG2);
    humG2.connect(humFilter);
    humFilter.connect(ballastGain);
    humOsc1.start();
    humOsc2.start();

    // 3) 3D Spatialized Diesel Generator Engine Rumble (anchored at GENERATOR room)
    generatorPanner = audioCtx.createPanner();
    generatorPanner.panningModel = 'HRTF';
    generatorPanner.distanceModel = 'inverse';
    generatorPanner.refDistance = 2.6;
    generatorPanner.maxDistance = 28;
    generatorPanner.rolloffFactor = 1.45;
    generatorPanner.connect(masterGain);

    generatorGain = audioCtx.createGain();
    generatorGain.gain.value = 0.0001;
    generatorGain.connect(generatorPanner);

    const genOsc = audioCtx.createOscillator();
    genOsc.type = 'sawtooth';
    genOsc.frequency.value = 46;
    const genSub = audioCtx.createOscillator();
    genSub.type = 'square';
    genSub.frequency.value = 23;
    const genFilter = audioCtx.createBiquadFilter();
    genFilter.type = 'lowpass';
    genFilter.frequency.value = 145;
    const genSubG = audioCtx.createGain();
    genSubG.gain.value = 0.35;

    genOsc.connect(genFilter);
    genSub.connect(genSubG);
    genSubG.connect(genFilter);
    genFilter.connect(generatorGain);
    genOsc.start();
    genSub.start();

    // 4) Monster Close-Proximity Sub-Dread Bed (kept intact — awesome tension cue!)
    dreadGain = audioCtx.createGain();
    dreadGain.gain.value = 0.0001;
    dreadGain.connect(masterGain);

    dreadFilter = audioCtx.createBiquadFilter();
    dreadFilter.type = 'lowpass';
    dreadFilter.frequency.value = 90;
    dreadFilter.connect(dreadGain);

    const dreadOsc = audioCtx.createOscillator();
    dreadOsc.type = 'sawtooth';
    dreadOsc.frequency.value = 51;
    const dreadOsc2 = audioCtx.createOscillator();
    dreadOsc2.type = 'sine';
    dreadOsc2.frequency.value = 54.4;
    dreadOsc.connect(dreadFilter);
    dreadOsc2.connect(dreadFilter);
    dreadOsc.start();
    dreadOsc2.start();

    // 5) Faint Dead-Air Bodycam Static (plays gently after hard cut to SIGNAL LOST — K.I.A.)
    deadAirGain = audioCtx.createGain();
    deadAirGain.gain.value = 0.0001;
    deadAirGain.connect(masterGain);

    const deadStatic = audioCtx.createBufferSource();
    deadStatic.buffer = whiteNoiseBuf;
    deadStatic.loop = true;
    const deadFilter = audioCtx.createBiquadFilter();
    deadFilter.type = 'bandpass';
    deadFilter.frequency.value = 1900;
    deadFilter.Q.value = 0.9;
    deadStatic.connect(deadFilter);
    deadFilter.connect(deadAirGain);
    deadStatic.start();

    // 6) Dedicated 2D Non-Spatialized Heartbeat Bus (routed directly to masterGain before compressor)
    heartbeatBus = audioCtx.createGain();
    heartbeatBus.gain.value = 1.0;
    heartbeatBus.connect(masterGain);
  }

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended' && !paused) {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 16;
      compressor.ratio.value = 10;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;
      compressor.connect(ctx.destination);

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0.0 : 0.8;
      masterGain.connect(compressor);

      const bufs = createNoiseBuffers(ctx, 2.0);
      whiteNoiseBuf = bufs.white;
      pinkNoiseBuf = bufs.pink;
      distortCurve = makeDistortionCurve(42);

      buildPersistentBeds(ctx);
      unlocked = true;
      return ctx;
    } catch {
      return null;
    }
  }

  function unlock() {
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
  }

  function syncMasterGain() {
    if (!ctx || !masterGain) return;
    const target = muted || paused ? 0.0 : 0.8;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.035);
  }

  function toggleMute() {
    muted = !muted;
    syncMasterGain();
    emitMute();
    return muted;
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    syncMasterGain();
    emitMute();
  }

  function setPaused(flag) {
    paused = Boolean(flag);
    syncMasterGain();
    if (ctx) {
      if (paused && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      } else if (!paused && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }
  }

  function setDeadAirStatic(enabled) {
    if (!ctx || !deadAirGain || !ambientGain || !dreadGain) return;
    const now = ctx.currentTime;
    if (enabled) {
      // Abrupt cut from jumpscare into faint hollow dead-air static
      ambientGain.gain.setTargetAtTime(0.0001, now, 0.02);
      dreadGain.gain.setTargetAtTime(0.0001, now, 0.02);
      deadAirGain.gain.setTargetAtTime(0.026, now, 0.025);
    } else {
      deadAirGain.gain.setTargetAtTime(0.0001, now, 0.04);
      ambientGain.gain.setTargetAtTime(0.22, now, 0.15);
    }
  }

  function setPowerRestored(enabled, generatorPos = null) {
    powerRestored = Boolean(enabled);
    if (!ctx || !ballastGain || !generatorGain) return;
    const now = ctx.currentTime;
    if (generatorPos && generatorPanner) {
      setPannerPosition(generatorPanner, generatorPos);
    }
    ballastGain.gain.setTargetAtTime(powerRestored ? 0.052 : 0.0001, now, 0.45);
    generatorGain.gain.setTargetAtTime(powerRestored ? 0.4 : 0.0001, now, 0.35);
  }

  function setPannerPosition(panner, pos) {
    if (!panner || !pos) return;
    if (panner.positionX) {
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y ?? 1.0;
      panner.positionZ.value = pos.z;
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(pos.x, pos.y ?? 1.0, pos.z);
    }
  }

  function updateListener(camera) {
    if (!ctx || !unlocked || paused) return;
    const listener = ctx.listener;
    if (!listener) return;

    camera.getWorldDirection(tmpForward);
    tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    const p = camera.position;
    if (listener.positionX) {
      listener.positionX.value = p.x;
      listener.positionY.value = p.y;
      listener.positionZ.value = p.z;
      listener.forwardX.value = tmpForward.x;
      listener.forwardY.value = tmpForward.y;
      listener.forwardZ.value = tmpForward.z;
      listener.upX.value = tmpUp.x;
      listener.upY.value = tmpUp.y;
      listener.upZ.value = tmpUp.z;
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(p.x, p.y, p.z);
      listener.setOrientation(tmpForward.x, tmpForward.y, tmpForward.z, tmpUp.x, tmpUp.y, tmpUp.z);
    }
  }

  /**
   * Creates a spatial PannerNode that automatically disconnects itself after `ttlMs`
   * so transient spatial SFX never leak AudioNodes in the graph.
   */
  function makeSpatialDest(pos, refDistance = 2.0, maxDistance = 24, rolloffFactor = 1.5, ttlMs = 1100) {
    if (!pos) return masterGain;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDistance;
    p.maxDistance = maxDistance;
    p.rolloffFactor = rolloffFactor;
    setPannerPosition(p, pos);
    p.connect(masterGain);
    scheduleTimeout(() => {
      try {
        p.disconnect();
      } catch {
        // Ignore
      }
    }, ttlMs);
    return p;
  }

  function playNoiseBurst({
    dest,
    usePink = false,
    duration = 0.12,
    gainPeak = 0.14,
    filterType = 'bandpass',
    freqStart = 1200,
    freqEnd = 600,
    q = 1.5,
    delay = 0,
    attack = 0.008,
  }) {
    if (!ctx || !whiteNoiseBuf) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = usePink ? pinkNoiseBuf : whiteNoiseBuf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(attack, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest || masterGain);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    src.start(now, Math.random() * 1.4);
    src.stop(now + duration + 0.02);
  }

  function playTone({
    dest,
    type = 'triangle',
    freqStart = 440,
    freqEnd = 220,
    duration = 0.08,
    gainPeak = 0.08,
    delay = 0,
    attack = 0.008,
    lowpassFreq = 0,
    lowpassQ = 1.0,
  }) {
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(attack, duration * 0.22));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    let filter = null;
    if (lowpassFreq > 0) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpassFreq;
      filter.Q.value = lowpassQ;
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(dest || masterGain);
    osc.onended = () => {
      try {
        osc.disconnect();
        if (filter) filter.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // --- Ambient Sparse One-Shots ---
  function playAmbientDrip() {
    if (!ctx || muted || paused) return;
    const base = 1150 + Math.random() * 650;
    playTone({
      type: 'sine',
      freqStart: base,
      freqEnd: base * 1.42,
      duration: 0.055,
      gainPeak: 0.028,
    });
  }

  function playAmbientCreak() {
    if (!ctx || muted || paused) return;
    const f = 140 + Math.random() * 120;
    playTone({
      type: 'sawtooth',
      freqStart: f,
      freqEnd: f * (0.72 + Math.random() * 0.22),
      duration: 0.55 + Math.random() * 0.45,
      gainPeak: 0.02,
      lowpassFreq: 420,
    });
  }

  /**
   * Unmistakable, Heavy 2D Non-Spatialized "LUB-DUB" Heartbeat (audible on all speakers & headsets):
   * - LUB: sub punch (66Hz -> 34Hz sine) + warm chest-cavity thump (135Hz -> 62Hz triangle through resonant
   *   lowpass ~190Hz Q=2.2) + tiny muted skin/fabric transient burst (~12ms bandpass 110-180Hz)
   * - DUB (125-155ms later, tightening with BPM): tighter/softer (56Hz -> 32Hz + 115Hz -> 55Hz resonant layer, ~0.78x)
   * - Zero runtime buffer allocations; all transient nodes disconnect cleanly via onended.
   */
  function playHeartbeatLubDub(curveStrength, dubDelaySec = 0.145) {
    if (!ctx || muted || paused || !heartbeatBus) return;
    const dest = heartbeatBus;
    // Dominates mix cleanly below 7m without clipping the master DynamicsCompressorNode
    const peak = 0.34 + curveStrength * 0.62;
    lastHeartbeatPeak = peak;

    // --- LUB (Primary Chest Thump) ---
    // 1) Deep sub punch (66Hz -> 34Hz sine)
    playTone({
      dest,
      type: 'sine',
      freqStart: 66,
      freqEnd: 34,
      duration: 0.145,
      gainPeak: peak * 0.85,
      delay: 0,
      attack: 0.01,
    });
    // 2) Warm audible chest-cavity body harmonics (135Hz -> 62Hz triangle -> resonant lowpass 190Hz, Q=2.2)
    playTone({
      dest,
      type: 'triangle',
      freqStart: 135,
      freqEnd: 62,
      duration: 0.135,
      gainPeak: peak * 0.82,
      delay: 0,
      attack: 0.008,
      lowpassFreq: 190,
      lowpassQ: 2.2,
    });
    // 3) Tiny muted skin/fabric transient knock (~13ms bandpass 145Hz from pre-generated pink noise buffer)
    playNoiseBurst({
      dest,
      usePink: true,
      duration: 0.022,
      gainPeak: peak * 0.38,
      filterType: 'bandpass',
      freqStart: 175,
      freqEnd: 112,
      q: 1.8,
      delay: 0,
      attack: 0.003,
    });

    // --- DUB (Secondary Thump, 125-155ms later, ~0.78x volume) ---
    const dubPeak = peak * 0.78;
    // 1) Tighter sub (56Hz -> 32Hz sine)
    playTone({
      dest,
      type: 'sine',
      freqStart: 56,
      freqEnd: 32,
      duration: 0.115,
      gainPeak: dubPeak * 0.82,
      delay: dubDelaySec,
      attack: 0.009,
    });
    // 2) Resonant chest-cavity layer (115Hz -> 55Hz triangle -> resonant lowpass 175Hz, Q=2.0)
    playTone({
      dest,
      type: 'triangle',
      freqStart: 115,
      freqEnd: 55,
      duration: 0.11,
      gainPeak: dubPeak * 0.76,
      delay: dubDelaySec,
      attack: 0.008,
      lowpassFreq: 175,
      lowpassQ: 2.0,
    });
    // 3) Tiny muted secondary transient knock
    playNoiseBurst({
      dest,
      usePink: true,
      duration: 0.018,
      gainPeak: dubPeak * 0.28,
      filterType: 'bandpass',
      freqStart: 155,
      freqEnd: 105,
      q: 1.8,
      delay: dubDelaySec,
      attack: 0.003,
    });
  }

  function update(dt, { monsterDist = 999, monsterChasing = false, monsterStunned = false, active = true } = {}) {
    // Smoothly decay visual heartbeat pulse every frame
    if (heartbeatVisualPulse > 0) {
      heartbeatVisualPulse = Math.max(0, heartbeatVisualPulse - dt * 4.2);
    }

    if (!ctx || !unlocked || paused || muted || !active) {
      heartbeatVisualPulse = 0;
      lastHeartbeatBpm = 0;
      lastHeartbeatPeak = 0;
      if (ctx) {
        const now = ctx.currentTime;
        if (dreadGain) dreadGain.gain.setTargetAtTime(0.0001, now, 0.12);
        if (ambientGain && !paused) ambientGain.gain.setTargetAtTime(0.22, now, 0.2);
      }
      return 0;
    }

    // Sparse basement water drips & pipe creaks
    ambientDripTimer -= dt;
    if (ambientDripTimer <= 0) {
      ambientDripTimer = 4.2 + Math.random() * 6.5;
      playAmbientDrip();
    }
    ambientCreakTimer -= dt;
    if (ambientCreakTimer <= 0) {
      ambientCreakTimer = 8.5 + Math.random() * 10.5;
      playAmbientCreak();
    }

    // Gently duck basement ambient drone (~35-55% quieter) below 7.5m so pounding heartbeat cuts straight through
    const duckT = monsterStunned ? 0 : Math.max(0, Math.min(1, (7.5 - monsterDist) / 4.5));
    if (ambientGain) {
      const targetAmbient = 0.22 * (1 - duckT * 0.52); // 0.22 -> ~0.105 below 3m
      ambientGain.gain.setTargetAtTime(targetAmbient, ctx.currentTime, 0.18);
    }

    // Keep the awesome close-proximity sub-dread bed (< 12.5m), lightly balanced so heartbeat remains unmistakable
    const dreadProx = Math.max(0, Math.min(1, 1 - (monsterDist - 1.8) / 10.7));
    const dreadIntensity = monsterStunned ? dreadProx * 0.35 : dreadProx * (monsterChasing ? 0.92 : 0.62);

    if (dreadGain && dreadFilter) {
      const now = ctx.currentTime;
      dreadGain.gain.setTargetAtTime(0.0001 + dreadIntensity * 0.16, now, 0.15);
      dreadFilter.frequency.setTargetAtTime(85 + dreadIntensity * 165, now, 0.15);
    }

    // Wider, perceptually curved 2D "LUB-DUB" heartbeat (12.0m -> 3.5m, 70 BPM -> 152 BPM)
    if (monsterDist <= 12.0 && !monsterStunned) {
      const linearT = Math.max(0, Math.min(1, (12.0 - monsterDist) / 8.5)); // 0 at 12m -> 1 at <= 3.5m
      const curveT = Math.pow(linearT, 0.72); // strong audible onset around ~11m, pounding below 7m
      const bpm = 70 + curveT * 82; // 70 -> 152 BPM
      const intervalSec = 60 / bpm;
      const dubDelay = 0.155 - curveT * 0.03; // 155ms -> 125ms tightens smoothly at high BPM
      lastHeartbeatBpm = Math.round(bpm);

      heartbeatTimer -= dt;
      if (heartbeatTimer <= 0) {
        playHeartbeatLubDub(curveT, dubDelay);
        // Trigger subtle synced visual pulse when < 6.5m
        if (monsterDist < 6.5) {
          const closeVis = Math.max(0, Math.min(1, (6.5 - monsterDist) / 3.8));
          heartbeatVisualPulse = 0.38 + closeVis * 0.62;
        }
        heartbeatTimer = intervalSec;
      }
    } else {
      heartbeatTimer = 0.08;
      lastHeartbeatBpm = 0;
      lastHeartbeatPeak = 0;
    }

    return heartbeatVisualPulse;
  }

  // --- Spatial 3D Monster Sounds ---
  // Softened by ~50% with realistic distance rolloff so it sounds eerie down dark corridors
  function playMonsterStep(pos, speedNorm = 0.7, slowFactor = 1.0) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 1.8, 18, 1.75, 420);
    const pitchScale = 0.58 + slowFactor * 0.42;
    const vol = 0.036 + speedNorm * 0.044;

    for (let i = 0; i < 2; i++) {
      const d = i * (0.044 / Math.max(0.35, slowFactor));
      playNoiseBurst({
        dest,
        duration: 0.048,
        gainPeak: vol * (i === 0 ? 1.0 : 0.62),
        filterType: 'bandpass',
        freqStart: (1650 + Math.random() * 480) * pitchScale,
        freqEnd: 620 * pitchScale,
        q: 2.8,
        delay: d,
      });
      playTone({
        dest,
        type: 'triangle',
        freqStart: (220 + Math.random() * 70) * pitchScale,
        freqEnd: 88 * pitchScale,
        duration: 0.045,
        gainPeak: vol * 0.45,
        delay: d,
      });
    }
  }

  function playMonsterDetect(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.5, 26, 1.25, 800);
    // Sharp organic predator hiss + guttural warning screech (0.65s detection telegraph!)
    playNoiseBurst({
      dest,
      duration: 0.48,
      gainPeak: 0.28,
      filterType: 'bandpass',
      freqStart: 3100,
      freqEnd: 980,
      q: 2.4,
    });
    playTone({
      dest,
      type: 'sawtooth',
      freqStart: 860,
      freqEnd: 310,
      duration: 0.46,
      gainPeak: 0.16,
      lowpassFreq: 2400,
    });
    playTone({
      dest,
      type: 'sawtooth',
      freqStart: 894,
      freqEnd: 270,
      duration: 0.42,
      gainPeak: 0.12,
      delay: 0.025,
      lowpassFreq: 2200,
    });
  }

  function playMonsterEmpStun(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.5, 26, 1.2, 1000);
    playNoiseBurst({
      dest,
      duration: 0.52,
      gainPeak: 0.3,
      filterType: 'bandpass',
      freqStart: 2400,
      freqEnd: 620,
      q: 2.2,
    });
    playTone({
      dest,
      type: 'sawtooth',
      freqStart: 1240,
      freqEnd: 210,
      duration: 0.58,
      gainPeak: 0.2,
      lowpassFreq: 2800,
    });
  }

  /**
   * Visceral Multi-Layered Horror Jumpscare Stinger (~0.92s, peak-limited via compressor):
   * - Loud sub-bass slam (95Hz -> 22Hz)
   * - Harsh distorted dual-oscillator formant-filtered monster shriek (750Hz - 3100Hz)
   * - Sharp Bodycam analog static burst
   */
  function playMonsterAttack(pos) {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const dur = 1.12;

    // 1) Loud visceral sub-bass impact slam (95Hz -> 22Hz)
    playTone({
      dest: masterGain,
      type: 'sine',
      freqStart: 95,
      freqEnd: 22,
      duration: 0.58,
      gainPeak: 0.62,
      attack: 0.004,
    });
    playTone({
      dest: masterGain,
      type: 'triangle',
      freqStart: 118,
      freqEnd: 28,
      duration: 0.42,
      gainPeak: 0.38,
      attack: 0.004,
      lowpassFreq: 190,
    });

    // 2) Harsh distorted dual-oscillator + formant-filtered monster shriek (750Hz - 3100Hz)
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortCurve;
    shaper.oversample = '2x';

    const formantA = ctx.createBiquadFilter();
    formantA.type = 'bandpass';
    formantA.frequency.setValueAtTime(1650, now);
    formantA.frequency.exponentialRampToValueAtTime(2850, now + 0.16);
    formantA.frequency.exponentialRampToValueAtTime(920, now + dur);
    formantA.Q.value = 3.2;

    const formantB = ctx.createBiquadFilter();
    formantB.type = 'bandpass';
    formantB.frequency.setValueAtTime(2950, now);
    formantB.frequency.exponentialRampToValueAtTime(1450, now + dur);
    formantB.Q.value = 4.0;

    const shriekGain = ctx.createGain();
    shriekGain.gain.setValueAtTime(0.0001, now);
    shriekGain.gain.linearRampToValueAtTime(0.46, now + 0.018);
    shriekGain.gain.setValueAtTime(0.42, now + 0.55);
    shriekGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(760, now);
    osc1.frequency.exponentialRampToValueAtTime(2950, now + 0.14);
    osc1.frequency.exponentialRampToValueAtTime(840, now + dur);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(1140, now);
    osc2.frequency.exponentialRampToValueAtTime(3100, now + 0.18);
    osc2.frequency.exponentialRampToValueAtTime(620, now + dur);

    // Rapid FM vocal rasp modulation
    const raspLfo = ctx.createOscillator();
    raspLfo.type = 'square';
    raspLfo.frequency.value = 46;
    const raspDepth = ctx.createGain();
    raspDepth.gain.value = 185;
    raspLfo.connect(raspDepth);
    raspDepth.connect(osc1.frequency);
    raspDepth.connect(osc2.frequency);

    osc1.connect(shaper);
    osc2.connect(shaper);
    shaper.connect(formantA);
    shaper.connect(formantB);
    formantA.connect(shriekGain);
    formantB.connect(shriekGain);
    shriekGain.connect(masterGain);

    osc1.onended = () => {
      try {
        osc1.disconnect();
        osc2.disconnect();
        raspLfo.disconnect();
        raspDepth.disconnect();
        shaper.disconnect();
        formantA.disconnect();
        formantB.disconnect();
        shriekGain.disconnect();
      } catch {
        // Ignore
      }
    };

    osc1.start(now);
    osc2.start(now);
    raspLfo.start(now);
    osc1.stop(now + dur + 0.02);
    osc2.stop(now + dur + 0.02);
    raspLfo.stop(now + dur + 0.02);

    // 3) Sharp Bodycam analog static burst + breath tear
    playNoiseBurst({
      dest: masterGain,
      duration: 0.88,
      gainPeak: 0.34,
      filterType: 'bandpass',
      freqStart: 2900,
      freqEnd: 780,
      q: 1.4,
      attack: 0.005,
    });
    playNoiseBurst({
      dest: masterGain,
      duration: 0.24,
      gainPeak: 0.28,
      filterType: 'highpass',
      freqStart: 4200,
      freqEnd: 2400,
      q: 0.8,
      attack: 0.003,
    });

    // Optional spatial presence echo
    if (pos) {
      const dest = makeSpatialDest(pos, 3.0, 16, 1.0, 950);
      playNoiseBurst({
        dest,
        duration: 0.45,
        gainPeak: 0.22,
        filterType: 'bandpass',
        freqStart: 1850,
        freqEnd: 520,
        q: 2.0,
        delay: 0.03,
      });
    }
  }

  // Heavy door-pounding thud during 1.0s door bash delay
  function playMonsterDoorPound(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.0, 26, 1.3, 600);
    playTone({
      dest,
      type: 'sine',
      freqStart: 112,
      freqEnd: 38,
      duration: 0.18,
      gainPeak: 0.34,
    });
    playNoiseBurst({
      dest,
      usePink: true,
      duration: 0.14,
      gainPeak: 0.24,
      filterType: 'lowpass',
      freqStart: 640,
      freqEnd: 160,
      q: 1.2,
    });
    playNoiseBurst({
      dest,
      duration: 0.08,
      gainPeak: 0.12,
      filterType: 'bandpass',
      freqStart: 1500,
      freqEnd: 820,
      q: 3.0,
      delay: 0.03,
    });
  }

  function playMonsterDoorForce(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.0, 28, 1.3, 750);
    playNoiseBurst({
      dest,
      duration: 0.22,
      gainPeak: 0.32,
      filterType: 'lowpass',
      freqStart: 950,
      freqEnd: 180,
      q: 1.2,
    });
    playTone({
      dest,
      type: 'sawtooth',
      freqStart: 130,
      freqEnd: 48,
      duration: 0.26,
      gainPeak: 0.24,
      lowpassFreq: 380,
    });
    playTone({
      dest,
      type: 'triangle',
      freqStart: 390,
      freqEnd: 240,
      duration: 0.34,
      gainPeak: 0.1,
      delay: 0.08,
    });
  }

  // --- Player & Interactive World Foley ---
  // Player footsteps reduced ~60% with soft low-mid rubber sole feel (zero loud stomping/clicking)
  function playFootstep(mode = 'walk') {
    if (!ctx || muted || paused) return;
    const isCrouch = mode === 'crouch';
    const isSprint = mode === 'sprint';
    const vol = isCrouch ? 0.01 : isSprint ? 0.044 : 0.024;
    const baseFreq = isSprint ? 310 : isCrouch ? 180 : 240;

    playNoiseBurst({
      usePink: true,
      duration: isSprint ? 0.06 : 0.048,
      gainPeak: vol,
      filterType: 'lowpass',
      freqStart: baseFreq + Math.random() * 55,
      freqEnd: 110,
      q: 0.9,
      attack: 0.012,
    });
    playTone({
      type: 'sine',
      freqStart: isSprint ? 86 : 68,
      freqEnd: 38,
      duration: 0.055,
      gainPeak: vol * 0.58,
      attack: 0.01,
    });
  }

  function playFlashlightClick(on) {
    if (!ctx || muted || paused) return;
    playTone({
      type: 'triangle',
      freqStart: on ? 1280 : 940,
      freqEnd: on ? 540 : 410,
      duration: 0.03,
      gainPeak: 0.09,
    });
    playNoiseBurst({
      duration: 0.02,
      gainPeak: 0.065,
      filterType: 'highpass',
      freqStart: 2400,
      freqEnd: 1600,
    });
  }

  function playBatteryReload() {
    if (!ctx || muted || paused) return;
    playTone({ type: 'triangle', freqStart: 520, freqEnd: 290, duration: 0.06, gainPeak: 0.08, delay: 0 });
    playTone({ type: 'sine', freqStart: 360, freqEnd: 880, duration: 0.24, gainPeak: 0.05, delay: 0.18 });
    playTone({ type: 'triangle', freqStart: 960, freqEnd: 620, duration: 0.05, gainPeak: 0.08, delay: 0.42 });
  }

  function playDoorToggle(isOpen, pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 2.2, 18, 1.5, 500);
    playNoiseBurst({
      dest,
      duration: 0.07,
      gainPeak: 0.11,
      filterType: 'bandpass',
      freqStart: 1400,
      freqEnd: 520,
      q: 2.5,
    });
    playTone({
      dest,
      type: 'triangle',
      freqStart: isOpen ? 290 : 220,
      freqEnd: isOpen ? 190 : 120,
      duration: 0.22,
      gainPeak: 0.085,
      delay: 0.04,
    });
  }

  function playDoorLockedRattle(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 2.0, 16, 1.5, 550);
    for (let i = 0; i < 3; i++) {
      playNoiseBurst({
        dest,
        duration: 0.045,
        gainPeak: 0.13,
        filterType: 'bandpass',
        freqStart: 1650 + i * 160,
        freqEnd: 720,
        q: 3.0,
        delay: i * 0.075,
      });
      playTone({
        dest,
        type: 'sawtooth',
        freqStart: 170,
        freqEnd: 110,
        duration: 0.055,
        gainPeak: 0.075,
        delay: i * 0.075,
        lowpassFreq: 520,
      });
    }
  }

  function playDoorUnlock(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 2.2, 18, 1.5, 650);
    playTone({ dest, type: 'triangle', freqStart: 1420, freqEnd: 920, duration: 0.055, gainPeak: 0.1, delay: 0 });
    playTone({ dest, type: 'triangle', freqStart: 540, freqEnd: 820, duration: 0.12, gainPeak: 0.1, delay: 0.09 });
    playDoorToggle(true, pos);
  }

  function playPickup(type = 'fuse') {
    if (!ctx || muted || paused) return;
    if (type === 'key') {
      playTone({ type: 'sine', freqStart: 1920, freqEnd: 1580, duration: 0.06, gainPeak: 0.08, delay: 0 });
      playTone({ type: 'sine', freqStart: 2380, freqEnd: 2040, duration: 0.08, gainPeak: 0.07, delay: 0.055 });
    } else if (type === 'fuel') {
      playTone({ type: 'triangle', freqStart: 210, freqEnd: 135, duration: 0.14, gainPeak: 0.12 });
      playNoiseBurst({ duration: 0.09, gainPeak: 0.075, filterType: 'bandpass', freqStart: 620, freqEnd: 280 });
    } else if (type === 'bottle') {
      playTone({ type: 'sine', freqStart: 1450, freqEnd: 1120, duration: 0.07, gainPeak: 0.075 });
    } else {
      playTone({ type: 'triangle', freqStart: 780, freqEnd: 1080, duration: 0.08, gainPeak: 0.085 });
    }
  }

  /**
   * Realistic Multi-Layered Heavy Glass Bottle Shatter:
   * - Sharp impact crack (1.5-4 kHz filtered burst)
   * - 12 staggered micro-shard tinkles over ~220ms using high-Q bandpass/highpass bursts (3-9.5 kHz)
   *   and randomized detuned crystalline pings (3400, 4900, 6300, 7900, 9200 Hz, 20-85ms decay)
   */
  function playBottleShatter(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.0, 26, 1.2, 650);

    // 1) Sharp initial impact crack (1.5-4.0 kHz)
    playNoiseBurst({
      dest,
      duration: 0.058,
      gainPeak: 0.36,
      filterType: 'bandpass',
      freqStart: 3800,
      freqEnd: 1650,
      q: 1.6,
      attack: 0.002,
    });
    playNoiseBurst({
      dest,
      duration: 0.095,
      gainPeak: 0.24,
      filterType: 'highpass',
      freqStart: 4600,
      freqEnd: 3200,
      q: 0.9,
      attack: 0.002,
    });

    // 2) 12 staggered micro-shard tinkles scattering across wet tile over ~220ms
    const shardCount = 12;
    for (let i = 0; i < shardCount; i++) {
      const delay = 0.012 + (i / shardCount) * 0.205 + Math.random() * 0.018;
      const decay = 0.022 + Math.random() * 0.062; // 22-84ms ultra-short crisp decay
      const falloff = 1 - (i / shardCount) * 0.55;

      // High-Q shard scrape/clink noise burst (3.0 - 9.5 kHz)
      const fNoise = 3200 + Math.random() * 6200;
      playNoiseBurst({
        dest,
        duration: decay,
        gainPeak: (0.11 + Math.random() * 0.08) * falloff,
        filterType: i % 3 === 0 ? 'highpass' : 'bandpass',
        freqStart: fNoise,
        freqEnd: fNoise * 0.85,
        q: 5.5 + Math.random() * 4.0,
        delay,
        attack: 0.002,
      });

      // Detuned crystalline resonant ping
      const basePing = GLASS_PING_FREQS[i % GLASS_PING_FREQS.length];
      const detuned = basePing * (0.95 + Math.random() * 0.1);
      playTone({
        dest,
        type: 'sine',
        freqStart: detuned,
        freqEnd: detuned * 0.985,
        duration: decay,
        gainPeak: (0.042 + Math.random() * 0.028) * falloff,
        delay,
        attack: 0.002,
      });
    }
  }

  function playEmpBounce(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 2.0, 18, 1.5, 260);
    // Crisp metallic canister clink (noise + short resonant ping)
    playNoiseBurst({
      dest,
      duration: 0.032,
      gainPeak: 0.1,
      filterType: 'bandpass',
      freqStart: 2800,
      freqEnd: 1400,
      q: 4.5,
      attack: 0.002,
    });
    playTone({
      dest,
      type: 'triangle',
      freqStart: 1280,
      freqEnd: 680,
      duration: 0.042,
      gainPeak: 0.06,
      attack: 0.002,
    });
  }

  /**
   * Punchy Tactical EMP Electrical Discharge:
   * - Deep sub-bass magnetic thump (115Hz -> 28Hz)
   * - Crisp crackling high-voltage electrical arcs (gated 1.2-4.8 kHz bandpass bursts + 120/240Hz jagged buzz sweep)
   * - Subtle lingering static arc tail during the slow-field lifetime
   */
  function playEmpDetonate(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.6, 28, 1.2, 1300);

    // 1) Deep sub-bass magnetic thump (115Hz -> 28Hz)
    playTone({
      dest,
      type: 'sine',
      freqStart: 115,
      freqEnd: 28,
      duration: 0.36,
      gainPeak: 0.42,
      attack: 0.004,
    });
    playTone({
      dest,
      type: 'triangle',
      freqStart: 145,
      freqEnd: 34,
      duration: 0.24,
      gainPeak: 0.22,
      attack: 0.004,
      lowpassFreq: 240,
    });

    // 2) Jagged 120Hz / 240Hz high-voltage transformer buzz with resonant sweep
    const now = ctx.currentTime;
    const buzz1 = ctx.createOscillator();
    const buzz2 = ctx.createOscillator();
    buzz1.type = 'sawtooth';
    buzz2.type = 'sawtooth';
    buzz1.frequency.setValueAtTime(120, now);
    buzz2.frequency.setValueAtTime(241.5, now);

    const sweep = ctx.createBiquadFilter();
    sweep.type = 'bandpass';
    sweep.frequency.setValueAtTime(2600, now);
    sweep.frequency.exponentialRampToValueAtTime(340, now + 0.42);
    sweep.Q.value = 3.8;

    const buzzGain = ctx.createGain();
    buzzGain.gain.setValueAtTime(0.0001, now);
    buzzGain.gain.linearRampToValueAtTime(0.24, now + 0.01);
    buzzGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

    buzz1.connect(sweep);
    buzz2.connect(sweep);
    sweep.connect(buzzGain);
    buzzGain.connect(dest);
    buzz1.onended = () => {
      try {
        buzz1.disconnect();
        buzz2.disconnect();
        sweep.disconnect();
        buzzGain.disconnect();
      } catch {
        // Ignore
      }
    };
    buzz1.start(now);
    buzz2.start(now);
    buzz1.stop(now + 0.46);
    buzz2.stop(now + 0.46);

    // 3) Rapidly gated high-voltage electrical arc crackles (1.2 - 4.8 kHz)
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.052 + Math.random() * 0.018;
      const fHi = 2400 + Math.random() * 2400;
      const fLo = 1200 + Math.random() * 900;
      playNoiseBurst({
        dest,
        duration: 0.038 + Math.random() * 0.032,
        gainPeak: (0.28 - i * 0.032),
        filterType: 'bandpass',
        freqStart: fHi,
        freqEnd: fLo,
        q: 3.4 + Math.random() * 2.2,
        delay,
        attack: 0.002,
      });
    }

    // 4) Subtle crackling static tail across slow-field duration (~5.2s)
    const fieldPos = pos ? { x: pos.x, y: pos.y ?? 0.2, z: pos.z } : null;
    const crackleOffsetsMs = [550, 1250, 2100, 3050, 4150, 5000];
    for (let i = 0; i < crackleOffsetsMs.length; i++) {
      const fade = 1 - i / (crackleOffsetsMs.length + 1);
      scheduleTimeout(() => {
        if (!ctx || muted || paused) return;
        const tailDest = makeSpatialDest(fieldPos, 2.2, 16, 1.5, 220);
        playNoiseBurst({
          dest: tailDest,
          duration: 0.045 + Math.random() * 0.03,
          gainPeak: 0.068 * fade,
          filterType: 'bandpass',
          freqStart: 2600 + Math.random() * 1900,
          freqEnd: 1300,
          q: 4.2,
          attack: 0.002,
        });
      }, crackleOffsetsMs[i]);
    }
  }

  function playFuelPourTick() {
    if (!ctx || muted || paused) return;
    const f = 220 + Math.random() * 90;
    playTone({ type: 'sine', freqStart: f, freqEnd: f * 1.48, duration: 0.095, gainPeak: 0.07 });
    playNoiseBurst({ duration: 0.08, gainPeak: 0.038, filterType: 'bandpass', freqStart: 780, freqEnd: 420 });
  }

  function playFuseInstall(slotIdx = 1) {
    if (!ctx || muted || paused) return;
    playNoiseBurst({ duration: 0.06, gainPeak: 0.13, filterType: 'lowpass', freqStart: 1100, freqEnd: 320 });
    playTone({ type: 'triangle', freqStart: 420 + slotIdx * 90, freqEnd: 620 + slotIdx * 90, duration: 0.11, gainPeak: 0.1, delay: 0.03 });
  }

  function playGeneratorStart(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 4.0, 32, 1.15, 1600);
    for (let i = 0; i < 3; i++) {
      playTone({ dest, type: 'sawtooth', freqStart: 58 + i * 8, freqEnd: 46, duration: 0.12, gainPeak: 0.17, delay: i * 0.14, lowpassFreq: 320 });
    }
    playTone({ dest, type: 'sawtooth', freqStart: 48, freqEnd: 94, duration: 0.85, gainPeak: 0.25, delay: 0.42, lowpassFreq: 420 });
    playNoiseBurst({
      dest,
      duration: 0.85,
      gainPeak: 0.2,
      filterType: 'lowpass',
      freqStart: 340,
      freqEnd: 780,
      delay: 0.42,
    });
  }

  function playElevatorCall(pos) {
    if (!ctx || muted || paused) return;
    const dest = makeSpatialDest(pos, 3.0, 24, 1.3, 1400);
    playTone({ dest, type: 'sine', freqStart: 880, freqEnd: 880, duration: 0.14, gainPeak: 0.11, delay: 0 });
    playTone({ dest, type: 'sine', freqStart: 1175, freqEnd: 1175, duration: 0.22, gainPeak: 0.1, delay: 0.14 });
    playNoiseBurst({
      dest,
      duration: 0.9,
      gainPeak: 0.15,
      filterType: 'lowpass',
      freqStart: 420,
      freqEnd: 190,
      delay: 0.26,
    });
  }

  function playEscapeChime() {
    if (!ctx || muted) return;
    playNoiseBurst({ duration: 0.85, gainPeak: 0.13, filterType: 'lowpass', freqStart: 360, freqEnd: 140 });
    playTone({ type: 'sine', freqStart: 523.25, freqEnd: 523.25, duration: 0.55, gainPeak: 0.08, delay: 0.18 });
    playTone({ type: 'sine', freqStart: 659.25, freqEnd: 659.25, duration: 0.65, gainPeak: 0.075, delay: 0.34 });
    playTone({ type: 'sine', freqStart: 783.99, freqEnd: 783.99, duration: 0.9, gainPeak: 0.07, delay: 0.5 });
  }

  function playSlotSwitch() {
    if (!ctx || muted || paused) return;
    playTone({ type: 'sine', freqStart: 620, freqEnd: 660, duration: 0.024, gainPeak: 0.028 });
  }

  function playDenied() {
    if (!ctx || muted || paused) return;
    playTone({ type: 'sawtooth', freqStart: 185, freqEnd: 125, duration: 0.085, gainPeak: 0.07, lowpassFreq: 480 });
  }

  function playChargerTick(pct) {
    if (!ctx || muted || paused) return;
    playTone({ type: 'sine', freqStart: 460 + pct * 3.0, freqEnd: 520 + pct * 3.2, duration: 0.04, gainPeak: 0.028 });
  }

  // Soft tactical comms radio blip on `G` ping
  function playPingBlip(pos = null) {
    if (!ctx || muted || paused) return;
    const dest = pos ? makeSpatialDest(pos, 3.5, 32, 1.0, 420) : masterGain;
    playTone({ dest, type: 'sine', freqStart: 1480, freqEnd: 1760, duration: 0.055, gainPeak: 0.075, delay: 0 });
    playTone({ dest, type: 'sine', freqStart: 1980, freqEnd: 1980, duration: 0.065, gainPeak: 0.055, delay: 0.065 });
  }

  // Visceral blunt impact when knocked DOWNED in Duo Co-op (non-fatal while partner lives)
  function playDownedHit() {
    if (!ctx || muted) return;
    playTone({ dest: masterGain, type: 'sine', freqStart: 92, freqEnd: 26, duration: 0.34, gainPeak: 0.48, attack: 0.004 });
    playNoiseBurst({ dest: masterGain, duration: 0.26, gainPeak: 0.26, filterType: 'bandpass', freqStart: 1900, freqEnd: 460, q: 1.5 });
  }

  // Warm confirmation chirp when teammate revive finishes
  function playReviveComplete() {
    if (!ctx || muted || paused) return;
    playTone({ type: 'triangle', freqStart: 520, freqEnd: 780, duration: 0.11, gainPeak: 0.09, delay: 0 });
    playTone({ type: 'sine', freqStart: 880, freqEnd: 1175, duration: 0.16, gainPeak: 0.085, delay: 0.1 });
  }

  function reset() {
    clearScheduledTimeouts();
    powerRestored = false;
    heartbeatTimer = 0;
    heartbeatVisualPulse = 0;
    lastHeartbeatBpm = 0;
    lastHeartbeatPeak = 0;
    if (ctx) {
      const now = ctx.currentTime;
      if (ballastGain) ballastGain.gain.setTargetAtTime(0.0001, now, 0.08);
      if (generatorGain) generatorGain.gain.setTargetAtTime(0.0001, now, 0.08);
      if (dreadGain) dreadGain.gain.setTargetAtTime(0.0001, now, 0.08);
      if (deadAirGain) deadAirGain.gain.setTargetAtTime(0.0001, now, 0.05);
      if (ambientGain) ambientGain.gain.setTargetAtTime(0.22, now, 0.1);
    }
  }

  return {
    unlock,
    toggleMute,
    setMuted,
    isMuted: () => muted,
    getHeartbeatStats: () => ({
      bpm: lastHeartbeatBpm,
      peakGain: Number(lastHeartbeatPeak.toFixed(2)),
      visualPulse: Number(heartbeatVisualPulse.toFixed(3)),
    }),
    onMuteChange: (fn) => {
      muteListeners.add(fn);
      return () => muteListeners.delete(fn);
    },
    setPaused,
    setDeadAirStatic,
    setPowerRestored,
    updateListener,
    update,
    reset,
    playMonsterStep,
    playMonsterDetect,
    playMonsterEmpStun,
    playMonsterAttack,
    playMonsterDoorPound,
    playMonsterDoorForce,
    playFootstep,
    playFlashlightClick,
    playBatteryReload,
    playDoorToggle,
    playDoorLockedRattle,
    playDoorUnlock,
    playPickup,
    playBottleShatter,
    playEmpBounce,
    playEmpDetonate,
    playFuelPourTick,
    playFuseInstall,
    playGeneratorStart,
    playElevatorCall,
    playEscapeChime,
    playSlotSwitch,
    playDenied,
    playChargerTick,
    playPingBlip,
    playDownedHit,
    playReviveComplete,
  };
}
