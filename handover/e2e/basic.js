const { chromium, devices } = require('playwright');
const OUT = '/tmp/claude-0/s/588565996808/scratchpad/shots/';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPad (gen 7) landscape'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('http://localhost:8765/');
  const tap = async (sel) => { await page.tap(sel); };
  const np = async (digits) => { for (const d of digits) await tap(`.modal [data-a="k"][data-k="${d}"]`); await tap('.modal [data-a="ok"]'); };
  await page.screenshot({ path: OUT + '1-start.png' });

  // Admin: PIN 1234, Ware rein für alle Produkte
  await tap('[data-a="admin"]'); await np('1234');
  await tap('[data-a="tab"][data-tab="stock"]');
  const n = await page.$$eval('[data-a="stock-in"]', e => e.length);
  for (let i = 0; i < n; i++) { await page.locator('[data-a="stock-in"]').nth(i).tap(); await np('20'); }
  await tap('[data-a="tab"][data-tab="products"]');
  await page.screenshot({ path: OUT + '2-admin-products.png' });
  await tap('[data-a="admin-exit"]');

  // Schicht starten: 10 € + 2 € = 12 €
  await tap('[data-a="start-shift"]');
  await page.fill('#sellers', 'Lena, Tim');
  await page.locator('[data-a="count"][data-d="200"]').tap(); await np('5');
  await page.locator('[data-a="count"][data-d="50"]').tap(); await np('4');
  await tap('[data-a="start-confirm"]'); await tap('.modal [data-a="yes"]');
  await page.waitForSelector('.tile');

  // 3x Duplo (0,50) + 1x Bueno (1,00) = 2,50
  const tiles = page.locator('.tile');
  await tiles.nth(0).tap(); await tiles.nth(0).tap(); await tiles.nth(0).tap(); await tiles.nth(1).tap();
  await page.screenshot({ path: OUT + '3-sell.png' });
  await tap('#pay-btn');
  await tap('.modal [data-a="addm"][data-v="500"]');
  await page.screenshot({ path: OUT + '4-pay.png' });
  console.log('Rückgeld-Anzeige:', (await page.textContent('.change')).trim());
  await tap('.modal [data-a="done"]');

  // Menge per Ziffernblock: 4x Hanuta (0,60) = 2,40
  await tiles.nth(2).tap();
  await page.locator('.num').first().tap(); await np('4');
  console.log('Summe nach 4x Hanuta:', await page.textContent('#cart-total'));
  await tap('#pay-btn'); await tap('.modal [data-a="exact"]'); await tap('.modal [data-a="done"]');

  // Stresstest
  const t0 = Date.now();
  for (let i = 0; i < 200; i++) await tiles.nth(i % 7).tap();
  const ms = (Date.now() - t0) / 200;
  const perTap = await page.evaluate(() => { const t = performance.now(); for (let i = 0; i < 1000; i++) document.querySelectorAll('.tile')[i % 7].click(); return (performance.now() - t) / 1000; });
  console.log('Playwright ms/tap (inkl. Overhead):', ms.toFixed(1), '| reine App-Zeit ms/tap:', perTap.toFixed(3));
  console.log('Warenkorb nach Stress:', await page.textContent('#cart-total'));
  await tap('#cart-clear');

  // Schicht beenden: Soll 12 + 2,50 + 2,40 = 16,90. Gezählt 16,40.
  await tap('[data-a="end-shift"]');
  await page.locator('[data-a="count"][data-d="1000"]').tap(); await np('1');
  await page.locator('[data-a="count"][data-d="200"]').tap(); await np('3');
  await page.locator('[data-a="count"][data-d="20"]').tap(); await np('2');
  await tap('[data-a="end-next"]'); await tap('.modal [data-a="yes"]');
  const sc = page.locator('[data-a="stockcount"]');
  const cnt = await sc.count();
  const vals = ['16', '19', '16', '20', '20', '20', '20'];
  for (let i = 0; i < cnt; i++) { await sc.nth(i).tap(); await np(vals[i] || '20'); }
  await page.screenshot({ path: OUT + '5-stockcount.png' });
  await tap('[data-a="end-finish"]'); await tap('.modal [data-a="yes"]');
  await page.screenshot({ path: OUT + '6-ended.png' });
  await tap('[data-a="home"]');

  await tap('[data-a="admin"]'); await np('1234');
  await page.screenshot({ path: OUT + '7-overview.png' });
  await tap('[data-a="shift-detail"]');
  await page.screenshot({ path: OUT + '8-detail.png' });
  const sh = await page.evaluate(() => { const s = window.__kiosk.state().shifts[0]; return { exp: s.expected, cnt: s.counted, diff: s.diff, stock: s.stock.map(x => x.slice(1)) }; });
  console.log('Schicht:', JSON.stringify(sh));
  await tap('.modal [data-a="close"]');
  await tap('[data-a="admin-exit"]');

  await page.reload();
  console.log('Nach Neuladen Schichten:', await page.evaluate(() => window.__kiosk.state().shifts.length));
  console.log('Fehler iPad:', errs.length ? errs : 'keine');
  await ctx.close();

  // Handy (Galaxy-Größe, Hochformat) mit denselben Daten nachstellen
  const phone = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const p2 = await phone.newPage();
  p2.on('pageerror', e => errs.push('phone: ' + e.message));
  await p2.goto('http://localhost:8765/');
  const t2 = async (s) => p2.tap(s);
  const np2 = async (digits) => { for (const d of digits) await t2(`.modal [data-a="k"][data-k="${d}"]`); await t2('.modal [data-a="ok"]'); };
  await t2('[data-a="start-shift"]'); await p2.fill('#sellers', 'Test');
  await p2.screenshot({ path: OUT + 'p1-start.png' });
  await t2('[data-a="start-confirm"]'); await t2('.modal [data-a="yes"]');
  await p2.locator('.tile').nth(0).tap(); await p2.locator('.tile').nth(1).tap();
  await p2.screenshot({ path: OUT + 'p2-sell.png' });
  await t2('#pay-btn'); await t2('.modal [data-a="addm"][data-v="200"]');
  await p2.screenshot({ path: OUT + 'p3-pay.png' });
  await t2('.modal [data-a="done"]');
  await t2('[data-a="admin"]'); await np2('1234');
  await t2('[data-a="tab"][data-tab="products"]');
  await p2.screenshot({ path: OUT + 'p4-admin.png' });
  const overflow = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || [...document.querySelectorAll('.page')].some(e => e.scrollWidth > e.clientWidth));
  console.log('Handy horizontal überläuft:', overflow);
  console.log('Fehler gesamt:', errs.length ? errs : 'keine');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
