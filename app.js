/*
 * SnackPilot – Kassen-App für den Schulkiosk
 * Läuft komplett offline im Browser des iPads. Alle Daten bleiben im iPad (localStorage).
 * Bewusst in einfachem JavaScript geschrieben, damit es auch auf älteren iPads (iOS 12+) flüssig läuft.
 */
(function () {
  'use strict';

  var L = window.SnackLogic; // Rechen-Logik aus logic.js (mit Tests)
  var AUTH = window.SnackAuth || { available: function () { return false; } }; // PIN-Prüfung aus auth.js
  // Effekte aus fx.js – laufen abgeschirmt: Fehlt fx.js oder geht ein Effekt kaputt, verkauft die Kasse ganz normal weiter
  function fx(name, a, b) { try { var F = window.SnackFX; return F && F[name] ? F[name](a, b) : undefined; } catch (e) { return undefined; } }
  var DATA_KEY = 'kiosk-data-v1';
  var CART_KEY = 'kiosk-cart';
  var AUTO_LOCK_MS = 2 * 60 * 1000;
  var SELLER_LOCK_MS = 2 * 60 * 1000; // nach 5 falschen Verkäufer-PINs
  var START_PIN = '1234';
  var WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  var WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  var IMG_PREFIX = 'kiosk-img-';
  var DENOMS = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
  var COLORS = ['#1f6f5c', '#8a4b2a', '#b03a48', '#3f5fa8', '#7a4ea0', '#c27c0e', '#2a7f8a', '#5b6b2a'];
  var SEED_VERSION = 3;
  // Mitgelieferte Produkte mit Foto (Fotos: Open Food Facts, CC BY-SA). Preise = Vorschlag, im Admin änderbar.
  var CATALOG = [
    { name: 'Duplo', price: 50, pic: 'images/duplo.jpg', color: '#8a4b2a' },
    { name: 'Kinder Riegel', price: 50, pic: 'images/kinder-riegel.jpg', color: '#3f5fa8' },
    { name: 'Kinder Bueno', price: 100, pic: 'images/kinder-bueno.jpg', color: '#b03a48' },
    { name: 'Hanuta', price: 60, pic: 'images/hanuta.jpg', color: '#c27c0e' },
    { name: 'Zuckerwaffeln', price: 50, pic: 'images/zuckerwaffeln.jpg', color: '#c27c0e' },
    { name: 'ja! Schoko-Drink', price: 100, pic: 'images/ja-schoko-drink.jpg', color: '#5b6b2a' },
    { name: 'Aqua Mia Classic', price: 50, pic: 'images/aqua-mia-classic.jpg', color: '#2a7f8a' },
    { name: 'Aqua Mia Medium', price: 50, pic: 'images/aqua-mia-medium.jpg', color: '#2a7f8a' },
    { name: 'Aqua Mia Still', price: 50, pic: 'images/aqua-mia-still.jpg', color: '#2a7f8a' }
  ];
  function fromCatalog(c) {
    return { id: uid(), name: c.name, price: c.price, stock: 0, active: true, color: c.color, pic: c.pic };
  }

  // ------------------------------------------------------------------ Hilfsfunktionen
  function $(sel) { return document.querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function eur(c) {
    var neg = c < 0; c = Math.abs(Math.round(c));
    var s = Math.floor(c / 100) + ',' + ('0' + (c % 100)).slice(-2) + ' €';
    return neg ? '−' + s : s;
  }
  function signedEur(c) { return (c > 0 ? '+' : '') + eur(c); }
  function moneyStr(c) { return Math.floor(c / 100) + ',' + ('0' + (c % 100)).slice(-2); }
  function parseMoney(str) {
    if (!str) return 0;
    var p = String(str).split(',');
    var e = parseInt(p[0] || '0', 10) || 0;
    var ct = p.length > 1 ? parseInt(((p[1] || '') + '00').slice(0, 2), 10) : 0;
    return e * 100 + ct;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function pad(n) { return ('0' + n).slice(-2); }
  var dayKey = L.dayKey;
  function fmtDate(t) { var d = new Date(t); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); }
  function fmtTime(t) { var d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDT(t) { return fmtDate(t) + ' ' + fmtTime(t); }
  function initials(name) {
    var w = String(name || '?').trim().split(/\s+/);
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // ------------------------------------------------------------------ Speicher
  var state;
  var imgCache = {};

  function defaultState() {
    return {
      v: 1,
      pin: START_PIN,     // nur bis zur ersten eigenen PIN, danach gibt es nur noch adminCred (Prüfwert)
      settings: {
        requireStockCount: true, openCount: true, showDiffToSellers: false, lowStock: 5, coverDays: 5, fx: 'auto',
        breaks: [{ name: '1. Pause', from: '09:30', to: '09:50' }, { name: '2. Pause', from: '11:20', to: '11:40' }]
      },
      seed: SEED_VERSION,
      products: CATALOG.map(fromCatalog),
      shift: null,
      shifts: [],
      sales: [],
      moves: [],
      cancels: [],        // abgebrochene Warenkörbe
      cashExpected: null,
      sec: { fails: 0, until: 0, log: [] }, // PIN-Sperre
      lastBackup: null,
      lastSnap: null,
      setup: {},          // „Erste Schritte“
      team: { on: false, list: [], sec: {} } // Verkäufer: list = [{ id, name, active, cred }], sec = PIN-Sperre pro Verkäufer
    };
  }

  var blank = null; // Startzustand beim allerersten Öffnen, solange noch nichts gespeichert ist
  function load() {
    var raw = null;
    try {
      raw = localStorage.getItem(DATA_KEY) || blank;
      state = raw ? JSON.parse(raw) : defaultState();
    } catch (e) {
      state = defaultState();
    }
    normalize();
    if (!raw) blank = JSON.stringify(state);
  }
  function normalize() {
    var d = defaultState();
    var oldSeed = state.seed || 1;
    for (var k in d) if (!(k in state) && !(k === 'pin' && state.adminCred)) state[k] = d[k];
    if (state.adminCred) delete state.pin; // kann nach einem Ausflug in eine ältere Version wieder da sein – gilt nicht mehr
    for (var s in d.settings) if (!(s in state.settings)) state.settings[s] = d.settings[s];
    // Alte Start-Produkte (ohne Fotos) ersetzen, solange noch nie verkauft wurde
    if (oldSeed < SEED_VERSION) {
      if (!state.sales.length && !state.shifts.length && !state.shift) state.products = d.products;
      state.seed = SEED_VERSION;
    }
  }

  var saveFailedShown = false;
  function save() {
    if (ui.practice) return true; // Übungsmodus: nichts speichern
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(state));
      saveFailedShown = false;
      return true;
    } catch (e) {
      if (!saveFailedShown) {
        saveFailedShown = true;
        alert('ACHTUNG: Speicher ist voll – Daten konnten nicht gespeichert werden!\nBitte Herrn Putz holen: Admin → Einstellungen → Backup machen und alte Verkäufe löschen.');
      }
      return false;
    }
  }

  // Wichtige Änderung: ganz oder gar nicht. Klappt das Speichern nicht, gilt wieder der zuletzt gespeicherte Stand,
  // und nochmal versuchen kann nichts doppelt eintragen. Achtung: change() muss Produkte, Schichten usw. frisch nachschlagen
  // (per ID), weil nach einem Fehler neue Objekte in state liegen.
  function commit(change, failMsg) {
    change();
    if (save()) return true;
    var sec = state.sec, teamSec = state.team.sec;
    load();
    state.sec = sec; state.team.sec = teamSec; // falsche PIN-Versuche zählen trotzdem weiter
    if (failMsg !== '') toast(failMsg || 'NICHT gespeichert – es wurde nichts geändert. Bitte nochmal versuchen.', 'bad');
    return false;
  }

  function getImg(id) {
    if (id in imgCache) return imgCache[id];
    var v = null;
    try { v = localStorage.getItem(IMG_PREFIX + id); } catch (e) { /* ignore */ }
    imgCache[id] = v;
    return v;
  }
  function setImg(id, data) {
    try {
      if (data) localStorage.setItem(IMG_PREFIX + id, data);
      else localStorage.removeItem(IMG_PREFIX + id);
      imgCache[id] = data || null;
      return true;
    } catch (e) {
      alert('Bild konnte nicht gespeichert werden (Speicher voll).');
      return false;
    }
  }

  function product(id) {
    for (var i = 0; i < state.products.length; i++) if (state.products[i].id === id) return state.products[i];
    return null;
  }
  function pName(id) { var p = product(id); return p ? p.name : '(gelöscht)'; }
  function sellable() { return state.products.filter(function (p) { return p.active && !p.deleted; }); }
  function listed() { return state.products.filter(function (p) { return !p.deleted; }); }

  function picSrc(p) { return getImg(p.id) || p.pic || null; }
  function picHtml(p) {
    var img = picSrc(p);
    if (img) return '<img src="' + img + '" alt="">';
    return '<div class="ph" style="background:' + esc(p.color || COLORS[0]) + '">' + esc(initials(p.name)) + '</div>';
  }

  // m.s = Schicht, m.o = wer: 'a' = Herr Putz (Admin), Zahl = Anmeldung in dieser Schicht (shift.ses)
  function logMove(m) {
    m.t = Date.now();
    if (m.s == null && state.shift) m.s = state.shift.id;
    state.moves.push(m);
    if (state.moves.length > 3000) state.moves.splice(0, state.moves.length - 3000);
  }
  function adminMove(m) { m.o = 'a'; logMove(m); }

  // ------------------------------------------------------------------ Schicht-Rechnungen
  function shiftSummary(sh) { return L.shiftSummary(sh, state.sales); }
  function priceOf(pid) { var p = product(pid); return p ? p.price : 0; }
  function hasData() { return state.sales.length > 0 || state.shifts.length > 0; }
  function backupIsDue() { return L.backupDue(state.lastBackup, Date.now(), hasData()); }
  function shiftById(id) {
    if (state.shift && state.shift.id === id) return state.shift;
    for (var i = state.shifts.length - 1; i >= 0; i--) if (state.shifts[i].id === id) return state.shifts[i];
    return null;
  }

  // ------------------------------------------------------------------ Team: wer bedient gerade die Kasse?
  // Schicht mit Anmeldung: shift.acc = 1, shift.crew = [[Profil, Name, Zeit]], shift.ses = [{ p: Profil, n: Name, a: von, b: bis, w: Grund }]
  // Namen stehen als Kopie drin, damit alte Berichte beim Umbenennen gleich bleiben.
  function teamOn() { return state.team.on && !ui.practice; }
  function accShift() { return !!(state.shift && state.shift.acc); }
  function locked() { return accShift() && ui.op == null; }
  function profile(id) {
    for (var i = 0; i < state.team.list.length; i++) if (state.team.list[i].id === id) return state.team.list[i];
    return null;
  }
  function readyTeam() { return state.team.list.filter(function (p) { return p.active && p.cred; }); }
  function pinIsDefault() { return !state.adminCred && state.pin === START_PIN; }
  function openSession() {
    var s = state.shift.ses, last = s[s.length - 1];
    return last && !last.b ? last : null;
  }
  function endSession(why) { var e = openSession(); if (e) { e.b = Date.now(); e.w = why; } }

  // ------------------------------------------------------------------ UI-Zustand
  var ui = {
    view: 'sell',          // sell | start | end | admin | ended
    adminTab: 'overview',
    cart: {},              // productId -> Menge
    cartOrder: [],
    flow: null,            // Daten für Schicht starten/beenden/Kontrolle
    modals: [],
    practice: null,        // Übungsmodus: { real, sold, finished, done }
    statRange: '30',
    statTable: {},
    pinAlert: null,
    updateReady: false,
    op: null,              // aktive Anmeldung (Nummer in shift.ses) – wird nie gespeichert, nach dem Neuladen gilt: neu anmelden
    cartOp: null,          // zu welcher Anmeldung der offene Warenkorb gehört
    shiftFilter: 'all',
    shiftShown: 20
  };

  // ------------------------------------------------------------------ Toast
  var toastTimer, toastFlip = false;
  function toast(msg, kind) {
    var t = $('#toast');
    toastFlip = !toastFlip;
    t.className = 'toast ' + (kind || '') + (toastFlip ? ' pop' : ' pop2');
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, 2200);
  }

  // ------------------------------------------------------------------ Modals (Stapel)
  var modalEnter = false; // Einblend-Effekt nur beim Öffnen, nicht bei jedem Tippen im Fenster
  function openModal(m) { ui.modals.push(m); modalEnter = true; renderModal(); }
  function closeModal() { ui.modals.pop(); renderModal(); }
  function topModal() { return ui.modals[ui.modals.length - 1]; }
  function renderModal() {
    var wrap = $('#modal');
    var m = topModal();
    if (!m) { wrap.className = 'modal-wrap hidden'; wrap.innerHTML = ''; coachUpdate(); return; }
    if (/hidden/.test(wrap.className)) wrap.className = 'modal-wrap show';
    wrap.innerHTML = '<div class="modal' + (m.wide ? ' wide' : '') + (modalEnter ? ' enter' : '') + '">' + m.render() + '</div>';
    modalEnter = false;
    if (m.focus) { var f = wrap.querySelector(m.focus); if (f) f.focus(); }
    coachUpdate();
  }

  // Ziffernblock
  function numpad(opts) {
    // opts: title, money (bool), value (Zahl), required (bool), onOk(value)
    // required = es muss wirklich etwas eingetippt werden (auch 0) – „nicht gezählt“ ist nicht dasselbe wie 0
    var buf = opts.value || (opts.required && opts.value === 0) ? (opts.money ? moneyStr(opts.value) : String(opts.value)) : '';
    var fresh = true; // erste Taste ersetzt den alten Wert
    var m = {
      render: function () {
        var shown = buf === '' ? (opts.required ? '–' : '0') : buf;
        return '<h2>' + esc(opts.title) + '</h2>' +
          (opts.hint ? '<p class="muted" style="margin-top:-6px">' + esc(opts.hint) + '</p>' : '') +
          '<div class="np-display">' + esc(shown) + (opts.money ? ' €' : '') + '</div>' +
          '<div class="np">' +
          ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return '<button data-a="k" data-k="' + k + '">' + k + '</button>'; }).join('') +
          (opts.money ? '<button data-a="k" data-k=",">,</button>' : '<button data-a="clr">C</button>') +
          '<button data-a="k" data-k="0">0</button>' +
          '<button data-a="del">⌫</button>' +
          '</div>' +
          '<div class="btn-row" style="margin-top:12px">' +
          '<button class="btn" data-a="cancel" style="flex:1">Abbrechen</button>' +
          '<button class="btn ok" data-a="ok" style="flex:2">OK</button></div>';
      },
      on: {
        k: function (el) {
          var k = el.getAttribute('data-k');
          if (fresh) { buf = ''; fresh = false; }
          if (k === ',') { if (buf.indexOf(',') >= 0) return; if (buf === '') buf = '0'; }
          else if (opts.money && buf.indexOf(',') >= 0 && buf.split(',')[1].length >= 2) return;
          if (buf.replace(',', '').length >= 7) return;
          if (buf === '0' && k !== ',') buf = '';
          buf += k; renderModal();
        },
        del: function () { fresh = false; buf = buf.slice(0, -1); renderModal(); },
        clr: function () { fresh = false; buf = ''; renderModal(); },
        cancel: function () { closeModal(); },
        ok: function () {
          if (opts.required && buf === '') { toast('Bitte die Zahl eintippen – wenn nichts da ist: 0', 'bad'); return; }
          var v = opts.money ? parseMoney(buf) : (parseInt(buf || '0', 10) || 0);
          closeModal();
          opts.onOk(v);
        }
      }
    };
    openModal(m);
  }

  function confirmBox(title, text, okLabel, onOk, danger) {
    openModal({
      render: function () {
        return '<h2>' + esc(title) + '</h2><p>' + text + '</p>' +
          '<div class="btn-row"><button class="btn" data-a="no" style="flex:1">Abbrechen</button>' +
          '<button class="btn ' + (danger ? 'bad' : 'primary') + '" data-a="yes" style="flex:1">' + esc(okLabel) + '</button></div>';
      },
      on: {
        no: function () { closeModal(); },
        yes: function () { closeModal(); onOk(); }
      }
    });
  }

  function infoBox(title, html) {
    openModal({
      wide: true,
      render: function () {
        return '<h2>' + esc(title) + '</h2>' + html +
          '<div style="margin-top:14px"><button class="btn primary block" data-a="close">Schließen</button></div>';
      },
      on: { close: function () { closeModal(); } }
    });
  }

  // ------------------------------------------------------------------ Haupt-Rendering
  function render() {
    var app = $('#app');
    fx('init', state.settings.fx); // macht nur etwas, wenn sich die Einstellung geändert hat
    var sc = app.querySelector('.page, .grid-scroll'), tb = app.querySelector('.tabs');
    var keep = { top: sc ? sc.scrollTop : 0, left: tb ? tb.scrollLeft : 0 };
    if (ui.view === 'admin') app.innerHTML = renderAdmin();
    else if (ui.view === 'check') app.innerHTML = renderCheck();
    else if (ui.view === 'start') app.innerHTML = renderStart();
    else if (ui.view === 'end') app.innerHTML = renderEnd();
    else if (ui.view === 'ended') app.innerHTML = renderEnded();
    else if (!state.shift) app.innerHTML = renderNoShift();
    else if (locked()) app.innerHTML = renderLock();
    else { app.innerHTML = renderSell(); updateCart(); }
    if (ui.view === 'admin' && ui.adminTab === 'settings') fillSnapList();
    afterRender(app, keep);
    coachUpdate();
  }

  // Neuer Bildschirm → einblenden. Gleicher Bildschirm (z. B. nach einem Verkauf) → nichts bewegt sich,
  // und die Scroll-Position bleibt, wo sie war.
  var lastScreen = null, lastCharts = null;
  function afterRender(app, keep) {
    var key = [ui.view, ui.view === 'admin' ? ui.adminTab : '', state.shift ? (locked() ? 'lock' : 'open') : '', ui.flow && ui.flow.step || '', ui.practice ? 'p' : ''].join('|');
    var charts = key + '|' + ui.statRange;
    var main = app.querySelector('.page, .sell'), sc = app.querySelector('.page, .grid-scroll');
    if (key !== lastScreen) { if (main) main.className += ' enter' + (fx('level') === 'full' ? ' enter-full' : ''); }
    else {
      if (sc && keep.top) sc.scrollTop = keep.top;
      if (charts !== lastCharts && main) main.className += ' grow';
    }
    lastScreen = key; lastCharts = charts;
    var tb = app.querySelector('.tabs'), on = tb && tb.querySelector('.on');
    if (tb) {
      if (keep.left) tb.scrollLeft = keep.left;
      if (on && tb.scrollWidth > tb.clientWidth) { // aktiven Tab sichtbar halten (Handy)
        var l = on.offsetLeft, r = l + on.offsetWidth;
        if (l < tb.scrollLeft) tb.scrollLeft = l - 16;
        else if (r > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = r - tb.clientWidth + 16;
      }
    }
    fx('indicators', app);
  }

  function topBar(info, buttons, live) {
    if (ui.practice) {
      info = '<span class="practice-flag">🎓 ÜBUNG – nichts wird gespeichert</span>';
      buttons = '<button class="btn light small" data-a="practice-stop">✕ Übung beenden</button>';
      live = false;
    }
    return '<div class="top"><h1>⚡ <span class="logo">SnackPilot</span></h1>' + (live ? '<span class="live-dot"></span>' : '') +
      '<div class="info">' + info + '</div>' + buttons + '</div>';
  }
  function helpBtn() { return '<button class="btn light small" data-a="help">❓<span class="lbl"> Hilfe</span></button>'; }

  function tutorialBtn() {
    if (!window.SnackTutorial || ui.practice) return '';
    return '<button class="btn tutorial-launch" data-a="tutorial">' +
      '<span class="tutorial-icon" aria-hidden="true">▶</span><span><b>Deine erste Schicht</b>' +
      '<small>Anleitung zum Mitmachen</small></span><span aria-hidden="true">›</span></button>';
  }

  function showTutorial() {
    if (!window.SnackTutorial || ui.practice) return;
    var team = state.shift ? accShift() : teamOn();
    openModal(window.SnackTutorial({
      team: team, openCount: team && state.settings.openCount,
      closeCount: team || state.settings.requireStockCount,
      redraw: renderModal, close: closeModal,
      practice: !state.shift && !ui.cartOrder.length && sellable().length ? startPractice : null
    }));
  }

  // ---------- Keine Schicht offen
  function renderNoShift() {
    var last = state.shifts[state.shifts.length - 1];
    return topBar('Keine Schicht offen', helpBtn() + '<button class="btn light small" data-a="admin">🔒 Admin</button>') +
      '<div class="page"><div class="center-box card hero" style="text-align:center">' +
      '<div class="chip"><span class="live-dot"></span>Kasse geschlossen</div>' +
      '<h2><span class="rw">Willkommen</span> <span class="rw">am</span> <span class="rw"><span class="glow-word">Kiosk</span></span><span class="rw">!</span> <span class="rw">👋</span></h2>' +
      '<p class="muted">Bevor verkauft wird, muss eine Schicht gestartet werden.<br>Dabei wird das Geld in der Kasse gezählt.</p>' +
      '<button class="btn primary big block" data-a="start-shift">▶ Schicht starten</button>' +
        tutorialBtn() +
      '<div class="btn-row two" style="margin-top:10px">' +
      '<button class="btn light" data-a="practice">🎓 Üben<span class="lbl"> (ohne Speichern)</span></button>' +
      '<button class="btn light" data-a="shopping">🛒 Einkaufsliste</button></div>' +
      (last ? '<p class="muted" style="margin-top:16px">Letzte Schicht: ' + fmtDT(last.end) + '</p>' : '') +
      (backupIsDue() ? '<p class="note-warn">💾 Wöchentliches Backup fällig – Herr Putz: Admin → Backup speichern</p>' : '') +
      (ui.updateReady ? '<p style="margin:14px 0 0"><button class="btn small" data-a="reload-app">🔄 Neue Version laden</button></p>' : '') +
      '</div><p class="footer-links"><button class="linkbtn" data-a="help">❓ Hilfe</button> · ' +
      '<button class="linkbtn" data-a="privacy">🔒 Datenschutz</button></p></div>';
  }

  // ---------- Verkauf
  function renderSell() {
    var sh = state.shift;
    var prods = sellable();
    var low = state.settings.lowStock;
    var tiles = prods.map(function (p) {
      var cls = p.stock <= 0 ? 'out' : (p.stock <= low ? 'low' : '');
      // Mit Anmeldung wird am Ende „blind“ gezählt – deshalb stehen hier keine Stückzahlen
      var left = p.stock <= 0 ? 'Leer' : !sh.acc ? 'Lager: ' + p.stock : cls ? 'Wenig da' : '&nbsp;';
      return '<div class="tile' + (p.stock <= 0 ? ' empty' : '') + '" data-a="add" data-id="' + p.id + '" id="t-' + p.id + '">' +
        '<div class="pic">' + picHtml(p) + '</div>' +
        '<div class="name">' + esc(p.name) + '</div>' +
        '<div class="price">' + eur(p.price) + '</div>' +
        '<div class="stock ' + cls + '">' + left + '</div>' +
        '<div class="badge hidden"></div></div>';
    }).join('');
    if (!prods.length) tiles = '<div class="card">Noch keine Produkte. Herr Putz kann sie im Admin-Bereich anlegen.</div>';
    var op = sh.acc ? sh.ses[ui.op] : null;
    return topBar(op ? '<button class="btn small op-btn" data-a="operator" aria-label="An der Kasse: ' + esc(op.n) + '. Wechseln oder sperren"><span class="lbl">👤 </span><b>' + esc(op.n) + '</b> ⇄</button>'
      : '👤 ' + esc(sh.sellers) + ' · seit ' + fmtTime(sh.start),
      helpBtn() + '<button class="btn light small" data-a="end-shift">⏹ ' + (op ? '<span class="lbl">Schicht beenden</span><span class="short">Ende</span>' : 'Schicht beenden') + '</button>' +
      '<button class="btn light small" data-a="admin">🔒 Admin</button>', !op) +
      '<div class="sell"><div class="grid-scroll"><div class="grid">' + tiles + '</div></div>' +
      '<div class="cart"><div class="cart-head"><span>Warenkorb</span>' +
      '<button class="btn small" data-a="cart-clear" id="cart-clear">Leeren</button></div>' +
      '<div class="cart-list" id="cart-list"></div>' +
      '<div class="cart-foot"><div class="total"><span>Summe</span><b id="cart-total">0,00 €</b></div>' +
      '<button class="btn ok big block" data-a="pay" id="pay-btn">💶 Bezahlen</button></div></div></div>';
  }

  function cartTotal() {
    var t = 0;
    ui.cartOrder.forEach(function (id) { var p = product(id); if (p) t += p.price * ui.cart[id]; });
    return t;
  }

  function cartRow(p, fresh) {
    var id = esc(p.id), q = ui.cart[p.id];
    return '<div id="cart-row-' + id + '" class="row' + (fresh ? ' row-in' : '') + '"><div class="n">' + esc(p.name) + '<small>' + eur(p.price) + '</small></div>' +
      '<div class="qty"><button data-a="dec" data-id="' + id + '">−</button>' +
      '<div class="num" data-a="setqty" data-id="' + id + '">' + q + '</div>' +
      '<button data-a="inc" data-id="' + id + '">+</button></div>' +
      '<div class="lt">' + eur(p.price * q) + '</div></div>';
  }

  function updateBadge(id) {
    var tile = document.getElementById('t-' + id);
    if (!tile) return;
    var q = ui.cart[id] || 0, badge = tile.lastChild;
    badge.textContent = q || '';
    badge.className = q ? 'badge' : 'badge hidden';
    tile.classList.toggle('in-cart', !!q);
  }

  // Beim Tippen nur die betroffene Zeile anfassen. So bleiben die anderen Knöpfe und die Scrollposition erhalten.
  function updateCart(changed) {
    var list = $('#cart-list');
    if (!list) return;
    if (!ui.cartOrder.length) {
      list.innerHTML = '<div class="cart-empty">Tippe auf ein Produkt,<br>um es hinzuzufügen.</div>';
    } else if (!changed || !list.firstElementChild) {
      list.innerHTML = ui.cartOrder.map(function (id) {
        var p = product(id);
        return p ? cartRow(p, false) : '';
      }).join('');
    } else {
      var row = document.getElementById('cart-row-' + changed.id), q = ui.cart[changed.id];
      if (!q) {
        if (row) list.removeChild(row);
      } else if (!row) {
        if (ui.cartOrder.length === 1) list.innerHTML = '';
        list.insertAdjacentHTML('beforeend', cartRow(changed, true));
      } else {
        var num = row.querySelector('.num');
        row.classList.remove('row-in');
        num.textContent = q;
        row.querySelector('.lt').textContent = eur(changed.price * q);
        fx('replay', num, 'bump');
      }
    }
    if (changed) updateBadge(changed.id);
    else ui.cartOrder.forEach(updateBadge);
    var tot = $('#cart-total'), txt = eur(cartTotal());
    if (tot.textContent !== txt) { tot.textContent = txt; fx('replay', tot, 'roll'); }
    $('#pay-btn').disabled = !ui.cartOrder.length;
    persistCart();
    coachUpdate();
  }

  // Offenen Warenkorb merken: Wird die App mitten im Verkauf neu geladen, sieht Herr Putz das im Bericht.
  function persistCart() {
    if (ui.practice || !state.shift) return;
    if (lostCart) { checkLostCart(); if (lostCart) return; } // alter Warenkorb ist noch nicht im Bericht – nicht überschreiben
    try {
      if (ui.cartOrder.length) localStorage.setItem(CART_KEY, JSON.stringify({ s: state.shift.id, c: ui.cart, o: ui.cartOrder, k: accShift() ? ui.cartOp : undefined }));
      else localStorage.removeItem(CART_KEY);
    } catch (e) { /* egal */ }
  }
  function cartValue(cart, order) {
    var amt = 0, n = 0, items = [];
    order.forEach(function (id) { var p = product(id), q = cart[id] || 0; if (p && q) { amt += p.price * q; n += q; items.push([id, q, p.price]); } });
    return { amt: amt, n: n, items: items };
  }
  // v = { amt, n, items }, op = Anmeldung, zu der der Warenkorb gehört.
  // by = nur wenn jemand anderes ihn leert: dessen Anmeldung oder 'a' (Herr Putz)
  function cancelEntry(type, v, op, by) {
    var c = { t: Date.now(), s: state.shift.id, type: type, amt: v.amt, n: v.n, i: v.items };
    if (op != null) c.o = op;
    if (by != null) { c.h = 1; c.by = by; }
    return c;
  }
  // false = konnte nicht gespeichert werden, dann darf der Warenkorb auch nicht geändert werden.
  function logCancel(type, v, op, by) {
    if (!state.shift || !v.n) return true;
    state.cancels.push(cancelEntry(type, v, op, by));
    if (!save()) {
      state.cancels.pop();
      toast('NICHT gespeichert – der Warenkorb bleibt, wie er war. Bitte nochmal versuchen.', 'bad');
      return false;
    }
    trimCancels();
    return true;
  }
  function trimCancels() { if (state.cancels.length > 3000) state.cancels.splice(0, state.cancels.length - 3000); }
  var lostCart = false; // true = Warenkorb von vor dem Neuladen wartet noch darauf, in den Bericht zu kommen
  function checkLostCart() {
    var raw = null, c = null;
    lostCart = false;
    try { raw = localStorage.getItem(CART_KEY); } catch (e) { /* egal */ }
    if (!raw) return;
    try { c = JSON.parse(raw); } catch (e) { /* kaputt → weg damit */ }
    if (c && state.shift && c.s === state.shift.id && c.o) {
      var v = cartValue(c.c || {}, c.o);
      if (!logCancel('reload', v, c.k)) { lostCart = true; return; }
      if (v.n) toast('Der offene Warenkorb wurde beim Neuladen verworfen.');
    }
    try { localStorage.removeItem(CART_KEY); } catch (e) { /* egal */ }
  }

  function setQty(id, q) {
    var p = product(id);
    if (!p) return;
    if (q < 0) q = 0;
    var old = ui.cart[id] || 0;
    if (q < old && !logCancel('remove', { amt: (old - q) * p.price, n: old - q, items: [[id, old - q, p.price]] }, ui.op)) return;
    if (!ui.cartOrder.length) ui.cartOp = ui.op;
    if (q > 0 && q > p.stock && !accShift()) toast('Achtung: Laut Lager nur noch ' + p.stock + '× ' + p.name, 'bad');
    if (q === 0) {
      delete ui.cart[id];
      ui.cartOrder = ui.cartOrder.filter(function (x) { return x !== id; });
    } else {
      if (!ui.cart[id]) ui.cartOrder.push(id);
      ui.cart[id] = q;
    }
    updateCart(p);
  }

  function clearCart() {
    ui.cart = {};
    ui.cartOrder.forEach(updateBadge);
    ui.cartOrder = [];
    updateCart();
  }

  // ---------- Bezahlen
  function openPay() {
    var total = cartTotal();
    if (!total && !ui.cartOrder.length) return;
    var given = 0, buf = '';
    var m = {
      wide: true,
      render: function () {
        m.pay = { total: total, given: given };
        var diff = given - total;
        var box = given === 0
          ? '<div class="change">Wie viel Geld hat der Kunde gegeben?</div>'
          : (diff >= 0
            ? '<div class="change ok">Rückgeld<span class="big">' + eur(diff) + '</span></div>'
            : '<div class="change bad">Es fehlen noch<span class="big">' + eur(-diff) + '</span></div>');
        var quick = [[50, '0,50'], [100, '1 €'], [200, '2 €'], [500, '5 €'], [1000, '10 €'], [2000, '20 €'], [5000, '50 €']];
        return '<h2>Bezahlen</h2>' +
          '<div class="pay-cols"><div>' +
          '<div class="pay-line"><span>Summe</span><b>' + eur(total) + '</b></div>' +
          '<div class="pay-line"><span>Gegeben</span><b>' + eur(given) + '</b></div>' + box +
          '<div class="quick">' +
          '<button class="exact" data-a="exact">Passend</button>' +
          quick.map(function (q) { return '<button data-a="addm" data-v="' + q[0] + '">+' + q[1] + '</button>'; }).join('') +
          '</div></div><div>' +
          '<div class="np">' +
          ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return '<button data-a="k" data-k="' + k + '">' + k + '</button>'; }).join('') +
          '<button data-a="k" data-k=",">,</button><button data-a="k" data-k="0">0</button><button data-a="clr">C</button>' +
          '</div></div></div>' +
          '<div class="btn-row" style="margin-top:14px">' +
          '<button class="btn big" data-a="cancel" style="flex:1">Zurück</button>' +
          '<button class="btn ok big" data-a="done" style="flex:2"' + (diff < 0 ? ' disabled' : '') + '>✔ Verkauf abschließen</button></div>';
      },
      on: {
        exact: function () { given = total; buf = ''; renderModal(); },
        addm: function (el) { given += parseInt(el.getAttribute('data-v'), 10); buf = ''; renderModal(); },
        k: function (el) {
          var k = el.getAttribute('data-k');
          if (k === ',') { if (buf.indexOf(',') >= 0) return; if (buf === '') buf = '0'; }
          else if (buf.indexOf(',') >= 0 && buf.split(',')[1].length >= 2) return;
          if (buf.replace(',', '').length >= 6) return;
          if (buf === '0' && k !== ',') buf = '';
          buf += k; given = parseMoney(buf); renderModal();
        },
        clr: function () { buf = ''; given = 0; renderModal(); },
        cancel: function () { closeModal(); },
        done: function () {
          if (given < total) return;
          completeSale(total, given); // schließt das Fenster nur, wenn der Verkauf gespeichert ist
        }
      }
    };
    openModal(m);
  }

  // Schlägt das Speichern fehl, wird alles zurückgedreht: Warenkorb und Bezahlen-Fenster bleiben offen, nochmal tippen genügt.
  function completeSale(total, given) {
    var undo = [];
    var items = ui.cartOrder.map(function (id) {
      var p = product(id);
      undo.push({ p: p, stock: p.stock });
      p.stock -= ui.cart[id];
      var it = [id, ui.cart[id], p.price];
      if (p.cost != null) it.push(p.cost); // Einkaufspreis merken (für Gewinn)
      return it;
    });
    var sale = { id: uid(), t: Date.now(), s: state.shift.id, i: items, tot: total, giv: given };
    if (accShift()) sale.o = ui.op;
    state.sales.push(sale);
    if (!save()) {
      state.sales.pop();
      undo.forEach(function (u) { u.p.stock = u.stock; });
      toast('Verkauf NICHT gespeichert! Bitte nochmal tippen oder Herrn Putz holen.', 'bad');
      return;
    }
    closeModal();
    if (ui.practice) ui.practice.sold++;
    var change = given - total;
    ui.cart = {}; ui.cartOrder = [];
    render();
    toast('✔ Gespeichert' + (change > 0 ? ' – Rückgeld ' + eur(change) : ''), 'ok');
    fx('success');
  }

  // ---------- Geld zählen (für Start & Ende)
  function cashFromCounts(counts) {
    var t = 0;
    DENOMS.forEach(function (d) { t += d * (counts[d] || 0); });
    return t;
  }
  function denomLabel(d) { return d >= 100 ? (d / 100) + ' €' : d + ' ct'; }
  function renderCounter(counts) {
    return '<div class="denoms">' + DENOMS.map(function (d) {
      var c = counts[d] || 0;
      return '<div class="denom"><div class="d">' + denomLabel(d) + '</div>' +
        '<button class="numbox" style="text-align:center" data-a="count" data-d="' + d + '">' + c + '×</button>' +
        '<div class="s">= ' + eur(c * d) + '</div></div>';
    }).join('') + '</div>' +
      '<div class="pay-line" style="margin-top:14px"><span>Gesamt in der Kasse</span><b>' + eur(cashFromCounts(counts)) + '</b></div>';
  }

  // ---------- Schicht starten
  function renderStart() {
    var f = ui.flow;
    if (f.team) return renderTeamStart();
    return topBar('Schicht starten', '<button class="btn light small" data-a="flow-cancel">Abbrechen</button>') +
      '<div class="page"><div class="card"><h2>1. Wer verkauft?</h2>' +
      '<div class="field"><label>Namen (z. B. „Lena, Tim“)</label>' +
      '<input type="text" id="sellers" data-bind="sellers" value="' + esc(f.sellers) + '" autocomplete="off" placeholder="Namen eintragen"></div></div>' +
      '<div class="card"><h2>2. Geld in der Kasse zählen</h2>' +
      '<p class="muted" style="margin-top:-6px">Tippe bei jeder Münze / jedem Schein auf die Zahl und gib die Anzahl ein.</p>' +
      renderCounter(f.counts) + '</div>' +
      '<button class="btn primary big block" data-a="start-confirm">▶ Schicht starten</button></div>';
  }

  // Liste zum Zählen – zeigt nie, was laut App da sein müsste
  function countTable(ids, counts) {
    return '<table class="list">' + ids.map(function (id) {
      var p = product(id), v = counts[id];
      if (!p) return '';
      return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b></td>' +
        '<td class="r" style="width:170px"><button class="numbox' + (v == null ? ' pending' : '') + '" style="text-align:center" data-a="stockcount" data-id="' + id + '">' +
        (v == null ? 'Zählen…' : v + ' Stück') + '</button></td></tr>';
    }).join('') + '</table>';
  }
  function uncounted(f) { return f.ids.filter(function (id) { return f.stock[id] == null; }).length; }
  function cashCounted(f) {
    if (Object.keys(f.counts).length) return true;
    toast('Bitte zuerst das Geld zählen. Kasse leer? Dann bei einer Münze 0 eintippen.', 'bad');
    return false;
  }

  // ---------- Schicht starten mit Anmeldung (Team)
  function startSteps() { return state.settings.openCount && ui.flow.ids.length ? 3 : 2; }
  function renderTeamStart() {
    var f = ui.flow, n = startSteps(), body;
    if (f.step === 1) {
      var ready = readyTeam();
      body = '<div class="card"><h2>Wer verkauft?</h2>' +
        '<p class="muted" style="margin-top:-6px">Jeder tippt auf den eigenen Namen und gibt die eigene PIN ein. Mehrere sind möglich.</p>' +
        (ready.length ? whoButtons(ready, 'crew', f.crew) : '<p class="note-warn">Noch keine Verkäufer mit PIN. Herr Putz: Admin → Team.</p>') + '</div>' +
        '<button class="btn primary big block" data-a="team-next"' + (f.crew.length ? '' : ' disabled') + '>Weiter ▶</button>';
    } else if (f.step === 2) {
      body = '<div class="card"><h2>Geld in der Kasse zählen</h2>' +
        '<p class="muted" style="margin-top:-6px">Tippe bei jeder Münze / jedem Schein auf die Zahl und gib die Anzahl ein. Was nicht da ist, bleibt 0.</p>' +
        renderCounter(f.counts) + '</div>' + backNext('team-next', n === 2 ? '▶ Schicht starten' : 'Weiter ▶');
    } else {
      var miss = uncounted(f);
      body = '<div class="card"><h2>Ware zählen</h2><p class="muted" style="margin-top:-6px">Zählt, wie viele Stück von jedem Produkt da sind. So gehört ein alter Fehler nicht zu eurer Schicht.</p>' +
        countTable(f.ids, f.stock) + '</div>' + backNext('team-next', miss ? 'Noch ' + miss + ' Produkte zählen' : '▶ Schicht starten', miss);
    }
    return topBar('Schicht starten – Schritt ' + f.step + ' von ' + n, '<button class="btn light small" data-a="flow-cancel">Abbrechen</button>') + '<div class="page">' + body + '</div>';
  }
  function backNext(action, label, off) {
    return '<div class="btn-row"><button class="btn big" data-a="flow-back" style="flex:1">◀ Zurück</button>' +
      '<button class="btn primary big" data-a="' + action + '" style="flex:2"' + (off ? ' disabled' : '') + '>' + label + '</button></div>';
  }
  function startTeamShift() {
    var f = ui.flow, cash = cashFromCounts(f.counts), counted = startSteps() === 3;
    var ok = commit(function () {
      var now = Date.now(), id = uid();
      state.shift = {
        id: id, start: now, acc: 1, sellers: f.crew.map(function (c) { return c[1]; }).join(', '),
        startCash: cash, startExpected: state.cashExpected, cash: [],
        crew: f.crew, ses: [{ p: f.crew[0][0], n: f.crew[0][1], a: now }],
        // [Produkt, laut App, gezählt (null = nicht gezählt), wird verkauft]
        open: listed().map(function (p) {
          var c = counted && f.stock[p.id] != null ? f.stock[p.id] : null, row = [p.id, p.stock, c, p.active ? 1 : 0];
          if (c != null) {
            if (c !== p.stock) logMove({ type: 'open', pid: p.id, qty: c - p.stock, s: id, o: 0, note: 'Zählung Schichtstart' });
            p.stock = c; p.cnt = now;
          }
          return row;
        })
      };
    });
    if (!ok) return;
    ui.op = 0; ui.cartOp = null; ui.flow = null; ui.view = 'sell';
    render(); toast('Schicht gestartet – viel Erfolg!', 'ok');
  }

  // ---------- Kasse gesperrt / Wechsel
  function whoButtons(list, action, crew) {
    var inCrew = {};
    (crew || []).forEach(function (c) { inCrew[c[0]] = true; });
    return '<div class="who">' + list.map(function (p) {
      var sec = L.pinStatus(state.team.sec[p.id], Date.now()).locked;
      return '<button class="btn' + (inCrew[p.id] ? ' ok' : '') + '" data-a="' + action + '" data-id="' + p.id + '">' + (sec ? '⏳ ' : inCrew[p.id] ? '✔ ' : '👤 ') + esc(p.name) + '</button>';
    }).join('') + '</div>';
  }
  function splitTeam(skip) {
    var crew = {}, r = { crew: [], rest: [] };
    state.shift.crew.forEach(function (c) { crew[c[0]] = true; });
    readyTeam().forEach(function (p) { if (p.id !== skip) (crew[p.id] ? r.crew : r.rest).push(p); });
    return r;
  }
  function cartOwner() { return ui.cartOrder.length && ui.cartOp != null ? state.shift.ses[ui.cartOp] : null; }
  function renderLock() {
    var t = splitTeam(), own = cartOwner();
    return topBar('Kasse gesperrt', helpBtn() + '<button class="btn light small" data-a="admin">🔒 Admin</button>') +
      '<div class="page"><div class="center-box card" style="text-align:center"><div class="big-emoji">🔒</div><h2>Wer verkauft jetzt?</h2>' +
      '<p class="muted">Tippe auf deinen Namen und gib deine PIN ein. Die Schicht läuft weiter, alles ist gespeichert.</p>' +
      (own ? '<p class="note">🛒 Im Warenkorb liegt noch ein offener Verkauf von <b>' + esc(own.n) + '</b>.</p>' : '') +
      (t.crew.length ? whoButtons(t.crew, 'sign-in') : '') +
      (t.rest.length ? '<h3>＋ Neu in dieser Schicht</h3>' + whoButtons(t.rest, 'sign-in') : '') +
      (t.crew.length || t.rest.length ? '' : '<p class="note-warn">Keine Verkäufer mit PIN. Herr Putz: Admin → Team.</p>') + '</div></div>';
  }
  function operatorBox() {
    var e = state.shift.ses[ui.op], t = splitTeam(e.p);
    openModal({
      render: function () {
        return '<h2>👤 ' + esc(e.n) + ' ist an der Kasse</h2><p class="muted" style="margin-top:-6px">seit ' + fmtTime(e.a) + '</p>' +
          '<button class="btn primary big block" data-a="lock">🔒 Kasse sperren</button>' +
          (t.crew.length || t.rest.length ? '<h3>⇄ Kasse übergeben an</h3>' + whoButtons(t.crew.concat(t.rest), 'sign-in') : '') +
          '<button class="btn block" style="margin-top:14px" data-a="close">Zurück zum Verkauf</button>';
      },
      on: {
        lock: function () { closeAllModals(); lockRegister('l'); },
        'sign-in': function (el) { signIn(el.getAttribute('data-id')); },
        close: function () { closeModal(); }
      }
    });
  }
  function closeAllModals() { ui.modals = []; renderModal(); }
  // Gesperrt wird immer, auch wenn das Speichern gerade nicht klappt (dann endet die Anmeldung mit der nächsten)
  function lockRegister(why) {
    commit(function () { endSession(why); });
    ui.op = null; ui.view = 'sell';
    render();
  }
  function signIn(pid) {
    sellerPin(pid, function () {
      var own = cartOwner();
      if (own && own.p !== pid) askCart(pid, own); else startSession(pid);
    });
  }
  // Ein offener Warenkorb wechselt nie still den Besitzer
  function askCart(pid, own) {
    var v = cartValue(ui.cart, ui.cartOrder);
    openModal({
      render: function () {
        return '<h2>🛒 Offener Warenkorb</h2><p><b>' + esc(own.n) + '</b> hat noch ' + plural(v.n, 'Artikel', 'Artikel') + ' (' + eur(v.amt) + ') im Warenkorb. Was soll damit passieren?</p>' +
          '<button class="btn primary big block" data-a="take">Übernehmen und weiter verkaufen</button>' +
          '<button class="btn block" style="margin-top:10px" data-a="drop">Warenkorb leeren</button>' +
          '<button class="btn block" style="margin-top:10px" data-a="no">Doch nicht wechseln</button><p class="muted sub" style="margin-top:10px">Beides steht im Schicht-Bericht.</p>';
      },
      on: {
        take: function () { startSession(pid, [v.amt, v.n, ui.cartOp]); },
        drop: function () { startSession(pid, null, v); },
        no: function () { closeModal(); }
      }
    });
  }
  // take = offenen Warenkorb übernehmen, drop = leeren. Anmeldung und Eintrag im Bericht werden zusammen gespeichert:
  // Klappt das nicht, bleiben Warenkorb und bisherige Anmeldung, und nochmal tippen trägt nichts doppelt ein.
  function startSession(pid, take, drop) {
    var ok = commit(function () {
      var sh = state.shift, now = Date.now(), name = profile(pid).name;
      endSession('x');
      if (!sh.crew.some(function (c) { return c[0] === pid; })) { sh.crew.push([pid, name, now]); sh.sellers += ', ' + name; }
      var e = { p: pid, n: name, a: now };
      if (take) e.tk = take;
      sh.ses.push(e);
      if (drop) { state.cancels.push(cancelEntry('clear', drop, ui.cartOp, sh.ses.length - 1)); trimCancels(); }
    });
    if (!ok) return;
    ui.op = state.shift.ses.length - 1;
    if (drop) { ui.cart = {}; ui.cartOrder = []; }
    ui.cartOp = ui.op; persistCart();
    ui.view = 'sell';
    closeAllModals(); render();
    toast('👤 ' + state.shift.ses[ui.op].n + ' ist jetzt an der Kasse', 'ok');
  }

  // ---------- Schicht beenden
  function openEnd(admin) {
    var sh = state.shift, ids;
    if (sh.acc) ids = L.trackedProducts(sh, state.products, L.stockFlow(state.moves, sh.id), shiftSummary(sh).items).map(function (p) { return p.id; });
    else ids = state.settings.requireStockCount ? sellable().map(function (p) { return p.id; }) : [];
    ui.flow = { step: 1, counts: {}, stock: {}, ids: ids, admin: !!admin };
    ui.view = 'end'; render();
  }
  function renderEnd() {
    var f = ui.flow;
    var head = topBar('Schicht beenden – Schritt ' + f.step + ' von ' + (f.ids.length ? 2 : 1),
      '<button class="btn light small" data-a="flow-cancel">' + (f.admin ? 'Abbrechen' : 'Zurück zum Verkauf') + '</button>');
    if (f.step === 1) {
      return head + '<div class="page"><div class="card"><h2>Geld in der Kasse zählen</h2>' +
        '<p class="muted" style="margin-top:-6px">Zählt das ganze Geld in der Kasse genau. Ehrlich zählen – die App vergleicht das mit den Verkäufen.</p>' +
        renderCounter(f.counts) + '</div>' +
        '<button class="btn primary big block" data-a="end-next">Weiter ▶</button></div>';
    }
    var missing = uncounted(f);
    return head + '<div class="page"><div class="card"><h2>Lager zählen</h2>' +
      '<p class="muted" style="margin-top:-6px">Zählt, wie viele Stück von jedem Produkt noch da sind.</p>' +
      countTable(f.ids, f.stock) + '</div>' +
      '<div class="btn-row"><button class="btn big" data-a="end-back" style="flex:1">◀ Zurück</button>' +
      '<button class="btn primary big" data-a="end-finish" style="flex:2"' + (missing ? ' disabled' : '') + '>' +
      (missing ? 'Noch ' + missing + ' Produkte zählen' : '✔ Schicht abschließen') + '</button></div></div>';
  }

  function renderEnded() {
    var sh = state.shifts[state.shifts.length - 1];
    var body = '<h2 style="font-size:26px">✔ Schicht abgeschlossen</h2><p>Danke, ' + esc(sh.sellers) + '!</p>';
    if (state.settings.showDiffToSellers) {
      body += '<p>Verkauft: <b>' + eur(sh.revenue) + '</b><br>Kassen-Differenz: <b class="' + (sh.diff < 0 ? 'minus' : sh.diff > 0 ? 'plus' : '') + '">' + signedEur(sh.diff) + '</b></p>';
    } else {
      body += '<p class="muted">Das Ergebnis sieht Herr Putz im Admin-Bereich.</p>';
    }
    return topBar('', '') + '<div class="page"><div class="center-box card" style="text-align:center">' + body +
      '<button class="btn primary big block" data-a="home">OK</button></div></div>';
  }

  function finishShift() {
    if (!commit(closeShift)) return; // Zählung bleibt stehen, nochmal tippen genügt
    ui.op = null; ui.cartOp = null;
    dailySnapshot();
    ui.flow = null; ui.cart = {}; ui.cartOrder = [];
    ui.view = 'ended';
    render();
  }
  function closeShift() {
    var sh = state.shift, f = ui.flow, now = Date.now(), by = f.admin ? 'a' : ui.op;
    var counted = cashFromCounts(f.counts);
    var sum = shiftSummary(sh);
    // Zeilen-Aufbau siehe L.stockRow. Name und Preis werden mitgespeichert, damit der Bericht später gleich bleibt.
    var rows = sh.acc ? L.reconcile(sh, state.products, state.moves, sum.items, f.stock)
      : f.ids.filter(function (id) { return product(id) && f.stock[id] != null; }).map(function (id) { var p = product(id); return [id, p.stock, f.stock[id], p.name, p.price]; });
    rows.forEach(function (r) {
      var p = product(r[0]), d = r[2] - p.stock;
      if (r[2] == null) return;
      if (d !== 0) logMove({ type: 'count', pid: p.id, qty: d, o: by == null ? undefined : by, note: 'Inventur Schichtende' });
      p.stock = r[2]; p.cnt = now;
    });
    var closed = {
      id: sh.id, start: sh.start, end: now, sellers: sh.sellers,
      startCash: sh.startCash, startExpected: sh.startExpected, cash: sh.cash || [],
      revenue: sum.revenue, count: sum.count, voids: sum.voids, voidSum: sum.voidSum,
      expected: sum.expected, counted: counted, diff: counted - sum.expected,
      counts: f.counts, stock: rows, items: sum.items,
      checks: sh.checks || [], cancels: L.cancelSummary(state.cancels, sh.id),
      rev: [] // Prüfungen von Herrn Putz kommen hier dazu, die Zahlen oben ändern sich nie
    };
    if (sh.fix) closed.fix = sh.fix;
    if (sh.countedVoids) closed.countedVoids = sh.countedVoids;
    if (sh.acc) { endSession('e'); closed.acc = 1; closed.crew = sh.crew; closed.ses = sh.ses; closed.by = by; }
    state.shifts.push(closed);
    state.cashExpected = counted;
    state.shift = null;
  }

  // ------------------------------------------------------------------ Admin
  function showPinLocked(wait) {
    var min = Math.max(1, Math.ceil(wait / 60000));
    infoBox('🔒 Admin gesperrt', '<p>Zu viele falsche PIN-Versuche. Der Admin-Bereich ist für <b>' + plural(min, 'Minute', 'Minuten') +
      '</b> gesperrt.</p><p class="muted">Herr Putz sieht beim nächsten Login, wann es falsche Versuche gab.</p>');
  }

  // Ziffernfeld für PINs. onOk(pin, pad) – die Prüfung dauert einen Moment, solange ist das Feld gesperrt.
  function pinPad(opts) {
    var buf = '', busy = false;
    var m = {
      render: function () {
        var dots = '';
        for (var i = 0; i < buf.length; i++) dots += '●';
        return '<h2>' + esc(opts.title) + '</h2>' + (opts.hint ? '<p class="muted" style="margin-top:-6px">' + esc(opts.hint) + '</p>' : '') +
          '<div class="np-display" style="text-align:center;letter-spacing:8px">' + (busy ? '<span class="pin-busy">Moment …</span>' : dots || '&nbsp;') + '</div>' +
          '<div class="np">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return '<button data-a="k" data-k="' + k + '">' + k + '</button>'; }).join('') +
          (opts.forced ? '<span></span>' : '<button data-a="cancel" aria-label="Abbrechen">✕</button>') +
          '<button data-a="k" data-k="0">0</button><button data-a="del" aria-label="Ziffer löschen">⌫</button></div>' +
          '<button class="btn ok block big" style="margin-top:12px" data-a="ok">' + esc(opts.ok || 'OK') + '</button>';
      },
      on: {
        k: function (el) { if (!busy && buf.length < 8) { buf += el.getAttribute('data-k'); renderModal(); } },
        del: function () { if (!busy) { buf = buf.slice(0, -1); renderModal(); } },
        cancel: function () { closeModal(); },
        ok: function () {
          if (busy) return;
          if (buf.length < 4) { toast('Mindestens 4 Ziffern', 'bad'); return; }
          opts.onOk(buf, pad);
        }
      }
    };
    var pad = {
      open: function () { return topModal() === m; },
      busy: function () { busy = true; buf = ''; renderModal(); },
      again: function (msg) { busy = false; buf = ''; if (pad.open()) { renderModal(); toast(msg, 'bad'); } },
      close: function () { closeModal(); }
    };
    openModal(m);
  }
  var NO_CRYPTO = 'Dieses Gerät kann PINs gerade nicht sicher prüfen. Bitte die App über die normale https-Adresse öffnen.';

  // PIN prüfen, Fehlversuche mitzählen, nach 5 falschen sperren.
  // who = { raw | cred, get, set (Zähler), lock (Sperrzeit), locked(Restzeit), right() }
  function tryPin(pin, pad, who) {
    function result(right) {
      if (L.pinStatus(who.get(), Date.now()).locked) right = false; // inzwischen gesperrt
      else if (!right) { who.set(L.pinFailed(who.get(), Date.now(), who.lock)); save(); }
      if (!pad.open()) return; // Fenster ist zu (abgebrochen oder automatisch gesperrt) → richtige PIN öffnet nichts mehr
      if (right) { pad.close(); who.right(); return; }
      var st = L.pinStatus(who.get(), Date.now());
      if (st.locked) { pad.close(); who.locked(st.wait); return; }
      pad.again('Falsche PIN – noch ' + plural(5 - who.get().fails, 'Versuch', 'Versuche'));
    }
    if (!who.cred) { result(pin === who.raw); return; }
    if (!AUTH.available()) { pad.again(NO_CRYPTO); return; }
    pad.busy();
    AUTH.verify(pin, who.cred).then(result, function () { pad.again(NO_CRYPTO); });
  }

  function askPin(onOk, title) {
    var lock = L.pinStatus(state.sec, Date.now());
    if (lock.locked) { showPinLocked(lock.wait); return; }
    pinPad({
      title: title || '🔒 Admin-PIN', ok: 'Entsperren',
      onOk: function (pin, pad) {
        tryPin(pin, pad, {
          raw: state.pin, cred: state.adminCred, locked: showPinLocked,
          get: function () { return state.sec; }, set: function (s) { state.sec = s; },
          right: function () {
            var r = L.pinSucceeded(state.sec);
            state.sec = r.sec;
            if (r.unseen.length) ui.pinAlert = r.unseen;
            save(); // auch bei vollem Speicher rein – nur hier kann Herr Putz Platz schaffen
            hashOldPin(pin);
            if (state.team.on && pinIsDefault()) { changePin(onOk, true); return; } // Start-PIN reicht mit Team nicht
            onOk();
          }
        });
      }
    });
  }
  // Ältere Versionen haben die Admin-PIN lesbar gespeichert. Beim ersten richtigen Login wird daraus ein Prüfwert.
  function hashOldPin(pin) {
    if (state.adminCred || pin === START_PIN || !AUTH.available()) return;
    AUTH.create(pin).then(function (cred) {
      if (!state.adminCred && state.pin === pin) commit(function () { state.adminCred = cred; delete state.pin; }, '');
    }, function () { /* bleibt wie bisher, nächster Login versucht es wieder */ });
  }

  // Neue PIN zweimal eintippen → cb(Prüfwert). Die PIN selbst wird nirgends gespeichert.
  function askNewPin(opts, cb) {
    if (!AUTH.available()) { infoBox('PIN geht hier nicht', '<p>' + NO_CRYPTO + '</p>'); return; }
    pinPad({
      title: opts.title, hint: opts.hint, forced: opts.forced,
      onOk: function (first, pad) {
        if (first === START_PIN) { pad.again('Bitte nicht 1234 – die kennt jeder'); return; }
        pad.close();
        pinPad({
          title: 'PIN wiederholen', hint: opts.title, forced: opts.forced,
          onOk: function (pin, pad2) {
            if (pin !== first) { pad2.close(); toast('PINs sind nicht gleich – nochmal versuchen', 'bad'); askNewPin(opts, cb); return; }
            pad2.busy();
            AUTH.create(pin).then(function (cred) { if (pad2.open()) { pad2.close(); cb(cred); } }, function () { pad2.again(NO_CRYPTO); });
          }
        });
      }
    });
  }

  function sellerPin(pid, onOk) {
    var p = profile(pid);
    function isLocked(wait) {
      infoBox('⏳ Kurz gesperrt', '<p>Zu viele falsche PINs für <b>' + esc(p.name) + '</b>. In ' + plural(Math.max(1, Math.ceil(wait / 60000)), 'Minute', 'Minuten') +
        ' geht es wieder.</p><p class="muted">PIN vergessen? Herr Putz kann im Admin-Bereich unter „Team“ eine neue vergeben.</p>');
    }
    var lock = L.pinStatus(state.team.sec[pid], Date.now());
    if (lock.locked) { isLocked(lock.wait); return; }
    pinPad({
      title: '👤 ' + p.name, hint: 'Gib deine eigene PIN ein.', ok: 'Anmelden',
      onOk: function (pin, pad) {
        tryPin(pin, pad, {
          cred: p.cred, lock: SELLER_LOCK_MS, locked: isLocked,
          get: function () { return state.team.sec[pid]; }, set: function (s) { state.team.sec[pid] = s; },
          right: function () { delete state.team.sec[pid]; onOk(); }
        });
      }
    });
  }

  var ADMIN_TABS = [['overview', 'Übersicht'], ['stats', 'Statistik'], ['products', 'Produkte & Preise'], ['stock', 'Lager'], ['shopping', 'Einkauf'],
    ['shifts', 'Schichten'], ['sales', 'Verkäufe'], ['team', 'Team'], ['settings', 'Einstellungen']];

  function renderAdmin() {
    var tabs = '<div class="tabs" data-ind="tabs">' + ADMIN_TABS.map(function (t) {
      return '<button class="' + (ui.adminTab === t[0] ? 'on' : '') + '" data-a="tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '<i class="ind"></i></div>';
    var body = {
      overview: adminOverview, stats: adminStats, products: adminProducts, stock: adminStock, shopping: adminShopping,
      shifts: adminShifts, sales: adminSales, team: adminTeam, settings: adminSettings
    }[ui.adminTab]();
    var pinWarn = pinIsDefault()
      ? '<div class="card warnbox"><b>⚠ Die PIN ist noch 1234.</b> Bitte unter „Einstellungen“ ändern, sonst kommen Schüler in den Admin-Bereich.</div>' : '';
    var alert = ui.pinAlert
      ? '<div class="card warnbox"><b>⚠ ' + plural(ui.pinAlert.length, 'falscher PIN-Versuch', 'falsche PIN-Versuche') + '</b> seit dem letzten Login (' +
        ui.pinAlert.slice(-3).map(fmtDT).join(', ') + '). Warst du das nicht? Dann PIN ändern!' +
        '<div class="btn-row" style="margin-top:8px"><button class="btn small" data-a="pin-alert-ok">OK, gesehen</button>' +
        '<button class="btn small" data-a="pin">PIN ändern</button></div></div>' : '';
    return topBar('Admin (Herr Putz) · sperrt nach 2 Min. ohne Tippen', '<button class="btn light small" data-a="admin-exit">🔓 Sperren & zurück</button>') +
      tabs + '<div class="page">' + alert + pinWarn + body + '</div>';
  }

  function diffPill(d) {
    if (d === 0) return '<span class="pill ok">stimmt</span>';
    return '<span class="pill ' + (d < 0 ? 'bad' : 'warn') + '">' + signedEur(d) + '</span>';
  }
  function qtyPill(d) {
    if (d == null) return '<span class="pill warn">nicht gezählt</span>';
    return d === 0 ? '<span class="pill ok">0</span>' : '<span class="pill ' + (d < 0 ? 'bad' : 'warn') + '">' + (d > 0 ? '+' : '') + d + '</span>';
  }
  var STATE_PILL = { open: '<span class="pill warn">noch zu klären</span>', done: '<span class="pill ok">geprüft</span>', ok: '', old: '' };
  // Kurzfassung einer Schicht: was passt nicht? (ohne Namen – eine Abweichung gehört zur Schicht, nicht zu einer Person)
  function issueText(sh) {
    var i = L.shiftIssues(sh, priceOf), out = [];
    if (i.cash) out.push('Kasse ' + signedEur(i.cash));
    if (i.missing) out.push(i.missing + ' Stück fehlen');
    if (i.surplus) out.push(i.surplus + ' Stück zu viel');
    if (i.uncounted.length) out.push(plural(i.uncounted.length, 'Produkt', 'Produkte') + ' nicht gezählt');
    if (i.fixCount) out.push('Bestand ' + i.fixCount + '× von Hand korrigiert (' + [i.fixDown ? '−' + i.fixDown : '', i.fixUp ? '+' + i.fixUp : ''].filter(Boolean).join(' / ') + ')');
    if (i.countedVoids.length) out.push('Nach Zählung storniert: ' + i.countedVoids.reduce(function (n, v) { return n + v[2]; }, 0) + ' Stück');
    if (i.openCash) out.push('Kasse am Anfang ' + signedEur(i.openCash));
    if (i.openGoods.length) out.push('Ware am Anfang: ' + plural(i.openGoods.length, 'Produkt', 'Produkte') + ' anders');
    return out.join(' · ');
  }
  var NEUTRAL = 'Eine Abweichung gehört zur ganzen Schicht, nicht zu einer Person. Häufige Gründe: verzählt, falsch herausgegeben, vergessen einzutippen, Ware kaputt.';
  function openIssuesCard() {
    var open = state.shifts.filter(function (sh) { return L.reviewState(sh) === 'open'; });
    if (!open.length) return '';
    return '<div class="card warnbox" data-card="issues"><div class="chart-head"><h2>🔎 Noch zu klären: ' + plural(open.length, 'Schicht', 'Schichten') + '</h2>' +
      (open.length > 4 ? '<button class="btn small" data-a="issues-all">Alle zeigen</button>' : '') + '</div><p class="muted sub">' + NEUTRAL + '</p>' +
      open.slice(-4).reverse().map(function (sh) {
        return '<div class="setup-item"><span class="t"><b>' + fmtDate(sh.start) + ' ' + fmtTime(sh.start) + '</b><br><small>' + issueText(sh) + '</small></span>' +
          '<button class="btn small" data-a="shift-detail" data-id="' + sh.id + '">Ansehen</button></div>';
      }).join('') + '</div>';
  }

  function adminOverview() {
    var today = dayKey(Date.now());
    var rev = 0, cnt = 0;
    state.sales.forEach(function (s) { if (!s.voided && dayKey(s.t) === today) { rev += s.tot; cnt++; } });
    var diffSum = 0, lossN = 0;
    var last = state.shifts.slice(-30);
    last.forEach(function (sh) { diffSum += sh.diff; lossN += L.shiftLoss(sh, priceOf).items; });
    var low = listed().filter(function (p) { return p.active && p.stock <= state.settings.lowStock; });
    var html = '';
    if (backupIsDue()) {
      html += '<div class="card warnbox"><b>💾 Backup fällig</b> – ' +
        (state.lastBackup ? 'das letzte Backup ist ' + plural(Math.floor((Date.now() - state.lastBackup) / L.DAY), 'Tag', 'Tage') + ' her.' : 'es wurde noch nie ein Backup gespeichert.') +
        ' Alle Daten sind nur auf diesem iPad – einmal pro Woche sichern.' +
        '<div class="btn-row" style="margin-top:8px"><button class="btn primary small" data-a="export">⬇ Jetzt Backup speichern</button></div></div>';
    }
    if (storageUsed() > 3.5 * 1024 * 1024) {
      html += '<div class="card warnbox"><b>⚠ Speicher fast voll.</b> Bitte ein Backup machen und unter „Einstellungen“ alte Verkäufe löschen.</div>';
    }
    html += openIssuesCard() + setupCard();
    html += '<div class="stats">' +
      '<div class="stat"><div class="l">Umsatz heute</div><div class="v">' + eur(rev) + '</div></div>' +
      '<div class="stat"><div class="l">Verkäufe heute</div><div class="v">' + cnt + '</div></div>' +
      '<div class="stat"><div class="l">Kassen-Differenz (letzte 30 Schichten)</div><div class="v ' + (diffSum < 0 ? 'minus' : '') + '">' + signedEur(diffSum) + '</div></div>' +
      '<div class="stat"><div class="l">Fehlende Ware (letzte 30 Schichten)</div><div class="v ' + (lossN ? 'minus' : '') + '">' + lossN + ' Stück</div></div>' +
      '</div>';
    if (state.shift) {
      var s = shiftSummary(state.shift);
      var cs = L.cancelSummary(state.cancels, state.shift.id);
      var checks = state.shift.checks || [];
      html += '<div class="card"><div class="chart-head"><h2>Offene Schicht</h2>' +
        '<button class="btn primary small" data-a="spot-check">🔎 Spontan-Kontrolle</button></div>' +
        '<p>👤 <b>' + esc(state.shift.sellers) + '</b> seit ' + fmtTime(state.shift.start) +
        (accShift() ? '<br>An der Kasse: <b>' + (locked() ? 'niemand (gesperrt)' : esc(state.shift.ses[ui.op].n)) + '</b>' : '') +
        '<br>Bisher verkauft: <b>' + eur(s.revenue) + '</b> (' + plural(s.count, 'Verkauf', 'Verkäufe') + ')' +
        '<br>Soll in der Kasse jetzt: <b>' + eur(s.expected) + '</b>' +
        '<br>Abgebrochene Warenkörbe: <b>' + cs.total.count + '</b>' + (cs.total.count ? ' (' + eur(cs.total.sum) + ')' : '') +
        (checks.length ? '<br>Kontrollen: ' + checks.map(function (c) { return fmtTime(c.t) + ' ' + diffPill(c.diff); }).join(' ') : '') + '</p>' +
        '<p class="muted sub">Spontan-Kontrolle = die Kasse jetzt sofort zählen und mit dem Soll vergleichen. Am besten unangekündigt.</p>' +
        '<div class="btn-row"><button class="btn small" data-a="activity" data-id="' + state.shift.id + '">🕘 Ablauf ansehen</button>' +
        (accShift() ? '<button class="btn small" data-a="admin-end">⏹ Schicht selbst beenden</button>' : '') + '</div></div>';
    }
    if (low.length) {
      html += '<div class="card"><h2>⚠ Wenig auf Lager</h2>' + low.map(function (p) {
        return '<span class="pill ' + (p.stock <= 0 ? 'bad' : 'warn') + '" style="margin:3px">' + esc(p.name) + ': ' + p.stock + '</span>';
      }).join(' ') + '</div>';
    }
    html += '<div class="card"><h2>Letzte Schichten</h2>' + shiftTable(state.shifts.slice(-8).reverse()) + '</div>';
    return html;
  }

  function shiftTable(list) {
    if (!list.length) return '<p class="muted">Noch keine abgeschlossenen Schichten.</p>';
    return '<table class="list"><tr><th>Datum</th><th>Verkäufer</th><th class="r">Umsatz</th><th class="r">Kasse</th><th class="r">Ware fehlt</th><th></th></tr>' +
      list.map(function (sh) {
        var loss = L.shiftLoss(sh, priceOf), pill = STATE_PILL[L.reviewState(sh)];
        return '<tr><td>' + fmtDate(sh.start) + '<br><small class="muted">' + fmtTime(sh.start) + '–' + fmtTime(sh.end) + '</small>' + (pill ? '<br>' + pill : '') + '</td>' +
          '<td>' + esc(sh.sellers) + '</td><td class="r">' + eur(sh.revenue) + '</td>' +
          '<td class="r">' + diffPill(sh.diff) + '</td>' +
          '<td class="r">' + (loss.items ? '<span class="pill bad">' + loss.items + ' Stk</span>' : '<span class="pill ok">0</span>') + '</td>' +
          '<td class="r"><button class="btn small" data-a="shift-detail" data-id="' + sh.id + '">Details</button></td></tr>';
      }).join('') + '</table>';
  }

  function adminShifts() {
    var only = ui.shiftFilter === 'open';
    var list = only ? state.shifts.filter(function (sh) { return L.reviewState(sh) === 'open'; }) : state.shifts;
    var shown = list.slice(-ui.shiftShown).reverse();
    return '<div class="card"><h2>Schichten</h2>' +
      '<div class="seg" data-ind="shifts">' + [['all', 'Alle'], ['open', 'Noch zu klären']].map(function (x) {
        return '<button class="' + (ui.shiftFilter === x[0] ? 'on' : '') + '" data-a="shift-filter" data-v="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '<i class="ind"></i></div>' +
      '<p class="muted" style="margin-top:-6px"><b>Kasse</b>: gezähltes Geld minus erwartetes Geld (Anfangsgeld + Verkäufe). ' +
      'Minus = Geld fehlt. <b>Ware fehlt</b>: Stück, die beim Zählen weniger da waren als laut App da sein müssten.</p>' +
      (only && !list.length ? '<p class="big-ok">✅ Nichts offen.</p>' : shiftTable(shown)) +
      (list.length > shown.length ? '<button class="btn block" style="margin-top:12px" data-a="shift-more">Ältere zeigen (noch ' + (list.length - shown.length) + ')</button>' : '') + '</div>';
  }

  function shiftDetail(id) {
    openModal({
      wide: true,
      render: function () { return shiftHtml(shiftById(id)); },
      on: {
        activity: function () { activityBox(id); },
        review: function () { askPin(function () { reviewEditor(id); }, '🔎 Prüfen: Admin-PIN nochmal eingeben'); },
        close: function () { closeModal(); }
      }
    });
  }
  function shiftHtml(sh) {
    var st = L.reviewState(sh), issues = L.shiftIssues(sh, priceOf);
    var html = '<h2>Schicht vom ' + fmtDate(sh.start) + '</h2><p>👤 <b>' + esc(sh.sellers) + '</b><br>' + fmtDT(sh.start) + ' – ' + fmtTime(sh.end) + (sh.by === 'a' ? ' (beendet von Herrn Putz)' : '') + '</p>';
    if (issues.any) html += '<div class="note">' + (STATE_PILL[st] ? STATE_PILL[st] + ' ' : '') + '<b>' + issueText(sh) + '</b><br><small class="muted">' + NEUTRAL + '</small></div>';
    html += reviewsHtml(sh);
    html += '<h3>Kasse</h3><table class="list">' +
      '<tr><td>Anfangsgeld (gezählt beim Start)</td><td class="r">' + eur(sh.startCash) + '</td></tr>' +
      (sh.startExpected != null && sh.startExpected !== sh.startCash
        ? '<tr><td>⚠ Laut letzter Schicht hätten es sein müssen</td><td class="r">' + eur(sh.startExpected) + ' ' + diffPill(sh.startCash - sh.startExpected) + '</td></tr>' : '') +
      '<tr><td>+ Verkäufe (' + sh.count + ')</td><td class="r">' + eur(sh.revenue) + '</td></tr>' +
      (sh.cash || []).map(function (c) { return '<tr><td>' + (c.amt < 0 ? '− Entnahme' : '+ Einlage') + ' (Herr Putz) ' + fmtTime(c.t) + '</td><td class="r">' + eur(c.amt) + '</td></tr>'; }).join('') +
      '<tr><td><b>= Soll in der Kasse</b></td><td class="r"><b>' + eur(sh.expected) + '</b></td></tr>' +
      '<tr><td><b>Gezählt am Ende</b></td><td class="r"><b>' + eur(sh.counted) + '</b></td></tr>' +
      '<tr><td><b>Differenz</b></td><td class="r">' + diffPill(sh.diff) + '</td></tr>' +
      (sh.voids ? '<tr><td>Stornierte Verkäufe</td><td class="r">' + sh.voids + ' (' + eur(sh.voidSum) + ')</td></tr>' : '') +
      '</table>';
    html += goodsHtml(sh, issues);
    if (issues.countedVoids.length) {
      html += '<h3>Nach der Zählung storniert</h3><p>' + issues.countedVoids.map(function (v) {
        return v[2] + '× ' + esc(v[1]);
      }).join(', ') + '</p><p class="muted sub">Der gezählte Bestand blieb beim Storno unverändert. Bitte prüfen, ob die Ware zurückkam und das Geld richtig ausgezahlt wurde.</p>';
    }
    if (issues.fixes.length) {
      html += '<h3>Während der Schicht von Hand korrigiert</h3><p class="muted sub">Herr Putz hat hier den Bestand geändert. Das zählt nicht als fehlende Ware, kann aber einen Unterschied verdecken. Deshalb bitte kurz nachsehen, woran es lag.</p>' +
        table(['Produkt', 'Wie oft', 'weniger', 'mehr'], issues.fixes.map(function (f) { return [rowName(f), f.count + '×', f.down ? '−' + f.down : '·', f.up ? '+' + f.up : '·']; }));
    }
    var itemIds = Object.keys(sh.items || {});
    if (itemIds.length && !(sh.stock || []).some(function (s) { return s.length > 5; })) {
      html += '<h3>Verkaufte Artikel</h3><table class="list">' + itemIds.map(function (pid) {
        return '<tr><td>' + esc(pName(pid)) + '</td><td class="r">' + sh.items[pid] + '×</td></tr>';
      }).join('') + '</table>';
    }
    if (sh.checks && sh.checks.length) {
      html += '<h3>🔎 Spontan-Kontrollen</h3><table class="list"><tr><th>Zeit</th><th class="r">Soll</th><th class="r">Gezählt</th><th class="r">Differenz</th></tr>' +
        sh.checks.map(function (c) {
          return '<tr><td>' + fmtTime(c.t) + '</td><td class="r">' + eur(c.expected) + '</td><td class="r">' + eur(c.counted) + '</td><td class="r">' + diffPill(c.diff) + '</td></tr>';
        }).join('') + '</table>';
    }
    if (sh.cancels && sh.cancels.total.count) {
      html += '<h3>Abgebrochene Warenkörbe</h3><table class="list">' +
        [['clear', 'Warenkorb geleert'], ['remove', 'Artikel wieder rausgenommen'], ['reload', 'App mitten im Verkauf neu geladen']].map(function (x) {
          var c = sh.cancels[x[0]];
          return c.count ? '<tr><td>' + x[1] + '</td><td class="r">' + c.count + '×</td><td class="r">' + plural(c.items, 'Stück', 'Stück') + '</td><td class="r">' + eur(c.sum) + '</td></tr>' : '';
        }).join('') + '</table><p class="muted sub">Ein paar Korrekturen sind normal.</p>';
    }
    return html + '<div class="btn-row" style="margin-top:14px"><button class="btn" data-a="activity" style="flex:1">🕘 Ablauf</button>' +
      '<button class="btn' + (st === 'open' ? ' primary' : '') + '" data-a="review" style="flex:1">🔎 Prüfen</button>' +
      '<button class="btn" data-a="close" style="flex:1">Schließen</button></div>';
  }

  function rowName(r) { return esc(r.name != null ? r.name : pName(r.pid)); }
  function goodsHtml(sh, issues) {
    if (!sh.stock || !sh.stock.length) return sh.acc ? '' : '<h3>Ware</h3><p class="muted">In dieser Schicht wurde das Lager nicht gezählt.</p>';
    var rows = sh.stock.map(function (s) { return L.stockRow(s, priceOf); });
    var full = rows.some(function (r) { return r.full; });
    function sig(n, minus) { return n ? (minus ? '−' + n : (n > 0 ? '+' : '') + n) : '·'; }
    // Auf dem Handy stehen Soll, Ist und Differenz direkt unter dem Produktnamen.
    var labels = full ? ['Anfang', 'Ware rein', 'Korrektur', 'Abschr.', 'Verkauft'] : [];
    labels.push('Soll', 'Gezählt', 'Abweichung', 'fehlt ca.');
    var html = '<h3>Ware</h3><div class="hscroll"><table class="list stock-report' + (full ? ' goods' : '') + '"><thead><tr><th>Produkt</th>' +
      labels.map(function (l) { return '<th class="r">' + l + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var cells = full ? [r.open + (r.openExpected == null ? '<br><small class="muted">neu</small>' : r.openCounted ? '' : '<br><small class="muted">nicht gezählt</small>'),
          sig(r.inn), sig(r.corr), sig(r.waste, true), sig(r.sold, true)] : [];
        cells.push('<b>' + r.expected + '</b>', '<b>' + (r.counted == null ? '–' : r.counted) + '</b>',
          qtyPill(r.variance), r.value ? eur(r.value) : '·');
        return '<tr><td>' + rowName(r) + '</td>' + cells.map(function (v, i) {
          var extra = full && i < 5 ? (v === '·' ? ' no-movement' : ' movement') : '';
          return '<td class="r' + extra + '" data-label="' + labels[i] + '">' + v + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
    if (full) html += '<p class="muted sub">Soll = Anfang + Ware rein + Korrekturen − Abschreibungen − verkauft (ohne stornierte Verkäufe).</p>';
    if (issues.missing) html += '<p>Es fehlen zusammen <b>' + issues.missing + ' Stück</b>, ungefähr <b>' + eur(issues.value) + '</b> zum Verkaufspreis dieser Schicht. Geld und Ware werden getrennt gerechnet.</p>';
    if (issues.openGoods.length) {
      html += '<h3>Schon am Anfang anders</h3><p class="muted sub">Diese Unterschiede waren schon da, bevor die Schicht verkauft hat. Sie zählen nicht zur Abweichung oben.</p>' +
        table(['Produkt', 'laut App', 'gezählt', 'Unterschied'], issues.openGoods.map(function (r) { return [rowName(r), r.openExpected, r.open, qtyPill(r.openDiff)]; }));
    }
    return html;
  }

  // ---------- Prüfung durch Herrn Putz (mit frischer PIN). Die ursprünglichen Zahlen bleiben immer stehen.
  function reviewsHtml(sh) {
    if (!sh.rev || !sh.rev.length) return '';
    var names = {};
    (sh.stock || []).forEach(function (s) { names[s[0]] = L.stockRow(s, priceOf); });
    return '<h3>🔎 Prüfungen von Herrn Putz</h3>' + sh.rev.map(function (r) {
      var again = [];
      if (r.cash != null) again.push('Kasse nachgezählt: <b>' + eur(r.cash) + '</b> (Soll ' + eur(sh.expected) + ', in der Schicht gezählt ' + eur(sh.counted) + ')');
      (r.stock || []).forEach(function (s) {
        var o = names[s[0]];
        again.push((o ? rowName(o) : esc(pName(s[0]))) + ' nachgezählt: <b>' + s[1] + '</b>' + (o ? ' (Soll ' + o.expected + ', in der Schicht gezählt ' + (o.counted == null ? '–' : o.counted) + ')' : ''));
      });
      return '<div class="rev">' + (r.res === 'done' ? '<span class="pill ok">geklärt</span>' : '<span class="pill warn">bleibt offen</span>') + ' <small class="muted">' + fmtDT(r.t) + '</small>' +
        (r.note ? '<p>' + esc(r.note) + '</p>' : '') + again.map(function (a) { return '<p class="sub">' + a + '</p>'; }).join('') + '</div>';
    }).join('');
  }
  function reviewEditor(id) {
    var d = { note: '', cash: null, stock: {}, res: null, all: false };
    openModal({
      wide: true, data: d,
      render: function () {
        var sh = shiftById(id), rows = (sh.stock || []).map(function (s) { return L.stockRow(s, priceOf); }), fixed = {};
        (sh.fix || []).forEach(function (f) { fixed[f[0]] = true; });
        (sh.countedVoids || []).forEach(function (v) { fixed[v[0]] = true; });
        var show = rows.filter(function (r) { return d.all || r.variance !== 0 || r.openDiff || fixed[r.pid]; });
        function again(v, a, extra) { return '<button class="numbox' + (v == null ? ' pending' : '') + '" data-a="' + a + '"' + (extra || '') + '>' + (v == null ? 'nachzählen' : a === 'cash' ? eur(v) : v + ' Stück') + '</button>'; }
        return '<h2>🔎 Schicht prüfen</h2><p class="muted" style="margin-top:-6px">' + fmtDT(sh.start) + '. Die Zahlen der Schicht bleiben stehen, deine Prüfung kommt dazu. Der heutige Lagerbestand ändert sich dadurch nicht (dafür: Lager → Korrigieren).</p>' +
          '<table class="list recount"><thead><tr><th></th><th class="r">Soll</th><th class="r">Gezählt</th><th class="r">Nachzählung (freiwillig)</th></tr></thead><tbody>' +
          '<tr><td><b>Kasse</b></td><td class="r" data-label="Soll">' + eur(sh.expected) + '</td><td class="r" data-label="Gezählt">' + eur(sh.counted) + '</td><td class="r">' + again(d.cash, 'cash') + '</td></tr>' +
          show.map(function (r) {
            return '<tr><td>' + rowName(r) + '</td><td class="r" data-label="Soll">' + r.expected + '</td><td class="r" data-label="Gezählt">' + (r.counted == null ? '–' : r.counted) + '</td><td class="r">' + again(d.stock[r.pid], 'item', ' data-id="' + r.pid + '"') + '</td></tr>';
          }).join('') + '</tbody></table>' +
          (rows.length > show.length ? '<button class="linkbtn" data-a="all">Alle Produkte zeigen</button>' : '') +
          '<div class="field" style="margin-top:12px"><label>Notiz: Was war los?</label><textarea class="copy-box note-box" data-bind="note" placeholder="z. B. 5 Duplo lagen noch im Lager">' + esc(d.note) + '</textarea></div>' +
          '<div class="btn-row two"><button class="btn' + (d.res === 'done' ? ' ok' : '') + '" data-a="res" data-v="done">✔ Geklärt</button><button class="btn' + (d.res === 'open' ? ' primary' : '') + '" data-a="res" data-v="open">⏳ Bleibt offen</button></div>' +
          '<div class="btn-row" style="margin-top:14px"><button class="btn" data-a="cancel" style="flex:1">Abbrechen</button><button class="btn primary" data-a="save" style="flex:2">Prüfung speichern</button></div>';
      },
      on: {
        cash: function () { numpad({ title: 'Kasse nachgezählt', money: true, required: true, value: d.cash, onOk: function (v) { d.cash = v; renderModal(); } }); },
        item: function (el) {
          var pid = el.getAttribute('data-id');
          numpad({ title: 'Wie viele waren es wirklich?', required: true, value: d.stock[pid], onOk: function (v) { d.stock[pid] = v; renderModal(); } });
        },
        all: function () { d.all = true; renderModal(); },
        res: function (el) { d.res = el.getAttribute('data-v'); renderModal(); },
        cancel: function () { closeModal(); },
        save: function () {
          var note = String(d.note || '').trim(), stock = Object.keys(d.stock).map(function (k) { return [k, d.stock[k]]; });
          if (!d.res) { toast('Bitte „Geklärt“ oder „Bleibt offen“ antippen', 'bad'); return; }
          if (!note && d.cash == null && !stock.length) { toast('Bitte kurz notieren, was war, oder nachzählen', 'bad'); return; }
          var r = { t: Date.now(), res: d.res, note: note };
          if (d.cash != null) r.cash = d.cash;
          if (stock.length) r.stock = stock;
          if (!commit(function () { var sh = shiftById(id); sh.rev = (sh.rev || []).concat([r]); })) return;
          closeModal(); render(); toast('Prüfung gespeichert', 'ok');
        }
      }
    });
  }

  // ---------- Ablauf einer Schicht
  function itemsText(items, nm) { return (items || []).map(function (it) { return it[1] + '× ' + esc((nm || pName)(it[0])); }).join(', '); }
  var MOVE_TEXT = { 'in': 'Ware rein', fix: 'Bestand korrigiert', waste: 'Abgeschrieben', open: 'Zählung am Anfang', back: 'Bestand nach Storno', prod: 'Produkt' };
  function eventText(e, nm) {
    if (e.k === 'join') return 'hat sich für die Schicht angemeldet';
    if (e.k === 'start') return '▶ Schicht gestartet, Kasse gezählt: ' + eur(e.amt);
    if (e.k === 'in') return 'übernimmt die Kasse' + (e.take ? ' und den offenen Warenkorb (' + eur(e.take[0]) + ')' : '');
    if (e.k === 'out') return { l: '🔒 Kasse gesperrt', r: 'App neu geladen – Anmeldung beendet', x: 'gibt die Kasse ab', d: 'Profil ausgeschaltet – Anmeldung beendet' }[e.why] || 'Anmeldung beendet';
    if (e.k === 'sale') return '🛒 ' + itemsText(e.items, nm) + ' = <b>' + eur(e.amt) + '</b>';
    if (e.k === 'void') return '↩ Verkauf storniert: ' + itemsText(e.items, nm) + ' (' + eur(e.amt) + ')';
    if (e.k === 'cancel') return ({ clear: 'Warenkorb' + (e.owner ? ' von <b>' + esc(e.owner) + '</b>' : '') + (e.swap ? ' beim Wechsel' : '') + ' geleert', remove: 'Aus dem Warenkorb genommen', reload: 'App mitten im Verkauf neu geladen' }[e.type] || 'Abbruch') +
      ': ' + (e.items ? itemsText(e.items, nm) : e.n + ' Stück') + ' (' + eur(e.amt) + ')';
    if (e.k === 'cash') return (e.amt < 0 ? 'Geld entnommen: ' : 'Geld eingelegt: ') + eur(Math.abs(e.amt));
    if (e.k === 'check') return '🔎 Spontan-Kontrolle der Kasse ' + diffPill(e.amt);
    if (e.k === 'end') return '⏹ Schicht beendet, Kasse gezählt: ' + eur(e.amt);
    if (e.k === 'review') return '🔎 Geprüft: ' + (e.res === 'done' ? 'geklärt' : 'bleibt offen') + (e.note ? ' – ' + esc(e.note) : '');
    if (e.type === 'price') return 'Preis ' + esc(nm(e.pid)) + ': ' + eur(e.from) + ' → ' + eur(e.to);
    return (MOVE_TEXT[e.type] || 'Änderung') + ': ' + esc(nm(e.pid)) + (e.qty ? ' ' + (e.qty > 0 ? '+' : '') + e.qty : '') + (e.note && e.type !== 'open' ? ' <small class="muted">' + esc(e.note) + '</small>' : '');
  }
  function activityBox(id) {
    var sh = shiftById(id), all = L.activity(sh, state), shown = 40, sales = true, names = {};
    (sh.stock || []).forEach(function (s) { if (s[3] != null) names[s[0]] = s[3]; }); // Produktnamen von damals
    function nm(pid) { return names[pid] || pName(pid); }
    openModal({
      wide: true,
      render: function () {
        var list = sales ? all : all.filter(function (e) { return e.k !== 'sale'; });
        return '<h2>🕘 Ablauf der Schicht</h2><p class="muted" style="margin-top:-6px">' + fmtDT(sh.start) + '. Der Name zeigt, wer angemeldet war – nicht, wer etwas falsch gemacht hat.</p>' +
          '<button class="btn small" data-a="sales">' + (sales ? 'Verkäufe ausblenden' : 'Verkäufe einblenden') + '</button><div class="events">' +
          list.slice(0, shown).map(function (e) {
            return '<div class="ev"><span class="et">' + (dayKey(e.t) === dayKey(sh.start) ? fmtTime(e.t) : fmtDT(e.t)) + '</span><span class="ew">' + (e.who ? esc(e.who) : '<span class="muted">nicht erfasst</span>') + '</span><span class="ex">' + eventText(e, nm) + '</span></div>';
          }).join('') + '</div>' +
          (list.length > shown ? '<button class="btn block" data-a="more">Mehr zeigen (noch ' + (list.length - shown) + ')</button>' : '') +
          '<button class="btn primary block" style="margin-top:12px" data-a="close">Schließen</button>';
      },
      on: {
        more: function () { shown += 40; renderModal(); },
        sales: function () { sales = !sales; shown = 40; renderModal(); },
        close: function () { closeModal(); }
      }
    });
  }

  // ---------- Team (Verkäufer-Anmeldung)
  function adminTeam() {
    var t = state.team, ready = readyTeam(), can = !!state.adminCred && ready.length > 0;
    function step(done, text, a, label) {
      return '<div class="setup-item' + (done ? ' done' : '') + '"><span class="chk">' + (done ? '✅' : '⬜') + '</span><span class="t">' + text + '</span>' + (done ? '' : '<button class="btn small" data-a="' + a + '">' + label + '</button>') + '</div>';
    }
    var html = '<div class="card"><div class="chart-head"><h2>👥 Anmeldung mit PIN</h2><span class="pill ' + (t.on ? 'ok' : '') + '">' + (t.on ? 'eingeschaltet' : 'aus') + '</span></div>';
    if (!AUTH.available()) html += '<p class="note-warn">' + NO_CRYPTO + '</p>';
    if (t.on) {
      html += '<p class="muted sub">Jeder meldet sich für eine Schicht mit der eigenen PIN an. Am Anfang und am Ende wird gezählt, ohne dass die Zahlen aus der App zu sehen sind.</p>' +
        (state.shift && !state.shift.acc ? '<p class="note">Die offene Schicht läuft noch wie bisher zu Ende. Ab der nächsten gilt die Anmeldung.</p>' : '') +
        '<div class="field"><label>Ware auch beim Schichtstart zählen</label><button class="btn ' + (state.settings.openCount ? 'ok' : '') + '" data-a="toggle" data-k="openCount">' +
        (state.settings.openCount ? '✔ Ja (empfohlen)' : 'Nein – alte Fehler landen dann in der neuen Schicht') + '</button></div>' +
        '<button class="btn small" data-a="team-off">Anmeldung ausschalten</button>';
    } else {
      html += '<p class="muted sub">So sieht man später, wer wann an der Kasse war, und ob Ware und Geld zur Schicht passen. In 3 Schritten:</p>' +
        step(!!state.adminCred, 'Eigene Admin-PIN (nicht 1234)', 'pin', 'Festlegen') + step(ready.length > 0, 'Verkäufer anlegen – jeder mit eigener PIN', 'team-add', 'Anlegen') +
        '<button class="btn primary big block" style="margin-top:14px" data-a="team-on"' + (can ? '' : ' disabled') + '>Anmeldung einschalten</button>';
    }
    html += '</div><div class="card"><div class="chart-head"><h2>Verkäufer</h2><button class="btn primary small" data-a="team-add">＋ Anlegen</button></div>' +
      '<p class="muted sub">Spitzname oder Vorname reicht. Wer aufhört, wird ausgeschaltet – alte Berichte behalten den Namen von damals.</p>' +
      (t.list.length ? '<table class="list">' + t.list.map(function (p) {
        var wait = L.pinStatus(t.sec[p.id], Date.now()).locked;
        return '<tr><td><b>' + esc(p.name) + '</b><br>' + (!p.active ? '<span class="pill">ausgeschaltet</span>' : !p.cred ? '<span class="pill warn">braucht neue PIN</span>' : wait ? '<span class="pill warn">kurz gesperrt</span>' : '<span class="pill ok">aktiv</span>') + '</td>' +
          '<td class="r team-btns"><button class="btn small" data-a="team-rename" data-id="' + p.id + '">Name</button> <button class="btn small" data-a="team-pin" data-id="' + p.id + '">Neue PIN</button> ' +
          '<button class="btn small" data-a="team-active" data-id="' + p.id + '">' + (p.active ? 'Ausschalten' : 'Einschalten') + '</button></td></tr>';
      }).join('') + '</table>' : '<p class="muted">Noch niemand angelegt.</p>') + '</div>' +
      '<div class="card"><h2>Gut zu wissen</h2><ul class="steps">' +
      '<li>Eine Anmeldung zeigt nur, <b>wer angemeldet war</b>. Fehlende Ware oder fehlendes Geld gehört immer zur ganzen Schicht.</li>' +
      '<li>PINs werden nie lesbar gespeichert, nur als Prüfwert. Vergessen? „Neue PIN“ vergeben.</li>' +
      '<li>Alles bleibt auf diesem Gerät. Das schützt vor schnellem Schummeln, aber nicht vor jemandem, der das entsperrte iPad und viel Zeit hat. Deshalb: iPad mit Code sperren und wegschließen.</li>' +
      '<li>Backups enthalten Namen und Schicht-Berichte, aber <b>keine PINs</b>. Auf einem neuen Gerät bekommt jeder eine neue PIN.</li></ul></div>';
    return html;
  }
  function nameBox(title, value, check, onOk, max) {
    var d = { name: value };
    function ok() {
      var name = String(d.name || '').replace(/\s+/g, ' ').trim(), err = !name ? 'Bitte etwas eintippen' : check(name);
      if (err) { toast(err, 'bad'); return; }
      closeModal(); onOk(name);
    }
    openModal({
      data: d, submit: ok, focus: 'input',
      render: function () {
        return '<h2>' + esc(title) + '</h2><div class="field"><input type="text" data-bind="name" maxlength="' + (max || 20) + '" autocomplete="off" value="' + esc(d.name) + '"></div>' +
          '<div class="btn-row"><button class="btn" data-a="cancel" style="flex:1">Abbrechen</button><button class="btn primary" data-a="ok" style="flex:1">OK</button></div>';
      },
      on: { ok: ok, cancel: function () { closeModal(); } }
    });
  }
  function nameTaken(id) {
    return function (name) {
      return state.team.list.some(function (p) { return p.id !== id && p.name.toLowerCase() === name.toLowerCase(); }) ? 'Den Namen gibt es schon – bitte etwas dazuschreiben' : '';
    };
  }
  function teamPin(name, cb) { askNewPin({ title: 'PIN für ' + name, hint: name + ' tippt selbst: 4 bis 8 Ziffern, die sonst niemand kennt.' }, cb); }
  function teamLog(note) { adminMove({ type: 'team', note: note }); }
  function addProfile() {
    nameBox('Neuer Verkäufer', '', nameTaken(null), function (name) {
      teamPin(name, function (cred) {
        if (!commit(function () { state.team.list.push({ id: uid(), name: name, active: true, cred: cred }); teamLog('Verkäufer angelegt: ' + name); })) return;
        render(); toast(name + ' angelegt', 'ok');
      });
    });
  }
  function setProfileActive(id, on) {
    var ok = commit(function () {
      var p = profile(id), cur = accShift() && !locked() ? state.shift.ses[ui.op] : null;
      p.active = on;
      if (!on && cur && cur.p === id) endSession('d');
      teamLog((on ? 'Verkäufer eingeschaltet: ' : 'Verkäufer ausgeschaltet: ') + p.name);
    });
    if (!ok) return;
    if (accShift() && !openSession()) ui.op = null; // war gerade an der Kasse → abgemeldet
    render();
  }

  // ---------- Produkte
  function adminProducts() {
    var prods = listed();
    return '<div class="card"><div style="display:flex;align-items:center;margin-bottom:10px"><h2 style="flex:1;margin:0">Produkte & Preise</h2>' +
      '<button class="btn" data-a="prod-catalog" style="margin-right:8px">📦 Aus Katalog</button>' +
      '<button class="btn primary" data-a="prod-new">＋ Neues Produkt</button></div>' +
      (prods.length ? '<table class="list"><tr><th></th><th>Name</th><th class="r">Preis</th><th class="r">Gewinn/Stk</th><th class="r">Lager</th><th>Status</th><th></th></tr>' +
        prods.map(function (p, i) {
          return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b></td>' +
            '<td class="r">' + eur(p.price) + '</td>' +
            '<td class="r">' + (p.cost != null ? eur(p.price - p.cost) : '<span class="muted" title="Einkaufspreis fehlt">–</span>') + '</td>' +
            '<td class="r">' + p.stock + '</td>' +
            '<td>' + (p.active ? '<span class="pill ok">im Verkauf</span>' : '<span class="pill">ausgeblendet</span>') + '</td>' +
            '<td class="r" style="white-space:nowrap">' +
            '<button class="btn small" data-a="prod-up" data-id="' + p.id + '"' + (i === 0 ? ' disabled' : '') + '>↑</button> ' +
            '<button class="btn small" data-a="prod-down" data-id="' + p.id + '"' + (i === prods.length - 1 ? ' disabled' : '') + '>↓</button> ' +
            '<button class="btn small primary" data-a="prod-edit" data-id="' + p.id + '">Bearbeiten</button></td></tr>';
        }).join('') + '</table>' : '<p class="muted">Noch keine Produkte.</p>') +
      '</div><p class="muted">Tipp: Mit ↑ ↓ bestimmst du die Reihenfolge auf dem Verkaufs-Bildschirm. Den Lagerbestand änderst du im Tab „Lager“. ' +
      '„–“ bei Gewinn = Einkaufspreis fehlt (Bearbeiten → Packungs-Rechner).</p>';
  }

  var pendingImage = null; // Callback für Dateiauswahl

  function productEditor(id) {
    var p = id ? product(id) : null;
    var d = {
      name: p ? p.name : '', price: p ? p.price : 0, stock: p ? p.stock : 0,
      active: p ? p.active : true, color: p ? p.color : COLORS[Math.floor(Math.random() * COLORS.length)],
      img: p ? picSrc(p) : null,
      cost: p && p.cost != null ? p.cost : null, pack: p && p.pack ? p.pack : null
    };
    var m = {
      wide: true,
      data: d,
      render: function () {
        var prev = d.img ? '<img src="' + d.img + '" alt="">' : '<div class="ph" style="background:' + esc(d.color) + '">' + esc(initials(d.name || '?')) + '</div>';
        return '<h2>' + (p ? 'Produkt bearbeiten' : 'Neues Produkt') + '</h2>' +
          '<div class="ed-cols"><div class="ed-pic">' +
          '<div class="tile" style="pointer-events:none"><div class="pic">' + prev + '</div></div>' +
          '<button class="btn block small" style="margin-top:8px" data-a="img">📷 Foto / Kamera</button>' +
          '<button class="btn block small" style="margin-top:6px" data-a="web">🔎 Foto im Internet</button>' +
          (d.img ? '<button class="btn block small" style="margin-top:6px" data-a="rot">↻ Drehen</button>' +
            '<button class="btn block small" style="margin-top:6px" data-a="noimg">Foto entfernen</button>' : '') +
          '</div><div class="ed-main">' +
          '<div class="field"><label>Name</label><input type="text" data-bind="name" value="' + esc(d.name) + '" autocomplete="off"></div>' +
          '<div class="field"><label>Verkaufspreis</label><button class="numbox" data-a="price">' + eur(d.price) + '</button></div>' +
          '<div class="field"><label>Einkaufspreis pro Stück (für Gewinn &amp; Einkaufsliste)</label><div class="cost-row">' +
          '<button class="numbox' + (d.cost == null ? ' pending' : '') + '" data-a="cost">' + (d.cost == null ? 'nicht eingetragen' : eur(d.cost)) + '</button>' +
          '<button class="btn" data-a="packcalc">📦 Packungs-Rechner</button></div>' +
          '<div class="hint">' + (d.cost == null ? 'Tipp: Packungs-Rechner – Packungspreis und Stückzahl eingeben.'
            : 'Gewinn pro Stück: <b class="' + (d.price - d.cost < 0 ? 'minus' : 'plus') + '">' + eur(d.price - d.cost) + '</b>' +
              (d.price ? ' (' + Math.round((d.price - d.cost) / d.price * 100) + ' %)' : '')) + '</div></div>' +
          '<div class="field"><label>Stück pro Packung (beim Einkauf)</label><button class="numbox" data-a="pack">' + (d.pack ? d.pack + ' Stück' : 'einzeln') + '</button></div>' +
          (p ? '' : '<div class="field"><label>Anfangs-Bestand im Lager</label><button class="numbox" data-a="stock">' + d.stock + ' Stück</button></div>') +
          '<div class="field"><label>Farbe (wenn kein Foto)</label><div class="btn-row">' + COLORS.map(function (c) {
            return '<button class="btn swatch' + (c === d.color ? ' sel' : '') + '" data-a="color" data-c="' + c + '" style="background:' + c + '"></button>';
          }).join('') + '</div></div>' +
          '<div class="field"><label>Status</label><button class="btn ' + (d.active ? 'ok' : '') + '" data-a="active">' + (d.active ? '✔ Wird verkauft' : 'Ausgeblendet (nicht im Verkauf)') + '</button></div>' +
          '</div></div>' +
          '<div class="btn-row" style="margin-top:10px">' +
          (p ? '<button class="btn bad" data-a="delete">Löschen</button>' : '') +
          '<span style="flex:1"></span>' +
          '<button class="btn" data-a="cancel">Abbrechen</button>' +
          '<button class="btn primary" data-a="save">Speichern</button></div>';
      },
      on: {
        img: function () {
          pendingImage = function (data) { d.img = data; renderModal(); };
          var inp = $('#file-image'); inp.value = ''; inp.click();
        },
        web: function () { webImageSearch(d.name, function (data, name) { d.img = data; if (!String(d.name || '').trim() && name) d.name = name; renderModal(); }); },
        rot: function () { rotateImage(d.img, function (data) { d.img = data; renderModal(); }); },
        noimg: function () { d.img = null; renderModal(); },
        price: function () { numpad({ title: 'Preis', money: true, value: d.price, onOk: function (v) { d.price = v; renderModal(); } }); },
        stock: function () { numpad({ title: 'Anfangs-Bestand', value: d.stock, onOk: function (v) { d.stock = v; renderModal(); } }); },
        cost: function () {
          numpad({ title: 'Einkaufspreis pro Stück', money: true, value: d.cost || 0, onOk: function (v) { d.cost = v > 0 ? v : null; renderModal(); } });
        },
        pack: function () {
          numpad({ title: 'Wie viele Stück sind in einer Packung?', value: d.pack || 1, onOk: function (v) { d.pack = v > 1 ? v : null; renderModal(); } });
        },
        packcalc: function () {
          numpad({
            title: 'Was kostet eine Packung?', money: true, value: 0,
            onOk: function (price) {
              if (!price) return;
              numpad({
                title: 'Wie viele Stück sind in der Packung?', value: d.pack || 0,
                onOk: function (n) {
                  var c = L.costFromPack(price, n);
                  if (c == null) { toast('Bitte die Stückzahl eingeben', 'bad'); return; }
                  d.cost = c; d.pack = n > 1 ? n : null; renderModal();
                  toast(eur(price) + ' ÷ ' + n + ' = ' + eur(c) + ' pro Stück', 'ok');
                }
              });
            }
          });
        },
        color: function (el) { d.color = el.getAttribute('data-c'); renderModal(); },
        active: function () { d.active = !d.active; renderModal(); },
        cancel: function () { closeModal(); },
        delete: function () {
          if (accShift()) { toast('Während einer Schicht bitte nur ausblenden – sonst fehlt das Produkt beim Zählen', 'bad'); return; }
          confirmBox('Produkt löschen?', '„' + esc(p.name) + '“ wird gelöscht. Alte Verkäufe bleiben in den Berichten erhalten.', 'Löschen', function () {
            var ok = commit(function () {
              var q = product(id), used = state.sales.some(function (s) { return s.i.some(function (it) { return it[0] === id; }); });
              if (used) { q.deleted = true; q.active = false; }
              else state.products = state.products.filter(function (x) { return x.id !== id; });
              adminMove({ type: 'prod', pid: id, note: 'gelöscht: ' + q.name });
            });
            if (!ok) return;
            setImg(id, null);
            closeModal(); render(); toast('Gelöscht');
          }, true);
        },
        save: function () {
          var name = String(d.name || '').trim();
          if (!name) { toast('Bitte einen Namen eingeben', 'bad'); return; }
          if (d.price <= 0) { toast('Bitte einen Preis eingeben', 'bad'); return; }
          var target, imgOk = true;
          var ok = commit(function () {
            target = id ? product(id) : null;
            if (!target) {
              target = { id: uid(), name: name, price: d.price, stock: d.stock, active: d.active, color: d.color, cost: d.cost, pack: d.pack };
              state.products.push(target);
              if (d.stock) adminMove({ type: 'in', pid: target.id, qty: d.stock, note: 'Neues Produkt' });
              else adminMove({ type: 'prod', pid: target.id, note: 'neu' });
            } else {
              if (target.price !== d.price) adminMove({ type: 'price', pid: id, from: target.price, to: d.price });
              if (target.active !== d.active) adminMove({ type: 'prod', pid: id, note: d.active ? 'wieder im Verkauf' : 'ausgeblendet' });
              target.name = name; target.price = d.price; target.active = d.active; target.color = d.color;
              target.cost = d.cost; target.pack = d.pack;
            }
            if (!d.img) target.pic = null;
          });
          if (!ok) return;
          if (!d.img || d.img === target.pic) setImg(target.id, null);
          else if (d.img !== getImg(target.id)) imgOk = setImg(target.id, d.img);
          closeModal(); render();
          if (imgOk) toast('Gespeichert', 'ok'); else toast('Gespeichert, aber ohne das neue Foto', 'bad');
        }
      }
    };
    openModal(m);
  }

  function catalogPicker() {
    openModal({
      wide: true,
      render: function () {
        var have = {};
        listed().forEach(function (p) { have[p.name.toLowerCase()] = true; });
        return '<h2>📦 Produkt aus Katalog hinzufügen</h2>' +
          '<p class="muted" style="margin-top:-6px">Antippen zum Hinzufügen. Preis und Bestand danach prüfen.</p>' +
          '<div class="grid">' + CATALOG.map(function (c, i) {
            var exists = have[c.name.toLowerCase()];
            return '<div class="tile' + (exists ? ' empty' : '') + '" data-a="pick" data-i="' + i + '">' +
              '<div class="pic"><img src="' + c.pic + '" alt=""></div><div class="name">' + esc(c.name) + '</div>' +
              '<div class="stock">' + (exists ? 'schon vorhanden' : eur(c.price)) + '</div></div>';
          }).join('') + '</div>' +
          '<div style="margin-top:14px"><button class="btn block" data-a="close">Fertig</button></div>';
      },
      on: {
        pick: function (el) {
          var c = CATALOG[+el.getAttribute('data-i')];
          if (!commit(function () { var p = fromCatalog(c); state.products.push(p); adminMove({ type: 'prod', pid: p.id, note: 'neu aus dem Katalog' }); })) return;
          render(); renderModal(); toast(c.name + ' hinzugefügt', 'ok');
        },
        close: function () { closeModal(); }
      }
    });
  }

  // Produktfotos aus der freien Datenbank Open Food Facts suchen
  function webImageSearch(query, onPick) {
    var d = { q: query || '' };
    var st = { loading: false, error: '', results: null, picking: false };
    function run() {
      var q = String(d.q || '').trim();
      if (!q) { toast('Bitte einen Suchbegriff eingeben', 'bad'); return; }
      st.loading = true; st.error = ''; st.results = null; renderModal();
      var url = 'https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&json=1&page_size=24' +
        '&fields=product_name,brands,quantity,image_front_small_url,image_front_url&search_terms=' + encodeURIComponent(q);
      var tries = 0;
      (function attempt() {
        tries++;
        fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
          st.loading = false;
          st.results = (j.products || []).filter(function (p) { return p.image_front_small_url && p.image_front_url; });
          if (m === topModal()) renderModal();
        }).catch(function () {
          if (tries < 6) { setTimeout(attempt, 800 * tries); return; }
          st.loading = false;
          st.error = navigator.onLine === false ? 'Keine Internetverbindung.' : 'Die Foto-Datenbank antwortet gerade nicht. Bitte gleich nochmal versuchen.';
          if (m === topModal()) renderModal();
        });
      })();
    }
    var m = {
      wide: true,
      data: d,
      focus: 'input[data-bind="q"]',
      render: function () {
        var body;
        if (st.picking) body = '<p class="muted" style="text-align:center;padding:30px">Foto wird geladen…</p>';
        else if (st.loading) body = '<p class="muted" style="text-align:center;padding:30px">Suche läuft…</p>';
        else if (st.error) body = '<p class="minus" style="text-align:center;padding:20px">' + esc(st.error) + '</p>';
        else if (st.results && !st.results.length) body = '<p class="muted" style="text-align:center;padding:20px">Nichts gefunden. Probier einen anderen Begriff (z. B. Marke + Produkt).</p>';
        else if (st.results) body = '<div class="grid">' + st.results.map(function (p, i) {
          return '<div class="tile" data-a="pick" data-i="' + i + '"><div class="pic"><img src="' + esc(p.image_front_small_url) + '" alt="" style="object-fit:contain;background:#fff"></div>' +
            '<div class="name">' + esc(p.product_name || '?') + '</div><div class="stock">' + esc([p.brands, p.quantity].filter(Boolean).join(' · ')) + '</div></div>';
        }).join('') + '</div>';
        else body = '<p class="muted">Gib z. B. „Duplo“ oder „ja Mineralwasser“ ein. Die Fotos kommen aus der freien Datenbank Open Food Facts und werden danach auf dem Gerät gespeichert (funktioniert dann auch offline).</p>';
        return '<h2>🔎 Foto im Internet suchen</h2>' +
          '<div style="display:flex;margin-bottom:12px"><input type="text" data-bind="q" value="' + esc(d.q) + '" autocomplete="off" placeholder="Produkt suchen" ' +
          'class="search-input">' +
          '<button class="btn primary" data-a="search">Suchen</button></div>' + body +
          '<div style="margin-top:14px"><button class="btn block" data-a="close">Abbrechen</button></div>';
      },
      on: {
        search: run,
        pick: function (el) {
          var p = st.results[+el.getAttribute('data-i')];
          st.picking = true; renderModal();
          var img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = function () {
            var data;
            try { data = fitImage(img); } catch (e) { data = null; }
            st.picking = false;
            if (!data) { st.error = 'Dieses Foto lässt sich nicht speichern. Bitte ein anderes nehmen.'; renderModal(); return; }
            closeModal();
            onPick(data, p.product_name);
          };
          img.onerror = function () { st.picking = false; st.error = 'Foto konnte nicht geladen werden.'; renderModal(); };
          img.src = p.image_front_url;
        },
        close: function () { closeModal(); }
      },
      submit: run
    };
    openModal(m);
    if (d.q) run();
  }

  // Ganzes Produkt zeigen (nicht abschneiden), weißer Rand
  function fitImage(img) {
    var c = document.createElement('canvas');
    c.width = 400; c.height = 320;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    var sc = Math.min(c.width * 0.9 / img.width, c.height * 0.9 / img.height);
    var w = img.width * sc, h = img.height * sc;
    ctx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
    return c.toDataURL('image/jpeg', 0.78);
  }

  // Bild verkleinern (spart Speicher und bleibt flüssig)
  function loadImageFile(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var size = 320;
        var s = Math.min(img.width, img.height);
        var c = document.createElement('canvas');
        c.width = size; c.height = Math.round(size * 0.8);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        // mittig zuschneiden (Seitenverhältnis 5:4)
        var sw = s, sh = s * 0.8;
        if (img.width / img.height < 1.25) { sw = img.width; sh = img.width * 0.8; } else { sh = img.height; sw = img.height * 1.25; }
        ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
        cb(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { toast('Bild konnte nicht geladen werden', 'bad'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function rotateImage(data, cb) {
    var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      // um 90° drehen und wieder in 5:4 einpassen
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      var scale = Math.max(c.width / img.height, c.height / img.width);
      ctx.drawImage(img, -img.width * scale / 2, -img.height * scale / 2, img.width * scale, img.height * scale);
      cb(c.toDataURL('image/jpeg', 0.72));
    };
    img.src = data;
  }

  // ---------- Lager
  function adminStock() {
    var prods = listed();
    var moves = state.moves.slice(-40).reverse();
    var typeLabel = { 'in': 'Ware rein', fix: 'Korrektur', count: 'Inventur', open: 'Zählung', waste: 'Abschreibung', back: 'Storno', prod: 'Produkt', team: 'Team', price: 'Preis', cash: 'Kasse', check: 'Kontrolle' };
    return '<div class="card"><h2>Lagerbestand</h2>' +
      '<p class="muted" style="margin-top:-6px">„Ware rein“ = neu eingekaufte Ware dazurechnen. „Korrigieren“ = den echten, gezählten Bestand eintragen (während einer Schicht steht das danach unter „Noch zu klären“). „Abschreiben“ = kaputt, abgelaufen oder genehmigt verschenkt.</p>' +
      '<table class="list"><tr><th></th><th>Produkt</th><th class="r">Bestand</th><th></th></tr>' +
      prods.map(function (p) {
        return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b>' + (p.active ? '' : ' <span class="pill">ausgeblendet</span>') + '</td>' +
          '<td class="r"><b class="' + (p.stock <= 0 ? 'minus' : '') + '">' + p.stock + '</b></td>' +
          '<td class="r" style="white-space:nowrap"><button class="btn small ok" data-a="stock-in" data-id="' + p.id + '">＋ Ware rein</button> ' +
          '<button class="btn small" data-a="stock-fix" data-id="' + p.id + '">Korrigieren</button> ' +
          '<button class="btn small" data-a="stock-waste" data-id="' + p.id + '">Abschreiben</button></td></tr>';
      }).join('') + '</table></div>' +
      '<div class="card"><h2>Letzte Änderungen</h2>' + (moves.length ? '<table class="list">' + moves.map(function (m) {
        var what;
        if (m.type === 'price') what = esc(pName(m.pid)) + ': ' + eur(m.from) + ' → ' + eur(m.to);
        else if (m.type === 'cash') what = (m.amt < 0 ? 'Geld entnommen ' : 'Geld eingelegt ') + eur(Math.abs(m.amt)) + (m.note ? ' – ' + esc(m.note) : '');
        else if (m.type === 'void') what = 'Verkauf storniert (' + eur(m.amt) + ')';
        else if (m.type === 'check') what = 'Spontan-Kontrolle der Kasse: ' + diffPill(m.amt);
        else if (m.type === 'team') what = esc(m.note);
        else if (m.type === 'prod') what = esc(pName(m.pid)) + ' <small class="muted">' + esc(m.note) + '</small>';
        else what = esc(pName(m.pid)) + ': <span class="' + (m.qty < 0 ? 'minus' : 'plus') + '">' + (m.qty > 0 ? '+' : '') + m.qty + '</span>' + (m.note ? ' <small class="muted">' + esc(m.note) + '</small>' : '');
        return '<tr><td style="white-space:nowrap"><small>' + fmtDT(m.t) + '</small></td><td>' + (typeLabel[m.type] || (m.type === 'void' ? 'Storno' : m.type)) + '</td><td>' + what + '</td></tr>';
      }).join('') + '</table>' : '<p class="muted">Noch nichts.</p>') + '</div>';
  }

  // ---------- Verkäufe
  function adminSales() {
    var list = state.sales.slice(-150).reverse(), shs = {};
    state.shifts.concat(state.shift || []).forEach(function (sh) { if (sh.ses) shs[sh.id] = sh.ses; });
    function seller(s) { var e = s.o != null && shs[s.s] ? shs[s.s][s.o] : null; return e ? '<br><small class="muted">👤 ' + esc(e.n) + '</small>' : ''; }
    return '<div class="card"><h2>Verkäufe (die letzten 150)</h2>' +
      '<p class="muted" style="margin-top:-6px">Falsch gebuchte Verkäufe kann nur Herr Putz stornieren. Die Ware wird dann wieder ins Lager gebucht.</p>' +
      (list.length ? '<table class="list"><tr><th>Zeit</th><th>Artikel</th><th class="r">Summe</th><th class="r">Gegeben</th><th></th></tr>' +
        list.map(function (s) {
          return '<tr' + (s.voided ? ' style="opacity:.45;text-decoration:line-through"' : '') + '><td style="white-space:nowrap"><small>' + fmtDT(s.t) + '</small>' + seller(s) + '</td><td>' + itemsText(s.i) + '</td>' +
            '<td class="r"><b>' + eur(s.tot) + '</b></td><td class="r">' + eur(s.giv) + '</td>' +
            '<td class="r">' + (s.voided ? 'storniert' : '<button class="btn small" data-a="void" data-id="' + s.id + '">Storno</button>') + '</td></tr>';
        }).join('') + '</table>' : '<p class="muted">Noch keine Verkäufe.</p>') + '</div>';
  }

  function saleById(id) {
    for (var i = state.sales.length - 1; i >= 0; i--) if (state.sales[i].id === id) return state.sales[i];
    return null;
  }
  // Wurde das Produkt nach dem Verkauf schon gezählt, stimmt der Bestand bereits – dann darf ein Storno ihn nicht nochmal erhöhen.
  function countedSince(p, t) { return t < (p.cnt || 0); }
  function voidSale(id) {
    var s = saleById(id);
    if (!s || s.voided) return;
    var closed = !state.shift || state.shift.id !== s.s;
    var back = 0, kept = 0;
    s.i.forEach(function (it) { var p = product(it[0]); if (p) { if (countedSince(p, s.t)) kept += it[1]; else back += it[1]; } });
    confirmBox('Verkauf stornieren?', 'Verkauf vom ' + fmtDT(s.t) + ' über ' + eur(s.tot) + ' wird storniert.' +
      (back ? ' ' + back + ' Stück werden zurück ins Lager gebucht.' : '') +
      (kept ? ' Bei ' + kept + ' Stück bleibt der Bestand, weil seitdem schon gezählt wurde.' : '') +
      (closed ? '<br><br><b>Hinweis:</b> Diese Schicht ist schon abgeschlossen – ihr Bericht bleibt unverändert. Gibst du jetzt Geld zurück, trag es unter „Einstellungen → Kasse“ als Entnahme ein.' : ''), 'Stornieren', function () {
      var ok = commit(function () {
        var x = saleById(id), own = !!state.shift && state.shift.id === x.s;
        x.voided = Date.now(); x.vo = 'a';
        x.i.forEach(function (it) {
          var p = product(it[0]), counted = p && countedSince(p, x.t);
          if (!p) return;
          if (!counted) p.stock += it[1];
          // Damit die Rechnung der offenen Schicht aufgeht: Storno aus einer alten Schicht = +, nach einer Zählung in dieser Schicht = −
          if (state.shift && !counted && !own) adminMove({ type: 'back', pid: p.id, qty: it[1], note: 'Storno aus früherer Schicht' });
          if (own && counted) {
            adminMove({ type: 'back', pid: p.id, qty: -it[1], note: 'schon mitgezählt', sale: id });
            // Der automatische Ausgleich kann trotz fehlender Rückgabe aufgehen. Getrennt zur Prüfung vormerken.
            var list = state.shift.countedVoids || (state.shift.countedVoids = []);
            list.push([p.id, p.name, it[1]]);
          }
        });
        adminMove({ type: 'void', amt: x.tot, sale: x.id, s: x.s });
      });
      if (ok) { render(); toast('Storniert'); }
    }, true);
  }
  // ---------- Lager-Änderungen (nur Admin)
  function addStock(id, v, note) {
    if (!commit(function () { product(id).stock += v; adminMove({ type: 'in', pid: id, qty: v, note: note }); })) return;
    render(); toast('+' + v + ' ' + pName(id) + (note ? ' im Lager' : ''), 'ok');
  }
  var WASTE = ['Beschädigt', 'Abgelaufen', 'Verschenkt (genehmigt)'];
  function wasteStock(id) {
    function book(v, why) {
      if (!commit(function () { product(id).stock -= v; adminMove({ type: 'waste', pid: id, qty: -v, note: why }); })) return;
      closeModal(); render(); toast('−' + v + ' ' + pName(id) + ' abgeschrieben', 'ok');
    }
    numpad({
      title: pName(id) + ': Wie viele abschreiben?', required: true,
      onOk: function (v) {
        if (!v) return;
        openModal({
          render: function () {
            return '<h2>Warum?</h2><p class="muted" style="margin-top:-6px">' + v + '× ' + esc(pName(id)) + ' – steht mit Grund im Bericht.</p>' +
              WASTE.map(function (w, i) { return '<button class="btn block" style="margin-bottom:8px" data-a="why" data-i="' + i + '">' + w + '</button>'; }).join('') +
              '<button class="btn block" style="margin-bottom:8px" data-a="other">Anderer Grund …</button><button class="btn light block" data-a="cancel">Abbrechen</button>';
          },
          on: {
            why: function (el) { book(v, WASTE[+el.getAttribute('data-i')]); },
            other: function () { nameBox('Grund', '', function () { return ''; }, function (t) { book(v, t); }, 60); },
            cancel: function () { closeModal(); }
          }
        });
      }
    });
  }

  // ---------- Einstellungen
  function storageUsed() {
    var n = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('kiosk-') === 0) n += (localStorage.getItem(k) || '').length;
      }
    } catch (e) { /* ignore */ }
    return n * 2; // UTF-16
  }

  function adminSettings() {
    var used = storageUsed();
    var pct = Math.min(100, Math.round(used / (5 * 1024 * 1024) * 100));
    var st = state.settings;
    return '<div class="card"><h2>Kasse</h2>' +
      '<p class="muted" style="margin-top:-6px">Wenn du Geld aus der Kasse nimmst (z. B. für den Tresor) oder Wechselgeld reinlegst, trag es hier ein – sonst zeigt die nächste Schicht eine falsche Differenz.</p>' +
      '<p>Soll in der Kasse jetzt: <b>' + (state.shift ? eur(shiftSummary(state.shift).expected) : (state.cashExpected == null ? 'noch unbekannt' : eur(state.cashExpected))) + '</b></p>' +
      '<div class="btn-row"><button class="btn" data-a="cash-out">− Geld entnehmen</button><button class="btn" data-a="cash-in">＋ Geld einlegen</button></div></div>' +

      '<div class="card"><h2>Regeln</h2>' +
      '<div class="field"><label>Lager zählen beim Schichtende</label>' + (teamOn() ? '<p style="margin:0">✔ Immer an, solange die Anmeldung mit PIN eingeschaltet ist</p></div>' :
      '<button class="btn ' + (st.requireStockCount ? 'ok' : '') + '" data-a="toggle" data-k="requireStockCount">' +
      (st.requireStockCount ? '✔ Pflicht (empfohlen)' : 'Aus') + '</button></div>') +
      '<div class="field"><label>Schüler sehen die Kassen-Differenz nach dem Zählen</label><button class="btn ' + (st.showDiffToSellers ? 'ok' : '') + '" data-a="toggle" data-k="showDiffToSellers">' +
      (st.showDiffToSellers ? '✔ Ja' : 'Nein (empfohlen – ehrlicheres Zählen)') + '</button></div>' +
      '<div class="field"><label>„Wenig auf Lager“-Warnung ab</label><button class="numbox" style="max-width:200px" data-a="lowstock">' + st.lowStock + ' Stück</button></div></div>' +

      '<div class="card"><h2>⏰ Pausenzeiten</h2>' +
      '<p class="muted" style="margin-top:-6px">Für die Statistik „Umsatz pro Pause“.</p>' +
      '<p>' + ((st.breaks || []).length ? st.breaks.map(function (b) { return '<b>' + esc(b.name) + '</b> ' + esc(b.from) + '–' + esc(b.to); }).join(' · ') : 'Keine Pausen eingetragen') + '</p>' +
      '<button class="btn" data-a="breaks">Pausenzeiten ändern</button></div>' +

      '<div class="card"><h2>Admin-PIN</h2><button class="btn primary" data-a="pin">PIN ändern</button>' +
      '<p class="muted">Nach 5 falschen Versuchen ist der Admin-Bereich 5 Minuten gesperrt. Ohne Tippen sperrt er sich nach 2 Minuten von selbst.</p></div>' +

      '<div class="card"><h2>💾 Backup</h2>' +
      '<p class="muted" style="margin-top:-6px">Alle Daten sind nur auf diesem iPad. Mach einmal pro Woche ein Backup und speichere es in „Dateien“ oder schick es dir per Mail. PINs sind nicht im Backup, Namen und Schicht-Berichte schon.</p>' +
      '<p>Letztes Backup: <b>' + (state.lastBackup ? fmtDT(state.lastBackup) : 'noch nie') + '</b></p>' +
      '<div class="btn-row"><button class="btn primary" data-a="export">⬇ Backup speichern</button><button class="btn" data-a="import">⬆ Backup laden</button></div>' +
      '<p class="muted">Speicher belegt: ' + (used / 1024 / 1024).toFixed(2) + ' MB von ca. 5 MB (' + pct + ' %)</p>' +
      '<div class="btn-row"><button class="btn" data-a="purge">Verkäufe älter als 90 Tage löschen</button></div></div>' +

      '<div class="card"><h2>🛟 Sicherheitskopien</h2>' +
      '<p class="muted" style="margin-top:-6px">Das iPad speichert jeden Tag automatisch eine Kopie (die letzten 7 Tage) und vor jedem Löschen. ' +
      'So lassen sich Fehler rückgängig machen. Die Kopien liegen auch auf diesem iPad – deshalb trotzdem jede Woche ein Backup speichern.</p>' +
      '<div id="snap-list"><p class="muted">Wird geladen…</p></div></div>' +

      '<div class="card"><h2>🔒 Datenschutz</h2><p class="muted" style="margin-top:-6px">Was gespeichert wird und wer es sieht.</p>' +
      '<button class="btn" data-a="privacy">Datenschutz-Info anzeigen</button></div>' +

      fxCard() +

      '<div class="card"><h2>Gefahrenzone</h2><button class="btn bad" data-a="reset">Alles löschen & neu anfangen</button>' +
      '<p class="muted">Vorher wird automatisch eine Sicherheitskopie gespeichert. Sollen die Daten wirklich komplett weg (z. B. am Schuljahresende), danach auch „Alle Kopien löschen“ tippen.</p></div>' +
      '<p class="muted" style="text-align:center">SnackPilot · Version 3.1</p>';
  }

  var FX_OPTS = [['auto', 'Automatisch'], ['full', 'Voll'], ['lite', 'Sparsam'], ['off', 'Aus']];
  var FX_NAMES = { full: 'Voll', lite: 'Sparsam', off: 'Aus' };
  function fxCard() {
    var cur = state.settings.fx || 'auto', inf = fx('info') || {};
    var now = inf.reduced ? 'Aus, weil am Gerät „Bewegung reduzieren“ an ist'
      : inf.detected ? 'erkannt: ' + FX_NAMES[inf.detected] + (inf.ms ? ' (' + Math.round(inf.ms) + ' ms pro Bild)' : '') : 'misst gerade …';
    return '<div class="card"><h2>✨ Effekte</h2>' +
      '<p class="muted" style="margin-top:-6px">Leucht- und Bewegungs-Effekte. „Automatisch“ misst, wie schnell das Gerät ist, und schaltet bei Ruckeln von selbst auf „Sparsam“.</p>' +
      '<div class="seg" data-ind="fx">' + FX_OPTS.map(function (o) {
        return '<button class="' + (cur === o[0] ? 'on' : '') + '" data-a="fx-level" data-v="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '<i class="ind"></i></div>' +
      (cur === 'auto' ? '<p class="muted small-note" style="margin:0">Automatisch – ' + now + '</p>' : '') + '</div>';
  }

  function cashMove(sign) {
    numpad({
      title: sign < 0 ? 'Wie viel Geld wurde entnommen?' : 'Wie viel Geld wurde eingelegt?', money: true, value: 0,
      onOk: function (v) {
        if (!v) return;
        var amt = sign * v;
        var ok = commit(function () {
          if (state.shift) {
            state.shift.cash = state.shift.cash || [];
            state.shift.cash.push({ t: Date.now(), amt: amt, o: 'a' });
          } else if (state.cashExpected != null) {
            state.cashExpected += amt;
          }
          adminMove({ type: 'cash', amt: amt });
        });
        if (ok) { render(); toast('Eingetragen', 'ok'); }
      }
    });
  }

  function changePin(after, forced) {
    askNewPin({ title: 'Neue Admin-PIN', hint: '4 bis 8 Ziffern, am besten 6. Nur für Herrn Putz.', forced: forced }, function (cred) {
      if (!commit(function () { state.adminCred = cred; delete state.pin; teamLog('Admin-PIN geändert'); })) return;
      render(); toast('PIN geändert', 'ok');
      if (after) after();
    });
  }

  function allImages() {
    var imgs = {};
    state.products.forEach(function (p) { var i = getImg(p.id); if (i) imgs[p.id] = i; });
    return imgs;
  }
  function markBackup() {
    if (!commit(function () { state.lastBackup = Date.now(); }, 'Die Backup-Datei ist fertig, aber das Datum konnte nicht gespeichert werden.')) return;
    render(); toast('💾 Backup gespeichert', 'ok');
  }
  function exportBackup() {
    var data = JSON.parse(JSON.stringify(state));
    delete data.pin; delete data.adminCred; delete data.sec; // PINs gehören nicht in die Datei, auch nicht als Prüfwert
    data.team = { on: data.team.on, sec: {}, list: data.team.list.map(function (p) { return { id: p.id, name: p.name, active: p.active }; }) };
    var json = JSON.stringify({ app: 'schulkiosk', exported: Date.now(), data: data, images: allImages() });
    var name = 'kiosk-backup-' + dayKey(Date.now()) + '.json';
    try {
      var blob = new Blob([json], { type: 'application/json' });
      if (navigator.canShare && window.File) {
        var file = new File([blob], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: name }).then(markBackup, function () { /* abgebrochen */ });
          return;
        }
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 1000);
      markBackup();
    } catch (e) {
      infoBox('Backup', '<p>Kopiere diesen Text und speichere ihn z. B. in einer Notiz:</p><textarea class="copy-box">' + esc(json) + '</textarea>');
      markBackup();
    }
  }

  // Geladene Daten: PINs, Sperren und Anmelde-Pflicht dieses Geräts bleiben. Profile werden zusammengeführt.
  function keepAuth(next) {
    var cur = state, ids = {}, own = {};
    if (!pinIsDefault() || !(next.adminCred || (next.pin && next.pin !== START_PIN))) {
      delete next.pin; delete next.adminCred;
      if (cur.adminCred) next.adminCred = cur.adminCred; else next.pin = cur.pin;
    }
    next.sec = cur.sec;
    var team = next.team || { on: false, list: [], sec: {} };
    cur.team.list.forEach(function (p) { own[p.id] = p; });
    var list = team.list.map(function (p) {
      ids[p.id] = true;
      return own[p.id] || { id: p.id, name: p.name, active: p.active, cred: p.cred || null };
    });
    next.team = { on: !!(team.on || cur.team.on), list: list.concat(cur.team.list.filter(function (p) { return !ids[p.id]; })), sec: cur.team.sec };
    return next;
  }
  // Alle Daten austauschen. Erst wenn der neue Stand sicher gespeichert ist, verschwinden die alten Fotos.
  function replaceState(next, images) {
    if (!commit(function () { state = next; normalize(); })) return false;
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('kiosk-') === 0 && k !== DATA_KEY) keys.push(k); }
    keys.forEach(function (x) { localStorage.removeItem(x); });
    imgCache = {};
    for (var id in (images || {})) setImg(id, images[id]);
    ui.cart = {}; ui.cartOrder = []; ui.op = null; ui.cartOp = null; ui.flow = null;
    return true;
  }
  function afterLoad(msg) {
    render(); toast(msg, 'ok');
    if (state.team.on && pinIsDefault()) changePin(null, true);
  }

  function importBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      var obj;
      try { obj = JSON.parse(r.result); } catch (e) { toast('Das ist keine gültige Backup-Datei', 'bad'); return; }
      if (!obj || obj.app !== 'schulkiosk' || !obj.data) { toast('Das ist keine Kiosk-Backup-Datei', 'bad'); return; }
      confirmBox('Backup laden?', 'Backup vom ' + fmtDT(obj.exported) + ' laden? <b>Alle aktuellen Daten auf diesem iPad werden ersetzt.</b> ' +
        '(Vorher wird automatisch eine Sicherheitskopie gespeichert.)', 'Laden', function () {
        snapshot('import', 'Vor „Backup laden“', function () {
          if (replaceState(keepAuth(obj.data), obj.images)) afterLoad('Backup geladen');
        });
      }, true);
    };
    r.readAsText(file);
  }
  // ------------------------------------------------------------------ Erste Schritte (Checkliste für Herrn Putz)
  function setupItems() {
    var prods = listed().filter(function (p) { return p.active; });
    return [
      { done: !pinIsDefault(), text: 'Eigene Admin-PIN festlegen', a: 'pin' },
      { done: state.team.on, text: 'Verkäufer anlegen und Anmeldung mit PIN einschalten', a: 'tab', tab: 'team' },
      { done: !!state.setup.breaksOk, text: 'Pausenzeiten prüfen (für die Statistik)', a: 'breaks' },
      { done: listed().some(function (p) { return p.stock > 0; }), text: 'Lagerbestand eintragen („Ware rein“)', a: 'tab', tab: 'stock' },
      { done: prods.length > 0 && prods.every(function (p) { return p.cost != null; }), text: 'Einkaufspreise eintragen (für Gewinn & Einkaufsliste)', a: 'tab', tab: 'products' },
      { done: !!state.setup.practiced, text: 'Übungsmodus mit den Schülern ausprobieren', a: 'practice' },
      { done: !!state.lastBackup, text: 'Erstes Backup speichern', a: 'export' }
    ];
  }
  function setupCard() {
    var items = setupItems();
    var done = items.filter(function (i) { return i.done; }).length;
    if (done === items.length || state.setup.hidden) return '';
    return '<div class="card"><div class="chart-head"><h2>🚀 Erste Schritte</h2><span class="pill">' + done + ' von ' + items.length + ' erledigt</span></div>' +
      '<p class="muted sub">Einmal einrichten – danach läuft alles von allein.</p>' +
      items.map(function (i) {
        return '<div class="setup-item' + (i.done ? ' done' : '') + '"><span class="chk">' + (i.done ? '✅' : '⬜') + '</span><span class="t">' + i.text + '</span>' +
          (i.done ? '' : '<button class="btn small" data-a="' + i.a + '"' + (i.tab ? ' data-tab="' + i.tab + '"' : '') + '>Los</button>') + '</div>';
      }).join('') +
      '<div style="text-align:right;margin-top:6px"><button class="linkbtn" data-a="setup-hide">Ausblenden</button></div></div>';
  }

  // ------------------------------------------------------------------ Spontan-Kontrolle
  function renderCheck() {
    return topBar('🔎 Spontan-Kontrolle', '<button class="btn light small" data-a="check-cancel">Abbrechen</button>') +
      '<div class="page"><div class="card"><h2>🔎 Spontan-Kontrolle: Geld zählen</h2>' +
      '<p class="muted" style="margin-top:-6px">Zählt jetzt sofort das ganze Geld in der Kasse. Die App vergleicht es mit dem, was laut Verkäufen drin sein muss.</p>' +
      renderCounter(ui.flow.counts) + '</div>' +
      '<button class="btn primary big block" data-a="check-confirm">✔ Ergebnis anzeigen</button></div>';
  }
  function checkResultHtml(c) {
    var verdict = c.diff === 0 ? '<p class="big-ok">✅ Stimmt genau.</p>'
      : c.diff < 0 ? '<p class="minus" style="font-size:19px">⚠ Es fehlt Geld.</p>'
      : '<p class="warn-text" style="font-size:19px">Es ist mehr Geld da als erwartet – vielleicht falsches Rückgeld gegeben.</p>';
    return verdict + '<table class="list">' +
      '<tr><td>Soll in der Kasse (jetzt)</td><td class="r">' + eur(c.expected) + '</td></tr>' +
      '<tr><td>Gezählt</td><td class="r">' + eur(c.counted) + '</td></tr>' +
      '<tr><td><b>Differenz</b></td><td class="r">' + diffPill(c.diff) + '</td></tr></table>' +
      '<p class="muted">Das Ergebnis steht auch im Schicht-Bericht.</p>';
  }

  // ------------------------------------------------------------------ Diagramme (leicht für ältere iPads: nur HTML + CSS)
  var RANGES = [['w', 'Diese Woche'], ['7', '7 Tage'], ['30', '30 Tage'], ['all', 'Alles']];
  function keyDate(key) { var p = key.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmtDay(key) { var p = key.split('-'); return WD[(keyDate(key).getDay() + 6) % 7] + ' ' + p[2] + '.' + p[1] + '.'; }
  function shortDay(key) { var p = key.split('-'); return p[2] + '.' + p[1] + '.'; }
  function shortEur(c) { return c % 100 === 0 ? (c / 100) + ' €' : eur(c); }
  function pct(v) { return (Math.round(v * 10) / 10) + '%'; }

  // Säulen: data = [{ label, value, tip }]
  function colChart(data, money) {
    var max = 0;
    data.forEach(function (d) { if (d.value > max) max = d.value; });
    var sc = L.niceScale(max);
    var grid = '';
    for (var v = 0; v <= sc.max; v += sc.step) grid += '<div class="gl" style="bottom:' + pct(v / sc.max * 100) + '"><span>' + (money ? shortEur(v) : v) + '</span></div>';
    var n = data.length, every = Math.max(1, Math.ceil(n / 6)), cols = '', xl = '';
    data.forEach(function (d, i) {
      cols += '<div class="col" data-a="tip" data-tip="' + esc(d.tip) + '"><div class="bar" style="height:' + pct(d.value / sc.max * 100) + '"></div></div>';
      xl += '<div class="xl' + (i === n - 1 && n > 1 ? ' last' : '') + '">' + ((n - 1 - i) % every === 0 ? '<span>' + esc(d.label) + '</span>' : '') + '</div>';
    });
    return '<div class="cchart"><div class="plot">' + grid + '<div class="cols">' + cols + '</div></div><div class="xls">' + xl + '</div></div>';
  }
  // Balken quer: data = [{ label, value, text, tip }]
  function hBars(data) {
    var max = 0;
    data.forEach(function (d) { if (d.value > max) max = d.value; });
    return '<div class="hbars">' + data.map(function (d) {
      var w = max && d.value > 0 ? Math.max(1, d.value / max * 100) : 0;
      return '<div class="hrow" data-a="tip" data-tip="' + esc(d.tip) + '"><div class="hl">' + esc(d.label) + '</div>' +
        '<div class="ht"><div class="hb" style="width:' + pct(w) + '"></div></div><div class="hv">' + esc(d.text) + '</div></div>';
    }).join('') + '</div>';
  }
  function table(head, rows) {
    return '<table class="list"><tr>' + head.map(function (h, i) { return '<th' + (i ? ' class="r"' : '') + '>' + h + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (i ? ' class="r"' : '') + '>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }
  function chartCard(id, title, sub, pre, chartHtml, tableHtml, hint) {
    var tbl = !!ui.statTable[id];
    return '<div class="card chart" data-chart="' + id + '"><div class="chart-head"><h2>' + title + '</h2>' +
      '<button class="btn small light" data-a="stat-table" data-c="' + id + '">' + (tbl ? '📊 Diagramm' : '📋 Tabelle') + '</button></div>' +
      (sub ? '<p class="muted sub">' + sub + '</p>' : '') + (pre || '') +
      (tbl ? tableHtml : '<div class="readout">' + (hint || 'Tippe auf einen Balken für Details.') + '</div>' + chartHtml) + '</div>';
  }
  function stat(label, value, sub, cls) {
    return '<div class="stat"><div class="l">' + label + '</div><div class="v ' + (cls || '') + '">' + value + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>';
  }

  // ------------------------------------------------------------------ Statistik
  function adminStats() {
    var now = Date.now();
    var from = L.rangeStart(ui.statRange, now);
    var sales = from ? L.salesInRange(state.sales, from, Infinity) : state.sales;
    var st = L.statsFor(sales, { breaks: state.settings.breaks || [] });
    var shifts = state.shifts.filter(function (s) { return s.start >= from; });
    var loss = 0;
    shifts.forEach(function (sh) { loss += L.shiftLoss(sh, priceOf).loss; });
    var margin = st.costedRevenue ? Math.round(st.profit / st.costedRevenue * 100) : 0;
    var html = '<div class="seg" data-ind="range">' + RANGES.map(function (r) {
      return '<button class="' + (ui.statRange === r[0] ? 'on' : '') + '" data-a="stat-range" data-r="' + r[0] + '">' + r[1] + '</button>';
    }).join('') + '<i class="ind"></i></div>' +
      '<div class="stats">' +
      stat('Umsatz', eur(st.revenue), plural(st.count, 'Verkauf', 'Verkäufe')) +
      stat('Ø pro Verkauf', eur(st.avg), '') +
      stat('Gewinn', st.costedRevenue ? eur(st.profit) : '–',
        st.costedRevenue ? (st.profitKnown ? 'Marge ' + margin + ' %' : 'nur Produkte mit Einkaufspreis') : 'Einkaufspreise fehlen') +
      stat('Fehlbetrag (Geld + Ware)', eur(loss), plural(shifts.length, 'Schicht', 'Schichten'), loss > 0 ? 'minus' : '') +
      '</div>';
    if (!st.count) html += '<div class="card"><p class="muted">Keine Verkäufe in diesem Zeitraum.</p></div>';
    else html += chartDays(st) + chartWeekday(st) + chartBreaks(st) + chartTop(st);
    return html + chartDiffs(from) + repeatCard(shifts);
  }

  function chartDays(st) {
    var weekly = st.days.length > 31, data;
    if (weekly) {
      var map = {}, keys = [];
      st.days.forEach(function (d) {
        var wk = L.weekKey(keyDate(d.key).getTime());
        if (!map[wk]) { map[wk] = { key: wk, sum: 0, count: 0, days: 0 }; keys.push(wk); }
        map[wk].sum += d.sum; map[wk].count += d.count; map[wk].days++;
      });
      data = keys.map(function (k) {
        var w = map[k];
        return { key: k, label: shortDay(k), value: w.sum, count: w.count,
          tip: 'Woche ab ' + fmtDay(k) + ': ' + eur(w.sum) + ' · ' + plural(w.count, 'Verkauf', 'Verkäufe') + ' an ' + plural(w.days, 'Tag', 'Tagen') };
      });
    } else {
      data = st.days.map(function (d) {
        return { key: d.key, label: shortDay(d.key), value: d.sum, count: d.count, tip: fmtDay(d.key) + ': ' + eur(d.sum) + ' · ' + plural(d.count, 'Verkauf', 'Verkäufe') };
      });
    }
    var best = data.slice().sort(function (a, b) { return b.value - a.value; })[0];
    return chartCard('days', weekly ? 'Umsatz pro Woche' : 'Umsatz pro Verkaufstag',
      'Bester ' + (weekly ? 'Woche ab ' : 'Tag: ') + fmtDay(best.key) + ' mit ' + eur(best.value), '',
      colChart(data, true),
      table([weekly ? 'Woche ab' : 'Tag', 'Umsatz', 'Verkäufe'], data.map(function (d) { return [fmtDay(d.key), eur(d.value), d.count]; })),
      'Tippe auf eine Säule für Details.');
  }

  function chartWeekday(st) {
    var rows = [];
    st.byWeekday.forEach(function (w, i) { if (i < 5 || w.days) rows.push({ i: i, w: w }); });
    var best = rows.slice().sort(function (a, b) { return b.w.avg - a.w.avg; })[0];
    var data = rows.map(function (r) {
      return { label: WD_LONG[r.i], value: r.w.avg, text: r.w.days ? eur(r.w.avg) : '–',
        tip: WD_LONG[r.i] + ': Ø ' + eur(r.w.avg) + ' pro Tag (' + plural(r.w.days, 'Tag', 'Tage') + ', zusammen ' + eur(r.w.sum) + ')' };
    });
    return chartCard('weekday', 'Ø Umsatz pro Wochentag', best && best.w.avg ? 'Am meisten los: ' + WD_LONG[best.i] + ' (Ø ' + eur(best.w.avg) + ')' : '', '',
      hBars(data),
      table(['Wochentag', 'Ø pro Tag', 'Tage', 'Zusammen'], rows.map(function (r) { return [WD_LONG[r.i], eur(r.w.avg), r.w.days, eur(r.w.sum)]; })));
  }

  function chartBreaks(st) {
    var brs = state.settings.breaks || [];
    var link = ' <button class="linkbtn" data-a="breaks">Pausenzeiten ändern</button>';
    if (!brs.length) {
      var data = st.slots.map(function (s) {
        var end = L.parseHM(s.key) + 15;
        var endTxt = pad(Math.floor(end / 60)) + ':' + pad(end % 60);
        return { label: s.key, value: s.sum, count: s.count, tip: s.key + '–' + endTxt + ' Uhr: ' + eur(s.sum) + ' · ' + plural(s.count, 'Verkauf', 'Verkäufe') };
      });
      return chartCard('breaks', 'Umsatz nach Uhrzeit', 'In 15-Minuten-Schritten. Mit Pausenzeiten siehst du es pro Pause.' + link, '',
        colChart(data, true), table(['Uhrzeit', 'Umsatz', 'Verkäufe'], data.map(function (d) { return [d.label, eur(d.value), d.count]; })));
    }
    var rows = st.breaks.map(function (b) { return { name: b.name, time: b.from + '–' + b.to, sum: b.sum, count: b.count }; });
    if (st.outside.count) rows.push({ name: 'Andere Zeit', time: 'außerhalb der Pausen', sum: st.outside.sum, count: st.outside.count });
    return chartCard('breaks', 'Umsatz pro Pause', brs.map(function (b) { return esc(b.name) + ' ' + esc(b.from) + '–' + esc(b.to); }).join(' · ') + link, '',
      hBars(rows.map(function (r) {
        return { label: r.name, value: r.sum, text: eur(r.sum), tip: r.name + ' (' + r.time + '): ' + eur(r.sum) + ' · ' + plural(r.count, 'Verkauf', 'Verkäufe') };
      })),
      table(['Pause', 'Zeit', 'Umsatz', 'Verkäufe'], rows.map(function (r) { return [esc(r.name), r.time, eur(r.sum), r.count]; })));
  }

  function chartTop(st) {
    var data = st.top.slice(0, 10).map(function (t) {
      return { label: pName(t.pid), value: t.qty, text: t.qty + ' Stk',
        tip: pName(t.pid) + ': ' + t.qty + ' Stück · ' + eur(t.sum) + ' Umsatz' + (t.profitKnown ? ' · ' + eur(t.profit) + ' Gewinn' : ' · Gewinn unbekannt (kein Einkaufspreis)') };
    });
    return chartCard('top', '🏆 Bestseller', st.top.length > 10 ? 'Die 10 meistverkauften Produkte (alle in der Tabelle)' : 'Nach verkaufter Stückzahl', '',
      hBars(data),
      table(['Produkt', 'Stück', 'Umsatz', 'Gewinn'], st.top.map(function (t) {
        return [esc(pName(t.pid)), t.qty, eur(t.sum), t.profitKnown ? eur(t.profit) : '–'];
      })));
  }

  function chartDiffs(from) {
    var tr = L.diffTrend(state.shifts, priceOf);
    var head;
    if (!state.shifts.length) head = '<p class="muted">Noch keine abgeschlossenen Schichten.</p>';
    else if (!tr.enough) head = '<p class="muted">Für einen Trend braucht es mindestens 6 Schichten (bisher ' + state.shifts.length + ').</p>';
    else {
      var same = tr.recent === tr.early, better = tr.recent < tr.early;
      head = '<div class="trend"><div>Fehlbetrag pro Schicht: früher Ø <b>' + eur(tr.early) + '</b> → jetzt Ø <b>' + eur(tr.recent) + '</b></div>' +
        '<span class="pill ' + (same ? '' : better ? 'ok' : 'bad') + '">' + (same ? '= gleich' : better ? '↓ weniger als früher' : '↑ mehr als früher') + '</span></div>' +
        '<p class="muted sub">„früher“ = erstes Drittel aller Schichten, „jetzt“ = letztes Drittel. Fehlbetrag = fehlendes Geld + fehlende Ware (zum Verkaufspreis). Das ist ein Hinweis zum Nachsehen, kein Beweis: Auch Verzählen gehört dazu.</p>';
    }
    var cn = 0, csum = 0;
    state.cancels.forEach(function (c) { if (c.t >= from) { cn++; csum += c.amt; } });
    head += '<p class="muted sub">Abgebrochene Warenkörbe im gewählten Zeitraum: <b>' + cn + '</b>' + (cn ? ' (' + eur(csum) + ')' : '') + '</p>';
    var any = tr.weeks.some(function (w) { return w.loss > 0; });
    var data = tr.weeks.map(function (w) {
      return { label: shortDay(w.key), value: w.loss,
        tip: 'Woche ab ' + fmtDay(w.key) + ': Fehlbetrag ' + eur(w.loss) + ' (Geld fehlt ' + eur(w.cashLoss) + ', Ware fehlt ' + w.items + ' Stk = ' + eur(w.goods) + ') · ' + plural(w.shifts, 'Schicht', 'Schichten') };
    });
    var chart = !tr.weeks.length ? '' : any ? colChart(data, true) : '<p class="big-ok">✅ In keiner Woche hat etwas gefehlt.</p>';
    return chartCard('diffs', '📉 Abweichungen pro Woche', 'Fehlbetrag pro Woche, alle Schichten (unabhängig vom Zeitraum oben)', head, chart,
      table(['Woche ab', 'Schichten', 'Kasse', 'Ware fehlt', 'Fehlbetrag', ''], tr.weeks.map(function (w) {
        return [fmtDay(w.key), w.shifts, signedEur(w.cash), w.items + ' Stk (' + eur(w.goods) + ')', eur(w.loss), '<button class="btn small" data-a="diff-week" data-k="' + w.key + '">Schichten</button>'];
      })), 'Tippe auf eine Säule für Details.');
  }

  // Produkte, bei denen es öfter nicht passt (im gewählten Zeitraum)
  function repeatCard(shifts) {
    var list = L.repeatDiffs(shifts, priceOf);
    return '<div class="card" data-card="repeat"><h2>🔁 Wiederholte Abweichungen</h2><p class="muted sub">Produkte, die im gewählten Zeitraum in mindestens 2 Schichten nicht gepasst haben. Oft hilft schon: gleiches Produkt an einem festen Platz, genauer zählen, Bruch abschreiben.</p>' +
      (list.length ? '<table class="list"><tr><th>Produkt</th><th class="r">Schichten</th><th class="r">fehlt</th><th class="r">zu viel</th><th></th></tr>' + list.slice(0, 15).map(function (m) {
        return '<tr><td><b>' + esc(m.name || pName(m.pid)) + '</b>' + (m.openIds.length ? '<br><small class="muted">' + m.openIds.length + '× schon am Anfang anders</small>' : '') + '</td><td class="r">' + m.ids.length + '</td>' +
          '<td class="r">' + (m.missing ? m.missing + ' (' + eur(m.value) + ')' : '·') + '</td><td class="r">' + (m.surplus || '·') + '</td>' +
          '<td class="r"><button class="btn small" data-a="diff-product" data-id="' + m.pid + '">Schichten</button></td></tr>';
      }).join('') + '</table>' : '<p class="big-ok">✅ Nichts Auffälliges.</p>') + '</div>';
  }
  // Schichten hinter einer Zahl zeigen; info(sh) = was in dieser Schicht nicht gepasst hat
  function shiftListBox(title, list, info) {
    var shown = 20;
    openModal({
      wide: true,
      render: function () {
        return '<h2>' + esc(title) + '</h2><p class="muted sub">' + NEUTRAL + '</p><table class="list">' + list.slice(0, shown).map(function (sh) {
          return '<tr><td>' + fmtDate(sh.start) + '<br><small class="muted">' + fmtTime(sh.start) + '–' + fmtTime(sh.end) + '</small></td><td>' + (info(sh) || '<span class="pill ok">stimmt</span>') + '</td>' +
            '<td class="r"><button class="btn small" data-a="open" data-id="' + sh.id + '">Ansehen</button></td></tr>';
        }).join('') + '</table>' + (list.length > shown ? '<button class="btn block" data-a="more">Mehr zeigen</button>' : '') +
          '<button class="btn primary block" style="margin-top:12px" data-a="close">Schließen</button>';
      },
      on: {
        open: function (el) { shiftDetail(el.getAttribute('data-id')); },
        more: function () { shown += 20; renderModal(); },
        close: function () { closeModal(); }
      }
    });
  }
  function productDiffs(pid) {
    var from = L.rangeStart(ui.statRange, Date.now());
    function row(sh) { var r = null; (sh.stock || []).forEach(function (s) { if (s[0] === pid) r = L.stockRow(s, priceOf); }); return r; }
    var list = state.shifts.filter(function (sh) { var r = sh.start >= from && row(sh); return !!r && !!(r.variance || r.openDiff); }).reverse();
    shiftListBox(pName(pid) + ': Abweichungen', list, function (sh) {
      var r = row(sh);
      return (r.variance ? 'Soll ' + r.expected + ', gezählt ' + r.counted + ' ' + qtyPill(r.variance) : '') + (r.openDiff ? (r.variance ? '<br>' : '') + '<small class="muted">Anfang: ' + r.openExpected + ' laut App, ' + r.open + ' gezählt</small>' : '');
    });
  }

  // ------------------------------------------------------------------ Einkaufsliste
  function shopList() {
    return L.shoppingList(state.products, state.sales, { now: Date.now(), windowDays: 28, coverDays: state.settings.coverDays || 5 });
  }
  function buyText(i) { return i.pack > 1 ? i.packs + ' × ' + i.pack + 'er-Pack (' + i.buy + ' Stück)' : i.buy + ' Stück'; }
  function daysText(d) {
    if (d == null) return '';
    return d < 1 ? 'reicht nicht mal 1 Tag' : 'reicht ca. ' + String(Math.round(d * 10) / 10).replace('.', ',') + ' Tage';
  }
  function shopHtml(list, admin) {
    if (!list.salesDays) return '<p class="muted">Noch keine Verkäufe in den letzten 4 Wochen. Sobald verkauft wird, rechnet die App hier aus, was gekauft werden muss.</p>';
    var buy = [], ok = [], slow = [];
    list.items.forEach(function (i) {
      if (i.buy > 0) buy.push(i); else if (i.slow && list.enoughData) slow.push(i); else ok.push(i);
    });
    var html = '', hide = !admin && teamOn(); // Schüler sollen vor dem Zählen nicht sehen, was da sein müsste
    if (!list.enoughData) html += '<p class="note">ℹ Noch wenig Daten (' + plural(list.salesDays, 'Verkaufstag', 'Verkaufstage') + '). Die Vorschläge werden genauer, je länger die App benutzt wird.</p>';
    if (buy.length) {
      html += '<div class="shop-list">' + buy.map(function (i) {
        var p = product(i.pid);
        return '<div class="shop-item"><div class="thumb">' + (p ? picHtml(p) : '') + '</div>' +
          '<div class="si-main"><b>' + esc(i.name) + '</b><small class="' + (i.stock <= 0 ? 'minus' : 'muted') + '">' +
          (i.stock <= 0 ? 'Leer!' : hide ? 'Wird knapp' : 'Noch ' + i.stock + ' da · ' + daysText(i.daysLeft)) + '</small></div>' +
          '<div class="si-buy"><b>' + buyText(i) + '</b>' + (i.costSum != null ? '<small class="muted">ca. ' + eur(i.costSum) + '</small>' : '') + '</div>' +
          (admin ? '<button class="btn small ok" data-a="bought" data-id="' + i.pid + '" data-q="' + i.buy + '">✔ Eingekauft</button>' : '') + '</div>';
      }).join('') + '</div>' +
        '<div class="pay-line"><span>Kostet ungefähr</span><b>' + eur(list.total) + (list.totalKnown ? '' : ' +') + '</b></div>' +
        (list.totalKnown ? '' : '<p class="muted small-note">Für manche Produkte fehlt der Einkaufspreis (Admin → Produkte & Preise).</p>');
    } else html += '<p class="big-ok">✅ Im Moment muss nichts gekauft werden.</p>';
    if (slow.length) {
      html += '<h3>😴 Verkauft sich kaum</h3><p class="muted">In 4 Wochen nichts verkauft: ' + slow.map(function (i) {
        return '<b>' + esc(i.name) + '</b>' + (hide ? '' : ' (' + i.stock + ' da)');
      }).join(', ') + '. Erstmal nicht nachkaufen – vielleicht billiger anbieten?</p>';
    }
    if (ok.length) {
      html += '<h3>👍 Genug da</h3><p class="muted">' + ok.map(function (i) {
        return esc(i.name) + (hide ? '' : ' (' + i.stock + (i.daysLeft != null ? ', ' + daysText(i.daysLeft) : '') + ')');
      }).join(' · ') + '</p>';
    }
    return html;
  }
  function shopText(list) {
    var lines = ['🛒 Einkaufsliste Kiosk – ' + fmtDate(Date.now())];
    list.items.forEach(function (i) { if (i.buy > 0) lines.push('• ' + i.name + ': ' + buyText(i) + (i.costSum != null ? ' – ca. ' + eur(i.costSum) : '')); });
    lines.push('Zusammen ca. ' + eur(list.total) + (list.totalKnown ? '' : ' (+ Produkte ohne Einkaufspreis)'));
    return lines.join('\n');
  }
  function shareShopping(list) {
    var text = shopText(list);
    if (navigator.share) { navigator.share({ title: 'Einkaufsliste', text: text }).catch(function () { /* abgebrochen */ }); return; }
    infoBox('Einkaufsliste teilen', '<p class="muted">Text gedrückt halten → Alles auswählen → Kopieren:</p><textarea class="copy-box" readonly>' + esc(text) + '</textarea>');
  }
  function showShopping() {
    var list = shopList();
    var anyBuy = list.items.some(function (i) { return i.buy > 0; });
    openModal({
      wide: true,
      render: function () {
        return '<h2>🛒 Einkaufsliste</h2><p class="muted" style="margin-top:-8px">Genug für ' + plural(state.settings.coverDays || 5, 'Verkaufstag', 'Verkaufstage') +
          ' + etwas Reserve. Berechnet aus den Verkäufen der letzten 4 Wochen.</p>' + shopHtml(list, false) +
          '<div class="btn-row" style="margin-top:14px">' + (anyBuy ? '<button class="btn primary" data-a="share" style="flex:1">📤 Teilen</button>' : '') +
          '<button class="btn" data-a="close" style="flex:1">Schließen</button></div>';
      },
      on: { share: function () { shareShopping(list); }, close: function () { closeModal(); } }
    });
  }
  function adminShopping() {
    var list = shopList();
    var cover = state.settings.coverDays || 5;
    return '<div class="card"><div class="chart-head"><h2>🛒 Einkaufsliste</h2>' +
      (list.items.some(function (i) { return i.buy > 0; }) ? '<button class="btn small" data-a="share-admin">📤 Teilen</button>' : '') + '</div>' +
      '<p class="muted sub">Berechnet aus den Verkäufen der letzten 4 Wochen: genug für die nächsten <b>' + plural(cover, 'Verkaufstag', 'Verkaufstage') +
      '</b> + 20 % Reserve, in ganzen Packungen. Nach dem Einkauf auf „✔ Eingekauft“ tippen – dann kommt die Ware ins Lager.</p>' +
      shopHtml(list, true) + '</div>' +
      '<div class="card"><h2>Einstellungen</h2><div class="field"><label>Einkauf soll reichen für</label>' +
      '<button class="numbox" style="max-width:260px" data-a="coverdays">' + plural(cover, 'Verkaufstag', 'Verkaufstage') + '</button></div>' +
      '<p class="muted">Stück pro Packung und Einkaufspreis stellst du beim Produkt ein (Produkte & Preise → Bearbeiten). Die Einkaufsliste sehen auch Schüler auf dem Startbildschirm – ohne PIN.</p></div>';
  }

  // ------------------------------------------------------------------ Übungsmodus mit Coach (für alle ohne Technik-Erfahrung)
  function cartQty() { var n = 0; ui.cartOrder.forEach(function (id) { n += ui.cart[id] || 0; }); return n; }
  function payInfo() { var m = topModal(); return m && m.pay ? m.pay : null; }
  var COACH = [
    { text: '👆 Tippe auf ein Produkt – zum Beispiel auf das erste Bild.', target: '.grid .tile', done: function () { return cartQty() >= 1; } },
    { text: '➕ Der Kunde will noch eins. Tippe im Warenkorb auf ＋ (Plus).', target: '.qty [data-a="inc"]', done: function () { return cartQty() >= 2; } },
    { text: '💶 Jetzt tippe auf „Bezahlen“.', target: '#pay-btn', done: function () { return !!payInfo(); } },
    { text: '💰 Tippe auf „+5 €“. Reicht das nicht? Tippe zum Üben auf „Passend“.', target: '.quick [data-v="500"]', done: function () { var p = payInfo(); return !!p && p.given > 0 && p.given >= p.total; } },
    { text: '✅ Prüfe das Rückgeld. Tippe auf „Verkauf abschließen“. Warte auf „Gespeichert“, bevor du Ware und Rückgeld gibst.', target: '.modal [data-a="done"]', done: function () { return ui.practice.sold > 0; } }
  ];
  // aktueller Schritt = nach dem letzten erledigten (so klappt es auch, wenn jemand einen Schritt überspringt)
  function coachStep() {
    for (var i = COACH.length - 1; i >= 0; i--) if (COACH[i].done()) return i + 1;
    return 0;
  }
  function coachUpdate() {
    var el = $('#coach');
    if (!el) return;
    var p = ui.practice;
    if (!p && el.className === 'coach hidden') return; // normaler Verkauf: nichts zu tun
    var old = document.querySelectorAll('.coach-target');
    for (var i = 0; i < old.length; i++) old[i].className = old[i].className.replace(/ ?coach-target/g, '');
    var step = p && !p.finished ? coachStep() : -1;
    if (step >= COACH.length) { p.finished = true; p.done = true; step = -1; }
    if (step < 0) {
      if (el.className !== 'coach hidden') { el.className = 'coach hidden'; el.innerHTML = ''; $('#app').style.paddingTop = ''; $('#modal').style.top = ''; }
      if (p && p.finished && !p.shown) { p.shown = true; practiceDone(); }
      return;
    }
    el.className = 'coach';
    el.innerHTML = '<div class="coach-main"><div class="coach-step">🎓 Übung · Schritt ' + (step + 1) + ' von ' + COACH.length + '</div>' +
      '<div class="coach-text">' + COACH[step].text + '</div></div><button class="btn small light" data-a="coach-end">Beenden</button>';
    var h = el.offsetHeight + 'px';
    $('#app').style.paddingTop = h;
    $('#modal').style.top = h;
    var t = document.querySelector(COACH[step].target);
    if (t) t.className += ' coach-target';
  }
  function startPractice() {
    if (ui.practice) return;
    if (ui.cartOrder.length) { toast('Erst den Warenkorb abschließen oder leeren', 'bad'); return; }
    var real = state;
    state = JSON.parse(JSON.stringify(real)); // Kopie – das Original bleibt unberührt
    state.team = { on: false, list: [], sec: {} }; // Übung braucht keine PIN und kennt keine Profile
    state.shift = { id: 'uebung', start: Date.now(), sellers: 'Übung', startCash: 0, cash: [], checks: [] };
    state.products.forEach(function (p) { if (p.stock < 20 || real.team.on) p.stock = 20; }); // mit Anmeldung keine echten Stückzahlen zeigen
    ui.practice = { real: real, sold: 0, finished: false, done: false, shown: false };
    ui.modals = []; renderModal();
    ui.cart = {}; ui.cartOrder = []; ui.flow = null; ui.view = 'sell';
    render();
  }
  function endPractice() {
    var p = ui.practice;
    if (!p) return;
    state = p.real;
    ui.practice = null;
    if (p.done) commit(function () { state.setup.practiced = true; }, '');
    ui.modals = []; renderModal();
    ui.cart = {}; ui.cartOrder = []; ui.flow = null; ui.view = 'sell';
    render();
    toast(p.done ? '🎉 Übung beendet – super gemacht!' : 'Übung beendet', 'ok');
  }
  function practiceDone() {
    openModal({
      render: function () {
        return '<div style="text-align:center"><div class="big-emoji">🎉</div><h2>Geschafft!</h2>' +
          '<p>So geht ein Verkauf. Beim echten Verkauf ist es genau gleich.</p></div>' +
          '<div class="card" style="margin:12px 0"><b>So läuft eine echte Schicht:</b><ol class="steps">' +
          '<li><b>▶ Schicht starten:</b> ' + (ui.practice.real.team.on ? 'Mit der eigenen PIN anmelden.' : 'Eure Namen eintragen.') + ' Geld zählen und alle angezeigten Produkte zählen.</li>' +
          '<li><b>🛒 Verkaufen:</b> genau wie eben geübt.</li>' +
          '<li><b>⏹ Schicht beenden:</b> Geld zählen und die Produkte zählen.</li></ol></div>' +
          '<div class="btn-row"><button class="btn" data-a="practice-again" style="flex:1">🔁 Nochmal üben</button>' +
          '<button class="btn primary" data-a="practice-end" style="flex:1">✔ Übung beenden</button></div>';
      },
      on: {
        'practice-again': function () {
          closeModal();
          var p = ui.practice;
          p.finished = false; p.shown = false; p.sold = 0;
          ui.cart = {}; ui.cartOrder = []; render();
        },
        'practice-end': function () { endPractice(); }
      }
    });
  }

  // ------------------------------------------------------------------ Hilfe + Datenschutz
  function showHelp() {
    openModal({
      wide: true,
      render: function () {
        return '<h2>❓ Hilfe</h2>' + tutorialBtn() + '<div class="help">' +
          '<h3>🛒 So verkaufst du</h3><ol class="steps">' +
          '<li>Tippe auf das <b>Produkt</b>. Jedes Tippen = 1 Stück mehr.</li>' +
          '<li>Mehr oder weniger? Im Warenkorb auf <b>＋</b> oder <b>−</b> tippen. Viele Stück? Auf die <b>Zahl</b> tippen und eintippen.</li>' +
          '<li>Tippe auf <b>💶 Bezahlen</b>.</li>' +
          '<li>Tippe an, wie viel Geld der Kunde gibt (z. B. <b>+5 €</b>). Genau passend? Dann <b>Passend</b>.</li>' +
          '<li>Prüfe das <b>Rückgeld in Grün</b>.</li>' +
          '<li>Tippe auf <b>✔ Verkauf abschließen</b>. Warte auf „Gespeichert“. Gib dann Ware und Rückgeld heraus.</li></ol>' +
          '<h3>↩ Vertippt?</h3><p>Vor dem Bezahlen: mit <b>−</b> weniger machen oder <b>Leeren</b> tippen. Schon abgeschlossen? Sag Herrn Putz Bescheid – nur er kann einen Verkauf stornieren. Abgebrochene Warenkörbe sieht Herr Putz im Bericht.</p>' +
          (teamOn() ? '<h3>▶ Schicht starten</h3><p>Jeder tippt auf den eigenen Namen und gibt die <b>eigene PIN</b> ein. Dann Geld und Ware zählen. So gehört ein alter Fehler nicht zu eurer Schicht.</p>' +
            '<h3>⇄ Wechsel an der Kasse</h3><p>Oben links auf den <b>Namen</b> tippen: Kasse übergeben oder sperren. Der Nächste gibt seine PIN ein. Beim Verkaufen selbst braucht man keine PIN.</p>'
            : '<h3>▶ Schicht starten</h3><p>Namen aller Verkäufer eintragen. Dann das Geld in der Kasse zählen: Bei jeder Münze und jedem Schein auf die Zahl tippen und eintippen, wie viele es sind.</p>') +
          '<h3>⏹ Schicht beenden</h3><p>Geld zählen, dann die Produkte zählen. Ehrlich zählen – die App vergleicht alles mit den Verkäufen. Passt etwas nicht, ist das nicht schlimm: Herr Putz schaut mit euch nach.</p>' +
          '<h3>💥 Etwas kaputt oder verschenkt?</h3><p>Sag Herrn Putz Bescheid. Er schreibt es ab, dann fehlt es später nicht.</p>' +
          '<h3>🛒 Einkaufsliste</h3><p>Auf dem Startbildschirm. Zeigt, was gekauft werden muss und ungefähr wie viel es kostet.</p>' +
          '<h3>😵 „NICHT gespeichert“?</h3><p>Lass die Kasse offen. Gib Ware und Rückgeld erst nach der Bestätigung heraus. Falls du schon etwas herausgegeben hast, sag es Herrn Putz. Starte keinen zweiten Verkauf.</p></div>' +
          '<div class="btn-row" style="margin-top:14px">' +
          (ui.practice ? '' : '<button class="btn primary" data-a="go-practice" style="flex:1">🎓 Übung starten</button>') +
          '<button class="btn" data-a="go-privacy" style="flex:1">🔒 Datenschutz</button>' +
          '<button class="btn" data-a="close" style="flex:1">Schließen</button></div>';
      },
      on: {
        tutorial: showTutorial,
        'go-practice': function () { closeModal(); startPractice(); },
        'go-privacy': function () { showPrivacy(); },
        close: function () { closeModal(); }
      }
    });
  }
  function showPrivacy() {
    infoBox('🔒 Datenschutz', '<div class="help">' +
      '<p><b>Alle Daten bleiben nur auf diesem iPad.</b> Es gibt keine Cloud, kein Konto, keine Werbung und keine Tracker. Niemand sonst kann die Daten über das Internet sehen.</p>' +
      '<h3>Was wird gespeichert?</h3><ul class="steps">' +
      '<li>Produkte, Preise und Lagerbestand</li>' +
      '<li>Verkäufe: was, wann und wie viel – <b>keine Namen von Kunden</b></li>' +
      '<li>Schichten: Namen der Verkäufer, gezähltes Geld, gezählte Ware und Differenzen</li>' +
      '<li>Mit Anmeldung: wer wann an der Kasse angemeldet war und welche Verkäufe und Abbrüche in dieser Zeit waren</li>' +
      '<li>PINs nur als Prüfwert – niemand kann sie ablesen, auch Herr Putz nicht</li>' +
      '<li>Abgebrochene Warenkörbe, Kontrollen und Prüfungen (nur für Herrn Putz)</li></ul>' +
      '<h3>Wer sieht was?</h3><p>Schüler sehen den Verkauf, die Hilfe und die Einkaufsliste. Zum Anmelden sieht man die Namen der Verkäufer. Berichte, Statistik und Differenzen sieht nur Herr Putz mit der PIN.</p>' +
      '<h3>Was die Anmeldung nicht kann</h3><p>Sie zeigt, wer angemeldet war – nicht, wer etwas falsch gemacht hat. Es gibt keine Punkte und keine Rangliste. Die Daten liegen nur auf diesem Gerät; wer das entsperrte iPad lange in der Hand hat, könnte sie verändern.</p>' +
      '<h3>Internet</h3><p>Die App läuft ohne Internet. Nur beim ersten Öffnen und für Updates wird sie von GitHub Pages geladen – dabei sieht GitHub, wie bei jeder Webseite, die IP-Adresse. ' +
      'Die Foto-Suche im Admin-Bereich schickt nur den Suchbegriff an Open Food Facts.</p>' +
      '<h3>Löschen</h3><p>Admin → Einstellungen: alte Verkäufe löschen oder alles löschen. Die automatischen Sicherheitskopien lassen sich dort ebenfalls löschen.</p>' +
      '<h3>Backups</h3><p>Backup-Dateien enthalten die Namen der Verkäufer und die Schicht-Berichte (aber keine PINs). Bitte sicher aufbewahren und nicht herumschicken.</p>' +
      '<p class="muted">Tipp: Bei den Verkäufern reichen Vornamen.</p></div>');
  }

  // ------------------------------------------------------------------ Pausenzeiten
  function breaksEditor() {
    var rows = (state.settings.breaks || []).map(function (b) { return { name: b.name, from: b.from, to: b.to }; });
    openModal({
      wide: true,
      rows: rows,
      render: function () {
        return '<h2>⏰ Pausenzeiten</h2><p class="muted" style="margin-top:-8px">Damit die Statistik zeigt, in welcher Pause wie viel verkauft wird.</p>' +
          rows.map(function (r, i) {
            return '<div class="brow"><input type="text" class="bname" data-i="' + i + '" data-f="name" value="' + esc(r.name) + '" placeholder="Name" autocomplete="off">' +
              '<input type="time" data-i="' + i + '" data-f="from" value="' + esc(r.from) + '"><span>bis</span>' +
              '<input type="time" data-i="' + i + '" data-f="to" value="' + esc(r.to) + '">' +
              '<button class="btn small" data-a="del" data-i="' + i + '" aria-label="Pause löschen">✕</button></div>';
          }).join('') +
          (rows.length ? '' : '<p class="muted">Keine Pausen – die Statistik zeigt dann 15-Minuten-Schritte.</p>') +
          '<button class="btn small" data-a="add">＋ Pause hinzufügen</button>' +
          '<div class="btn-row" style="margin-top:14px"><button class="btn" data-a="cancel" style="flex:1">Abbrechen</button>' +
          '<button class="btn primary" data-a="save" style="flex:2">Speichern</button></div>';
      },
      oninput: function (el) {
        var i = +el.getAttribute('data-i'), f = el.getAttribute('data-f');
        if (rows[i] && f) rows[i][f] = el.value;
      },
      on: {
        add: function () { rows.push({ name: (rows.length + 1) + '. Pause', from: '', to: '' }); renderModal(); },
        del: function (el) { rows.splice(+el.getAttribute('data-i'), 1); renderModal(); },
        cancel: function () { closeModal(); },
        save: function () {
          var out = [];
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (!r.from || !r.to) continue;
            if (L.parseHM(r.to) <= L.parseHM(r.from)) { toast('Bei „' + (r.name || 'Pause') + '“ muss das Ende nach dem Anfang sein', 'bad'); return; }
            out.push({ name: String(r.name || '').trim() || (out.length + 1) + '. Pause', from: r.from, to: r.to });
          }
          out.sort(function (a, b) { return L.parseHM(a.from) - L.parseHM(b.from); });
          if (!commit(function () { state.settings.breaks = out; state.setup.breaksOk = true; })) return;
          closeModal(); render(); toast('Pausenzeiten gespeichert', 'ok');
        }
      }
    });
  }

  // ------------------------------------------------------------------ Sicherheitskopien (IndexedDB, nur auf diesem Gerät)
  var idb = null;
  function openDb(cb) {
    if (idb) { cb(idb); return; }
    if (!window.indexedDB) { cb(null); return; }
    var req;
    try { req = indexedDB.open('snackpilot', 1); } catch (e) { cb(null); return; }
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('data')) db.createObjectStore('data', { keyPath: 'id' });
    };
    req.onsuccess = function () { idb = req.result; cb(idb); };
    req.onerror = function () { cb(null); };
    req.onblocked = function () { cb(null); };
  }
  function snapshot(kind, label, done) {
    done = done || function () {};
    var finished = false;
    function fin(ok) { if (!finished) { finished = true; done(ok); } }
    if (ui.practice) { fin(false); return; }
    setTimeout(function () { fin(false); }, 4000); // nie hängen bleiben
    openDb(function (db) {
      if (!db) { fin(false); return; }
      try {
        var data = JSON.stringify(state), id = uid();
        var tx = db.transaction(['meta', 'data'], 'readwrite');
        tx.objectStore('data').put({ id: id, data: data, images: allImages() });
        tx.objectStore('meta').put({ id: id, t: Date.now(), kind: kind, label: label, sales: state.sales.length, size: data.length });
        tx.oncomplete = function () { pruneSnaps(); fin(true); };
        tx.onerror = function () { fin(false); };
        tx.onabort = function () { fin(false); };
      } catch (e) { fin(false); }
    });
  }
  function listSnaps(cb) {
    openDb(function (db) {
      if (!db) { cb([]); return; }
      try {
        var out = [];
        var req = db.transaction('meta', 'readonly').objectStore('meta').openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (c) { out.push(c.value); c['continue'](); } else cb(out.sort(function (a, b) { return b.t - a.t; }));
        };
        req.onerror = function () { cb([]); };
      } catch (e) { cb([]); }
    });
  }
  function pruneSnaps() {
    listSnaps(function (list) {
      var del = L.pruneSnapshots(list);
      if (!del.length || !idb) return;
      try {
        var tx = idb.transaction(['meta', 'data'], 'readwrite');
        del.forEach(function (id) { tx.objectStore('meta')['delete'](id); tx.objectStore('data')['delete'](id); });
      } catch (e) { /* egal */ }
    });
  }
  function loadSnap(id, cb) {
    openDb(function (db) {
      if (!db) { cb(null); return; }
      try {
        var req = db.transaction('data', 'readonly').objectStore('data').get(id);
        req.onsuccess = function () { cb(req.result || null); };
        req.onerror = function () { cb(null); };
      } catch (e) { cb(null); }
    });
  }
  function clearSnaps(cb) {
    openDb(function (db) {
      if (!db) { cb(); return; }
      try {
        var tx = db.transaction(['meta', 'data'], 'readwrite');
        tx.objectStore('meta').clear(); tx.objectStore('data').clear();
        tx.oncomplete = function () { cb(); };
        tx.onerror = function () { cb(); };
      } catch (e) { cb(); }
    });
  }
  function dailySnapshot() {
    if (ui.practice || !hasData()) return;
    if (state.lastSnap && dayKey(state.lastSnap) === dayKey(Date.now())) return;
    snapshot('daily', 'Tägliche Kopie', function (ok) { if (ok) commit(function () { state.lastSnap = Date.now(); }, ''); });
  }
  function fillSnapList() {
    listSnaps(function (list) {
      var box = document.getElementById('snap-list');
      if (!box) return;
      if (!list.length) { box.innerHTML = '<p class="muted">Noch keine Sicherheitskopien.</p>'; return; }
      box.innerHTML = '<table class="list">' + list.map(function (s) {
        return '<tr><td><small>' + fmtDT(s.t) + '</small></td><td>' + esc(s.label) + '<br><small class="muted">' + plural(s.sales, 'Verkauf', 'Verkäufe') + '</small></td>' +
          '<td class="r"><button class="btn small" data-a="snap-restore" data-id="' + esc(s.id) + '" data-kind="' + esc(s.kind) + '" data-t="' + s.t + '">Laden</button></td></tr>';
      }).join('') + '</table><div class="btn-row" style="margin-top:10px"><button class="btn small bad" data-a="snaps-clear">Alle Kopien löschen</button></div>';
    });
  }

  // ------------------------------------------------------------------ Ereignisse
  var actions = {
    'start-shift': function () {
      if (teamOn()) ui.flow = { team: true, step: 1, crew: [], counts: {}, stock: {}, ids: sellable().map(function (p) { return p.id; }) };
      else ui.flow = { sellers: '', counts: {} };
      ui.view = 'start'; render();
    },
    // Start mit Anmeldung
    'crew': function (el) {
      var pid = el.getAttribute('data-id'), f = ui.flow;
      if (f.crew.some(function (c) { return c[0] === pid; })) { toast('Ist schon angemeldet'); return; }
      sellerPin(pid, function () {
        if (ui.flow !== f) return;
        f.crew.push([pid, profile(pid).name, Date.now()]); render();
      });
    },
    'team-next': function () {
      var f = ui.flow, last = f.step === startSteps();
      if (f.step === 1 && !f.crew.length) return;
      if (f.step === 2 && !cashCounted(f)) return;
      if (f.step === 3 && uncounted(f)) return;
      if (!last) { f.step++; render(); return; }
      confirmBox('Schicht starten?', 'An der Kasse: <b>' + esc(f.crew[0][1]) + '</b>' + (f.crew.length > 1 ? ' (dabei: ' + esc(f.crew.slice(1).map(function (c) { return c[1]; }).join(', ')) + ')' : '') +
        '<br>Geld in der Kasse: <b>' + eur(cashFromCounts(f.counts)) + '</b>', 'Starten', startTeamShift);
    },
    'flow-back': function () { ui.flow.step--; render(); },
    'operator': function () { operatorBox(); },
    'sign-in': function (el) { signIn(el.getAttribute('data-id')); },
    'start-confirm': function () {
      var f = ui.flow;
      if (teamOn()) return; // mit Anmeldung keine frei eingetippten Namen
      var sellers = String(f.sellers || '').trim();
      if (!sellers) { toast('Bitte Namen eintragen', 'bad'); var i = $('#sellers'); if (i) i.focus(); return; }
      var cash = cashFromCounts(f.counts);
      confirmBox('Schicht starten?', 'Verkäufer: <b>' + esc(sellers) + '</b><br>Geld in der Kasse: <b>' + eur(cash) + '</b>', 'Starten', function () {
        if (!commit(function () { state.shift = { id: uid(), start: Date.now(), sellers: sellers, startCash: cash, startExpected: state.cashExpected, cash: [] }; })) return;
        ui.flow = null; ui.view = 'sell'; render();
        toast('Schicht gestartet – viel Erfolg!', 'ok');
      });
    },
    'end-shift': function () {
      if (ui.cartOrder.length) { toast('Erst den Warenkorb abschließen oder leeren', 'bad'); return; }
      openEnd(false);
    },
    'admin-end': function () { // Herr Putz schließt selbst ab, z. B. wenn alle schon weg sind
      var own = cartOwner(), v = cartValue(ui.cart, ui.cartOrder);
      if (!v.n) { openEnd(true); return; }
      confirmBox('Offenen Warenkorb leeren?', (own ? '<b>' + esc(own.n) + '</b> hat' : 'Es sind') + ' noch ' + v.n + ' Artikel (' + eur(v.amt) + ') im Warenkorb. Er wird geleert und steht im Bericht.', 'Leeren und weiter', function () {
        if (!logCancel('clear', v, ui.cartOp, 'a')) return;
        clearCart(); persistCart(); openEnd(true);
      });
    },
    'end-next': function () {
      if (accShift() && !cashCounted(ui.flow)) return;
      var cash = cashFromCounts(ui.flow.counts);
      confirmBox('Geld fertig gezählt?', 'Gezählt: <b>' + eur(cash) + '</b><br>Bitte nochmal prüfen – danach kann das nicht mehr geändert werden.', 'Stimmt so', function () {
        if (ui.flow.ids.length) { ui.flow.step = 2; render(); }
        else finishShift();
      });
    },
    'end-back': function () { ui.flow.step = 1; render(); },
    'end-finish': function () {
      if (uncounted(ui.flow)) return;
      confirmBox('Schicht abschließen?', 'Alles gezählt? Danach wird die Schicht beendet.', 'Abschließen', finishShift);
    },
    'flow-cancel': function () { ui.flow = null; ui.view = 'sell'; render(); },
    'count': function (el) {
      var d = el.getAttribute('data-d');
      numpad({
        title: 'Anzahl ' + denomLabel(+d), value: ui.flow.counts[d] || 0,
        onOk: function (v) { ui.flow.counts[d] = v; render(); }
      });
    },
    'stockcount': function (el) {
      var id = el.getAttribute('data-id');
      numpad({
        title: pName(id) + ' – wie viele sind ' + (ui.flow.team ? '' : 'noch ') + 'da?', value: ui.flow.stock[id], required: true,
        onOk: function (v) { ui.flow.stock[id] = v; render(); }
      });
    },
    'home': function () { ui.view = 'sell'; render(); },

    'add': function (el) { var id = el.getAttribute('data-id'); fx('add', el); setQty(id, (ui.cart[id] || 0) + 1); },
    'inc': function (el) { var id = el.getAttribute('data-id'); setQty(id, (ui.cart[id] || 0) + 1); },
    'dec': function (el) { var id = el.getAttribute('data-id'); setQty(id, (ui.cart[id] || 0) - 1); },
    'setqty': function (el) {
      var id = el.getAttribute('data-id');
      numpad({ title: 'Anzahl ' + pName(id), value: ui.cart[id] || 0, onOk: function (v) { setQty(id, v); } });
    },
    'cart-clear': function () {
      if (ui.cartOrder.length && !logCancel('clear', cartValue(ui.cart, ui.cartOrder), ui.op)) return;
      clearCart();
    },
    'pay': function () { if (ui.cartOrder.length) openPay(); },

    'admin': function () {
      askPin(function () { ui.view = 'admin'; ui.adminTab = 'overview'; render(); });
    },
    'admin-exit': function () { ui.view = 'sell'; ui.pinAlert = null; render(); },
    'pin-alert-ok': function () { ui.pinAlert = null; render(); },
    'setup-hide': function () { if (commit(function () { state.setup.hidden = true; })) render(); },

    // Hilfe, Übung, Datenschutz, Einkaufsliste
    'help': function () { showHelp(); },
    'tutorial': showTutorial,
    'privacy': function () { showPrivacy(); },
    'practice': function () { startPractice(); },
    'practice-stop': function () { endPractice(); },
    'coach-end': function () { endPractice(); },
    'shopping': function () { showShopping(); },
    'share-admin': function () { shareShopping(shopList()); },
    'reload-app': function () { location.reload(); },

    // Spontan-Kontrolle
    'spot-check': function () {
      if (!state.shift) { toast('Keine Schicht offen', 'bad'); return; }
      ui.flow = { counts: {} }; ui.view = 'check'; render();
    },
    'check-cancel': function () { ui.flow = null; ui.view = 'admin'; render(); },
    'check-confirm': function () {
      var cash = cashFromCounts(ui.flow.counts);
      confirmBox('Fertig gezählt?', 'Gezählt: <b>' + eur(cash) + '</b>', 'Ergebnis anzeigen', function () {
        if (!state.shift) { ui.flow = null; ui.view = 'admin'; render(); return; }
        var c = L.spotCheck(state.shift, state.sales, cash, Date.now());
        c.o = 'a';
        if (!commit(function () { state.shift.checks = (state.shift.checks || []).concat([c]); adminMove({ type: 'check', amt: c.diff }); })) return;
        ui.flow = null; ui.view = 'admin'; ui.adminTab = 'overview'; render();
        infoBox('🔎 Ergebnis der Kontrolle', checkResultHtml(c));
      });
    },

    // Statistik
    'stat-range': function (el) { ui.statRange = el.getAttribute('data-r'); render(); },
    'stat-table': function (el) { var c = el.getAttribute('data-c'); ui.statTable[c] = !ui.statTable[c]; render(); },
    'tip': function (el) {
      var card = el;
      while (card && !(card.getAttribute && card.getAttribute('data-chart'))) card = card.parentNode;
      if (!card) return;
      var sel = card.querySelectorAll('.sel');
      for (var i = 0; i < sel.length; i++) sel[i].className = sel[i].className.replace(' sel', '');
      el.className += ' sel';
      var ro = card.querySelector('.readout');
      if (ro) ro.textContent = el.getAttribute('data-tip');
    },
    'breaks': function () { breaksEditor(); },

    // Einkauf
    'bought': function (el) {
      var id = el.getAttribute('data-id');
      numpad({
        title: pName(id) + ': Wie viele Stück wurden gekauft?', value: +el.getAttribute('data-q') || 0,
        onOk: function (v) {
          if (v) addStock(id, v, 'Einkauf');
        }
      });
    },
    'coverdays': function () {
      numpad({
        title: 'Einkauf soll für wie viele Verkaufstage reichen?', value: state.settings.coverDays || 5,
        onOk: function (v) { if (commit(function () { state.settings.coverDays = Math.max(1, Math.min(60, v || 5)); })) render(); }
      });
    },

    // Sicherheitskopien
    'snap-restore': function (el) {
      var id = el.getAttribute('data-id');
      confirmBox('Sicherheitskopie laden?', 'Stand vom <b>' + fmtDT(+el.getAttribute('data-t')) + '</b> laden? ' +
        'Der jetzige Stand wird vorher selbst als Kopie gespeichert – du kannst also zurück.', 'Laden', function () {
        snapshot('restore', 'Vor „Kopie laden“', function () {
          loadSnap(id, function (rec) {
            if (!rec) { toast('Kopie nicht gefunden', 'bad'); return; }
            if (replaceState(keepAuth(JSON.parse(rec.data)), rec.images)) afterLoad('Kopie geladen');
          });
        });
      }, true);
    },
    'snaps-clear': function () {
      confirmBox('Alle Sicherheitskopien löschen?', 'Die automatischen Kopien auf diesem iPad werden gelöscht (z. B. wenn alle Daten wirklich weg sollen). Die aktuellen Daten bleiben.', 'Löschen', function () {
        clearSnaps(function () { render(); toast('Kopien gelöscht'); });
      }, true);
    },
    'tab': function (el) { ui.adminTab = el.getAttribute('data-tab'); render(); },
    'shift-detail': function (el) { shiftDetail(el.getAttribute('data-id')); },
    'prod-new': function () { productEditor(null); },
    'prod-catalog': function () { catalogPicker(); },
    'prod-edit': function (el) { productEditor(el.getAttribute('data-id')); },
    'prod-up': function (el) { moveProduct(el.getAttribute('data-id'), -1); },
    'prod-down': function (el) { moveProduct(el.getAttribute('data-id'), 1); },
    'stock-in': function (el) {
      var id = el.getAttribute('data-id');
      numpad({
        title: pName(id) + ': Wie viele Stück kommen dazu?', value: 0,
        onOk: function (v) {
          if (v) addStock(id, v);
        }
      });
    },
    'stock-fix': function (el) {
      var id = el.getAttribute('data-id');
      var p = product(id);
      numpad({
        title: p.name + ': Wie viele sind wirklich da?', hint: 'Laut App: ' + p.stock, value: p.stock,
        onOk: function (v) {
          var d = v - product(id).stock;
          var ok = commit(function () {
            var q = product(id);
            q.stock = v; q.cnt = Date.now(); // auch „stimmt genau“ ist eine Zählung
            if (d) { adminMove({ type: 'fix', pid: id, qty: d }); if (state.shift) L.addFix(state.shift, id, q.name, d); }
          });
          if (ok) { render(); toast(d ? 'Bestand korrigiert' : 'Bestand stimmt', 'ok'); }
        }
      });
    },
    'stock-waste': function (el) { wasteStock(el.getAttribute('data-id')); },

    // Team
    'team-add': function () { addProfile(); },
    'team-rename': function (el) {
      var id = el.getAttribute('data-id'), old = profile(id).name;
      nameBox('Name ändern', old, nameTaken(id), function (name) {
        if (name !== old && commit(function () { profile(id).name = name; teamLog('Verkäufer umbenannt: ' + old + ' → ' + name); })) { render(); toast('Gespeichert', 'ok'); }
      });
    },
    'team-pin': function (el) {
      var id = el.getAttribute('data-id'), name = profile(id).name;
      teamPin(name, function (cred) {
        if (!commit(function () { profile(id).cred = cred; delete state.team.sec[id]; teamLog('Neue PIN für ' + name); })) return;
        render(); toast('Neue PIN für ' + name + ' gespeichert', 'ok');
      });
    },
    'team-active': function (el) { var id = el.getAttribute('data-id'); setProfileActive(id, !profile(id).active); },
    'team-on': function () {
      if (!AUTH.available() || !state.adminCred || !readyTeam().length) return;
      confirmBox('Anmeldung einschalten?', 'Ab der nächsten Schicht kann nur noch verkaufen, wer ein Profil mit PIN hat. Am Anfang und Ende wird gezählt.', 'Einschalten', function () {
        if (commit(function () { state.team.on = true; teamLog('Anmeldung mit PIN eingeschaltet'); })) { render(); toast('Anmeldung ist an', 'ok'); }
      });
    },
    'team-off': function () {
      if (accShift()) { toast('Erst die offene Schicht beenden', 'bad'); return; }
      confirmBox('Anmeldung ausschalten?', 'Dann kann wieder jeder ohne PIN eine Schicht starten und einen beliebigen Namen eintippen. Alte Berichte bleiben.', 'Ausschalten', function () {
        if (commit(function () { state.team.on = false; teamLog('Anmeldung mit PIN ausgeschaltet'); })) render();
      }, true);
    },

    // Berichte
    'activity': function (el) { activityBox(el.getAttribute('data-id')); },
    'issues-all': function () { ui.adminTab = 'shifts'; ui.shiftFilter = 'open'; ui.shiftShown = 20; render(); },
    'shift-filter': function (el) { ui.shiftFilter = el.getAttribute('data-v'); ui.shiftShown = 20; render(); },
    'shift-more': function () { ui.shiftShown += 20; render(); },
    'diff-product': function (el) { productDiffs(el.getAttribute('data-id')); },
    'diff-week': function (el) {
      var k = el.getAttribute('data-k');
      shiftListBox('Woche ab ' + fmtDay(k), state.shifts.filter(function (sh) { return L.weekKey(sh.start) === k; }).reverse(), issueText);
    },
    'void': function (el) { voidSale(el.getAttribute('data-id')); },
    'cash-out': function () { cashMove(-1); },
    'cash-in': function () { cashMove(1); },
    'fx-level': function (el) {
      var v = el.getAttribute('data-v');
      if (v === 'auto') fx('remeasure'); // bewusst „Automatisch“ gewählt → neu messen
      if (commit(function () { state.settings.fx = v; })) render();
    },
    'toggle': function (el) { var k = el.getAttribute('data-k'); if (commit(function () { state.settings[k] = !state.settings[k]; })) render(); },
    'lowstock': function () {
      numpad({ title: 'Warnung ab wie vielen Stück?', value: state.settings.lowStock, onOk: function (v) { if (commit(function () { state.settings.lowStock = v; })) render(); } });
    },
    'pin': function () { changePin(); },
    'export': function () { exportBackup(); },
    'import': function () { var i = $('#file-backup'); i.value = ''; i.click(); },
    'purge': function () {
      var limit = Date.now() - 90 * 24 * 3600 * 1000;
      var n = state.sales.filter(function (s) { return s.t < limit; }).length;
      if (!n) { toast('Keine Verkäufe älter als 90 Tage'); return; }
      confirmBox('Alte Verkäufe löschen?', plural(n, 'Verkauf', 'Verkäufe') + ' älter als 90 Tage werden gelöscht. Die Schicht-Berichte bleiben. <b>Vorher ein Backup machen!</b>', 'Löschen', function () {
        snapshot('purge', 'Vor „Alte Verkäufe löschen“', function () {
          if (commit(function () { state.sales = state.sales.filter(function (s) { return s.t >= limit; }); })) { render(); toast('Gelöscht'); }
        });
      }, true);
    },
    'reset': function () {
      confirmBox('Wirklich ALLES löschen?', 'Alle Produkte, Verkäufe, Schichten und Fotos werden gelöscht. Das kann nicht rückgängig gemacht werden!', 'Alles löschen', function () {
        confirmBox('Ganz sicher?', 'Letzte Warnung. (Eine Sicherheitskopie wird vorher gespeichert.)', 'Ja, alles löschen', function () {
          snapshot('reset', 'Vor „Alles löschen“', function () {
            if (!replaceState(defaultState(), null)) return;
            ui.view = 'sell'; render(); toast('Alles gelöscht');
          });
        }, true);
      }, true);
    }
  };

  function moveProduct(id, dir) {
    var ok = commit(function () { swapProduct(id, dir); });
    if (ok) render();
  }
  function swapProduct(id, dir) {
    var arr = state.products;
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) idx = i;
    var j = idx + dir;
    while (j >= 0 && j < arr.length && arr[j].deleted) j += dir;
    if (idx < 0 || j < 0 || j >= arr.length) return;
    var t = arr[idx]; arr[idx] = arr[j]; arr[j] = t;
  }

  function findAction(el, stop) {
    while (el && el !== stop) {
      if (el.getAttribute && el.getAttribute('data-a')) return el;
      el = el.parentNode;
    }
    return null;
  }

  // Diese Aktionen gibt es nur im Admin-Bereich – auch dann, wenn ein Knopf davon mal woanders auftaucht
  var ADMIN_ONLY = {};
  ('tab shift-detail prod-new prod-catalog prod-edit prod-up prod-down stock-in stock-fix stock-waste bought coverdays void cash-out cash-in fx-level toggle lowstock pin export import ' +
    'purge reset breaks spot-check snap-restore snaps-clear team-add team-rename team-pin team-active team-on team-off activity issues-all shift-filter shift-more diff-product diff-week admin-end')
    .split(' ').forEach(function (a) { ADMIN_ONLY[a] = true; });

  document.addEventListener('click', function (e) {
    var coach = $('#coach');
    if (coach.contains(e.target)) {
      var ca = findAction(e.target, coach);
      if (ca && actions[ca.getAttribute('data-a')]) actions[ca.getAttribute('data-a')](ca);
      return;
    }
    var modalWrap = $('#modal');
    var m = topModal();
    if (m && modalWrap.contains(e.target)) {
      var el = findAction(e.target, modalWrap);
      if (el && !el.disabled) { var fn = m.on[el.getAttribute('data-a')]; if (fn) fn(el); }
      return;
    }
    if (m) return;
    var a = findAction(e.target, document);
    if (!a || a.disabled) return;
    var name = a.getAttribute('data-a'), f = actions[name];
    if (ADMIN_ONLY[name] && ui.view !== 'admin') return;
    if (f) f(a);
  });

  function onInput(e) {
    var m = topModal();
    if (m && m.oninput && $('#modal').contains(e.target)) { m.oninput(e.target); return; }
    var k = e.target.getAttribute && e.target.getAttribute('data-bind');
    if (!k) return;
    if (m && m.data && $('#modal').contains(e.target)) m.data[k] = e.target.value;
    else if (ui.flow) ui.flow[k] = e.target.value;
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);

  // Admin sperrt sich nach 2 Minuten ohne Tippen von selbst
  var lastActivity = Date.now();
  function touched() { lastActivity = Date.now(); }
  ['touchstart', 'mousedown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, touched, true); });
  setInterval(function () {
    if ((ui.view === 'admin' || ui.view === 'check' || (ui.view === 'end' && ui.flow && ui.flow.admin)) && Date.now() - lastActivity >= AUTO_LOCK_MS) {
      ui.modals = []; renderModal();
      ui.flow = null; ui.view = 'sell'; ui.pinAlert = null;
      render();
      toast('🔒 Admin wurde automatisch gesperrt');
    }
  }, 5000);

  document.addEventListener('keydown', function (e) {
    if (e.keyCode !== 13) return;
    var m = topModal();
    if (m && m.submit && $('#modal').contains(e.target)) { e.preventDefault(); m.submit(); }
  });

  $('#file-image').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (f && pendingImage) loadImageFile(f, pendingImage);
  });
  $('#file-backup').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (f) importBackup(f);
  });

  // Pinch-Zoom auf iOS verhindern (Doppeltipp-Zoom verhindert touch-action im CSS)
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  // ------------------------------------------------------------------ Start
  load();
  fx('init', state.settings.fx);
  if (accShift() && openSession()) commit(function () { endSession('r'); }, ''); // nach dem Neuladen neu anmelden
  checkLostCart();
  render();
  dailySnapshot();

  // Dauerhaften Speicher anfragen (wird nicht automatisch gelöscht)
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }

  // Offline-Modus
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) return; // erste Installation, kein Update
      ui.updateReady = true;
      if (!state.shift && ui.view !== 'admin' && !topModal()) render();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* egal */ });
    });
  }

  // für Tests
  window.__kiosk = {
    state: function () { return state; },
    snaps: function () { return new Promise(function (res) { listSnaps(res); }); }
  };
})();
