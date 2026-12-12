const WebSocket = require('ws');
const url = 'ws://localhost:' + (process.env.PORT || 3123);
const clients = []; let code;
function mk(name, first) {
  return new Promise(res => {
    const ws = new WebSocket(url); const c = { ws, name, state: null };
    ws.on('message', d => { const m = JSON.parse(d); if (m.type === 'joined') { code = m.code; res(c); } if (m.type === 'state') c.state = m; if (m.type === 'error') c.err = m.message; if (m.type==='signal') c.sig = m; });
    ws.on('open', () => ws.send(JSON.stringify(first ? { type: 'create', name } : { type: 'join', name, code })));
    clients.push(c);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await mk('A', true); for (const n of 'BCDE') await mk(n);
  await wait(200);
  clients[0].ws.send(JSON.stringify({ type: 'start' })); await wait(200);
  const g = clients[0].state.game;
  console.log('phase', g.phase, 'players', g.players.length, 'roles visible to A:', g.players.filter(p => p.role).length);
  const mayorId = g.players.find(p => p.mayor).id;
  const mayor = clients.find(c => c.state.you === mayorId);
  mayor.ws.send(JSON.stringify({ type: 'act', action: 'nominate', arg: mayor.state.game.eligible[0] })); await wait(150);
  clients.forEach(c => c.ws.send(JSON.stringify({ type: 'act', action: 'vote', arg: true }))); await wait(200);
  console.log('after vote', mayor.state.game.phase, 'mayor hand', mayor.state.game.hand, 'others hand', clients.find(c=>c!==mayor).state.game.hand);
  // voice signalling
  clients[0].ws.send(JSON.stringify({ type: 'voiceJoin' })); clients[1].ws.send(JSON.stringify({ type: 'voiceJoin' })); await wait(150);
  clients[1].ws.send(JSON.stringify({ type: 'signal', to: clients[0].state.you, data: { hi: 1 } })); await wait(150);
  console.log('voice list', clients[2].state.voice.length, 'signal relayed', !!clients[0].sig);
  process.exit(0);
})();
