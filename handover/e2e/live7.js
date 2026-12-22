// Test gegen die echte Seite: Service Worker, kompletter Offline-Cache, App + Effekte laufen ohne Internet
const { chromium, devices } = require('playwright');
const URL = 'https://chickenwingandmacoroni.github.io/SnackPilot/';
let passes = 0; const fails = [];
function check(name, ok, info) {
  if (ok) { passes++; console.log('  ✔ ' + name); }
  else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
async function poll(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 300)); } return false; }
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPad (gen 7) landscape'], timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('[data-a="practice"]', { timeout: 15000 });
  const sw = await page.evaluate(async () => {
    const t = await (await fetch('sw.js', { cache: 'no-store' })).text();
    return { cache: t.match(/var CACHE = '([^']+)'/)[1], files: t.match(/var FILES = \[([\s\S]*?)\];/)[1].split(',').length };
  });
  check('Live: neue Version veröffentlicht (' + sw.cache + ', ' + sw.files + ' Dateien)', sw.cache === 'kiosk-v7' && sw.files === 22, sw);
  const full = await poll(() => page.evaluate(async (name) => {
    if (!navigator.serviceWorker.controller) return false;
    const k = await caches.keys();
    return k.length === 1 && k[0] === name && (await (await caches.open(name)).keys()).length === 22;
  }, sw.cache), 30000);
  check('Offline-Speicher komplett (alle 22 Dateien inkl. fx.js)', full, await page.evaluate(async () => caches.keys()));
  check('Effekte geladen, Automatik erkennt „voll“', await poll(() => page.evaluate(() => !!window.SnackFX && /fx-full/.test(document.documentElement.className)), 6000));

  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-a="practice"]', { timeout: 10000 });
  const off = await page.evaluate(() => ({
    fx: !!window.SnackFX, logic: !!window.SnackLogic, cls: document.documentElement.className,
    orbs: document.querySelectorAll('#ambient .orb').length,
    font: document.fonts ? document.fonts.check('800 20px Outfit') : null
  }));
  check('Ohne Internet: App + Effekte starten, gemerkte Stufe sofort aktiv', off.fx && off.logic && /fx-full/.test(off.cls) && off.orbs === 3, off);
  await page.tap('[data-a="practice"]');
  await page.waitForSelector('.tile');
  await page.locator('.tile').nth(0).tap();
  check('Ohne Internet: Produkt fliegt in den Warenkorb', await poll(() => page.evaluate(() => document.querySelectorAll('#fx .fx-fly').length > 0), 1500));
  await page.tap('#pay-btn'); await page.tap('.modal [data-a="exact"]'); await page.tap('.modal [data-a="done"]');
  check('Ohne Internet: Verkauf (Übung) mit Haken abgeschlossen', (await page.evaluate(() => !!document.querySelector('#fx .fx-success'))) && /Gespeichert/.test(await page.textContent('#toast')));
  const imgs = await page.evaluate(() => Array.prototype.filter.call(document.querySelectorAll('.tile img'), (i) => i.complete && i.naturalWidth > 0).length);
  check('Ohne Internet: alle Produktfotos da', imgs === 9, imgs);
  check('Keine JS-Fehler', errors.length === 0, errors);
  await b.close();
  console.log(`\n${passes} bestanden, ${fails.length} fehlgeschlagen`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
