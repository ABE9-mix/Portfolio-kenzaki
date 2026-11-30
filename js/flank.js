/* ============================================================
   01 / 02 的鼠标响应（内容层，不改版式骨架）
   - 交互状态用 mouseenter/mouseleave 在 <ol> 上切类，
     CSS 里同时保留 :hover / :focus-within 作为兜底；
   - 命中测试：main 是 pointer-events:none，所以 <ol> 自己在 CSS 里
     单独恢复了 pointer-events:auto（否则 mouseenter 也不会来）；
   - 只加类、不写字、不动 --px/--py（那是 js/main.js 的视差，别抢）。
   ============================================================ */

const de = document.documentElement;

function hotWatch(root, itemSelector) {
  if (!root) return;
  root.querySelectorAll(itemSelector).forEach((item) => {
    item.addEventListener('mouseenter', () => item.classList.add('is-hot'));
    item.addEventListener('mouseleave', () => item.classList.remove('is-hot'));
    item.addEventListener('focus', () => item.classList.add('is-hot'), true);
    item.addEventListener('blur', () => item.classList.remove('is-hot'), true);
  });
}

/* ---------- 02：划进整组 → 三条一起展开（is-open） ---------- */
const rows = document.querySelector('#p2 .rows');
if (rows) {
  rows.addEventListener('mouseenter', () => rows.classList.add('is-open'));
  rows.addEventListener('mouseleave', () => rows.classList.remove('is-open'));
  rows.addEventListener('focusin', () => rows.classList.add('is-open'));
  rows.addEventListener('focusout', (e) => {
    if (!rows.contains(e.relatedTarget)) rows.classList.remove('is-open');
  });
  hotWatch(rows, 'li');
}

/* ---------- 01：索引整组 / 单条 ---------- */
const p1 = document.querySelector('#p1');
const idx = p1 && p1.querySelector('.idx');
if (idx) {
  idx.addEventListener('mouseenter', () => p1.classList.add('is-index'));
  idx.addEventListener('mouseleave', () => p1.classList.remove('is-index'));
  idx.addEventListener('focusin', () => p1.classList.add('is-index'));
  idx.addEventListener('focusout', (e) => {
    if (!idx.contains(e.relatedTarget)) p1.classList.remove('is-index');
  });
  hotWatch(idx, 'li');
}

/* 切走窗口/标签页时别把类留在打开状态 */
addEventListener('blur', () => {
  if (rows) rows.classList.remove('is-open');
  if (p1) p1.classList.remove('is-index');
  de.querySelectorAll('.is-hot').forEach((el) => el.classList.remove('is-hot'));
});

/* 页面用 no-store，devtools 里改完刷新即可；这里只暴露一个小把手方便验收 */
window.__flank = { rows, idx };