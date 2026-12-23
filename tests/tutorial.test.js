// Anleitung „Deine erste Schicht“: Kapitel, Rückmeldungen, Wiederholen – und dass die echte Kasse davon nichts merkt.  Starten mit:  node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DATA, CART, makeStorage, boot } = require('./fake-browser.js');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'tutorial.js'), 'utf8');
const TEAM = { team: true, openCount: true, closeCount: true }, FREE = { team: false, openCount: false, closeCount: false };

// Öffnet nur die Anleitung, ohne App. In dieser Welt gibt es weder Speicher noch Netz noch Timer: Ein Zugriff würde den Test abbrechen.
function open(opts) {
  const win = {}, log = { redraw: 0, close: 0, practice: 0 };
  win.window = win; vm.createContext(win); vm.runInContext(SOURCE, win);
  const m = win.SnackTutorial({ practice: () => { log.practice++; }, ...opts, redraw: () => { log.redraw++; }, close: () => { log.close++; } });
  return player({ html: () => m.render(), run: (tag, a, get) => m.on[a]({ getAttribute: get }), log, m });
}
// Tippt nur Knöpfe, die wirklich da und nicht gesperrt sind
function player(p) {
  const tags = () => p.html().match(/<button[^>]*>/g) || [];
  p.find = (a, attrs = {}) => tags().find((t) => Object.entries({ a, ...attrs }).every(([k, v]) => t.includes('data-' + k + '="' + v + '"')) && !/\sdisabled/.test(t));
  p.tap = (a, attrs) => {
    const tag = p.find(a, attrs);
    assert.ok(tag, 'Knopf fehlt: ' + a + ' ' + JSON.stringify(attrs || {}) + ' in ' + p.text().slice(0, 300));
    p.run(tag, a, (n) => (tag.match(new RegExp(' ' + n + '="([^"]*)"')) || [])[1] ?? null);
  };
  p.text = () => p.html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  p.msg = () => { const m = p.html().match(/<div class="tut-msg ([a-z]*)" role="status">(.*?)<\/div>/); return m ? [m[1], m[2]] : ['', '']; };
  p.keys = (n) => { for (const k of String(n)) p.tap('k', { k }); p.tap('ok'); };
  p.is = (kind, re, what) => { const [k, t] = p.msg(); assert.equal(k, kind, (what || '') + ' ' + t); assert.match(t, re, what); };
  p.title = () => (p.html().match(/<\/p><h2>(.*?)<\/h2>/) || [])[1];
  return p;
}
const ids = (t) => [...t.html().matchAll(/data-a="chapter" data-id="(\w+)"/g)].map((m) => m[1]);

