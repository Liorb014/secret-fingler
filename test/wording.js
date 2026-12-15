// The Fingler's helpers are "Fascist" / "Fascists" (Hebrew פשיסט / פשיסטים).
// Fails if any player-facing file has a broken form like "Fascistst", "Facist", "Fascist(s)" or a leftover "Pacifist".
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = ['game.js', 'bots.js', 'server.js', 'README.md']
  .concat(fs.readdirSync(path.join(root, 'public')).filter((f) => /\.(js|html|css)$/.test(f)).map((f) => 'public/' + f));
const bad = [/Fascistst/i, /Facist/i, /Fasist/i, /Fascist\(s\)/i, /Fascistss/i, /Pacifist/, /פשיסטסט/, /פציפיסט/];
for (const f of files) {
  const text = fs.readFileSync(path.join(root, f), 'utf8');
  for (const re of bad) assert(!re.test(text), `${f} contains ${re}`);
}

// Lobby line, English and Hebrew, for every player count.
const lobby = (n) => { const loyal = Math.floor(n / 2) + 1, f = n - loyal - 1; return `${n} players: ${loyal} Loyalists, ${f} ${f === 1 ? 'Fascist' : 'Fascists'} and the Fingler.`; };
const src = fs.readFileSync(path.join(root, 'public/i18n.js'), 'utf8');
const line = src.split('\n').find((l) => l.includes('players: (\\d+) Loyalists'));
const [, re, fn] = line.match(/\[(\/.+\/), (\(m.+`)\],\s*$/);
const regex = eval(re), he = eval(fn);
for (let n = 5; n <= 20; n++) {
  const en = lobby(n);
  assert(regex.test(en), `Hebrew pattern misses: ${en}`);
  const out = en.replace(regex, he);
  assert(!/Fascist|פשיסטסט/.test(out), out);
}
assert.strictEqual(lobby(5), '5 players: 3 Loyalists, 1 Fascist and the Fingler.');
assert.strictEqual(lobby(7), '7 players: 4 Loyalists, 2 Fascists and the Fingler.');
assert.strictEqual(lobby(5).replace(regex, he), '5 שחקנים: 3 נאמנים, פשיסט אחד והפינגלר.');
assert.strictEqual(lobby(7).replace(regex, he), '7 שחקנים: 4 נאמנים, 2 פשיסטים והפינגלר.');
console.log('wording OK');
