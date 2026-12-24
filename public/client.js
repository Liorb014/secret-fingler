// Secret Fingler browser client.
const app = document.getElementById('app');
const roomInfo = document.getElementById('roomInfo');
var state = null; let notice = ''; let botLevel = localStorage.getItem('fingler-botlevel') || 'normal'; const avatars = {}; let ws, roleShown = false, lastSeq = -1, lastActor = false, prevVoted = null;
const saved = () => JSON.parse(localStorage.getItem('fingler') || 'null');

const ROLE = { loyal: 'Loyalist', pacifist: 'Fascist', fingler: 'The Fingler' };
const POWER = { peek: 'Peek', investigate: 'Investigate', special: 'Special election', execute: 'Eliminate' };
const POWER_ICON = { peek: '👁️', investigate: '🔍', special: '🗳️', execute: '💀' };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function avatarStyle(id) { return avatars[id] ? `style="background-image:url('${avatars[id]}')"` : ''; }

// Invitations go to the small page that is always up and opens the game behind it (loading/), so that a friend who opens
// one while the server sleeps gets our loading page too. Any other address invites to itself.
const DOORS = { 'secret-fingler.onrender.com': 'https://play-secret-fingler.onrender.com' };
const roomLink = () => (DOORS[location.host] || location.origin) + '/?room=' + state.code;

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3000);
}

// A random id for this tab (not a name, not the seat's token), so that the owner's entry history sees one visitor
// and not one for every reconnect.
const tabId = (() => {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  try { const id = sessionStorage.getItem('fingler-tab') || make(); sessionStorage.setItem('fingler-tab', id); return id; } catch { return make(); }
})();
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/?tab=' + tabId);
  ws.onopen = () => {
    const s = saved();
    const urlCode = new URLSearchParams(location.search).get('room');
    if (s && (!urlCode || urlCode.toUpperCase() === s.code)) ws.send(JSON.stringify({ type: 'resume', code: s.code, token: s.token }));
    else render();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'state' || m.type === 'error') replies++;
    if (m.type === 'error') pendingMove = null;
    if (m.type === 'joined') {
      notice = '';
      localStorage.setItem('fingler', JSON.stringify({ code: m.code, token: m.token }));
      history.replaceState(null, '', '?room=' + m.code);
      Voice.onReconnect();
    } else if (m.type === 'state') { const first = !state; state = m; sounds(first); render(); Voice.ui(); Social.ui(); if (pendingMove && pendingMove.waiting) resendMove(); else if (pendingMove) pendingMove = null; }
    else if (m.type === 'avatars') {
      for (const [id, a] of Object.entries(m.avatars)) avatars[id] = typeof a === 'string' && a.startsWith('preset:') ? Social.presetUrl(+a.slice(7)) : a;
      if (state) render();
    }
    else if (m.type === 'reaction') Social.showReaction(m.id, m.emoji);
    else if (m.type === 'chat') Social.addChat(m.msg);
    else if (m.type === 'chatHistory') Social.setChat(m.messages);
    else if (['voicePeers', 'signal', 'voiceLeft'].includes(m.type)) Voice.onMessage(m).catch(console.error);
    else if (m.type === 'serverRestart' && m.saved) toast('🔄 Updating the game… you\'ll be right back in your room.');
    else if (m.type === 'serverRestart') { notice = '🔄 The game server is updating to a new version, so this room was closed. Create a new room in a minute.'; }
    else if (m.type === 'error') {
      if (m.message === 'No room with that code.') { notice = 'That room no longer exists. The server may have restarted or updated, which closes all rooms. Create a new room to play.'; Voice.reset(); localStorage.removeItem('fingler'); state = null; history.replaceState(null, '', '/'); render(); Voice.ui(); Social.ui(); }
      else { toast(m.message); if (state && state.game) render(); }
    }
    else if (m.type === 'resumeFailed' || m.type === 'left') {
      if (m.type === 'resumeFailed') notice = notice || 'Your last room no longer exists. The server may have restarted or updated, which closes all rooms. Create a new room to play.';
      Voice.reset(); localStorage.removeItem('fingler'); state = null; history.replaceState(null, '', '/'); render(); Voice.ui(); Social.ui();
    }
  };
  ws.onclose = () => { toast(notice ? 'Server updating, reconnecting…' : 'Connection lost, reconnecting…'); setTimeout(connect, 1500); };
}
var send = (o) => { if (ws.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true; };
// Every game move expects an answer from the server. If none comes (a phone's connection can die
// silently, e.g. while the server updates), restore the screen and reconnect so the player can retry.
let replies = 0, pendingMove = null;
function reconnectNow() { const old = ws; old.onclose = old.onmessage = null; try { old.close(); } catch {} connect(); }
const act = (action, arg, tries = 0) => {
  const before = replies, phase = state && state.game && state.game.phase;
  pendingMove = { action, arg, phase, tries };
  if (send({ type: 'act', action, arg })) setTimeout(() => {
    if (replies !== before || pendingMove?.action !== action) return;
    if (tries >= 3) { pendingMove = null; toast("That move didn't go through. Please try again."); render(); return; }
    pendingMove.waiting = true; toast('Connection hiccup, sending your move again…'); reconnectNow(); // the move is sent again as soon as we're back (see resendMove)
  }, 3000);
  else { pendingMove.waiting = true; reconnectNow(); }
};
// After (re)connecting, finish a move that never reached the server, if it's still our turn for it.
function resendMove() {
  const p = pendingMove; if (!p) return;
  const g = state && state.game;
  pendingMove = null;
  if (!g || g.phase !== p.phase || !g.actors.includes(state.you)) return;
  setTimeout(() => act(p.action, p.arg, p.tries + 1), 150);
}

// Play sounds for whatever just happened.
function sounds(first) {
  const g = state.game;
  if (!g) { lastSeq = -1; return; }
  const ev = g.event, me = g.players.find(p => p.id === state.you);
  if (!first && ev.seq > lastSeq && lastSeq >= 0) {
    if (ev.type === 'vote') Sound.play(ev.passed ? 'passed' : 'failed');
    if (ev.type === 'enact' || ev.type === 'power') Sound.play(ev.card === 'L' ? 'loyal' : 'plot');
    if (ev.type === 'power') setTimeout(() => Sound.play('power'), 700);
    if (ev.type === 'execute') {
      Sound.play('execute');
      if (ev.loyal && g.settings.anthem) setTimeout(() => { Sound.anthem(); banner('☭ A Loyalist has fallen!'); }, 900);
    }
    if (ev.type === 'over') {
      const myTeam = me && (me.role === 'loyal' ? 'loyal' : 'plot');
      Sound.play(myTeam === g.winner ? 'win' : 'lose');
    }
  }
  lastSeq = ev.seq;
  const mine = me && g.actors.includes(me.id) && g.phase !== 'vote';
  const voteTurn = me && g.phase === 'vote' && g.actors.includes(me.id);
  if ((mine || voteTurn) && !lastActor && !first) Sound.play('turn');
  if (mine && !lastActor && !first) yourTurnFx();
  lastActor = mine || voteTurn;
}

// Big 3D "YOUR TURN": letters drop in, shake, then slam away.
function yourTurnFx() {
  document.querySelector('.yt')?.remove();
  const d = document.createElement('div'); d.className = 'yt s-combo';
  let i = 0;
  const word = w => `<b class="half">${[...w].map(c => `<span style="--i:${i++}">${c}</span>`).join('')}</b>`;
  const he = window.I18N && I18N.lang === 'he';
  d.innerHTML = `<div class="w"${he ? ' dir="rtl"' : ''}>${word(he ? 'התור' : 'YOUR')}<span style="--i:4">&nbsp;</span>${word(he ? 'שלך' : 'TURN')}</div>`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 1700);
}

