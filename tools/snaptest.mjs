import fs from 'node:fs';

const PORT = 9333;
const W = 1440, H = 900;

const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
const page = await r.json();
const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0; const pending = new Map(); const logs = [];
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++mid; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
});
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url: 'http://127.0.0.1:8801/?sp=' + Date.now() });
await new Promise((r) => setTimeout(r, 6500));

const ev = async (x) => { const q = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return q.result?.value; };
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('shots/' + n, Buffer.from(s.data, 'base64')); };

console.log('offsets =', await ev('JSON.stringify(window.__snap.offsets())'));
console.log('snapType =', await ev('getComputedStyle(document.documentElement).scrollSnapType'));

// 模拟滚轮：一次向下
const wheel = async (dy) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 450, deltaX: 0, deltaY: dy });
};
await wheel(120);
await new Promise((r) => setTimeout(r, 1200));
console.log('after 1 wheel  -> scrollY', await ev('Math.round(scrollY)'), 'idx', await ev('window.__snap.currentIndex()'));

await wheel(120);
await new Promise((r) => setTimeout(r, 1200));
console.log('after 2 wheels -> scrollY', await ev('Math.round(scrollY)'), 'idx', await ev('window.__snap.currentIndex()'));

await wheel(120);
await new Promise((r) => setTimeout(r, 1200));
console.log('after 3 wheels -> scrollY', await ev('Math.round(scrollY)'), 'idx', await ev('window.__snap.currentIndex()'));
await shot('snap-p3.png');

// 向上回滚
await wheel(-120);
await new Promise((r) => setTimeout(r, 1200));
console.log('after wheel up -> scrollY', await ev('Math.round(scrollY)'), 'idx', await ev('window.__snap.currentIndex()'));

// 锚点跳转（菜单）
await ev(`location.hash = ''; document.querySelector('#p4') && window.__snap.animateTo(document.querySelector('#p4').offsetTop); true`);
await new Promise((r) => setTimeout(r, 1400));
console.log('anchor -> scrollY', await ev('Math.round(scrollY)'), 'expect', await ev(`Math.round(document.querySelector('#p4').offsetTop)`));

console.log('logs:', logs.join(' | ') || '(none)');
ws.close();
process.exit(0);
