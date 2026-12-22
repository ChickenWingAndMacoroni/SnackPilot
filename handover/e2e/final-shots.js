// Endzustand-Screenshots (nach den Animationen) für Review und für den Nutzer
const { chromium, devices } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8765/';
const OUT = '/tmp/claude-0/s/588565996808/scratchpad/shots/';
(async () => {
  const b = await chromium.launch();
  const errs = [];
  async function make(opts, prefix) {
    const ctx = await b.newContext(Object.assign({ locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' }, opts));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(prefix + ': ' + e.message));
    await page.goto(URL);
    await page.waitForSelector('#app .top');
    await page.waitForFunction(() => /fx-full/.test(document.documentElement.className), null, { timeout: 5000 });
    await page.reload(); await page.waitForSelector('#app .top');
    await page.waitForTimeout(1400);
    await page.screenshot({ path: OUT + prefix + '-1-home.png' });
    await page.evaluate(() => {
      const s = window.__kiosk.state();
      s.products.forEach((p, i) => { p.stock = i === 3 ? 3 : 20; });
      s.shift = { id: 'x', start: Date.now() - 25 * 60000, sellers: 'Lena, Tim', startCash: 1000, startExpected: 1000, cash: [], checks: [] };
      s.pin = '2580'; s.setup = { breaksOk: true };
      const day = 24 * 3600 * 1000;
      for (let d = 1; d < 12; d++) for (let k = 0; k < 6 + (d * 7) % 9; k++) {
        const p = s.products[(d + k) % s.products.length];
        s.sales.push({ id: 'h' + d + k, t: Date.now() - d * day + k * 60000, s: 'old', i: [[p.id, 1, p.price]], tot: p.price, giv: p.price });
      }
      localStorage.setItem('kiosk-data-v1', JSON.stringify(s));
    });
    await page.reload(); await page.waitForSelector('.tile');
    for (const i of [0, 0, 2, 6]) { await page.locator('.tile').nth(i).tap(); await page.waitForTimeout(120); }
    await page.waitForTimeout(1200);
    await page.screenshot({ path: OUT + prefix + '-2-sell.png' });
    await page.tap('#pay-btn'); await page.tap('.modal [data-a="addm"][data-v="500"]');
    await page.waitForTimeout(600);
    await page.screenshot({ path: OUT + prefix + '-3-pay.png' });
    await page.tap('.modal [data-a="done"]');
    await page.waitForTimeout(420);
    await page.screenshot({ path: OUT + prefix + '-4-success.png' });
    await page.waitForTimeout(1500);
    await page.tap('[data-a="admin"]');
    for (const k of '2580') await page.tap(`.modal [data-a="k"][data-k="${k}"]`);
    await page.tap('.modal [data-a="ok"]');
    await page.tap('[data-a="tab"][data-tab="stats"]');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: OUT + prefix + '-5-stats.png' });
    await page.tap('[data-a="tab"][data-tab="settings"]');
    const card = page.locator('.card', { hasText: 'Effekte' });
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    await card.screenshot({ path: OUT + prefix + '-6-fxcard.png' });
    await ctx.close();
  }
  await make({ ...devices['iPad (gen 7) landscape'] }, 'f-ipad');
  await make({ ...devices['Galaxy S9+'], viewport: { width: 412, height: 915 } }, 'f-phone');
  await b.close();
  console.log(errs.length ? 'FEHLER: ' + errs.join(' | ') : 'Screenshots fertig, keine JS-Fehler');
})().catch((e) => { console.error('FEHLER', e); process.exit(1); });
