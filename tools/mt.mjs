import fs from 'node:fs';
const t = await (await fetch('http://127.0.0.1:9333/json/list')).json();
const page = t.find(x => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0; const pending = new Map(); const logs = [];
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++mid; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; } if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); });
await new Promise(r => ws.addEventListener('open', r, { once: true }));
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: Number(process.env.W || 1440), height: Number(process.env.H || 805),
  deviceScaleFactor: 1, mobile: false,
});
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Page.navigate', { url: 'http://127.0.0.1:8801/?m=' + Date.now() });
await new Promise(r => setTimeout(r, 1200));
await send('Page.reload', { ignoreCache: true });
await new Promise(r => setTimeout(r, 5500));

const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.value; };
const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('shots/' + n, Buffer.from(r.data, 'base64')); console.log('[shot]', n); };

console.log('toggle rect =', await ev(`(() => { const b = document.querySelector('.sm-toggle'); if(!b) return 'no toggle'; const r = b.getBoundingClientRect(); return JSON.stringify({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}); })()`));
console.log('top right pad =', await ev(`getComputedStyle(document.querySelector('.top')).paddingRight`));
await shot('menu3-closed.png');

await ev(`document.querySelector('.sm-toggle').click(); true`);
await new Promise(r => setTimeout(r, 1600));
await shot('menu3-open.png');

console.log('logs:', logs.slice(0,4).join(' | ') || '(none)');
ws.close(); process.exit(0);
