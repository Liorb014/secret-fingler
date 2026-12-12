// Reactions, chat, profile picture and appearance settings.
const Social = (() => {
  const REACTIONS = ['😡', '😄', '😎', '💩', '😢', '🤔', '😱', '🤣', '🤫', '👀', '🔥', '🤡', '🙏', '🫡', '🤥', '☝️'];
  const BGS = {
    dark: ['Dark', '#1d1a22'],
    midnight: ['Midnight', 'radial-gradient(ellipse at top, #1c2b4a, #0b1020 70%)'],
    wine: ['Wine', 'radial-gradient(ellipse at top, #4a1626, #1a0910 70%)'],
    forest: ['Forest', 'radial-gradient(ellipse at top, #1f3d2a, #0a1710 70%)'],
    wood: ['Wood', 'repeating-linear-gradient(90deg, #3a2716 0 40px, #33220f 40px 80px)'],
    sunset: ['Sunset', 'linear-gradient(160deg, #3b1f4a, #6b2d3a 50%, #2a1530)'],
    ocean: ['Ocean', 'linear-gradient(180deg, #0d3b4f, #06202c)'],
  };
  const FELTS = {
    green: ['Green', '#2f6b4a', '#173a28', '#6b4423'],
    blue: ['Blue', '#2c5b8a', '#132a45', '#5a4a3a'],
    red: ['Red', '#8a2c2c', '#401313', '#3a2a1a'],
    purple: ['Purple', '#5b2c8a', '#2a1345', '#c9a64a'],
    black: ['Black', '#3a3a3a', '#111', '#c9a64a'],
    gold: ['Gold', '#a8873a', '#5a4515', '#3a2a1a'],
  };
  const look = Object.assign({ bg: 'dark', felt: 'green' }, JSON.parse(localStorage.getItem('fingler-look') || '{}'));
  // Ready-made profile pictures: an emoji on a coloured gradient, drawn in the browser.
  const PRESETS = [['🦊', '#e57373'], ['🐼', '#64b5f6'], ['🐸', '#81c784'], ['🦁', '#ffb74d'], ['🐙', '#ba68c8'], ['🐯', '#4db6ac'],
    ['🦄', '#f06292'], ['🐻', '#a1887f'], ['🐤', '#fff176'], ['🐺', '#90a4ae'], ['🐵', '#ffcc80'], ['🐧', '#4fc3f7'],
    ['🦉', '#bcaaa4'], ['🐲', '#66bb6a'], ['👽', '#9ccc65'], ['🤖', '#78909c'], ['👻', '#b39ddb'], ['🤠', '#d7a86e'],
    ['🧙', '#7e57c2'], ['🕵️', '#546e7a'], ['🥷', '#455a64'], ['👑', '#ffd54f'], ['🎩', '#8d6e63'], ['☝️', '#ef5350']];
  function presetImage([emoji, color]) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, color); g.addColorStop(1, '#1d1a22');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    x.font = '76px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(emoji, 64, 70);
    return c.toDataURL('image/jpeg', 0.85);
  }
  let messages = [], unread = 0, chatOpen = false;
  const bar = document.getElementById('socialBar');

  function applyLook() {
    document.body.style.background = (BGS[look.bg] || BGS.dark)[1];
    document.body.style.backgroundAttachment = 'fixed';
    const f = FELTS[look.felt] || FELTS.green;
    document.documentElement.style.setProperty('--felt1', f[1]);
    document.documentElement.style.setProperty('--felt2', f[2]);
    document.documentElement.style.setProperty('--rim', f[3]);
    localStorage.setItem('fingler-look', JSON.stringify(look));
  }

  // Reactions + chat button bar, built once so typing isn't lost on re-render.
  function build() {
    bar.innerHTML = `
      <div id="reactRow">${REACTIONS.map(e => `<button class="react" data-emoji="${e}">${e}</button>`).join('')}</div>
      <button id="chatBtn" class="chatbtn">💬<span id="unread"></span></button>
      <div id="chatBox" class="chatbox">
        <div class="chathead"><b>Room chat</b><button class="icon" id="chatClose">✕</button></div>
        <div id="chatList" class="chatlist"></div>
        <form id="chatForm"><input id="chatInput" maxlength="300" placeholder="Say something…" autocomplete="off"><button>Send</button></form>
      </div>`;
    bar.querySelectorAll('.react').forEach(b => b.onclick = () => { Sound.play('click'); send({ type: 'react', emoji: b.dataset.emoji }); });
    document.getElementById('chatBtn').onclick = () => toggleChat(!chatOpen);
    document.getElementById('chatClose').onclick = () => toggleChat(false);
    document.getElementById('chatForm').onsubmit = (e) => {
      e.preventDefault();
      const i = document.getElementById('chatInput');
      if (i.value.trim()) send({ type: 'chat', text: i.value });
      i.value = '';
    };
  }
  function toggleChat(open) {
    chatOpen = open;
    document.getElementById('chatBox').classList.toggle('open', open);
    if (open) { unread = 0; drawChat(); document.getElementById('chatInput').focus(); }
    updateUnread();
  }
  function updateUnread() { const u = document.getElementById('unread'); u.textContent = unread ? unread : ''; u.className = unread ? 'badge-n' : ''; }
  function drawChat() {
    const list = document.getElementById('chatList');
    list.innerHTML = messages.map(m => `<div class="cmsg ${m.id === state?.you ? 'mine' : ''}">
      <span class="cav pfp" ${avatarStyle(m.id)}>${avatars[m.id] ? '' : esc(m.name[0].toUpperCase())}</span>
      <div><b>${esc(m.name)}</b><div>${esc(m.text)}</div></div></div>`).join('') || '<p class="muted">No messages yet.</p>';
    list.scrollTop = list.scrollHeight;
  }
  function addChat(m) {
    messages.push(m); if (messages.length > 150) messages.shift();
    if (chatOpen) drawChat(); else if (m.id !== state?.you) { unread++; updateUnread(); Sound.play('click'); }
    if (!chatOpen && m.id !== state?.you) bubble(m.id, m.text.length > 40 ? m.text.slice(0, 40) + '…' : m.text);
  }
  function setChat(list) { messages = list || []; unread = 0; if (chatOpen) drawChat(); updateUnread(); }

  function seatEl(id) { return document.querySelector(`[data-seat="${id}"]`); }
  function floatAt(id, html, cls) {
    const seat = seatEl(id); if (!seat) return;
    const r = seat.getBoundingClientRect();
    const f = document.createElement('div'); f.className = cls; f.innerHTML = html;
    const pad = cls === 'floatEmoji' ? 30 : 85;
    f.style.left = Math.min(innerWidth - pad, Math.max(pad, r.left + r.width / 2)) + 'px'; f.style.top = (r.top + (cls === 'floatEmoji' ? 0 : -8)) + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), cls === 'floatEmoji' ? 2600 : 4000);
  }
  function showReaction(id, emoji) { floatAt(id, emoji, 'floatEmoji'); }
  function bubble(id, text) { floatAt(id, esc(text), 'chatBubble'); }

  // Profile picture: crop to a square and shrink to 128px before sending.
  function pickPicture() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const file = inp.files[0]; if (!file) return;
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const side = Math.min(img.width, img.height);
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 128, 128);
        send({ type: 'avatar', data: c.toDataURL('image/jpeg', 0.8) });
        URL.revokeObjectURL(img.src); closeLook();
      };
      img.src = URL.createObjectURL(file);
    };
    inp.click();
  }

  function openLook() {
    closeLook();
    const m = document.createElement('div'); m.id = 'lookModal'; m.className = 'modal';
    const me = state && state.you;
    m.innerHTML = `<div class="panel modal-body">
      <div class="chathead"><h2>Profile & looks</h2><button class="icon" data-close>✕</button></div>
      ${me ? `<div class="setting"><div><b>Profile picture</b><div class="muted small">Everyone in the room sees it.</div></div>
        <div class="row" style="flex:0"><span class="lavatar pfp big" ${avatarStyle(me)}>${avatars[me] ? '' : '👤'}</span>
        <button data-pic>Upload photo</button>${avatars[me] ? '<button class="secondary" data-nopic>Remove</button>' : ''}</div></div>
      <div class="muted small" style="margin-top:6px">Or pick one: <button class="secondary small-btn" data-randompic>🎲 Random</button></div>
      <div class="presets">${PRESETS.map(([e, c], i) => `<button class="preset${localStorage.getItem('fingler-preset') == i && avatars[me] ? ' on' : ''}" data-preset="${i}" style="background:linear-gradient(135deg, ${c}, #1d1a22)">${e}</button>`).join('')}</div>` : ''}
      <div class="setting"><div><b>Background</b><div class="muted small">Only changes your screen.</div></div></div>
      <div class="swatches">${Object.entries(BGS).map(([k, [n, v]]) => `<button class="swatch ${look.bg === k ? 'on' : ''}" data-bg="${k}" style="background:${v}">${n}</button>`).join('')}</div>
      <div class="setting"><div><b>Table color</b></div></div>
      <div class="swatches">${Object.entries(FELTS).map(([k, [n, a, b, rim]]) => `<button class="swatch ${look.felt === k ? 'on' : ''}" data-felt="${k}" style="background:radial-gradient(${a}, ${b});border-color:${rim}">${n}</button>`).join('')}</div>
    </div>`;
    m.onclick = (e) => {
      const t = e.target.closest('button'); if (e.target === m) return closeLook(); if (!t) return;
      Sound.play('click');
      if (t.dataset.close !== undefined) closeLook();
      if (t.dataset.pic !== undefined) pickPicture();
      if (t.dataset.nopic !== undefined) { send({ type: 'avatar', data: '' }); closeLook(); }
      if (t.dataset.preset !== undefined) { localStorage.setItem('fingler-preset', t.dataset.preset); send({ type: 'avatar', data: presetImage(PRESETS[+t.dataset.preset]) }); setTimeout(openLook, 250); }
      if (t.dataset.randompic !== undefined) { const r = Math.floor(Math.random() * PRESETS.length); localStorage.setItem('fingler-preset', r); send({ type: 'avatar', data: presetImage(PRESETS[r]) }); setTimeout(openLook, 250); }
      if (t.dataset.bg) { look.bg = t.dataset.bg; applyLook(); openLook(); }
      if (t.dataset.felt) { look.felt = t.dataset.felt; applyLook(); openLook(); }
    };
    document.body.appendChild(m);
  }
  function closeLook() { document.getElementById('lookModal')?.remove(); }

  function ui() {
    bar.style.display = state ? 'flex' : 'none';
    if (!state && chatOpen) toggleChat(false);
  }

  build(); applyLook();
  document.getElementById('lookBtn').onclick = openLook;
  return { ui, addChat, setChat, showReaction, openLook };
})();
