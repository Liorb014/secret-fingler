// The loading page: the game marks its answers, says that it is up, and serves the page and the worker that shows it.
const assert = require('assert');
const http = require('http');
const { serveLoading } = require('../loading.js');

const server = http.createServer((req, res) => { if (!serveLoading(req, res)) res.writeHead(200).end('the game'); });
server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  try {
    const up = await fetch(`${base}/api/health?now=1`);
    assert.deepStrictEqual(await up.json(), { ok: true });
    assert.strictEqual(up.headers.get('access-control-allow-origin'), '*', 'the static page asks from its own address');

    const game = await fetch(`${base}/?room=ABCD`);
    assert.strictEqual(await game.text(), 'the game');
    assert.strictEqual(game.headers.get('x-game'), 'secret-fingler');

    const page = await fetch(`${base}/loading.html`);
    assert.ok(page.headers.get('content-type').includes('text/html'));
    assert.ok((await page.text()).includes('https://secret-fingler.onrender.com'));

    const sw = await fetch(`${base}/sw.js`);
    assert.ok(sw.headers.get('content-type').includes('javascript'));
    assert.match(await sw.text(), /const CACHE = "loading-[0-9a-f]{12}"/, 'carries the fingerprint of the page');
    console.log('loading page ok');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { server.close(); server.closeAllConnections(); }
});
