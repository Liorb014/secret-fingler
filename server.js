// Secret Fingler server: static files + WebSocket rooms.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Bots = require('./bots');
const { EntryLog } = require('./entries');
const { serveLoading } = require('./loading.js');
const { Game, MIN_PLAYERS, MAX_PLAYERS, DEFAULT_SETTINGS, cleanSettings } = require('./game');

const PORT = process.env.PORT || 3000;
const rooms = new Map(); // code -> {code, hostId, players:[{id,name,token}], game, sockets: Map(id->ws)}

const server = http.createServer((req, res) => {
  if (serveLoading(req, res)) return;
  const pathname = req.url.split('?')[0];
  if (pathname === '/api/stats' && (req.method === 'GET' || req.method === 'OPTIONS')) return sendStats(req, res);
  const file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.join(__dirname, 'public', path.normalize(file));
  if (!full.startsWith(path.join(__dirname, 'public'))) return res.writeHead(403).end();
  fs.readFile(full, (err, data) => {
    if (err) return res.writeHead(404).end('Not found');
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---- Saving rooms so a server update doesn't end games ----
// When REDIS_URL is set (Render Key Value), every room is saved there and loaded back after a restart.
let kv = null;
if (process.env.REDIS_URL) {
  kv = require('redis').createClient({ url: process.env.REDIS_URL });
  kv.on('error', (e) => console.error('Key Value error:', e.message));
  kv.connect().then(() => console.log('Saving rooms to Key Value')).catch((e) => { console.error('Key Value unavailable:', e.message); kv = null; });
}
const ROOM_TTL = 12 * 3600; // forget rooms nobody touched for 12 hours
const saveTimers = new Map();
function roomJson(r) {
  const { sockets, voice, timer, timerKey, botKey, botChatSeq, ...rest } = r;
  return JSON.stringify({ ...rest, savedAt: r.savedAt });
}
async function saveNow(r) {
  if (!kv || !kv.isReady) return;
  clearTimeout(saveTimers.get(r.code)); saveTimers.delete(r.code);
  r.savedAt = Date.now();
  try { await kv.set('room:' + r.code, roomJson(r), { EX: ROOM_TTL }); } catch (e) { console.error('save failed', e.message); }
}
function saveRoom(r) {
  if (!kv || saveTimers.has(r.code)) return;
  saveTimers.set(r.code, setTimeout(() => saveNow(r), 300));
}
async function loadRoom(code) {
  if (!kv || !kv.isReady) return null;
  let raw; try { raw = await kv.get('room:' + code); } catch { return null; }
  if (!raw) return null;
  const d = JSON.parse(raw);
  const existing = rooms.get(code);
  if (existing && (existing.savedAt || 0) >= (d.savedAt || 0)) return existing;
  const r = { ...d, sockets: existing ? existing.sockets : new Map(), voice: existing ? existing.voice : new Set() };
  if (d.game) r.game = Object.assign(Object.create(Game.prototype), d.game);
  rooms.set(code, r);
  broadcast(r); // restarts the turn timer and bots
  return r;
}
function forgetRoom(code) { rooms.delete(code); if (kv && kv.isReady) kv.del('room:' + code).catch(() => {}); }

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join(''); } while (rooms.has(c));
  return c;
}

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

// Restart the turn timer whenever the game moves on.
function syncTimer(room) {
  const g = room.game;
  const key = g ? `${g.phase}:${g.event.seq}:${g.logSeq}` : null;
  if (key === room.timerKey) return;
  room.timerKey = key;
  clearTimeout(room.timer);
  if (!g || g.phase === 'over' || !g.settings.turnTimer) { if (g) g.deadline = null; return; }
  const secs = g.phase === 'vote' ? g.settings.turnTimer + 15 : g.settings.turnTimer;
  g.deadline = Date.now() + secs * 1000;
  room.timer = setTimeout(() => { room.timerKey = null; g.autoAct(); broadcast(room); }, secs * 1000);
}

// Bots take their turn after a short, human-ish pause.
function scheduleBots(room) {
  const g = room.game;
  if (!g || g.phase === 'over') return;
  // Table talk after something happens.
  if (g.event.seq !== room.botChatSeq) {
    room.botChatSeq = g.event.seq;
    for (const b of room.players.filter(p => p.bot)) {
      const line = Bots.chatFor(g, b.id, g.event);
      if (line) setTimeout(() => postChat(room, b, line), 800 + Math.random() * 2500);
    }
  }
  const key = `${g.phase}:${g.event.seq}:${g.logSeq}:${Object.keys(g.votes).length}`;
  if (room.botKey === key) return;
  room.botKey = key;
  for (const id of g.actors()) {
    const b = room.players.find(p => p.id === id && p.bot);
    if (!b) continue;
    const delay = (g.phase === 'vote' ? 1200 : 1800) + Math.random() * 2200;
    setTimeout(() => {
      if (room.game !== g || g.phase === 'over' || !g.actors().includes(id)) return;
      const d = Bots.decide(g, id, b.bot);
      if (!d || g.act(id, d[0], d[1])) { if (g.actors().includes(id)) g.autoAct(); } // never let a bot stall the game
      broadcast(room);
    }, delay);
  }
}

function postChat(room, who, text) {
  const msg = { id: who.id, name: who.name, text, ts: Date.now() };
  room.chat.push(msg); if (room.chat.length > 150) room.chat.shift();
  for (const q of room.players) send(room.sockets.get(q.id), { type: 'chat', msg });
}

function broadcast(room) {
  saveRoom(room);
  syncTimer(room);
  scheduleBots(room);
  for (const p of room.players) {
    send(room.sockets.get(p.id), {
      type: 'state', code: room.code, you: p.id, host: room.hostId, maxPlayers: room.maxPlayers, limits: [MIN_PLAYERS, MAX_PLAYERS], settings: room.settings,
      lobby: room.players.map(q => ({ id: q.id, name: q.name, online: !!q.bot || room.sockets.has(q.id), bot: q.bot || null })),
      game: room.game ? room.game.view(p.id) : null,
      voice: [...room.voice],
    });
  }
}

function leaveVoice(room, id) {
  if (!room.voice.delete(id)) return;
  for (const vid of room.voice) send(room.sockets.get(vid), { type: 'voiceLeft', id });
  broadcast(room);
}

const REACTIONS = ['😡', '😄', '😎', '💩', '😢', '🤔', '😱', '🤣', '🤫', '👀', '🔥', '🤡', '🙏', '🫡', '🤥', '☝️'];

const wss = new WebSocketServer({ server });
// Keep connections alive through proxies that drop quiet sockets, and clear out dead ones.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 25000);
wss.on('connection', (ws, req) => {
  // A random id the page made for its tab, so that the entry history sees one visitor and not one for every reconnect.
  ws.tab = /[?&]tab=([\w-]{8,64})(?:&|$)/.exec(req.url)?.[1] || crypto.randomUUID();
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  let room = null, me = null;
  const err = (m) => send(ws, { type: 'error', message: m });

  ws.on('message', async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const name = String(m.name || '').trim().slice(0, 16);

    if (m.type === 'create' || m.type === 'join' || m.type === 'resume') {
      let code = m.type === 'create' ? newCode() : String(m.code || '').toUpperCase();
      if (m.type === 'create' && kv && kv.isReady) while (await kv.exists('room:' + code)) code = newCode();
      if (m.type !== 'create' && kv) await loadRoom(code); // picks up a room saved before a restart
      if (m.type === 'create') rooms.set(code, { code, hostId: null, players: [], game: null, sockets: new Map(), voice: new Set(), chat: [], maxPlayers: 12, settings: { ...DEFAULT_SETTINGS } });
      const r = rooms.get(code);
      if (!r) return m.type === 'resume' ? send(ws, { type: 'resumeFailed' }) : err('No room with that code.');
      let p = m.token && r.players.find(q => q.token === m.token);
      if (!p) {
        if (m.type === 'resume') return send(ws, { type: 'resumeFailed' });
        if (!name) return err('Enter a name.');
        if (r.game) return err('That game already started.');
        if (r.players.length >= r.maxPlayers) return err(`Room is full (${r.maxPlayers} players). The host can raise the limit.`);
        if (r.players.some(q => q.name.toLowerCase() === name.toLowerCase())) return err('That name is taken in this room.');
        p = { id: crypto.randomUUID(), name, token: crypto.randomUUID() };
        r.players.push(p);
        if (!r.hostId) r.hostId = p.id;
      }
      const old = r.sockets.get(p.id);
      if (old && old !== ws) old.close();
      r.sockets.set(p.id, ws);
      room = r; me = p;
      send(ws, { type: 'joined', code, token: p.token });
      send(ws, { type: 'avatars', avatars: Object.fromEntries(r.players.filter(q => q.avatar).map(q => [q.id, q.avatar])) });
      send(ws, { type: 'chatHistory', messages: r.chat });
      return broadcast(r);
    }

    if (!room || !me) return;
    if (m.type === 'start') {
      if (me.id !== room.hostId) return err('Only the host can start.');
      if (room.game && room.game.phase !== 'over') return err('Game in progress.');
      if (room.players.length < MIN_PLAYERS) return err(`Need at least ${MIN_PLAYERS} players.`);
      try { room.game = new Game(room.players, room.settings); } catch (e) { return err(e.message); }
      return broadcast(room);
    }
    if (m.type === 'renameBot') {
      if (me.id !== room.hostId) return err('Only the host can rename bots.');
      if (room.game && room.game.phase !== 'over') return err('Bots can only be renamed between games.');
      const bot = room.players.find(q => q.bot && q.id === m.id);
      const nn = String(m.name || '').trim().slice(0, 16);
      if (!bot || !nn) return err('Enter a name.');
      if (room.players.some(q => q.id !== bot.id && q.name.toLowerCase() === nn.toLowerCase())) return err('That name is taken in this room.');
      bot.name = nn;
      return broadcast(room);
    }
    if (m.type === 'addBot' || m.type === 'removeBot') {
      if (me.id !== room.hostId) return err('Only the host can add or remove bots.');
      if (room.game && room.game.phase !== 'over') return err('Bots can only change between games.');
      if (m.type === 'removeBot') {
        room.players = room.players.filter(q => !(q.bot && q.id === m.id));
        return broadcast(room);
      }
      if (room.players.length >= room.maxPlayers) return err('The room is full. Raise the max players first.');
      const level = Bots.LEVELS.includes(m.level) ? m.level : 'normal';
      const used = new Set(room.players.map(q => q.name.toLowerCase()));
      const name = (Bots.BOT_NAMES.find(n => !used.has(n.toLowerCase()) && !used.has((n + ' 🤖').toLowerCase())) || 'Bot' + room.players.length) + ' 🤖';
      // Give the bot a random preset picture that no other bot in the room has (the client draws it).
      const taken = new Set(room.players.map(q => q.avatar).filter(a => a && a.startsWith('preset:')));
      const free = Array.from({ length: 24 }, (_, i) => 'preset:' + i).filter(a => !taken.has(a));
      const avatar = free.length ? free[Math.floor(Math.random() * free.length)] : 'preset:' + Math.floor(Math.random() * 24);
      const bot = { id: crypto.randomUUID(), name, token: null, bot: level, avatar };
      room.players.push(bot);
      for (const q of room.players) send(room.sockets.get(q.id), { type: 'avatars', avatars: { [bot.id]: avatar } });
      return broadcast(room);
    }
    if (m.type === 'setMax') {
      if (me.id !== room.hostId) return err('Only the host can change the limit.');
      const v = Math.round(Number(m.value));
      if (!(v >= Math.max(MIN_PLAYERS, room.players.length) && v <= MAX_PLAYERS)) return err(`Limit must be between ${Math.max(MIN_PLAYERS, room.players.length)} and ${MAX_PLAYERS}.`);
      room.maxPlayers = v;
      return broadcast(room);
    }
    if (m.type === 'settings') {
      if (me.id !== room.hostId) return err('Only the host can change settings.');
      if (room.game && room.game.phase !== 'over') return err('Settings are locked during a game.');
      room.settings = cleanSettings({ ...room.settings, ...m.settings });
      return broadcast(room);
    }
    if (m.type === 'avatar') {
      const d = String(m.data || '');
      if (d && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d) || d.length > 60000)) return err('That picture is too big.');
      me.avatar = d || null;
      for (const q of room.players) send(room.sockets.get(q.id), { type: 'avatars', avatars: { [me.id]: me.avatar } });
      return saveRoom(room);
    }
    if (m.type === 'react') {
      if (!REACTIONS.includes(m.emoji)) return;
      const now = Date.now(); if (now - (me.lastReact || 0) < 600) return; me.lastReact = now;
      for (const q of room.players) send(room.sockets.get(q.id), { type: 'reaction', id: me.id, emoji: m.emoji });
      return;
    }
    if (m.type === 'chat') {
      const text = String(m.text || '').trim().slice(0, 300);
      const now = Date.now(); if (!text || now - (me.lastChat || 0) < 400) return; me.lastChat = now;
      const msg = { id: me.id, name: me.name, text, ts: now };
      room.chat.push(msg); if (room.chat.length > 150) room.chat.shift();
      for (const q of room.players) send(room.sockets.get(q.id), { type: 'chat', msg });
      return saveRoom(room);
    }
    if (m.type === 'leave') {
      if (room.game && room.game.phase !== 'over') {
        // Mid-game: a bot takes over the seat so the game can go on.
        me.bot = 'normal'; me.token = null;
        postChat(room, { id: 'system', name: '📢' }, `${me.name} left the game. A bot took over their seat.`);
      } else room.players = room.players.filter(q => q.id !== me.id);
      room.sockets.delete(me.id);
      leaveVoice(room, me.id);
      if (room.hostId === me.id) room.hostId = room.players.find(q => !q.bot)?.id || null;
      if (!room.players.some(q => !q.bot)) forgetRoom(room.code); else broadcast(room);
      room = me = null;
      return send(ws, { type: 'left' });
    }
    if (m.type === 'voiceJoin') {
      send(ws, { type: 'voicePeers', ids: [...room.voice].filter(id => id !== me.id) });
      room.voice.add(me.id);
      return broadcast(room);
    }
    if (m.type === 'voiceLeave') return leaveVoice(room, me.id);
    if (m.type === 'signal') {
      if (!room.voice.has(me.id) || !room.voice.has(m.to)) return;
      return send(room.sockets.get(m.to), { type: 'signal', from: me.id, data: m.data });
    }
    if (m.type === 'act' && room.game) {
      const e = room.game.act(me.id, m.action, m.arg);
      if (e) return err(e);
      return broadcast(room);
    }
  });

  ws.on('close', () => {
    if (room && me && room.sockets.get(me.id) === ws) {
      room.sockets.delete(me.id);
      leaveVoice(room, me.id);
      broadcast(room);
      const r = room;
      // Clean up empty rooms after an hour.
      setTimeout(() => { if (!r.sockets.size) rooms.delete(r.code); }, 60 * 60 * 1000);
    }
  });
});

