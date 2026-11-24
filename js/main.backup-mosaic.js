/* ============================================================
   VENUS — 红白双色调 + 屏幕空间单色马赛克
   模型材质里注入 duotone；马赛克走全屏 post pass。
   ============================================================ */

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';

const stage = document.querySelector('#stage');
const canvas = document.querySelector('#view');
const loaderEl = document.querySelector('#loader');
const progressLabel = document.querySelector('#progressLabel');

/* ---------------- 渲染器 ---------------- */
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping || THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.33;
renderer.setClearAlpha(0);

const scene = new THREE.Scene();

let camera = null;
let mixer = null;
let action = null;
let clip = null;

/* ---------------- 灯光 ---------------- */
const key = new THREE.DirectionalLight(0xffffff, 2.45);
const fill = new THREE.DirectionalLight(0xe8efff, 1.05);
const rim = new THREE.DirectionalLight(0xffd6c0, 0.9);
const back = new THREE.DirectionalLight(0xfff2e6, 1.3);
const amb = new THREE.HemisphereLight(0xfff4ef, 0x5a1a12, 1.15);
scene.add(key, fill, rim, back, amb);
scene.add(key.target, fill.target, rim.target, back.target);

/* ---------------- 离屏 RT + 后处理 ---------------- */
const rt = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  depthBuffer: true,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
});

const postMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: rt.texture },
    uRes: { value: new THREE.Vector2(1, 1) },
    uCells: { value: 9.0 },
    uInk: { value: new THREE.Color(0.86, 0.10, 0.06) },
    uPaper: { value: new THREE.Color(0.99, 0.90, 0.86) },
    uScroll: { value: 0 },
    uCut: { value: 0.92 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uCells, uScroll, uCut;
    uniform vec3 uInk, uPaper;
    varying vec2 vUv;

    float h21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1,0)), f.x),
                 mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y);
    }
    float fbm(vec2 p) {
      float s = 0.0, amp = 0.5;
      for (int i = 0; i < 4; i++) { s += amp * vnoise(p); p *= 2.03; amp *= 0.5; }
      return s;
    }

    void main() {
      vec2 uv = vUv;
      float sy = 1.0 - vUv.y;                       // 0 = 屏幕顶

      // ── 细格探针：测到右轮廓的距离，决定 LOD ──
      vec2 gF = max(floor(uRes / uCells), vec2(1.0));
      vec2 iF = floor(uv * gF);
      vec2 uvF = (iF + 0.5) / gF;
      float dE = 0.0;
      for (int i = 1; i <= 34; i++) {
        dE += texture2D(tDiffuse, uvF + vec2(float(i) * uCells / uRes.x, 0.0)).a;
      }
      dE /= 34.0;

      float lvl = 0.0;
      if (dE < 0.52) lvl = 1.0;
      if (dE < 0.20) lvl = 2.0;
      if (sy < 0.36) lvl = 0.0;                     // 头部一律最细格

      vec2 gCount = max(floor(uRes / (uCells * pow(3.0, lvl))), vec2(1.0));
      vec2 cellIdx = floor(uv * gCount);
      vec2 cellUv = (cellIdx + 0.5) / gCount;

      vec4 srcHard = texture2D(tDiffuse, uv);
      vec4 srcCell = texture2D(tDiffuse, cellUv);
      float aRef = texture2D(tDiffuse, uvF).a;

      // 边缘格向内退 2 格取色，避免采到红底
      vec4 srcInner = texture2D(tDiffuse, cellUv - vec2(uCells * 2.0 / uRes.x, 0.0));
      vec4 srcPick = srcCell.a > 0.25 ? srcCell : srcInner;

      // ── 单色马赛克：亮度量化到 5 档 ──
      float lum = dot(srcPick.rgb, vec3(0.2126, 0.7152, 0.0722));
      float tone = floor(clamp((lum - 0.22) * 1.9, 0.0, 1.0) * 4.0 + 0.5) / 4.0;
      vec3 dotCol = mix(uInk, uPaper, tone);

      // ── 覆盖：阈值 + 噪声 + 逐格碎化 ──
      float baseX = mix(0.685, 0.53, smoothstep(0.06, 0.50, sy)) + (0.92 - uCut) * 0.30;

      vec2 np = cellUv * vec2(3.0, 11.0) + vec2(0.0, uScroll);
      vec2 warp = vec2(fbm(np * 0.5 + 5.1), fbm(np * 0.5 + 11.7)) - 0.5;
      float wobAmp = mix(0.085, 0.19, smoothstep(0.10, 0.40, sy));
      float wob = (fbm(np + warp * 1.2) - 0.5) * wobAmp * 2.0;

      float fineA = h21(cellIdx * 1.73 + 3.1);
      float fineB = h21(floor(cellIdx * 0.5) + 7.7);
      float thr = baseX + wob + (fineA - 0.5) * 0.085 + (fineB - 0.5) * 0.055;

      float main_ = step(thr, uv.x);
      float sp = h21(floor(cellIdx * 0.5) + 19.3);
      float scatter = step(0.93, sp) * step(thr - 0.07, uv.x) * step(uv.x, thr);

      float cover = smoothstep(0.04, 0.42, aRef);
      float mask = cover * clamp(main_ + scatter, 0.0, 1.0);
      mask = step(0.5, mask);

      gl_FragColor = vec4(mix(srcHard.rgb, dotCol, mask), mix(srcHard.a, 1.0, mask));
    }
  `,
  transparent: true,
  depthTest: false,
  depthWrite: false,
});

const quadScene = new THREE.Scene();
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
quad.frustumCulled = false;
quadScene.add(quad);

/* ---------------- 尺寸 ---------------- */
const HFOV = (2 * Math.atan(36 / 2 / 100)) * 180 / Math.PI;   // 20.41°

function resize() {
  const r = stage.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));

  renderer.setSize(w, h, false);

  const dpr = renderer.getPixelRatio();
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  rt.setSize(bw, bh);
  postMat.uniforms.uRes.value.set(bw, bh);

  if (camera) {
    camera.aspect = w / h;
    const ZOOM = w / h < 1.1 ? 0.62 : 0.52;
    camera.fov = 2 * Math.atan(Math.tan((HFOV * Math.PI / 180) / 2) / camera.aspect) * 180 / Math.PI * ZOOM;
    camera.updateProjectionMatrix();
  }
}

resize();
addEventListener('resize', resize, { passive: true });

/* ---------------- 双色调注入 ---------------- */
function applyDuotone(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
      {
        float L = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float t = smoothstep(0.015, 0.54, L);
        vec3 cDark = vec3(0.235, 0.045, 0.033);
        vec3 cMid  = vec3(0.930, 0.330, 0.250);
        vec3 cLite = vec3(0.975, 0.895, 0.865);
        vec3 duo = t < 0.5
          ? mix(cDark, cMid, t * 2.0)
          : mix(cMid, cLite, (t - 0.5) * 2.0);
        gl_FragColor.rgb = duo;
      }`
    );
  };
  mat.needsUpdate = true;
}

