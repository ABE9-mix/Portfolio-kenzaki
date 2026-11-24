import fs from 'node:fs';
const PORT=9333; const W=1440,H=900;
const r=await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'});
const page=await r.json();
const ws=new WebSocket(page.webSocketDebuggerUrl);
let mid=0;const pending=new Map();const logs=[];
const send=(m,p={})=>new Promise((res,rej)=>{const id=++mid;pending.set(id,{res,rej});ws.send(JSON.stringify({id,method:m,params:p}));});
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}if(m.method==='Runtime.exceptionThrown')logs.push('EXC '+(m.params.exceptionDetails.exception?.description||''));});
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
await send('Network.setCacheDisabled',{cacheDisabled:true});
await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'http://127.0.0.1:8801/?z='+Date.now()});
await new Promise(r=>setTimeout(r,6500));
const ev=async x=>{const q=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return q.result?.value;};

console.log('snap type =', await ev(`getComputedStyle(document.documentElement).scrollSnapType`));

// 吸附测试：滚到 p2 下方 120px，看是否吸回
const p2top = await ev(`document.querySelector('#p2').offsetTop`);
await ev(`window.scrollTo({top:${p2top}+120, behavior:'instant'}); true`);
await new Promise(r=>setTimeout(r,1400));
console.log('after +120px -> scrollY', await ev('Math.round(scrollY)'), '| p2 top =', p2top);

// 中段滚到 p3-200，看是否留在原处（proximity 不强行吸）
await ev(`window.scrollTo({top:${await ev(`document.querySelector('#p3').offsetTop`)}+400, behavior:'instant'}); true`);
await new Promise(r=>setTimeout(r,1400));
console.log('p3+400 -> scrollY', await ev('Math.round(scrollY)'));

// 3D 显隐
console.log('stage hidden at p3? ', await ev(`(()=>{window.scrollTo({top:document.querySelector('#p3').offsetTop,behavior:'instant'});return 'moved';})()`));
await new Promise(r=>setTimeout(r,900));
console.log('  #stage class =', await ev(`document.querySelector('#stage').className`), '| opacity', await ev(`getComputedStyle(document.querySelector('#stage')).opacity`));
console.log('logs:', logs.join(' | ')||'(none)');
ws.close();process.exit(0);
