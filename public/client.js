// Secret Fingler browser client.
const app = document.getElementById('app');
const roomInfo = document.getElementById('roomInfo');
var state = null; let ws, roleShown = false;
const saved = () => JSON.parse(localStorage.getItem('fingler') || 'null');

const ROLE = { loyal: 'Loyalist', pacifist: 'Pacifist', fingler: 'The Fingler' };
const POWER = { peek: 'Peek', investigate: 'Investigate', special: 'Special election', execute: 'Eliminate' };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3000);
}

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    const s = saved();
    const urlCode = new URLSearchParams(location.search).get('room');
    if (s && (!urlCode || urlCode.toUpperCase() === s.code)) ws.send(JSON.stringify({ type: 'resume', code: s.code, token: s.token }));
    else render();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'joined') {
      localStorage.setItem('fingler', JSON.stringify({ code: m.code, token: m.token }));
      history.replaceState(null, '', '?room=' + m.code);
      Voice.onReconnect();
    } else if (m.type === 'state') { state = m; render(); Voice.ui(); }
    else if (['voicePeers', 'signal', 'voiceLeft'].includes(m.type)) Voice.onMessage(m).catch(console.error);
    else if (m.type === 'error') toast(m.message);
    else if (m.type === 'resumeFailed' || m.type === 'left') {
      Voice.reset(); localStorage.removeItem('fingler'); state = null; Voice.ui(); history.replaceState(null, '', '/'); render();
    }
  };
  ws.onclose = () => { toast('Connection lost, reconnecting…'); setTimeout(connect, 1500); };
}
var send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const act = (action, arg) => send({ type: 'act', action, arg });

function render() {
  if (!state) return renderHome();
  roomInfo.innerHTML = `Room <b>${esc(state.code)}</b>`;
  if (!state.game) return renderLobby();
  renderGame();
}

function renderHome() {
  roomInfo.innerHTML = '';
  const code = new URLSearchParams(location.search).get('room') || '';
  app.innerHTML = `
    <div class="panel" style="max-width:420px;margin:20px auto">
      <h2>Join the table</h2>
      <input id="name" placeholder="Your name" maxlength="16" autocomplete="nickname">
      <input id="code" placeholder="Room code" maxlength="4" value="${esc(code)}" style="text-transform:uppercase">
      <div class="row"><button id="join">Join room</button><button id="create" class="secondary">Create new room</button></div>
      <p class="muted">5 to 12 players (the host can raise it). One person creates a room and shares the code or link.</p>
    </div>`;
  const name = () => document.getElementById('name').value;
  document.getElementById('join').onclick = () => send({ type: 'join', name: name(), code: document.getElementById('code').value });
  document.getElementById('create').onclick = () => send({ type: 'create', name: name() });
}

