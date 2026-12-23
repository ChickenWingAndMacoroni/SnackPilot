// Tempo-Vergleich alt gegen neu mit denselben erfundenen Daten (4000 Verkäufe).
//   node handover/e2e/bench.js <Ordner mit alter Version> [CPU-Bremse, Standard 6] [Runden, Standard 6]
// Gemessen wird vom Tipp bis alles fertig ist: JavaScript, Speichern und Layout (ohne Malen), Reihenfolge abwechselnd.
const fs = require('fs'), path = require('path');
const { serve, launch, REPO } = require('./local.js');
const OLD = process.argv[2], RATE = +(process.argv[3] || 6), ROUNDS = +(process.argv[4] || 6), TAPS = 30;
const med = (a) => { a = [...a].sort((x, y) => x - y); return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2; };

// kind: 'alt' = Daten wie bisher, 'neu' = dieselben mit Anmeldung (Sitzungen, Artikel bei Abbrüchen, Zähl-Zeilen)
function fixture(kind) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, neu = kind === 'neu';
  const names = ['Duplo', 'Kinder Riegel', 'Kinder Bueno', 'Hanuta', 'Zuckerwaffeln', 'Schoko-Drink', 'Wasser Classic', 'Wasser Medium', 'Wasser Still', 'Apfelschorle', 'Brezel', 'Muffin'];
  const products = names.map((name, i) => ({ id: 'mfx' + i + 'abcde', name, price: 50 + 10 * (i % 6), cost: 30, stock: 5000, active: true, color: '#1f6f5c', pic: null }));
  const shifts = [], sales = [], moves = [], cancels = [], N = 200, PER = 20, t0 = Date.now() - N * 12 * 3600e3;
  for (let i = 0; i < N; i++) {
    const id = 'shift' + (1e6 + i), start = t0 + i * 12 * 3600e3, items = {}; let revenue = 0;
    for (let k = 0; k < PER; k++) {
      const i2 = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => { const p = products[Math.floor(rnd() * 12)]; return [p.id, 1 + Math.floor(rnd() * 2), p.price, 30]; });
      const tot = i2.reduce((a, x) => a + x[1] * x[2], 0); revenue += tot; i2.forEach((x) => { items[x[0]] = (items[x[0]] || 0) + x[1]; });
      const s = { id: 'sale' + (1e6 + i * PER + k) + 'x', t: start + k * 50000, s: id, i: i2, tot, giv: tot + 50 }; if (neu) s.o = k % 4; sales.push(s);
    }
    for (let k = 0; k < 3; k++) { const c = { t: start + k * 60000, s: id, type: 'remove', amt: 50, n: 1 }; if (neu) { c.i = [[products[k].id, 1, 50]]; c.o = k; } cancels.push(c); }
    for (let k = 0; k < 4; k++) { const m = { type: 'count', pid: products[k].id, qty: -1, note: 'Inventur Schichtende', t: start + 1200000 }; if (neu) { m.s = id; m.o = 3; } moves.push(m); }
    const sh = { id, start, end: start + 1200000, sellers: 'Lena, Tim', startCash: 1000, startExpected: 1000, cash: [], revenue, count: PER, voids: 0, voidSum: 0, expected: 1000 + revenue, counted: 1000 + revenue, diff: 0, counts: { 100: 5, 50: 6 },
      stock: products.map((p) => [p.id, 40, i % 9 ? 40 : 39].concat(neu ? [p.name, p.price, 45, 45, 1, 0, 0, 0, 5] : [])), items, checks: [],
      cancels: { clear: { count: 0, sum: 0, items: 0 }, remove: { count: 3, sum: 150, items: 3 }, reload: { count: 0, sum: 0, items: 0 }, total: { count: 3, sum: 150, items: 3 } } };
    if (neu) { sh.acc = 1; sh.by = 3; sh.rev = []; sh.crew = [['p1abcdefgh', 'Lena', start], ['p2abcdefgh', 'Tim', start]]; sh.ses = [0, 1, 2, 3].map((k) => ({ p: 'p' + (1 + k % 2) + 'abcdefgh', n: k % 2 ? 'Tim' : 'Lena', a: start + k * 3e5, b: start + (k + 1) * 3e5, w: k < 3 ? 'x' : 'e' })); }
    shifts.push(sh);
  }
  const now = Date.now(), shift = { id: 'offen', start: now, sellers: 'Lena', startCash: 1000, startExpected: 1000, cash: [] };
  const d = { v: 1, pin: '2580', settings: { requireStockCount: true, showDiffToSellers: false, lowStock: 5, coverDays: 5, fx: 'off', breaks: [] }, seed: 3, products, shift, shifts, sales, moves, cancels, cashExpected: 1000, sec: { fails: 0, until: 0, log: [] }, lastBackup: now, lastSnap: now, setup: {} };
  if (neu) Object.assign(shift, { acc: 1, crew: [['p1abcdefgh', 'Lena', now]], ses: [{ p: 'p1abcdefgh', n: 'Lena', a: now }], open: products.map((p) => [p.id, 5000, 5000, 1]) });
  return d;
}