// Musterlösung für jeden Schritt, nach Überschrift
const right = (text) => (t) => { const m = [...t.html().matchAll(/data-a="pick" data-i="(\d)"><span>(.*?)<\/span>/g)].find((x) => x[2].includes(text)); assert.ok(m, text); t.tap('pick', { i: m[1] }); };
const numbers = (...n) => (t) => n.forEach((x) => t.keys(x));
const SOLVE = {
  'Melde dich an': (t) => { t.tap('sign-in', { id: 'mia' }); t.keys(2580); },
  'Ben verkauft heute mit': right('gibt selbst seine PIN ein'),
  'PIN vergessen': right('Ich frage Herrn Putz'),
  'Wer verkauft heute?': (t) => { t.tap('name', { id: 'Mia' }); t.tap('name', { id: 'Ben' }); t.tap('ok'); },
  'Cem löst euch ab': right('Schicht beenden'),
  'Was liegt in der Kasse?': numbers(1, 3, 4),
  'Gestern waren es 20 €': right('18 €, so viel'),
  'Was liegt im Regal?': numbers(5, 0, 3),
  'Lea möchte 2 Kekse und 1 Saft': (t) => { t.tap('add', { id: 'keks' }); t.tap('inc', { id: 'keks' }); t.tap('add', { id: 'saft' }); },
  'Lea überlegt es sich anders': (t) => { t.tap('inc', { id: 'keks' }); t.tap('dec', { id: 'saft' }); },
  'Lea hat ihr Geld vergessen': (t) => t.tap('cart-clear'),
  'Lea ist mit Geld zurück': (t) => { t.tap('addm', { v: 100 }); t.tap('addm', { v: 100 }); t.tap('done'); t.tap('hand-out'); },
  'Tom zahlt genau': (t) => { t.tap('exact'); t.tap('done'); t.tap('hand-out'); },
  'Lege das Rückgeld hin': (t) => { [200, 200, 10].forEach((v) => t.tap('coin', { v })); },
  'Die App speichert nicht': (t) => { t.tap('done'); t.tap('done'); t.tap('hand-out'); },
  'Zu viel eingetippt': right('Herrn Putz Bescheid sagen'),
  '„Schenkst du mir einen Keks?“': right('Das darf nur Herr Putz'),
  'Eine Brezel fällt runter': right('Zur Seite legen'),
  'Du musst kurz weg': (t) => { t.tap('operator'); t.tap('lock'); },
  'Ben übernimmt mittendrin': (t) => { t.tap('operator'); t.tap('sign-in', { id: 'ben' }); t.tap('take'); },
  'Zähle das Geld': numbers(1, 1, 4),
  'Zähle die Ware': numbers(4, 0, 2),
  'Es passt nicht zusammen': right('Nochmal zählen, die echte Zahl')
};
// Schritt lösen, prüfen, weiter. Gibt die Überschriften zurück.
function playAll(t, each) {
  const seen = [];
  while (/Schritt \d von/.test(t.text())) {
    const title = t.title();
    assert.ok(SOLVE[title], 'unbekannter Schritt: ' + title); assert.ok(seen.length < 40);
    assert.match(t.text(), /Überspringen/, title);
    if (each) each(t, title);
    SOLVE[title](t);
    t.is('ok', /^✔ ./, title); assert.match(t.text(), /Weiter ▶/, title);
    seen.push(title); t.tap('next');
  }
  return seen;
}
function goTo(t, chapter, title) {
  if (t.find('overview')) t.tap('overview');
  t.tap('chapter', { id: chapter });
  while (t.title() !== title) t.tap('next');
}

test('Kapitel passen zu den Einstellungen', () => {
  assert.deepEqual(ids(open(TEAM)), ['start', 'geld', 'ware', 'verkauf', 'zahlen', 'panne', 'wechsel', 'ende']);
  assert.deepEqual(ids(open({ ...TEAM, openCount: false })), ['start', 'geld', 'verkauf', 'zahlen', 'panne', 'wechsel', 'ende']);
  assert.deepEqual(ids(open(FREE)), ['start', 'geld', 'verkauf', 'zahlen', 'panne', 'ende']);
});

test('Ganze Anleitung durchspielen, in allen vier Einstellungen: jeder Schritt lösbar, Abschluss, von vorn', () => {
  const all = new Set();
  for (const o of [TEAM, { ...TEAM, openCount: false }, { ...FREE, closeCount: true }, FREE]) {
    const t = open(o), n = ids(t).length;
    assert.match(t.text(), new RegExp('0 von ' + n + ' Kapiteln'));
    t.tap('start');
    const seen = playAll(t);
    seen.forEach((x) => all.add(x));
    assert.match(t.text(), /Geschafft! Du bist bereit/);
    // nur Passendes: ohne Anmeldung kommt nirgends eine PIN vor, ohne Zählen kein Zählen
    assert.equal(seen.includes('Melde dich an'), o.team); assert.equal(seen.includes('Wer verkauft heute?'), !o.team);
    assert.equal(seen.includes('Was liegt im Regal?'), o.openCount); assert.equal(seen.includes('Zähle die Ware'), o.closeCount);
    assert.equal(seen.includes('Ben übernimmt mittendrin'), o.team);
    t.tap('overview'); assert.match(t.text(), new RegExp(n + ' von ' + n + ' Kapiteln')); assert.ok(!t.find('start'));
    t.tap('restart'); assert.match(t.text(), /Kapitel 1 von/); t.tap('overview'); assert.match(t.text(), /0 von/);
  }
  assert.deepEqual([...all].sort(), Object.keys(SOLVE).sort(), 'jeder Schritt kommt irgendwo vor');
  const free = open(FREE); free.tap('start'); let words = '';
  playAll(free, (t) => { words += t.text(); });
  assert.ok(!/PIN/.test(words), 'ohne Anmeldung keine PIN');
});

