// Bot players. Bots only use what their role would know:
// their own role, allies they are told about, cards they personally saw, investigations they ran, and public history.
const BOT_NAMES = ['Ziggy', 'Bolt', 'Pixel', 'Rusty', 'Nova', 'Gizmo', 'Sprocket', 'Echo', 'Widget', 'Turbo', 'Blip', 'Cosmo',
  'Dotty', 'Fuse', 'Jinx', 'Kilo', 'Mochi', 'Nugget', 'Quark', 'Zap'];
const LEVELS = ['easy', 'normal', 'smart'];

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;

function knowledge(g, me) {
  const n = g.players.length;
  const fk = g.settings.finglerKnows;
  const evil = me.role !== 'loyal';
  const pk = g.settings.pacifistsKnow;
  const finglerId = g.players.find(p => p.role === 'fingler').id;
  const knowsAllies = (me.role === 'pacifist' && pk === 'all') || (me.role === 'fingler' && (fk === 'always' || (fk === 'auto' && n <= 6)));
  const allies = new Set(knowsAllies ? g.players.filter(p => p.role !== 'loyal').map(p => p.id) : [me.id]);
  if (me.role === 'pacifist' && pk === 'fingler') allies.add(finglerId);
  const fingler = knowsAllies || me.role === 'fingler' || (me.role === 'pacifist' && pk === 'fingler') ? finglerId : null;
  return { evil, allies, fingler };
}

// How suspicious each player looks to a Loyalist (higher = more likely on the Fingler's side).
function suspicion(g, me) {
  const s = Object.fromEntries(g.players.map(p => [p.id, 0]));
  const known = {};
  for (const h of g.history) {
    if (h.card === 'P') {
      s[h.mayor] += 1; s[h.deputy] += 1.5;
      if (h.mayor === me.id && h.passed.includes('L')) s[h.deputy] += 6; // I gave them a Loyal decree and they chose Plot
      if (h.deputy === me.id && !h.passed.includes('L')) s[h.mayor] += 4; // the Mayor handed me only Plot decrees
    } else { s[h.mayor] -= 1; s[h.deputy] -= 1; }
  }
  for (const inv of g.investigations) if (inv.by === me.id) known[inv.target] = inv.team;
  for (const [id, team] of Object.entries(known)) s[id] = team === 'loyal' ? -10 : 10;
  s[me.id] = -100;
  return s;
}

