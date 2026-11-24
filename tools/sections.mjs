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

await send('Page.navigate', { url: 'http://127.0.0.1:8801/?s=' + Date.now() });
await new Promise((r) => setTimeout(r, 6500));

const ev = async (x) => { const q = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return q.result?.value; };
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('shots/' + n, Buffer.from(s.data, 'base64')); console.log('[shot]', n); };

console.log('scrollH =', await ev('document.documentElement.scrollHeight'));
console.log('p2.top  =', await ev(`document.querySelector('#p2').offsetTop`));
console.log('sections =', await ev(`[...document.querySelectorAll('.panel,.gap')].map(e=>e.id||e.className).join(',')`));

const ids = ['p1', 'gap1', 'p2', 'p3', 'p4', 'pf'];
for (const id of ids) {
  await ev(`(()=>{const el=document.getElementById('${id}'); window.scrollTo({top: el.offsetTop, behavior:'instant'}); return true;})()`);
  await new Promise((r) => setTimeout(r, 1900));
  const prog = await ev(`document.querySelector('#progressLabel').textContent`);
  console.log(`[${id}] progress=${prog}`);
  await shot('sec-' + id + '.png');
}

console.log('logs:', logs.join(' | ') || '(none)');
ws.close();
process.exit(0);
