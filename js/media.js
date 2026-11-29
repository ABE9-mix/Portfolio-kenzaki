/* ============================================================
   VENUS — 图片解码后的柔性出场
   ------------------------------------------------------------
   · 所有位图先由 CSS 压在 opacity:0，解码完成后再淡入；
   · 瀑布流图片套一层固定比例的占位框（不改变原布局），
     图片未到达/未解码时显示纸纹底，不会出现空洞或跳动；
   · 微信头像/二维码同样套占位框；
   · 04 的产品图直接使用 .feature-media 作为占位容器。
   `prefers-reduced-motion` 下由 CSS 取消所有位移与淡入。
   ============================================================ */

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const imageFrames = new WeakMap();

function wrapImage(img) {
  if (imageFrames.has(img)) return imageFrames.get(img);

  const isGallery = !!img.closest('.gal-track');
  const isAvatar = img.classList.contains('wx-avatar');
  const isQr = img.classList.contains('wx-qr');

  if (!isGallery && !isAvatar && !isQr) return null;
  if (img.parentElement?.classList.contains('media')) return img.parentElement;

  const frame = document.createElement('span');
  frame.className = 'media';
  if (isGallery) frame.classList.add('gal-cell');
  if (isAvatar) frame.classList.add('media--avatar');
  if (isQr) frame.classList.add('media--qr');

  const w = Number(img.getAttribute('width'));
  const h = Number(img.getAttribute('height'));
  if (w > 0 && h > 0) frame.style.setProperty('--media-ratio', `${w} / ${h}`);

  img.parentNode.insertBefore(frame, img);
  frame.appendChild(img);
  imageFrames.set(img, frame);
  return frame;
}

function markFrame(img) {
  const frame = wrapImage(img) || img.closest('.feature-media');
  if (frame) imageFrames.set(img, frame);
  return frame;
}

function reveal(img, frame) {
  if (!img.naturalWidth) {
    frame?.classList.add('is-error');
    return;
  }
  // 先让浏览器确认 opacity:0 / translate 的初始态，再切到完成态，
  // 避免缓存命中时首帧直接显示、看不到淡入。
  void img.offsetWidth;
  requestAnimationFrame(() => {
    img.classList.add('is-loaded');
    frame?.classList.add('is-loaded');
  });
}

function watch(img) {
  const frame = markFrame(img);
  if (!frame) return;

  if (img.complete) {
    if (img.naturalWidth) {
      if (img.decode) img.decode().then(() => reveal(img, frame)).catch(() => reveal(img, frame));
      else reveal(img, frame);
    } else {
      frame.classList.add('is-error');
    }
    return;
  }

  img.addEventListener('load', () => {
    if (img.decode) img.decode().then(() => reveal(img, frame)).catch(() => reveal(img, frame));
    else reveal(img, frame);
  }, { once: true });

  img.addEventListener('error', () => frame.classList.add('is-error'), { once: true });
}

function init() {
  document.querySelectorAll('.gal-track > img, .feature-media img, .wx-avatar, .wx-qr').forEach(watch);
  document.documentElement.classList.add('media-ready');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

// 调试/验收钩子：返回当前已解码与淡入完成的数量。
window.__venusMedia = () => {
  const imgs = [...document.querySelectorAll('.media-img')];
  return {
    total: imgs.length,
    decoded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
    shown: imgs.filter((i) => i.classList.contains('is-loaded')).length,
    reduced: REDUCE,
  };
};
