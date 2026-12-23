// Echter Browser: Anmeldung, gemeinsame Schicht, Zählen, Prüfung, Kopien, Offline, Update.  Nur erfundene Daten.
//   node handover/e2e/accountability.js <Ordner für Screenshots> [Ordner mit der alten Version für den Update-Test] [nur diese Teile, z. B. korb]
const fs = require('fs'), path = require('path');
const { serve, launch, REPO } = require('./local.js');
const OUT = path.resolve(process.argv[2] || 'shots'), OLD = process.argv[3], ONLY = process.argv[4];
fs.mkdirSync(OUT, { recursive: true });
let passes = 0; const fails = [];
function check(name, ok, info) { if (ok) { passes++; console.log('  ✔ ' + name); } else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const ADMIN = '90817263', LENA = '48151623', TIM = '31415926';
const DEVICES = {
  ipad: { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true },
  hochkant: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, reducedMotion: 'reduce' },
  handy: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
};
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('kiosk-data-v1')));

function tools(page, tag) {
  const vis = (s) => page.locator(s).filter({ visible: true }).first();
  const t = {
    tap: async (a, attrs) => {
      const scope = (await page.locator('#modal .modal').count()) ? '#modal ' : '#app ';
      await vis(scope + `[data-a="${a}"]` + Object.entries(attrs || {}).map(([k, v]) => `[data-${k}="${v}"]`).join('')).tap();
    },
    keys: async (d) => { for (const k of String(d)) await t.tap('k', { k }); await t.tap('ok'); },
    pin: async (d) => { await t.keys(d); await page.waitForFunction(() => !document.querySelector('.pin-busy')); },
    newPin: async (d) => { await t.pin(d); await t.pin(d); },
    text: (s) => page.locator(s).innerText(),
    // Einblend-Animationen ans Ende springen lassen statt abzuwarten (Endzustand ist derselbe)
    settle: () => page.evaluate(() => { document.getAnimations().forEach((a) => { if (a.effect.getComputedTiming().iterations !== Infinity) a.finish(); }); }),
    shot: async (n) => { await t.settle(); await page.screenshot({ path: path.join(OUT, tag + '-' + n + '.png') }); },
    // nichts ragt seitlich raus, Knöpfe in der Kopfzeile sind ganz zu sehen
    fits: async (n) => {
      // der Warenkorb gleitet von rechts herein – gemessen wird der Endzustand
      await t.settle();
      const bad = await page.evaluate(() => {
        const w = document.documentElement.clientWidth, out = [];
        if (document.documentElement.scrollWidth > w) out.push('Seite breiter als Bildschirm');
        document.querySelectorAll('.top button, .modal > .btn, .modal .btn-row .btn, .recount .numbox, .who .btn, .page > .btn, .page > .btn-row .btn').forEach((b) => {
          const r = b.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > w + 1)) out.push(b.textContent);
        });
        if (w <= 720) document.querySelectorAll('.stock-report, .recount').forEach((table) => {
          if (table.scrollWidth > table.parentElement.clientWidth + 1) out.push('Tabelle zu breit: ' + table.className);
        });
        return out;
      });
      check(tag + ': ' + n + ' passt auf den Bildschirm', !bad.length, bad);
    }
  };
  return t;
}

