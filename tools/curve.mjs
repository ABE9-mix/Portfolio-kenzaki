import fs from 'node:fs';

const PORT = 9333;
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
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'http://127.0.0.1:8801/?e=' + Date.now() });
await new Promise((r) => setTimeout(r, 6500));

const ev = async (x, awaitP = true) => {
  const q = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: awaitP });
  return q.result?.value;
};

// 录制一次 p1→p2 的滚动轨迹
const trace = await ev(`new Promise((resolve) => {
  const samples = [];
  const t0 = performance.now();
  window.__snap.animateTo(document.querySelector('#p2').offsetTop);
  function tick() {
    samples.push([performance.now() - t0, window.scrollY]);
    if (performance.now() - t0 < 1300) requestAnimationFrame(tick);
    else resolve(JSON.stringify(samples));
  }
  requestAnimationFrame(tick);
})`);

const s = JSON.parse(trace);
// 计算每帧速度（px/s）
const vel = [];
for (let i = 1; i < s.length; i++) {
  const dt = (s[i][0] - s[i - 1][0]) / 1000;
  if (dt <= 0) continue;
  vel.push({ t: s[i][0], v: (s[i][1] - s[i - 1][1]) / dt });
}
const maxV = Math.max(...vel.map((x) => x.v));
// 只统计"真正在动"的区间，末尾静止帧不算
const moving = vel.filter((x) => x.v > 5);
const tStart = moving[0].t;
const tEnd = moving[moving.length - 1].t;
const total = s[s.length - 1][1] - s[0][1];
const dur = (tEnd - tStart) / 1000;
const avgV = total / (dur + 0.016);
const peakAt = moving.reduce((a, b) => (b.v > a.v ? b : a));
console.log('motion window =', Math.round(tStart), '→', Math.round(tEnd), 'ms');

console.log('distance =', total, 'px | duration =', dur.toFixed(2), 's');
console.log('avg velocity =', Math.round(avgV), 'px/s | peak =', Math.round(maxV), 'px/s');
console.log('PEAK / AVG =', (maxV / avgV).toFixed(2));
console.log('peak at t =', Math.round(peakAt.t), 'ms | 运动中点 =', Math.round((tStart + tEnd) / 2), 'ms');

// 打印速度采样（每 ~100ms 一个）
const buckets = [];
let lastT = -999;
for (const x of vel) if (x.t - lastT > 100) { buckets.push(`${Math.round(x.t)}ms:${Math.round(x.v)}`); lastT = x.t; }
console.log('profile:', buckets.join('  '));

console.log('logs:', logs.join(' | ') || '(none)');
ws.close();
process.exit(0);
