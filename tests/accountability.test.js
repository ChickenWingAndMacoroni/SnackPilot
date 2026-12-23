// Anmeldung, gemeinsame Schichten, Zählen, Prüfung – alles über die echten Knöpfe der App.  Starten mit:  node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DATA, CART, makeStorage, boot } = require('./fake-browser.js');

const ADMIN = '90817263', LENA = '48151623', TIM = '31415926', MIA = '27182818', MIN = 60000;
const START = new Date(2026, 11, 14, 9, 25).getTime(); // Montag

// Duplo 50 ct (Lager 50), Bueno 100 ct (Lager 10), Wasser 50 ct ausgeblendet (Lager 4)
const products = () => [
  { id: 'd', name: 'Duplo', price: 50, cost: 30, stock: 50, active: true },
  { id: 'b', name: 'Bueno', price: 100, stock: 10, active: true },
  { id: 'w', name: 'Wasser', price: 50, stock: 4, active: false }
];
const store = (extra) => makeStorage({ [DATA]: JSON.stringify({ v: 1, pin: '1234', seed: 3, settings: {}, products: products(), ...extra }) });
const saved = (st) => JSON.parse(st.getItem(DATA));
const stock = (s) => Object.fromEntries(s.products.map((p) => [p.id, p.stock]));

async function admin(app, pin = ADMIN) { app.tap('admin'); await app.pin(pin); }
async function newPin(app, pin) { await app.pin(pin); await app.pin(pin); }
async function addSeller(app, name, pin) {
  app.tap('team-add'); app.type('name', name); app.tap('ok');
  await newPin(app, pin);
}
// Admin-PIN, Lena + Tim (+ Mia), Anmeldung an, zurück zum Start
async function setup(st, clock = { now: START }, names = [['Lena', LENA], ['Tim', TIM], ['Mia', MIA]]) {
  const app = boot(st, { clock });
  await admin(app, '1234');
  app.tap('tab', { tab: 'team' });
  app.tap('pin'); await newPin(app, ADMIN);
  for (const [n, p] of names) await addSeller(app, n, p);
  app.tap('team-on'); app.tap('yes');
  assert.equal(app.state().team.on, true);
  app.tap('admin-exit');
  return app;
}
const idOf = (app, name) => app.state().team.list.find((p) => p.name === name).id;
async function join(app, name, pin) { app.tap('crew', { id: idOf(app, name) }); await app.pin(pin); }
function count(app, id, n) { app.tap('stockcount', { id }); app.keys(n); }
function cash(app, denom, n) { app.tap('count', { d: denom }); app.keys(n); }
// 10,00 € in der Kasse, Ware wie angegeben gezählt
async function startShift(app, crew = [['Lena', LENA]], counts = { d: 50, b: 10 }) {
  app.tap('start-shift');
  for (const [n, p] of crew) await join(app, n, p);
  app.tap('team-next');
  cash(app, 1000, 1); app.tap('team-next');
  if (!app.modalOpen()) { // mit Anfangszählung kommt noch Schritt 3
    for (const id in counts) count(app, id, counts[id]);
    app.tap('team-next');
  }
  app.tap('yes');
  assert.ok(app.state().shift, 'Schicht läuft');
}
function sell(app, id, qty) {
  app.tap('add', { id });
  if (qty > 1) { app.tap('setqty', { id }); app.keys(qty); }
  app.tap('pay'); app.tap('exact'); app.tap('done');
}
function endCounts(app, cents, counts) {
  app.tap('end-shift');
  cash(app, 100, Math.floor(cents / 100));
  if (cents % 100) cash(app, 1, cents % 100);
  app.tap('end-next'); app.tap('yes');
  for (const id in counts) count(app, id, counts[id]);
}
function endShift(app, cents, counts) { endCounts(app, cents, counts); app.tap('end-finish'); app.tap('yes'); }
async function signIn(app, name, pin) { app.tap('sign-in', { id: idOf(app, name) }); await app.pin(pin); }
const lastRow = (s, pid) => s.shifts[s.shifts.length - 1].stock.find((r) => r[0] === pid);

test('Einrichten: erst eigene Admin-PIN, dann Profile; PINs stehen nirgends lesbar', async () => {
  const st = store(), app = boot(st, { clock: { now: START } });
  await admin(app, '1234');
  app.tap('tab', { tab: 'team' });
  assert.ok(!app.has('team-on'), 'mit 1234 und ohne Verkäufer gesperrt');
  app.tap('pin'); await app.pin('1234');
  assert.match(app.toast.textContent, /nicht 1234/);
  await app.pin(ADMIN); await app.pin('11111111');
  assert.match(app.toast.textContent, /nicht gleich/);
  await newPin(app, ADMIN);
  assert.ok(!app.has('team-on'), 'ohne Verkäufer gesperrt');
  await addSeller(app, 'Lena', LENA);
  await addSeller(app, 'Tim', LENA); // zufällig gleiche PIN
  app.tap('team-add'); app.type('name', ' lena '); app.tap('ok');
  assert.match(app.toast.textContent, /gibt es schon/);
  app.tap('cancel');
  app.tap('team-on'); app.tap('yes');
  const s = saved(st), [a, b] = s.team.list;
  assert.ok(!('pin' in s) && s.adminCred.h);
  assert.notEqual(a.cred.s, b.cred.s); assert.notEqual(a.cred.h, b.cred.h);
  for (const p of [ADMIN, LENA]) assert.ok(!st.dump().includes(p), 'PIN lesbar gespeichert');
  assert.ok(!s.moves.some((m) => m.type !== 'team'), 'nur Team-Einträge');
  // Umbenennen behält die ID
  app.tap('team-rename', { id: a.id }); app.type('name', 'Leni'); app.tap('ok');
  assert.deepEqual(saved(st).team.list.map((p) => p.name), ['Leni', 'Tim']);
  assert.equal(saved(st).team.list[0].id, a.id);
});

test('Alte lesbare Admin-PIN wird beim ersten Login zum Prüfwert, danach zählt nur noch der', async () => {
  const st = store({ pin: '73519246' }), app = boot(st, { clock: { now: START } });
  await admin(app, '73519246'); await app.idle();
  assert.ok(!('pin' in saved(st)) && saved(st).adminCred);
  assert.ok(!st.dump().includes('73519246'));
  // ältere App-Version hat zwischendurch wieder „1234“ eingetragen → gilt nicht
  const s = saved(st); s.pin = '1234'; st.setItem(DATA, JSON.stringify(s));
  const app2 = boot(st, { clock: { now: START } });
  await admin(app2, '1234');
  assert.match(app2.toast.textContent, /Falsche PIN/);
  await app2.pin('73519246');
  assert.match(app2.screen(), /Admin \(Herr Putz\)/);
});

