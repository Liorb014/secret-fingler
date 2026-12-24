// The page players see while the server wakes up, and the service worker that shows it (see loading/).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const page = fs.readFileSync(path.join(__dirname, 'loading', 'site', 'index.html'));
// The worker carries the page's fingerprint, so browsers fetch the page again when it changes.
const worker = fs.readFileSync(path.join(__dirname, 'loading', 'sw.js'), 'utf8')
  .replace('__VERSION__', crypto.createHash('sha256').update(page).digest('hex').slice(0, 12));

// Marks every answer as the game's own, and answers what the loading page needs. True when the request is dealt with.
function serveLoading(req, res) {
  res.setHeader('X-Game', 'secret-fingler'); // sw.js tells the game from the host's waking page by it
  const send = (type, body, headers) => { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...headers }); res.end(body); return true; };
  switch (req.url.split('?')[0]) {
    // Is the game up? The loading page asks from its own address too.
    case '/api/health': return send('application/json', '{"ok":true}', { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    case '/loading.html': return send('text/html; charset=utf-8', page);
    case '/sw.js': return send('text/javascript; charset=utf-8', worker);
  }
  return false;
}

module.exports = { serveLoading };
