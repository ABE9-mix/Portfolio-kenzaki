/* ============================================================
   滚动吸附（自由滚动 + 松手后柔和归位）
   ------------------------------------------------------------
   之前是"一次手势 = 一屏"的强制动画，手感偏慢、不跟手。
   现在改成：
     · 不拦截 wheel —— 滚多少是多少，1:1 跟手
     · 停止滚动 ~140ms 后，若没停在分屏位置上，短距离归位
     · 归位动画只有 180–520ms，且随时可被新的滚动打断
   这样既有原生滚动的响应，又有分屏的对齐。
   ============================================================ */

const EASE = (t) => t * t * (3 - 2 * t);   // smoothstep
const SETTLE_DELAY = 120;                  // 停手多久后归位
const MIN_MOVE = 4;                        // 小于这个距离不用管
const SNAP_ZONE = 64;                      // 落点距分屏线这么近 → 直接吸上去
const COMMIT = 150;                        // 偏离锚点超过这个距离 → 干脆翻到下一屏

const sections = () => [...document.querySelectorAll('.panel')];

let settleAnim = 0;
let settleTimer = 0;
let animating = false;
let prevY = 0;
let dir = 1;               // 1 = 向下，-1 = 向上

function offsets() {
  return sections().map((el) => Math.round(el.offsetTop));
}

function nearestIndex(list = offsets()) {
  const y = window.scrollY;
  let best = 0;
  let bestDist = Infinity;
  list.forEach((top, i) => {
    const d = Math.abs(top - y);
    if (d < bestDist) { bestDist = d; best = i; }
  });
  return best;
}

/** 归位：短距离缓动，可被新的滚动打断 */
function settleTo(top) {
  const from = window.scrollY;
  const delta = top - from;
  if (Math.abs(delta) < MIN_MOVE) return;

  settleAnim++;
  const myId = settleAnim;
  animating = true;

  // 距离越远给的时间略长，但上限 520ms，保证"跟手"
  const dur = Math.min(520, Math.max(180, 180 + Math.abs(delta) * 0.34));
  const t0 = performance.now();

  function step(now) {
    if (myId !== settleAnim) return;              // 被打断
    const t = Math.min(1, (now - t0) / dur);
    window.scrollTo(0, from + delta * EASE(t));
    if (t < 1) requestAnimationFrame(step);
    else { window.scrollTo(0, top); animating = false; }
  }
  requestAnimationFrame(step);
}

function cancelSettle() {
  if (animating) { settleAnim++; animating = false; }
}

/* ── 自由滚动；停手后归位 ── */
function scheduleSettle() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    if (animating) return;
    const list = offsets();
    const y = window.scrollY;

    // ① 已经贴着某条分屏线 → 吸过去
    const hit = list.find((t) => Math.abs(t - y) <= SNAP_ZONE);
    if (hit !== undefined) { settleTo(hit); return; }

    // ② 在两条线之间：按"滚动方向"决定退回还是补完这一页
    //    注意不能看"离最近页的偏移正负"——那会在 1000px 处误判成往回跳
    const anchor = list[nearestIndex(list)];
    if (Math.abs(y - anchor) < COMMIT) {
      settleTo(anchor);                                   // 只滚了一点点 → 退回
      return;
    }
    let target;
    if (dir > 0) {
      const below = list.filter((t) => t > y + 1);
      target = below.length ? below[0] : list[list.length - 1];
    } else {
      const above = list.filter((t) => t < y - 1);
      target = above.length ? above[above.length - 1] : 0;
    }
    settleTo(target);
  }, SETTLE_DELAY);
}

addEventListener('scroll', () => {
  // 归位动画自己也会触发 scroll；此时不能取消自己，否则永远走不完
  if (animating) return;
  const y = window.scrollY;
  if (y !== prevY) dir = y > prevY ? 1 : -1;
  prevY = y;
  scheduleSettle();
}, { passive: true });

// wheel 不拦截，只用来打断归位（scroll 事件已处理，这里补一个更快的响应）
addEventListener('wheel', cancelSettle, { passive: true });
addEventListener('touchstart', cancelSettle, { passive: true });

/* ── 键盘：上下翻一屏（仍走同一个短缓动） ── */
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const list = offsets();
  let i = nearestIndex(list);

  if (['ArrowDown', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); i = Math.min(list.length - 1, i + 1); }
  else if (['ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); i = Math.max(0, i - 1); }
  else if (e.key === 'Home') { e.preventDefault(); i = 0; }
  else if (e.key === 'End') { e.preventDefault(); i = list.length - 1; }
  else return;

  cancelSettle();
  settleTo(list[i]);
});

/* ── 锚点：滚动到对应屏 ── */
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a) return;
  const el = document.getElementById(a.getAttribute('href').slice(1));
  if (!el) return;
  e.preventDefault();
  cancelSettle();
  settleTo(Math.round(el.offsetTop));
});

/* ── 调试 ── */
window.__snap = {
  offsets,
  nearestIndex,
  settleTo: (y) => { cancelSettle(); settleTo(y); },
  get animating() { return animating; },
};
