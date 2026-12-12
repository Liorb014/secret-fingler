// Bots vs bots: checks every bot move is legal and prints win rates per difficulty.
const { Game } = require('../game');
const { decide } = require('../bots');
for (const level of ['easy', 'normal', 'smart']) {
  const wins = { loyal: 0, plot: 0 };
  for (let gi = 0; gi < 1000; gi++) {
    const n = 5 + (gi % 8);
    const g = new Game(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'B' + i })));
    let steps = 0;
    while (g.phase !== 'over') {
      if (++steps > 3000) throw new Error('stuck ' + g.phase);
      for (const id of g.actors()) {
        const d = decide(g, id, level);
        if (!d) throw new Error('no decision ' + g.phase);
        const e = g.act(id, d[0], d[1]);
        if (e) throw new Error(`${level} ${g.phase} ${d}: ${e}`);
        if (g.phase !== 'vote') break;
      }
    }
    wins[g.winner]++;
  }
  console.log(level, wins);
}
