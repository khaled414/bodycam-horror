import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Custom GLSL Chest-Mounted Tactical Bodycam Optics Shader (operates in linear HDR before OutputPass)
 * - Gentle barrel/fisheye distortion with automatic edge scale compensation (zero black corner gaps)
 * - Edge-only radial chromatic aberration (center stays razor-sharp)
 * - Animated analog CMOS film grain + ultra-subtle sensor scanline micro-texture
 * - Soft elliptical vignette preserving midtone & shadow readability
 * - Clinical desaturated cold Bodycam color grading
 * - Dynamic Phase 3 hooks: uGlitch (0..1) and uDamageFlash (0..1)
 */
const BodycamShader = {
  name: 'BodycamShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uDistortion: { value: 0.075 },
    uAberration: { value: 0.0022 },
    uGrain: { value: 0.028 },
    uVignette: { value: 0.34 },
    uGlitch: { value: 0.0 },
    uDamageFlash: { value: 0.0 },
    uStrobeWhite: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uDistortion;
    uniform float uAberration;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uGlitch;
    uniform float uDamageFlash;
    uniform float uStrobeWhite;

    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec2 barrelDistort(vec2 uv, float k) {
      vec2 p = uv * 2.0 - 1.0;
      float r2 = dot(p, p);
      // Scale slightly inward so curved corners always stay within [0, 1]
      float edgeScale = 1.0 / (1.0 + k * 0.85);
      p *= (1.0 + k * r2) * edgeScale;
      return p * 0.5 + 0.5;
    }

    void main() {
      vec2 uv = barrelDistort(vUv, uDistortion);

      // Phase 3 digital interference / horizontal tear bands driven by uGlitch (0 by default)
      if (uGlitch > 0.001) {
        float bandY = floor(uv.y * 42.0);
        float bandHash = hash12(vec2(bandY, floor(uTime * 24.0)));
        if (bandHash > 1.0 - uGlitch * 0.42) {
          float shift = (hash12(vec2(bandY * 1.7, floor(uTime * 30.0))) - 0.5) * 0.08 * uGlitch;
          uv.x = clamp(uv.x + shift, 0.001, 0.999);
        }
      }

      vec2 centered = uv - 0.5;
      float r2 = dot(centered, centered);

      // Edge-only radial chromatic aberration (center crosshair remains sharp)
      float caStrength = (uAberration + uGlitch * 0.012) * smoothstep(0.03, 0.46, r2);
      vec2 caOffset = centered * caStrength * 2.4;

      float r = texture2D(tDiffuse, clamp(uv + caOffset, 0.001, 0.999)).r;
      float g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
      float b = texture2D(tDiffuse, clamp(uv - caOffset, 0.001, 0.999)).b;
      vec3 col = vec3(r, g, b);

      // Cold desaturated clinical Bodycam grading (linear space — preserves shadow detail)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 0.84); // subtle 16% desaturation
      // Subtle cool steel-cyan tint in shadows/midtones without washing highlights
      col *= vec3(0.955, 0.995, 1.03);

      // Ultra-subtle sensor horizontal scanlines
      float scan = sin(vUv.y * uResolution.y * 1.05 + uTime * 1.8) * 0.5 + 0.5;
      col *= 1.0 - (0.014 + uGlitch * 0.05) * (1.0 - scan);

      // Animated fine CMOS analog film grain (slightly stronger in dark shadow regions)
      float noise = hash12(floor(gl_FragCoord.xy) + fract(uTime * 47.13) * 193.7) - 0.5;
      float shadowWeight = mix(1.0, 0.35, clamp(luma * 2.2, 0.0, 1.0));
      float grainAmp = (uGrain * 0.42 + uGlitch * 0.14) * shadowWeight;
      col = max(vec3(0.0), col + noise * grainAmp);

      // Soft elliptical corner vignette (does NOT crush midtones or dark corridor navigation)
      vec2 vigVec = (vUv - 0.5) * vec2(1.08, 1.16);
      float vigDist = dot(vigVec, vigVec);
      float vig = 1.0 - smoothstep(0.18, 0.88, vigDist) * uVignette;
      col *= vig;

      // Phase 3/4 damage crimson edge pulse + jumpscare sensor strobe (0 by default)
      if (uDamageFlash > 0.001) {
        float edgeMask = smoothstep(0.12, 0.72, vigDist);
        vec3 bloodTint = vec3(0.55, 0.03, 0.025);
        col = mix(col, col + bloodTint * (0.45 + edgeMask * 1.1), clamp(uDamageFlash, 0.0, 1.0) * 0.65);
      }
      if (uStrobeWhite > 0.001) {
        col += vec3(0.85, 0.78, 0.74) * clamp(uStrobeWhite, 0.0, 0.65);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Builds the Phase 2 HDR Bodycam post-processing pipeline:
 * RenderPass (world) -> RenderPass (depth-cleared viewmodels) -> UnrealBloomPass -> BodycamShaderPass -> OutputPass
 */
export function createBodycamPostFX({ renderer, scene, camera, viewmodelScene, viewmodelCamera }) {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  const width = Math.max(1, Math.floor(window.innerWidth * pixelRatio));
  const height = Math.max(1, Math.floor(window.innerHeight * pixelRatio));

  // HalfFloatType render target preserves HDR emissive highlights cleanly for restrained bloom
  const renderTarget = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    samples: renderer.capabilities.isWebGL2 ? 2 : 0,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);

  // 1) Main 3D world scene
  const worldPass = new RenderPass(scene, camera);
  composer.addPass(worldPass);

  // 2) Depth-cleared 3D viewmodel pass (flashlight + left-hand prop receive identical Bodycam optics & zero wall clipping)
  let viewmodelPass = null;
  if (viewmodelScene && viewmodelCamera) {
    viewmodelPass = new RenderPass(viewmodelScene, viewmodelCamera);
    viewmodelPass.clear = false;
    viewmodelPass.clearDepth = true;
    composer.addPass(viewmodelPass);
  }

  // 3) Restrained HDR bloom (only true emissive LEDs, tubes, CRT, EMP flashes, and tight puddle glints bloom)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.24, // modest strength
    0.26, // tight radius
    1.02  // high HDR threshold — prevents wall haze & POWER: ON white wash
  );
  composer.addPass(bloomPass);

  // 4) Custom Bodycam optical lens & CMOS sensor shader
  const bodycamPass = new ShaderPass(BodycamShader);
  bodycamPass.uniforms.uResolution.value.set(width, height);
  composer.addPass(bodycamPass);

  // 5) Single final ACESFilmicToneMapping + linear-to-sRGB OutputPass (zero double tone-mapping)
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  function setSize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    bodycamPass.uniforms.uResolution.value.set(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)));
  }

  function render(elapsed) {
    bodycamPass.uniforms.uTime.value = elapsed;
    composer.render();
  }

  function setGlitch(amount) {
    const g = Math.max(0, Math.min(1, amount));
    bodycamPass.uniforms.uGlitch.value = g;
    // Subtle extra chromatic aberration & sensor grain surge during monster proximity/interference
    bodycamPass.uniforms.uAberration.value = 0.0022 + g * 0.0065;
    bodycamPass.uniforms.uGrain.value = 0.028 + g * 0.065;
  }

  function setDamageFlash(amount) {
    bodycamPass.uniforms.uDamageFlash.value = Math.max(0, Math.min(1, amount));
  }

  function setHeartbeatPulse(amount) {
    const p = Math.max(0, Math.min(1, amount));
    // Light touch: subtle +0.055 vignette breathe synced to each LUB beat (never obscures corridors)
    bodycamPass.uniforms.uVignette.value = 0.34 + p * 0.055;
  }

  function setStrobeWhite(amount) {
    bodycamPass.uniforms.uStrobeWhite.value = Math.max(0, Math.min(0.65, amount));
  }

  function reset() {
    setGlitch(0);
    setDamageFlash(0);
    setStrobeWhite(0);
    setHeartbeatPulse(0);
    setPowerMode(false);
  }

  function setPowerMode(isPowered) {
    // Keep bloom crisp and controlled when all ceiling fluorescent tubes power ON
    bloomPass.threshold = isPowered ? 1.08 : 1.02;
    bloomPass.strength = isPowered ? 0.21 : 0.24;
  }

  function dispose() {
    bloomPass.dispose();
    renderTarget.dispose();
    composer.dispose();
  }

  return {
    composer,
    bloomPass,
    bodycamPass,
    uniforms: bodycamPass.uniforms,
    setSize,
    render,
    setGlitch,
    setDamageFlash,
    setStrobeWhite,
    setHeartbeatPulse,
    setPowerMode,
    reset,
    dispose,
  };
}
