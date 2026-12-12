// Secret Fingler rules engine. Pure logic, no networking.
// Teams: "loyal" (Loyalists) vs "plot" (Pacifists + the Fingler, their hidden leader).
// Offices: Mayor (proposes) and Deputy (enacts).

const MIN_PLAYERS = 5, MAX_PLAYERS = 20;
// Loyalists are always a bare majority: 5->3, 6->4, 7->4, 8->5, ... 12->7.
// Everyone else is on the Fingler's side: the Fingler plus Pacifists (the Fingler's helpers).
const loyalCount = (n) => Math.floor(n / 2) + 1;

const DEFAULT_SETTINGS = {
  chaosAfter: 3,          // failed votes in a row before the top decree is enacted (2-4)
  veto: true,             // veto power unlocks after 5 Plot decrees
  pacifistsKnow: 'all',   // 'all' (each other and the Fingler), 'fingler' (only the Fingler), 'none'
  finglerKnows: 'auto',   // 'auto' (only in 5-6 player games), 'always', 'never'
  revealOnElimination: true,  // show an eliminated player's role to everyone
  anonymousVotes: false,  // only show vote totals, not who voted what
  anthem: true,           // anthem plays when a Loyalist is eliminated (this reveals they were a Loyalist)
  turnTimer: 0,           // seconds per action, 0 = off
};
function cleanSettings(s = {}) {
  const d = DEFAULT_SETTINGS, o = { ...d };
  if ([2, 3, 4].includes(+s.chaosAfter)) o.chaosAfter = +s.chaosAfter;
  for (const k of ['veto', 'revealOnElimination', 'anonymousVotes', 'anthem']) if (typeof s[k] === 'boolean') o[k] = s[k];
  if (['auto', 'always', 'never'].includes(s.finglerKnows)) o.finglerKnows = s.finglerKnows;
  if (['all', 'fingler', 'none'].includes(s.pacifistsKnow)) o.pacifistsKnow = s.pacifistsKnow;
  const tt = Math.round(+s.turnTimer / 5) * 5; // 0 = off, otherwise 15s to 5 minutes in 5s steps
  if (tt === 0 || (tt >= 15 && tt <= 300)) o.turnTimer = tt;
  return o;
}

