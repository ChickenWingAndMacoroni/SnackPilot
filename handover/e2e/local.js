// Hilfen für accountability.js und bench.js: eigener kleiner Webserver + Chrome über Playwright.
// Einmalig:  npm i playwright-core   (benutzt das installierte Chrome; anderer Browser: BROWSER_CHANNEL=msedge)
const http = require('http'), fs = require('fs'), path = require('path');
let pw; try { pw = require('playwright-core'); } catch (e) { pw = require('playwright'); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2' };

// server.root darf im Betrieb gewechselt werden (Update-Test)
function serve(root) {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(srv.root, path.normalize(p));
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(d); });
  });
  srv.root = root;
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => { srv.url = 'http://127.0.0.1:' + srv.address().port + '/'; res(srv); }));
}
const launch = () => pw.chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
module.exports = { serve, launch, REPO: path.resolve(__dirname, '../..') };
