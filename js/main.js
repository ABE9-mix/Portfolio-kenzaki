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
/* 'mosaic' = 原来的马赛克；'halftone' = 同色红半调；'none' = 不做效果 */
let EFFECT = 'halftone';

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  alpha: true,
  powerPreference: 'high-performance',
});
// 全屏半调 pass 是逐片元着色，2x 高分屏等于 5.2M 片元/帧。
// 网点本身就看不出 2x 的锐度，压到 1.5x 能把片元量砍掉约 44%。
const MAX_DPR = 1.5;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, MAX_DPR));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping || THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.33;
renderer.setClearAlpha(0);

const scene = new THREE.Scene();

let camera = null;      // glTF 里带动画的相机（只读，不回写）
let renderCam = null;   // 实际渲染用，每帧从 camera 取姿态再叠加视差
const pivot = new THREE.Vector3();   // 视差旋转的原点（模型中心）

/* ── 鼠标视差 ──
   相机被 glTF 动画每帧重置，所以偏移必须叠加在动画之后，不能直接改初始值。 */
const REDUCE_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE_POINTER = matchMedia('(hover: hover) and (pointer: fine)').matches;
const COARSE = matchMedia('(hover: none) and (pointer: coarse)').matches || navigator.maxTouchPoints > 0;

const parallax = {
  // 桌面：鼠标；触屏：重力感应
  mode: FINE_POINTER ? 'pointer' : (COARSE && !REDUCE_MOTION ? 'tilt' : 'off'),
  enabled: FINE_POINTER && !REDUCE_MOTION,
  tgt: new THREE.Vector2(0, 0),   // 目标：归一化 -1..1
  cur: new THREE.Vector2(0, 0),   // 当前：阻尼后的值
  // 旋转幅度（弧度）。绕模型中心转，不会出画。
  ampRot: 0.131,        // 约 7.5°
  yawBias: -0.10,       // 整体偏置（弧度 ≈ -5.7°）
  biasScale: 1,         // 倾斜模式下半量偏置，避免模型整体跑偏
  _px: 9, _py: 9,       // 上次写入 CSS 的视差值（哨兵值，保证首帧必写）
  tilt: { base: null, samples: [], ready: false, range: 22 },
};
const _pq = new THREE.Quaternion();
const _pe = new THREE.Euler();
const _pv = new THREE.Vector3();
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