test('Blättern: vor, zurück, Übersicht, überspringen, direkt öffnen, schließen', () => {
  const t = open(TEAM);
  t.tap('chapter', { id: 'zahlen' }); assert.match(t.text(), /Kapitel 5 von 8/); assert.equal(t.title(), 'Lea ist mit Geld zurück');
  t.tap('back'); assert.equal(t.title(), 'Lea hat ihr Geld vergessen', 'letzter Schritt im Kapitel davor');
  t.tap('back'); t.tap('next'); assert.equal(t.title(), 'Lea hat ihr Geld vergessen');
  t.tap('overview'); assert.match(t.text(), /0 von 8/);
  t.tap('chapter', { id: 'start' }); t.tap('back'); assert.equal(ids(t).length, 8, 'vor dem ersten Schritt liegt die Übersicht');
  // ein Kapitel lösen → Haken, nächstes offenes wird vorgeschlagen
  t.tap('start'); for (let i = 0; i < 3; i++) { SOLVE[t.title()](t); t.tap('next'); }
  t.tap('overview'); assert.match(t.text(), /1 von 8/); assert.match(t.text(), /Weiter mit „Geld zählen“/);
  // alles andere überspringen → Abschluss nennt, was offen ist
  t.tap('start'); while (/Schritt \d von/.test(t.text())) t.tap('next');
  assert.match(t.text(), /Fast geschafft/); assert.deepEqual(ids(t), ['geld', 'ware', 'verkauf', 'zahlen', 'panne', 'wechsel', 'ende']);
  t.tap('practice'); assert.equal(t.log.practice, 1);
  // Schließen geht überall
  t.tap('close'); t.tap('overview'); t.tap('close'); t.tap('start'); t.tap('close'); assert.equal(t.log.close, 3);
  assert.ok(!open({ ...TEAM, practice: null }).find('practice'));
  const none = open({ ...FREE, practice: null }); none.tap('start'); playAll(none); assert.ok(!none.find('practice'), 'ohne Übungskasse kein Knopf dafür');
});

test('Falsche Antworten: freundlicher Hinweis, nichts gesperrt, nochmal versuchen reicht', () => {
  for (const o of [TEAM, FREE]) {
    const t = open(o); let wrong = 0;
    t.tap('start');
    playAll(t, () => {
      const all = [...t.html().matchAll(/data-a="pick" data-i="(\d)"/g)].map((m) => m[1]);
      for (const i of all) {
        t.tap('pick', { i });
        const [kind, text] = t.msg();
        assert.ok(text.length > 25 && text.length < 130, text);
        if (kind === 'ok') { t.tap('retry'); assert.match(t.msg()[1], /Probier es aus/); } else { assert.equal(kind, 'bad'); wrong++; }
      }
      if (all.length) assert.match(t.text(), /Überspringen|Weiter/);
    });
    assert.ok(wrong >= 9, wrong + ' falsche Antworten geprüft');
  }
});

test('Anmelden: nur die Beispiel-PIN zählt, die Eingabe ist verdeckt', () => {
  const t = open(TEAM); t.tap('start');
  t.tap('sign-in', { id: 'ben' }); t.is('bad', /Du bist heute Mia/); assert.ok(!t.find('ok'));
  t.tap('sign-in', { id: 'mia' });
  t.tap('k', { k: 2 }); t.tap('k', { k: 5 }); assert.match(t.html(), />●●</); t.tap('del'); assert.match(t.html(), />●</); t.tap('ok'); t.is('bad', /mindestens 4 Ziffern/);
  t.keys(1111); t.is('bad', /Falsche PIN/); assert.ok(!/1111/.test(t.html()));
  t.keys(2580); t.is('ok', /angemeldet/); assert.match(t.text(), /✔ Mia/);
});

