// Rückweg-Test mit Service Worker: Version 3 → Zweig version-2 → wieder Version 3, Daten dürfen nicht verloren gehen
const { chromium } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const { makeSeed } = require('./test3-seed.js');
const DIR = '/tmp/claude-0/s/588565996808/scratchpad/rb';
const PORT = 8768;
const URL = 'http://localhost:' + PORT + '/';
let passes = 0; const fails = [];
function check(name, ok, info) {
  if (ok) { passes++; console.log('  ✔ ' + name); }
  else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function deploy(rev) {
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
  execSync(`git -C /home/user/Aoi-2.0 archive ${rev} | tar -x -C ${DIR}`);
  execSync(`find ${DIR} -type f -exec touch {} +`); // wie GitHub Pages: jede Veröffentlichung bekommt ein neues Datum
}
const NEW = execSync("git -C /home/user/Aoi-2.0 show ccr-c3c48a93-uehtq5:sw.js").toString().match(/CACHE = '([^']+)'/)[1];
(async () => {
  deploy('ccr-c3c48a93-uehtq5');
  const srv = spawn('python3', ['-u', '-m', 'http.server', String(PORT), '--directory', DIR], { stdio: ['ignore', 'ignore', fs.openSync('/tmp/claude-0/s/588565996808/scratchpad/rb-server.log', 'w')] });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1080, height: 810 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const tap = (sel) => page.tap(sel);
  const np = async (keys) => { for (const k of keys) await tap(`.modal [data-a="k"][data-k="${k}"]`); await tap('.modal [data-a="ok"]'); };
  const st = (fn, arg) => page.evaluate(fn, arg);
  async function waitCache(name) {
    for (let i = 0; i < 100; i++) {
      const ok = await page.evaluate(async (n) => { const k = await caches.keys(); return k.length === 1 && k[0] === n && (await (await caches.open(n)).keys()).length > 0; }, name);
      if (ok) return true;
      await page.waitForTimeout(300);
    }
    return false;
  }
  try {
    // ---------- Version 3 mit vier Wochen Daten
    console.log('Version 3 (jetzt online)');
    await page.goto(URL);
    await st(() => navigator.serviceWorker.ready.then(() => true));
    check('Neue Version aktiv (Cache ' + NEW + ')', await waitCache(NEW));
    const base = await st(() => window.__kiosk.state());
    const seeded = makeSeed(base);
    seeded.cancels = [{ t: Date.now(), s: 'sh0_0', type: 'clear', amt: 100, n: 2 }];
    seeded.setup.practiced = true;
    await st((s) => localStorage.setItem('kiosk-data-v1', JSON.stringify(s)), seeded);
    await page.goto(URL);
    await page.waitForSelector('[data-a="practice"]');
    const v3 = await st(() => { const x = window.__kiosk.state(); return { sales: x.sales.length, shifts: x.shifts.length, cancels: x.cancels.length, breaks: x.settings.breaks.length, cost: x.products[0].cost }; });
    console.log('  Daten:', JSON.stringify(v3));

    // ---------- Rückweg: Zweig version-2
    deploy('version-2');
    console.log('Rückweg auf version-2');
    await page.goto(URL); // erster Start: noch Version 3 aus dem Speicher, alte Version lädt im Hintergrund
    check('Umschalten auf alte Version im Hintergrund (Cache kiosk-v2-backup)', await waitCache('kiosk-v2-backup'));
    await page.goto(URL); // App schließen und neu öffnen
    await page.waitForSelector('[data-a="start-shift"]');
    const old = await st(() => ({ logic: !!window.SnackLogic, practice: !!document.querySelector('[data-a="practice"]'), sales: window.__kiosk.state().sales.length, shifts: window.__kiosk.state().shifts.length }));
    check('Alte Version läuft (ohne neue Knöpfe)', !old.logic && !old.practice, old);
    check('Alle Verkäufe und Schichten sind in der alten Version da', old.sales === v3.sales && old.shifts === v3.shifts, old);
    // In der alten Version weiterarbeiten: Schicht starten und verkaufen
    await tap('[data-a="start-shift"]'); await page.fill('#sellers', 'Rückweg Team');
    await page.locator('[data-a="count"][data-d="200"]').tap(); await np('5');
    await tap('[data-a="start-confirm"]'); await tap('.modal [data-a="yes"]');
    await page.waitForSelector('.tile');
    await page.locator('.tile').nth(2).tap();
    await tap('#pay-btn'); await tap('.modal [data-a="exact"]'); await tap('.modal [data-a="done"]');
    const raw = await st(() => JSON.parse(localStorage.getItem('kiosk-data-v1')));
    check('Verkauf in alter Version gespeichert', raw.sales.length === v3.sales + 1 && !!raw.shift, raw.sales.length);
    check('Neue Daten (Abbrüche, Pausen, Einkaufspreise) bleiben beim Speichern erhalten',
      raw.cancels && raw.cancels.length === 1 && raw.settings.breaks.length === 2 && raw.products[0].cost === v3.cost && raw.setup.practiced === true,
      { cancels: raw.cancels && raw.cancels.length, breaks: raw.settings.breaks && raw.settings.breaks.length, cost: raw.products[0].cost });

    // ---------- Wieder vor auf Version 3
    deploy('ccr-c3c48a93-uehtq5');
    console.log('Wieder vor auf Version 3');
    await page.goto(URL);
    check('Neue Version lädt wieder im Hintergrund (Cache ' + NEW + ')', await waitCache(NEW));
    await page.goto(URL);
    await page.waitForSelector('.tile');
    const back = await st(() => { const x = window.__kiosk.state(); return { logic: !!window.SnackLogic, sales: x.sales.length, shift: x.shift && x.shift.sellers, cancels: x.cancels.length }; });
    check('Version 3 läuft wieder, Verkauf aus der alten Version ist da, Schicht läuft weiter',
      back.logic && back.sales === v3.sales + 1 && back.shift === 'Rückweg Team' && back.cancels === 1, back);
    await tap('[data-a="admin"]'); await np('1234'); await page.waitForSelector('.tabs');
    await tap('[data-a="tab"][data-tab="stats"]');
    check('Statistik funktioniert danach', (await page.locator('.card.chart').count()) === 5);
    check('Keine JS-Fehler auf dem ganzen Weg', errs.length === 0, errs);
  } finally {
    await b.close(); srv.kill();
    fs.rmSync(DIR, { recursive: true, force: true });
  }
  console.log(`\n${passes} bestanden, ${fails.length} fehlgeschlagen`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