// On computers, size the table so the whole game fits on screen without scrolling.
// Roles and a short how-to-play, shown on the home page.
function rulesHtml() {
  const role = (cls, icon, name, team, text) => `<div class="rrole ${cls}"><div class="ricon">${icon}</div><div><b>${name}</b><div class="rteam">${team}</div><p>${text}</p></div></div>`;
  return `<div class="panel rules" style="max-width:640px;margin:0 auto 20px">
    <h2>Roles</h2>
    <div class="rroles">
      ${role('loyal', '🕊️', 'Loyalists', 'The majority', 'Pass 5 Loyal decrees, or find and eliminate the Fingler. You don\'t know who anyone is.')}
      ${role('plot', '🗡️', 'Fascists', "The Fingler's helpers", 'Pass 6 Plot decrees, or get the Fingler elected Deputy after 3 Plot decrees. Lie, blame others and protect the Fingler.')}
      ${role('fingler', '☝️', 'The Fingler', 'Secret leader of the Fascists', 'Look trustworthy and get elected Deputy once 3 Plot decrees are on the board. If you are eliminated, the Fascists lose.')}
    </div>
    <h2>Each round</h2>
    <ol class="rsteps">
      <li><b>🎩 Mayor</b><span>The Mayor nominates a Deputy. The Mayor job moves to the next player every round.</span></li>
      <li><b>🗳️ Vote</b><span>Everyone votes Ya! or Nein! on the pair. If the vote fails 3 times in a row, the top decree is enacted automatically.</span></li>
      <li><b>📜 Decrees</b><span>The Mayor draws 3 decrees, discards 1 in secret and hands 2 to the Deputy. The Deputy enacts 1 of them.</span></li>
      <li><b>⚡ Powers</b><span>Some Plot decrees give the Mayor a power: peek at the deck, investigate a player, pick the next Mayor, or eliminate a player.</span></li>
    </ol>
    <p class="muted">Talk, accuse and bluff in voice chat. Nobody can prove what cards they really got.</p>
  </div>`;
}

