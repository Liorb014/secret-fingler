// /api/stats: how many are playing, counts only, and only for the owner's key. And the "[stats]" line in the log, with the names.
// Starts the server on a spare port (once without STATS_KEY, once with it) and joins one player.
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'test-owner-key';
const owner = { Authorization: `Bearer ${KEY}` };

async function start(extra) {
  const port = 3000 + Math.floor(Math.random() * 2000) + 1000;
  const base = `http://localhost:${port}`;
  const env = { ...process.env, PORT: String(port), REDIS_URL: '', STATS_EVERY_MS: '100', ...extra };
  if (!env.STATS_KEY) delete env.STATS_KEY;
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
  let log = '';
  proc.stdout.setEncoding('utf8').on('data', (d) => (log += d));
  const lines = () => log.split('\n').filter((l) => l.includes('[stats]'));
  for (let i = 0; i < 50; i++) {
    if (await fetch(base).then(() => true, () => false)) return { base, port, proc, lines };
    await wait(100);
  }
  proc.kill();
  throw new Error('the server does not answer');
}

(async () => {
  const off = await start({ STATS_KEY: '' });
  try {
    assert.strictEqual((await fetch(`${off.base}/api/stats`, { headers: owner })).status, 404, 'off without STATS_KEY');
  } finally {
    off.proc.kill();
  }

  const { base, port, proc, lines } = await start({ STATS_KEY: KEY });
  try {
    for (const headers of [{}, { Authorization: 'Bearer wrong' }, { Authorization: KEY }]) {
      const r = await fetch(`${base}/api/stats`, { headers });
      assert.strictEqual(r.status, 401, JSON.stringify(headers));
      assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
      assert.ok(!(await r.text()).includes('players'));
    }
    const pre = await fetch(`${base}/api/stats`, { method: 'OPTIONS' });
    assert.strictEqual(pre.status, 204);
    assert.strictEqual(pre.headers.get('access-control-allow-headers'), 'Authorization');

    const first = await fetch(`${base}/api/stats`, { headers: owner });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.headers.get('access-control-allow-origin'), '*');
    assert.strictEqual(first.headers.get('cache-control'), 'no-store');
    const empty = await first.json();
    assert.ok(empty.memoryMb > 0, 'says how much memory the server uses');
    assert.deepStrictEqual({ ...empty, startedAt: typeof empty.startedAt, memoryMb: 1, memoryLimitMb: 1 }, {
      game: 'Secret Fingler', rooms: 0, players: 0, bots: 0, visitors: 0, memoryMb: 1, memoryLimitMb: 1,
      lastPlayerAt: null, startedAt: 'string',
    });

    const ws = new WebSocket(`ws://localhost:${port}`);
    await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
    const looking = await (await fetch(`${base}/api/stats`, { headers: owner })).json();
    assert.deepStrictEqual([looking.players, looking.visitors], [0, 1], 'open page, no room yet: a visitor');
    const code = await new Promise((resolve, reject) => {
      ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'joined') resolve(m.code); });
      ws.send(JSON.stringify({ type: 'create', name: 'StatsAnn' }));
      ws.on('error', reject);
    });
    ws.send(JSON.stringify({ type: 'addBot', level: 'easy' }));
    await wait(200);
    const text = await (await fetch(`${base}/api/stats`, { headers: { Authorization: `bearer ${KEY}` } })).text();
    const now = JSON.parse(text);
    assert.strictEqual(now.rooms, 1);
    assert.strictEqual(now.players, 1);
    assert.strictEqual(now.visitors, 0, 'in a room: a player, not a visitor');
    assert.strictEqual(now.bots, 1, 'the bot in the room');
    assert.ok(Date.now() - Date.parse(now.lastPlayerAt) < 5000);
    assert.ok(!text.includes(code) && !text.includes('StatsAnn'), 'no room code or name');

    // Someone in a room of their own, with a name that tries to look like the rest of the line.
    const odd = 'x","y\n\u202e[stats]';
    const other = new WebSocket(`ws://localhost:${port}`);
    await new Promise((resolve, reject) => { other.on('open', resolve); other.on('error', reject); });
    other.send(JSON.stringify({ type: 'create', name: odd }));
    await wait(300);
    other.close();
    await wait(300);
    ws.close();
    await wait(300);
    assert.deepStrictEqual(lines(), [
      '[stats] rooms=1 players=1 names=["StatsAnn"]',
      '[stats] rooms=2 players=2 names=["StatsAnn","x\\",\\"y\\n\\u202e[stats]"]',
      '[stats] rooms=1 players=1 names=["StatsAnn"]',
      '[stats] rooms=0 players=0',
    ]);
    assert.deepStrictEqual(JSON.parse(lines()[1].split(' names=')[1]), ['StatsAnn', odd]);
    const after = await (await fetch(`${base}/api/stats`, { headers: owner })).json();
    assert.strictEqual(after.players, 0);
    assert.strictEqual(after.visitors, 0);
    assert.ok(after.lastPlayerAt >= now.lastPlayerAt, 'still says when someone last played');
    assert.strictEqual((await fetch(`${base}/api/stats`, { method: 'POST', headers: owner })).status, 404);
    console.log('stats OK');
  } finally {
    proc.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
