// E2E-Test für das Clean-Glass-Design: Effekt-Stufen, Effekte beim Verkaufen, Tabs, Einstellungen
const { chromium, devices } = require('playwright');
const URL = 'http://localhost:8765/';
const OUT = '/tmp/claude-0/s/588565996808/scratchpad/shots/';
const fails = []; let passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('  ✔ ' + name); }
  else { fails.push(name); console.log('  ✘ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
async function poll(fn, ms) { const end = Date.now() + (ms || 3000); while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; }

async function setup(b, ctxOpts, withShift) {
  const ctx = await b.newContext(Object.assign({ ...devices['iPad (gen 7) landscape'], locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' }, ctxOpts || {}));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#app .top');
  if (withShift) {
    await page.evaluate(() => {
      const s = window.__kiosk.state();
      s.products.forEach((p) => { p.stock = 20; });
      s.shift = { id: 'test', start: Date.now(), sellers: 'Lena, Tim', startCash: 1000, startExpected: 1000, cash: [], checks: [] };
      s.pin = '2580'; s.setup = { breaksOk: true };
      localStorage.setItem('kiosk-data-v1', JSON.stringify(s));
    });
    await page.reload();
    await page.waitForSelector('.tile');
  }
  const tap = (sel) => page.tap(sel);
  const np = async (keys) => { for (const k of keys) await tap(`.modal [data-a="k"][data-k="${k}"]`); await tap('.modal [data-a="ok"]'); };
  const st = (fn, arg) => page.evaluate(fn, arg);
  const html = () => page.evaluate(() => document.documentElement.className);
  return { ctx, page, errs, tap, np, st, html };
}
async function rectsMatch(page, ind, on) {
  return page.evaluate(([a, b]) => {
    const i = document.querySelector(a), o = document.querySelector(b);
    if (!i || !o) return { ok: false, why: 'fehlt' };
    const r1 = i.getBoundingClientRect(), r2 = o.getBoundingClientRect();
    return { ok: Math.abs(r1.left - r2.left) <= 2 && Math.abs(r1.width - r2.width) <= 2, ind: [Math.round(r1.left), Math.round(r1.width)], on: [Math.round(r2.left), Math.round(r2.width)] };
  }, [ind, on]);
}

(async () => {
  const b = await chromium.launch();

  // ------------------------------------------------------------ Teil A: automatisch, schnelles Gerät
  console.log('\nTeil A – Effekte voll (automatisch erkannt)');
  let s = await setup(b, {}, true);
  const { page } = s;
  check('Start vorsichtig mit „sparsam“ oder schon voll', /fx-(lite|full)/.test(await s.html()), await s.html());
  check('Automatik erkennt schnelles Gerät → volle Effekte', await poll(async () => /fx-full/.test(await s.html()), 4000), await s.html());
  await page.reload(); await page.waitForSelector('.tile');
  check('Zweiter Start: sofort volle Effekte (merkt sich die Messung)', /fx-full/.test(await s.html()), await s.html());
  const dotClip = await s.st(() => {
    const d = document.querySelector('.top .live-dot'); if (!d) return 'kein Punkt';
    const r = d.getBoundingClientRect();
    for (let el = d.parentElement; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflow !== 'visible') {
        const c = el.getBoundingClientRect();
        if (r.left - 8 < c.left || r.top - 8 < c.top || r.bottom + 8 > c.bottom) return el.className;
      }
    }
    return 'frei';
  });
  check('Live-Punkt: Leuchten wird nicht abgeschnitten', dotClip === 'frei', dotClip);
  const amb = await s.st(() => { const a = document.getElementById('ambient'); return a ? { orbs: a.querySelectorAll('.orb').length, pe: getComputedStyle(a).pointerEvents } : null; });
  check('Leuchtender Hintergrund mit 3 Lichtern, nicht antippbar', amb && amb.orbs === 3 && amb.pe === 'none', amb);
  await page.screenshot({ path: OUT + 'g1-sell.png' });

  const price0 = await s.st(() => window.__kiosk.state().products.filter((p) => p.active && !p.deleted)[0].price);
  await page.locator('.tile').nth(0).tap();
  check('Antippen: Produkt fliegt in den Warenkorb', await poll(() => s.st(() => document.querySelectorAll('#fx .fx-fly').length > 0), 300));
  const tot1 = await s.st(() => ({ t: document.getElementById('cart-total').textContent, roll: document.getElementById('cart-total').className }));
  const euro = (c) => Math.floor(c / 100) + ',' + ('0' + (c % 100)).slice(-2) + ' €';
  check('Summe stimmt sofort (Animation verfälscht nichts)', tot1.t === euro(price0), tot1);
  check('Summe rollt neu ein', /roll/.test(tot1.roll), tot1);
  check('Neue Zeile im Warenkorb gleitet herein', (await s.st(() => document.querySelectorAll('#cart-list .row.row-in').length)) === 1);
  check('Flug-Effekt räumt sich selbst auf', await poll(() => s.st(() => document.querySelectorAll('#fx .fx-fly').length === 0), 1500));
  await page.locator('.tile').nth(0).tap();
  const again = await s.st(() => ({ rows: document.querySelectorAll('#cart-list .row').length, rowIn: document.querySelectorAll('#cart-list .row.row-in').length, bump: document.querySelector('#cart-list .num').className }));
  check('Zweites Antippen: Zeile springt nicht neu rein, Menge hüpft', again.rows === 1 && again.rowIn === 0 && /bump/.test(again.bump), again);

  await s.tap('#pay-btn');
  check('Bezahlen-Fenster gleitet beim Öffnen ein', await s.st(() => /enter/.test(document.querySelector('.modal').className)));
  await s.tap('.modal [data-a="k"][data-k="5"]');
  check('Tippen im Fenster: keine neue Einblend-Animation', !(await s.st(() => /enter/.test(document.querySelector('.modal').className))));
  await s.tap('.modal [data-a="exact"]');
  await s.tap('.modal [data-a="done"]');
  const succ = await s.st(() => { const e = document.querySelector('#fx .fx-success'); return e ? getComputedStyle(e).pointerEvents : null; });
  check('Verkauf abgeschlossen: Erfolgs-Animation, blockiert nichts', succ === 'none', succ);
  check('Bestätigung „Gespeichert“ bleibt', /Gespeichert/.test(await page.textContent('#toast')));
  check('Haken überdeckt keinen Text (Hinweis im Warenkorb kurz ausgeblendet)', (await s.st(() => getComputedStyle(document.querySelector('.cart-empty')).opacity)) === '0');
  check('Nach dem Verkauf kein neues Einblenden der ganzen Seite', !(await s.st(() => /enter/.test(document.querySelector('.sell').className))));
  await page.locator('.tile').nth(1).tap();
  check('Sofort weiterverkaufen geht (Animation im Weg?)', (await s.st(() => window.__kiosk.state().sales.length)) === 1 && (await page.textContent('#cart-total')) !== '0,00 €');
  check('Erfolgs-Animation verschwindet wieder', await poll(() => s.st(() => !document.querySelector('#fx .fx-success')), 2500));
  await s.tap('#cart-clear');
  check('Hinweis im leeren Warenkorb kommt wieder', await poll(() => s.st(() => getComputedStyle(document.querySelector('.cart-empty')).opacity === '1'), 1500));

  // Admin: gleitende Markierung unter dem aktiven Tab
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await page.waitForSelector('.tabs');
  check('Admin: Seite blendet beim Wechsel ein', await s.st(() => /enter/.test(document.querySelector('.page').className)));
  await page.waitForTimeout(500);
  let m = await rectsMatch(page, '.tabs .ind', '.tabs .on');
  check('Tab-Markierung liegt unter „Übersicht“', m.ok, m);
  await s.tap('[data-a="tab"][data-tab="stats"]');
  const barAnim = await s.st(() => { const bar = document.querySelector('.col .bar') || document.querySelector('.hb'); return bar ? getComputedStyle(bar).animationName : 'kein Balken'; });
  check('Statistik: Balken wachsen beim Öffnen', barAnim && barAnim !== 'none' && barAnim !== 'kein Balken', barAnim);
  await page.waitForTimeout(500);
  m = await rectsMatch(page, '.tabs .ind', '.tabs .on');
  check('Tab-Markierung ist zu „Statistik“ geglitten', m.ok, m);
  m = await rectsMatch(page, '.seg .ind', '.seg .on');
  check('Zeitraum-Schalter hat gleitende Markierung', m.ok, m);
  await s.tap('[data-a="stat-range"][data-r="7"]');
  await page.waitForTimeout(500);
  m = await rectsMatch(page, '.seg .ind', '.seg .on');
  check('Markierung folgt auf „7 Tage“', m.ok, m);
  await page.screenshot({ path: OUT + 'g2-stats.png' });

  // Einstellungen: Effekte aus
  await s.tap('[data-a="tab"][data-tab="settings"]');
  check('Einstellungen: Schalter für Effekte vorhanden', (await page.locator('[data-a="fx-level"]').count()) === 4);
  await s.tap('[data-a="fx-level"][data-v="off"]');
  check('Effekte „Aus“ wirkt sofort', /fx-off/.test(await s.html()) && (await s.st(() => window.__kiosk.state().settings.fx)) === 'off', await s.html());
  await s.tap('[data-a="admin-exit"]');
  await page.waitForSelector('.tile');
  const anim = await s.st(() => getComputedStyle(document.querySelector('.tile')).animationName);
  check('Aus: Kacheln ohne Animation', anim === 'none', anim);
  await page.locator('.tile').nth(0).tap();
  check('Aus: kein Flug-Effekt', (await s.st(() => document.querySelectorAll('#fx > *').length)) === 0);
  await s.tap('#pay-btn'); await s.tap('.modal [data-a="exact"]'); await s.tap('.modal [data-a="done"]');
  check('Aus: keine Erfolgs-Animation', (await s.st(() => document.querySelectorAll('#fx > *').length)) === 0);
  await page.reload(); await page.waitForSelector('.tile');
  check('Aus bleibt nach Neustart aus', /fx-off/.test(await s.html()));

  // Sparsam: nur leichte Effekte
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await s.tap('[data-a="tab"][data-tab="settings"]');
  await s.tap('[data-a="fx-level"][data-v="lite"]');
  check('Sparsam aktiv', /fx-lite/.test(await s.html()));
  await s.tap('[data-a="admin-exit"]');
  await page.waitForSelector('.tile');
  await page.locator('.tile').nth(0).tap();
  const lite = await s.st(() => ({ plus: document.querySelectorAll('#fx .fx-plus').length, fly: document.querySelectorAll('#fx .fx-fly').length }));
  check('Sparsam: „+1“ statt Flug', lite.plus === 1 && lite.fly === 0, lite);
  await s.tap('#pay-btn');
  const bf = await s.st(() => { const cs = getComputedStyle(document.getElementById('modal')); return cs.backdropFilter || cs.webkitBackdropFilter || 'none'; });
  check('Sparsam: kein teurer Unschärfe-Filter', bf === 'none', bf);
  await s.tap('.modal [data-a="cancel"]');
  await s.tap('#cart-clear');
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await s.tap('[data-a="tab"][data-tab="settings"]');
  await s.tap('[data-a="fx-level"][data-v="auto"]');
  check('Zurück auf automatisch', await poll(async () => /fx-full/.test(await s.html()), 4000), await s.html());
  check('Teil A ohne JS-Fehler', s.errs.length === 0, s.errs);
  await s.ctx.close();

  // ------------------------------------------------------------ Teil B: Begrüßung, „weniger Bewegung“
  console.log('\nTeil B – Startbildschirm und „weniger Bewegung“');
  s = await setup(b, {}, false);
  const words = await s.st(() => ({ n: document.querySelectorAll('.hero h2 .rw').length, text: document.querySelector('.hero h2').textContent.replace(/\s+/g, ' ').trim() }));
  check('Begrüßung: Wörter gleiten einzeln herein, Text bleibt gleich', words.n >= 3 && words.text === 'Willkommen am Kiosk! 👋', words);
  const name0 = await s.st(() => getComputedStyle(document.querySelector('.hero h2 .rw')).animationName);
  await poll(async () => /fx-full/.test(await s.html()), 4000);
  const name1 = await s.st(() => getComputedStyle(document.querySelector('.hero h2 .rw')).animationName);
  check('Begrüßung startet nicht neu, wenn die Messung fertig ist', name0 === name1, [name0, name1]);
  await s.page.waitForTimeout(1200);
  await s.page.screenshot({ path: OUT + 'g3-home.png' });
  check('Teil B ohne JS-Fehler', s.errs.length === 0, s.errs);
  await s.ctx.close();
  s = await setup(b, { reducedMotion: 'reduce' }, false);
  await s.page.waitForTimeout(1500);
  check('Gerät will weniger Bewegung → Effekte automatisch aus', /fx-off/.test(await s.html()), await s.html());
  await s.ctx.close();

  // ------------------------------------------------------------ Teil C: Handy
  console.log('\nTeil C – Handy');
  s = await setup(b, { ...devices['Galaxy S9+'], viewport: { width: 412, height: 915 } }, true);
  await s.page.locator('.tile').nth(0).tap();
  await s.page.waitForTimeout(700);
  await s.page.screenshot({ path: OUT + 'g4-phone-sell.png' });
  await s.tap('#pay-btn'); await s.tap('.modal [data-a="exact"]'); await s.tap('.modal [data-a="done"]');
  await s.page.locator('.tile').nth(1).tap();
  const t0 = Date.now();
  await s.page.tap('#pay-btn', { timeout: 1500 }).catch(() => {});
  check('Handy: Meldung blockiert „Bezahlen“ nicht (sofort nächster Verkauf)', (await s.page.locator('.modal [data-a="done"]').count()) === 1 && Date.now() - t0 < 1500, await s.page.textContent('#toast'));
  await s.tap('.modal [data-a="cancel"]'); await s.tap('#cart-clear');
  await s.page.locator('.tile').nth(0).tap();
  await s.page.waitForTimeout(700);
  const of1 = await s.st(() => document.documentElement.scrollWidth > window.innerWidth);
  check('Handy: Verkauf läuft nicht seitlich über', !of1);
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await s.tap('[data-a="tab"][data-tab="shopping"]');
  await s.page.waitForTimeout(500);
  m = await rectsMatch(s.page, '.tabs .ind', '.tabs .on');
  check('Handy: Tab-Markierung auch in scrollbaren Tabs richtig', m.ok, m);
  const cut = await s.st(() => Array.prototype.filter.call(document.querySelectorAll('.tabs button'), (b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
  check('Handy: Tab-Namen nicht abgeschnitten', cut.length === 0, cut);
  const of2 = await s.st(() => document.documentElement.scrollWidth > window.innerWidth);
  check('Handy: Admin läuft nicht seitlich über', !of2);
  await s.page.screenshot({ path: OUT + 'g5-phone-admin.png' });
  check('Teil C ohne JS-Fehler', s.errs.length === 0, s.errs);
  await s.ctx.close();

  // ------------------------------------------------------------ Teil D: Sicherheitsnetz bei Ruckeln
  console.log('\nTeil D – Sicherheitsnetz: Ruckeln während der Effekte');
  s = await setup(b, {}, true);
  check('Start: volle Effekte', await poll(async () => /fx-full/.test(await s.html()), 4000));
  await s.st(() => { window.__jank = true; (function loop() { if (!window.__jank) return; const t = performance.now(); while (performance.now() - t < 35) { /* Gerät ist langsam */ } requestAnimationFrame(loop); })(); });
  await s.page.locator('.tile').nth(0).tap();
  await s.page.waitForTimeout(1800);
  check('Einmal geruckelt: bleibt noch voll (ein Ausreißer zählt nicht)', /fx-full/.test(await s.html()), await s.html());
  await s.page.locator('.tile').nth(1).tap();
  check('Ruckelt wieder: schaltet von selbst auf sparsam', await poll(async () => /fx-lite/.test(await s.html()), 3000), await s.html());
  await s.st(() => { window.__jank = false; });
  await s.tap('#cart-clear');
  await s.page.reload(); await s.page.waitForSelector('.tile');
  check('Merkt sich das: startet danach gleich sparsam', /fx-lite/.test(await s.html()), await s.html());
  await s.page.waitForTimeout(1500);
  check('… und bleibt sparsam (kein Hin und Her)', /fx-lite/.test(await s.html()), await s.html());
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await s.tap('[data-a="tab"][data-tab="settings"]');
  check('Einstellungen zeigen „erkannt: Sparsam“', /erkannt: Sparsam/.test(await s.page.textContent('.page')));
  await s.tap('[data-a="fx-level"][data-v="auto"]');
  check('„Automatisch“ antippen misst neu → wieder voll', await poll(async () => /fx-full/.test(await s.html()), 4000), await s.html());
  check('Teil D ohne JS-Fehler', s.errs.length === 0, s.errs);
  await s.ctx.close();

  // ------------------------------------------------------------ Teil E: Effekte dürfen die Kasse nie stören
  console.log('\nTeil E – Effekte kaputt: Kasse läuft trotzdem');
  async function sellOnce(sx) {
    await sx.page.locator('.tile').nth(0).tap();
    await sx.page.locator('.tile').nth(2).tap();
    await sx.tap('#pay-btn'); await sx.tap('.modal [data-a="exact"]'); await sx.tap('.modal [data-a="done"]');
    return sx.st(() => window.__kiosk.state().sales.length);
  }
  {
    const ctx = await b.newContext({ ...devices['iPad (gen 7) landscape'], locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.route('**/fx.js', (r) => r.abort());
    await page.goto(URL);
    const shown = await page.waitForSelector('#app .top', { timeout: 5000 }).then(() => true, () => false);
    check('fx.js fehlt: App startet trotzdem', shown, errs);
    if (shown) {
      await page.evaluate(() => {
        const st = window.__kiosk.state();
        st.products.forEach((p) => { p.stock = 20; });
        st.shift = { id: 't', start: Date.now(), sellers: 'A', startCash: 0, cash: [], checks: [] };
        localStorage.setItem('kiosk-data-v1', JSON.stringify(st));
      });
      await page.reload(); await page.waitForSelector('.tile');
      const n = await sellOnce({ page, tap: (q) => page.tap(q), st: (f, a) => page.evaluate(f, a) });
      check('fx.js fehlt: Verkauf wird gespeichert', n === 1, n);
    }
    check('fx.js fehlt: keine JS-Fehler', errs.length === 0, errs);
    await ctx.close();
  }
  s = await setup(b, {}, true);
  await s.st(() => { Object.keys(window.SnackFX).forEach((k) => { window.SnackFX[k] = () => { throw new Error('Effekt kaputt: ' + k); }; }); });
  const n2 = await sellOnce(s);
  check('Effekte werfen Fehler: Verkauf wird trotzdem gespeichert', n2 === 1, n2);
  check('… und die Summe ist richtig', (await s.page.textContent('#cart-total')) === '0,00 €' && (await s.st(() => window.__kiosk.state().sales[0].tot)) > 0);
  await s.tap('[data-a="admin"]'); await s.np('2580');
  await s.tap('[data-a="tab"][data-tab="stats"]');
  await s.tap('[data-a="tab"][data-tab="settings"]');
  check('… und der Admin-Bereich geht auch', (await s.page.locator('[data-a="fx-level"]').count()) === 4);
  check('Teil E: Fehler der Effekte erreichen die Kasse nicht', s.errs.length === 0, s.errs);
  await s.ctx.close();

  await b.close();
  console.log(`\n${passes} bestanden, ${fails.length} fehlgeschlagen`);
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