test('Namen eintragen: fehlt jemand oder ist einer zu viel, sagt die Anleitung wer', () => {
  const t = open(FREE); t.tap('start');
  t.tap('ok'); t.is('bad', /Mia und Ben fehlen/);
  for (const n of ['Mia', 'Cem']) t.tap('name', { id: n }); t.tap('ok'); t.is('bad', /Ben fehlt/);
  t.tap('name', { id: 'Ben' }); t.tap('ok'); t.is('bad', /Cem hat heute frei/);
  t.tap('name', { id: 'Cem' }); t.tap('ok'); t.is('ok', /Mia und Ben/);
});

test('Zählen: Anzahl statt Euro, 0 muss eingetippt werden, Schätzung von anderen zählt nicht', () => {
  const t = open(TEAM);
  goTo(t, 'geld', 'Was liegt in der Kasse?');
  t.tap('ok'); t.is('bad', /zuerst die Anzahl/);
  t.keys(10); t.is('bad', /Wert in Euro/); t.keys(1); t.is('info', /Weiter mit: 2 €/);
  t.keys(6); t.is('bad', /Wert in Euro.*2 €/); t.keys(2); t.is('bad', /Zähle nochmal/);
  t.keys(3); assert.match(t.text(), /Gesamt 16,00 €/);
  t.tap('k', { k: 9 }); t.tap('del'); t.keys(4); t.is('ok', /Stimmt/); assert.match(t.text(), /Gesamt 18,00 €/);
  goTo(t, 'ware', 'Was liegt im Regal?');
  t.keys(5); t.tap('ok'); t.is('bad', /Nichts da\? Dann 0/); t.keys(1); t.is('bad', /leer. Tippe 0/); t.keys(0); t.is('info', /Säfte/);
  t.tap('field', { i: 0 }); assert.match(t.text(), /Zählen…/); t.keys(5); t.keys(3); t.is('ok', /Fertig gezählt/); // gezählte Zahl ändern geht
  goTo(t, 'ende', 'Zähle die Ware');
  t.keys(6); t.is('bad', /Ben geschätzt/); t.keys(4); t.keys(0); t.keys(2); t.is('ok', /leere Fach/);
});

test('Warenkorb: zu viel, wegnehmen, versehentlich geleert, abbrechen', () => {
  const t = open(TEAM);
  goTo(t, 'verkauf', 'Lea möchte 2 Kekse und 1 Saft');
  t.tap('add', { id: 'keks' }); t.is('info', /1 Keks dazu, 1 Saft dazu/); assert.match(t.text(), /Summe 0,60 €/);
  t.tap('add', { id: 'brezel' }); t.is('bad', /1 Brezel weg/); t.tap('dec', { id: 'brezel' }); t.is('info', /1 Keks dazu/);
  t.tap('cart-clear'); t.is('bad', /Macht nichts/); assert.ok(!t.find('cart-clear')); assert.match(t.text(), /Noch nichts im Warenkorb/);
  SOLVE[t.title()](t); t.is('ok', /2,40 €/); assert.match(t.text(), /Summe 2,40 €/);
  t.tap('add', { id: 'keks' }); assert.match(t.text(), /Summe 2,40 €/, 'gelöst bleibt gelöst'); t.tap('retry'); assert.match(t.text(), /Summe 0,00 €/);
  goTo(t, 'verkauf', 'Lea hat ihr Geld vergessen');
  t.tap('add', { id: 'saft' }); t.is('bad', /kauft gerade nichts/); t.tap('dec', { id: 'saft' }); t.is('info', /Leeren/);
  for (let i = 0; i < 3; i++) t.tap('dec', { id: 'keks' }); t.is('ok', /Warenkorb ist leer/, 'einzeln wegnehmen gilt auch');
});

