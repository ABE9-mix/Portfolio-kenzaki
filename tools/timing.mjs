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
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || ''));
});
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url: 'http://127.0.0.1:8801/?t=' + Date.now() });
await new Promise((r) => setTimeout(r, 6500));

const ev = async (x) => { const q = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return q.result?.value; };
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('shots/' + n, Buffer.from(s.data, 'base64')); console.log('[shot]', n); };
const move = async (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });

// A. 视差：鼠标最左
await move(4, 450);
await new Promise((r) => setTimeout(r, 1600));
console.log('cur(left) =', await ev('JSON.stringify(window.__parallax.cur)'));
await shot('fix-left.png');

// B. 滚到第二屏（STRUCTURE 对齐），看相机是否已到末帧
await move(720, 450);
await new Promise((r) => setTimeout(r, 800));
await ev(`window.scrollTo({top: 900, behavior:'instant'}); true`);
await new Promise((r) => setTimeout(r, 2200));
console.log('progress label =', await ev(`document.querySelector('#progressLabel').textContent`));
console.log('action.time   =', await ev(`(()=>{const v=window.__venus; return v.action ? v.action.time.toFixed(3)+' / '+v.clip.duration.toFixed(3) : 'n/a';})()`));
await shot('fix-p2.png');

// C. 滚到底，确认相机停在末帧
await ev(`window.scrollTo({top: document.documentElement.scrollHeight, behavior:'instant'}); true`);
await new Promise((r) => setTimeout(r, 2200));
console.log('action.time(end) =', await ev(`window.__venus.action.time.toFixed(3)`));
await shot('fix-end.png');

console.log('logs:', logs.join(' | ') || '(none)');
ws.close();
process.exit(0);