/* ---------------- 加载 ---------------- */
const gltfLoader = new GLTFLoader();
let ready = false;

gltfLoader.load(
  './dist/venus.glb',
  (gltf) => {
    scene.add(gltf.scene);

    gltf.scene.traverse((o) => {
      if (o.isCamera && !camera) camera = o;
    });
    if (!camera) {
      camera = new THREE.PerspectiveCamera(20.41, 0.8, 0.1, 1000);
      camera.position.set(-1.36, 6.03, 5.19);
      camera.lookAt(0, 2.2, 0);
      scene.add(camera);
    }

    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        m.vertexColors = false;
        if ('specularIntensity' in m) m.specularIntensity = 0.3;
        if ('roughness' in m) m.roughness = Math.max(0.6, m.roughness ?? 0.6);
        m.metalness = 0;
        m.envMapIntensity = 0.5;
        applyDuotone(m);
        m.needsUpdate = true;
      }
    });

    const box = new THREE.Box3().setFromObject(gltf.scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const s = Math.max(size.x, size.y, size.z) || 2.4;

    const aim = (light, off) => {
      light.target.position.copy(center);
      light.position.copy(center).add(new THREE.Vector3(...off).multiplyScalar(s));
    };
    aim(key, [0.9, 1.15, 0.85]);
    aim(fill, [-1.2, 0.25, 0.6]);
    aim(rim, [-0.7, 0.5, -1.3]);
    aim(back, [0.15, 1.1, -1.5]);

    if (gltf.animations && gltf.animations.length) {
      clip = gltf.animations[0];
      mixer = new THREE.AnimationMixer(gltf.scene);
      action = mixer.clipAction(clip);
      action.play();
      action.paused = true;
      action.time = 0;
      mixer.update(0);
    }

    resize();
    ready = true;
    document.body.classList.add('ready');
    if (loaderEl) loaderEl.textContent = 'SCAN 2.8M → 90K';
    window.__venus = { THREE, scene, camera, mixer, action, clip, renderer, postMat, rt, center, size };
  },
  (ev) => {
    if (loaderEl && ev.total) loaderEl.textContent = `Loading ${Math.round((ev.loaded / ev.total) * 100)}%`;
  },
  (err) => {
    console.error(err);
    if (loaderEl) loaderEl.textContent = 'Model failed — check dist/venus.glb';
  }
);

/* ---------------- 滚动 ---------------- */
let target = 0;
let current = 0;

function readScroll() {
  const max = document.documentElement.scrollHeight - innerHeight;
  target = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
}
addEventListener('scroll', readScroll, { passive: true });
readScroll();

/* ---------------- 主循环 ---------------- */
let last = performance.now();
let lastPct = -1;

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  current += (target - current) * (1 - Math.exp(-dt * 5.2));
  if (Math.abs(target - current) < 0.0004) current = target;

  if (ready) {
    if (action && clip) {
      action.time = current * clip.duration;
      mixer.update(0);
    }

    // 噪声场漂移 + 覆盖收窄
    postMat.uniforms.uScroll.value = current * 2.6;
    postMat.uniforms.uCut.value = 0.92 - current * 0.44;

    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(quadScene, quadCam);
  }

  const pct = Math.round(current * 100);
  if (pct !== lastPct && progressLabel) {
    progressLabel.textContent = String(pct).padStart(2, '0');
    lastPct = pct;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'PageDown') scrollBy({ top: innerHeight * 0.9, behavior: 'smooth' });
  else if (e.key === 'ArrowUp' || e.key === 'PageUp') scrollBy({ top: -innerHeight * 0.9, behavior: 'smooth' });
});