async function flow(b, url, tag, opts) {
  console.log('\n' + tag);
  const ctx = await b.newContext({ ...opts, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
  const page = await ctx.newPage(), errs = []; page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(url);
  // 5 Produkte reichen – beim Zählen spart das viel Zeit
  await page.evaluate(() => { const s = __kiosk.state(); s.products.length = 5; localStorage.setItem('kiosk-data-v1', JSON.stringify(s)); });
  await page.reload();
  const t = tools(page, tag);
  // Einrichten
  await t.tap('admin'); await t.pin('1234');
  await t.tap('tab', { tab: 'team' }); await t.shot('01-team-einrichten'); await t.fits('Team');
  await t.tap('pin'); await t.newPin(ADMIN);
  for (const [n, p] of [['Lena', LENA], ['Tim', TIM], ['Maximilian-Alexander', '27182818']]) { await t.tap('team-add'); await page.fill('.modal input', n); await t.tap('ok'); await t.newPin(p); }
  await t.tap('team-on'); await t.tap('yes'); await t.shot('02-team-fertig'); await t.fits('Team fertig');
  const ids = await page.evaluate(() => __kiosk.state().products.map((p) => p.id));
  const [duplo, riegel] = ids;
  await t.tap('tab', { tab: 'stock' });
  for (const id of [duplo, riegel]) { await t.tap('stock-in', { id }); await t.keys(50); }
  await t.fits('Lager'); await t.tap('admin-exit'); await t.shot('03-start');
  // Schichtstart
  await t.tap('start-shift');
  const who = async (a, n) => { await page.locator(`[data-a="${a}"]`, { hasText: n }).first().tap(); };
  await who('crew', 'Lena'); await t.shot('04-pin'); await t.fits('PIN');
  await t.pin('0000'); check(tag + ': falsche PIN abgelehnt', /noch 4 Versuche/.test(await t.text('#toast')));
  await t.pin(LENA); await who('crew', 'Tim'); await t.pin(TIM);
  await t.shot('05-wer-verkauft'); await t.fits('Wer verkauft'); await t.tap('team-next');
  await t.tap('count', { d: 1000 }); await t.keys(1); await t.tap('team-next');
  const countAll = async (over) => { for (const id of ids) { await t.tap('stockcount', { id }); await t.keys(id in over ? over[id] : 0); } };
  await t.tap('stockcount', { id: duplo }); await t.keys(50); await t.shot('06-blind-zaehlen'); await t.fits('Zählen');
  check(tag + ': beim Zählen keine App-Zahlen zu sehen', !/laut App|Soll/.test(await t.text('#app')));
  await countAll({ [duplo]: 50, [riegel]: 48 }); await t.tap('team-next'); await t.tap('yes');
  // Verkauf
  await t.tap('add', { id: duplo }); await t.tap('setqty', { id: duplo }); await t.keys(20);
  await t.shot('07-verkauf'); await t.fits('Verkauf');
  check(tag + ': Name an der Kasse ganz zu lesen', await page.evaluate(() => { const b = document.querySelector('.op-btn'); return /Lena/.test(b.textContent) && b.scrollWidth <= b.clientWidth; }));
  check(tag + ': keine Stückzahlen auf den Kacheln', !/Lager: \d/.test(await t.text('.grid')));
  await t.tap('pay'); await t.tap('exact'); await t.tap('done');
  await t.tap('add', { id: riegel }); await t.tap('operator'); await t.shot('08-wechsel'); await t.fits('Wechsel');
  await page.locator('.modal [data-a="sign-in"]', { hasText: 'Tim' }).tap(); await t.pin(TIM);
  await t.shot('09-offener-warenkorb'); await t.fits('Offener Warenkorb'); await t.tap('take');
  await t.tap('dec', { id: riegel });
  await page.reload(); await t.shot('10-gesperrt'); await t.fits('Sperrbildschirm');
  check(tag + ': nach dem Neuladen gesperrt', /Wer verkauft jetzt/.test(await t.text('#app')));
  await who('sign-in', 'Maximilian'); await t.pin('27182818'); await t.fits('Verkauf mit langem Namen'); await t.shot('11-langer-name');
  // Schichtende: 5 Duplo fehlen, Kasse stimmt
  await t.tap('end-shift'); await t.tap('count', { d: 1000 }); await t.keys(2); await t.tap('end-next'); await t.tap('yes');
  await countAll({ [duplo]: 25, [riegel]: 48 }); await t.tap('end-finish'); await t.tap('yes');
  const s = await saved(page), row = s.shifts[0].stock.find((r) => r[0] === duplo);
  check(tag + ': 50 − 20 verkauft, 25 gezählt → 5 fehlen, Kasse 0', row[1] === 30 && row[2] === 25 && s.shifts[0].diff === 0, [row, s.shifts[0].diff]);
  check(tag + ': drei Anmeldungen, drei Personen', s.shifts[0].ses.length === 3 && s.shifts[0].crew.length === 3, s.shifts[0].ses);
  await t.tap('home'); check(tag + ': Startbildschirm ohne Namen', !/Lena|Tim/.test(await t.text('#app')));
  // Prüfung
  await t.tap('admin'); await t.pin(ADMIN); await t.shot('12-uebersicht'); await t.fits('Übersicht');
  await page.locator('[data-card="issues"] [data-a="shift-detail"]').tap(); await t.shot('13-bericht'); await t.fits('Bericht');
  await page.locator('.goods').scrollIntoViewIfNeeded(); await t.shot('14-bericht-ware');
  await t.tap('activity'); await t.shot('15-ablauf'); await t.fits('Ablauf');
  check(tag + ': Ablauf nennt Wechsel, Neuladen und Verkauf', /übernimmt die Kasse und den offenen Warenkorb/.test(await t.text('.modal')) && /neu geladen/.test(await t.text('.modal')) && /20× Duplo/.test(await t.text('.modal')));
  await t.tap('close'); await t.tap('review'); await t.pin(ADMIN);
  await t.tap('item', { id: duplo }); await t.keys(30); await page.fill('.modal textarea', '5 lagen noch im Schrank'); await t.tap('res', { v: 'done' });
  await t.shot('16-pruefen'); await t.fits('Prüfen'); await t.tap('save');
  await t.shot('17-geprueft'); await t.tap('close');
  check(tag + ': nichts mehr offen', !(await page.locator('[data-card="issues"]').count()));
  await t.tap('tab', { tab: 'stats' }); await page.locator('[data-card="repeat"]').scrollIntoViewIfNeeded(); await t.shot('18-statistik'); await t.fits('Statistik');
  check(tag + ': neutrale Worte', !/Klau|Dieb|Verlust/.test(await t.text('#app')));
  for (const x of ['products', 'sales', 'shifts', 'settings']) { await t.tap('tab', { tab: x }); await t.fits(x); }
  // Sicherheitskopie in IndexedDB: alles löschen und zurückholen – Berichte, Prüfung und PINs sind wieder da
  if (tag === 'hochkant') {
    const before = await saved(page);
    await t.tap('reset'); await t.tap('yes'); await t.tap('yes');
    await page.waitForFunction(() => __kiosk.state().shifts.length === 0);
    await t.tap('admin'); await t.pin('1234'); await t.tap('tab', { tab: 'settings' });
    await page.locator('#snap-list [data-kind="reset"]').tap(); await t.tap('yes');
    await page.waitForFunction(() => __kiosk.state().shifts.length === 1);
    const after = await saved(page);
    check('Kopie laden: Schicht, Prüfung, Verkäufe und Profile wieder da', JSON.stringify([after.shifts, after.sales, after.team.list]) === JSON.stringify([before.shifts, before.sales, before.team.list]));
    check('Kopie laden: Admin-PIN ist wieder die eigene, nicht 1234', !after.pin && after.adminCred.h === before.adminCred.h);
  }
  check(tag + ': keine Fehler in der Konsole', !errs.length, errs);
  await ctx.close();
}

// Warenkorb zeichnet nur die geänderte Zeile neu: Anzeige muss auch bei Kassen-Wechsel, Speicherfehler und Übung stimmen
async function cart(b, url, tag, opts) {
  const ctx = await b.newContext({ ...opts, locale: 'de-DE', serviceWorkers: 'block' }), page = await ctx.newPage(), errs = []; page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errs.push(e.message)); await page.goto(url);
  await page.evaluate(async ([lena, tim]) => {
    const now = Date.now(), products = [['a', 'Duplo', 50], ['b', 'Bueno', 100], ['c', 'Hanuta', 60]].map(([id, name, price]) => ({ id, name, price, stock: 40, active: true }));
    const list = [{ id: 'l', name: 'Lena', active: true, cred: await SnackAuth.create(lena) }, { id: 't', name: 'Tim', active: true, cred: await SnackAuth.create(tim) }];
    localStorage.clear();
    localStorage.setItem('kiosk-data-v1', JSON.stringify({ seed: 3, products, sales: [], settings: { fx: 'full' }, team: { on: true, sec: {}, list },
      shift: { id: 'heute', acc: 1, start: now, sellers: 'Lena, Tim', startCash: 0, startExpected: 0, cash: [], crew: [['l', 'Lena', now], ['t', 'Tim', now]], ses: [], open: products.map((p) => [p.id, 40, 40, 1]) } }));
  }, [LENA, TIM]);
  await page.reload();
  const t = tools(page, tag), add = (id) => t.tap('add', { id });
  // rows = [[Produkt, Menge, Zeilensumme]…]; owner = Nummer der Anmeldung im gemerkten Warenkorb, null = nichts gemerkt
  const shows = async (name, rows, total, owner) => {
    const is = await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('kiosk-cart'));
      return {
        rows: [...document.querySelectorAll('#cart-list .row')].map((r) => [r.querySelector('.num').dataset.id, +r.querySelector('.num').textContent, r.querySelector('.lt').textContent]),
        badges: [...document.querySelectorAll('.tile')].map((x) => [x.dataset.id, x.classList.contains('in-cart'), x.querySelector('.badge').classList.contains('hidden') ? 0 : +x.querySelector('.badge').textContent]).filter((x) => x[1] || x[2]).map((x) => [x[0], x[2]]),
        total: document.querySelector('#cart-total').textContent, empty: !!document.querySelector('.cart-empty'), off: document.querySelector('#pay-btn').disabled,
        saved: c && [c.k, c.o.map((id) => [id, c.c[id]])]
      };
    });
    const want = { rows, badges: rows.map((r) => [r[0], r[1]]).sort(), total, empty: !rows.length, off: !rows.length, saved: owner === null ? null : [owner, rows.map((r) => [r[0], r[1]])] };
    check(tag + ': Warenkorb ' + name, JSON.stringify(is) === JSON.stringify(want), { is, want });
  };
  const change = async (n, pin) => { await t.tap('operator'); await page.locator('.modal [data-a="sign-in"]', { hasText: n }).tap(); await t.pin(pin); };
  await page.locator('[data-a="sign-in"]', { hasText: 'Lena' }).tap(); await t.pin(LENA);
  await add('b'); await add('a'); await t.tap('inc', { id: 'a' });
  await shows('vor dem Wechsel', [['b', 1, '1,00 €'], ['a', 2, '1,00 €']], '2,00 €', 0);
  await change('Tim', TIM); await t.tap('no');
  while (await page.locator('#modal .modal').count()) await t.tap('close');
  await shows('nach „Doch nicht wechseln“', [['b', 1, '1,00 €'], ['a', 2, '1,00 €']], '2,00 €', 0);
  await change('Tim', TIM); await t.tap('take');
  await shows('übernommen', [['b', 1, '1,00 €'], ['a', 2, '1,00 €']], '2,00 €', 1);
  const kept = await page.locator('#cart-list .row').first().elementHandle();
  await t.tap('inc', { id: 'a' }); await add('c');
  await shows('nach der Übergabe geändert', [['b', 1, '1,00 €'], ['a', 3, '1,50 €'], ['c', 1, '0,60 €']], '3,10 €', 1);
  check(tag + ': unveränderte Zeile bleibt stehen', await kept.evaluate((e) => e.isConnected));
  // Speicher voll: Entfernen darf nicht klappen und auch nicht so aussehen
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.__heal = () => { Storage.prototype.setItem = real; }; Storage.prototype.setItem = function (k) { if (k === 'kiosk-data-v1') throw new Error('voll'); return real.apply(this, arguments); }; });
  await t.tap('dec', { id: 'a' }); await t.tap('cart-clear');
  await shows('bei vollem Speicher unverändert', [['b', 1, '1,00 €'], ['a', 3, '1,50 €'], ['c', 1, '0,60 €']], '3,10 €', 1);
  await page.evaluate(() => __heal());
  await t.tap('dec', { id: 'b' });
  await shows('ganze Zeile entfernt', [['a', 3, '1,50 €'], ['c', 1, '0,60 €']], '2,10 €', 1);
  // Leeren beim Wechsel scheitert zweimal am Speicher: Fenster bleibt, nichts ist halb, danach genau ein Eintrag
  await change('Lena', LENA);
  const disk = await page.evaluate(() => [localStorage.getItem('kiosk-data-v1'), localStorage.getItem('kiosk-cart')]);
  await page.evaluate(() => { const real = Storage.prototype.setItem; window.__heal = () => { Storage.prototype.setItem = real; }; Storage.prototype.setItem = function (k) { if (k === 'kiosk-data-v1') throw new Error('voll'); return real.apply(this, arguments); }; });
  await t.tap('drop'); await t.tap('drop');
  check(tag + ': Leeren beim Wechsel scheitert → alles wie vorher', JSON.stringify(await page.evaluate(() => [localStorage.getItem('kiosk-data-v1'), localStorage.getItem('kiosk-cart')])) === JSON.stringify(disk) && await page.locator('.modal [data-a="drop"]').isVisible() && /NICHT gespeichert/.test(await t.text('#toast')));
  await t.shot('20-wechsel-fehler'); await page.evaluate(() => __heal());
  await t.tap('drop');
  await shows('beim Wechsel geleert', [], '0,00 €', null);
  await add('c'); await shows('danach neu gefüllt', [['c', 1, '0,60 €']], '0,60 €', 2);
  await t.tap('pay'); await t.tap('exact'); await t.tap('done');
  await shows('nach dem Verkauf leer', [], '0,00 €', null);
  // Übung mitten in der Schicht: echte Daten bleiben gleich, danach ist Lena noch angemeldet
  const before = await page.evaluate(() => localStorage.getItem('kiosk-data-v1'));
  await t.tap('help'); await t.tap('go-practice');
  await add('a'); await t.tap('inc', { id: 'a' }); await add('b');
  await shows('in der Übung', [['a', 2, '1,00 €'], ['b', 1, '1,00 €']], '2,00 €', null);
  check(tag + ': Übung zeigt auf „Bezahlen“', await page.evaluate(() => document.querySelector('#pay-btn').classList.contains('coach-target') && document.querySelectorAll('.coach-target').length === 1));
  await t.shot('19-uebung'); await t.tap('dec', { id: 'b' });
  await t.tap('pay'); await t.tap('addm', { v: 500 }); await t.tap('done'); await t.tap('practice-again');
  await shows('beim nochmal Üben leer', [], '0,00 €', null);
  await add('b'); await page.locator('[data-a="coach-end"]').tap(); // liegt über der App, nicht in #app
  await shows('nach der Übung leer', [], '0,00 €', null);
  const after = await page.evaluate(() => localStorage.getItem('kiosk-data-v1')), d = JSON.parse(after), skip = (x) => JSON.stringify({ ...JSON.parse(x), setup: 0 });
  check(tag + ': Übung ändert keine echten Daten', skip(before) === skip(after));
  await add('a'); await shows('nach der Übung wieder echt', [['a', 1, '0,50 €']], '0,50 €', 2);
  await t.tap('cart-clear'); await shows('mit „Leeren“ geleert', [], '0,00 €', null);
  check(tag + ': Abbrüche und Verkauf bei der richtigen Anmeldung', JSON.stringify(d.cancels.map((c) => [c.type, c.o, c.by, c.amt])) === '[["remove",1,null,100],["clear",1,2,210]]' && d.sales.length === 1 && d.sales[0].o === 2, [d.cancels, d.sales]);
  check(tag + ': keine Fehler beim Warenkorb', !errs.length, errs);
  await ctx.close();
}

