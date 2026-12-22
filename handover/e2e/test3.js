// E2E-Test der neuen Funktionen (Übung, Sicherheit, Statistik, Einkauf, Backup, Datenschutz)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const L = require('/home/user/Aoi-2.0/logic.js');
const OUT = '/tmp/claude-0/s/588565996808/scratchpad/shots/';
fs.mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:8765/';

const fails = [];
let passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('  ✔ ' + name); }
  else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
const pad = (n) => ('0' + n).slice(-2);
const eur = (c) => { const neg = c < 0; c = Math.abs(Math.round(c)); const s = Math.floor(c / 100) + ',' + pad(c % 100) + ' €'; return neg ? '−' + s : s; };

function helpers(page) {
  const tap = (sel) => page.tap(sel);
  const np = async (keys) => { for (const k of keys) await tap(`.modal [data-a="k"][data-k="${k}"]`); await tap('.modal [data-a="ok"]'); };
  const st = (fn, arg) => page.evaluate(fn, arg);
  const login = async () => { await tap('[data-a="admin"]'); await np('1234'); await page.waitForSelector('.tabs'); };
  const modalText = async () => (await page.textContent('.modal')) || '';
  return { tap, np, st, login, modalText };
}

async function newPage(b, opts) {
  const ctx = await b.newContext(Object.assign({ ...devices['iPad (gen 7) landscape'], locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block', acceptDownloads: true }, opts || {}));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return { ctx, page, errs };
}

// ------------------------------------------------------------------ Teil A: frisches iPad
async function partA(b) {
  console.log('\nTeil A – frisches iPad');
  const { ctx, page, errs } = await newPage(b);
  await page.clock.install({ time: new Date('2026-12-14T09:20:00+01:00') });
  await page.goto(URL);
  const { tap, np, st, login, modalText } = helpers(page);

  // Datenschutz + Hilfe vom Startbildschirm
  await tap('[data-a="privacy"]');
  check('Datenschutz-Info erklärt, dass alles nur auf dem Gerät bleibt', /nur auf diesem (iPad|Gerät)/.test(await modalText()));
  await page.screenshot({ path: OUT + 'a1-datenschutz.png' });
  await tap('.modal [data-a="close"]');
  await tap('[data-a="help"]');
  check('Hilfe erklärt das Verkaufen', /So verkaufst du/.test(await modalText()));
  await page.screenshot({ path: OUT + 'a2-hilfe.png' });
  await tap('.modal [data-a="close"]');

  // Übungsmodus mit Coach
  const before = await st(() => localStorage.getItem('kiosk-data-v1'));
  await tap('[data-a="practice"]');
  const coach = async () => (await page.isVisible('#coach')) ? (await page.textContent('#coach')) : '';
  check('Übung: Coach sagt „Tippe auf ein Produkt“', /Tippe auf ein Produkt/.test(await coach()), await coach());
  check('Übung: Banner „nichts wird gespeichert“', /nichts wird gespeichert/.test(await page.textContent('.top')));
  await page.screenshot({ path: OUT + 'a3-uebung-1.png' });
  await page.locator('.tile').first().tap();
  check('Übung Schritt 2: ＋ antippen', /＋|\+/.test(await coach()) && /noch eins/.test(await coach()), await coach());
  await page.locator('.qty [data-a="inc"]').first().tap();
  check('Übung Schritt 3: Bezahlen', /Bezahlen/.test(await coach()), await coach());
  await tap('#pay-btn');
  check('Übung Schritt 4: Geld antippen', /5 €/.test(await coach()), await coach());
  check('Übung: Ziel-Knopf ist markiert', await page.isVisible('.quick .coach-target'));
  await page.screenshot({ path: OUT + 'a4-uebung-bezahlen.png' });
  await tap('.modal [data-a="addm"][data-v="500"]');
  check('Übung Schritt 5: Rückgeld + abschließen', /Rückgeld/.test(await coach()) && /abschließen/.test(await coach()), await coach());
  await tap('.modal [data-a="done"]');
  check('Übung: „Geschafft“ am Ende', /Geschafft/.test(await modalText()));
  await page.screenshot({ path: OUT + 'a5-uebung-fertig.png' });
  await tap('.modal [data-a="practice-end"]');
  const after = await st(() => JSON.parse(localStorage.getItem('kiosk-data-v1') || 'null'));
  check('Übung: kein echter Verkauf gespeichert', after && after.sales.length === 0 && !after.shift, after && after.sales.length);
  check('Übung: Lagerbestand unverändert', before === null || JSON.stringify(JSON.parse(before).products) === JSON.stringify(after.products));
  check('Übung: Coach wieder weg', !(await page.isVisible('#coach')));
  check('Übung: als erledigt gemerkt', after && after.setup && after.setup.practiced === true);

  // PIN-Sperre
  for (let i = 0; i < 5; i++) { await tap('[data-a="admin"]'); await np('0000'); if (await page.isVisible('.modal [data-a="cancel"]')) await tap('.modal [data-a="cancel"]'); if (await page.isVisible('.modal [data-a="close"]')) break; }
  check('PIN: nach 5 Fehlversuchen gesperrt', /gesperrt/i.test(await page.textContent('body')));
  if (await page.isVisible('.modal [data-a="close"]')) await tap('.modal [data-a="close"]');
  await tap('[data-a="admin"]');
  check('PIN: während der Sperre kein Ziffernblock', !(await page.isVisible('.modal .np')) && /gesperrt/i.test(await modalText()));
  await page.screenshot({ path: OUT + 'a6-pin-gesperrt.png' });
  await tap('.modal [data-a="close"]');
  await page.clock.fastForward('05:01');
  await login();
  check('PIN: Herr Putz sieht die Fehlversuche', /5 falsche PIN/.test(await page.textContent('.page')));
  check('Erste Schritte: Checkliste sichtbar', /Erste Schritte/.test(await page.textContent('.page')));
  await page.screenshot({ path: OUT + 'a7-uebersicht.png', fullPage: true });

  // Einkaufspreis per Packungs-Rechner (Duplo: 2,99 € für 10 Stück)
  await tap('[data-a="tab"][data-tab="products"]');
  await page.locator('[data-a="prod-edit"]').first().tap();
  await tap('.modal [data-a="packcalc"]');
  await np('2,99');
  await np('10');
  check('Packungs-Rechner: 0,30 € pro Stück', /0,30 €/.test(await modalText()), await modalText());
  check('Gewinn pro Stück wird angezeigt (0,20 €)', /0,20 €/.test(await modalText()));
  await page.screenshot({ path: OUT + 'a8-produkt-ek.png' });
  await tap('.modal [data-a="save"]');
  const duplo = await st(() => window.__kiosk.state().products[0]);
  check('Einkaufspreis und Packung gespeichert', duplo.cost === 30 && duplo.pack === 10, duplo);

  // Lager füllen
  await tap('[data-a="tab"][data-tab="stock"]');
  const n = await page.locator('[data-a="stock-in"]').count();
  for (let i = 0; i < n; i++) { await page.locator('[data-a="stock-in"]').nth(i).tap(); await np('20'); }

  // Pausenzeiten
  await tap('[data-a="tab"][data-tab="settings"]');
  await tap('[data-a="breaks"]');
  check('Pausen-Editor hat Zeitfelder', (await page.locator('.modal input[type="time"]').count()) >= 2);
  await page.screenshot({ path: OUT + 'a9-pausen.png' });
  await tap('.modal [data-a="save"]');
  check('Pausenzeiten bestätigt', await st(() => window.__kiosk.state().setup.breaksOk === true));
  await tap('[data-a="admin-exit"]');

  // Schicht mit Abbrüchen
  await tap('[data-a="start-shift"]');
  await page.fill('#sellers', 'Lena, Tim');
  await page.locator('[data-a="count"][data-d="1000"]').tap(); await np('1');
  await tap('[data-a="start-confirm"]'); await tap('.modal [data-a="yes"]');
  await page.waitForSelector('.tile');
  const tiles = page.locator('.tile');
  await tiles.nth(0).tap(); await tiles.nth(0).tap();
  await page.locator('.qty [data-a="dec"]').first().tap(); // 1 Duplo entfernt
  await tap('#pay-btn'); await tap('.modal [data-a="exact"]'); await tap('.modal [data-a="done"]');
  const sale = await st(() => window.__kiosk.state().sales[0]);
  check('Verkauf speichert den Einkaufspreis', JSON.stringify(sale.i) === JSON.stringify([[duplo.id, 1, 50, 30]]), sale.i);
  await tiles.nth(1).tap(); await tap('#cart-clear');
  await tiles.nth(2).tap();
  await page.reload();
  await page.waitForSelector('.tile');
  const cancels = await st(() => window.__kiosk.state().cancels.map((c) => c.type + ':' + c.amt));
  check('Abbrüche protokolliert (entfernt, geleert, neu geladen)', JSON.stringify(cancels) === JSON.stringify(['remove:50', 'clear:50', 'reload:100']), cancels);
  check('Warenkorb nach Neuladen leer', (await page.textContent('#cart-total')).trim() === '0,00 €');

  // Spontan-Kontrolle: Soll 10,00 + 0,50 = 10,50; gezählt 10,00
  await login();
  await tap('[data-a="spot-check"]');
  await page.locator('[data-a="count"][data-d="1000"]').tap(); await np('1');
  await page.screenshot({ path: OUT + 'a10-kontrolle.png' });
  await tap('[data-a="check-confirm"]'); await tap('.modal [data-a="yes"]');
  check('Kontrolle zeigt −0,50 €', /−0,50 €/.test(await modalText()), await modalText());
  await page.screenshot({ path: OUT + 'a11-kontrolle-ergebnis.png' });
  await tap('.modal [data-a="close"]');
  const chk = await st(() => window.__kiosk.state().shift.checks);
  check('Kontrolle in der Schicht gespeichert', chk && chk.length === 1 && chk[0].diff === -50 && chk[0].expected === 1050, chk);

  // Automatische Sperre nach 2 Minuten
  check('Admin ist offen', await page.isVisible('.tabs'));
  await page.clock.fastForward('02:10');
  check('Admin nach 2 Min. automatisch gesperrt', !(await page.isVisible('.tabs')));

  // Backup-Erinnerung und Export ohne PIN
  await login();
  check('Backup-Erinnerung sichtbar', /Backup fällig/.test(await page.textContent('.page')));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.page [data-a="export"]').first().tap()]);
  const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('Backup enthält Verkäufe', json.data.sales.length === 1);
  check('Backup enthält keine PIN', !('pin' in json.data) && !('sec' in json.data));
  await tap('[data-a="tab"][data-tab="overview"]');
  check('Backup-Erinnerung danach weg', !/Backup fällig/.test(await page.textContent('.page')));
  await tap('[data-a="admin-exit"]');

  // Schicht beenden: 10,50 € gezählt, Duplo 19, Rest 20
  await tap('[data-a="end-shift"]');
  await page.locator('[data-a="count"][data-d="1000"]').tap(); await np('1');
  await page.locator('[data-a="count"][data-d="50"]').tap(); await np('1');
  await tap('[data-a="end-next"]'); await tap('.modal [data-a="yes"]');
  const sc = page.locator('[data-a="stockcount"]');
  const cnt = await sc.count();
  for (let i = 0; i < cnt; i++) { await sc.nth(i).tap(); await np(i === 0 ? '19' : '20'); }
  await tap('[data-a="end-finish"]'); await tap('.modal [data-a="yes"]');
  await tap('[data-a="home"]');
  const last = await st(() => { const s = window.__kiosk.state().shifts[0]; return { diff: s.diff, checks: s.checks.length, cancels: s.cancels && s.cancels.total.count }; });
  check('Abgeschlossene Schicht: Kontrolle + Abbrüche im Bericht', last.diff === 0 && last.checks === 1 && last.cancels === 3, last);

  // Einkaufsliste ohne PIN
  await tap('[data-a="shopping"]');
  check('Einkaufsliste öffnet ohne PIN', /Einkaufsliste/.test(await modalText()));
  check('Einkaufsliste: nach 1 Tag noch keine Ladenhüter, sondern Hinweis', /wenig Daten/.test(await modalText()) && !/kaum/.test(await modalText()), await modalText());
  await page.screenshot({ path: OUT + 'a12-einkauf.png' });
  await tap('.modal [data-a="close"]');

  check('Teil A ohne JS-Fehler', errs.length === 0, errs);
  await ctx.close();
}

// ------------------------------------------------------------------ Teil B: 4 Wochen Daten
function makeSeed(state) {
  const prods = state.products.filter((p) => p.active);
  prods.forEach((p, i) => { p.stock = 25; if (i % 3 !== 2) p.cost = Math.round(p.price * 0.55); if (i === 0) p.pack = 10; });
  prods[0].stock = 3; prods[1].stock = 0; prods[5].stock = 30;
  const sales = [], shifts = [];
  let seq = 0, r = 7;
  const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sellers = prods.filter((p, i) => i !== 5); // Nr. 5 = Ladenhüter
  const days = [];
  for (let d = new Date(2026, 10, 16); d <= new Date(2026, 11, 11); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) days.push(new Date(d));
  days.forEach((d, di) => {
    [[9, 30], [11, 20]].forEach(([h, m], bi) => {
      const id = 'sh' + di + '_' + bi;
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m - 5).getTime();
      const n = 8 + Math.floor(rnd() * 10) + (d.getDay() === 1 ? 6 : 0);
      let revenue = 0; const items = {};
      for (let k = 0; k < n; k++) {
        const p = sellers[Math.floor(rnd() * sellers.length)], q = 1 + Math.floor(rnd() * 2);
        const it = [p.id, q, p.price]; if (p.cost != null) it.push(p.cost);
        sales.push({ id: 'x' + seq++, t: start + 5 * 60000 + Math.floor(rnd() * 18 * 60000), s: id, i: [it], tot: q * p.price, giv: q * p.price });
        revenue += q * p.price; items[p.id] = (items[p.id] || 0) + q;
      }
      const loss = di < 8 ? [150, 0, 80, 0, 200][di % 5] : 0;
      shifts.push({ id, start, end: start + 25 * 60000, sellers: 'Team ' + (bi + 1), startCash: 1000, startExpected: 1000, cash: [],
        revenue, count: n, voids: 0, voidSum: 0, expected: 1000 + revenue, counted: 1000 + revenue - loss, diff: -loss, counts: {},
        stock: di < 8 && bi === 0 ? [[prods[0].id, 10, 9]] : [], items });
    });
  });
  state.sales = sales; state.shifts = shifts; state.cashExpected = 1000; state.shift = null;
  return state;
}

async function seeded(b, opts) {
  const P = await newPage(b, opts);
  await P.page.clock.install({ time: new Date('2026-12-14T12:00:00+01:00') });
  await P.page.goto(URL);
  const state = makeSeed(await P.page.evaluate(() => JSON.parse(JSON.stringify(window.__kiosk.state()))));
  await P.page.evaluate((s) => localStorage.setItem('kiosk-data-v1', JSON.stringify(s)), state);
  await P.page.reload();
  return Object.assign(P, { state });
}

async function partB(b) {
  console.log('\nTeil B – 4 Wochen Verkaufsdaten');
  const { ctx, page, errs, state } = await seeded(b);
  const { tap, np, st, login, modalText } = helpers(page);

  const daily = await (async () => {
    for (let i = 0; i < 25; i++) {
      if (await page.evaluate(async () => !!window.__kiosk.snaps && (await window.__kiosk.snaps()).some((s) => s.kind === 'daily'))) return true;
      await page.waitForTimeout(200);
    }
    return false;
  })();
  check('Tägliche Sicherheitskopie angelegt', daily);

  await login();
  const t0 = Date.now();
  await tap('[data-a="tab"][data-tab="stats"]');
  console.log('    Statistik-Tab geöffnet in', Date.now() - t0, 'ms (inkl. Playwright)');
  const now = await st(() => Date.now());
  const exp = L.statsFor(L.salesInRange(state.sales, L.rangeStart('30', now), Infinity), { breaks: [] });
  const kpi = await page.textContent('.stats');
  check('Statistik: Umsatz-Kachel stimmt mit Logik überein (' + eur(exp.revenue) + ')', kpi.indexOf(eur(exp.revenue)) >= 0, kpi);
  check('Statistik: Gewinn-Kachel stimmt (' + eur(exp.profit) + ')', kpi.indexOf(eur(exp.profit)) >= 0, kpi);
  for (const c of ['days', 'weekday', 'breaks', 'top', 'theft']) check('Diagramm „' + c + '“ vorhanden', await page.isVisible(`.chart[data-chart="${c}"]`));
  check('Wochentage: 5 Balken (Mo–Fr)', (await page.locator('.chart[data-chart="weekday"] [data-a="tip"]').count()) === 5);
  check('Tage: ein Balken pro Verkaufstag', (await page.locator('.chart[data-chart="days"] [data-a="tip"]').count()) === exp.days.length);
  const ro0 = await page.textContent('.chart[data-chart="days"] .readout');
  await page.locator('.chart[data-chart="days"] [data-a="tip"]').first().tap();
  const ro1 = await page.textContent('.chart[data-chart="days"] .readout');
  check('Antippen zeigt Details', ro1 !== ro0 && ro1.indexOf(eur(exp.days[0].sum)) >= 0, ro1);
  check('Klau-Trend vergleicht früher/jetzt', /früher/.test(await page.textContent('.chart[data-chart="theft"]')));
  const expB = L.statsFor(L.salesInRange(state.sales, L.rangeStart('30', now), Infinity), { breaks: [{ name: '1. Pause', from: '09:30', to: '09:50' }, { name: '2. Pause', from: '11:20', to: '11:40' }] });
  const brTxt = await page.textContent('.chart[data-chart="breaks"]');
  check('Pausen: Umsatz landet in der richtigen Pause (' + eur(expB.breaks[0].sum) + ' / ' + eur(expB.breaks[1].sum) + ')',
    expB.breaks[0].sum > 0 && expB.outside.count === 0 && brTxt.indexOf(eur(expB.breaks[0].sum)) >= 0 && brTxt.indexOf(eur(expB.breaks[1].sum)) >= 0 && !/Andere Zeit/.test(brTxt), brTxt);
  await page.screenshot({ path: OUT + 'b1-statistik.png', fullPage: true });
  await tap('[data-a="stat-table"][data-c="days"]');
  check('Tabellen-Ansicht zeigt alle Tage', (await page.locator('.chart[data-chart="days"] table tr').count()) === exp.days.length + 1);
  await tap('[data-a="stat-range"][data-r="7"]');
  const exp7 = L.statsFor(L.salesInRange(state.sales, L.rangeStart('7', now), Infinity), {});
  check('Filter 7 Tage: Umsatz ' + eur(exp7.revenue), (await page.textContent('.stats')).indexOf(eur(exp7.revenue)) >= 0);
  await page.screenshot({ path: OUT + 'b2-statistik-7.png', fullPage: true });

  // Einkauf im Admin: „Eingekauft“ bucht ins Lager
  await tap('[data-a="tab"][data-tab="shopping"]');
  const btn = page.locator('[data-a="bought"]').first();
  const pid = await btn.getAttribute('data-id');
  const stockBefore = await st((id) => window.__kiosk.state().products.filter((p) => p.id === id)[0].stock, pid);
  await btn.tap();
  const suggested = parseInt((await page.textContent('.modal .np-display')).trim(), 10);
  await tap('.modal [data-a="ok"]');
  const stockAfter = await page.evaluate((id) => window.__kiosk.state().products.filter((p) => p.id === id)[0].stock, pid);
  check('„Eingekauft“ bucht Vorschlag ins Lager (' + suggested + ')', suggested > 0 && stockAfter === stockBefore + suggested, { stockBefore, suggested, stockAfter });
  await page.screenshot({ path: OUT + 'b3-einkauf-admin.png', fullPage: true });
  await tap('[data-a="admin-exit"]');

  await tap('[data-a="shopping"]');
  check('Öffentliche Einkaufsliste mit Artikeln', (await page.locator('.modal .shop-item').count()) >= 1);
  check('Ladenhüter nach 4 Wochen erkannt', /kaum/.test(await modalText()));
  await page.screenshot({ path: OUT + 'b5-einkauf-public.png' });
  check('Teilen-Knopf vorhanden', await page.isVisible('.modal [data-a="share"]'));
  await tap('.modal [data-a="close"]');

  // Alles löschen -> Sicherheitskopie wiederherstellen
  const nSales = state.sales.length;
  await login();
  await tap('[data-a="tab"][data-tab="settings"]');
  await tap('[data-a="reset"]'); await tap('.modal [data-a="yes"]'); await tap('.modal [data-a="yes"]');
  await page.waitForFunction(() => window.__kiosk.state().sales.length === 0);
  await login();
  await tap('[data-a="tab"][data-tab="settings"]');
  await page.waitForSelector('[data-a="snap-restore"]');
  await page.screenshot({ path: OUT + 'b4-sicherheitskopien.png', fullPage: true });
  await page.locator('[data-a="snap-restore"][data-kind="reset"]').first().tap();
  await tap('.modal [data-a="yes"]');
  await page.waitForFunction((n) => window.__kiosk.state().sales.length === n, nSales, { timeout: 5000 }).catch(() => {});
  check('Wiederherstellen bringt alle Verkäufe zurück', (await st(() => window.__kiosk.state().sales.length)) === nSales);

  check('Teil B ohne JS-Fehler', errs.length === 0, errs);
  await ctx.close();
}

// ------------------------------------------------------------------ Teil C: Handy
async function partC(b) {
  console.log('\nTeil C – Handy');
  const { ctx, page, errs } = await seeded(b, { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: undefined });
  const { tap, login } = helpers(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 ||
    [...document.querySelectorAll('.page, .chart')].some((e) => e.scrollWidth > e.clientWidth + 1));
  await login();
  await tap('[data-a="tab"][data-tab="stats"]');
  await page.screenshot({ path: OUT + 'c1-handy-statistik.png', fullPage: true });
  check('Handy: Statistik läuft nicht seitlich über', !(await overflow()));
  await tap('[data-a="tab"][data-tab="shopping"]');
  check('Handy: Einkauf läuft nicht seitlich über', !(await overflow()));
  await tap('[data-a="admin-exit"]');
  await tap('[data-a="practice"]');
  await page.locator('.tile').first().tap();
  await page.screenshot({ path: OUT + 'c2-handy-uebung.png' });
  check('Handy: Coach sichtbar', await page.isVisible('#coach'));
  await tap('[data-a="coach-end"]');
  check('Handy: Übung über Coach beendet', !(await page.isVisible('#coach')));
  check('Teil C ohne JS-Fehler', errs.length === 0, errs);
  await ctx.close();
}

(async () => {
  const b = await chromium.launch();
  const only = process.argv[2];
  try {
    if (!only || only === 'A') await partA(b);
    if (!only || only === 'B') await partB(b);
    if (!only || only === 'C') await partC(b);
  } catch (e) {
    fails.push('Abbruch: ' + e.message.split('\n')[0]);
    console.log('  ✘ Abbruch: ' + e.message.split('\n').slice(0, 3).join(' | '));
  }
  await b.close();
  console.log('\n' + passes + ' bestanden, ' + fails.length + ' fehlgeschlagen');
  process.exit(fails.length ? 1 : 0);
})();
