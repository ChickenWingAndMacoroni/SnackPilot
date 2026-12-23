// node handover/e2e/cart.js  –  Chrome über Playwright, nur lokale Testdaten.
// Die Browser-Attrappe in tests/ hat keine echten DOM-Knoten für die Warenkorbzeilen.
const assert = require('node:assert/strict');
const { serve, launch, REPO } = require('./local.js');

async function open(browser, url, width, height, fx) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await page.addInitScript((fx) => {
    const products = Array.from({ length: 12 }, (_, i) =>
      ({ id: 'p' + i, name: 'Artikel ' + i, price: 50 + 10 * i, stock: 5000, active: true }));
    const sales = Array.from({ length: 3000 }, (_, i) =>
      ({ id: 'alt' + i, s: 'alt', t: Date.now() - 86400000 - i, i: [['p0', 1, 50]], tot: 50, giv: 50 }));
    localStorage.setItem('kiosk-data-v1', JSON.stringify({
      seed: 3, products, sales, settings: { fx },
      shift: { id: 'heute', sellers: 'Test', start: Date.now(), startCash: 0, cash: [] }
    }));
  }, fx);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return page;
}

async function measure(browser, url) {
  const page = await open(browser, url, 1024, 768, 'off');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  // Gleiche acht Produkte, gleicher Knopf. Layout nach jeder Änderung einschließen, ohne Paint.
  const samples = await page.evaluate(() => {
    const list = document.querySelector('#cart-list');
    const tiles = document.querySelectorAll('.tile');
    for (let i = 0; i < 8; i++) tiles[i].click();
    const times = [];
    for (let run = 0; run < 8; run++) {
      const start = performance.now();
      for (let i = 0; i < 60; i++) {
        list.querySelector('[data-a="inc"][data-id="p3"]').click();
        void list.offsetHeight;
      }
      if (run) times.push((performance.now() - start) / 60);
    }
    if (JSON.parse(localStorage.getItem('kiosk-cart')).c.p3 !== 481) throw Error('Tipp verloren');
    return times;
  });
  console.log('6× CPU-Drosselung, 8 Zeilen, Median je + inkl. Layout (ms):', samples.sort((a, b) => a - b)[3].toFixed(3));
  await page.close();
}

async function check(browser, url, width, height, fx) {
  const page = await open(browser, url, width, height, fx);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const tap = (a, id) => page.locator('[data-a="' + a + '"]' + (id ? '[data-id="' + id + '"]' : '')).tap();
  const verify = async (rows, total) => {
    const view = await page.evaluate(() => ({
      rows: Array.from(document.querySelectorAll('#cart-list .row'), row => {
        const n = row.querySelector('.num');
        return [n.dataset.id, Number(n.textContent), row.querySelector('.lt').textContent];
      }),
      badges: Array.from(document.querySelectorAll('.tile.in-cart .badge:not(.hidden)'), b => [b.parentNode.dataset.id, Number(b.textContent)]),
      total: document.querySelector('#cart-total').textContent,
      empty: !!document.querySelector('.cart-empty'), disabled: document.querySelector('#pay-btn').disabled,
      order: JSON.parse(localStorage.getItem('kiosk-cart'))?.o || []
    }));
    assert.deepEqual(view, {
      rows, badges: rows.map(([id, n]) => [id, n]).sort(), total,
      empty: !rows.length, disabled: !rows.length, order: rows.map(([id]) => id)
    });
  };
  await tap('add', 'p0');
  const first = await page.locator('.row').elementHandle();
  await tap('add', 'p1');
  await tap('inc', 'p1');
  await tap('add', 'p1');
  await verify([['p0', 1, '0,50 €'], ['p1', 3, '1,80 €']], '2,30 €');
  assert.ok(await first.evaluate(el => el.isConnected), 'Unveränderte Zeile wurde ersetzt');
  await tap('dec', 'p0');
  await verify([['p1', 3, '1,80 €']], '1,80 €');
  await tap('add', 'p0');
  await tap('setqty', 'p1');
  await page.locator('.modal [data-k="4"]').tap();
  await tap('ok');
  await verify([['p1', 4, '2,40 €'], ['p0', 1, '0,50 €']], '2,90 €');
  await tap('cart-clear');
  await verify([], '0,00 €');
  await tap('add', 'p0');
  await tap('dec', 'p0');
  await verify([], '0,00 €');
  await tap('add', 'p1');
  await tap('inc', 'p1');
  await tap('pay');
  await tap('exact');
  await tap('done');
  await verify([], '0,00 €');
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem('kiosk-data-v1')));
  assert.deepEqual(data.sales.at(-1).i, [['p1', 2, 60]]);
  assert.equal(data.sales.length, 3001);
  assert.equal(data.products[1].stock, 4998);
  assert.deepEqual(data.cancels.map(c => [c.type, c.amt]), [['remove', 50], ['clear', 290], ['remove', 50]]);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Warenkorb OK:', width, height, fx);
}

(async () => {
  const server = await serve(REPO);
  let browser;
  try {
    browser = await launch();
    await measure(browser, server.url);
    await check(browser, server.url, 1024, 768, 'full');
    await check(browser, server.url, 360, 780, 'lite');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