test('Falsche PINs: 5 Versuche, dann 2 Minuten Sperre – pro Verkäufer, auch nach dem Neuladen', async () => {
  const st = store(), clock = { now: START };
  let app = await setup(st, clock);
  app.tap('start-shift');
  app.tap('crew', { id: idOf(app, 'Lena') });
  app.keys('12'); assert.match(app.toast.textContent, /Mindestens 4/);
  app.tap('del'); app.tap('del');
  await app.pin(ADMIN); // Admin-PIN ist keine Verkäufer-PIN
  assert.match(app.toast.textContent, /noch 4 Versuche/);
  await app.pin(TIM); await app.pin('0000'); await app.pin('0000');
  app = boot(st, { clock }); // Neuladen setzt den Zähler nicht zurück
  app.tap('start-shift'); app.tap('crew', { id: idOf(app, 'Lena') });
  await app.pin('0000');
  assert.match(app.modal(), /Kurz gesperrt/);
  app.tap('close');
  app.tap('crew', { id: idOf(app, 'Lena') });
  assert.match(app.modal(), /Kurz gesperrt/); app.tap('close');
  await join(app, 'Tim', TIM); // andere sind nicht betroffen
  assert.ok(app.has('team-next'));
  app.wait(2 * MIN + 1);
  await join(app, 'Lena', LENA);
  app.tap('flow-cancel');
  await admin(app, LENA); // Verkäufer-PIN öffnet den Admin-Bereich nicht
  assert.match(app.toast.textContent, /Falsche PIN/);
});

test('Rechte: Admin-Aktionen gehen nur im Admin-Bereich, abgebrochene PIN-Eingabe öffnet nichts', async () => {
  const st = store(), app = await setup(st), before = st.getItem(DATA);
  for (const a of ['stock-in', 'stock-fix', 'stock-waste', 'cash-out', 'team-off', 'team-add', 'pin', 'export', 'reset', 'prod-new', 'activity', 'toggle', 'admin-end']) {
    app.forge(a, 'data-id="d" data-k="openCount"');
    assert.ok(!app.modalOpen(), a);
  }
  app.tap('admin'); app.keys(ADMIN); app.tap('cancel'); await app.idle();
  assert.doesNotMatch(app.screen(), /Admin \(Herr Putz\)/);
  assert.equal(st.getItem(DATA), before);
  // frei eingetippte Namen gibt es mit Anmeldung nicht mehr
  app.tap('start-shift');
  assert.doesNotMatch(app.screen(), /id="sellers"/);
  assert.ok(!app.has('team-next'));
  app.forge('start-confirm'); app.forge('team-next');
  assert.ok(!app.modalOpen() && !app.state().shift);
});

test('Gemeinsame Schicht: Wechsel, Sperren, Neuladen – jeder Eintrag gehört zur richtigen Anmeldung', async () => {
  const st = store(), clock = { now: START };
  let app = await setup(st, clock);
  await startShift(app, [['Lena', LENA], ['Tim', TIM]]);
  assert.match(app.screen(), /<b>Lena<\/b>/);
  app.wait(MIN); sell(app, 'd', 2);
  app.tap('add', { id: 'b' }); app.tap('dec', { id: 'b' });
  app.wait(MIN); app.tap('operator'); await signIn(app, 'Tim', TIM);
  sell(app, 'd', 3);
  app.wait(MIN); app.tap('operator'); app.tap('lock');
  assert.match(app.screen(), /Wer verkauft jetzt/);
  assert.ok(!app.has('add', { id: 'd' }) && !app.has('pay'));
  await signIn(app, 'Mia', MIA); // kommt neu dazu
  sell(app, 'b', 1);
  app.tap('add', { id: 'd' });
  app.wait(MIN);
  app = boot(st, { clock }); // Neuladen
  assert.match(app.screen(), /Wer verkauft jetzt/, 'nach dem Neuladen neu anmelden');
  app.wait(MIN); await signIn(app, 'Lena', LENA);
  app.tap('add', { id: 'd' }); app.tap('cart-clear');

  const s = saved(st), n = s.shift.ses.map((e) => e.n);
  assert.deepEqual(n, ['Lena', 'Tim', 'Mia', 'Lena']);
  assert.deepEqual(s.shift.ses.map((e) => e.w), ['x', 'l', 'r', undefined]);
  assert.ok(s.shift.ses.slice(0, 3).every((e) => e.a <= e.b));
  assert.equal(s.shift.sellers, 'Lena, Tim, Mia');
  assert.deepEqual(s.sales.map((x) => [n[x.o], x.tot]), [['Lena', 100], ['Tim', 150], ['Mia', 100]]);
  assert.deepEqual(s.cancels.map((c) => [c.type, n[c.o], c.i, c.amt]), [['remove', 'Lena', [['b', 1, 100]], 100], ['reload', 'Mia', [['d', 1, 50]], 50], ['clear', 'Lena', [['d', 1, 50]], 50]]);
});

test('Offener Warenkorb wechselt nie still: übernehmen oder leeren, beides im Bericht', async () => {
  const st = store(), app = await setup(st);
  await startShift(app);
  app.tap('add', { id: 'd' }); app.tap('add', { id: 'd' });
  app.tap('operator'); app.tap('lock');
  await signIn(app, 'Lena', LENA); // dieselbe Person: keine Rückfrage
  assert.ok(!app.modalOpen()); assert.match(app.cartHtml(), />2</);
  app.tap('operator'); await signIn(app, 'Tim', TIM);
  assert.match(app.modal(), /<b>Lena<\/b> hat noch 2 Artikel/);
  app.tap('no'); app.tap('close');
  assert.match(app.screen(), /<b>Lena<\/b>/, 'ohne Entscheidung kein Wechsel');
  app.tap('operator'); await signIn(app, 'Tim', TIM); app.tap('take');
  assert.deepEqual(saved(st).shift.ses.at(-1).tk, [100, 2, 1]);
  app.tap('operator'); app.tap('lock');
  await signIn(app, 'Mia', MIA); app.tap('drop');
  const c = saved(st).cancels;
  // gehörte Tim (Anmeldung 2), geleert hat ihn Mia (Anmeldung 3)
  assert.deepEqual([c.length, c[0].type, c[0].o, c[0].by, c[0].h, c[0].n], [1, 'clear', 2, 3, 1, 2]);
  assert.equal(st.getItem(CART), null);
  assert.match(app.cartHtml(), /cart-empty/);
});

