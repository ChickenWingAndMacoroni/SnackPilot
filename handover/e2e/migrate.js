// Upgrade-Test: Daten aus der alten Version (2254e72) → neue Version (HEAD) auf derselben Adresse
const { chromium, devices } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const DIR = '/tmp/claude-0/s/588565996808/scratchpad/mig';
const PORT = 8766;
const URL = 'http://localhost:' + PORT + '/';

let passes = 0; const fails = [];
function check(name, ok, info) {
  if (ok) { passes++; console.log('  ✔ ' + name); }
  else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function deploy(rev) {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  execSync(`git -C /home/user/Aoi-2.0 archive ${rev} | tar -x -C ${DIR}`);
}
async function open(b, storageState) {
  const ctx = await b.newContext(Object.assign({ ...devices['iPad (gen 7) landscape'], locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' }, storageState ? { storageState } : {}));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const tap = (sel) => page.tap(sel);
  const np = async (keys) => { for (const k of keys) await tap(`.modal [data-a="k"][data-k="${k}"]`); await tap('.modal [data-a="ok"]'); };
  const st = (fn, arg) => page.evaluate(fn, arg);
  return { ctx, page, errs, tap, np, st };
}

(async () => {
  deploy('2254e72');
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', DIR], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const b = await chromium.launch();
  try {
    // ---------- alte Version: Daten anlegen wie im echten Betrieb
    console.log('Alte Version (2254e72)');
    let s = await open(b);
    await s.page.goto(URL);
    await s.tap('[data-a="admin"]'); await s.np('1234');
    await s.tap('[data-a="tab"][data-tab="stock"]');
    const n = await s.page.$$eval('[data-a="stock-in"]', (e) => e.length);
    for (let i = 0; i < n; i++) { await s.page.locator('[data-a="stock-in"]').nth(i).tap(); await s.np('20'); }
    await s.tap('[data-a="admin-exit"]');
    // Schicht 1: 10 € Start, 3 Verkäufe, Kasse und Lager stimmen nicht ganz
    await s.tap('[data-a="start-shift"]'); await s.page.fill('#sellers', 'Alt Team');
    await s.page.locator('[data-a="count"][data-d="200"]').tap(); await s.np('5');
    await s.tap('[data-a="start-confirm"]'); await s.tap('.modal [data-a="yes"]');
    const tiles = s.page.locator('.tile');
    for (const t of [0, 0, 1, 2]) await tiles.nth(t).tap();
    await s.tap('#pay-btn'); await s.tap('.modal [data-a="exact"]'); await s.tap('.modal [data-a="done"]');
    await tiles.nth(3).tap();
    await s.tap('#pay-btn'); await s.tap('.modal [data-a="exact"]'); await s.tap('.modal [data-a="done"]');
    await s.tap('[data-a="end-shift"]');
    await s.page.locator('[data-a="count"][data-d="1000"]').tap(); await s.np('1');
    await s.tap('[data-a="end-next"]'); await s.tap('.modal [data-a="yes"]');
    const sc = s.page.locator('[data-a="stockcount"]');
    const cnt = await sc.count();
    for (let i = 0; i < cnt; i++) { await sc.nth(i).tap(); await s.np(i === 0 ? '17' : (i === 1 ? '19' : (i === 2 ? '19' : (i === 3 ? '19' : '20')))); }
    await s.tap('[data-a="end-finish"]'); await s.tap('.modal [data-a="yes"]');
    await s.tap('[data-a="home"]');
    // Schicht 2 bleibt offen (so wie das iPad mitten in der Pause aktualisiert werden könnte)
    await s.tap('[data-a="start-shift"]'); await s.page.fill('#sellers', 'Offen Team');
    await s.page.locator('[data-a="count"][data-d="200"]').tap(); await s.np('5');
    await s.tap('[data-a="start-confirm"]'); await s.tap('.modal [data-a="yes"]');
    await tiles.nth(1).tap();
    await s.tap('#pay-btn'); await s.tap('.modal [data-a="exact"]'); await s.tap('.modal [data-a="done"]');
    const old = await s.st(() => { const x = window.__kiosk.state(); return { keys: Object.keys(x), sales: x.sales.length, shifts: x.shifts.length, open: !!x.shift, item: x.sales[0].i[0] }; });
    console.log('  alte Daten:', JSON.stringify(old));
    check('Alte Version ohne Fehler', s.errs.length === 0, s.errs);
    const storage = await s.ctx.storageState();
    await s.ctx.close();

    // ---------- neue Version auf derselben Adresse
    deploy('HEAD');
    console.log('Neue Version (HEAD) mit den alten Daten');
    s = await open(b, storage);
    await s.page.goto(URL);
    await s.page.waitForSelector('.tile', { timeout: 10000 });
    const st0 = await s.st(() => { const x = window.__kiosk.state(); return { sales: x.sales.length, shifts: x.shifts.length, open: !!x.shift, cancels: Array.isArray(x.cancels), sec: !!x.sec, breaks: x.settings.breaks.length, cover: x.settings.coverDays, setup: !!x.setup }; });
    check('Alle alten Verkäufe/Schichten noch da, offene Schicht läuft weiter', st0.sales === old.sales && st0.shifts === old.shifts && st0.open, st0);
    check('Neue Felder ergänzt (Abbrüche, PIN-Schutz, Pausen, Einkauf)', st0.cancels && st0.sec && st0.breaks === 2 && st0.cover === 5 && st0.setup, st0);
    await s.page.locator('.tile').nth(0).tap(); await s.tap('#cart-clear');
    check('Abbruch wird in alter Schicht protokolliert', (await s.st(() => window.__kiosk.state().cancels.length)) === 1);
    // Spontan-Kontrolle in der alten, offenen Schicht
    await s.tap('[data-a="admin"]'); await s.np('1234'); await s.page.waitForSelector('.tabs');
    await s.tap('[data-a="spot-check"]');
    await s.page.locator('[data-a="count"][data-d="1000"]').tap(); await s.np('1');
    await s.tap('[data-a="check-confirm"]'); await s.tap('.modal [data-a="yes"]');
    const res = (await s.page.textContent('.modal')) || '';
    check('Spontan-Kontrolle in alter Schicht funktioniert', /Kontrolle|Kasse/.test(res), res.slice(0, 80));
    await s.tap('.modal [data-a="close"]');
    check('Kontrolle gespeichert', (await s.st(() => (window.__kiosk.state().shift.checks || []).length)) === 1);
    // Alle Admin-Tabs öffnen
    for (const tab of ['overview', 'stats', 'products', 'stock', 'shopping', 'shifts', 'sales', 'settings']) {
      await s.tap(`[data-a="tab"][data-tab="${tab}"]`);
      await s.page.waitForTimeout(150);
    }
    await s.tap('[data-a="tab"][data-tab="stats"]');
    check('Statistik zeigt 5 Diagramme mit alten Daten', (await s.page.locator('.card.chart').count()) === 5);
    const statText = await s.page.textContent('.page');
    check('Gewinn ohne Einkaufspreise: Hinweis statt falscher Zahl', /Einkaufspreis/.test(statText));
    await s.tap('[data-a="tab"][data-tab="shifts"]');
    await s.page.locator('[data-a="shift-detail"]').first().tap();
    await s.page.waitForSelector('.modal');
    check('Bericht einer alten Schicht öffnet', /Alt Team/.test(await s.page.textContent('.modal')));
    await s.tap('.modal [data-a="close"]');
    await s.tap('[data-a="tab"][data-tab="settings"]');
    await s.page.waitForFunction(() => document.querySelector('#snap-list') && /Kopie/.test(document.querySelector('#snap-list').textContent), null, { timeout: 8000 });
    check('Tägliche Sicherheitskopie der alten Daten angelegt', true);
    await s.tap('[data-a="admin-exit"]');
    // Übungsmodus darf echte Daten nicht verändern
    const before = await s.st(() => JSON.stringify(window.__kiosk.state().sales));
    await s.tap('[data-a="help"]'); await s.tap('.modal [data-a="go-practice"]');
    await s.page.waitForSelector('#coach:not(.hidden)');
    await s.page.locator('.tile').nth(0).tap();
    await s.tap('[data-a="practice-stop"]').catch(async () => { await s.tap('#coach [data-a="coach-end"]'); });
    await s.page.waitForTimeout(200);
    if (await s.page.isVisible('.modal [data-a="yes"]')) await s.tap('.modal [data-a="yes"]');
    const after = await s.st(() => ({ sales: JSON.stringify(window.__kiosk.state().sales), open: window.__kiosk.state().shift && window.__kiosk.state().shift.sellers }));
    check('Übung beendet: echte Verkäufe unverändert, alte Schicht wieder da', after.sales === before && after.open === 'Offen Team', after.open);
    // Alte Schicht beenden
    await s.tap('[data-a="end-shift"]');
    await s.page.locator('[data-a="count"][data-d="1000"]').tap(); await s.np('1');
    await s.tap('[data-a="end-next"]'); await s.tap('.modal [data-a="yes"]');
    const sc2 = s.page.locator('[data-a="stockcount"]');
    const c2 = await sc2.count();
    const stock = await s.st(() => window.__kiosk.state().products.filter((p) => p.active !== false && !p.deleted).map((p) => p.stock));
    for (let i = 0; i < c2; i++) { await sc2.nth(i).tap(); await s.np(String(stock[i] != null ? stock[i] : 20)); }
    await s.tap('[data-a="end-finish"]'); await s.tap('.modal [data-a="yes"]');
    await s.tap('[data-a="home"]');
    const last = await s.st(() => { const all = window.__kiosk.state().shifts; const x = all[all.length - 1]; return { n: all.length, open: !!window.__kiosk.state().shift, sellers: x.sellers, checks: (x.checks || []).length, cancels: x.cancels && x.cancels.total.count }; });
    check('Alte Schicht beendet: Kontrolle + Abbruch im Bericht', last.n === 2 && !last.open && last.sellers === 'Offen Team' && last.checks === 1 && last.cancels === 1, last);
    await s.page.reload(); await s.page.waitForSelector('[data-a="start-shift"]');
    check('Neue Version ohne JS-Fehler', s.errs.length === 0, s.errs);
    await s.ctx.close();
  } finally {
    await b.close();
    srv.kill();
  }
  console.log(`\n${passes} bestanden, ${fails.length} fehlgeschlagen`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
