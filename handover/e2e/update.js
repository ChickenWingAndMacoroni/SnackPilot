// Update-Weg wie auf dem iPad: alte Version mit Service Worker → neue Version wird erkannt
const { chromium } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const DIR = '/tmp/claude-0/s/588565996808/scratchpad/mig';
const PORT = 8767;
const URL = 'http://localhost:' + PORT + '/';
const FROM = process.argv[2] || '67e1f18';
function cacheOf(rev) { return execSync(`git -C /home/user/Aoi-2.0 show ${rev}:sw.js`).toString().match(/CACHE = '([^']+)'/)[1]; }
const OLD = cacheOf(FROM), NEW = cacheOf('HEAD');
function deploy(rev) {
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
  execSync(`git -C /home/user/Aoi-2.0 archive ${rev} | tar -x -C ${DIR}`);
  execSync(`find ${DIR} -type f -exec touch {} +`); // wie GitHub Pages: neues Datum bei jeder Veröffentlichung
}
(async () => {
  deploy(FROM);
  console.log('Update von', FROM, '(' + OLD + ') auf HEAD (' + NEW + ')');
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', DIR], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1080, height: 810 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const keys = () => page.evaluate(() => caches.keys());
  try {
    await page.goto(URL);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.evaluate(() => localStorage.setItem('kiosk-data-v1', JSON.stringify({ marker: 'alte Daten', sales: [], shifts: [], products: [], moves: [], settings: {} })));
    console.log('1. alte Version offen, Caches:', await keys(), '| neue Funktionen da?', await page.evaluate(() => !!window.SnackLogic));
    deploy('HEAD');
    // App wird am nächsten Tag geöffnet: zuerst kommt noch die alte Version aus dem Cache
    await page.goto(URL);
    console.log('2. erneut geöffnet (noch alt aus Cache):', await page.evaluate(() => !!window.SnackLogic));
    let ok = false;
    for (let i = 0; i < 100 && !ok; i++) {
      ok = await page.evaluate(async ([n, o]) => { const k = await caches.keys(); return k.indexOf(n) >= 0 && k.indexOf(o) < 0 && (await (await caches.open(n)).keys()).length > 0; }, [NEW, OLD]);
      if (!ok) await page.waitForTimeout(300);
    }
    if (!ok) throw new Error('neuer Service Worker nicht aktiv nach 30 s');
    console.log('3. im Hintergrund aktualisiert, Caches:', await keys());
    // App schließen und neu öffnen
    await page.goto(URL);
    await page.waitForSelector('[data-a="practice"]', { timeout: 10000 });
    const r = await page.evaluate(() => ({ logic: !!window.SnackLogic, fx: !!window.SnackFX, marker: JSON.parse(localStorage.getItem('kiosk-data-v1')).marker }));
    console.log('4. nach Neustart:', JSON.stringify(r), '| Fehler:', errs.length ? errs : 'keine');
    console.log(r.logic && r.fx && r.marker === 'alte Daten' && !errs.length ? 'UPDATE OK' : 'UPDATE PROBLEM');
  } finally { await b.close(); srv.kill(); }
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
