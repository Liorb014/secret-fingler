// The entry history (entries.js): what the server tells OilToFly about who came in and for how long.
// First the tracker alone, with a clock moved by hand; then the real server, with one visitor and one player.
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const { EntryLog } = require('../entries');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 8000) => {
  for (const end = Date.now() + ms; ; await wait(50)) {
    if (fn()) return;
    if (Date.now() > end) throw new Error('never happened: ' + what);
  }
};
const KEY = 'test-owner-key';

// OilToFly's POST /entries, as far as this test needs it.
const rows = new Map();
let bodies = '', status = 204;
const keys = new Set();
const keeper = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    keys.add(req.headers.authorization); bodies += body + '\n';
    if (status === 204) for (const r of JSON.parse(body).entries) r.drop ? rows.delete(r.id) : rows.set(r.id, r);
    res.writeHead(status).end();
  });
});
const of = (kind) => [...rows.values()].filter((r) => r.kind === kind);
const short = (kind) => of(kind).map((r) => [r.start / 1000, (r.end - r.start) / 1000, r.inside]);

async function tracker(url) {
  const log = new EntryLog({ game: 'fingler', url, headers: () => ({ Authorization: `Bearer ${KEY}` }) });
  const seats = {};
  const at = (s, who = [], tabs = []) => log.update(
    who.map((name) => ({ key: name, seat: (seats[name] ??= {}), tab: name })), tabs.map((t) => [t, s * 1000]), s * 1000);

  at(0, ['ann'], ['ann', 'looks']);
  at(60, ['ann', 'ben'], ['ann', 'ben', 'looks']);
  at(61, ['ben'], ['ben', 'looks']); // ann drops out
  at(170, ['ann'], ['ann']); // and is back within two minutes; ben and the visitor have gone
  at(171);
  at(400);
  at(500, ['ann'], ['ann']); // much later: a new entry
  await log.send();
  assert.deepStrictEqual(short('player'), [[0, 170, false], [60, 1, false], [500, 0, true]]);
  assert.deepStrictEqual(short('visitor'), [[0, 61, false]]);
  assert.ok([...rows.values()].every((r) => !('name' in r))); // nobody said a name here

  // The next server goes on with the entry that came along with the seat.
  const next = new EntryLog({ game: 'fingler', url, headers: () => ({}) });
  const seat = { entry: { ...seats.ann.entry } };
  next.update([{ key: 'ann', seat }], [], 540000);
  assert.deepStrictEqual(seat.entry, { id: seats.ann.entry.id, start: 500000, seen: 540000 });

  // A visitor who goes into a room after all is no visitor, even back on the start screen.
  at(600, [], ['cat']);
  await log.send();
  assert.strictEqual(of('visitor').length, 2);
  at(610, ['cat'], ['cat']);
  at(620, [], ['cat']);
  await log.send();
  assert.strictEqual(of('visitor').length, 1);

  // What isn't taken now goes later.
  const quiet = console.log; console.log = () => {};
  status = 503; at(700, ['dan'], ['dan']);
  assert.strictEqual(await log.send(), false);
  status = 204;
  assert.strictEqual(await log.send(), true);
  console.log = quiet;
  assert.ok(of('player').some((r) => r.start === 700000));
  rows.clear(); bodies = '';

  // A name goes along for the owner's notification, never into the seat that is saved with the room.
  const named = {};
  log.update([{ key: 1, seat: named, name: 'דנה' }, { key: 2, seat: {}, name: 'half \ud83d' }], [['looks2', 800000]], 800000);
  await log.send();
  assert.deepStrictEqual([...rows.values()].filter((r) => r.inside).map((r) => [r.kind, r.name]),
    [['player', 'דנה'], ['player', 'half \ufffd'], ['visitor', undefined]]);
  assert.ok(!JSON.stringify(named).includes('דנה'));
  rows.clear(); bodies = '';
}

async function realServer(url) {
  const port = 3000 + Math.floor(Math.random() * 2000) + 3000;
  const env = { ...process.env, PORT: String(port), REDIS_URL: '', STATS_KEY: KEY, STATS_EVERY_MS: '100', ENTRIES_URL: url };
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 50 && !(await fetch(`http://localhost:${port}`).then(() => true, () => false)); i++) await wait(100);
    const open = async (tab) => {
      const ws = new WebSocket(`ws://localhost:${port}/?tab=${tab}`), got = [];
      ws.on('message', (d) => got.push(JSON.parse(d)));
      await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
      return { ws, got, send: (m) => ws.send(JSON.stringify(m)) };
    };
    const looks = await open('tab-only-looking'), plays = await open('tab-of-a-player');
    await until('two visitors', () => of('visitor').length === 2);
    plays.send({ type: 'create', name: 'EntryAnn' });
    await until('one player and one visitor', () => of('player').length === 1 && of('visitor').length === 1);
    plays.send({ type: 'addBot', level: 'easy' });
    const { code, token } = plays.got.find((m) => m.type === 'joined');
    plays.ws.close(); // the phone loses the connection for a moment
    await until('the player left', () => of('player')[0].inside === false);
    const again = await open('tab-of-a-player');
    again.send({ type: 'resume', code, token });
    await until('the player is back in the same entry', () => of('player').length === 1 && of('player')[0].inside);
    proc.kill('SIGTERM');
    await until('everyone is out when the server stops', () => [...rows.values()].every((r) => !r.inside));
    assert.strictEqual(of('player').length, 1);
    assert.ok(of('player')[0].end > of('player')[0].start);
    assert.strictEqual(of('visitor').length, 1);
    assert.deepStrictEqual([...rows.values()].map((r) => r.game), ['fingler', 'fingler']);
    assert.deepStrictEqual([...rows.values()].map((r) => r.name).filter(Boolean), ['EntryAnn']); // for the owner's notification
    for (const secret of [code, token, 'tab-of-a-player', 'tab-only-looking']) assert.ok(!bodies.includes(secret), secret);
    looks.ws.terminate(); again.ws.terminate();
  } finally {
    proc.kill('SIGKILL');
  }
}

keeper.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${keeper.address().port}/entries`;
  try {
    await tracker(url);
    await realServer(url);
    assert.deepStrictEqual([...keys].filter(Boolean), [`Bearer ${KEY}`]);
    console.log('entries OK');
  } catch (e) { console.error(e); process.exitCode = 1; }
  keeper.closeAllConnections(); keeper.close();
});