test('Warenkorb beim Wechsel leeren: Anmeldung und Abbruch in einer einzigen Speicherung, auch aus dem Sperrbildschirm', async () => {
  for (const lock of [false, true]) for (const nth of [1, 2]) {
    const name = (lock ? 'Sperrbildschirm' : 'direkt') + ', Speicherung ' + nth + ' scheitert';
    const st = store(), app = await setup(st);
    await startShift(app);
    app.tap('add', { id: 'd' });
    app.tap('operator'); if (lock) app.tap('lock');
    await signIn(app, 'Tim', TIM);
    const disk = st.getItem(DATA), cart = st.getItem(CART), writes = st.dataWrites;
    if (nth === 1) for (let i = 0; i < 2; i++) { // zweimal hintereinander voll
      st.failData = 1; app.clearToast(); app.tap('drop');
      assert.match(app.toast.textContent, /NICHT gespeichert/, name);
      assert.deepEqual([st.getItem(DATA), st.getItem(CART)], [disk, cart], name);
      assert.deepEqual(app.state(), JSON.parse(disk), name + ': Arbeitsspeicher');
      assert.ok(app.has('drop') && app.has('take') && app.has('no'), name + ': nochmal möglich');
      assert.match(lock ? app.screen() : app.cartHtml(), lock ? /offener Verkauf von <b>Lena<\/b>/ : />1</, name + ': Warenkorb noch da');
    }
    st.failData = nth === 2 ? 2 : 0;
    app.tap('drop');
    const s = saved(st);
    assert.equal(st.dataWrites - writes, 1, name + ': genau eine Speicherung');
    assert.deepEqual(s.cancels.map((c) => [c.type, c.o, c.by, c.amt]), [['clear', 0, 1, 50]], name);
    assert.deepEqual(s.shift.ses.map((e) => [e.n, e.w]), [['Lena', lock ? 'l' : 'x'], ['Tim', undefined]], name);
    assert.equal(st.getItem(CART), null, name);
    assert.ok(!app.modalOpen(), name); assert.match(app.screen(), /<b>Tim<\/b>/, name); assert.match(app.cartHtml(), /cart-empty/, name);
  }
});

test('Übernehmen scheitert am Speicher: Lena behält Kasse und Warenkorb, danach klappt es einmal', async () => {
  const st = store(), app = await setup(st);
  await startShift(app); app.tap('add', { id: 'd' });
  app.tap('operator'); await signIn(app, 'Tim', TIM);
  const disk = st.getItem(DATA), cart = st.getItem(CART);
  st.failData = 1; app.tap('take');
  assert.deepEqual([st.getItem(DATA), st.getItem(CART)], [disk, cart]);
  app.tap('no'); app.tap('close'); assert.match(app.screen(), /<b>Lena<\/b>/);
  app.tap('dec', { id: 'd' });
  assert.deepEqual(saved(st).cancels.map((c) => [c.type, c.o, 'by' in c]), [['remove', 0, false]], 'Lena ist noch dran');
});

test('Herr Putz leert beim Beenden einen fremden Warenkorb: Bericht nennt beide', async () => {
  const st = store(), app = await setup(st);
  await startShift(app); app.tap('add', { id: 'b' });
  await admin(app); app.tap('admin-end');
  const disk = st.getItem(DATA), cart = st.getItem(CART);
  st.failData = 1; app.tap('yes');
  assert.deepEqual([st.getItem(DATA), st.getItem(CART)], [disk, cart], 'nichts halb');
  if (app.modalOpen()) app.tap('no');
  app.tap('admin-end'); app.tap('yes');
  assert.deepEqual(saved(st).cancels.map((c) => [c.type, c.o, c.by, c.amt]), [['clear', 0, 'a', 100]]);
  cash(app, 1000, 1); app.tap('end-next'); app.tap('yes'); count(app, 'd', 50); count(app, 'b', 10); app.tap('end-finish'); app.tap('yes');
  app.tap('home'); await admin(app); app.tap('shift-detail', { id: saved(st).shifts[0].id }); app.tap('activity');
  assert.match(app.modal(), /Herr Putz<\/span><span class="ex">Warenkorb von <b>Lena<\/b> geleert: 1× Bueno/);
});

// 50 da, 20 verkauft, Herr Putz trägt während der Schicht von Hand ein, was wirklich da ist
async function fixInShift(app, clock, ...values) {
  await admin(app); app.tap('tab', { tab: 'stock' });
  for (const v of values) { clock.now += MIN; app.tap('stock-fix', { id: 'd' }); app.keys(v); }
  app.tap('admin-exit'); clock.now += MIN;
}

test('Korrektur während der Schicht versteckt keine Abweichung: 50 − 20, korrigiert auf 25, gezählt 25', async () => {
  const st = store(), clock = { now: START };
  let app = await setup(st, clock);
  await startShift(app); app.wait(MIN); sell(app, 'd', 20);
  await fixInShift(app, clock, 25);
  endShift(app, 2000, { d: 25, b: 10 });
  let s = saved(st);
  const sh = s.shifts[0];
  assert.deepEqual(sh.fix, [['d', 'Duplo', 1, 5, 0]]);
  assert.deepEqual(lastRow(s, 'd').slice(0, 3), ['d', 25, 25], 'die Schlusszählung stimmt weiterhin');
  assert.equal(sh.diff, 0);
  // Bewegungen sind irgendwann gekürzt – die Meldung bleibt trotzdem
  s.moves = []; st.setItem(DATA, JSON.stringify(s)); app = boot(st, { clock });
  await admin(app);
  assert.match(app.screen(), /Noch zu klären: 1 Schicht/); assert.match(app.screen(), /Bestand 1× von Hand korrigiert \(−5\)/);
  assert.match(app.screen(), />0 Stück</, 'zählt nicht zusätzlich als fehlende Ware');
  app.tap('shift-detail', { id: sh.id });
  assert.match(app.modal(), /noch zu klären/); assert.match(app.modal(), /Während der Schicht von Hand korrigiert/);
  assert.ok(!/Es fehlen zusammen/.test(app.modal()));
  app.tap('review'); await app.pin(ADMIN);
  assert.deepEqual([app.has('item', { id: 'd' }), app.has('item', { id: 'b' })], [true, false], 'nur das korrigierte Produkt wird zum Nachzählen angeboten');
  app.type('note', '5 lagen im Schrank'); app.tap('res', { v: 'done' }); app.tap('save');
  assert.match(app.modal(), /geprüft/); app.tap('close');
  assert.ok(!/Noch zu klären: /.test(app.screen()));
  s = saved(st);
  assert.deepEqual([s.shifts[0].fix, s.shifts[0].stock, s.shifts[0].rev.length], [sh.fix, sh.stock, 1], 'Zahlen unverändert');
});

