// Tests für die Rechen-Logik von SnackPilot.  Starten mit:  node --test
// Alle erwarteten Zahlen sind von Hand ausgerechnet (siehe Kommentare).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

// Ortszeit wie auf dem iPad. 7.12.2026 ist ein Montag.
const at = (y, mo, d, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const DAY = 24 * 3600 * 1000;

// ---------------------------------------------------------------- Statistik
// w = Wasser 50 ct (EK 20), d = Duplo 50 ct (EK 30), b = Bueno 100 ct (EK unbekannt)
const SALES = [
  { id: 's1', t: at(2026, 12, 7, 9, 35), s: 'A', i: [['w', 2, 50, 20]], tot: 100, giv: 100 },
  { id: 's2', t: at(2026, 12, 7, 9, 44), s: 'A', i: [['d', 2, 50, 30]], tot: 100, giv: 200 },
  { id: 's3', t: at(2026, 12, 8, 11, 25), s: 'B', i: [['w', 1, 50, 20], ['b', 1, 100]], tot: 150, giv: 200 },
  { id: 's4', t: at(2026, 12, 14, 9, 31), s: 'C', i: [['w', 1, 50, 20], ['d', 1, 50, 30]], tot: 100, giv: 100 },
  { id: 's5', t: at(2026, 12, 14, 9, 50), s: 'C', i: [['d', 5, 50, 30]], tot: 250, giv: 500, voided: at(2026, 12, 14, 10, 0) }
];
const BREAKS = [
  { name: '1. Pause', from: '09:30', to: '09:50' },
  { name: '2. Pause', from: '11:20', to: '11:40' }
];

test('statsFor: Umsatz, Anzahl und Durchschnitt ohne stornierte Verkäufe', () => {
  const st = L.statsFor(SALES, {});
  // 100 + 100 + 150 + 100 = 450, s5 ist storniert
  assert.equal(st.revenue, 450);
  assert.equal(st.count, 4);
  assert.equal(st.avg, 113); // 450 / 4 = 112,5 -> gerundet 113
});

test('statsFor: Gewinn nur aus Artikeln mit Einkaufspreis', () => {
  const st = L.statsFor(SALES, {});
  // s1 2×30=60, s2 2×20=40, s3 nur Wasser 30 (Bueno ohne EK), s4 30+20=50  -> 180
  assert.equal(st.profit, 180);
  assert.equal(st.profitKnown, false);
  // Umsatz der Artikel mit EK: 100 + 100 + 50 + 100 = 350
  assert.equal(st.costedRevenue, 350);
});

test('statsFor: Durchschnitt pro Wochentag zählt nur Tage mit Verkauf', () => {
  const st = L.statsFor(SALES, {});
  assert.equal(st.byWeekday.length, 7);
  // Montage: 07.12. = 200, 14.12. = 100 -> 300 an 2 Tagen
  assert.deepEqual(st.byWeekday[0], { sum: 300, days: 2, avg: 150 });
  assert.deepEqual(st.byWeekday[1], { sum: 150, days: 1, avg: 150 });
  assert.deepEqual(st.byWeekday[2], { sum: 0, days: 0, avg: 0 });
});

test('statsFor: Bestseller nach Stückzahl mit Gewinn pro Produkt', () => {
  const st = L.statsFor(SALES, {});
  // w: 4 × 30 = 120 ; d: 3 × 20 = 60 ; b: kein EK
  assert.deepEqual(st.top, [
    { pid: 'w', qty: 4, sum: 200, profit: 120, profitKnown: true },
    { pid: 'd', qty: 3, sum: 150, profit: 60, profitKnown: true },
    { pid: 'b', qty: 1, sum: 100, profit: 0, profitKnown: false }
  ]);
});

test('statsFor: Umsatz pro Tag', () => {
  const st = L.statsFor(SALES, {});
  assert.deepEqual(st.days, [
    { key: '2026-12-07', sum: 200, count: 2 },
    { key: '2026-12-08', sum: 150, count: 1 },
    { key: '2026-12-14', sum: 100, count: 1 }
  ]);
});

test('statsFor: Umsatz pro 15-Minuten-Zeitfenster', () => {
  const st = L.statsFor(SALES, {});
  // 9:35, 9:44, 9:31 -> 09:30 ; 11:25 -> 11:15
  assert.deepEqual(st.slots, [
    { key: '09:30', sum: 300, count: 3 },
    { key: '11:15', sum: 150, count: 1 }
  ]);
});

test('statsFor: Umsatz pro Pause', () => {
  const st = L.statsFor(SALES, { breaks: BREAKS });
  assert.deepEqual(st.breaks, [
    { name: '1. Pause', from: '09:30', to: '09:50', sum: 300, count: 3 },
    { name: '2. Pause', from: '11:20', to: '11:40', sum: 150, count: 1 }
  ]);
  assert.deepEqual(st.outside, { sum: 0, count: 0 });
});

test('statsFor: Verkäufe außerhalb der Pausen werden extra gezählt', () => {
  const st = L.statsFor(SALES, { breaks: [{ name: 'kurz', from: '09:30', to: '09:40' }] });
  // drin: 9:35 (100) und 9:31 (100); draußen: 9:44 (100) und 11:25 (150)
  assert.equal(st.breaks[0].sum, 200);
  assert.equal(st.breaks[0].count, 2);
  assert.deepEqual(st.outside, { sum: 250, count: 2 });
});

test('statsFor: ohne Verkäufe ist alles 0', () => {
  const st = L.statsFor([], {});
  assert.equal(st.revenue, 0);
  assert.equal(st.count, 0);
  assert.equal(st.avg, 0);
  assert.equal(st.profit, 0);
  assert.equal(st.profitKnown, true);
  assert.deepEqual(st.days, []);
  assert.deepEqual(st.top, []);
  assert.deepEqual(st.slots, []);
});

test('breakIndex: Anfang gehört zur Pause, Ende nicht', () => {
  assert.equal(L.breakIndex(at(2026, 12, 7, 9, 30), BREAKS), 0);
  assert.equal(L.breakIndex(at(2026, 12, 7, 9, 49), BREAKS), 0);
  assert.equal(L.breakIndex(at(2026, 12, 7, 9, 50), BREAKS), -1);
  assert.equal(L.breakIndex(at(2026, 12, 7, 11, 20), BREAKS), 1);
  assert.equal(L.breakIndex(at(2026, 12, 7, 8, 0), BREAKS), -1);
});

test('salesInRange: von inklusive, bis exklusive', () => {
  const r = L.salesInRange(SALES, at(2026, 12, 8, 0, 0), at(2026, 12, 14, 0, 0));
  assert.deepEqual(r.map((s) => s.id), ['s3']);
});

test('dayKey und weekKey (Montag der Woche)', () => {
  assert.equal(L.dayKey(at(2026, 12, 8, 23, 59)), '2026-12-08');
  assert.equal(L.weekKey(at(2026, 12, 9)), '2026-12-07');
  assert.equal(L.weekKey(at(2026, 12, 13, 23, 59)), '2026-12-07'); // Sonntag
  assert.equal(L.weekKey(at(2026, 12, 14, 0, 0)), '2026-12-14');
  assert.equal(L.weekKey(at(2027, 1, 1)), '2026-12-28'); // Freitag über den Jahreswechsel
});

// ---------------------------------------------------------------- Abweichungen pro Woche
const priceOf = (pid) => ({ w: 50, d: 50 })[pid] || 0;

test('diffTrend: Fehlbetrag pro Woche = fehlendes Geld + fehlende Ware', () => {
  const shifts = [
    { id: 'A', start: at(2026, 12, 7, 9, 25), diff: -50, stock: [['d', 10, 9], ['w', 5, 5]] },
    { id: 'B', start: at(2026, 12, 8, 11, 15), diff: 0, stock: [['w', 5, 6]] }, // 1 zu viel = kein Fehlbetrag
    { id: 'C', start: at(2026, 12, 14, 9, 25), diff: 20, stock: [] }
  ];
  const tr = L.diffTrend(shifts, priceOf);
  assert.deepEqual(tr.weeks, [
    { key: '2026-12-07', shifts: 2, cash: -50, cashLoss: 50, goods: 50, items: 1, loss: 100 },
    { key: '2026-12-14', shifts: 1, cash: 20, cashLoss: 0, goods: 0, items: 0, loss: 0 }
  ]);
  assert.equal(tr.enough, false);
  assert.equal(tr.early, null);
  assert.equal(tr.recent, null);
});

test('diffTrend: vergleicht erstes und letztes Drittel ab 6 Schichten', () => {
  const diffs = [-300, -200, -100, 0, 0, 0];
  const shifts = diffs.map((d, i) => ({ id: 'S' + i, start: at(2026, 12, 1 + i, 9, 30), diff: d, stock: [] }));
  const tr = L.diffTrend(shifts, priceOf);
  assert.equal(tr.enough, true);
  assert.equal(tr.early, 250); // (300 + 200) / 2
  assert.equal(tr.recent, 0);
});

// ---------------------------------------------------------------- Einkaufsliste
test('shoppingList: Menge reicht für 5 Verkaufstage + 20 % Reserve, in ganzen Packungen', () => {
  const products = [
    { id: 'd', name: 'Duplo', price: 50, cost: 30, pack: 10, stock: 4, active: true },
    { id: 'k', name: 'Kinder Riegel', price: 50, cost: 25, stock: 0, active: true },
    { id: 'w', name: 'Wasser', price: 50, cost: 20, pack: 6, stock: 40, active: true },
    { id: 'x', name: 'Zuckerwaffeln', price: 50, stock: 12, active: true },
    { id: 'h', name: 'Versteckt', price: 50, stock: 0, active: false },
    { id: 'z', name: 'Gelöscht', price: 50, stock: 0, active: false, deleted: true }
  ];
  const sales = [
    { t: at(2026, 12, 14, 9, 35), i: [['d', 5, 50], ['k', 2, 50], ['w', 1, 50]], tot: 400 },
    { t: at(2026, 12, 15, 9, 35), i: [['d', 5, 50], ['k', 2, 50], ['w', 1, 50]], tot: 400 },
    { t: at(2026, 12, 16, 9, 35), i: [['d', 5, 50], ['k', 2, 50]], tot: 350 },
    { t: at(2026, 12, 17, 9, 35), i: [['d', 5, 50], ['w', 2, 50]], tot: 350 },
    { t: at(2026, 12, 17, 11, 30), i: [['k', 10, 50]], tot: 500, voided: 1 }, // storniert
    { t: at(2026, 11, 2, 9, 35), i: [['x', 3, 50]], tot: 150 } // älter als 4 Wochen
  ];
  const list = L.shoppingList(products, sales, { now: at(2026, 12, 18, 12, 0), windowDays: 28, coverDays: 5 });
  assert.equal(list.salesDays, 4);
  assert.deepEqual(list.items.map((i) => i.pid), ['k', 'd', 'w', 'x']);
  // k: 6 verkauft / 4 Tage = 1,5 pro Tag; 1,5 × 5 × 1,2 = 9; Lager 0 -> 9 kaufen
  assert.deepEqual(list.items[0], {
    pid: 'k', name: 'Kinder Riegel', stock: 0, sold: 6, perDay: 1.5, daysLeft: 0,
    target: 9, need: 9, pack: 1, packs: 9, buy: 9, cost: 25, costSum: 225, slow: false
  });
  // d: 20 / 4 = 5 pro Tag; 5 × 5 × 1,2 = 30; 30 − 4 = 26 -> 3 Packungen à 10 = 30 Stück à 30 ct
  assert.deepEqual(list.items[1], {
    pid: 'd', name: 'Duplo', stock: 4, sold: 20, perDay: 5, daysLeft: 0.8,
    target: 30, need: 26, pack: 10, packs: 3, buy: 30, cost: 30, costSum: 900, slow: false
  });
  // w: 4 / 4 = 1 pro Tag; Ziel 6, Lager 40 -> nichts kaufen
  assert.equal(list.items[2].buy, 0);
  assert.equal(list.items[2].daysLeft, 40);
  // x: nichts verkauft, aber 12 im Lager -> Ladenhüter
  assert.equal(list.items[3].slow, true);
  assert.equal(list.items[3].buy, 0);
  assert.equal(list.items[3].daysLeft, null);
  assert.equal(list.total, 1125);
  assert.equal(list.totalKnown, true);
  assert.equal(list.enoughData, false); // erst ab 5 Verkaufstagen sind Ladenhüter sicher
});

test('shoppingList: ab 5 Verkaufstagen genug Daten', () => {
  const sales = [7, 8, 9, 10, 11].map((d) => ({ t: at(2026, 12, d, 9, 35), i: [['k', 1, 50]], tot: 50 }));
  const list = L.shoppingList([{ id: 'k', name: 'K', price: 50, stock: 9, active: true }], sales, { now: at(2026, 12, 11, 12), windowDays: 28, coverDays: 5 });
  assert.equal(list.salesDays, 5);
  assert.equal(list.enoughData, true);
});

test('shoppingList: ohne Verkäufe wird nichts vorgeschlagen', () => {
  const list = L.shoppingList([{ id: 'k', name: 'K', price: 50, stock: 0, active: true }], [], { now: at(2026, 12, 18), windowDays: 28, coverDays: 5 });
  assert.equal(list.salesDays, 0);
  assert.equal(list.items[0].buy, 0);
  assert.equal(list.items[0].slow, false); // leer ist kein Ladenhüter
  assert.equal(list.total, 0);
});

test('shoppingList: Summe ist unvollständig, wenn ein Einkaufspreis fehlt', () => {
  const products = [{ id: 'k', name: 'K', price: 50, stock: 0, active: true }];
  const sales = [{ t: at(2026, 12, 17, 9, 35), i: [['k', 2, 50]], tot: 100 }];
  const list = L.shoppingList(products, sales, { now: at(2026, 12, 18), windowDays: 28, coverDays: 5 });
  // 2 pro Tag × 5 × 1,2 = 12
  assert.equal(list.items[0].buy, 12);
  assert.equal(list.items[0].costSum, null);
  assert.equal(list.totalKnown, false);
});

// ---------------------------------------------------------------- Abgebrochene Verkäufe
test('cancelSummary: zählt nur die gewünschte Schicht', () => {
  const cancels = [
    { t: 1, s: 'a', type: 'clear', amt: 100, n: 2 },
    { t: 2, s: 'a', type: 'remove', amt: 50, n: 1 },
    { t: 3, s: 'a', type: 'reload', amt: 50, n: 1 },
    { t: 4, s: 'b', type: 'clear', amt: 999, n: 9 }
  ];
  assert.deepEqual(L.cancelSummary(cancels, 'a'), {
    clear: { count: 1, sum: 100, items: 2 },
    remove: { count: 1, sum: 50, items: 1 },
    reload: { count: 1, sum: 50, items: 1 },
    total: { count: 3, sum: 200, items: 4 }
  });
});

// ---------------------------------------------------------------- Kasse
const SHIFT = { id: 'a', startCash: 600, cash: [{ t: 1, amt: -200 }, { t: 2, amt: 100 }] };
const SHIFT_SALES = [
  { s: 'a', tot: 100, i: [['w', 2, 50]] },
  { s: 'a', tot: 150, i: [['w', 1, 50], ['b', 1, 100]] },
  { s: 'a', tot: 250, i: [['d', 5, 50]], voided: 123 },
  { s: 'b', tot: 999, i: [['w', 1, 50]] }
];

test('shiftSummary: Soll = Anfangsgeld + Verkäufe + Einlagen − Entnahmen', () => {
  assert.deepEqual(L.shiftSummary(SHIFT, SHIFT_SALES), {
    revenue: 250, count: 2, voids: 1, voidSum: 250, items: { w: 3, b: 1 },
    cashMoves: -100, expected: 750 // 600 + 250 − 200 + 100
  });
});

test('spotCheck: Differenz zwischen gezähltem Geld und Soll', () => {
  assert.deepEqual(L.spotCheck(SHIFT, SHIFT_SALES, 700, 5000), { t: 5000, expected: 750, counted: 700, diff: -50 });
});

test('costFromPack: Preis pro Stück aus dem Packungspreis', () => {
  assert.equal(L.costFromPack(299, 10), 30); // 29,9 ct
  assert.equal(L.costFromPack(1250, 24), 52); // 52,08 ct
  assert.equal(L.costFromPack(100, 0), null);
});

// ---------------------------------------------------------------- Backup & Sicherheit
test('backupDue: nach 7 Tagen oder wenn noch nie gesichert', () => {
  const now = at(2026, 12, 18, 12, 0);
  assert.equal(L.backupDue(null, now, true), true);
  assert.equal(L.backupDue(null, now, false), false); // noch keine Daten
  assert.equal(L.backupDue(now - 8 * DAY, now, true), true);
  assert.equal(L.backupDue(now - 7 * DAY, now, true), true);
  assert.equal(L.backupDue(now - 2 * DAY, now, true), false);
});

test('PIN-Sperre: nach 5 falschen Versuchen 5 Minuten gesperrt', () => {
  const t = at(2026, 12, 18, 10, 0);
  let sec = null;
  for (let i = 0; i < 4; i++) sec = L.pinFailed(sec, t + i);
  assert.equal(L.pinStatus(sec, t + 4).locked, false);
  sec = L.pinFailed(sec, t + 4);
  assert.deepEqual(L.pinStatus(sec, t + 4), { locked: true, wait: 300000 });
  assert.deepEqual(L.pinStatus(sec, t + 4 + 299999), { locked: true, wait: 1 });
  assert.deepEqual(L.pinStatus(sec, t + 4 + 300000), { locked: false, wait: 0 });
});

test('PIN-Sperre: richtige PIN zeigt die Fehlversuche seit dem letzten Login', () => {
  let sec = L.pinFailed(null, 1000);
  sec = L.pinFailed(sec, 2000);
  const r = L.pinSucceeded(sec);
  assert.deepEqual(r.unseen, [1000, 2000]);
  assert.deepEqual(r.sec, { fails: 0, until: 0, log: [] });
});

test('pruneSnapshots: behält 7 tägliche und 5 andere Sicherheitskopien', () => {
  const list = [];
  for (let i = 1; i <= 9; i++) list.push({ id: 'd' + i, t: i, kind: 'daily' });
  for (let i = 1; i <= 6; i++) list.push({ id: 'o' + i, t: i, kind: 'reset' });
  assert.deepEqual(L.pruneSnapshots(list).sort(), ['d1', 'd2', 'o1']);
});

// ---------------------------------------------------------------- Diagramme
test('niceScale: runde Achsen-Schritte', () => {
  assert.deepEqual(L.niceScale(450), { max: 500, step: 100 });
  assert.deepEqual(L.niceScale(1000), { max: 1000, step: 200 });
  assert.deepEqual(L.niceScale(300), { max: 300, step: 100 });
  assert.deepEqual(L.niceScale(7), { max: 8, step: 2 });
  assert.deepEqual(L.niceScale(0), { max: 1, step: 1 });
});

test('rangeStart: Zeitraum-Filter beginnt immer um Mitternacht', () => {
  const now = at(2026, 12, 14, 12, 0); // Montag
  assert.equal(L.rangeStart('w', now), at(2026, 12, 14, 0, 0)); // diese Woche
  assert.equal(L.rangeStart('7', now), at(2026, 12, 8, 0, 0)); // heute + 6 Tage davor
  assert.equal(L.rangeStart('30', now), at(2026, 11, 15, 0, 0));
  assert.equal(L.rangeStart('all', now), 0);
  assert.equal(L.rangeStart('w', at(2026, 12, 20, 18, 0)), at(2026, 12, 14, 0, 0)); // Sonntag
});

test('shoppingList: kein Mini-Nachkauf, wenn der Bestand für die Verkaufstage reicht', () => {
  // 1 pro Tag, 5 auf Lager = reicht genau 5 Tage -> nichts kaufen (nicht 1 Stück für die Reserve)
  const sales = [14, 15, 16, 17].map((d) => ({ t: at(2026, 12, d, 9, 35), i: [['q', 1, 50]], tot: 50 }));
  const list = L.shoppingList([{ id: 'q', name: 'Q', price: 50, stock: 5, active: true }], sales, { now: at(2026, 12, 18, 12, 0), windowDays: 28, coverDays: 5 });
  assert.equal(list.items[0].daysLeft, 5);
  assert.equal(list.items[0].buy, 0);
  // 4 auf Lager reicht nur 4 Tage -> auffüllen auf 6 (5 Tage + 20 %) = 2 kaufen
  const list2 = L.shoppingList([{ id: 'q', name: 'Q', price: 50, stock: 4, active: true }], sales, { now: at(2026, 12, 18, 12, 0), windowDays: 28, coverDays: 5 });
  assert.equal(list2.items[0].buy, 2);
});

// ---------------------------------------------------------------- Effekte (Design)
test('frameMedian: typische Bildzeit, Ausreißer zählen nicht', () => {
  assert.equal(L.frameMedian([16, 17, 50, 16, 18]), 17);
  assert.equal(L.frameMedian([20, 10]), 15); // gerade Anzahl: Mittelwert der beiden mittleren
  assert.equal(L.frameMedian([]), null);
});

test('fxLevel: Effekt-Stufe nach Einstellung und Gerät', () => {
  // von Hand gewählt gilt immer
  assert.equal(L.fxLevel('off', 10, false), 'off');
  assert.equal(L.fxLevel('lite', 10, false), 'lite');
  assert.equal(L.fxLevel('full', 40, true), 'full');
  // automatisch: „weniger Bewegung“ am Gerät eingestellt -> aus
  assert.equal(L.fxLevel('auto', 16, true), 'off');
  // noch nicht gemessen -> vorsichtig sparsam
  assert.equal(L.fxLevel('auto', null, false), 'lite');
  // flüssig (60 Bilder/s = 16,7 ms) -> volle Effekte, ab über 20 ms pro Bild -> sparsam
  assert.equal(L.fxLevel('auto', 16.7, false), 'full');
  assert.equal(L.fxLevel('auto', 20, false), 'full');
  assert.equal(L.fxLevel('auto', 20.5, false), 'lite');
  assert.equal(L.fxLevel(undefined, 16, false), 'full'); // alte Daten ohne Einstellung = automatisch
});

// ---------------------------------------------------------------- Abgleich pro Schicht
const P = (id, stock, price, o) => ({ id, name: id.toUpperCase(), price, stock, active: true, ...o });
const rowsOf = (sh, prods, moves, sold, counts) => L.reconcile(sh, prods, moves, sold, counts).map((r) => L.stockRow(r));

test('reconcile: Anfang 50, verkauft 20, gezählt 25 → 5 fehlen, egal ob das Geld stimmt', () => {
  const sh = { id: 'A', open: [['d', 50, 50, 1]] };
  const [r] = rowsOf(sh, [P('d', 30, 50)], [], { d: 20 }, { d: 25 });
  assert.deepEqual([r.open, r.sold, r.expected, r.counted, r.variance, r.missing, r.value], [50, 20, 30, 25, -5, 5, 250]);
  assert.deepEqual(L.shiftLoss({ diff: 0, stock: L.reconcile(sh, [P('d', 30, 50)], [], { d: 20 }, { d: 25 }) }, () => 999),
    { cashLoss: 0, goods: 250, items: 5, loss: 250 });
});

test('reconcile: Anfangs-Unterschied, Ware rein, Korrektur, Abschreibung und Storno getrennt', () => {
  const sh = { id: 'A', open: [['d', 50, 48, 1], ['x', 9, null, 0]] };
  const moves = [
    { s: 'A', type: 'open', pid: 'd', qty: -2 },     // Zählung – keine Bewegung
    { s: 'A', type: 'in', pid: 'd', qty: 10 },
    { s: 'A', type: 'waste', pid: 'd', qty: -3 },
    { s: 'A', type: 'fix', pid: 'd', qty: -1 },
    { s: 'A', type: 'back', pid: 'd', qty: 2 },      // Storno aus alter Schicht
    { s: 'B', type: 'in', pid: 'd', qty: 99 },       // andere Schicht
    { s: 'A', type: 'price', pid: 'd', from: 50, to: 60 },
    { s: 'A', type: 'count', pid: 'd', qty: 7 }
  ];
  const rows = rowsOf(sh, [P('d', 36, 60), P('x', 9, 100, { active: false }), P('n', 4, 80)], moves.concat({ s: 'A', type: 'in', pid: 'n', qty: 4 }), { d: 20 }, { d: 37, n: 4 });
  const d = rows[0];
  // 48 + 10 + (−1 + 2) − 3 − 20 = 36, gezählt 37 → 1 zu viel; am Anfang fehlten schon 2
  assert.deepEqual([d.open, d.openExpected, d.openDiff, d.inn, d.corr, d.waste, d.sold, d.expected, d.variance, d.missing, d.value], [48, 50, -2, 10, 1, 3, 20, 36, 1, 0, 0]);
  assert.equal(rows.length, 2, 'ausgeblendet und unbewegt → wird nicht verlangt');
  assert.deepEqual([rows[1].pid, rows[1].open, rows[1].openExpected, rows[1].expected, rows[1].variance], ['n', 0, null, 4, 0], 'neu in dieser Schicht');
});

test('reconcile: während der Schicht ausgeblendet → muss trotzdem gezählt werden; fehlende Zählung ist nicht 0', () => {
  const sh = { id: 'A', open: [['d', 5, 5, 1]] };
  const raw = L.reconcile(sh, [P('d', 5, 50, { active: false })], [], {}, {});
  const r = L.stockRow(raw[0]);
  assert.deepEqual([r.counted, r.variance, r.missing, r.value], [null, null, 0, 0]);
  const closed = { startCash: 0, startExpected: null, diff: 0, stock: raw, rev: [] };
  assert.equal(L.shiftIssues(closed).uncounted.length, 1);
  assert.equal(L.reviewState(closed), 'open', 'nicht gezählt gilt nicht als geprüft');
  assert.equal(L.shiftLoss(closed, () => 50).loss, 0);
});

test('shiftIssues + reviewState: Kasse, Anfangskasse und Ware getrennt; alte Berichte melden sich nicht von selbst', () => {
  const row = (exp, cnt, open, openExp) => ['d', exp, cnt, 'D', 50, open, openExp, 1, 0, 0, 0, 0];
  const sh = { startCash: 900, startExpected: 1000, diff: 0, stock: [row(10, 12, 10, 10), row(5, 5, 5, 6)], rev: [] };
  const i = L.shiftIssues(sh);
  assert.deepEqual([i.cash, i.openCash, i.goods.length, i.openGoods.length, i.missing, i.surplus, i.value, i.any], [0, -100, 1, 1, 0, 2, 0, true]);
  assert.equal(L.reviewState(sh), 'open');
  assert.equal(L.reviewState({ ...sh, rev: [{ res: 'open' }, { res: 'done' }] }), 'done');
  assert.equal(L.reviewState({ ...sh, rev: [{ res: 'done' }, { res: 'open' }] }), 'open');
  assert.equal(L.reviewState({ startCash: 0, diff: 0, stock: [['d', 5, 5]], rev: [] }), 'ok');
  assert.equal(L.reviewState({ startCash: 0, diff: -50, stock: [] }), 'old');
});

test('shiftIssues: Korrekturen von Hand sind ein eigener Grund, ohne fehlende Ware zu erhöhen', () => {
  const sh = { startCash: 0, diff: 0, stock: [['d', 25, 25, 'Duplo', 50, 50, 50, 1, 0, -5, 0, 20]], rev: [] };
  assert.equal(L.reviewState(sh), 'ok', 'nur aus der Zeile: könnte auch ein Storno sein');
  L.addFix(sh, 'd', 'Duplo', -5); L.addFix(sh, 'd', 'Duplo neu', 5); L.addFix(sh, 'b', 'Bueno', 2);
  assert.deepEqual(sh.fix, [['d', 'Duplo neu', 2, 5, 5], ['b', 'Bueno', 1, 0, 2]]);
  const i = L.shiftIssues(sh);
  assert.deepEqual([i.any, i.fixCount, i.fixDown, i.fixUp, i.missing, i.surplus, i.value, i.goods.length], [true, 3, 5, 7, 0, 0, 0, 0]);
  assert.deepEqual(i.fixes[0], { pid: 'd', name: 'Duplo neu', count: 2, down: 5, up: 5 });
  assert.equal(L.reviewState(sh), 'open'); assert.equal(L.reviewState({ ...sh, rev: [{ res: 'done' }] }), 'done');
  assert.equal(L.shiftLoss(sh).loss, 0);
});

test('activity: geleerter fremder Warenkorb nennt Besitzer und wer ihn geleert hat; alte Einträge raten nicht', () => {
  const c = { s: 'A', type: 'clear', h: 1, o: 0, n: 1, amt: 50 };
  const sh = { id: 'A', start: 0, startCash: 0, ses: [{ n: 'Lena', a: 0, b: 5, w: 'x' }, { n: 'Tim', a: 5 }] };
  const ev = L.activity(sh, { sales: [], cancels: [{ ...c, t: 6, by: 1 }, { ...c, t: 7, by: 'a' }, { ...c, t: 8 }, { ...c, t: 9, h: undefined }] }).filter((e) => e.k === 'cancel');
  assert.deepEqual(ev.map((e) => [e.who, e.owner, e.swap]), [['Tim', 'Lena', true], ['Herr Putz', 'Lena', false], ['', 'Lena', false], ['Lena', '', false]]);
});

test('repeatDiffs: ab 2 Schichten, Preis von damals, Anfang getrennt gezählt', () => {
  const mk = (id, v, price, od) => ({ id, stock: [['d', 10, 10 + v, 'Duplo', price, 10, 10 - (od || 0), 1, 0, 0, 0, 0], ['w', 5, id === 's1' ? 4 : 5]] });
  const r = L.repeatDiffs([mk('s1', -2, 50), mk('s2', 0, 50), mk('s3', -1, 80), mk('s4', 1, 80, 3)], () => 10);
  assert.deepEqual(r, [{ pid: 'd', name: 'Duplo', ids: ['s1', 's3', 's4'], openIds: ['s4'], missing: 3, surplus: 1, value: 180 }]);
});

test('activity: der Reihe nach, mit Namen von damals; was nicht aufgezeichnet wurde, bleibt leer', () => {
  const sh = {
    id: 'A', start: 100, end: 900, startCash: 0, counted: 5, by: 1, crew: [['p1', 'Lena', 90]],
    ses: [{ p: 'p1', n: 'Lena', a: 100, b: 300, w: 'x' }, { p: 'p2', n: 'Tim', a: 300, b: 900, w: 'e', tk: [50, 1, 0] }], rev: [{ t: 1000, res: 'done', note: 'ok' }]
  };
  const ev = L.activity(sh, {
    sales: [{ id: 'x', t: 200, s: 'A', o: 0, i: [], tot: 50, voided: 950, vo: 'a' }, { id: 'alt', t: 250, s: 'A', i: [], tot: 10 }, { t: 1, s: 'B', i: [], tot: 1 }],
    cancels: [{ t: 310, s: 'A', type: 'remove', o: 1, n: 1, amt: 50 }],
    moves: [{ t: 400, s: 'A', o: 'a', type: 'in', pid: 'd', qty: 3 }, { t: 500, type: 'fix', pid: 'd', qty: 1 }, { t: 5000, type: 'fix', pid: 'd', qty: 1 }]
  });
  assert.deepEqual(ev.map((e) => e.t + ' ' + e.k + ' ' + e.who), ['90 join Lena', '100 start Lena', '200 sale Lena', '250 sale ', '300 out Lena', '300 in Tim',
    '310 cancel Tim', '400 move Herr Putz', '500 move ', '900 end Tim', '950 void Herr Putz', '1000 review Herr Putz']);
});
