// The history of entries, for the owner's activity page (game-leads.onrender.com): when each one started and how long it
// lasted. OilToFly keeps the list for all the owner's games; this side watches who is in and sends it what changed.
//
// The history never says who it was: an entry has a random id, its times, and which of two kinds it is. A player's name
// goes along only for the notification that OilToFly sends to the owner's phone when someone goes in: it passes the name
// on and doesn't keep it.
//   player   someone in a room
//   visitor  someone who has the game open and never went into a room (if they do, their visitor entry is dropped)
// Someone who drops out and is back within two minutes is still in the same entry.
//
// Nothing here can hold up a game: what can't be sent now (OilToFly may be asleep and take a minute to wake) waits
// in memory and goes later. Colonist Rush has the same thing in server/entries.ts.
const crypto = require('crypto');

const LIVE_URL = 'https://oiltofly-qgyt.onrender.com/entries';
const OUTBOX_MAX = 5000;
const BATCH = 100;
const ownersKey = () => {
  const key = (process.env.STATS_KEY || '').trim();
  return key ? { Authorization: `Bearer ${key}` } : null;
};

class EntryLog {
  // url: where to send; empty turns the history off. By default only the live server on Render sends.
  constructor({ game, url, headers = ownersKey, gapMs = 2 * 60000, beatMs = 5 * 60000, sendEveryMs = 10000 }) {
    Object.assign(this, { game, headers, gapMs, beatMs, sendEveryMs });
    this.url = url ?? process.env.ENTRIES_URL?.trim() ?? (process.env.RENDER ? LIVE_URL : '');
    this.players = new Map(); // who (only in this server's memory) -> their entry
    this.visitors = new Map(); // tab -> its entry
    this.played = new Map(); // tabs that have been in a room -> when last seen: no visitors, even back on the start screen
    this.outbox = new Map(); // entry id -> { row, entry }: the newest note OilToFly hasn't confirmed yet
    this.timer = null; this.sending = false; this.failures = 0; this.nextSendAt = 0;
  }

  // Looks once a second at who is here, and sends what changed. look() gives { players, tabs }: see update.
  start(look, everyMs = 1000) {
    if (!this.url || this.timer) return;
    this.timer = setInterval(() => {
      try { const { players, tabs } = look(); this.update(players, tabs); } catch (e) { console.error('[entries]', e); }
      if (this.outbox.size && !this.sending && Date.now() >= this.nextSendAt) this.send();
    }, everyMs);
    this.timer.unref();
  }

  // Compares who is here now with a moment ago.
  // players: { key, seat, tab, name } each. key: the same for as long as it is the same person. seat: what is saved with the
  // room, so that the entry goes on in the next server (seat.entry: only a random id and times). tab: their tab's id. name: for the owner's notification.
  // tabs: [id, when last heard from] of every open tab.
  update(players, tabs, now = Date.now()) {
    const here = new Set();
    for (const { key, seat, tab, name } of players) {
      here.add(key);
      const e = this.entryOf(key, seat.entry, now);
      e.seen = now; e.name = name;
      if (!e.inside || now - e.notedAt >= this.beatMs) { e.inside = true; this.note(e, now); }
      seat.entry = { id: e.id, start: e.start, seen: now };
      if (tab) this.play(tab, now);
    }
    this.lookForGone(this.players, here, now);

    const open = new Set();
    for (const [tab, at] of tabs) {
      if (this.played.has(tab)) { this.played.set(tab, now); continue; }
      open.add(tab);
      let e = this.visitors.get(tab);
      if (!e || at - e.seen > this.gapMs) this.visitors.set(tab, (e = this.begin('visitor', at)));
      e.seen = Math.max(e.seen, at);
      if (!e.inside || now - e.notedAt >= this.beatMs) { e.inside = true; this.note(e, now); }
    }
    this.lookForGone(this.visitors, open, now);
    for (const [tab, at] of this.played) if (now - at > this.gapMs) this.played.delete(tab);
  }