test('Korrekturen in beide Richtungen heben sich nicht auf; ein Rest am Ende zählt nur einmal', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  await startShift(app); app.wait(MIN); sell(app, 'd', 20);
  await fixInShift(app, clock, 3, 30, 30); // vertippt, zurück, „stimmt“ ist keine Korrektur
  endShift(app, 2000, { d: 28, b: 10 });
  const s = saved(st);
  assert.deepEqual(s.shifts[0].fix, [['d', 'Duplo', 2, 27, 27]]);
  assert.deepEqual(lastRow(s, 'd').slice(0, 3), ['d', 30, 28]);
  app.tap('home'); await admin(app);
  assert.match(app.screen(), /2 Stück fehlen · Bestand 2× von Hand korrigiert \(−27 \/ \+27\)/);
  assert.match(app.screen(), />2 Stück</, 'nur die 2 vom Schluss');
});

test('Storno nach einer Zählung bleibt separat prüfbar, auch wenn am Ende alles passt', async () => {
  let st = store(), clock = { now: START }, app = await setup(st, clock);
  await startShift(app); app.wait(MIN); sell(app, 'b', 2);
  app.wait(MIN); await admin(app); app.tap('tab', { tab: 'stock' });
  app.tap('stock-fix', { id: 'b' }); app.keys(8); // „stimmt genau“ = gezählt, aber nichts geändert
  app.tap('stock-in', { id: 'd' }); app.keys(5); app.tap('stock-waste', { id: 'd' }); app.keys(2); app.tap('why', { i: 1 });
  app.wait(MIN); app.tap('tab', { tab: 'sales' }); app.tap('void', { id: saved(st).sales[0].id }); app.tap('yes');
  assert.deepEqual(saved(st).moves.filter((m) => m.type === 'back').map((m) => [m.pid, m.qty]), [['b', -2]], 'automatischer Ausgleich nach dem Storno');
  app.tap('admin-exit'); app.wait(MIN); endShift(app, 1000, { d: 53, b: 8 });
  assert.equal(lastRow(saved(st), 'b')[9], -2); assert.ok(!('fix' in saved(st).shifts[0]));
  app.tap('home'); await admin(app);
  assert.match(app.screen(), /Nach Zählung storniert: 2 Stück/);
  assert.doesNotMatch(app.screen(), /von Hand korrigiert/);
  app.tap('shift-detail', { id: saved(st).shifts[0].id });
  assert.match(app.modal(), /2× Bueno/);
  assert.doesNotMatch(app.modal(), /Es fehlen zusammen/);
  app.tap('review'); await app.pin(ADMIN);
  assert.ok(app.has('item', { id: 'b' }));
  assert.ok(!app.has('item', { id: 'd' }), 'Lieferung und Abschreibung lösen keine Prüfung aus');
  app.type('note', 'Beleg geprüft'); app.tap('res', { v: 'done' }); app.tap('save'); app.tap('close');
  assert.doesNotMatch(app.screen(), /Noch zu klären: /);
  assert.equal(stock(saved(st)).b, 8);
});

test('Storno nach Zählung: nur betroffene Artikel, trotz Speicherfehler und erneutem Versuch genau einmal', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  await startShift(app); app.wait(MIN);
  app.tap('add', { id: 'b' }); sell(app, 'd', 20);
  await fixInShift(app, clock, 30);
  await admin(app); app.tap('tab', { tab: 'sales' });
  const cancel = () => { app.tap('void', { id: saved(st).sales[0].id }); app.tap('yes'); };
  st.failData = 1; cancel();
  assert.equal(app.state().shift.countedVoids, undefined);
  assert.deepEqual(stock(saved(st)), { d: 30, b: 9, w: 4 });
  cancel();
  app.tap('admin-exit'); endShift(app, 1000, { d: 30, b: 10 });
  const s = saved(st), sh = s.shifts[0];
  assert.deepEqual(sh.countedVoids, [['d', 'Duplo', 20]]);
  assert.deepEqual([sh.revenue, sh.diff, sh.voids], [0, 0, 1]);
  assert.deepEqual(stock(s), { d: 30, b: 10, w: 4 });
  const L = require('../logic.js');
  assert.equal(L.reviewState(sh), 'open');
  assert.equal(L.shiftIssues(sh).missing, 0);
});

test('Korrektur auch ohne Anmeldung sichtbar', async () => {
  // Schicht mit freiem Namen
  const st = store({ shift: { id: 'frei', start: START, sellers: 'Anna', startCash: 0, startExpected: 0, cash: [] } });
  const app = boot(st, { clock: { now: START } });
  await admin(app, '1234'); app.tap('tab', { tab: 'stock' }); app.tap('stock-fix', { id: 'd' }); app.keys(45); app.tap('admin-exit');
  app.tap('end-shift'); app.tap('end-next'); app.tap('yes'); count(app, 'd', 45); count(app, 'b', 10); app.tap('end-finish'); app.tap('yes');
  app.tap('home'); await admin(app, '1234');
  assert.match(app.screen(), /Bestand 1× von Hand korrigiert \(−5\)/);
});

test('Anfang 50, verkauft 20, gezählt 25 → 5 fehlen, obwohl die Kasse stimmt; Prüfung ändert nichts an den Zahlen', async () => {
  const st = store(), clock = { now: START };
  let app = await setup(st, clock);
  await startShift(app);
  app.wait(MIN); sell(app, 'd', 20);
  app.wait(MIN); endShift(app, 2000, { d: 25, b: 10 });
  let s = saved(st), sh = s.shifts[0];
  assert.deepEqual([sh.startCash, sh.revenue, sh.expected, sh.counted, sh.diff], [1000, 1000, 2000, 2000, 0]);
  assert.deepEqual(lastRow(s, 'd'), ['d', 30, 25, 'Duplo', 50, 50, 50, 1, 0, 0, 0, 20]);
  assert.deepEqual(stock(s), { d: 25, b: 10, w: 4 });
  assert.equal(s.shift, null);
  // Startbildschirm: keine Namen von früheren Schichten
  app.tap('home');
  assert.match(app.screen(), /Letzte Schicht/); assert.doesNotMatch(app.screen(), /Lena/);

  // Preis und Name ändern sich später – der Bericht nicht
  await admin(app);
  assert.match(app.screen(), /Noch zu klären: 1 Schicht/); assert.match(app.screen(), /5 Stück fehlen/);
  app.tap('tab', { tab: 'products' }); app.tap('prod-edit', { id: 'd' });
  app.type('name', 'Duplo XXL'); app.tap('price'); app.keys('2'); app.tap('save');
  app.tap('tab', { tab: 'shifts' }); app.tap('shift-detail', { id: sh.id });
  assert.match(app.modal(), /<b>5 Stück<\/b>, ungefähr <b>2,50 €/);
  assert.match(app.modal(), /Duplo/); assert.doesNotMatch(app.modal(), /XXL/);

  // Prüfung: frische PIN nötig
  app.tap('review');
  await app.pin(LENA); assert.match(app.toast.textContent, /Falsche PIN/);
  await app.pin(ADMIN);
  app.tap('save'); assert.match(app.toast.textContent, /antippen/);
  app.tap('res', { v: 'done' }); app.tap('save'); assert.match(app.toast.textContent, /notieren/);
  app.tap('item', { id: 'd' }); app.keys('30'); app.type('note', '5 lagen im Schrank');
  const before = saved(st).shifts[0], stockBefore = stock(saved(st));
  app.wait(MIN); app.tap('save');
  s = saved(st);
  assert.deepEqual(s.shifts[0].rev, [{ t: clock.now, res: 'done', note: '5 lagen im Schrank', stock: [['d', 30]] }]);
  assert.deepEqual({ ...s.shifts[0], rev: [] }, before, 'ursprüngliche Zahlen unverändert');
  assert.deepEqual(stock(s), stockBefore, 'heutiger Bestand unverändert');
  // überlebt das Neuladen; zweite Prüfung kommt dazu
  app = boot(st, { clock }); await admin(app);
  assert.doesNotMatch(app.screen(), /Noch zu klären/);
  app.tap('tab', { tab: 'shifts' }); app.tap('shift-detail', { id: sh.id });
  assert.match(app.modal(), /5 lagen im Schrank/);
  app.tap('review'); await app.pin(ADMIN); app.tap('res', { v: 'open' }); app.type('note', 'doch nicht'); app.tap('save');
  assert.deepEqual(saved(st).shifts[0].rev.map((r) => r.res), ['done', 'open']);
});