/* ── 半调层：同色红 alpha 渐变，叠在画面上 ── */
const hMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: rt.texture },
    uRes: { value: new THREE.Vector2(1, 1) },
    uCell: { value: 6.5 },
    uAngle: { value: 0.30 },
    uMaskA: { value: 0.12 },
    uMaskB: { value: 0.88 },
    uStrength: { value: 0.70 },
    uRed: { value: new THREE.Color('#e5352b') },
    uDeep: { value: new THREE.Color('#7d110b') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uCell, uAngle, uMaskA, uMaskB, uStrength;
    uniform vec3 uRed, uDeep;
    varying vec2 vUv;

    void main(){
      vec4 src = texture2D(tDiffuse, vUv);

      // 网角
      float ca = cos(uAngle), sa = sin(uAngle);
      mat2 R  = mat2(ca, -sa, sa, ca);
      mat2 Ri = mat2(ca,  sa, -sa, ca);

      vec2 p      = R * (vUv * uRes);
      vec2 cellId = floor(p / uCell);
      vec2 ctr    = (cellId + 0.5) * uCell;
      float dist  = length(p - ctr);

      // 格心取亮度
      vec2 suv = (Ri * ctr) / uRes;
      vec3 sc  = texture2D(tDiffuse, clamp(suv, vec2(0.0), vec2(1.0))).rgb;
      float lum = dot(sc, vec3(0.2126, 0.7152, 0.0722));

      // 点径 ∝ sqrt(亮度)
      float r = sqrt(clamp(lum, 0.0, 1.0)) * uCell * 0.78;
      float aa = 0.7;
      float dotA = 1.0 - smoothstep(r - aa, r + aa, dist);   // 1 = 点在墨里

      // 从下到上渐隐：底部最强，顶部淡出；底部 48% 再额外加权，
      // 让 VENUS 大标题那一带网感明显更重
      float gy = 1.0 - vUv.y;                                  // 0 = 顶部，1 = 底部
      float gBase = 1.0 - smoothstep(uMaskA, uMaskB, vUv.y);
      float gBottom = smoothstep(0.52, 1.0, gy);
      float g = clamp(gBase * (1.0 + 1.5 * gBottom), 0.0, 1.0);

      // 同色红：暗部用深红，亮部用主红；alpha 由网点 × 渐变决定
      // 背景（透明像素）当成页面红一起铺网点，不再扣模型轮廓
      vec3 base = mix(uRed, src.rgb, step(0.01, src.a));
      float lumB = dot(base, vec3(0.2126, 0.7152, 0.0722));
      float rB = sqrt(clamp(lumB, 0.0, 1.0)) * uCell * 0.78;
      float dotB = 1.0 - smoothstep(rB - aa, rB + aa, dist);

      vec3 ink = mix(uDeep, uRed, smoothstep(0.15, 0.75, lumB));
      float a = dotB * g * uStrength;

      gl_FragColor = vec4(mix(base, ink, a), 1.0);   // 不透明：网点铺满整个画布
    }
  `,
  depthTest: false,
  depthWrite: false,
});
const hScene = new THREE.Scene();
hScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), hMat));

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
  hMat.uniforms.uRes.value.set(bw, bh);

  const cam = renderCam || camera;
  if (cam) {
    // 画布满屏后，若继续锁"水平 fov"，宽高比一变模型就会被推近得很大。
    // 改为按"虚拟舞台框"算一次垂直 fov 并固定下来：画布变宽只多露出两侧背景，
    // 模型在画面里的高度始终保持一致。
    const portrait = h > w && w < 760;
    // 竖屏用接近视口的比例算 fov（原来的 0.53w 会让 fov 到 45°，模型又小又低）
    const stW = portrait ? w * 0.92 : Math.min(w * 0.53, h * 0.80);
    const stH = h;
    const stAspect = stW / stH;
    const ZOOM = stAspect < 1.1 ? 0.62 : 0.52;
    cam.aspect = w / h;
    cam.fov = 2 * Math.atan(Math.tan((HFOV * Math.PI / 180) / 2) / stAspect) * 180 / Math.PI * ZOOM;
    // 竖屏把取景框整体下移 → 雕像在画面里往上抬，避开下方文案
    if (portrait) cam.setViewOffset(w, h, 0, h * 0.14, w, h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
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
        vec3 cMid  = vec3(0.945, 0.360, 0.290);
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

    // 渲染相机：投影参数自己管，姿态每帧从 glTF 相机取
    renderCam = new THREE.PerspectiveCamera(30, 1, camera.near, camera.far);
    renderCam.aspect = innerWidth / innerHeight;
    pivot.copy(center);

    resize();
    ready = true;
  markDirty();
    document.body.classList.add('ready');
    if (loaderEl) loaderEl.textContent = 'SCAN 2.8M → 90K';
    window.__venus = { THREE, scene, camera, mixer, action, clip, renderer, postMat, rt, center, size };
    window.__h = hMat.uniforms;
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

/* ── 桌面：鼠标位置 ── */
if (parallax.mode === 'pointer') {
  addEventListener('pointermove', (e) => {
    markDirty();
    parallax.tgt.set(
      (e.clientX / innerWidth) * 2 - 1,
      -((e.clientY / innerHeight) * 2 - 1)
    );
  }, { passive: true });

  addEventListener('pointerleave', () => parallax.tgt.set(0, 0));
  addEventListener('blur', () => parallax.tgt.set(0, 0));
}

/* ── 触屏：重力感应 ──
   手机横竖屏会互换轴；并且要以"手持时的初始姿态"为基准，
   否则每个人拿手机的姿势不同，开机就偏到一边。 */
const clamp1 = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);

function screenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  return window.orientation || 0;
}

function onOrientation(e) {
  if (e.beta == null && e.gamma == null) return;
  const beta = e.beta || 0;
  const gamma = e.gamma || 0;

  // 前 6 帧取均值当基准
  if (!parallax.tilt.ready) {
    parallax.tilt.samples.push([beta, gamma]);
    if (parallax.tilt.samples.length >= 6) {
      const n = parallax.tilt.samples.length;
      parallax.tilt.base = [
        parallax.tilt.samples.reduce((s2, x) => s2 + x[0], 0) / n,
        parallax.tilt.samples.reduce((s2, x) => s2 + x[1], 0) / n,
      ];
      parallax.tilt.ready = true;
      parallax.tilt.samples.length = 0;
    }
    return;
  }

  let dB = beta - parallax.tilt.base[0];
  let dG = gamma - parallax.tilt.base[1];

  const a = screenAngle();
  if (a === 90) { const t = dB; dB = -dG; dG = t; }
  else if (a === -90 || a === 270) { const t = dB; dB = dG; dG = -t; }

  const R = parallax.tilt.range;
  parallax.tgt.set(clamp1(dG / R), clamp1(-dB / R));
}

/* 只有 iOS/iPadOS 需要 requestPermission；部分 Chromium 也暴露了这个函数名，
   按 UA 判断，否则安卓会被误判成"需要授权"而永远不启用 */
function isIOS() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;   // iPadOS 13+
}

async function startTilt() {
  try {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return false;
    if (isIOS() && typeof DOE.requestPermission === 'function') {
      const res = await DOE.requestPermission();
      if (res !== 'granted') return false;
    }
  } catch (_) {
    return false;
  }
  addEventListener('deviceorientation', onOrientation, { passive: true });
  parallax.mode = 'tilt';
  parallax.enabled = true;
  parallax.biasScale = 0.42;      // 倾斜模式偏置减半
  parallax.tilt.ready = false;    // 重新采基准
  parallax.tilt.samples.length = 0;
  const btn = document.querySelector('#tiltBtn');
  if (btn) btn.hidden = true;
  return true;
}

if (parallax.mode === 'tilt') {
  if (typeof window.DeviceOrientationEvent !== 'undefined' && !isIOS()) {
    // 安卓等免授权设备：直接启用
    startTilt();
  } else {
    // iOS：必须由用户手势触发授权
    const btn = document.querySelector('#tiltBtn');
    if (btn) btn.hidden = false;
  }
}

/* ---------------- 主循环 ---------------- */
let last = performance.now();
let lastPct = -1;

/* 按需渲染：只有当画面真的会变时才跑 render。
   静止时（不滚动、鼠标不动、动画已播完）整帧直接跳过 ——
   这是「放着一会儿越来越卡」的正解：GPU 不再持续满载发热。 */
let dirty = true;
const markDirty = () => { dirty = true; };

/* 动画结束点 = #p2 顶部对齐视口时的滚动进度（resize 时重算） */
let ANIM_END = 0.4;
function computeAnimEnd() {
  const el = document.querySelector('#p2');
  const max = document.documentElement.scrollHeight - innerHeight;
  ANIM_END = el && max > 0 ? Math.min(1, el.offsetTop / max) : 0.4;
}
computeAnimEnd();
addEventListener('resize', computeAnimEnd, { passive: true });

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  const prevCurrent = current;
  current += (target - current) * (1 - Math.exp(-dt * 6.6));
  if (Math.abs(target - current) < 0.0004) current = target;
  if (current !== prevCurrent) dirty = true;

  // 视差还在收敛 → 必须继续出帧，否则按需渲染会把阻尼掐死在第一帧
  if (ready && parallax.enabled &&
      (Math.abs(parallax.tgt.x - parallax.cur.x) > 0.0015 ||
       Math.abs(parallax.tgt.y - parallax.cur.y) > 0.0015)) {
    dirty = true;
  }

  // 3D 只在前两页展示：滚过 02 之后淡出并停止渲染（省 GPU）
  const stageEl = document.querySelector('#stage');
  const showStage = current < 0.52;
  if (stageEl && stageEl.classList.contains('hide') === showStage) {
    stageEl.classList.toggle('hide', !showStage);
  }

  if (ready && showStage && dirty) {
    // 相机动画在滚动到 02 STRUCTURE（对齐视口顶部）时正好播完
    if (action && clip) {
      // 保持线性映射：滚动本身已经是 smoothstep，再叠一层会把中段推到 2.2 倍速
      const at = Math.min(current / ANIM_END, 1);
      action.time = at * clip.duration;
      mixer.update(0);
    }

    // 从 glTF 相机取当前姿态（只读，不回写 → 不会累积）
    if (renderCam && camera) {
      camera.getWorldPosition(renderCam.position);
      camera.getWorldQuaternion(renderCam.quaternion);
    }

    // ── 鼠标视差：叠在 renderCam 上 ──
    if (renderCam && parallax.enabled) {
      const k = 1 - Math.exp(-dt * 3.4);
      const px0 = parallax.cur.x, py0 = parallax.cur.y;
      parallax.cur.x += (parallax.tgt.x - parallax.cur.x) * k;
      parallax.cur.y += (parallax.tgt.y - parallax.cur.y) * k;
      if (Math.abs(parallax.cur.x - px0) > 1e-5 || Math.abs(parallax.cur.y - py0) > 1e-5) dirty = true;

      // 文案层的轻微位移用同一组视差值，和模型运动同步
      if (Math.abs(parallax.cur.x - parallax._px) > 0.008 || Math.abs(parallax.cur.y - parallax._py) > 0.008) {
        parallax._px = parallax.cur.x;
        parallax._py = parallax.cur.y;
        const rs = document.documentElement.style;
        rs.setProperty('--px', parallax.cur.x.toFixed(4));
        rs.setProperty('--py', parallax.cur.y.toFixed(4));
      }

      // 绕「模型中心」旋转：位置沿弧线走 + 朝向同步转，
      // 这样转动的是观察角度，模型始终留在画面里（原地转头会把模型甩出去）
      // 偏置只作用于第一屏（远景），滚到 STRUCTURE 后归零，避免影响面部特写的构图
      const biasFade = Math.max(0, 1 - current / 0.5);
      const yaw = -parallax.cur.x * parallax.ampRot + parallax.yawBias * parallax.biasScale * biasFade;
      const pitch = -parallax.cur.y * parallax.ampRot * 0.62;

      _pq.setFromEuler(_pe.set(pitch, yaw, 0, 'YXZ'));

      _pv.copy(renderCam.position).sub(pivot);
      _pv.applyQuaternion(_pq);
      renderCam.position.copy(pivot).add(_pv);
      renderCam.quaternion.premultiply(_pq);
    }
    const activeCam = renderCam || camera;

    // 噪声场漂移 + 覆盖收窄
    postMat.uniforms.uScroll.value = current * 2.6;
    postMat.uniforms.uCut.value = 0.92 - current * 0.44;

    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, activeCam);

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    if (EFFECT === 'halftone') renderer.render(hScene, quadCam);
    else if (EFFECT === 'mosaic') renderer.render(quadScene, quadCam);

    dirty = false;
  }

  const pct = Math.round(current * 100);
  if (pct !== lastPct && progressLabel) {
    progressLabel.textContent = String(pct).padStart(2, '0');
    lastPct = pct;
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

window.__effect = (v) => { EFFECT = v; dirty = true; return EFFECT; };
window.__redraw = () => { dirty = true; return true; };   // 给截图/调试用：强制出下一帧

/* 按需渲染的保险丝：切标签回来 / 上下文丢失后必须补一帧，否则画布可能是空的 */
document.addEventListener('visibilitychange', () => { if (!document.hidden) dirty = true; });
addEventListener('pageshow', () => { dirty = true; });
document.querySelector('#view')?.addEventListener('webglcontextrestored', () => { dirty = true; });
window.__parallax = parallax;
window.__renderCam = () => renderCam;
window.__tuneHalftone = (o) => { Object.assign(window.__h, o); return true; };

addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') {
    EFFECT = EFFECT === 'halftone' ? 'mosaic' : 'halftone';
    console.log('[effect]', EFFECT);
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'PageDown') scrollBy({ top: innerHeight * 0.9, behavior: 'smooth' });
  else if (e.key === 'ArrowUp' || e.key === 'PageUp') scrollBy({ top: -innerHeight * 0.9, behavior: 'smooth' });
});

/* ── 02 → 03 分层揭示：进入 03 时触发一次 wipe，离开后复位可重放 ── */
(function () {
  const p3 = document.querySelector('#p3');
  if (!p3 || !('IntersectionObserver' in window)) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  p3.classList.add('p3-anim');

  let armed = true;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting && e.intersectionRatio > 0.45 && armed) {
        armed = false;
        // 只有「从 02 往下进入 03」才播分层揭示；
        // 从 04 往上滑回 03 只把内容直接显出来
        const downward = (window.__snapDir ?? 1) > 0;
        p3.classList.remove('in', 'wipe', 'reveal');
        void p3.offsetWidth;          // 强制重排，保证动画能重播
        p3.classList.add('in');
        // 向下进入：三层色板揭示；从 04 向上滑回：内容自下而上滑入（不播色板）
        p3.classList.add(downward ? 'wipe' : 'reveal');
      } else if (e.intersectionRatio < 0.02) {
        armed = true;
        p3.classList.remove('in', 'wipe', 'reveal');
      }
    }
  }, { threshold: [0, 0.02, 0.45, 0.6] });

  io.observe(p3);
})();

/* 瀑布流在看不见时暂停：4 条无限 CSS 动画会让整棵画廊每帧重算样式，
   停在 01/02 时这部分开销完全是浪费（实测 idle recalc ≈ 60 次/秒）。 */
(function () {
  const wrap = document.querySelector('.gal-wrap');
  const p3 = document.querySelector('#p3');
  if (!wrap || !p3 || !('IntersectionObserver' in window)) return;

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const active = e.isIntersecting && e.intersectionRatio > 0.02;
      wrap.classList.toggle('is-paused', !active);
    }
  }, { threshold: [0, 0.02, 0.15] });

  io.observe(p3);
})();
