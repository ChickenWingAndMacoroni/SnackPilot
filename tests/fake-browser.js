// Kleine Browser-Attrappe für die Tests: lädt die echten Dateien logic.js, auth.js und app.js und tippt die echten Knöpfe.
// Kein Paket nötig. Kein Test – wird von *.test.js benutzt.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const script = (f) => new vm.Script(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), { filename: f });
const SCRIPTS = ['logic.js', 'auth.js', 'tutorial.js', 'app.js'].map(script);
const DATA = 'kiosk-data-v1', CART = 'kiosk-cart';

// Echte PBKDF2-Prüfung, nur mit wenig Runden, damit die Tests schnell bleiben (volle Runden: auth.test.js)
const fastCrypto = {
  getRandomValues: (a) => webcrypto.getRandomValues(a),
  subtle: {
    importKey: (...a) => webcrypto.subtle.importKey(...a),
    deriveBits: (p, k, n) => webcrypto.subtle.deriveBits({ ...p, iterations: 10 }, k, n)
  }
};

// Der Speicher überlebt ein „Neuladen“ (= boot() nochmal mit demselben Speicher).
function makeStorage(data) {
  const map = new Map(Object.entries(data || {}));
  const st = {
    full: false, failed: 0, dataWrites: 0, writes: 0,
    failData: 0, // n = nur das n-te Speichern des ganzen Stands ab jetzt schlägt fehl
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    removeItem: (k) => { map.delete(k); },
    setItem(k, v) {
      if (st.full || (k === DATA && st.failData > 0 && --st.failData === 0)) { st.failed++; const e = new Error('voll'); e.name = 'QuotaExceededError'; throw e; }
      st.writes++;
      if (k === DATA) st.dataWrites++;
      map.set(k, String(v));
    },
    dump: () => [...map.values()].join('\n')
  };
  return st;
}

// opts: crypto (null = Gerät ohne Web Crypto), clock ({ now }) = feste Uhr, die nur app.wait() weiterstellt
function boot(localStorage, opts = {}) {
  const listeners = {}, alerts = [], effects = [], timers = [], files = [];
  const makeEl = () => {
    const el = {
      className: '', innerHTML: '', textContent: '', disabled: false, style: {}, offsetHeight: 0, on: {}, parentNode: { removeChild() {} },
      addEventListener(type, fn) { el.on[type] = fn; }, click() {}, focus() {}, querySelector: () => null, querySelectorAll: () => []
    };
    el.contains = (t) => t.root === el;
    return el;
  };
  const fixed = {};
  ['#app', '#modal', '#toast', '#coach', '#file-image', '#file-backup'].forEach((s) => { fixed[s] = makeEl(); });
  fixed['#modal'].className = 'modal-wrap hidden';
  fixed['#toast'].className = 'toast hidden';
  fixed['#coach'].className = 'coach hidden';
  const cart = { '#cart-list': makeEl(), '#cart-total': makeEl(), '#pay-btn': makeEl() };
  const document = {
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector: (s) => fixed[s] || (cart[s] && fixed['#app'].innerHTML.includes('id="' + s.slice(1) + '"') ? cart[s] : null),
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: makeEl,
    body: { appendChild() {} }
  };
  const win = {
    document, localStorage, navigator: {}, location: { protocol: 'file:' },
    alert: (m) => alerts.push(m), addEventListener() {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: (fn) => { timers.push(fn); return 0; },
    crypto: 'crypto' in opts ? opts.crypto : fastCrypto,
    Blob: function (parts) { files.push(parts.join('')); },
    URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} },
    FileReader: function () { this.readAsText = (f) => { this.result = f.text; this.onload(); }; },
    SnackFX: { success: () => effects.push('success') }
  };
  win.window = win;
  win.self = win;
  vm.createContext(win);
  if (opts.clock) { win.__clock = opts.clock; vm.runInContext('Date.now = function () { return __clock.now; };', win); }
  SCRIPTS.forEach((s) => s.runInContext(win));

  const modalOpen = () => !/hidden/.test(fixed['#modal'].className);
  const find = (action, attrs) => {
    const root = modalOpen() ? fixed['#modal'] : fixed['#app'];
    const html = root.innerHTML + (modalOpen() ? '' : cart['#cart-list'].innerHTML);
    const want = Object.entries({ a: action, ...attrs }).map(([k, v]) => 'data-' + k + '="' + v + '"');
    return { root, want, tag: (html.match(/<[^>]+>/g) || []).find((t) => want.every((w) => t.includes(w))) };
  };
  const click = (root, tag) => {
    const target = { root, parentNode: null, className: '', getAttribute: (n) => (tag.match(new RegExp(' ' + n + '="([^"]*)"')) || [])[1] ?? null };
    listeners.click.forEach((fn) => fn({ target }));
  };
  const app = {
    alerts, effects, files, modalOpen,
    // Tippt nur auf Knöpfe, die gerade wirklich da und nicht gesperrt sind (Fenster offen → nur im Fenster).
    tap(action, attrs = {}) {
      const { root, want, tag } = find(action, attrs);
      assert.ok(tag, 'Knopf nicht gefunden: ' + want.join(' ') + (modalOpen() ? ' in ' + fixed['#modal'].innerHTML.slice(0, 200) : ''));
      assert.ok(!/\sdisabled/.test(tag) && !(action === 'pay' && cart['#pay-btn'].disabled), 'Knopf gesperrt: ' + action);
      click(root, tag);
    },
    has: (action, attrs = {}) => { const { tag } = find(action, attrs); return !!tag && !/\sdisabled/.test(tag); },
    // Knopf, den es auf dem Bildschirm gar nicht gibt (für Rechte-Tests)
    forge: (action, attrs = '') => click(fixed['#app'], '<button data-a="' + action + '" ' + attrs + '>'),
    // Textfeld im Fenster bzw. auf der Seite ausfüllen
    type(field, value) {
      const root = modalOpen() ? fixed['#modal'] : fixed['#app'];
      assert.ok(root.innerHTML.includes('data-bind="' + field + '"'), 'Feld fehlt: ' + field);
      listeners.input.forEach((fn) => fn({ target: { root, value, getAttribute: (n) => (n === 'data-bind' ? field : null) } }));
    },
    keys(digits) { for (const k of String(digits)) app.tap('k', { k }); app.tap('ok'); },
    // PIN eintippen und warten, bis die Prüfung fertig ist
    async pin(digits) { app.keys(digits); await app.idle(); },
    async idle() {
      do { await new Promise((r) => setTimeout(r, 2)); } while (/Moment …/.test(fixed['#modal'].innerHTML));
      await new Promise((r) => setTimeout(r, 2));
    },
    wait(ms) { opts.clock.now += ms; },
    timers: () => timers.forEach((fn) => fn()),
    load(input, text) { fixed[input].files = [{ text }]; fixed[input].on.change.call(fixed[input]); },
    screen: () => fixed['#app'].innerHTML,
    modal: () => fixed['#modal'].innerHTML,
    cartHtml: () => cart['#cart-list'].innerHTML,
    toast: fixed['#toast'],
    clearToast: () => { fixed['#toast'].className = 'toast hidden'; fixed['#toast'].textContent = ''; },
    // Kopie, damit Vergleiche nicht an den getrennten vm-Welten scheitern
    state: () => JSON.parse(JSON.stringify(win.__kiosk.state()))
  };
  return app;
}

module.exports = { DATA, CART, makeStorage, boot };