test('Alles auf einmal: Anfangs-Unterschied, Ware rein, Abschreibung, Storno, Entnahme, neues + ausgeblendetes Produkt', async () => {
  const st = store({ cashExpected: 1200 }), clock = { now: START }, app = await setup(st, clock);
  await startShift(app, [['Lena', LENA]], { d: 48, b: 11 }); // laut App 50 und 10, Kasse 12 € statt 10 €
  app.wait(MIN); sell(app, 'd', 4); app.wait(MIN); sell(app, 'd', 6); sell(app, 'b', 1);
  app.wait(MIN); await admin(app);
  app.tap('tab', { tab: 'stock' });
  app.tap('stock-in', { id: 'd' }); app.keys(10);
  app.tap('stock-waste', { id: 'd' }); app.keys(3); app.tap('why', { i: 0 });
  app.tap('tab', { tab: 'sales' });
  app.tap('void', { id: saved(st).sales[1].id }); app.tap('yes'); // 6 Duplo zurück
  app.tap('tab', { tab: 'settings' }); app.tap('cash-out'); app.keys(5);
  app.tap('tab', { tab: 'products' });
  app.tap('prod-edit', { id: 'b' }); app.tap('active'); app.tap('save'); // ausblenden
  app.tap('prod-edit', { id: 'b' }); app.tap('delete');
  assert.match(app.toast.textContent, /nur ausblenden/); app.tap('cancel');
  app.tap('prod-new'); app.type('name', 'Hanuta'); app.tap('price'); app.keys('1'); app.tap('stock'); app.keys(8); app.tap('save');
  app.tap('admin-exit');
  const neu = app.state().products.find((p) => p.name === 'Hanuta').id;
  app.wait(MIN); sell(app, neu, 2);
  // Geld: 10 + 2 (Duplo) + 1 (Bueno) + 2 (Hanuta) − 5 = 10 €; gezählt 9,50 €
  endShift(app, 950, { d: 51, b: 9, [neu]: 7 });
  const s = saved(st), sh = s.shifts[0];
  assert.deepEqual([sh.startExpected, sh.startCash, sh.revenue, sh.expected, sh.counted, sh.diff, sh.voids], [1200, 1000, 500, 1000, 950, -50, 1]);
  // Duplo: 48 + 10 − 3 − 4 = 51 ✓   Bueno: 11 − 1 = 10, gezählt 9   Hanuta: neu 8 − 2 = 6, gezählt 7
  assert.deepEqual(lastRow(s, 'd'), ['d', 51, 51, 'Duplo', 50, 48, 50, 1, 10, 0, 3, 4]);
  assert.deepEqual(lastRow(s, 'b'), ['b', 10, 9, 'Bueno', 100, 11, 10, 1, 0, 0, 0, 1]);
  assert.deepEqual(lastRow(s, neu), [neu, 6, 7, 'Hanuta', 100, 0, null, 0, 8, 0, 0, 2]);
  assert.ok(!lastRow(s, 'w'), 'ausgeblendet und unberührt');
  // Admin-Einträge mit Schicht und Bezug
  const m = s.moves.filter((x) => x.o === 'a' && x.s === sh.id);
  assert.deepEqual(m.map((x) => x.type), ['in', 'waste', 'void', 'cash', 'prod', 'in']);
  assert.equal(m[1].note, 'Beschädigt');
  assert.equal(m[2].sale, s.sales[1].id); assert.equal(s.sales[1].vo, 'a');
  app.tap('home'); await admin(app);
  app.tap('shift-detail', { id: sh.id });
  assert.match(app.modal(), /Schon am Anfang anders/);
  app.tap('activity');
  for (const t of ['Herr Putz', 'Abgeschrieben: Duplo -3', 'Verkauf storniert: 6× Duplo', 'Geld entnommen: 5,00 €', 'Schicht beendet']) assert.ok(app.modal().includes(t), t);
});

test('Storno zählt nie doppelt: nach Korrektur in derselben Schicht und aus einer alten, gezählten Schicht', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  await startShift(app);
  app.wait(MIN); sell(app, 'd', 20); // vertippt, in Wahrheit 0 verkauft
  app.wait(MIN); await admin(app);
  app.tap('tab', { tab: 'stock' }); app.tap('stock-fix', { id: 'd' }); app.keys(50);
  app.wait(MIN); app.tap('tab', { tab: 'sales' }); app.tap('void', { id: saved(st).sales[0].id });
  assert.match(app.modal(), /bleibt der Bestand/); app.tap('yes');
  assert.equal(stock(saved(st)).d, 50);
  app.tap('admin-exit'); app.wait(MIN); sell(app, 'b', 1);
  app.wait(MIN); endShift(app, 1100, { d: 50, b: 9 });
  assert.deepEqual(lastRow(saved(st), 'd').slice(0, 3), ['d', 50, 50]);
  assert.equal(saved(st).shifts[0].diff, 0);
  const report = JSON.stringify(saved(st).shifts[0]);
  // Verkauf aus der abgeschlossenen, gezählten Schicht stornieren, während die nächste läuft
  app.tap('home'); app.wait(MIN); await startShift(app, [['Tim', TIM]], { d: 50, b: 9 });
  app.wait(MIN); await admin(app); app.tap('tab', { tab: 'sales' }); app.tap('void', { id: saved(st).sales[1].id }); app.tap('yes');
  assert.equal(stock(saved(st)).b, 9, 'war schon gezählt');
  app.tap('admin-exit'); app.wait(MIN); endShift(app, 1000, { d: 50, b: 9 });
  const s = saved(st);
  assert.equal(JSON.stringify(s.shifts[0]), report, 'alter Bericht unverändert');
  assert.deepEqual([s.shifts[1].diff, lastRow(s, 'b')[1], s.shifts[1].voids], [0, 9, 0]);
  // keine Personen aus Schicht 1 in Schicht 2
  assert.deepEqual(s.shifts[1].ses.map((e) => e.n), ['Tim']); assert.equal(s.shifts[1].sellers, 'Tim');
});