function renderLobby() {
  const isHost = state.you === state.host;
  const link = location.origin + '/?room=' + state.code;
  app.innerHTML = `
    <div class="panel" style="max-width:520px;margin:12px auto">
      <h2>Lobby (${state.lobby.length}/${state.maxPlayers})</h2>
      ${isHost ? `<div class="row" style="align-items:center;margin-bottom:8px"><span class="muted" style="flex:2">Max players</span>
        <button class="secondary" data-max="-1">−</button><b style="text-align:center">${state.maxPlayers}</b><button class="secondary" data-max="1">+</button></div>` : ''}
      ${state.lobby.length >= 5 ? `<p class="muted">${state.lobby.length} players: ${Math.floor(state.lobby.length / 2) + 1} Loyalists, ${state.lobby.length - Math.floor(state.lobby.length / 2) - 2} Pacifist(s) and the Fingler.</p>` : ''}
      <p class="muted">Share this link: <br><b style="word-break:break-all">${esc(link)}</b></p>
      <button class="secondary" id="copy">Copy link</button>
      <div class="players" style="margin:12px 0">${state.lobby.map(p => `
        <div class="player ${p.id === state.you ? 'me' : ''}"><div class="name">${esc(p.name)}</div>
        <div class="badges">${p.id === state.host ? '<span class="badge mayor">Host</span>' : ''}${state.voice.includes(p.id) ? '<span class="badge">🎙️</span>' : ''}${p.online ? '' : '<span class="badge">offline</span>'}</div></div>`).join('')}
      </div>
      ${isHost ? `<button id="start" ${state.lobby.length < 5 ? 'disabled' : ''}>Start game</button>
        ${state.lobby.length < 5 ? `<p class="muted">Need ${5 - state.lobby.length} more player(s).</p>` : ''}`
      : '<p class="muted">Waiting for the host to start…</p>'}
      <button class="secondary" id="leave" style="margin-top:8px">Leave room</button>
    </div>`;
  document.getElementById('copy').onclick = () => navigator.clipboard?.writeText(link).then(() => toast('Link copied'));
  document.getElementById('leave').onclick = () => send({ type: 'leave' });
  if (isHost) document.getElementById('start').onclick = () => send({ type: 'start' });
  document.querySelectorAll('[data-max]').forEach(b => b.onclick = () => send({ type: 'setMax', value: state.maxPlayers + Number(b.dataset.max) }));
}

function boards(g) {
  const loyal = Array.from({ length: 5 }, (_, i) =>
    `<div class="slot ${i < g.loyalDecrees ? 'filled' : ''}">${i < g.loyalDecrees ? '🕊️' : i === 4 ? 'Loyalists win' : ''}</div>`).join('');
  const plot = Array.from({ length: 6 }, (_, i) =>
    `<div class="slot ${i < g.plotDecrees ? 'filled' : ''}">${i < g.plotDecrees ? '🗡️' : i === 5 ? 'Pacifists win' : (POWER[g.powers[i]] || '')}</div>`).join('');
  return `<div class="panel">
    <div class="label loyal">Loyal decrees</div><div class="track loyal">${loyal}</div>
    <div class="label plot">Plot decrees</div><div class="track plot">${plot}</div>
    <div class="tracker">Failed votes: ${[0, 1, 2].map(i => `<span class="dot ${i < g.tracker ? 'on' : ''}"></span>`).join('')}
      <span style="margin-left:auto">Pile ${g.deckCount} · Discard ${g.discardCount}</span></div>
    ${g.plotDecrees >= 3 && g.phase !== 'over' ? '<p class="muted" style="margin:6px 0 0">⚠️ Electing the Fingler as Deputy now wins it for the Pacifists.</p>' : ''}
  </div>`;
}

function roleCard(me, g) {
  const allies = g.players.filter(p => p.id !== me.id && p.role && p.role !== 'loyal');
  const allyText = me.role === 'loyal' ? 'Find and stop the Fingler.'
    : allies.length ? 'Your allies: ' + allies.map(p => `${esc(p.name)} (${ROLE[p.role]})`).join(', ')
    : 'You don\'t know who your allies are.';
  return `<div class="panel role ${roleShown ? me.role : 'hidden'}" id="role">
    ${roleShown ? `<div class="big">${ROLE[me.role]}</div>
      <div>${me.role === 'loyal' ? 'Team Loyalists' : 'Team Pacifists (the Fingler\'s side)'}</div><div class="muted" style="color:#fff">${allyText}</div>
      <div class="muted" style="color:#fff">Tap to hide</div>`
    : '<div class="big">Your secret role</div><div class="muted">Tap to reveal (keep your screen private)</div>'}
  </div>`;
}

