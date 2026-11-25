/* ============================================================
   分屏滚动吸附（自实现）
   ------------------------------------------------------------
   参考 fullPage.js / Locomotive Scroll 的通行做法：
     · 一次手势 = 一屏
     · 用 requestAnimationFrame 跑缓动，而不是原生 snap
       （原生 snap 的曲线由浏览器决定，改不了，所以"生硬"）
     · 动画期间上锁，忽略后续手势，避免连跳
     · 触屏不劫持手势，只在 touchend 后吸附到最近一屏

   缓动：smoothstep 3t²-2t³
   ------------------------------------------------------------
   为什么不用 easeInOutCubic：它的峰值速度是平均速度的 3.0 倍，
   中点会"窜"一下。各曲线的 峰值/平均 比：
     easeInOutCubic  3.00   ← 原来用的
     easeInOutQuad   2.00
     easeInOutSine   1.57
     smoothstep      1.50   ← 现在用的，两端零速下最平缓
   同样的距离和时长，峰值越低，"中间加速"越不明显。
   ============================================================ */

const EASE = (t) => t * t * (3 - 2 * t);   // smoothstep
const DURATION = 860;
const WHEEL_THRESHOLD = 24;

// 只用 .panel 作为吸附点；.gap 只贡献滚动距离，不单独停留
const sections = () => [...document.querySelectorAll('.panel')];

let locked = false;
let lastEnd = 0;      // 上次动画结束时间，用于触控板惯性冷却
let animId = 0;
let acc = 0;
let accTimer = 0;

function offsets() {
  return sections().map((el) => Math.round(el.offsetTop));
}

/** 当前所在屏的下标（按滚动位置最近的） */
function currentIndex(list = offsets()) {
  const y = window.scrollY;
  let best = 0;
  let bestDist = Infinity;
  list.forEach((top, i) => {
    const d = Math.abs(top - y);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  return best;
}

function animateTo(top) {
  window.__snapDir = top >= window.scrollY ? 1 : -1;
  if (locked) return;
  locked = true;
  animId++;
  const myId = animId;
  const from = window.scrollY;
  const delta = top - from;
  if (Math.abs(delta) < 1) { locked = false; return; }

  const t0 = performance.now();

  function step(now) {
    if (myId !== animId) return;
    const t = Math.min(1, (now - t0) / DURATION);
    window.scrollTo(0, from + delta * EASE(t));
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      window.scrollTo(0, top);
      // 动画结束再解锁；记录时间用于冷却，抑制触控板惯性造成的连跳
      setTimeout(() => { if (myId === animId) { locked = false; lastEnd = performance.now(); } }, 90);
    }
  }
  requestAnimationFrame(step);
}

function go(dir) {
  window.__snapDir = dir;          // 记录本屏方向：1 = 向下，-1 = 向上
  const list = offsets();
  const i = currentIndex(list);
  const next = Math.min(list.length - 1, Math.max(0, i + dir));
  if (next === i) return;
  animateTo(list[next]);
}

/* ── 滚轮：累计增量，越过阈值走一屏 ── */
addEventListener('wheel', (e) => {
  // 只接管纵向主滚动
  if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
  e.preventDefault();

  if (locked) return;
  if (performance.now() - lastEnd < 240) return;   // 惯性冷却

  acc += e.deltaY;
  clearTimeout(accTimer);
  accTimer = setTimeout(() => { acc = 0; }, 180);

  if (Math.abs(acc) >= WHEEL_THRESHOLD) {
    const dir = acc > 0 ? 1 : -1;
    acc = 0;
    go(dir);
  }
}, { passive: false });

/* ── 键盘 ── */
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(1); }
  else if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); }
  else if (e.key === 'Home') { e.preventDefault(); animateTo(offsets()[0]); }
  else if (e.key === 'End') { e.preventDefault(); animateTo(offsets().at(-1)); }
});

/* ── 触屏：不劫持，松手后吸到最近一屏 ── */
let touchY = 0;
addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
addEventListener('touchend', (e) => {
  const endY = e.changedTouches?.[0]?.clientY ?? touchY;
  const dy = touchY - endY;
  setTimeout(() => {
    const list = offsets();
    let i = currentIndex(list);
    // 滑动距离足够时翻一屏，否则只吸回最近一屏
    if (Math.abs(dy) > 60) {
      i = Math.min(list.length - 1, Math.max(0, i + (dy > 0 ? 1 : -1)));
    }
    animateTo(list[i]);
  }, 120);
}, { passive: true });

/* ── 锚点：走同一套缓动 ── */
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute('href').slice(1);
  const el = document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  animateTo(Math.round(el.offsetTop));
});

/* ── 调试 ── */
window.__snap = { go, animateTo, offsets, currentIndex };