test('Blind zählen: App-Zahlen sind nie zu sehen, nicht gezählt ist nicht 0', async () => {
  const st = store({ cashExpected: 98765 }), app = await setup(st);
  app.tap('shopping'); assert.doesNotMatch(app.modal(), /Noch \d+ da/); app.tap('close');
  app.tap('start-shift'); await join(app, 'Lena', LENA); app.tap('team-next');
  assert.doesNotMatch(app.screen(), /987,65/);
  app.tap('team-next'); assert.match(app.toast.textContent, /zuerst das Geld zählen/);
  cash(app, 1000, 0); app.tap('team-next');
  assert.doesNotMatch(app.screen(), />50 Stück|laut App/);
  assert.ok(!app.has('team-next'), 'erst alles zählen');
  app.tap('stockcount', { id: 'd' }); app.tap('ok');
  assert.match(app.toast.textContent, /wenn nichts da ist: 0/);
  app.keys(49); count(app, 'b', 0);
  app.tap('team-next'); app.tap('yes');
  assert.doesNotMatch(app.screen(), /Lager: /);
  app.clearToast(); app.tap('add', { id: 'b' }); assert.equal(app.toast.textContent, '', 'keine Warnung, die den Bestand verrät'); app.tap('cart-clear');
  assert.deepEqual(saved(st).shift.open, [['d', 50, 49, 1], ['b', 10, 0, 1], ['w', 4, null, 0]]);
  app.tap('end-shift'); app.tap('end-next'); assert.match(app.toast.textContent, /zuerst das Geld zählen/);
  cash(app, 1, 0); app.tap('end-next'); app.tap('yes');
  count(app, 'd', 49);
  assert.ok(!app.has('end-finish')); app.forge('end-finish'); assert.ok(!app.modalOpen());
  assert.ok(app.state().shift);
});

test('Anfangszählung abschaltbar: Bericht sagt „nicht gezählt“ statt so zu tun', async () => {
  const st = store(), app = await setup(st);
  await admin(app); app.tap('tab', { tab: 'team' }); app.tap('toggle', { k: 'openCount' }); app.tap('admin-exit');
  await startShift(app, [['Lena', LENA]], {});
  endShift(app, 1000, { d: 50, b: 10 });
  assert.deepEqual(lastRow(saved(st), 'd'), ['d', 50, 50, 'Duplo', 50, 50, 50, 0, 0, 0, 0, 0]);
  app.tap('home'); await admin(app); app.tap('tab', { tab: 'shifts' }); app.tap('shift-detail', { id: saved(st).shifts[0].id });
  assert.match(app.modal(), /nicht gezählt/);
});

test('Alte Daten: Freitext-Schichten bleiben, offene Schicht läuft wie bisher zu Ende, danach gilt die Anmeldung', async () => {
  const old = { id: 'o1', start: START - 9e7, end: START - 8.9e7, sellers: 'Max & Co', startCash: 0, startExpected: null, cash: [{ t: START - 8.95e7, amt: 100 }], revenue: 50, count: 1, voids: 0, voidSum: 0,
    expected: 150, counted: 100, diff: -50, counts: {}, stock: [['d', 10, 8]], items: { d: 1 }, checks: [], cancels: { total: { count: 0 } } };
  const st = store({ shifts: [old], sales: [{ id: 'v', t: START - 8.95e7, s: 'o1', i: [['d', 1, 50]], tot: 50, giv: 50 }],
    shift: { id: 'offen', start: START - MIN, sellers: 'Anna', startCash: 1000, startExpected: 100, cash: [] } });
  const app = await setup(st);
  assert.match(app.screen(), /👤 Anna/); assert.match(app.screen(), /Lager: 50/);
  sell(app, 'd', 1);
  assert.ok(!('o' in saved(st).sales[1]));
  endShift(app, 1050, { d: 49, b: 10 });
  const s = saved(st);
  assert.ok(!s.shifts[1].acc && !s.shifts[1].ses && s.shifts[1].sellers === 'Anna');
  assert.deepEqual(s.shifts[0], old, 'alter Bericht unverändert');
  app.tap('home'); await admin(app);
  assert.doesNotMatch(app.screen(), /Noch zu klären: 2/, 'Berichte von vor dem Update melden sich nicht');
  app.tap('shift-detail', { id: 'o1' });
  assert.match(app.modal(), /Max &amp; Co/); assert.match(app.modal(), /2 Stück fehlen/);
  app.tap('activity'); assert.match(app.modal(), /nicht erfasst/); app.tap('close'); app.tap('close');
  app.tap('admin-exit'); app.tap('start-shift');
  assert.match(app.screen(), /Wer verkauft\?/);
});

test('Übung: ohne PIN, ohne Profile, ohne echte Zahlen, schreibt nichts', async () => {
  const st = store(), app = await setup(st), before = st.getItem(DATA);
  app.tap('practice');
  assert.match(app.screen(), /ÜBUNG/); assert.doesNotMatch(app.screen(), /Lena|Lager: 50/); assert.match(app.screen(), /Lager: 20/);
  assert.deepEqual(app.state().team, { on: false, list: [], sec: {} });
  app.tap('add', { id: 'd' }); app.tap('dec', { id: 'd' });
  assert.equal(st.getItem(DATA), before);
  app.tap('practice-stop');
  assert.equal(st.getItem(DATA), before);
  assert.equal(app.state().team.list.length, 3);
});