let pick = null; // {action, ids} when the current player must choose a player
function actionPanel(g, me) {
  pick = null;
  const mayor = g.players.find(p => p.mayor), deputy = g.players.find(p => p.deputy);
  const isMayor = me.mayor, isDeputy = me.deputy;
  const cards = (hand, action) => `<div class="hand">${hand.map((c, i) =>
    `<div class="card ${c}" data-card="${i}" data-action="${action}"><span class="sym">${c === 'L' ? '🕊️' : '🗡️'}</span>${c === 'L' ? 'LOYAL' : 'PLOT'}</div>`).join('')}</div>`;
  const others = (filter) => g.players.filter(p => p.alive && p.id !== me.id && (!filter || filter(p))).map(p => p.id);
  if (!me.alive && g.phase !== 'over') return `<div class="panel"><h2>You were eliminated</h2><p class="muted">You can watch, but don't reveal anything!</p></div>`;

  switch (g.phase) {
    case 'nominate':
      if (isMayor) { pick = { action: 'nominate', ids: g.eligible }; return panel('You are Mayor', 'Tap a highlighted player to nominate them as Deputy.'); }
      return panel('Nomination', `${esc(mayor.name)} is choosing a Deputy.`);
    case 'vote':
      return `<div class="panel action"><h2>Vote: ${esc(mayor.name)} as Mayor, ${esc(deputy.name)} as Deputy</h2>
        ${g.myVote !== undefined ? `<p>You voted <b>${g.myVote ? 'Aye' : 'Nay'}</b>. You can change it until everyone votes.</p>` : ''}
        <div class="row"><button data-vote="1">👍 Aye</button><button data-vote="0" class="secondary">👎 Nay</button></div>
        <p class="muted">${g.players.filter(p => p.voted).length}/${g.players.filter(p => p.alive).length} voted</p></div>`;
    case 'mayorDiscard':
      if (isMayor) return `<div class="panel action"><h2>Discard one decree</h2>${cards(g.hand, 'discard')}<p class="muted">The other two go to ${esc(deputy.name)}.</p></div>`;
      return panel('Legislating', `${esc(mayor.name)} is looking at 3 decrees.`);
    case 'deputyEnact':
      if (isDeputy) return `<div class="panel action"><h2>Enact one decree</h2>${cards(g.hand, 'enact')}
        ${g.vetoAvailable ? '<button class="secondary" data-veto>Ask to veto both</button>' : ''}</div>`;
      return panel('Legislating', `${esc(deputy.name)} is choosing a decree to enact.`);
    case 'vetoReply':
      if (isMayor) return `<div class="panel action"><h2>${esc(deputy.name)} wants to veto</h2>
        <div class="row"><button data-vetoreply="1">Agree (discard both)</button><button class="secondary" data-vetoreply="0">Refuse</button></div></div>`;
      return panel('Veto requested', `${esc(mayor.name)} is deciding on the veto.`);
    case 'peek':
      if (isMayor) return `<div class="panel action"><h2>Next 3 decrees (top first)</h2>
        <div class="hand">${g.peeked.map(c => `<div class="card static ${c}"><span class="sym">${c === 'L' ? '🕊️' : '🗡️'}</span></div>`).join('')}</div>
        <button data-done>Done</button></div>`;
      return panel('Peek', `${esc(mayor.name)} is peeking at the next 3 decrees.`);
    case 'investigate':
      if (isMayor) { pick = { action: 'investigate', ids: others(p => !p.investigated) }; return panel('Investigate', 'Tap a player to see their team.'); }
      return panel('Investigation', `${esc(mayor.name)} is choosing who to investigate.`);
    case 'investigateResult':
      if (g.investigation) {
        const t = g.players.find(p => p.id === g.investigation.target);
        return `<div class="panel action"><h2>${esc(t.name)} is on team ${g.investigation.team === 'loyal' ? '🕊️ Loyalists' : '🗡️ Pacifists (Fingler\'s side)'}</h2>
          <p class="muted">Only you see this. Share it (or lie) as you like.</p><button data-done>Done</button></div>`;
      }
      return panel('Investigation', `${esc(mayor.name)} is reading the result.`);
    case 'special':
      if (isMayor) { pick = { action: 'special', ids: others() }; return panel('Special election', 'Tap a player to make them the next Mayor.'); }
      return panel('Special election', `${esc(mayor.name)} is picking the next Mayor.`);
    case 'execute':
      if (isMayor) { pick = { action: 'execute', ids: others() }; return panel('Eliminate', 'Tap a player to eliminate them.'); }
      return panel('Elimination', `${esc(mayor.name)} is choosing who to eliminate.`);
    case 'over':
      return `<div class="panel"><div class="winner ${g.winner}">${g.winner === 'loyal' ? '🕊️ Loyalists win!' : '🗡️ Pacifists win!'}</div>
        <p style="text-align:center">${esc(g.winReason)}</p>
        ${state.you === state.host ? '<button data-again style="width:100%">Play again (same room)</button>' : '<p class="muted" style="text-align:center">The host can start a new game.</p>'}</div>`;
  }
  return '';
}
const panel = (t, s) => `<div class="panel action"><h2>${t}</h2><p class="muted">${s}</p></div>`;

