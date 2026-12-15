// /api/stats: how many are playing, counts only. Starts the server on a spare port and joins one player.
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const PORT = 3000 + Math.floor(Math.random() * 2000) + 1000;
const base = `http://localhost:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT: String(PORT), REDIS_URL: '', STATS_EVERY_MS: '100' }, stdio: 'ignore',
});

(async () => {
  try {
    let first;
    for (let i = 0; i < 50 && !first; i++) { first = await fetch(`${base}/api/stats`).catch(() => null); if (!first) await wait(100); }
    assert.ok(first, 'the server answers');
    assert.strictEqual(first.headers.get('access-control-allow-origin'), '*');
    assert.strictEqual(first.headers.get('cache-control'), 'no-store');
    const empty = await first.json();
    assert.deepStrictEqual({ ...empty, startedAt: typeof empty.startedAt }, {
      game: 'Secret Fingler', rooms: 0, players: 0, lastPlayerAt: null, startedAt: 'string',
    });

    const ws = new WebSocket(`ws://localhost:${PORT}`);
    const code = await new Promise((resolve, reject) => {
      ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'joined') resolve(m.code); });
      ws.on('open', () => ws.send(JSON.stringify({ type: 'create', name: 'StatsAnn' })));
      ws.on('error', reject);
    });
    const text = await (await fetch(`${base}/api/stats`)).text();
    const now = JSON.parse(text);
    assert.strictEqual(now.rooms, 1);
    assert.strictEqual(now.players, 1);
    assert.ok(Date.now() - Date.parse(now.lastPlayerAt) < 5000);
    assert.ok(!text.includes(code) && !text.includes('StatsAnn'), 'no room code or name');

    ws.close();
    await wait(300);
    const after = await (await fetch(`${base}/api/stats`)).json();
    assert.strictEqual(after.players, 0);
    assert.ok(after.lastPlayerAt >= now.lastPlayerAt, 'still says when someone last played');
    assert.strictEqual((await fetch(`${base}/api/stats`, { method: 'POST' })).status, 404);
    console.log('stats OK');
  } finally {
    server.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