async function trial(ctx, url, data, neu) {
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await page.goto(url);
  if (neu) data.team = { on: true, sec: {}, list: [{ id: 'p1abcdefgh', name: 'Lena', active: true, cred: await page.evaluate(() => SnackAuth.create('48151623')) }] };
  const size = await page.evaluate((s) => { localStorage.clear(); localStorage.setItem('kiosk-data-v1', s); return s.length; }, JSON.stringify(data));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await page.reload(); await page.waitForTimeout(150);
  let login = null;
  if (neu) login = await page.evaluate(async () => {
    const c = (s) => document.querySelector(s).click();
    c('[data-a="sign-in"]'); for (const k of '48151623') c('.modal [data-k="' + k + '"]');
    const t = performance.now(); c('.modal [data-a="ok"]');
    while (!document.querySelector('.op-btn')) await new Promise((r) => setTimeout(r, 1));
    return performance.now() - t;
  });
  const r = await page.evaluate((n) => {
    const c = (s) => document.querySelector(s).click(), out = { add: [], dec: [], sale: [] };
    const time = (k, f) => { const t = performance.now(); f(); void document.body.offsetHeight; out[k].push(performance.now() - t); };
    for (let i = 0; i < n; i++) {
      const tiles = document.querySelectorAll('.tile');
      time('add', () => tiles[i % 12].click()); time('add', () => tiles[(i + 5) % 12].click());
      if (i % 3 === 0) time('dec', () => c('.qty [data-a="dec"]'));
      if (!document.querySelector('.cart .row')) tiles[0].click();
      c('#pay-btn'); c('[data-a="exact"]'); time('sale', () => c('[data-a="done"]'));
    }
    out.sold = __kiosk.state().sales.length; return out;
  }, TAPS);
  if (r.sold !== 4000 + TAPS) throw new Error('Verkäufe fehlen: ' + r.sold);
  // Admin-Ansichten (nur Zeichnen)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await page.close();
  return { add: med(r.add), dec: med(r.dec), sale: med(r.sale), login, size };
}

(async () => {
  const b = await launch(), a = await serve(OLD), n = await serve(REPO), res = { alt: [], neu: [], 'neu ohne Anmeldung': [] };
  const kinds = { alt: [a, 'alt', false], neu: [n, 'neu', true], 'neu ohne Anmeldung': [n, 'alt', false] }, order = Object.keys(kinds);
  const ctx = await b.newContext({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block' });
  await trial(ctx, a.url, fixture('alt'), false); // aufwärmen
  for (let i = 0; i < ROUNDS; i++) for (const k of i % 2 ? [...order].reverse() : order) { const [s, d, neu] = kinds[k]; res[k].push(await trial(ctx, s.url, fixture(d), neu)); }
  console.log('Chrome ' + b.version() + ', CPU ' + RATE + '× gebremst, ' + ROUNDS + ' Runden je ' + TAPS + ' Verkäufe, 4000 Verkäufe + 200 Schichten im Speicher; Median (min–max der Runden) in ms');
  for (const k of order) {
    const f = (m) => med(res[k].map((x) => x[m])).toFixed(2) + ' (' + Math.min(...res[k].map((x) => x[m])).toFixed(2) + '–' + Math.max(...res[k].map((x) => x[m])).toFixed(2) + ')';
    console.log(k.padEnd(20), '| Produkt tippen', f('add'), '| Menge −1', f('dec'), '| Verkauf abschließen', f('sale'), '| Daten', (res[k][0].size / 1024).toFixed(0) + ' KB Text', res[k][0].login ? '| Anmelden ' + f('login') : '');
  }
  await b.close(); a.close(); n.close(); process.exit(0);
})();