// 50 − 20 verkauft, Herr Putz korrigiert während der Schicht auf 25, gezählt 25: muss trotzdem zu klären sein
async function fix(b, url, tag, opts) {
  const ctx = await b.newContext({ ...opts, locale: 'de-DE', serviceWorkers: 'block' }), page = await ctx.newPage(), errs = []; page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errs.push(e.message)); await page.goto(url);
  await page.evaluate(async ([adm, lena]) => {
    const t = Date.now() - 600000, products = [['a', 'Duplo', 50, 30], ['b', 'Bueno', 100, 10]].map(([id, name, price, stock]) => ({ id, name, price, stock, active: true }));
    localStorage.clear();
    localStorage.setItem('kiosk-data-v1', JSON.stringify({ seed: 3, products, settings: { fx: 'full' }, adminCred: await SnackAuth.create(adm), team: { on: true, sec: {}, list: [{ id: 'l', name: 'Lena', active: true, cred: await SnackAuth.create(lena) }] },
      sales: [{ id: 'v', t: t + 1000, s: 'heute', o: 0, i: [['a', 20, 50]], tot: 1000, giv: 1000 }],
      shift: { id: 'heute', acc: 1, start: t, sellers: 'Lena', startCash: 1000, startExpected: 1000, cash: [], crew: [['l', 'Lena', t]], ses: [{ p: 'l', n: 'Lena', a: t, b: t + 2000, w: 'l' }], open: [['a', 50, 50, 1], ['b', 10, 10, 1]] } }));
  }, [ADMIN, LENA]);
  await page.reload();
  const t = tools(page, tag);
  await t.tap('admin'); await t.pin(ADMIN); await t.tap('tab', { tab: 'stock' }); await t.tap('stock-fix', { id: 'a' }); await t.keys(25); await t.fits('Lager nach Korrektur');
  await t.tap('tab', { tab: 'overview' }); await t.tap('admin-end');
  await t.tap('count', { d: 1000 }); await t.keys(2); await t.tap('end-next'); await t.tap('yes');
  for (const [id, n] of [['a', 25], ['b', 10]]) { await t.tap('stockcount', { id }); await t.keys(n); }
  await t.tap('end-finish'); await t.tap('yes'); await t.tap('home'); await t.tap('admin'); await t.pin(ADMIN);
  const card = await t.text('[data-card="issues"]');
  check(tag + ': Korrektur steht unter „Noch zu klären“', /Bestand 1× von Hand korrigiert \(−5\)/.test(card) && !/fehlen/.test(card), card);
  await t.shot('21-korrektur-uebersicht'); await t.fits('Übersicht mit Korrektur');
  await page.locator('[data-card="issues"] [data-a="shift-detail"]').tap();
  check(tag + ': Bericht nennt die Korrektur getrennt von fehlender Ware', /Während der Schicht von Hand korrigiert/.test(await t.text('.modal')) && !/Es fehlen zusammen/.test(await t.text('.modal')));
  await page.locator('.modal h3', { hasText: 'von Hand korrigiert' }).scrollIntoViewIfNeeded(); await t.shot('22-korrektur-bericht'); await t.fits('Bericht mit Korrektur');
  check(tag + ': Bericht ragt nirgends heraus', await page.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollWidth <= m.clientWidth; }));
  await t.tap('review'); await t.pin(ADMIN);
  check(tag + ': korrigiertes Produkt kann nachgezählt werden', await page.locator('.recount [data-a="item"][data-id="a"]').count() === 1 && !(await page.locator('.recount [data-a="item"][data-id="b"]').count()));
  await page.fill('.modal textarea', '5 lagen im Schrank'); await t.tap('res', { v: 'done' }); await t.fits('Prüfen mit Korrektur'); await t.tap('save'); await t.tap('close');
  const s = await saved(page);
  check(tag + ': nach der Prüfung nichts mehr offen, Zahlen unverändert', !(await page.locator('[data-card="issues"]').count()) && JSON.stringify([s.shifts[0].fix, s.shifts[0].diff, s.shifts[0].stock[0].slice(0, 3)]) === '[[["a","Duplo",1,5,0]],0,["a",25,25]]', s.shifts[0]);
  check(tag + ': keine Fehler bei der Korrektur', !errs.length, errs);
  await ctx.close();
}