// Returns [action, arg] for a bot that must act now, or null.
function decide(g, botId, level) {
  const me = g.players.find(p => p.id === botId);
  if (!me || !me.alive) return null;
  const easy = level === 'easy', smart = level === 'smart';
  const K = knowledge(g, me);
  const S = K.evil ? null : suspicion(g, me);
  const others = g.alive.filter(p => p.id !== me.id);
  const leastSus = (ids) => ids.slice().sort((a, b) => S[a] - S[b] || Math.random() - .5)[0];
  const mostSus = (ids) => ids.slice().sort((a, b) => S[b] - S[a] || Math.random() - .5)[0];
  const mistake = easy ? 0.5 : smart ? 0.03 : 0.15;

  switch (g.phase) {
    case 'nominate': {
      const el = g.eligibleDeputies();
      if (easy || chance(mistake)) return ['nominate', rand(el)];
      if (K.evil) {
        if (g.plotDecrees >= 3 && K.fingler && el.includes(K.fingler) && K.fingler !== me.id) return ['nominate', K.fingler];
        const pals = el.filter(id => K.allies.has(id) && id !== K.fingler);
        // Usually pick a teammate, sometimes a trusted-looking Loyalist to blend in.
        if (pals.length && chance(smart ? 0.6 : 0.75)) return ['nominate', rand(pals)];
        const foes = el.filter(id => !K.allies.has(id));
        return ['nominate', rand(foes.length ? foes : el)];
      }
      return ['nominate', leastSus(el)];
    }
    case 'vote': {
      const mayor = g.mayor.id, dep = g.deputy.id;
      const desperate = g.tracker >= g.settings.chaosAfter - 1;
      if (easy || chance(mistake)) return ['vote', chance(0.6)];
      if (K.evil) {
        if (g.plotDecrees >= 3 && dep === K.fingler) return ['vote', true];
        if (K.allies.has(mayor) || K.allies.has(dep)) return ['vote', true];
        return ['vote', desperate ? chance(0.5) : chance(smart ? 0.45 : 0.3)];
      }
      if (mayor === me.id || dep === me.id) return ['vote', S[mayor === me.id ? dep : mayor] < 3];
      const worst = Math.max(S[mayor], S[dep]);
      if (g.plotDecrees >= 3 && S[dep] > 1.5) return ['vote', false];
      if (desperate && worst < 4) return ['vote', true];
      return ['vote', worst < (smart ? 1.5 : 2)];
    }
    case 'mayorDiscard': {
      const h = g.hand;
      const want = K.evil ? 'L' : 'P'; // discard what helps the other side
      if (easy) return ['discard', Math.floor(Math.random() * h.length)];
      // Smart Pacifists sometimes pass a Loyal decree early to look innocent.
      if (K.evil && smart && g.plotDecrees < 2 && h.filter(c => c === 'L').length === 1 && chance(0.35)) return ['discard', h.indexOf('P')];
      const i = h.indexOf(want);
      return ['discard', i >= 0 && !chance(mistake) ? i : 0];
    }
    case 'deputyEnact': {
      const h = g.hand;
      if (!K.evil && g.vetoAvailable && h.every(c => c === 'P') && !easy) return ['veto'];
      const want = K.evil ? 'P' : 'L';
      if (easy) return ['enact', Math.floor(Math.random() * h.length)];
      if (K.evil && smart && g.plotDecrees === 0 && h.includes('L') && chance(0.3)) return ['enact', h.indexOf('L')];
      const i = h.indexOf(want);
      return ['enact', i >= 0 && !chance(mistake) ? i : 0];
    }
    case 'vetoReply':
      return ['vetoReply', !K.evil && g.tracker < g.settings.chaosAfter - 1];
    case 'peek': case 'investigateResult':
      return ['done'];
    case 'investigate': {
      const ids = others.filter(p => !p.investigated).map(p => p.id);
      if (easy || K.evil) return ['investigate', rand(ids)];
      const unknown = ids.filter(id => Math.abs(S[id]) < 10);
      return ['investigate', mostSus(unknown.length ? unknown : ids)];
    }
    case 'special': {
      const ids = others.map(p => p.id);
      if (easy) return ['special', rand(ids)];
      if (K.evil) { const pals = ids.filter(id => K.allies.has(id)); return ['special', pals.length ? rand(pals) : rand(ids)]; }
      return ['special', leastSus(ids)];
    }
    case 'execute': {
      const ids = others.map(p => p.id);
      if (easy) return ['execute', rand(ids)];
      if (K.evil) { const foes = ids.filter(id => !K.allies.has(id)); return ['execute', rand(foes.length ? foes : ids)]; }
      return ['execute', mostSus(ids)];
    }
  }
  return null;
}

// Little bits of table talk.
const LINES = {
  plotByMe: ['I had no choice, it was all Plot!', 'Blame the deck, not me 🙄', 'They gave me two Plot cards, I swear'],
  loyalByMe: ['See? Loyal. You can trust me 🕊️', 'Told you I was good'],
  accuse: ['{x} is sus 👀', 'I don\'t trust {x}', 'Why did {x} do that?? 🤔', '{x}... really?'],
  fail: ['Come on people, vote Ya!', 'Chaos is coming 😱', 'We need a government'],
};
function chatFor(g, botId, ev) {
  const me = g.players.find(p => p.id === botId);
  if (!me || !me.alive) return null;
  const last = g.history[g.history.length - 1];
  const fill = (t) => t.replace('{x}', g.players.find(p => p.id === (last && (last.deputy === botId ? last.mayor : last.deputy)))?.name || 'someone');
  if (ev.type === 'enact' && !ev.chaos && last) {
    const involved = last.mayor === botId || last.deputy === botId;
    if (involved && ev.card === 'P' && chance(0.6)) return rand(LINES.plotByMe);
    if (involved && ev.card === 'L' && chance(0.3)) return rand(LINES.loyalByMe);
    if (!involved && ev.card === 'P' && chance(0.15)) return fill(rand(LINES.accuse));
  }
  if (ev.type === 'vote' && !ev.passed && chance(0.08)) return rand(LINES.fail);
  return null;
}

module.exports = { decide, chatFor, BOT_NAMES, LEVELS };