// Jede wichtige Änderung: Speicher voll → Fehlermeldung, alles wie vorher. Danach klappt derselbe Schritt genau einmal.
test('Fehlgeschlagenes Speichern bei allen wichtigen Schritten: nichts halb, nichts doppelt', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  // act() macht den Schritt; bei Fehler bleibt das Fenster evtl. offen → again() wiederholt nur den letzten Tipp
  async function guarded(name, act, again) {
    const disk = st.getItem(DATA), mem = JSON.stringify(app.state());
    for (let i = 0; i < 2; i++) {
      st.full = true; app.clearToast();
      await (i && again ? again() : act());
      await app.idle();
      assert.match(app.toast.textContent, /NICHT gespeichert/, name);
      assert.equal(st.getItem(DATA), disk, name + ': Speicher');
      assert.equal(JSON.stringify(app.state()), mem, name + ': Arbeitsspeicher');
    }
    st.full = false; clock.now += MIN;
    await (again || act)(); await app.idle();
    assert.notEqual(st.getItem(DATA), disk, name + ': beim zweiten Mal gespeichert');
    assert.equal(st.getItem(DATA), JSON.stringify(app.state()), name);
  }
  const lena = idOf(app, 'Lena'), yes = (a, attrs) => () => { app.tap(a, attrs); app.tap('yes'); };
  // Schichtstart
  app.tap('start-shift'); await join(app, 'Lena', LENA); app.tap('team-next'); cash(app, 1000, 1); app.tap('team-next'); count(app, 'd', 48); count(app, 'b', 10);
  await guarded('Schichtstart', yes('team-next'));
  assert.equal(saved(st).moves.filter((m) => m.type === 'open').length, 1);
  sell(app, 'd', 5);
  // Warenkorb: Rausnehmen + Leeren
  app.tap('add', { id: 'd' }); app.tap('add', { id: 'd' });
  await guarded('Menge verringern', () => app.tap('dec', { id: 'd' }));
  await guarded('Leeren', () => app.tap('cart-clear'));
  assert.equal(saved(st).cancels.length, 2);
  // Wechsel
  await guarded('Wechsel', async () => { app.tap('operator'); await signIn(app, 'Tim', TIM); if (st.full) app.tap('close'); });
  assert.equal(saved(st).shift.ses.length, 2);
  // Sperren sperrt immer, auch wenn das Speichern nicht klappt
  st.full = true; app.tap('operator'); app.tap('lock'); assert.match(app.screen(), /Wer verkauft jetzt/); st.full = false;
  await signIn(app, 'Lena', LENA);
  assert.deepEqual(saved(st).shift.ses.map((e) => !!e.b), [true, true, false]);
  // Admin
  await admin(app);
  app.tap('tab', { tab: 'stock' });
  await guarded('Ware rein', () => { app.tap('stock-in', { id: 'd' }); app.keys(10); });
  await guarded('Korrektur', () => { app.tap('stock-fix', { id: 'b' }); app.keys(9); });
  await guarded('Abschreiben', () => { app.tap('stock-waste', { id: 'd' }); app.keys(1); app.tap('why', { i: 1 }); }, () => app.tap('why', { i: 1 }));
  app.tap('tab', { tab: 'products' });
  app.tap('prod-edit', { id: 'd' }); app.tap('price'); app.keys(3);
  await guarded('Preis', () => app.tap('save'));
  app.tap('prod-new'); app.type('name', 'Neu'); app.tap('price'); app.keys(1);
  await guarded('Neues Produkt', () => app.tap('save'));
  await guarded('Reihenfolge', () => app.tap('prod-down', { id: 'd' }));
  app.tap('tab', { tab: 'settings' });
  await guarded('Entnahme', () => { app.tap('cash-out'); app.keys(1); });
  app.tap('tab', { tab: 'sales' });
  await guarded('Storno', yes('void', { id: saved(st).sales[0].id }));
  app.tap('tab', { tab: 'team' });
  await guarded('Verkäufer anlegen', () => addSeller(app, 'Ole', '16180339'));
  await guarded('Umbenennen', () => { app.tap('team-rename', { id: lena }); app.type('name', 'Leni'); app.tap('ok'); });
  await guarded('Neue PIN', async () => { app.tap('team-pin', { id: lena }); await newPin(app, LENA); });
  await guarded('Admin-PIN', async () => { app.tap('tab', { tab: 'settings' }); app.tap('pin'); await newPin(app, ADMIN); });
  app.tap('tab', { tab: 'team' });
  await guarded('Ausschalten', () => app.tap('team-active', { id: idOf(app, 'Mia') }));
  app.tap('tab', { tab: 'overview' });
  app.tap('spot-check'); cash(app, 100, 9);
  await guarded('Kontrolle', yes('check-confirm')); app.tap('close');
  app.tap('admin-exit');
  // Schichtende: Zählung bleibt für den zweiten Versuch stehen
  const neu = saved(st).products.find((p) => p.name === 'Neu').id;
  endCounts(app, 900, { d: 57, b: 9, [neu]: 0 });
  await guarded('Schichtende', yes('end-finish'));
  let s = saved(st);
  assert.equal(s.shifts.length, 1);
  // 48 + 10 rein − 1 abgeschrieben − 5 + 5 storniert = 57
  assert.deepEqual(lastRow(s, 'd').slice(0, 3), ['d', 57, 57]);
  assert.deepEqual([s.shifts[0].expected, s.shifts[0].diff, s.shifts[0].checks.length], [900, 0, 1]);
  assert.deepEqual(['in', 'fix', 'waste', 'price', 'cash', 'void', 'check'].map((t) => s.moves.filter((m) => m.type === t).length), [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(s.team.list.filter((p) => p.name === 'Ole').length, 1);
  assert.equal(s.shifts[0].ses[0].n, 'Lena', 'alter Name im Bericht');
  // Prüfung
  app.tap('home'); await admin(app); app.tap('shift-detail', { id: s.shifts[0].id }); app.tap('review'); await app.pin(ADMIN);
  app.tap('res', { v: 'done' }); app.type('note', 'gesehen');
  await guarded('Prüfung', () => app.tap('save'));
  assert.equal(saved(st).shifts[0].rev.length, 1);
});

test('Warenkorb von vor dem Neuladen geht nicht verloren, wenn der Speicher gerade voll ist', async () => {
  const st = store(), clock = { now: START };
  let app = await setup(st, clock); await startShift(app);
  app.tap('add', { id: 'd' });
  st.full = true; app = boot(st, { clock }); st.full = false;
  assert.equal(saved(st).cancels.length, 0); assert.ok(st.getItem(CART));
  await signIn(app, 'Tim', TIM); app.tap('add', { id: 'b' });
  assert.deepEqual(saved(st).cancels.map((c) => [c.type, c.o, c.amt]), [['reload', 0, 50]]);
  assert.deepEqual(JSON.parse(st.getItem(CART)).o, ['b']);
});

test('Profil wird ausgeschaltet, während die Person an der Kasse ist: abgemeldet, Schicht läuft weiter', async () => {
  const st = store(), app = await setup(st); await startShift(app, [['Lena', LENA], ['Tim', TIM]]);
  await admin(app); app.tap('tab', { tab: 'team' }); app.tap('team-active', { id: idOf(app, 'Lena') });
  app.tap('team-off'); assert.match(app.toast.textContent, /Erst die offene Schicht/);
  app.tap('admin-exit');
  assert.match(app.screen(), /Wer verkauft jetzt/); assert.ok(!app.has('sign-in', { id: idOf(app, 'Lena') }));
  assert.equal(saved(st).shift.ses[0].w, 'd');
  // Alle weg: Herr Putz schließt selbst ab
  await admin(app); app.tap('admin-end'); cash(app, 1000, 1); app.tap('end-next'); app.tap('yes'); count(app, 'd', 50); count(app, 'b', 10); app.tap('end-finish'); app.tap('yes');
  assert.equal(saved(st).shifts[0].by, 'a');
});

test('Backup: Berichte + Prüfungen bleiben, PINs sind nicht drin; neues Gerät braucht neue PINs', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  await startShift(app); sell(app, 'd', 1); endShift(app, 1000, { d: 49, b: 10 });
  app.tap('home'); await admin(app); app.tap('shift-detail', { id: saved(st).shifts[0].id });
  app.tap('review'); await app.pin(ADMIN); app.tap('res', { v: 'open' }); app.type('note', '50 Cent fehlen'); app.tap('save'); app.tap('close');
  const s = saved(st);
  app.tap('tab', { tab: 'settings' }); app.tap('export');
  const file = app.files[0];
  for (const x of [ADMIN, LENA, s.adminCred.h, s.adminCred.s, s.team.list[0].cred.h, s.team.list[0].cred.s, '"cred"', '"pin"']) assert.ok(!file.includes(x), 'im Backup: ' + x);

  // gleiches Gerät: PINs bleiben gültig, Daten kommen zurück
  app.tap('tab', { tab: 'stock' }); app.tap('stock-in', { id: 'd' }); app.keys(7);
  app.load('#file-backup', file); app.tap('yes');
  let r = saved(st);
  for (const k of ['shifts', 'sales', 'moves', 'cancels']) assert.deepEqual(r[k], s[k], k);
  assert.deepEqual(r.team, s.team); assert.deepEqual(r.adminCred, s.adminCred);

  // neues Gerät mit Start-PIN: Admin-PIN wird verlangt, Verkäufer ohne PIN können sich nicht anmelden
  const st2 = makeStorage(), app2 = boot(st2, { clock });
  await admin(app2, '1234'); app2.tap('tab', { tab: 'settings' });
  app2.load('#file-backup', file); app2.tap('yes');
  assert.match(app2.modal(), /Neue Admin-PIN/); assert.ok(!app2.has('cancel'), 'nicht wegklickbar');
  await newPin(app2, '55667788');
  r = saved(st2);
  for (const k of ['shifts', 'sales', 'cancels']) assert.deepEqual(r[k], s[k], k);
  assert.equal(r.team.on, true); assert.ok(r.team.list.every((p) => p.cred == null));
  app2.tap('tab', { tab: 'team' }); assert.match(app2.screen(), /braucht neue PIN/);
  app2.tap('admin-exit'); app2.tap('start-shift'); assert.match(app2.screen(), /Noch keine Verkäufer mit PIN/);
  app2.tap('flow-cancel'); await admin(app2, '55667788'); app2.tap('tab', { tab: 'team' });
  app2.tap('team-pin', { id: s.team.list[0].id }); await newPin(app2, LENA); app2.tap('admin-exit');
  await startShift(app2, [['Lena', LENA]], { d: 49, b: 10 });
});

