const { Game } = require('../game');
const pickR = a => a[Math.floor(Math.random() * a.length)];
const wins = { loyal: 0, plot: 0 }, reasons = {};
for (let gi = 0; gi < 3000; gi++) {
  const n = 5 + (gi % 16);
  const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })));
  let steps = 0;
  while (g.phase !== 'over') {
    if (++steps > 2000) throw new Error('stuck in ' + g.phase);
    const total = g.deck.length + g.discard.length + g.hand.length + g.loyalDecrees + g.plotDecrees + (g.peeked ? 0 : 0);
    if (total !== 17) throw new Error('card count ' + total + ' in ' + g.phase);
    const m = g.mayor.id, alive = g.alive.filter(p => p.id !== m).map(p => p.id);
    let e;
    switch (g.phase) {
      case 'nominate': e = g.act(m, 'nominate', pickR(g.eligibleDeputies())); break;
      case 'vote': for (const p of g.alive) e = g.act(p.id, 'vote', Math.random() < 0.6) || e; break;
      case 'mayorDiscard': e = g.act(m, 'discard', 0); break;
      case 'deputyEnact': e = g.act(g.deputy.id, Math.random() < 0.3 && g.vetoAvailable !== false && g.plotDecrees >= 5 && !g.vetoAsked ? 'veto' : 'enact', 0); break;
      case 'vetoReply': e = g.act(m, 'vetoReply', Math.random() < 0.5); break;
      case 'peek': case 'investigateResult': e = g.act(m, 'done'); break;
      case 'investigate': e = g.act(m, 'investigate', pickR(g.alive.filter(p => p.id !== m && !p.investigated).map(p => p.id))); break;
      case 'special': case 'execute': e = g.act(m, g.phase, pickR(alive)); break;
    }
    if (e) throw new Error(g.phase + ': ' + e);
    for (const p of g.players) g.view(p.id);
  }
  wins[g.winner]++; reasons[g.winReason] = (reasons[g.winReason] || 0) + 1;
}
console.log(wins, reasons);