test('Kassieren: zu wenig, falsch getippt, erst nach „Gespeichert“ herausgeben', () => {
  const t = open(TEAM);
  goTo(t, 'zahlen', 'Lea ist mit Geld zurück');
  t.tap('hand-out'); t.is('bad', /Gespeichert/); assert.ok(!t.find('done'), 'ohne Geld gesperrt');
  t.tap('exact'); t.is('bad', /Lea hat dir 1,00 €/); t.tap('done'); t.is('bad', /Tippe auf C/); t.tap('clr');
  t.tap('addm', { v: 100 }); t.is('info', /fehlen noch 0,80 €.*1 € dazu/); assert.match(t.text(), /Es fehlen noch 0,80 €/); assert.ok(!t.find('done'), 'zu wenig → gesperrt');
  t.tap('addm', { v: 500 }); t.is('bad', /2,00 € gegeben/); t.tap('done'); t.is('bad', /2,00 € gegeben/, 'falscher Betrag wird nicht abgeschlossen'); t.tap('clr'); t.is('info', /2,00 €/);
  t.tap('addm', { v: 200 }); assert.match(t.text(), /Rückgeld 0,20 €/); t.tap('hand-out'); t.is('bad', /Erst abschließen/);
  t.tap('done'); assert.match(t.text(), /✔ Gespeichert 0,20 € Rückgeld/); assert.ok(!t.find('done') && !t.find('addm'), 'kein zweites Mal');
  t.tap('hand-out'); t.is('ok', /erst „Gespeichert“/);
  goTo(t, 'zahlen', 'Tom zahlt genau'); t.tap('addm', { v: 200 }); t.is('bad', /„Passend“/); SOLVE[t.title()](t); t.is('ok', /Passend/);
  goTo(t, 'zahlen', 'Lege das Rückgeld hin');
  t.tap('coin', { v: 200 }); t.is('info', /2,10 €/); t.tap('coin', { v: 200 }); t.tap('coin', { v: 50 }); t.is('bad', /0,40 € zu viel/);
  t.tap('clr'); [100, 100, 100, 100, 10].forEach((v) => t.tap('coin', { v })); t.is('ok', /4,10 €/, 'jede passende Mischung gilt');
});

test('Speichern klappt nicht: nochmal tippen, nicht neu eintippen, nichts vorher herausgeben', () => {
  const t = open(TEAM);
  goTo(t, 'panne', 'Die App speichert nicht');
  t.tap('done'); assert.match(t.text(), /NICHT gespeichert/); t.is('info', /Warenkorb ist noch da/);
  t.tap('hand-out'); t.is('bad', /noch nicht gespeichert/); t.tap('sale-new'); t.is('bad', /doppelt/); assert.match(t.text(), /NICHT gespeichert/);
  t.tap('done'); assert.match(t.text(), /✔ Gespeichert 4,10 €/); assert.ok(!t.find('done') && !t.find('sale-new')); t.tap('hand-out'); t.is('ok', /genau einmal/);
});

test('Sperren und übergeben: falsche Wege führen zurück', () => {
  const t = open(TEAM);
  goTo(t, 'wechsel', 'Du musst kurz weg');
  t.tap('operator'); t.tap('sign-in', { id: 'ben' }); t.is('bad', /nicht da/); t.tap('no'); t.tap('operator'); t.tap('lock'); t.is('ok', /Gesperrt/); assert.match(t.text(), /Kasse gesperrt/);
  goTo(t, 'wechsel', 'Ben übernimmt mittendrin');
  t.tap('operator'); t.tap('lock'); t.is('bad', /Ben steht/); t.tap('sign-in', { id: 'ben' }); t.tap('drop'); t.is('bad', /neu bestellen/);
  t.tap('no'); assert.match(t.text(), /Mia ⇄/); SOLVE[t.title()](t); t.is('ok', /Ben/); assert.match(t.text(), /Ben ⇄.*Saft/);
});

