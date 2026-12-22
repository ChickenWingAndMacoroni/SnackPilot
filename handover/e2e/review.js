// Screenshots der unteren Bereiche (scrollende .page) zum Anschauen
const { chromium, devices } = require('playwright');
const OUT = '/tmp/claude-0/s/588565996808/scratchpad/shots/';
const T = require('./test3-seed.js');
(async () => {
  const b = await chromium.launch();
  for (const [name, opts] of [['ipad', { ...devices['iPad (gen 7) landscape'] }], ['phone', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    const ctx = await b.newContext(Object.assign({ locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' }, opts));
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date('2026-12-14T12:00:00+01:00') });
    await page.goto('http://localhost:8765/');
    const state = T.makeSeed(await page.evaluate(() => JSON.parse(JSON.stringify(window.__kiosk.state()))));
    state.pin = '2580'; state.setup = { breaksOk: true };
    await page.evaluate((s) => localStorage.setItem('kiosk-data-v1', JSON.stringify(s)), state);
    await page.reload();
    await page.tap('[data-a="admin"]');
    for (const k of '2580') await page.tap(`.modal [data-a="k"][data-k="${k}"]`);
    await page.tap('.modal [data-a="ok"]');
    await page.tap('[data-a="tab"][data-tab="stats"]');
    // .page als ganze Seite ausklappen, dann Vollbild-Screenshot
    const shot = async (file) => {
      await page.evaluate(() => { const a = document.getElementById('app'); a.style.height = 'auto'; document.documentElement.style.height = 'auto'; document.body.style.height = 'auto'; const p = document.querySelector('.page'); if (p) p.style.overflow = 'visible'; });
      await page.screenshot({ path: OUT + file, fullPage: true });
      await page.evaluate(() => { const a = document.getElementById('app'); a.style.height = ''; document.documentElement.style.height = ''; document.body.style.height = ''; });
    };
    await page.locator('.chart[data-chart="weekday"] [data-a="tip"]').first().tap();
    await page.locator('.chart[data-chart="theft"] [data-a="tip"]').first().tap();
    await shot('r-' + name + '-stats.png');
    await page.tap('[data-a="tab"][data-tab="overview"]'); await shot('r-' + name + '-overview.png');
    await page.tap('[data-a="tab"][data-tab="shopping"]'); await shot('r-' + name + '-shopping.png');
    await page.tap('[data-a="tab"][data-tab="settings"]'); await page.waitForSelector('[data-a="snap-restore"]'); await shot('r-' + name + '-settings.png');
    await page.tap('[data-a="tab"][data-tab="products"]');
    await page.locator('[data-a="prod-edit"]').first().tap();
    await page.screenshot({ path: OUT + 'r-' + name + '-editor.png' });
    await page.tap('.modal [data-a="cancel"]');
    await page.tap('[data-a="admin-exit"]');
    await page.screenshot({ path: OUT + 'r-' + name + '-home.png' });
    await page.tap('[data-a="help"]'); await page.screenshot({ path: OUT + 'r-' + name + '-help.png' }); await page.tap('.modal [data-a="close"]');
    await ctx.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