// Service Worker: alte Version mit offener Schicht → Update → offline neu laden → anmelden und verkaufen
async function offline(b) {
  console.log('\nOffline und Update');
  const srv = await serve(OLD || REPO), ctx = await b.newContext({ ...DEVICES.ipad, serviceWorkers: 'allow' }), page = await ctx.newPage(), errs = []; page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errs.push(e.message));
  const cacheNames = () => page.evaluate(() => caches.keys());
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return true; await page.waitForTimeout(100); } return false; };
  await page.goto(srv.url); const t = tools(page, 'offline');
  if (OLD) {
    await until(async () => (await cacheNames()).length === 1 && await page.evaluate(() => !!navigator.serviceWorker.controller));
    const oldCache = (await cacheNames())[0];
    await t.tap('start-shift'); await page.fill('#sellers', 'Anna'); await t.tap('start-confirm'); await t.tap('yes');
    const first = await page.locator('.tile').first().getAttribute('data-id'); await t.tap('add', { id: first }); await t.tap('pay'); await t.tap('exact'); await t.tap('done');
    const before = await saved(page);
    srv.root = REPO; await page.reload();
    check('Update: neuer Cache ersetzt ' + oldCache, await until(async () => { const k = await cacheNames(); return k.length === 1 && k[0] === 'kiosk-v8'; }), await cacheNames());
    await page.reload(); await page.waitForFunction(() => !!window.SnackAuth);
    const after = await saved(page);
    check('Update: offene Freitext-Schicht und Verkauf unverändert', JSON.stringify([after.shift, after.sales, after.products]) === JSON.stringify([before.shift, before.sales, before.products]) && /Anna/.test(await t.text('.top')));
    await t.tap('end-shift'); await t.tap('count', { d: 50 }); await t.keys(1); await t.tap('end-next'); await t.tap('yes');
    for (const id of after.products.map((p) => p.id)) { await t.tap('stockcount', { id }); await t.keys(0); }
    await t.tap('end-finish'); await t.tap('yes'); await t.tap('home');
  }
  await until(async () => (await cacheNames()).includes('kiosk-v8') && await page.evaluate(() => !!navigator.serviceWorker.controller));
  const files = eval(fs.readFileSync(path.join(REPO, 'sw.js'), 'utf8').match(/var FILES = (\[[\s\S]*?\]);/)[1]);
  const missing = files.filter((f) => f !== './' && !fs.existsSync(path.join(REPO, f)));
  const used = [...fs.readFileSync(path.join(REPO, 'index.html'), 'utf8').matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
  check('sw.js: alle Dateien gibt es, alles aus index.html ist dabei', !missing.length && used.every((u) => files.includes(u)), { missing, fehlt: used.filter((u) => !files.includes(u)) });
  const n = await page.evaluate(async () => (await (await caches.open('kiosk-v8')).keys()).length);
  check('Cache enthält ' + files.length + ' Dateien', n === files.length, n);
  await t.tap('admin'); await t.pin('1234'); await t.tap('tab', { tab: 'team' }); await t.tap('pin'); await t.newPin(ADMIN);
  await t.tap('team-add'); await page.fill('.modal input', 'Lena'); await t.tap('ok'); await t.newPin(LENA); await t.tap('team-on'); await t.tap('yes');
  await t.tap('toggle', { k: 'openCount' }); await t.tap('admin-exit');
  await new Promise((r) => { srv.close(r); srv.closeAllConnections(); }); await ctx.setOffline(true);
  await page.reload();
  await t.tap('start-shift'); await page.locator('[data-a="crew"]').tap(); await t.pin(LENA); await t.tap('team-next');
  await t.tap('count', { d: 100 }); await t.keys(5); await t.tap('team-next'); await t.tap('yes');
  const id = await page.locator('.tile').first().getAttribute('data-id'); await t.tap('add', { id }); await t.tap('pay'); await t.tap('exact'); await t.tap('done');
  await page.reload();
  const s = await saved(page);
  check('Offline (Server aus): neu laden, anmelden, verkaufen, neu laden → Verkauf da, gesperrt', s.sales.at(-1).o === 0 && s.shift.ses[0].w === 'r' && /Wer verkauft jetzt/.test(await t.text('#app')));
  check('Offline: keine Fehler', !errs.length, errs);
  await ctx.close();
}

(async () => {
  const b = await launch(), srv = await serve(REPO);
  const jobs = { offline: () => offline(b), 'korb-ipad': () => cart(b, srv.url, 'ipad', DEVICES.ipad), 'korb-handy': () => cart(b, srv.url, 'handy', DEVICES.handy),
    'fix-ipad': () => fix(b, srv.url, 'ipad', DEVICES.ipad), 'fix-handy': () => fix(b, srv.url, 'handy', DEVICES.handy) };
  for (const [k, o] of Object.entries(DEVICES)) jobs[k] = () => flow(b, srv.url, k, o);
  await Promise.all(Object.keys(jobs).filter((k) => !ONLY || k.includes(ONLY)).map(async (k) => {
    const t0 = Date.now();
    await jobs[k]().catch((e) => check(k + ' abgebrochen: ' + e.message.split('\n').slice(0, 4).join(' | '), false));
    console.log('  (' + k + ': ' + Math.round((Date.now() - t0) / 1000) + ' s)');
  }));
  await b.close(); srv.close();
  console.log('\n' + passes + ' bestanden, ' + fails.length + ' fehlgeschlagen'); process.exit(fails.length ? 1 : 0);
})();
