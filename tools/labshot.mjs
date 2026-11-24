import fs from 'node:fs';

const PORT = 9333;
const URL_ = process.argv[2] || 'http://127.0.0.1:8801/shader-lab.html';
const PREFIX = process.argv[3] || 'shots/lab';
const W = Number(process.env.W || 1440);
const H = Number(process.env.H || 900);

fs.mkdirSync('shots', { recursive: true });

// 每次新建一个干净的 tab，避免复用已分离的 target
let page = null;
try {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
  page = await r.json();
} catch (e) {
  console.log('cannot create target:', e.message);
  process.exit(1);
}
if (!page || !page.webSocketDebuggerUrl) { console.log('no page', JSON.stringify(page)); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0; const pending = new Map(); const logs = [];
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++mid; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + (m.params.args || []).map(a => a.value ?? a.description).join(' '));
});

await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await send('Runtime.enable');
await send('Page.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

await send('Page.navigate', { url: URL_ + '?t=' + Date.now() });
await new Promise((r) => setTimeout(r, 1200));
await send('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, 6500));

const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const f = `${PREFIX}-${n}.png`; fs.writeFileSync(f, Buffer.from(r.data, 'base64')); console.log('[shot]', f); };

console.log('buttons =', await ev(`[...document.querySelectorAll('#bar button')].map(b=>b.dataset.mode).join(',')`));
console.log('stat =', await ev(`document.querySelector('#stat')?.textContent`));

for (const [name, sel] of [
  ['05-halftone-grad', 'halftoneGrad'],
  ['00-mosaic', 'mosaic'],
  ['01-halftone-square', 'halftoneSquare'],
  ['02-halftone-dot', 'halftoneDot'],
  ['03-dotscreen', 'dotscreen'],
  ['04-pixelated', 'pixelated'],
]) {
  await ev(`document.querySelector('#bar button[data-mode="${sel}"]').click(); true`);
  await new Promise((r) => setTimeout(r, 1400));
  await shot(name);
}

console.log('--- logs ---');
console.log(logs.slice(0, 10).join('\n') || '(none)');
ws.close();
process.exit(0);