function fitTable() {
  const wrap = document.querySelector('.table-wrap'), log = document.getElementById('log');
  if (!wrap) return;
  if (innerWidth < 800) {
    // Phones: shrink the table so the banner, action panel, role card and table fit on one screen.
    if (log) log.style.maxHeight = '';
    const avail = innerHeight - (wrap.getBoundingClientRect().top + scrollY) - 150;
    const ratio = innerWidth < 600 ? 4 / 5 : 3 / 4; // width / height of .table-wrap
    const w = Math.max(250, Math.min(wrap.parentElement.clientWidth, avail * ratio));
    wrap.style.width = w + 'px'; wrap.style.marginLeft = wrap.style.marginRight = 'auto';
    return;
  }
  const bottom = 130; // reactions + voice bars
  const parentW = wrap.parentElement.clientWidth;
  const avail = innerHeight - (wrap.getBoundingClientRect().top + scrollY) - bottom - 40;
  const w = Math.max(480, Math.min(parentW * 0.84, avail * 4 / 3));
  wrap.style.width = w + 'px';
  if (log) log.style.maxHeight = Math.max(120, innerHeight - (log.getBoundingClientRect().top + scrollY) - bottom) + 'px';
}
let lastWide = null;
addEventListener('resize', () => { if (state && state.game && (innerWidth >= 800) !== lastWide) render(); else fitTable(); });

function banner(text) {
  const b = document.createElement('div'); b.className = 'flash'; b.textContent = text;
  document.body.appendChild(b); setTimeout(() => b.remove(), 5000);
}

function render() {
  clearInterval(render.timer);
  if (!state) return renderHome();
  roomInfo.innerHTML = `<span class="roomword">Room </span><b>${esc(state.code)}</b>`;
  if (!state.game) { window._hadGame = false; return renderLobby(); }
  renderGame();
}

function renderHome() {
  roomInfo.innerHTML = '';
  const code = new URLSearchParams(location.search).get('room') || '';
  app.innerHTML = `
    ${notice ? `<div class="panel notice" style="max-width:420px;margin:20px auto 0">${esc(notice)}</div>` : ''}
    <div class="panel" style="max-width:420px;margin:20px auto">
      <h2>Join the table</h2>
      <input id="name" placeholder="Your name" maxlength="16" autocomplete="nickname">
      <input id="code" placeholder="Room code" maxlength="4" value="${esc(code)}" style="text-transform:uppercase">
      <div class="row"><button id="join">Join room</button><button id="create" class="secondary">Create new room</button></div>
      <p class="muted">5 to 12 players (the host can raise it). One person creates a room and shares the code or link.</p>
    </div>
    ${rulesHtml()}`;
  const name = () => document.getElementById('name').value;
  document.getElementById('join').onclick = () => send({ type: 'join', name: name(), code: document.getElementById('code').value });
  document.getElementById('create').onclick = () => send({ type: 'create', name: name() });
}

const SETTINGS_UI = [
  ['chaosAfter', 'Chaos after failed votes', [[2, '2'], [3, '3'], [4, '4']], 'Top decree is enacted automatically.'],
  ['veto', 'Veto power', [[true, 'On'], [false, 'Off']], 'Unlocks after 5 Plot decrees.'],
  ['pacifistsKnow', 'Fascists know', [['all', 'Each other + Fingler'], ['fingler', 'Only the Fingler'], ['none', 'Nobody']], 'Who the Fascists see at the start.'],
  ['finglerKnows', 'Fingler knows the Fascists', [['auto', 'Small games'], ['always', 'Always'], ['never', 'Never']], 'Small games = 5 or 6 players.'],
  ['anonymousVotes', 'Votes', [[false, 'Show names'], [true, 'Anonymous']], ''],
  ['revealOnElimination', 'Reveal role when eliminated', [[false, 'No'], [true, 'Yes']], ''],
  ['anthem', 'Anthem when a Loyalist is eliminated', [[true, 'On'], [false, 'Off']], 'Playing it tells everyone the player was a Loyalist.'],
];

const fmtTime = (v) => v == 0 ? 'Off' : v < 60 ? v + 's' : Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0') + ' min';
function settingsHtml(editable) {
  const s = state.settings;
  return `<div class="setting"><div><b>Turn timer</b><div class="muted small">Random move if someone takes too long. Slide to the left for off.</div></div>
    <div class="timerrow"><input type="range" id="timerSlider" min="10" max="300" step="5" value="${s.turnTimer || 10}" ${editable ? '' : 'disabled'}>
    <b id="timerVal">${fmtTime(s.turnTimer)}</b></div></div>` + SETTINGS_UI.map(([k, label, opts, hint]) => `<div class="setting"><div><b>${label}</b>${hint ? `<div class="muted small">${hint}</div>` : ''}</div>
    <div class="seg">${opts.map(([v, t]) => `<button class="${s[k] === v ? 'on' : ''}" ${editable ? `data-set="${k}" data-val='${JSON.stringify(v)}'` : 'disabled'}>${t}</button>`).join('')}</div></div>`).join('');
}