// ---- Who is playing ----
// Whenever it changes (looked at every 10 seconds), the log (Render's Logs), which only the owner can read, gets a line like
// [stats] rooms=1 players=2 names=["Ann","Ben"]: the people connected right now, their names and the rooms they are in.
// Bots don't count, and the line never has a room code. The names are for the log alone.
// The same numbers without the names, plus visitors not in a room yet, are at /api/stats, for the owner's activity page (game-leads.onrender.com), and only for the owner:
// the request must carry 'Authorization: Bearer <key>' with the key in STATS_KEY. Without STATS_KEY set, it's off (404).
const startedAt = Date.now();
let lastStats = 'rooms=0 players=0';
let lastPlayerAt = null; // when someone was last seen connected; null since the server started
function stats() {
  let open = 0, players = 0, bots = 0;
  for (const r of rooms.values()) {
    if (!r.sockets.size) continue;
    open++; players += r.sockets.size; bots += r.players.filter((p) => p.bot).length;
  }
  if (players) lastPlayerAt = Date.now();
  return { rooms: open, players, bots };
}
// The memory the server uses now and its limit, in MB: the container's own numbers where the host runs one
// (what Render's Metrics shows), else this process's, with no limit known.
function memoryNow() {
  const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return null; } };
  const bytes = (v) => (v && /^\d+$/.test(v) && Number(v) < 2 ** 50 ? Number(v) : null);
  const used = bytes(read('/sys/fs/cgroup/memory.current') ?? read('/sys/fs/cgroup/memory/memory.usage_in_bytes'));
  const limit = bytes(read('/sys/fs/cgroup/memory.max') ?? read('/sys/fs/cgroup/memory/memory.limit_in_bytes'));
  const mb = (b) => Math.round(b / 1048576);
  return { memoryMb: mb(used ?? process.memoryUsage().rss), memoryLimitMb: limit === null ? null : mb(limit) };
}
// Lets the activity page, served from another address, ask with its key.
const STATS_CORS = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET',
  'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '600',
};
function statsKeyCheck(authorization, key = (process.env.STATS_KEY || '').trim()) {
  if (!key) return 'off';
  const given = /^bearer /i.test(authorization || '') ? authorization.slice(7).trim() : '';
  const digest = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(digest(given), digest(key)) ? 'ok' : 'wrong';
}
function sendStats(req, res) {
  const check = statsKeyCheck(req.headers.authorization);
  if (check === 'off') return res.writeHead(404, { ...STATS_CORS, 'Cache-Control': 'no-store' }).end('Not found');
  if (req.method === 'OPTIONS') return res.writeHead(204, STATS_CORS).end();
  if (check === 'wrong') {
    return res.writeHead(401, { ...STATS_CORS, 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' })
      .end('Wrong key');
  }
  const { rooms: open, players, bots } = stats();
  res.writeHead(200, { ...STATS_CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  // Visitors: the game is open in their browser (every page connects at once) but they aren't in a room yet.
  let connected = 0;
  for (const c of wss.clients) if (c.readyState === c.OPEN) connected++;
  res.end(JSON.stringify({
    game: 'Secret Fingler', rooms: open, players, bots, visitors: Math.max(0, connected - players), ...memoryNow(),
    lastPlayerAt: lastPlayerAt && new Date(lastPlayerAt).toISOString(), startedAt: new Date(startedAt).toISOString(),
  }));
}
// The names as a JSON list, 50 at most. Quotes in a name are escaped, and so is everything invisible (line breaks,
// right-to-left marks), so no name can break the line or look like another part of it.
const logNames = (names) => JSON.stringify(names.slice(0, 50)).replace(/(?! )[\p{C}\p{Z}]/gu, (c) =>
  [...Array(c.length).keys()].map((i) => '\\u' + c.charCodeAt(i).toString(16).padStart(4, '0')).join(''));
setInterval(() => {
  const { rooms: open, players } = stats();
  const names = [...rooms.values()].flatMap((r) => r.players.filter((p) => r.sockets.has(p.id)).map((p) => p.name)).sort();
  const now = `rooms=${open} players=${players}${players ? ` names=${logNames(names)}` : ''}`;
  if (now !== lastStats) { lastStats = now; console.log(`[stats] ${now}`); }
}, Number(process.env.STATS_EVERY_MS) || 10000).unref();

// ---- When each entry started and how long it lasted ----
// Sent to OilToFly, which keeps the history for the owner's activity page (see entries.js). Never a room code, and the
// name is only for the notification on the owner's phone.
const entries = new EntryLog({ game: 'fingler', sendEveryMs: Number(process.env.STATS_EVERY_MS) || 10000 });
entries.start(() => {
  const players = [], now = Date.now();
  for (const r of rooms.values()) for (const p of r.players) {
    const ws = !p.bot && r.sockets.get(p.id);
    if (ws) players.push({ key: ws.tab, seat: p, tab: ws.tab, name: p.name });
  }
  const tabs = [];
  for (const c of wss.clients) if (c.readyState === c.OPEN && c.tab) tabs.push([c.tab, now]);
  return { players, tabs };
});

// Render stops the old server when a new version deploys: warn everyone so they know why the room closed.
process.on('SIGTERM', async () => {
  const told = entries.stop({ carriedOn: !!kv, waitMs: 2000 });
  await Promise.all([...rooms.values()].map(saveNow)); // save everything first so the new server can pick it up
  for (const r of rooms.values()) for (const ws of r.sockets.values()) send(ws, { type: 'serverRestart', saved: !!kv });
  setTimeout(() => told.finally(() => process.exit(0)), 500); // the history gets 2 seconds at most
});

server.listen(PORT, () => console.log(`Secret Fingler running on http://localhost:${PORT}`));
