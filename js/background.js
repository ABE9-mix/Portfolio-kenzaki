/* ============================================================
   半调网点 · 只做两件事：给画面一层纸纹，在矩形边界收边。
   不做形状，不做对比，不抢主体。
   ============================================================ */

const canvas = document.querySelector('#ascii');
const ctx = canvas.getContext('2d', { alpha: true });

const CHARS = ['·', '·', ':', '·', '-', ':', '=', '+', 'x', 'o', '#'];
const INK = [255, 246, 241];

const state = { cell: 12 };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hash2 = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

/* 与 CSS 变量 --stage-w 保持一致 */
function stageWidth(w, h) {
  return Math.min(w * 0.56, h * 0.8);
}

function density(px, py, w, h) {
  const sw = stageWidth(w, h);
  let d = 0;

  // 只留纸纹：不做任何沿边界的收边
  d = 0.07 + 0.1 * hash2(px * 0.11, py * 0.11);

  // 顶部极轻一层，让顶栏文字有落点
  if (py < 40) d = Math.max(d, 0.2 * (1 - py / 40));

  return clamp01(d);
}

function render() {
  const w = innerWidth;
  const h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);

  state.cell = w < 700 ? 9 : w < 1200 ? 11 : 13;

  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cw = state.cell;
  const chh = Math.round(cw * 1.5);
  ctx.font = `500 ${Math.round(cw * 1.0)}px 'JetBrains Mono','Cascadia Mono','SF Mono',Consolas,monospace`;
  ctx.textBaseline = 'top';

  for (let y = 0; y < h; y += chh) {
    for (let x = 0; x < w; x += cw) {
      const cx = x + cw / 2;
      const cy = y + chh / 2;
      const v = density(cx, cy, w, h);
      if (v < 0.1) continue;

      const idx = Math.min(CHARS.length - 1, Math.floor((v - 0.1) / 0.9 * CHARS.length));

      if (v > 0.34 && v < 0.5 && hash2(x, y) > 0.5) {
        const r = (cw * 0.5) * (0.2 + v * 0.7);
        ctx.fillStyle = `rgba(${INK[0]},${INK[1]},${INK[2]},${0.05 + v * 0.28})`;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 6.2832);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(${INK[0]},${INK[1]},${INK[2]},${0.03 + v * 0.36})`;
        ctx.fillText(CHARS[idx], x, y + (chh - cw) / 2);
      }
    }
  }
}

let raf = 0;
const schedule = () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
};

addEventListener('resize', schedule, { passive: true });
addEventListener('orientationchange', schedule, { passive: true });

render();
