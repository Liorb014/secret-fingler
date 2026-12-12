// Group voice chat: WebRTC audio mesh, signalled through the game WebSocket.
const Voice = (() => {
  const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  const peers = new Map(); // id -> {pc, audio}
  let stream = null, muted = false;
  const bar = document.getElementById('voiceBar');

  function ui() {
    const inVoice = !!stream;
    const others = (window.state?.voice || []).filter(id => id !== window.state?.you).length;
    bar.innerHTML = !window.state ? '' : inVoice
      ? `<span>🎙️ Voice on · ${others} other${others === 1 ? '' : 's'}</span>
         <button class="secondary" id="vMute">${muted ? '🔇 Unmute' : '🎤 Mute'}</button>
         <button class="secondary" id="vLeave">Leave voice</button>`
      : `<span>${others ? `${others} in voice` : 'Voice chat'}</span><button id="vJoin">🎧 Join voice</button>`;
    bar.style.display = window.state ? 'flex' : 'none';
    document.getElementById('vJoin')?.addEventListener('click', join);
    document.getElementById('vMute')?.addEventListener('click', toggleMute);
    document.getElementById('vLeave')?.addEventListener('click', leave);
  }

  async function join() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) { toast('Microphone blocked. Allow mic access to use voice.'); return; }
    muted = false;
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
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = new Audio(); audio.autoplay = true; audio.playsInline = true;
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && window.send({ type: 'signal', to: id, data: { ice: e.candidate } });
    pc.ontrack = (e) => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') drop(id); };
    peers.set(id, { pc, audio });
    return pc;
  }

  function drop(id) {
    const p = peers.get(id); if (!p) return;
    p.pc.close(); p.audio.srcObject = null; peers.delete(id);
  }

  async function onMessage(m) {
    if (!stream) return;
    if (m.type === 'voicePeers') { // we just joined: call everyone already in voice
      for (const id of m.ids) {
        const pc = peer(id);
        await pc.setLocalDescription(await pc.createOffer());
        window.send({ type: 'signal', to: id, data: { sdp: pc.localDescription } });
      }
    } else if (m.type === 'signal') {
      const pc = peer(m.from);
      const { sdp, ice } = m.data;
      if (sdp) {
        await pc.setRemoteDescription(sdp);
        if (sdp.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          window.send({ type: 'signal', to: m.from, data: { sdp: pc.localDescription } });
        }
      } else if (ice) await pc.addIceCandidate(ice).catch(() => {});
    } else if (m.type === 'voiceLeft') drop(m.id);
  }

  // Reconnected socket: rejoin voice so peers re-establish.
  function onReconnect() { if (stream) { for (const id of [...peers.keys()]) drop(id); window.send({ type: 'voiceJoin' }); } }
  function reset() { if (stream) leave(); }

  return { ui, onMessage, onReconnect, reset, has: () => !!stream };
})();
