// Group voice chat: WebRTC audio mesh, signalled through the game WebSocket.
const Voice = (() => {
  const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  const peers = new Map(); // id -> {pc, audio, gain}
  let stream = null, muted = false, actx = null;
  // Per-player volume (0 = muted, 1 = normal, up to 2.5 = boosted), remembered on this device.
  const vols = JSON.parse(localStorage.getItem('fingler-vols') || '{}');
  const volOf = (id) => (id in vols ? Math.min(2.5, vols[id]) : 1);
  const bar = document.getElementById('voiceBar');

  function ui() {
    const inVoice = !!stream;
    const others = (window.state?.voice || []).filter(id => id !== window.state?.you).length;
    bar.innerHTML = !window.state ? '' : inVoice
      ? `<span>🎙️ Voice on · ${others} other${others === 1 ? '' : 's'}</span>
         <button class="secondary" id="vMute">${muted ? '🔇 Unmute' : '🎤 Mute'}</button>
         <button class="secondary" id="vMix">🎚️ Volumes</button>
         <button class="secondary" id="vFix" title="Reconnect voice">🔄</button>
         <button class="secondary" id="vLeave">Leave voice</button>
         <span class="small vhint">Right-click or long-press a player to set their volume</span>`
      : `<span>${others ? `${others} in voice` : 'Voice chat'}</span><button id="vJoin">🎧 Join voice</button>`;
    bar.style.display = window.state ? 'flex' : 'none';
    document.getElementById('vJoin')?.addEventListener('click', join);
    document.getElementById('vMute')?.addEventListener('click', toggleMute);
    document.getElementById('vLeave')?.addEventListener('click', leave);
    document.getElementById('vMix')?.addEventListener('click', openMixer);
    document.getElementById('vFix')?.addEventListener('click', () => { onReconnect(); toast('Reconnecting voice…'); });

  }

  const getMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  // If the mic stops (phone locked, headset switched), grab it again and swap it into every call.
  function watchTrack() {
    stream.getAudioTracks().forEach(t => t.onended = async () => {
      if (!stream) return;
      try {
        const fresh = await getMic(); const nt = fresh.getAudioTracks()[0]; nt.enabled = !muted;
        stream.getTracks().forEach(x => x.stop()); stream = fresh; watchTrack();
        for (const { pc } of peers.values()) pc.getSenders().forEach(sn => sn.track?.kind === 'audio' || !sn.track ? sn.replaceTrack(nt) : 0);
      } catch { toast('Microphone stopped. Tap 🔄 to reconnect voice.'); }
    });
  }

  async function join() {
    try {
      stream = await getMic();
    } catch (e) { toast('Microphone blocked. Allow mic access to use voice.'); return; }
    watchTrack();
    muted = false;
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
    window.send({ type: 'voiceJoin' });
    ui();
  }

  function leave() {
    for (const id of [...peers.keys()]) drop(id);
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    window.send({ type: 'voiceLeave' });
    ui();
  }

  function toggleMute() {
    muted = !muted;
    stream?.getAudioTracks().forEach(t => t.enabled = !muted);
    ui();
  }

  function peer(id) {
    if (peers.has(id)) return peers.get(id).pc;
    if (actx.state !== 'running') actx.resume();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    // The audio element only keeps the stream flowing; the sound goes through a gain node so it can be boosted.
    const audio = new Audio(); audio.autoplay = true; audio.playsInline = true; audio.muted = true;
    const gain = actx.createGain(); gain.gain.value = volOf(id); gain.connect(actx.destination);
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && window.send({ type: 'signal', to: id, data: { ice: e.candidate } });
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0]; audio.play().catch(() => {});
      const p = peers.get(id); if (p.src) p.src.disconnect();
      p.src = actx.createMediaStreamSource(e.streams[0]); p.src.connect(gain);
    };
    peers.set(id, { pc, audio, gain, since: Date.now() });
    pc.onconnectionstatechange = () => { const p = peers.get(id); if (p && p.pc === pc) p.since = Date.now(); };
    return pc;
  }

  async function call(id) {
    drop(id);
    const pc = peer(id);
    await pc.setLocalDescription(await pc.createOffer());
    window.send({ type: 'signal', to: id, data: { sdp: pc.localDescription } });
  }

  const seen = {};
  // Health check: if a call has been broken for a few seconds, the player with the smaller id calls again.
  setInterval(() => {
    if (!stream || !window.state) return;
    if (actx && actx.state !== 'running') actx.resume();
    const me = window.state.you, now = Date.now();
    for (const id of (window.state.voice || [])) {
      if (id === me) continue;
      const p = peers.get(id);
      const st = p ? p.pc.connectionState : 'none';
      const bad = !p || ['failed', 'disconnected', 'closed'].includes(st) || (st !== 'connected' && now - p.since > 12000);
      if (!bad) continue;
      seen[id] = seen[id] || now;
      const waited = p ? now - p.since : now - seen[id]; // give a new joiner time to call us first
      if (me < id ? waited > 4000 : waited > 15000) { if (p) p.since = now; call(id).catch(() => {}); }
    }
    for (const id of [...peers.keys()]) if (!(window.state.voice || []).includes(id)) drop(id);
  }, 3000);
  // Phones pause audio when the app goes to the background; wake it up when it comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && actx) actx.resume(); });
  addEventListener('pointerdown', () => { if (actx && actx.state !== 'running') actx.resume(); }, true);

  function drop(id) {
    const p = peers.get(id); if (!p) return;
    p.pc.close(); p.audio.srcObject = null; p.src?.disconnect(); p.gain.disconnect(); peers.delete(id);
  }

  async function onMessage(m) {
    if (!stream) return;
    if (m.type === 'voicePeers') { // we just joined: call everyone already in voice
      for (const id of m.ids) await call(id);
    } else if (m.type === 'signal') {
      const { sdp, ice } = m.data;
      if (sdp && sdp.type === 'offer') drop(m.from); // a new offer always means a fresh connection
      if (!sdp && !peers.has(m.from)) return;
      const pc = peer(m.from);
      if (sdp) {
        await pc.setRemoteDescription(sdp);
        if (sdp.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          window.send({ type: 'signal', to: m.from, data: { sdp: pc.localDescription } });
        }
      } else if (ice) await pc.addIceCandidate(ice).catch(() => {});
    } else if (m.type === 'voiceLeft') drop(m.id);
  }

  function setVol(id, v) {
    vols[id] = v; localStorage.setItem('fingler-vols', JSON.stringify(vols));
    const p = peers.get(id); if (p) p.gain.gain.setTargetAtTime(v, actx.currentTime, 0.05);
  }

  function openMixer() {
    document.getElementById('mixModal')?.remove();
    const others = (window.state?.voice || []).filter(id => id !== window.state.you);
    const nameOf = (id) => window.state.lobby.find(p => p.id === id)?.name || '?';
    const m = document.createElement('div'); m.id = 'mixModal'; m.className = 'modal';
    m.innerHTML = `<div class="panel modal-body">
      <div class="chathead"><h2>🎚️ Player volumes</h2><button class="icon" data-close>✕</button></div>
      <p class="muted small">Only changes what you hear. 100% is normal, up to 250% for quiet players.</p>
      ${others.length ? others.map(id => { const v = volOf(id); return `<div class="mixrow">
        <span class="cav pfp" ${avatarStyle(id)}>${avatars[id] ? '' : esc(nameOf(id)[0].toUpperCase())}</span>
        <b class="mixname">${esc(nameOf(id))}</b>
        <button class="icon ${v === 0 ? 'off' : ''}" data-mute="${id}" title="Mute">${v === 0 ? '🔇' : '🔊'}</button>
        <input type="range" min="0" max="2.5" step="0.01" value="${v}" data-vol="${id}">
        <span class="mixpct" id="pct-${id}">${Math.round(v * 100)}%</span></div>`; }).join('')
      : '<p class="muted">Nobody else is in voice yet.</p>'}
    </div>`;
    m.onclick = (e) => {
      if (e.target === m || e.target.closest('[data-close]')) return m.remove();
      const b = e.target.closest('[data-mute]'); if (!b) return;
      const id = b.dataset.mute;
      setVol(id, volOf(id) === 0 ? (vols['_prev_' + id] || 1) : (vols['_prev_' + id] = volOf(id), 0));
      openMixer();
    };
    m.oninput = (e) => {
      const id = e.target.dataset.vol; if (!id) return;
      setVol(id, Number(e.target.value));
      document.getElementById('pct-' + id).textContent = Math.round(e.target.value * 100) + '%';
      const mb = m.querySelector(`[data-mute="${id}"]`); mb.textContent = e.target.value == 0 ? '🔇' : '🔊';
    };
    document.body.appendChild(m);
  }

  // Volume popover for one player: right-click a seat, or long-press it on a phone.
  function openFor(id, anchor) {
    closePop();
    if (!window.state || id === window.state.you) return;
    const name = window.state.lobby.find(p => p.id === id)?.name || '?';
    const v = volOf(id);
    const pop = document.createElement('div'); pop.id = 'volPop'; pop.className = 'volpop';
    pop.innerHTML = `<div class="chathead"><b>🔊 ${esc(name)}</b><button class="icon" data-close>✕</button></div>
      <div class="mixrow" style="border:0">
        <button class="mutebtn ${v === 0 ? 'on' : ''}" data-mute title="Mute / unmute">${v === 0 ? '🔇' : '🔊'}</button>
        <input type="range" min="0" max="2.5" step="0.01" value="${v}">
        <span class="mixpct">${Math.round(v * 100)}%</span></div>
      ${stream ? '' : '<p class="muted small">Join voice to hear players.</p>'}`;
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(innerWidth - 250, Math.max(10, r.left + r.width / 2 - 120)) + 'px';
    pop.style.top = Math.min(innerHeight - 190, r.bottom + 6) + 'px';
    const sync = (val) => {
      setVol(id, val);
      pop.querySelector('input').value = val;
      pop.querySelector('.mixpct').textContent = Math.round(val * 100) + '%';
      pop.querySelector('[data-mute]').textContent = val == 0 ? '🔇' : '🔊';
      pop.querySelector('[data-mute]').classList.toggle('on', val == 0);
      window.render && window.render();
    };
    pop.oninput = (e) => sync(Number(e.target.value));
    pop.onclick = (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-close]')) return closePop();
      if (e.target.closest('[data-mute]')) { const cur = volOf(id); if (cur) vols['_prev_' + id] = cur; return sync(cur ? 0 : (vols['_prev_' + id] || 1)); }
    };
    document.body.appendChild(pop);
  }
  function closePop() { document.getElementById('volPop')?.remove(); }
  addEventListener('pointerdown', (e) => { if (!e.target.closest('#volPop')) closePop(); }, true);

  // Right-click on computers, long-press on phones.
  addEventListener('contextmenu', (e) => {
    const seat = e.target.closest('[data-seat]'); if (!seat) return;
    e.preventDefault(); openFor(seat.dataset.seat, seat);
  });
  let pressTimer = null, pressXY = null;
  addEventListener('touchstart', (e) => {
    const seat = e.target.closest('[data-seat]'); if (!seat) return;
    const t = e.touches[0]; pressXY = [t.clientX, t.clientY];
    pressTimer = setTimeout(() => { pressTimer = null; window.__longPressed = Date.now(); openFor(seat.dataset.seat, seat); navigator.vibrate?.(20); }, 500);
  }, { passive: true });
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  addEventListener('touchend', cancelPress); addEventListener('touchcancel', cancelPress);
  addEventListener('touchmove', (e) => { const t = e.touches[0]; if (pressXY && Math.hypot(t.clientX - pressXY[0], t.clientY - pressXY[1]) > 10) cancelPress(); }, { passive: true });

  // Reconnected socket: rejoin voice so peers re-establish.
  function onReconnect() { if (stream) { for (const id of [...peers.keys()]) drop(id); window.send({ type: 'voiceJoin' }); } }
  function reset() { if (stream) leave(); }

  return { ui, onMessage, onReconnect, reset, openFor, openMixer, volOf, has: () => !!stream };
})();