test('Altes Backup ohne Team schaltet die Anmeldung nicht still ab; voller Speicher zerstört nichts', async () => {
  const st = store(), app = await setup(st);
  await admin(app); app.tap('tab', { tab: 'settings' });
  const file = JSON.stringify({ app: 'schulkiosk', exported: START, data: { v: 1, seed: 3, settings: {}, products: products(), shifts: [], sales: [], moves: [], cancels: [], shift: null } });
  const before = st.getItem(DATA);
  st.full = true; app.load('#file-backup', file); app.tap('yes');
  assert.match(app.toast.textContent, /NICHT gespeichert/); assert.equal(st.getItem(DATA), before); assert.equal(JSON.stringify(app.state()), before);
  st.full = false; app.load('#file-backup', file); app.tap('yes');
  assert.equal(saved(st).team.on, true); assert.equal(saved(st).team.list.length, 3); assert.ok(!('pin' in saved(st)));
});

test('Gerät ohne Web Crypto: klare Meldung, nichts Unsicheres, normaler Verkauf geht', async () => {
  const st = store(), app = boot(st, { crypto: undefined, clock: { now: START } });
  await admin(app, '1234'); app.tap('tab', { tab: 'team' });
  assert.match(app.screen(), /nicht sicher prüfen/);
  app.tap('pin'); assert.match(app.modal(), /PIN geht hier nicht/); app.tap('close');
  assert.ok(!app.has('team-on'));
  app.tap('admin-exit'); app.tap('start-shift'); app.type('sellers', 'Anna'); app.tap('start-confirm'); app.tap('yes');
  sell(app, 'd', 1);
  assert.equal(saved(st).sales.length, 1);
});

test('Wiederholte Abweichungen: Produkt über mehrere Schichten, mit Weg zur Schicht', async () => {
  const st = store(), clock = { now: START }, app = await setup(st, clock);
  for (const c of [48, 47]) {
    await startShift(app, [['Lena', LENA]], { d: c + (c === 48 ? 2 : 1), b: 10 });
    app.wait(MIN); endShift(app, 1000, { d: c, b: 10 }); app.tap('home'); app.wait(60 * MIN);
  }
  await admin(app); app.tap('tab', { tab: 'stats' });
  assert.match(app.screen(), /Wiederholte Abweichungen/); assert.doesNotMatch(app.screen(), /Klau|Verlust|Dieb/);
  app.tap('diff-product', { id: 'd' });
  assert.equal((app.modal().match(/data-a="open"/g) || []).length, 2);
  assert.doesNotMatch(app.modal(), /Lena/, 'keine Namen neben Abweichungen');
  app.tap('open', { id: saved(st).shifts[1].id }); assert.match(app.modal(), /1 Stück fehlen/);
});

test('Tippen im Verkauf schreibt nicht mehr als vorher: Hinzufügen nie den ganzen Stand', async () => {
  const st = store(), app = await setup(st); await startShift(app);
  const w = st.writes, d = st.dataWrites;
  for (let i = 0; i < 10; i++) app.tap('add', { id: 'd' });
  assert.deepEqual([st.writes - w, st.dataWrites - d], [10, 0], 'nur der kleine Warenkorb-Merker');
  app.tap('pay'); app.tap('exact'); app.tap('done');
  assert.equal(st.dataWrites - d, 1, 'ein Verkauf = einmal speichern, keine PIN');
});
