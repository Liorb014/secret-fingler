// All sound is synthesized in the browser (no audio files needed).
const Sound = (() => {
  const prefs = Object.assign({ music: true, sfx: true, volume: 0.6 }, JSON.parse(localStorage.getItem('fingler-sound') || '{}'));
  let ctx = null, master, musicBus, sfxBus, musicTimer = null, nextBar = 0, bar = 0, ducked = false;
  const save = () => localStorage.setItem('fingler-sound', JSON.stringify(prefs));
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12); // midi -> Hz
  const N = { C2: 36, E2: 40, F2: 41, G2: 43, A2: 45, C3: 48, D3: 50, E3: 52, F3: 53, G3: 55, A3: 57, B3: 59,
    C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, B4: 71, C5: 72, D5: 74, E5: 76 };

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = prefs.volume; master.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.22; musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.6; sfxBus.connect(master);
    if (prefs.music) startMusic();
  }
  // Browsers only allow audio after a tap or click.
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, init, { once: false, passive: true }));

  function tone(freq, t, dur, { type = 'sine', gain = 0.3, attack = 0.01, bus = sfxBus, cutoff = 0, slide = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out = g;
    if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; g.connect(f); out = f; }
    o.connect(g); out.connect(bus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // Background music: a slow, suspicious minor loop.
  const PROG = [[N.A2, [N.A3, N.C4, N.E4]], [N.F2, [N.F3, N.A3, N.C4]], [N.C3, [N.G3, N.C4, N.E4]], [N.E2, [N.E3, N.G3, N.B3]]];
  const BAR = 2.4;
  function scheduleMusic() {
    while (nextBar < ctx.currentTime + 1.5) {
      const [bass, chord] = PROG[bar % PROG.length];
      tone(hz(bass), nextBar, BAR, { type: 'triangle', gain: 0.5, attack: 0.3, bus: musicBus });
      chord.forEach(n => tone(hz(n), nextBar, BAR * 0.95, { type: 'sine', gain: 0.12, attack: 0.8, bus: musicBus }));
      const arp = [...chord, chord[1] + 12, chord[2], chord[1], chord[0] + 12, chord[2]];
      arp.forEach((n, i) => tone(hz(n + 12), nextBar + i * BAR / 8, 0.35, { type: 'triangle', gain: 0.05, bus: musicBus }));
      nextBar += BAR; bar++;
    }
  }
  function startMusic() {
    if (!ctx || musicTimer) return;
    nextBar = ctx.currentTime + 0.1;
    scheduleMusic(); musicTimer = setInterval(scheduleMusic, 400);
  }
  function stopMusic() { clearInterval(musicTimer); musicTimer = null; }
  function duck(on, secs) {
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(on ? 0.02 : 0.22, ctx.currentTime, 0.2);
    if (on && secs) setTimeout(() => duck(false), secs * 1000);
  }

  // A brass rendition of the opening phrase of the Soviet anthem (Alexandrov, 1944), about 5 seconds.
  function anthem() {
    if (!ctx || !prefs.sfx) return;
    const q = 0.32, t0 = ctx.currentTime + 0.05;
    const mel = [['G4', 1], ['C5', 2], ['G4', 0.75], ['A4', 0.25], ['B4', 2], ['E4', 0.75], ['E4', 0.25],
      ['A4', 2], ['G4', 0.75], ['F4', 0.25], ['G4', 3]];
    const chords = [[0, 1, ['C3', 'E3', 'G3']], [1, 3, ['C3', 'E3', 'G3']], [4, 3, ['E3', 'G3', 'B3']],
      [7, 3, ['A2', 'C4', 'E4']], [10, 3, ['G2', 'B3', 'D4']]];
    duck(true, 6);
    let t = t0;
    for (const [n, d] of mel) {
      tone(hz(N[n]), t, d * q * 0.95, { type: 'sawtooth', gain: 0.22, attack: 0.03, cutoff: 1800 });
      tone(hz(N[n] - 12), t, d * q * 0.95, { type: 'square', gain: 0.06, attack: 0.03, cutoff: 1200 });
      t += d * q;
    }
    for (const [start, len, notes] of chords) notes.forEach(n =>
      tone(hz(N[n]), t0 + start * q, len * q, { type: 'sawtooth', gain: 0.07, attack: 0.05, cutoff: 900 }));
    // Timpani hits
    [0, 1, 4, 7, 10].forEach(b => tone(hz(N.C2), t0 + b * q, 0.5, { type: 'sine', gain: 0.5, slide: 0.6 }));
  }

  const FX = {
    click: () => tone(880, ctx.currentTime, 0.06, { type: 'square', gain: 0.08, cutoff: 3000 }),
    turn: () => { const t = ctx.currentTime; tone(hz(N.E5), t, 0.18, { gain: 0.25 }); tone(hz(N.A4 + 12), t + 0.15, 0.3, { gain: 0.25 }); },
    voteYes: () => tone(hz(N.C5), ctx.currentTime, 0.15, { type: 'triangle', gain: 0.25, slide: 1.5 }),
    voteNo: () => tone(hz(N.C4), ctx.currentTime, 0.18, { type: 'triangle', gain: 0.25, slide: 0.6 }),
    passed: () => { const t = ctx.currentTime; [N.C5, N.E5, N.G4 + 12].forEach((n, i) => tone(hz(n), t + i * 0.09, 0.3, { type: 'triangle', gain: 0.2 })); },
    failed: () => { const t = ctx.currentTime; [N.E4, N.C4].forEach((n, i) => tone(hz(n), t + i * 0.15, 0.35, { type: 'sawtooth', gain: 0.12, cutoff: 900 })); },
    loyal: () => { const t = ctx.currentTime; [N.C5, N.E5, N.G4 + 12, N.C5 + 12].forEach((n, i) => tone(hz(n), t + i * 0.08, 0.6, { gain: 0.2 })); },
    plot: () => { const t = ctx.currentTime; tone(hz(N.C2), t, 0.8, { type: 'sawtooth', gain: 0.3, cutoff: 400 }); tone(hz(N.C3 + 1), t, 0.8, { type: 'sawtooth', gain: 0.12, cutoff: 600 }); },
    power: () => { const t = ctx.currentTime; [N.A3, N.C4, N.E4 - 1].forEach((n, i) => tone(hz(n), t + i * 0.12, 0.5, { type: 'triangle', gain: 0.2 })); },
    execute: () => { const t = ctx.currentTime; tone(90, t, 1, { type: 'sine', gain: 0.6, slide: 0.4 }); tone(200, t, 0.15, { type: 'square', gain: 0.15, cutoff: 800 }); },
    win: () => { const t = ctx.currentTime; [N.C4, N.E4, N.G4, N.C5, N.G4, N.C5].forEach((n, i) => tone(hz(n), t + i * 0.13, 0.5, { type: 'triangle', gain: 0.22 })); },
    lose: () => { const t = ctx.currentTime; [N.G4, N.F4, N.E4 - 1, N.C4].forEach((n, i) => tone(hz(n), t + i * 0.22, 0.6, { type: 'sawtooth', gain: 0.12, cutoff: 1000 })); },
  };
  function play(name) { if (ctx && prefs.sfx && FX[name]) FX[name](); }

  function set(k, v) {
    prefs[k] = v; save(); init();
    if (k === 'volume') master.gain.value = v;
    if (k === 'music') v ? startMusic() : stopMusic();
  }
  return { play, anthem, set, prefs };
})();