test('Keine Verbindung nach außen: kein Speicher, Netz, Timer oder Lauscher, keine IDs, jedes Fenster für sich', () => {
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/localStorage|sessionStorage|indexedDB|XMLHttp|fetch\(|setTimeout|setInterval|requestAnimation|addEventListener|SnackAuth|__kiosk|Math\.random|Date/.test(code));
  const a = open(TEAM), b = open(TEAM); a.tap('start'); let html = a.html();
  playAll(a, () => { html += a.html(); });
  assert.ok(!/\sid="/.test(html + b.html()), 'IDs könnten die echte Kasse dahinter treffen');
  assert.ok(!/undefined|NaN|null|\[object/.test(html + a.html()));
  assert.match(b.text(), /0 von 8/, 'das zweite Fenster fängt neu an');
  for (const action of new Set([...html.matchAll(/data-a="([\w-]+)"/g)].map((m) => m[1]))) assert.equal(typeof a.m.on[action], 'function', action);
});

// ---------- in der echten App
const PRODUCTS = [{ id: 'd', name: 'Duplo', price: 50, stock: 50, active: true }];
const inApp = (app) => player({ html: () => app.modal(), run: (tag, a) => app.tap(a, Object.fromEntries([...tag.matchAll(/ data-(\w+)="([^"]*)"/g)].filter((m) => m[1] !== 'a').map((m) => [m[1], m[2]]))) });
const store = (extra) => makeStorage({ [DATA]: JSON.stringify({ v: 1, pin: '2468', seed: 3, settings: {}, products: PRODUCTS, ...extra }) });

test('Vom Startbildschirm: ganz durchspielen schreibt nichts, danach neu öffnen und weiter zur Übungskasse', () => {
  const st = store(), app = boot(st), disk = st.getItem(DATA), writes = st.writes;
  app.tap('tutorial'); let t = inApp(app);
  assert.deepEqual(ids(t), ['start', 'geld', 'verkauf', 'zahlen', 'panne', 'ende'], 'ohne Anmeldung');
  t.tap('start'); assert.ok(playAll(t).includes('Zähle die Ware'), 'Zählen am Ende ist voreingestellt');
  assert.deepEqual([st.writes, st.getItem(DATA), st.getItem(CART)], [writes, disk, null]);
  t.tap('close'); assert.ok(!app.modalOpen());
  app.tap('tutorial'); t = inApp(app); assert.match(t.text(), /0 von 6/, 'neu geöffnet = von vorn');
  t.tap('start'); while (/Schritt \d von/.test(t.text())) t.tap('next');
  t.tap('practice'); assert.ok(!app.modalOpen()); assert.match(app.screen(), /ÜBUNG/);
  assert.deepEqual([st.writes, st.getItem(DATA)], [writes, disk]);
});

test('Mitten in einer echten Schicht mit offenem Warenkorb: Verkauf, Warenkorb und Speicher bleiben gleich', () => {
  const now = Date.now(), shift = { id: 's', acc: 1, start: now, sellers: 'Lena', startCash: 0, startExpected: 0, cash: [], crew: [['l', 'Lena', now]], ses: [], open: [['d', 50, 50, 1]] };
  for (const team of [false, true]) {
    const st = store(team ? { shift, team: { on: true, sec: {}, list: [] } } : { shift: { id: 's', start: now, sellers: 'Lena', startCash: 0, cash: [] } });
    const app = boot(st);
    if (!team) { app.tap('add', { id: 'd' }); app.tap('add', { id: 'd' }); }
    const before = [st.writes, st.getItem(DATA), st.getItem(CART), JSON.stringify(app.state()), app.screen(), app.cartHtml()];
    app.tap('help'); app.tap('tutorial'); const t = inApp(app);
    assert.equal(ids(t).includes('wechsel'), team, 'richtet sich nach der laufenden Schicht');
    t.tap('start'); playAll(t); assert.ok(!t.find('practice'), 'in der Schicht keine Übungskasse');
    t.tap('close'); assert.match(app.modal(), /Hilfe/, 'zurück in der Hilfe'); app.tap('close');
    assert.deepEqual([st.writes, st.getItem(DATA), st.getItem(CART), JSON.stringify(app.state()), app.screen(), app.cartHtml()], before);
    if (!team) { app.tap('pay'); app.tap('exact'); app.tap('done'); assert.equal(app.state().sales[0].tot, 100, 'der echte Verkauf geht normal weiter'); }
  }
});