  // Before the server stops. OilToFly hears how long whoever is in has been in up to now; with carriedOn they are
  // still in, because the next server gets their seats, and their entries with them. Waits waitMs for each answer.
  async stop({ carriedOn = true, waitMs = 5000 } = {}) {
    clearInterval(this.timer); this.timer = null;
    if (!this.url) return;
    for (const e of [...this.players.values(), ...this.visitors.values()]) {
      if (!e.inside) continue;
      e.inside = carriedOn && e.kind === 'player';
      this.note(e, Date.now());
    }
    while (this.outbox.size) if (!(await this.send(waitMs))) return;
  }

  // The entry someone here now is in: theirs from a moment ago, the one their seat brought along, or a new one.
  entryOf(key, kept, now) {
    let e = this.players.get(key);
    if (!e && kept && now - kept.seen <= this.gapMs) {
      // The same seat under another key (a refreshed page, say) goes on in the same entry.
      for (const [k, other] of this.players) if (other.id === kept.id) { this.players.delete(k); e = other; }
      e ??= { ...this.begin('player', kept.start), id: kept.id, seen: kept.seen };
    }
    if (!e || now - e.seen > this.gapMs) e = this.begin('player', now);
    this.players.set(key, e);
    return e;
  }

  begin(kind, at) { return { id: crypto.randomUUID(), kind, start: at, seen: at, inside: false, notedAt: 0, sent: false }; }

  // Whoever isn't here any more has left, at the moment they were last seen. They have gapMs to come back.
  lookForGone(entries, here, now) {
    for (const [key, e] of entries) {
      if (here.has(key)) continue;
      if (e.inside) { e.inside = false; this.note(e, now); }
      else if (now - e.seen > this.gapMs) entries.delete(key);
    }
  }

  // This tab went into a room: it was no visitor after all.
  play(tab, now) {
    this.played.set(tab, now);
    const e = this.visitors.get(tab);
    if (!e) return;
    this.visitors.delete(tab);
    if (e.sent) this.outbox.set(e.id, { row: { id: e.id, game: this.game, drop: true } });
    else this.outbox.delete(e.id);
  }

  note(e, now) {
    e.notedAt = now;
    const row = { id: e.id, game: this.game, kind: e.kind, start: e.start, end: e.seen, inside: e.inside };
    if (e.name) row.name = Buffer.from(e.name).toString(); // half an emoji (a name cut in its middle) would spoil the JSON
    this.outbox.set(e.id, { row, entry: e });
    if (this.outbox.size > OUTBOX_MAX) this.outbox.delete(this.outbox.keys().next().value);
  }

  // Sends the oldest notes. True when OilToFly took them, or never will; otherwise they are tried again later.
  async send(waitMs = 90000) {
    const headers = this.headers();
    if (!headers) { this.outbox.clear(); return true; }
    const batch = [...this.outbox.values()].slice(0, BATCH);
    this.sending = true;
    for (const { entry } of batch) if (entry) entry.sent = true; // it may arrive even if the answer doesn't
    let answer;
    try {
      const res = await fetch(this.url, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: batch.map((n) => n.row) }), redirect: 'error', signal: AbortSignal.timeout(waitMs),
      });
      answer = String(res.status);
      // 400, 413 and 422: it understood and refuses these, now and later.
      if (res.ok || [400, 413, 422].includes(res.status)) {
        if (!res.ok) console.error(`[entries] refused (${answer}): ${batch.length} let go`);
        else if (this.failures) console.log('[entries] sending again');
        this.failures = 0;
        this.nextSendAt = Date.now() + this.sendEveryMs;
        for (const n of batch) if (this.outbox.get(n.row.id) === n) this.outbox.delete(n.row.id);
        return true;
      }
    } catch (e) { answer = e.message; } finally { this.sending = false; }
    if (!this.failures++) console.log(`[entries] not taken (${answer}); trying again later`);
    this.nextSendAt = Date.now() + Math.min(this.sendEveryMs * 2 ** this.failures, 5 * 60000);
    return false;
  }
}

module.exports = { EntryLog };