function renderLobby() {
  const isHost = state.you === state.host;
  const link = roomLink();
  const n = state.lobby.length, loyal = Math.floor(n / 2) + 1;
  app.innerHTML = `<div class="lobby">
    <div class="panel">
      <h2>Lobby (${n}/${state.maxPlayers})</h2>
      ${isHost ? `<div class="row" style="align-items:center;margin-bottom:8px"><span class="muted" style="flex:2">Max players</span>
        <button class="secondary" data-max="-1">−</button><b style="text-align:center">${state.maxPlayers}</b><button class="secondary" data-max="1">+</button></div>` : ''}
      ${n >= 5 ? `<p class="muted">${n} players: ${loyal} Loyalists, ${n - loyal - 1} ${n - loyal - 1 === 1 ? 'Fascist' : 'Fascists'} and the Fingler.</p>` : ''}
      <p class="muted">Share this link: <br><b style="word-break:break-all">${esc(link)}</b></p>
      <div class="row"><button class="secondary" id="copy">Copy link</button><button class="secondary" data-open-look>👤 Profile picture & looks</button></div>
      <div class="players" style="margin:12px 0">${state.lobby.map(p => `
        <div class="player ${p.id === state.you ? 'me' : ''}" data-seat="${p.id}"><div class="lavatar pfp" ${avatarStyle(p.id)}>${avatars[p.id] ? '' : esc(p.name[0].toUpperCase())}</div><div class="name">${esc(p.name)}</div>
        <div class="badges">${p.bot ? `<span class="badge bot">🤖 ${p.bot[0].toUpperCase() + p.bot.slice(1)}</span>` : ''}${p.bot && isHost ? `<button class="xbtn edit" data-renamebot="${p.id}" title="Rename bot">✏️</button><button class="xbtn" data-rmbot="${p.id}" title="Remove bot">✕</button>` : ''}${p.id === state.host ? '<span class="badge mayor">Host</span>' : ''}${state.voice.includes(p.id) ? '<span class="badge">🎙️</span>' : ''}${p.online ? '' : '<span class="badge">offline</span>'}</div></div>`).join('')}
      </div>
      ${isHost ? `<div class="botadd"><b>Add a bot</b><div class="seg">${['easy', 'normal', 'smart'].map(l => `<button class="${botLevel === l ? 'on' : ''}" data-botlevel="${l}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
        <button class="secondary" id="addBot" ${n >= state.maxPlayers ? 'disabled' : ''}>🤖 Add bot</button></div>` : ''}
      ${isHost ? `<button id="start" ${n < 5 ? 'disabled' : ''}>Start game</button>
        ${n < 5 ? `<p class="muted">Need ${5 - n} more player(s).</p>` : ''}`
      : '<p class="muted">Waiting for the host to start…</p>'}
      <button class="secondary" id="leave" style="margin-top:8px">Leave room</button>
    </div>
    <div class="panel"><h2>Game settings</h2>${isHost ? '' : '<p class="muted small">Only the host can change these.</p>'}${settingsHtml(isHost)}</div>
  </div>`;
  document.getElementById('copy').onclick = () => navigator.clipboard?.writeText(link).then(() => toast('Link copied'));
  document.getElementById('leave').onclick = () => send({ type: 'leave' });
  if (isHost) document.getElementById('start').onclick = () => send({ type: 'start' });
  document.getElementById('addBot')?.addEventListener('click', () => send({ type: 'addBot', level: botLevel }));
  document.querySelectorAll('[data-botlevel]').forEach(b => b.onclick = () => { botLevel = b.dataset.botlevel; localStorage.setItem('fingler-botlevel', botLevel); render(); });
  document.querySelectorAll('[data-renamebot]').forEach(b => b.onclick = () => {
    const bot = state.lobby.find(p => p.id === b.dataset.renamebot);
    const nn = prompt('New name for this bot (up to 16 characters):', bot.name);
    if (nn && nn.trim()) send({ type: 'renameBot', id: bot.id, name: nn.trim() });
  });
  document.querySelectorAll('[data-rmbot]').forEach(b => b.onclick = () => send({ type: 'removeBot', id: b.dataset.rmbot }));
  document.querySelectorAll('[data-max]').forEach(b => b.onclick = () => send({ type: 'setMax', value: state.maxPlayers + Number(b.dataset.max) }));
  const ts = document.getElementById('timerSlider');
  if (ts && isHost) {
    const val = () => (+ts.value <= 10 ? 0 : Math.max(15, +ts.value)); // far left = off
    ts.oninput = () => { document.getElementById('timerVal').textContent = fmtTime(val()); };
    ts.onchange = () => send({ type: 'settings', settings: { turnTimer: val() } });
  }
  document.querySelectorAll('[data-set]').forEach(b => b.onclick = () => send({ type: 'settings', settings: { [b.dataset.set]: JSON.parse(b.dataset.val) } }));
}

// Animation clock: how long since a value last changed, so re-renders don't restart animations.
const fxClock = {};
function since(key, val) {
  const r = fxClock[key];
  if (!r || r.v !== val) fxClock[key] = { v: val, t: r ? Date.now() : 0 };
  return Date.now() - fxClock[key].t;
}
const anim = (ms, delay = 0) => ms < 2000 ? ` style="--d:${delay - ms}ms"` : '';

function boardHtml(g) {
  const lMs = since('loyal', g.loyalDecrees), pMs = since('plot', g.plotDecrees);
  const loyal = Array.from({ length: 5 }, (_, i) =>
    `<div class="slot ${i < g.loyalDecrees ? 'filled' : ''}${i === g.loyalDecrees - 1 && lMs < 2000 ? ' flipin' : ''}"${i === g.loyalDecrees - 1 ? anim(lMs) : ''}>${i < g.loyalDecrees ? '🕊️' : i === 4 ? '🏆' : ''}</div>`).join('');
  const plot = Array.from({ length: 6 }, (_, i) =>
    `<div class="slot ${i < g.plotDecrees ? 'filled' : ''}${i === g.plotDecrees - 1 && pMs < 2000 ? ' flipin' : ''}"${i === g.plotDecrees - 1 ? anim(pMs) : ''} title="${POWER[g.powers[i]] || ''}">${i < g.plotDecrees ? '🗡️' : i === 5 ? '🏆' : (POWER_ICON[g.powers[i]] || '')}</div>`).join('');
  const chaos = g.settings.chaosAfter;
  return `<div class="board">
    <div class="label loyal">Loyal decrees</div><div class="track loyal">${loyal}</div>
    <div class="label plot">Plot decrees</div><div class="track plot">${plot}</div>
    <div class="tracker">Failed votes ${Array.from({ length: chaos }, (_, i) => `<span class="dot ${i < g.tracker ? 'on' : ''}"></span>`).join('')}
      <span class="piles">🂠 ${g.deckCount} · 🗑️ ${g.discardCount}</span></div>
  </div>`;
}

function roleCard(me, g) {
  const allies = g.players.filter(p => p.id !== me.id && p.role && p.role !== 'loyal' && p.alive !== undefined && (me.role !== 'loyal'));
  const allyText = me.role === 'loyal' ? 'Pass Loyal decrees and stop the Fingler.'
    : allies.length ? 'Your side: ' + allies.map(p => `${esc(p.name)} (${ROLE[p.role]})`).join(', ')
    : 'You don\'t know who is on your side.';
  return `<div class="panel role ${roleShown ? me.role : 'hidden'}" id="role">
    ${roleShown ? `<div class="big">${ROLE[me.role]}</div>
      <div>${me.role === 'loyal' ? 'Team Loyalists' : 'Team Fascists (the Fingler\'s side)'}</div><div class="small">${allyText}</div>
      <div class="small">Tap to hide</div>`
    : '<div class="big">🂠 Your secret role</div><div class="small">Tap to reveal your role and your allies (keep your screen private)</div>'}
  </div>`;
}

// What is happening right now, in one line, plus whether it's my move.
function turnInfo(g, me) {
  const mayor = g.players.find(p => p.mayor), deputy = g.players.find(p => p.deputy);
  const M = `<b>${esc(mayor.name)}</b> (Mayor)`, D = deputy ? `<b>${esc(deputy.name)}</b> (Deputy)` : '';
  const T = {
    nominate: ['Nominate a Deputy: tap a glowing seat', `${M} is nominating a Deputy`],
    vote: ['Vote on the new government', `Everyone is voting on ${M} and ${D}`],
    mayorDiscard: ['Discard one of 3 decrees', `${M} is choosing decrees`],
    deputyEnact: ['Enact one of 2 decrees', `${D} is enacting a decree`],
    vetoReply: ['The Deputy asks for a veto', `${M} is deciding on a veto`],
    peek: ['Peek at the next 3 decrees', `${M} is peeking at the next decrees`],
    investigate: ['Investigate a player: tap a glowing seat', `${M} is choosing who to investigate`],
    investigateResult: ['Read your investigation', `${M} is reading an investigation`],
    special: ['Pick the next Mayor: tap a glowing seat', `${M} is calling a special election`],
    execute: ['Eliminate a player: tap a glowing seat', `${M} is choosing who to eliminate`],
  }[g.phase];
  if (!T) return { mine: false, html: '' };
  const mine = me.alive && g.actors.includes(me.id);
  return { mine, html: mine ? `🎯 Your turn: ${T[0]}` : `⏳ ${T[1]}` };
}

let pick = null; // {action, ids} when the current player must choose a player
function actionPanel(g, me) {
  pick = null;
  const mayor = g.players.find(p => p.mayor), deputy = g.players.find(p => p.deputy);
  const isMayor = me.mayor, isDeputy = me.deputy;
  const hMs = since('hand', g.phase + ':' + (g.hand || []).join('') + ':' + (g.peeked || []).join(''));
  const deal = i => hMs < 2000 ? ' deal' : '';
  const cards = (hand, action) => `<div class="hand">${hand.map((c, i) =>
    `<div class="card ${c}${deal(i)}"${anim(hMs, i * 140)} data-card="${i}" data-action="${action}"><span class="sym">${c === 'L' ? '🕊️' : '🗡️'}</span>${c === 'L' ? 'LOYAL' : 'PLOT'}</div>`).join('')}</div>`;
  const others = (filter) => g.players.filter(p => p.alive && p.id !== me.id && (!filter || filter(p))).map(p => p.id);
  if (!me.alive && g.phase !== 'over') return `<div class="panel"><h2>💀 You were eliminated</h2><p class="muted">You can watch and listen, but don't reveal anything!</p></div>`;

  switch (g.phase) {
    case 'nominate':
      if (isMayor) pick = { action: 'nominate', ids: g.eligible };
      return '';
    case 'vote': {
      const alive = g.players.filter(p => p.alive), done = alive.filter(p => p.voted).length;
      return `<div class="panel action ballot">
        <div class="ballot-title">🗳️ Vote on the new government</div>
        <div class="gov"><span class="gchip mayor">🎩 <small>Mayor</small> ${esc(mayor.name)}</span><span class="gplus">+</span><span class="gchip deputy">📜 <small>Deputy</small> ${esc(deputy.name)}</span></div>
        <div class="vbtns"><button data-vote="1" class="vb ya ${g.myVote === true ? 'chosen' : ''}"><span>👍</span>Ya!</button><button data-vote="0" class="vb nein ${g.myVote === false ? 'chosen' : ''}"><span>👎</span>Nein!</button></div>
        ${g.myVote !== undefined ? `<p class="myvote">You voted <b>${g.myVote ? 'Ya!' : 'Nein!'}</b>. You can change it until everyone votes.</p>` : ''}
        <div class="vmeter"><div class="vcount"><b>${done}</b><span>/ ${alive.length}</span> voted</div>
          <div class="vsegs">${alive.map((p, k) => `<i class="${k < done ? 'on' : ''}"></i>`).join('')}</div></div></div>`;
    }
    case 'mayorDiscard':
      if (isMayor) return `<div class="panel action"><h2>Tap a decree to discard it</h2>${cards(g.hand, 'discard')}<p class="muted">The other two go to ${esc(deputy.name)}.</p></div>`;
      return '';
    case 'deputyEnact':
      if (isDeputy) return `<div class="panel action"><h2>Tap a decree to enact it</h2>${cards(g.hand, 'enact')}
        ${g.vetoAvailable ? '<button class="secondary" data-veto>Ask to veto both</button>' : ''}</div>`;
      return '';
    case 'vetoReply':
      if (isMayor) return `<div class="panel action"><h2>${esc(deputy.name)} wants to veto</h2>
        <div class="row"><button data-vetoreply="1">Agree (discard both)</button><button class="secondary" data-vetoreply="0">Refuse</button></div></div>`;
      return '';
    case 'peek':
      if (isMayor) return `<div class="panel action"><h2>Next 3 decrees (top first)</h2>
        <div class="hand">${g.peeked.map((c, i) => `<div class="card static ${c}${deal(i)}"${anim(hMs, i * 140)}><span class="sym">${c === 'L' ? '🕊️' : '🗡️'}</span></div>`).join('')}</div>
        <button data-done>Done</button></div>`;
      return '';
    case 'investigate':
      if (isMayor) pick = { action: 'investigate', ids: others(p => !p.investigated) };
      return '';
    case 'investigateResult':
      if (g.investigation) {
        const t = g.players.find(p => p.id === g.investigation.target);
        return `<div class="panel action"><h2>${esc(t.name)} is on team ${g.investigation.team === 'loyal' ? '🕊️ Loyalists' : '🗡️ Fascists (Fingler\'s side)'}</h2>
          <p class="muted">Only you see this. Share it (or lie) as you like.</p><button data-done>Done</button></div>`;
      }
      return '';
    case 'special':
      if (isMayor) pick = { action: 'special', ids: others() };
      return '';
    case 'execute':
      if (isMayor) pick = { action: 'execute', ids: others() };
      return '';
    case 'over':
      return `<div class="panel"><div class="winner ${g.winner}">${g.winner === 'loyal' ? '🕊️ Loyalists win!' : '🗡️ Fascists win!'}</div>
        <p style="text-align:center">${esc(g.winReason)}</p>
        ${state.you === state.host ? '<button data-again style="width:100%">Play again (same room)</button>' : '<p class="muted" style="text-align:center">The host can start a new game.</p>'}</div>`;
  }
  return '';
}

function seatHtml(p, g, me, angle) {
  const pickable = pick && pick.ids.includes(p.id);
  const acting = g.actors.includes(p.id) && g.phase !== 'vote';
  const narrow = innerWidth < 600, big = p.mayor || p.deputy;
  // Mayor and Deputy sit a little further out so their big labels stay off the board.
  const x = 50 + (narrow ? (big ? 40 : 38) : (big ? 47 : 46)) * Math.cos(angle), y = 50 + (big ? 47 : 44) * Math.sin(angle);
  const lv = g.lastVotes && p.id in g.lastVotes && g.phase !== 'vote' ? (g.lastVotes[p.id] ? 'aye' : 'nay') : '';
  const online = state.lobby.find(l => l.id === p.id)?.online;
  const showRole = p.role && (g.phase === 'over' || (roleShown && p.id !== me.id) || (!p.alive && g.settings.revealOnElimination));
  const job = p.mayor ? '<div class="job mayor">🎩 Mayor</div>' : p.deputy ? '<div class="job deputy">📜 Deputy</div>'
    : p.termLimited && g.phase === 'nominate' ? '<div class="job limited">Term-limited</div>' : '';
  const office = p.mayor ? 'office mayor-seat' : p.deputy ? 'office deputy-seat' : '';
  const pic = avatars[p.id];
  return `<div class="seat ${office} ${p.id === me.id ? 'me' : ''} ${p.alive ? '' : 'dead'} ${pickable ? 'pickable' : ''} ${acting ? 'acting' : ''}"
      style="left:${x}%;top:${y}%" data-seat="${p.id}" ${pickable ? `data-pick="${p.id}"` : ''}>
    <div class="avatar pfp ${showRole ? 'r-' + p.role : ''}" ${pic ? avatarStyle(p.id) : ''}><span class="chair" style="--a:${(angle * 180 / Math.PI + 90).toFixed(1)}deg"></span>${!p.alive ? '<span class="skull">💀</span>' : pic ? '' : esc(p.name[0].toUpperCase())}
      ${g.phase === 'vote' && p.alive ? `<span class="vbubble ${p.voted ? 'done' : ''}">${p.voted ? '✔' : '…'}</span>` : ''}
      ${lv ? `<span class="vbubble ${lv}">${lv === 'aye' ? '👍' : '👎'}</span>` : ''}
      ${state.voice.includes(p.id) ? `<span class="mic">${p.id !== me.id && Voice.volOf(p.id) === 0 ? '🔇' : '🎙️'}</span>` : ''}
    </div>
    ${office ? job : ''}<div class="sname">${esc(p.name)}${p.id === me.id ? ' (you)' : ''}${online ? '' : ' ⚠️'}</div>
    ${office ? '' : job}${showRole ? `<div class="job r-${p.role}">${ROLE[p.role]}</div>` : ''}
  </div>`;
}

const LOG_ICON = { round: '🎩', nominate: '📜', pass: '✅', fail: '❌', loyal: '🕊️', plot: '🗡️', power: '⚡', investigate: '🔍',
  special: '🗳️', execute: '💀', veto: '✋', info: 'ℹ️', timer: '⏰', over: '🏆' };
const bold = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function historyHtml(g) {
  // Group entries into rounds, newest round at the bottom.
  const rounds = [];
  for (const e of g.log) {
    if (typeof e === 'string') { rounds.length ? rounds[rounds.length - 1].items.push({ k: 'info', t: e }) : rounds.push({ head: null, items: [{ k: 'info', t: e }] }); continue; }
    if (e.k === 'round' || !rounds.length) rounds.push({ r: e.r, head: e.k === 'round' ? e : null, items: [] });
    if (e.k !== 'round') rounds[rounds.length - 1].items.push(e);
  }
  return rounds.map((rd, i) => `<div class="round ${i === rounds.length - 1 ? 'current' : ''}">
    ${rd.head ? `<div class="rhead"><span>Round ${rd.r}</span>${LOG_ICON.round} ${bold(rd.head.t)}</div>` : ''}
    ${rd.items.map(e => `<div class="le k-${e.k}"><span class="li">${LOG_ICON[e.k] || '•'}</span><div>${bold(e.t)}
      ${e.v ? `<div class="votes"><span class="vj">👍 ${e.v.ja.map(esc).join(', ') || '—'}</span><span class="vn">👎 ${e.v.nein.map(esc).join(', ') || '—'}</span></div>` : ''}</div></div>`).join('')}
  </div>`).join('');
}

function renderGame() {
  const g = state.game;
  const me = g.players.find(p => p.id === state.you);
  if (!me) { app.innerHTML = '<div class="panel">A game is in progress in this room.</div>'; return; }
  const actionHtml = actionPanel(g, me);
  const turn = turnInfo(g, me);
  // Seat everyone around the table with me at the bottom.
  const n = g.players.length, myIdx = g.players.indexOf(me);
  const seats = g.players.map((p, i) => seatHtml(p, g, me, Math.PI / 2 + 2 * Math.PI * ((i - myIdx + n) % n) / n)).join('');
  const wide = innerWidth >= 800; lastWide = wide;
  if (!window._hadGame) { window._hadGame = true; scrollTo(0, 0); }
  app.innerHTML = `
    ${turn.html ? `<div class="turn ${turn.mine ? 'mine' : ''}">${turn.html}<span id="clock"></span></div>` : ''}
    <div class="layout">
      <div>
        ${wide ? '' : actionHtml}${wide ? '' : roleCard(me, g)}
        <div class="table-wrap n${Math.min(n, 20)}"><div class="table">${boardHtml(g)}</div>${seats}</div>
      </div>
      <div class="side">${wide ? actionHtml + roleCard(me, g) : ''}<div class="panel"><h2>History</h2><div class="log" id="log">${historyHtml(g)}</div></div></div>
    </div>`;
  const log = document.getElementById('log'); fitTable(); log.scrollTop = log.scrollHeight;
  if (g.deadline) {
    const tick = () => {
      const s = Math.max(0, Math.ceil((g.deadline - Date.now()) / 1000));
      const c = document.getElementById('clock'); if (c) { c.textContent = ` ⏱ ${s}s`; c.className = s <= 10 ? 'low' : ''; }
    };
    tick(); render.timer = setInterval(tick, 500);
  }
}

app.addEventListener('click', (e) => {
  const el = e.target.closest('button,[data-pick],[data-card],#role');
  if (!el) return;
  if (window.__longPressed && Date.now() - window.__longPressed < 800) return; // long-press opened the volume menu
  Sound.play('click');
  const d = el.dataset;
  if (el.id === 'role') { roleShown = !roleShown; return render(); }
  if (d.openLook !== undefined) return Social.openLook();
  if (d.pick && pick) {
    const name = state.game.players.find(p => p.id === d.pick).name;
    if (pick.action === 'execute' && !confirm(`Eliminate ${name}?`)) return;
    return act(pick.action, d.pick);
  }
  if (d.card !== undefined) {
    if (el.classList.contains('go')) return;
    el.classList.add('go'); Sound.play('click');
    return setTimeout(() => act(d.action, Number(d.card)), 320);
  }
  if (d.vote !== undefined) { Sound.play(d.vote === '1' ? 'voteYes' : 'voteNo'); return act('vote', d.vote === '1'); }
  if (d.veto !== undefined) return act('veto');
  if (d.vetoreply !== undefined) return act('vetoReply', d.vetoreply === '1');
  if (d.done !== undefined) return act('done');
  if (d.again !== undefined) return send({ type: 'start' });
});

// Settings menu (⚙️): sound, looks, volumes, room link, leave.
function closeMenu() { document.getElementById('menuModal')?.remove(); }
function openHelp() {
  const m = document.createElement('div'); m.id = 'helpModal'; m.className = 'modal';
  m.innerHTML = `<div class="panel modal-body help"><div class="chathead"><h2>📖 How to play</h2><button class="icon" data-close title="Close">✕</button></div>${rulesHtml()}</div>`;
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); };
}
function openMenu() {
  closeMenu();
  const inRoom = !!(state && state.code), g = state && state.game, inGame = g && g.phase !== 'over';
  const m = document.createElement('div'); m.id = 'menuModal'; m.className = 'modal';
  m.innerHTML = `<div class="panel modal-body menu">
    <div class="chathead"><h2>⚙️ Settings</h2><button class="icon" data-close title="Close">✕</button></div>
    <div class="menurow"><span>🎵 Music</span><button class="seg1 ${Sound.prefs.music ? 'on' : ''}" id="sMusic">${Sound.prefs.music ? 'On' : 'Off'}</button></div>
    <div class="menurow"><span>🔊 Sound effects</span><button class="seg1 ${Sound.prefs.sfx ? 'on' : ''}" id="sSfx">${Sound.prefs.sfx ? 'On' : 'Off'}</button></div>
    <div class="menurow"><span>🔉 Game volume</span><input type="range" id="sVol" min="0" max="1" step="0.05" value="${Sound.prefs.volume}"></div>
    <button class="secondary menubtn" id="mHelp">📖 How to play</button>
    <button class="secondary menubtn" id="mLook">🎨 Profile picture & looks</button>
    ${inRoom ? `<button class="secondary menubtn" id="mVol">🎚️ Player volumes</button>
    <button class="secondary menubtn" id="mLink">🔗 Copy room link</button>
    <button class="danger menubtn" id="mLeave">🚪 Leave room</button>
    ${inGame ? '<p class="muted small">If you leave mid-game, a bot takes over your seat.</p>' : ''}` : ''}
  </div>`;
  document.body.appendChild(m);
  m.onclick = e => { if (e.target === m || e.target.closest('[data-close]')) closeMenu(); };
  m.querySelector('#sMusic').onclick = () => { Sound.set('music', !Sound.prefs.music); openMenu(); };
  m.querySelector('#sSfx').onclick = () => { Sound.set('sfx', !Sound.prefs.sfx); openMenu(); };
  m.querySelector('#sVol').oninput = e => Sound.set('volume', Number(e.target.value));
  m.querySelector('#mLook').onclick = () => { closeMenu(); Social.openLook(); };
  m.querySelector('#mHelp').onclick = () => { closeMenu(); openHelp(); };
  if (!inRoom) return;
  m.querySelector('#mVol').onclick = () => { closeMenu(); Voice.openMixer(); };
  m.querySelector('#mLink').onclick = () => { navigator.clipboard?.writeText(roomLink()); toast('Room link copied'); };
  m.querySelector('#mLeave').onclick = () => {
    if (!confirm(inGame ? 'Leave this game? A bot will take over your seat.' : 'Leave this room?')) return;
    closeMenu(); send({ type: 'leave' });
  };
}
document.getElementById('menuBtn').onclick = openMenu;
// Esc closes whatever is open.
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.modal').forEach(x => x.remove());
  document.getElementById('volPop')?.remove();
  document.getElementById('chatClose')?.click();
});
connect();
