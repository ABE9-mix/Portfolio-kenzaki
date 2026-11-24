// CDP 调试客户端：收集 console/异常 + 截图 + 滚动取样
// 用法：node tools/cdp.mjs [url] [outPrefix]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const PROFILE = path.join(os.tmpdir(), 'venus-chrome');
const URL_ = process.argv[2] || 'http://127.0.0.1:8801/';
const PREFIX = process.argv[3] || 'shots/state';
const W = Number(process.env.W || 1440);
const H = Number(process.env.H || 900);

fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(path.dirname(PREFIX), { recursive: true });

async function listTargets() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const j = await r.json();
      if (j.length) return j;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return [];
}

let targets = await listTargets();
if (!targets.length) {
  console.log('[cdp] launching chrome');
  spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--enable-unsafe-swiftshader',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      `--window-size=${W},${H}`,
      'about:blank',
    ],
    { detached: true, stdio: 'ignore' }
  ).unref();
  targets = await listTargets();
}

const page = targets.find((t) => t.type === 'page');
if (!page) {
  console.error('no page target');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0;
const pending = new Map();
const logs = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++mid;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
    logs.push(`[console.${msg.params.type}] ${text}`);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    logs.push(`[exception] ${d.text} ${d.exception?.description || ''}`);
  }
  if (msg.method === 'Log.entryAdded') {
    logs.push(`[log.${msg.params.entry.level}] ${msg.params.entry.text}`);
  }
});

await new Promise((res) => ws.addEventListener('open', res, { once: true }));

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: W,
  height: H,
  deviceScaleFactor: 1,
  mobile: false,
});

await send('Page.navigate', { url: URL_ });
await new Promise((r) => setTimeout(r, 6000));

async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result?.value;
}

const state = await evaluate(`(() => {
  const s = document.querySelector('#stage');
  const r = s ? s.getBoundingClientRect() : null;
  const cv = document.querySelector('#view');
  return JSON.stringify({
    bodyClass: document.body.className,
    loader: document.querySelector('#loader')?.textContent,
    stage: r ? { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x) } : null,
    canvas: cv ? { w: cv.width, h: cv.height, cw: cv.clientWidth, ch: cv.clientHeight } : null,
    webgl2: (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch(e) { return String(e); } })(),
    scrollH: document.documentElement.scrollHeight,
    progress: document.querySelector('#progressLabel')?.textContent,
  });
})()`);

console.log('[state]', state);
console.log('[logs]');
for (const l of logs.slice(0, 40)) console.log('  ' + l);

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const p = `${PREFIX}-${name}.png`;
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  console.log('[shot]', p, fs.statSync(p).size, 'B');
}

await shot('00');

// 滚动到 50% 和 100%
for (const [name, frac] of [['50', 0.5], ['100', 1]]) {
  await evaluate(`window.scrollTo({top: (document.documentElement.scrollHeight - innerHeight) * ${frac}, behavior: 'instant'}); true`);
  await new Promise((r) => setTimeout(r, 1800));
  const p = await evaluate(`document.querySelector('#progressLabel')?.textContent`);
  console.log('[progress]', name, p);
  await shot(name);
}

ws.close();
process.exit(0);
