// node handover/e2e/tutorial.js – nur lokale Beispieldaten, eigene Browserprofile.
'use strict';
const assert = require('node:assert/strict');
const { serve, launch, REPO } = require('./local.js');

async function run(browser, url, team) {
  const viewport = team ? { width: 1024, height: 768 } : { width: 360, height: 780 };
  const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true, locale: 'de-DE' });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const button = (where, action, attrs = '') => page.locator(where + ' [data-a="' + action + '"]' + attrs);
  const app = action => button('#app', action).first().tap();
  const tap = (action, attrs) => button('#modal', action, attrs).first().tap();
  const chapter = id => tap('chapter', '[data-id="' + id + '"]');
  const saved = () => page.evaluate(() => JSON.stringify(localStorage));
  const fit = () => page.evaluate(() => {
    const box = document.querySelector('#modal .modal');
    return box.scrollWidth <= box.clientWidth && [...box.querySelectorAll('button')].every(b =>
      b.offsetWidth >= 44 && b.offsetHeight >= 44);
  });
  await page.goto(url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(async on => {
    const key = 'kiosk-data-v1';
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    data.team = { on, list: [], sec: {} };
    // Feste Effekte, damit die automatische Leistungsmessung nicht in den Speicher schreibt.
    data.settings = { openCount: on, requireStockCount: on, fx: 'lite' };
    localStorage.setItem(key, JSON.stringify(data));
    const c = await caches.open('kiosk-v8');
    if (!await c.match('tutorial.js')) throw Error('Anleitung nicht im Cache');
  }, team);
  await page.context().setOffline(true);
  await page.reload();
  const initial = await saved();
  await app('tutorial');
  assert.equal(await button('.tut', 'chapter').count(), team ? 8 : 6);
  assert.ok(await fit());
  await tap('start');
  if (team) {
    await tap('sign-in', '[data-id="mia"]');
    for (const k of '2580') await tap('k', '[data-k="' + k + '"]');
  } else {
    for (const id of ['Mia', 'Ben']) await tap('name', '[data-id="' + id + '"]');
  }
  await tap('ok');
  assert.ok(await page.locator('.tut-msg.ok').isVisible());
  let steps = 0;
  while (await button('.tut', 'next').count()) {
    const title = await page.locator('.tut h2').innerText();
    assert.ok(++steps <= 21 && await fit(), title);
    if (!team) assert.doesNotMatch(await page.locator('.tut').innerText(), /PIN/);
    await tap('next');
  }
  assert.equal(steps, team ? 21 : 16);
  assert.equal(await saved(), initial);
  await tap('practice');
  assert.ok(await page.locator('.practice-flag').isVisible());
  await app('practice-stop');
  assert.equal(await saved(), initial);

  if (!team) {
    await app('start-shift');
    await page.fill('#sellers', 'Test');
    await app('start-confirm');
    await tap('yes');
    await app('add');
    const cart = page.locator('#cart-list');
    const before = await saved(), row = await cart.innerText();
    assert.ok(await cart.locator('.row').count());
    await app('help');
    await tap('tutorial');
    await chapter('panne');
    await tap('done');
    assert.match(await page.locator('.tut .change.bad').innerText(), /NICHT gespeichert/);
    await tap('hand-out');
    assert.ok(await page.locator('.tut-msg.bad').isVisible());
    await tap('done');
    await tap('hand-out');
    assert.ok(await page.locator('.tut-msg.ok').isVisible());
    await tap('overview');
    await chapter('ende');
    await tap('next');
    await tap('next');
    assert.ok(await button('.tut', 'restart').isVisible());
    assert.equal(await button('.tut', 'practice').count(), 0);
    await tap('close');
    assert.ok(await button('#modal', 'tutorial').isVisible());
    await tap('close');
    assert.equal(await cart.innerText(), row);
    assert.equal(await saved(), before);
    await app('pay');
    assert.ok(await button('#modal', 'exact').isVisible());
  }
  assert.deepEqual(errors, []);
  console.log(viewport.width, 'px offline OK:', steps, 'Schritte,', team ? 'Team' : 'Freitext + Hilfe im Verkauf');
  await page.close();
}

(async () => {
  const server = await serve(REPO);
  let browser;
  try {
    browser = await launch();
    await Promise.all([false, true].map(team => run(browser, server.url, team)));
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