function renderGame() {
  const g = state.game;
  const me = g.players.find(p => p.id === state.you);
  if (!me) { app.innerHTML = '<div class="panel">A game is in progress in this room.</div>'; return; }
  const actionHtml = actionPanel(g, me);
  const players = g.players.map(p => {
    const lastVote = g.lastVotes && p.id in g.lastVotes && g.phase !== 'vote'
      ? `<span class="badge ${g.lastVotes[p.id] ? 'aye' : 'nay'}">${g.lastVotes[p.id] ? 'Aye' : 'Nay'}</span>` : '';
    const pickable = pick && pick.ids.includes(p.id);
    return `<div class="player ${p.id === me.id ? 'me' : ''} ${p.alive ? '' : 'dead'} ${pickable ? 'pickable' : ''}" ${pickable ? `data-pick="${p.id}"` : ''}>
      <div class="name">${esc(p.name)}${p.id === me.id ? ' (you)' : ''}</div>
      <div class="badges">
        ${p.mayor ? '<span class="badge mayor">Mayor</span>' : ''}${p.deputy ? '<span class="badge deputy">Deputy</span>' : ''}
        ${p.termLimited && g.phase === 'nominate' ? '<span class="badge">Term-limited</span>' : ''}
        ${p.role && (p.id !== me.id || g.phase === 'over') ? `<span class="badge ${p.role}">${ROLE[p.role]}</span>` : ''}
        ${p.voted ? '<span class="badge">voted</span>' : ''}${lastVote}${state.voice.includes(p.id) ? '<span class="badge">🎙️</span>' : ''}
        ${state.lobby.find(l => l.id === p.id)?.online ? '' : '<span class="badge">offline</span>'}
      </div></div>`;
  }).join('');
  app.innerHTML = `<div class="layout">
    <div>${actionHtml}${boards(g)}<div class="panel"><h2>Players</h2><div class="players">${players}</div></div></div>
    <div>${roleCard(me, g)}<div class="panel"><h2>History</h2><div class="log" id="log">${g.log.map(l => `<div>${esc(l)}</div>`).join('')}</div></div></div>
  </div>`;
  const log = document.getElementById('log'); log.scrollTop = log.scrollHeight;
}

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-pick],[data-card],[data-vote],[data-veto],[data-vetoreply],[data-done],[data-again],#role');
  if (!el) return;
  const d = el.dataset;
  if (el.id === 'role') { roleShown = !roleShown; return render(); }
  if (d.pick && pick) {
    const name = state.game.players.find(p => p.id === d.pick).name;
    if (pick.action === 'execute' && !confirm(`Eliminate ${name}?`)) return;
    return act(pick.action, d.pick);
  }
  if (d.card !== undefined) return act(d.action, Number(d.card));
  if (d.vote !== undefined) return act('vote', d.vote === '1');
  if (d.veto !== undefined) return act('veto');
  if (d.vetoreply !== undefined) return act('vetoReply', d.vetoreply === '1');
  if (d.done !== undefined) return act('done');
  if (d.again !== undefined) return send({ type: 'start' });
});

connect();
