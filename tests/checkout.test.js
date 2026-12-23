// Regressionstest: Verkauf abschließen, während das Speichern fehlschlägt.  Starten mit:  node --test
// Lädt die echte app.js in einer kleinen Browser-Attrappe (fake-browser.js) und tippt die echten Knöpfe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DATA, CART, makeStorage, boot } = require('./fake-browser.js');

// Offene Schicht: Wasser 50 ct (EK 20, Lager 10), Bueno 100 ct (Lager 7) und ein alter Verkauf
function seed() {
  return makeStorage({
    [DATA]: JSON.stringify({
      v: 1, pin: '1234', seed: 3, settings: {},
      products: [
        { id: 'w', name: 'Wasser', price: 50, cost: 20, stock: 10, active: true },
        { id: 'b', name: 'Bueno', price: 100, stock: 7, active: true }
      ],
      shift: { id: 'S', start: Date.now() - 60000, sellers: 'Test', startCash: 0, cash: [] },
      sales: [{ id: 'alt', t: Date.now() - 30000, s: 'S', i: [['b', 1, 100]], tot: 100, giv: 100 }]
    })
  });
}
const stock = (s) => s.products.map((p) => p.stock);
const saved = (st) => JSON.parse(st.getItem(DATA));

// 2 Wasser + 1 Bueno = 2,00 €, Kunde gibt 5 € → 3,00 € zurück
function fillCart(app) {
  app.tap('add', { id: 'w' });
  app.tap('add', { id: 'w' });
  app.tap('add', { id: 'b' });
}
function payFive(app) {
  app.tap('pay');
  app.tap('addm', { v: 500 });
}
function failOnce(app, st) {
  const before = st.getItem(DATA), failed = st.failed;
  app.clearToast();
  app.tap('done');
  assert.ok(st.failed > failed, 'Schreibversuch muss fehlgeschlagen sein');
  assert.equal(st.getItem(DATA), before, 'gespeicherte Daten unverändert');
  // Lager und Verkäufe wie vorher
  assert.deepEqual(stock(app.state()), [10, 7]);
  assert.deepEqual(app.state().sales.map((s) => s.id), ['alt']);
  // Bezahlen bleibt offen, mit demselben Betrag, und der Warenkorb ist noch voll
  assert.ok(app.modalOpen());
  assert.match(app.modal(), /Gegeben<\/span><b>5,00 €/);
  assert.match(app.modal(), /Rückgeld<span class="big">3,00 €/);
  assert.match(app.cartHtml(), /data-a="setqty" data-id="w">2</);
  assert.match(app.cartHtml(), /data-a="setqty" data-id="b">1</);
  // Fehler sichtbar, kein Erfolg
  assert.match(app.toast.className, /\bbad\b/);
  assert.match(app.toast.textContent, /NICHT gespeichert/);
  assert.deepEqual(app.effects, []);
}
function checkSoldOnce(s) {
  assert.equal(s.sales.length, 2);
  const { i, tot, giv, s: shift } = s.sales[1];
  assert.deepEqual({ i, tot, giv, shift }, { i: [['w', 2, 50, 20], ['b', 1, 100]], tot: 200, giv: 500, shift: 'S' });
  assert.deepEqual(stock(s), [8, 6]);
  assert.deepEqual(s.cancels, []);
}
function checkCleanReload(st) {
  const app = boot(st);
  checkSoldOnce(app.state());
  assert.match(app.cartHtml(), /cart-empty/);
  assert.equal(app.toast.textContent, '', 'keine Meldung über einen verworfenen Warenkorb');
  assert.equal(st.getItem(CART), null);
}

// ---------------------------------------------------------------- Tests
test('Speichern schlägt 3× fehl, dann Wiederholung + Neuladen: genau ein Verkauf', () => {
  const st = seed(), app = boot(st);
  fillCart(app);
  payFive(app);
  st.full = true;
  for (let n = 0; n < 3; n++) failOnce(app, st);
  assert.equal(app.alerts.length, 1, 'das große Warnfenster kommt nur einmal, die Meldung jedes Mal');

  st.full = false;
  app.tap('done');
  checkSoldOnce(app.state());
  checkSoldOnce(saved(st));
  assert.ok(!app.modalOpen());
  assert.match(app.cartHtml(), /cart-empty/);
  assert.match(app.toast.className, /\bok\b/);
  assert.match(app.toast.textContent, /✔ Gespeichert – Rückgeld 3,00 €/);
  assert.deepEqual(app.effects, ['success']);
  assert.equal(st.getItem(CART), null);
  checkCleanReload(st);
});

test('Speicher schon beim Einscannen voll: alter Warenkorb-Rest taucht nach dem Verkauf nicht wieder auf', () => {
  const st = seed(), app = boot(st);
  app.tap('add', { id: 'w' });
  const old = st.getItem(CART);
  st.full = true; // ab hier wird auch der Warenkorb nicht mehr gemerkt
  app.tap('inc', { id: 'w' });
  app.tap('add', { id: 'b' });
  assert.equal(st.getItem(CART), old);
  payFive(app);
  failOnce(app, st);
  failOnce(app, st);
  st.full = false;
  app.tap('done');
  checkCleanReload(st);
});

test('Nach einem Fehler zurück und später neu bezahlen geht auch', () => {
  const st = seed(), app = boot(st);
  fillCart(app);
  payFive(app);
  st.full = true;
  failOnce(app, st);
  app.tap('cancel');
  st.full = false;
  payFive(app);
  app.tap('done');
  checkCleanReload(st);
});

test('Neuladen nach einem Fehler ohne Wiederholung: kein Verkauf, Lager stimmt, Abbruch steht im Bericht', () => {
  const st = seed(), app = boot(st);
  fillCart(app);
  payFive(app);
  st.full = true;
  failOnce(app, st);
  st.full = false;
  const s = boot(st).state();
  assert.deepEqual(s.sales.map((x) => x.id), ['alt']);
  assert.deepEqual(stock(s), [10, 7]);
  assert.deepEqual(s.cancels.map((c) => [c.type, c.amt, c.n]), [['reload', 200, 3]]);
});

test('Übungsmodus: Verkauf klappt auch bei vollem Speicher und schreibt nichts', () => {
  const data = JSON.parse(seed().getItem(DATA));
  data.shift = null; // „Üben“ gibt es nur ohne offene Schicht
  const st = makeStorage({ [DATA]: JSON.stringify(data) }), app = boot(st);
  const before = st.getItem(DATA);
  app.tap('practice');
  st.full = true;
  fillCart(app);
  payFive(app);
  app.tap('done');
  assert.equal(st.failed, 0, 'im Übungsmodus wird gar nicht erst geschrieben');
  assert.equal(st.dataWrites, 0);
  assert.equal(st.getItem(DATA), before);
  assert.deepEqual(app.alerts, []);
  assert.deepEqual(app.effects, ['success']);
  assert.match(app.modal(), /Geschafft!/);
  st.full = false;
  app.tap('practice-end');
  assert.deepEqual(stock(app.state()), [10, 7]);
  assert.deepEqual(app.state().sales.map((s) => s.id), ['alt']);
  assert.equal(app.state().setup.practiced, true);
});
