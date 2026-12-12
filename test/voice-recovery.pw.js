// 3 players join voice; then kill one player's peer connections to simulate a drop, and check everyone reconnects.
const { chromium } = require('playwright-core');
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errs = []; const P = [];
  for (const [i, n] of ['Lior', 'Noa', 'Dani'].entries()) {
    const ctx = await b.newContext({ permissions: ['microphone'] }); await ctx.addInitScript(() => { const O = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = function (...a) { const pc = new O(...a); window.__pcs.push(pc); return pc; }; window.RTCPeerConnection.prototype = O.prototype; }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(n + ': ' + e.message)); P.push(p);
    await p.goto(i ? P[0].url() : 'http://localhost:3133/'); await p.fill('#name', n); await p.click(i ? '#join' : '#create'); if (!i) await p.waitForURL(/room=/);
  }
  await wait(300);
  for (const p of P) { await p.click('#vJoin'); await wait(500); }
  const status = () => Promise.all(P.map(p => p.evaluate(() => [...document.querySelectorAll('x')].length)));
  // expose peer states through RTCPeerConnection tracking
  await wait(5000);
  const conn = async () => Promise.all(P.map(p => p.evaluate(() => window.__pcs ? window.__pcs.filter(pc => pc.connectionState === 'connected').length : -1)));
  console.log('connected before', await conn());
  // simulate network drop for Lior: close all of Lior's RTCPeerConnections
  await P[0].evaluate(() => window.__pcs.forEach(pc => pc.close()));
  await wait(2000); console.log('right after drop', await conn());
  await wait(22000); console.log('after recovery', await conn());
  // simulate websocket drop for Noa
  await P[1].evaluate(() => ws.close());
  await wait(12000); console.log('after ws reconnect', await conn());
  console.log('errors', errs); await b.close(); process.exit(0);
})();