// Powers unlocked when the Nth plot decree is enacted (index 0 = 1st decree).
function powerTrack(n) {
  if (n <= 6) return [null, null, 'peek', 'execute', 'execute', null];
  if (n <= 8) return [null, 'investigate', 'special', 'execute', 'execute', null];
  return ['investigate', 'investigate', 'special', 'execute', 'execute', null];
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  constructor(players, settings) { // players: [{id, name}]
    this.settings = cleanSettings(settings);
    this.event = { seq: 0 };
    const n = players.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS) throw new Error(`Need ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
    const roles = Array(loyalCount(n)).fill('loyal')
      .concat(Array(n - loyalCount(n) - 1).fill('pacifist'), ['fingler']);
    shuffle(roles);
    this.players = shuffle(players.slice()).map((p, i) => ({
      id: p.id, name: p.name, role: roles[i], alive: true, investigated: false,
    }));
    this.deck = shuffle(Array(6).fill('L').concat(Array(11).fill('P')));
    this.discard = [];
    this.loyalDecrees = 0;
    this.plotDecrees = 0;
    this.tracker = 0;
    this.powers = powerTrack(n);
    this.mayorIdx = Math.floor(Math.random() * n);
    this.rotationIdx = this.mayorIdx; // whose turn it'd be without special elections
    this.deputyIdx = null;
    this.lastMayor = null; // ids of last elected government (term limits)
    this.lastDeputy = null;
    this.votes = {};
    this.hand = []; // cards currently held by mayor/deputy
    this.vetoAsked = false;
    this.peeked = null;
    this.investigation = null; // {by, target, team}
    this.winner = null;
    this.winReason = '';
    this.log = [];
    this.history = []; // [{mayor, deputy, card, drawn, passed}] for bots' reasoning (never sent to clients)
    this.investigations = [];
    this.phase = 'nominate';
    this.round = 0;
    this.newRound();
  }

  get mayor() { return this.players[this.mayorIdx]; }
  get deputy() { return this.deputyIdx == null ? null : this.players[this.deputyIdx]; }
  get alive() { return this.players.filter(p => p.alive); }
  idx(id) { return this.players.findIndex(p => p.id === id); }
  emit(type, data = {}) { this.event = { seq: this.event.seq + 1, type, ...data }; }
  // Log entries are structured so the client can show a clear, grouped history.
  // k = kind (icon/colour), t = text with **names** in bold, r = round number, v = votes.
  addLog(k, t, extra = {}) { this.logSeq = (this.logSeq || 0) + 1; this.log.push({ k, t, r: this.round, ...extra }); if (this.log.length > 250) this.log.shift(); }
  newRound() { this.round++; this.addLog('round', `**${this.mayor.name}** is Mayor`); }
  team(p) { return p.role === 'loyal' ? 'loyal' : 'plot'; }

  eligibleDeputies() {
    const aliveCount = this.alive.length;
    return this.players.filter((p, i) => p.alive && i !== this.mayorIdx &&
      p.id !== this.lastDeputy && !(aliveCount > 5 && p.id === this.lastMayor)).map(p => p.id);
  }

  ensureDeck() {
    if (this.deck.length < 3) {
      this.deck = shuffle(this.deck.concat(this.discard));
      this.discard = [];
      this.addLog('info', 'The decree pile was reshuffled.');
    }
  }

  nextMayor() {
    const n = this.players.length;
    let i = this.rotationIdx;
    do { i = (i + 1) % n; } while (!this.players[i].alive);
    this.rotationIdx = i;
    this.mayorIdx = i;
    this.startTerm();
  }

  startTerm() {
    this.deputyIdx = null;
    this.votes = {};
    this.hand = [];
    this.vetoAsked = false;
    this.phase = 'nominate';
    if (this.log.length) this.newRound();
  }

  enact(card, fromChaos) {
    if (card === 'L') this.loyalDecrees++; else this.plotDecrees++;
    this.addLog(card === 'L' ? 'loyal' : 'plot', fromChaos
      ? `Chaos! ${this.settings.chaosAfter} failed votes in a row, so the top decree was enacted: **${card === 'L' ? 'Loyal' : 'Plot'}**`
      : `**${this.deputy.name}** enacted a **${card === 'L' ? 'Loyal' : 'Plot'}** decree`);
    this.tracker = 0;
    this.emit('enact', { card, chaos: !!fromChaos });
    if (this.loyalDecrees >= 5) return this.end('loyal', 'Five Loyal decrees were enacted.');
    if (this.plotDecrees >= 6) return this.end('plot', 'Six Plot decrees were enacted.');
    if (fromChaos) { this.lastMayor = this.lastDeputy = null; this.ensureDeck(); return this.nextMayor(); }
    this.ensureDeck();
    const power = card === 'P' ? this.powers[this.plotDecrees - 1] : null;
    if (power) {
      this.phase = power;
      this.emit('power', { card, power });
      if (power === 'peek') this.peeked = this.deck.slice(0, 3);
      this.addLog('power', `**${this.mayor.name}** gets a power: ${POWER_NAMES[power]}`);
    } else this.nextMayor();
  }

  failElection() {
    this.tracker++;
    if (this.tracker >= this.settings.chaosAfter) {
      this.ensureDeck();
      this.enact(this.deck.shift(), true);
    } else this.nextMayor();
  }

  end(team, reason) {
    this.winner = team; this.winReason = reason; this.phase = 'over';
    this.emit('over', { winner: team });
    this.addLog('over', `**${team === 'loyal' ? 'Loyalists' : 'Pacifists'} win!** ${reason}`);
  }

  // Returns error string or null.
  act(playerId, action, arg) {
    const pi = this.idx(playerId);
    if (pi < 0) return 'Not in game';
    const me = this.players[pi];
    if (!me.alive && action !== 'noop') return 'Eliminated players cannot act';
    const isMayor = pi === this.mayorIdx;
    const isDeputy = pi === this.deputyIdx;
    const target = typeof arg === 'string' ? this.idx(arg) : -1;
    const tp = target >= 0 ? this.players[target] : null;

    switch (this.phase) {
      case 'nominate':
        if (action !== 'nominate' || !isMayor) return 'Not your move';
        if (!tp || !this.eligibleDeputies().includes(tp.id)) return 'That player cannot be Deputy';
        this.deputyIdx = target;
        this.phase = 'vote';
        this.addLog('nominate', `**${me.name}** nominated **${tp.name}** as Deputy`);
        return null;

      case 'vote': {
        if (action !== 'vote') return 'Not your move';
        this.votes[me.id] = !!arg;
        if (Object.keys(this.votes).length < this.alive.length) return null;
        const yes = Object.values(this.votes).filter(Boolean).length;
        const passed = yes > this.alive.length / 2;
        const anon = this.settings.anonymousVotes;
        const v = anon ? null : { ja: this.alive.filter(p => this.votes[p.id]).map(p => p.name), nein: this.alive.filter(p => !this.votes[p.id]).map(p => p.name) };
        this.lastVotes = { ...this.votes };
        this.lastTally = { yes, no: this.alive.length - yes };
        this.addLog(passed ? 'pass' : 'fail', `Vote ${passed ? 'passed' : 'failed'}: ${yes} Ya, ${this.alive.length - yes} Nein${passed ? '' : ` (failed votes: ${this.tracker + 1}/${this.settings.chaosAfter})`}`, { v });
        this.emit('vote', { passed });
        if (!passed) return this.failElection(), null;
        this.lastMayor = this.mayor.id;
        this.lastDeputy = this.deputy.id;
        if (this.plotDecrees >= 3 && this.deputy.role === 'fingler')
          return this.end('plot', 'The Fingler was elected Deputy.'), null;
        if (this.plotDecrees >= 3) this.addLog('info', `**${this.deputy.name}** is confirmed NOT the Fingler`);
        this.ensureDeck();
        this.hand = this.deck.splice(0, 3);
        this.drawn = this.hand.slice();
        this.phase = 'mayorDiscard';
        return null;
      }

      case 'mayorDiscard': {
        if (action !== 'discard' || !isMayor) return 'Not your move';
        const i = Number(arg);
        if (!(i >= 0 && i < this.hand.length)) return 'Bad card';
        this.discard.push(this.hand.splice(i, 1)[0]);
        this.phase = 'deputyEnact';
        return null;
      }

      case 'deputyEnact': {
        if (isDeputy && action === 'veto') {
          if (!this.settings.veto || this.plotDecrees < 5 || this.vetoAsked) return 'Veto not available';
          this.vetoAsked = true;
          this.phase = 'vetoReply';
          this.addLog('veto', `**${me.name}** (Deputy) asked to veto both decrees`);
          return null;
        }
        if (action !== 'enact' || !isDeputy) return 'Not your move';
        const i = Number(arg);
        if (!(i >= 0 && i < this.hand.length)) return 'Bad card';
        const passed = this.hand.slice();
        const card = this.hand.splice(i, 1)[0];
        this.history.push({ mayor: this.mayor.id, deputy: me.id, card, drawn: this.drawn, passed });
        this.discard.push(...this.hand);
        this.hand = [];
        this.enact(card, false);
        return null;
      }

      case 'vetoReply':
        if (action !== 'vetoReply' || !isMayor) return 'Not your move';
        if (arg) {
          this.addLog('veto', `**${me.name}** (Mayor) agreed. Both decrees were thrown away`);
          this.discard.push(...this.hand);
          this.hand = [];
          this.ensureDeck();
          this.failElection();
        } else {
          this.addLog('veto', `**${me.name}** (Mayor) refused the veto`);
          this.phase = 'deputyEnact';
        }
        return null;

      case 'peek':
        if (action !== 'done' || !isMayor) return 'Not your move';
        this.peeked = null;
        this.nextMayor();
        return null;

      case 'investigate':
        if (action !== 'investigate' || !isMayor) return 'Not your move';
        if (!tp || !tp.alive || target === pi || tp.investigated) return 'Pick someone else';
        tp.investigated = true;
        this.investigation = { by: me.id, target: tp.id, team: this.team(tp) };
        this.investigations.push(this.investigation);
        this.phase = 'investigateResult';
        this.addLog('investigate', `**${me.name}** investigated **${tp.name}**`);
        return null;

      case 'investigateResult':
        if (action !== 'done' || !isMayor) return 'Not your move';
        this.investigation = null;
        this.nextMayor();
        return null;

      case 'special':
        if (action !== 'special' || !isMayor) return 'Not your move';
        if (!tp || !tp.alive || target === pi) return 'Pick someone else';
        this.addLog('special', `**${me.name}** called a special election and picked **${tp.name}**`);
        this.mayorIdx = target; // rotationIdx stays, so order resumes afterwards
        this.startTerm();
        return null;

      case 'execute':
        if (action !== 'execute' || !isMayor) return 'Not your move';
        if (!tp || !tp.alive || target === pi) return 'Pick someone else';
        tp.alive = false;
        this.addLog('execute', `**${me.name}** eliminated **${tp.name}**`);
        const showLoyal = this.settings.anthem || this.settings.revealOnElimination;
        this.emit('execute', { target: tp.id, loyal: showLoyal && tp.role !== 'fingler' ? tp.role === 'loyal' : null });
        if (this.settings.revealOnElimination && tp.role !== 'fingler') this.addLog('info', `**${tp.name}** was a ${tp.role === 'loyal' ? 'Loyalist' : 'Pacifist'}`);
        if (tp.role === 'fingler') return this.end('loyal', 'The Fingler was eliminated.'), null;
        this.nextMayor();
        return null;
    }
    return 'Game is over';
  }

  // Ids of players who must act right now.
  actors() {
    if (this.phase === 'over') return [];
    if (this.phase === 'vote') return this.alive.filter(p => !(p.id in this.votes)).map(p => p.id);
    if (this.phase === 'deputyEnact') return [this.deputy.id];
    return [this.mayor.id];
  }

  // Turn timer ran out: make a random legal move for whoever is stalling.
  autoAct() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const others = this.alive.filter(p => p.id !== this.mayor.id);
    const m = this.mayor.id;
    this.addLog('timer', 'Time ran out, so a random move was made');
    switch (this.phase) {
      case 'nominate': return this.act(m, 'nominate', pick(this.eligibleDeputies()));
      case 'vote': for (const id of this.actors()) this.act(id, 'vote', false); return null;
      case 'mayorDiscard': return this.act(m, 'discard', Math.floor(Math.random() * 3));
      case 'deputyEnact': return this.act(this.deputy.id, 'enact', Math.floor(Math.random() * 2));
      case 'vetoReply': return this.act(m, 'vetoReply', false);
      case 'peek': case 'investigateResult': return this.act(m, 'done');
      case 'investigate': return this.act(m, 'investigate', pick(others.filter(p => !p.investigated)).id);
      case 'special': case 'execute': return this.act(m, this.phase, pick(others).id);
    }
  }

  // What a specific player is allowed to see.
  view(playerId) {
    const me = this.players.find(p => p.id === playerId);
    const over = this.phase === 'over';
    const n = this.players.length;
    const seeRole = (p) => {
      if (over || !me || p.id === me.id) return p.role;
      if (this.settings.revealOnElimination && !p.alive) return p.role;
      const pk = this.settings.pacifistsKnow;
      if (me.role === 'pacifist') {
        if (pk === 'all') return p.role === 'loyal' ? null : p.role;
        if (pk === 'fingler') return p.role === 'fingler' ? p.role : null;
        return null;
      }
      const fk = this.settings.finglerKnows;
      if (me.role === 'fingler' && (fk === 'always' || (fk === 'auto' && n <= 6))) return p.role === 'loyal' ? null : p.role;
      return null;
    };
    const v = {
      phase: this.phase,
      players: this.players.map((p, i) => ({
        id: p.id, name: p.name, alive: p.alive, role: seeRole(p), investigated: p.investigated,
        mayor: i === this.mayorIdx, deputy: i === this.deputyIdx,
        termLimited: p.id === this.lastDeputy || (this.alive.length > 5 && p.id === this.lastMayor),
        voted: this.phase === 'vote' ? p.id in this.votes : undefined,
      })),
      loyalDecrees: this.loyalDecrees, plotDecrees: this.plotDecrees, tracker: this.tracker,
      powers: this.powers, deckCount: this.deck.length, discardCount: this.discard.length,
      lastVotes: this.settings.anonymousVotes ? null : (this.lastVotes || null),
      lastTally: this.lastTally || null,
      settings: this.settings, event: this.event, actors: this.actors(),
      deadline: this.deadline || null,
      eligible: this.phase === 'nominate' ? this.eligibleDeputies() : [],
      log: this.log.slice(-120),
      winner: this.winner, winReason: this.winReason,
      myVote: me && this.phase === 'vote' ? this.votes[me.id] : undefined,
      vetoAvailable: this.settings.veto && this.plotDecrees >= 5 && !this.vetoAsked,
    };
    if (me) {
      const isMayor = me.id === this.mayor.id;
      const isDeputy = this.deputy && me.id === this.deputy.id;
      if (isMayor && this.phase === 'mayorDiscard') v.hand = this.hand;
      if (isDeputy && (this.phase === 'deputyEnact' || this.phase === 'vetoReply')) v.hand = this.hand;
      if (isMayor && this.phase === 'peek') v.peeked = this.peeked;
      if (this.investigation && this.investigation.by === me.id) v.investigation = this.investigation;
    }
    return v;
  }
}

const POWER_NAMES = {
  peek: 'Peek at the next 3 decrees', investigate: 'Investigate a player',
  special: 'Call a special election', execute: 'Eliminate a player',
};

module.exports = { Game, POWER_NAMES, MIN_PLAYERS, MAX_PLAYERS, loyalCount, DEFAULT_SETTINGS, cleanSettings };
