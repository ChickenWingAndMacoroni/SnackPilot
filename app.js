/*
 * SnackPilot – Kassen-App für den Schulkiosk
 * Läuft komplett offline im Browser des iPads. Alle Daten bleiben im iPad (localStorage).
 * Bewusst in einfachem JavaScript geschrieben, damit es auch auf älteren iPads (iOS 12+) flüssig läuft.
 */
(function () {
  'use strict';

  var L = window.SnackLogic; // Rechen-Logik aus logic.js (mit Tests)
  // Effekte aus fx.js – laufen abgeschirmt: Fehlt fx.js oder geht ein Effekt kaputt, verkauft die Kasse ganz normal weiter
  function fx(name, a, b) { try { var F = window.SnackFX; return F && F[name] ? F[name](a, b) : undefined; } catch (e) { return undefined; } }
  var DATA_KEY = 'kiosk-data-v1';
  var CART_KEY = 'kiosk-cart';
  var AUTO_LOCK_MS = 2 * 60 * 1000;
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
      pin: '1234',
      settings: {
        requireStockCount: true, showDiffToSellers: false, lowStock: 5, coverDays: 5, fx: 'auto',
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
      setup: {}           // „Erste Schritte“
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(DATA_KEY);
      state = raw ? JSON.parse(raw) : defaultState();
    } catch (e) {
      state = defaultState();
    }
    normalize();
  }
  function normalize() {
    var d = defaultState();
    var oldSeed = state.seed || 1;
    for (var k in d) if (!(k in state)) state[k] = d[k];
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

  function logMove(m) { m.t = Date.now(); state.moves.push(m); if (state.moves.length > 3000) state.moves.splice(0, state.moves.length - 3000); }

  // ------------------------------------------------------------------ Schicht-Rechnungen
  function shiftSummary(sh) { return L.shiftSummary(sh, state.sales); }
  function priceOf(pid) { var p = product(pid); return p ? p.price : 0; }
  function hasData() { return state.sales.length > 0 || state.shifts.length > 0; }
  function backupIsDue() { return L.backupDue(state.lastBackup, Date.now(), hasData()); }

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
    updateReady: false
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
    // opts: title, money (bool), value (Zahl), allowNegative, onOk(value)
    var buf = opts.value ? (opts.money ? moneyStr(opts.value) : String(opts.value)) : '';
    var fresh = true; // erste Taste ersetzt den alten Wert
    var m = {
      render: function () {
        var shown = buf === '' ? '0' : buf;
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
    else { app.innerHTML = renderSell(); updateCart(); }
    if (ui.view === 'admin' && ui.adminTab === 'settings') fillSnapList();
    afterRender(app, keep);
    coachUpdate();
  }

  // Neuer Bildschirm → einblenden. Gleicher Bildschirm (z. B. nach einem Verkauf) → nichts bewegt sich,
  // und die Scroll-Position bleibt, wo sie war.
  var lastScreen = null, lastCharts = null;
  function afterRender(app, keep) {
    var key = [ui.view, ui.view === 'admin' ? ui.adminTab : '', state.shift ? 'open' : '', ui.flow && ui.flow.step || '', ui.practice ? 'p' : ''].join('|');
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

  // ---------- Keine Schicht offen
  function renderNoShift() {
    var last = state.shifts[state.shifts.length - 1];
    return topBar('Keine Schicht offen', helpBtn() + '<button class="btn light small" data-a="admin">🔒 Admin</button>') +
      '<div class="page"><div class="center-box card hero" style="text-align:center">' +
      '<div class="chip"><span class="live-dot"></span>Kasse geschlossen</div>' +
      '<h2><span class="rw">Willkommen</span> <span class="rw">am</span> <span class="rw"><span class="glow-word">Kiosk</span></span><span class="rw">!</span> <span class="rw">👋</span></h2>' +
      '<p class="muted">Bevor verkauft wird, muss eine Schicht gestartet werden.<br>Dabei wird das Geld in der Kasse gezählt.</p>' +
      '<button class="btn primary big block" data-a="start-shift">▶ Schicht starten</button>' +
      '<div class="btn-row two" style="margin-top:10px">' +
      '<button class="btn light" data-a="practice">🎓 Üben<span class="lbl"> (ohne Speichern)</span></button>' +
      '<button class="btn light" data-a="shopping">🛒 Einkaufsliste</button></div>' +
      (last ? '<p class="muted" style="margin-top:16px">Letzte Schicht: ' + esc(last.sellers) + ', ' + fmtDT(last.end) + '</p>' : '') +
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
      return '<div class="tile' + (p.stock <= 0 ? ' empty' : '') + '" data-a="add" data-id="' + p.id + '" id="t-' + p.id + '">' +
        '<div class="pic">' + picHtml(p) + '</div>' +
        '<div class="name">' + esc(p.name) + '</div>' +
        '<div class="price">' + eur(p.price) + '</div>' +
        '<div class="stock ' + cls + '">' + (p.stock <= 0 ? 'Leer' : 'Lager: ' + p.stock) + '</div>' +
        '<div class="badge hidden"></div></div>';
    }).join('');
    if (!prods.length) tiles = '<div class="card">Noch keine Produkte. Herr Putz kann sie im Admin-Bereich anlegen.</div>';
    return topBar('👤 ' + esc(sh.sellers) + ' · seit ' + fmtTime(sh.start),
      helpBtn() + '<button class="btn light small" data-a="end-shift">⏹ Schicht beenden</button>' +
      '<button class="btn light small" data-a="admin">🔒 Admin</button>', true) +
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

  var shownQty = {}; // was der Warenkorb zuletzt gezeigt hat (für die Effekte)
  function updateCart() {
    var list = $('#cart-list');
    if (!list) return;
    var prev = shownQty;
    shownQty = {};
    var html = ui.cartOrder.map(function (id) {
      var p = product(id); if (!p) return '';
      var q = ui.cart[id];
      shownQty[id] = q;
      var isNew = !(id in prev);
      return '<div class="row' + (isNew ? ' row-in' : '') + '"><div class="n">' + esc(p.name) + '<small>' + eur(p.price) + '</small></div>' +
        '<div class="qty"><button data-a="dec" data-id="' + id + '">−</button>' +
        '<div class="num' + (!isNew && prev[id] !== q ? ' bump' : '') + '" data-a="setqty" data-id="' + id + '">' + q + '</div>' +
        '<button data-a="inc" data-id="' + id + '">+</button></div>' +
        '<div class="lt">' + eur(p.price * q) + '</div></div>';
    }).join('');
    list.innerHTML = html || '<div class="cart-empty">Tippe auf ein Produkt,<br>um es hinzuzufügen.</div>';
    var tot = $('#cart-total'), txt = eur(cartTotal());
    if (tot.textContent !== txt) { tot.textContent = txt; fx('replay', tot, 'roll'); }
    $('#pay-btn').disabled = !ui.cartOrder.length;
    // Badges an den Kacheln
    sellable().forEach(function (p) {
      var tile = document.getElementById('t-' + p.id);
      if (!tile) return;
      var q = ui.cart[p.id] || 0;
      var b = tile.lastChild;
      if (q) { b.textContent = q; b.className = 'badge'; tile.className = tile.className.replace(' in-cart', '') + ' in-cart'; }
      else { b.className = 'badge hidden'; tile.className = tile.className.replace(' in-cart', ''); }
    });
    persistCart();
    coachUpdate();
  }

  // Offenen Warenkorb merken: Wird die App mitten im Verkauf neu geladen, sieht Herr Putz das im Bericht.
  function persistCart() {
    if (ui.practice || !state.shift) return;
    try {
      if (ui.cartOrder.length) localStorage.setItem(CART_KEY, JSON.stringify({ s: state.shift.id, c: ui.cart, o: ui.cartOrder }));
      else localStorage.removeItem(CART_KEY);
    } catch (e) { /* egal */ }
  }
  function cartValue(cart, order) {
    var amt = 0, n = 0;
    order.forEach(function (id) { var p = product(id), q = cart[id] || 0; if (p) { amt += p.price * q; n += q; } });
    return { amt: amt, n: n };
  }
  function logCancel(type, amt, n) {
    if (!state.shift || !n) return;
    state.cancels.push({ t: Date.now(), s: state.shift.id, type: type, amt: amt, n: n });
    if (state.cancels.length > 3000) state.cancels.splice(0, state.cancels.length - 3000);
    save();
  }
  function checkLostCart() {
    var raw = null;
    try { raw = localStorage.getItem(CART_KEY); localStorage.removeItem(CART_KEY); } catch (e) { /* egal */ }
    if (!raw || !state.shift) return;
    var c;
    try { c = JSON.parse(raw); } catch (e) { return; }
    if (!c || c.s !== state.shift.id || !c.o) return;
    var v = cartValue(c.c || {}, c.o);
    if (v.n) { logCancel('reload', v.amt, v.n); toast('Der offene Warenkorb wurde beim Neuladen verworfen.'); }
  }

  function setQty(id, q) {
    var p = product(id);
    if (!p) return;
    if (q < 0) q = 0;
    var old = ui.cart[id] || 0;
    if (q < old) logCancel('remove', (old - q) * p.price, old - q);
    if (q > 0 && q > p.stock) toast('Achtung: Laut Lager nur noch ' + p.stock + '× ' + p.name, 'bad');
    if (q === 0) {
      delete ui.cart[id];
      ui.cartOrder = ui.cartOrder.filter(function (x) { return x !== id; });
    } else {
      if (!ui.cart[id]) ui.cartOrder.push(id);
      ui.cart[id] = q;
    }
    updateCart();
  }

  function clearCart() { ui.cart = {}; ui.cartOrder = []; updateCart(); }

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
          closeModal();
          completeSale(total, given);
        }
      }
    };
    openModal(m);
  }

  function completeSale(total, given) {
    var items = ui.cartOrder.map(function (id) {
      var p = product(id);
      p.stock -= ui.cart[id];
      var it = [id, ui.cart[id], p.price];
      if (p.cost != null) it.push(p.cost); // Einkaufspreis merken (für Gewinn)
      return it;
    });
    state.sales.push({ id: uid(), t: Date.now(), s: state.shift.id, i: items, tot: total, giv: given });
    if (ui.practice) ui.practice.sold++;
    save();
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
    return topBar('Schicht starten', '<button class="btn light small" data-a="flow-cancel">Abbrechen</button>') +
      '<div class="page"><div class="card"><h2>1. Wer verkauft?</h2>' +
      '<div class="field"><label>Namen (z. B. „Lena, Tim“)</label>' +
      '<input type="text" id="sellers" data-bind="sellers" value="' + esc(f.sellers) + '" autocomplete="off" placeholder="Namen eintragen"></div></div>' +
      '<div class="card"><h2>2. Geld in der Kasse zählen</h2>' +
      '<p class="muted" style="margin-top:-6px">Tippe bei jeder Münze / jedem Schein auf die Zahl und gib die Anzahl ein.</p>' +
      renderCounter(f.counts) + '</div>' +
      '<button class="btn primary big block" data-a="start-confirm">▶ Schicht starten</button></div>';
  }

  // ---------- Schicht beenden
  function renderEnd() {
    var f = ui.flow;
    var head = topBar('Schicht beenden – Schritt ' + f.step + ' von ' + (state.settings.requireStockCount ? 2 : 1),
      '<button class="btn light small" data-a="flow-cancel">Zurück zum Verkauf</button>');
    if (f.step === 1) {
      return head + '<div class="page"><div class="card"><h2>Geld in der Kasse zählen</h2>' +
        '<p class="muted" style="margin-top:-6px">Zählt das ganze Geld in der Kasse genau. Ehrlich zählen – die App vergleicht das mit den Verkäufen.</p>' +
        renderCounter(f.counts) + '</div>' +
        '<button class="btn primary big block" data-a="end-next">Weiter ▶</button></div>';
    }
    var rows = sellable().map(function (p) {
      var v = f.stock[p.id];
      return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b></td>' +
        '<td class="r" style="width:170px"><button class="numbox' + (v == null ? ' pending' : '') + '" style="text-align:center" data-a="stockcount" data-id="' + p.id + '">' +
        (v == null ? 'Zählen…' : v + ' Stück') + '</button></td></tr>';
    }).join('');
    var missing = sellable().filter(function (p) { return f.stock[p.id] == null; }).length;
    return head + '<div class="page"><div class="card"><h2>Lager zählen</h2>' +
      '<p class="muted" style="margin-top:-6px">Zählt, wie viele Stück von jedem Produkt noch da sind.</p>' +
      '<table class="list">' + rows + '</table></div>' +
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
    var sh = state.shift;
    var f = ui.flow;
    var counted = cashFromCounts(f.counts);
    var sum = shiftSummary(sh);
    var stockDiffs = [];
    if (state.settings.requireStockCount) {
      sellable().forEach(function (p) {
        var c = f.stock[p.id];
        if (c == null) return;
        var d = c - p.stock;
        stockDiffs.push([p.id, p.stock, c]);
        if (d !== 0) logMove({ type: 'count', pid: p.id, qty: d, note: 'Inventur Schichtende' });
        p.stock = c;
      });
    }
    var closed = {
      id: sh.id, start: sh.start, end: Date.now(), sellers: sh.sellers,
      startCash: sh.startCash, startExpected: sh.startExpected, cash: sh.cash || [],
      revenue: sum.revenue, count: sum.count, voids: sum.voids, voidSum: sum.voidSum,
      expected: sum.expected, counted: counted, diff: counted - sum.expected,
      counts: f.counts, stock: stockDiffs, items: sum.items,
      checks: sh.checks || [], cancels: L.cancelSummary(state.cancels, sh.id)
    };
    state.shifts.push(closed);
    state.cashExpected = counted;
    state.shift = null;
    save();
    dailySnapshot();
    ui.flow = null; ui.cart = {}; ui.cartOrder = [];
    ui.view = 'ended';
    render();
  }

  // ------------------------------------------------------------------ Admin
  function showPinLocked(wait) {
    var min = Math.max(1, Math.ceil(wait / 60000));
    infoBox('🔒 Admin gesperrt', '<p>Zu viele falsche PIN-Versuche. Der Admin-Bereich ist für <b>' + plural(min, 'Minute', 'Minuten') +
      '</b> gesperrt.</p><p class="muted">Herr Putz sieht beim nächsten Login, wann es falsche Versuche gab.</p>');
  }

  function askPin(onOk) {
    var lock = L.pinStatus(state.sec, Date.now());
    if (lock.locked) { showPinLocked(lock.wait); return; }
    var buf = '';
    openModal({
      render: function () {
        var dots = '';
        for (var i = 0; i < buf.length; i++) dots += '●';
        return '<h2>🔒 Admin-PIN</h2><div class="np-display" style="text-align:center;letter-spacing:8px">' + (dots || '&nbsp;') + '</div>' +
          '<div class="np">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return '<button data-a="k" data-k="' + k + '">' + k + '</button>'; }).join('') +
          '<button data-a="cancel">✕</button><button data-a="k" data-k="0">0</button><button data-a="del">⌫</button></div>' +
          '<button class="btn ok block big" style="margin-top:12px" data-a="ok">Entsperren</button>';
      },
      on: {
        k: function (el) { if (buf.length < 8) { buf += el.getAttribute('data-k'); renderModal(); } },
        del: function () { buf = buf.slice(0, -1); renderModal(); },
        cancel: function () { closeModal(); },
        ok: function () {
          if (buf === state.pin) {
            var r = L.pinSucceeded(state.sec);
            state.sec = r.sec;
            ui.pinAlert = r.unseen.length ? r.unseen : null;
            save(); closeModal(); onOk();
            return;
          }
          buf = '';
          state.sec = L.pinFailed(state.sec, Date.now());
          save();
          var now = L.pinStatus(state.sec, Date.now());
          if (now.locked) { closeModal(); showPinLocked(now.wait); return; }
          renderModal();
          toast('Falsche PIN – noch ' + plural(5 - state.sec.fails, 'Versuch', 'Versuche'), 'bad');
        }
      }
    });
  }

  var ADMIN_TABS = [['overview', 'Übersicht'], ['stats', 'Statistik'], ['products', 'Produkte & Preise'], ['stock', 'Lager'], ['shopping', 'Einkauf'],
    ['shifts', 'Schichten'], ['sales', 'Verkäufe'], ['settings', 'Einstellungen']];

  function renderAdmin() {
    var tabs = '<div class="tabs" data-ind="tabs">' + ADMIN_TABS.map(function (t) {
      return '<button class="' + (ui.adminTab === t[0] ? 'on' : '') + '" data-a="tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '<i class="ind"></i></div>';
    var body = {
      overview: adminOverview, stats: adminStats, products: adminProducts, stock: adminStock, shopping: adminShopping,
      shifts: adminShifts, sales: adminSales, settings: adminSettings
    }[ui.adminTab]();
    var pinWarn = state.pin === '1234'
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
  function stockLossOf(sh) {
    var n = 0, val = 0;
    (sh.stock || []).forEach(function (s) {
      var d = s[2] - s[1];
      if (d < 0) { n += -d; var p = product(s[0]); val += -d * (p ? p.price : 0); }
    });
    return { n: n, val: val };
  }

  function adminOverview() {
    var today = dayKey(Date.now());
    var rev = 0, cnt = 0;
    state.sales.forEach(function (s) { if (!s.voided && dayKey(s.t) === today) { rev += s.tot; cnt++; } });
    var diffSum = 0, lossN = 0;
    var last = state.shifts.slice(-30);
    last.forEach(function (sh) { diffSum += sh.diff; lossN += stockLossOf(sh).n; });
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
    html += setupCard();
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
        '<br>Bisher verkauft: <b>' + eur(s.revenue) + '</b> (' + plural(s.count, 'Verkauf', 'Verkäufe') + ')' +
        '<br>Soll in der Kasse jetzt: <b>' + eur(s.expected) + '</b>' +
        '<br>Abgebrochene Warenkörbe: <b>' + cs.total.count + '</b>' + (cs.total.count ? ' (' + eur(cs.total.sum) + ')' : '') +
        (checks.length ? '<br>Kontrollen: ' + checks.map(function (c) { return fmtTime(c.t) + ' ' + diffPill(c.diff); }).join(' ') : '') + '</p>' +
        '<p class="muted sub">Spontan-Kontrolle = die Kasse jetzt sofort zählen und mit dem Soll vergleichen. Am besten unangekündigt.</p></div>';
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
        var loss = stockLossOf(sh);
        return '<tr><td>' + fmtDate(sh.start) + '<br><small class="muted">' + fmtTime(sh.start) + '–' + fmtTime(sh.end) + '</small></td>' +
          '<td>' + esc(sh.sellers) + '</td><td class="r">' + eur(sh.revenue) + '</td>' +
          '<td class="r">' + diffPill(sh.diff) + '</td>' +
          '<td class="r">' + (loss.n ? '<span class="pill bad">' + loss.n + ' Stk</span>' : '<span class="pill ok">0</span>') + '</td>' +
          '<td class="r"><button class="btn small" data-a="shift-detail" data-id="' + sh.id + '">Details</button></td></tr>';
      }).join('') + '</table>';
  }

  function adminShifts() {
    var start = state.shifts.slice().reverse();
    return '<div class="card"><h2>Alle Schichten</h2>' +
      '<p class="muted" style="margin-top:-6px"><b>Kasse</b>: gezähltes Geld minus erwartetes Geld (Anfangsgeld + Verkäufe). ' +
      'Minus = Geld fehlt. <b>Ware fehlt</b>: Stück, die beim Zählen weniger da waren als laut Verkäufen da sein müssten.</p>' +
      shiftTable(start) + '</div>';
  }

  function shiftDetail(id) {
    var sh = null;
    state.shifts.forEach(function (s) { if (s.id === id) sh = s; });
    if (!sh) return;
    var html = '<p>👤 <b>' + esc(sh.sellers) + '</b><br>' + fmtDT(sh.start) + ' – ' + fmtTime(sh.end) + '</p>';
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
    var itemIds = Object.keys(sh.items || {});
    if (itemIds.length) {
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
        }).join('') + '</table><p class="muted sub">Ein paar Korrekturen sind normal. Viele abgebrochene Warenkörbe + fehlendes Geld = genauer hinschauen.</p>';
    }
    if (sh.stock && sh.stock.length) {
      html += '<h3>Lager-Zählung</h3><table class="list"><tr><th>Produkt</th><th class="r">Soll</th><th class="r">Gezählt</th><th class="r">Differenz</th></tr>' +
        sh.stock.map(function (s) {
          var d = s[2] - s[1];
          return '<tr><td>' + esc(pName(s[0])) + '</td><td class="r">' + s[1] + '</td><td class="r">' + s[2] + '</td><td class="r">' +
            (d === 0 ? '<span class="pill ok">0</span>' : '<span class="pill ' + (d < 0 ? 'bad' : 'warn') + '">' + (d > 0 ? '+' : '') + d + '</span>') + '</td></tr>';
        }).join('') + '</table>';
    }
    infoBox('Schicht vom ' + fmtDate(sh.start), html);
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
          confirmBox('Produkt löschen?', '„' + esc(p.name) + '“ wird gelöscht. Alte Verkäufe bleiben in den Berichten erhalten.', 'Löschen', function () {
            var used = state.sales.some(function (s) { return s.i.some(function (it) { return it[0] === p.id; }); });
            if (used) { p.deleted = true; p.active = false; }
            else state.products = state.products.filter(function (x) { return x.id !== p.id; });
            setImg(p.id, null);
            save(); closeModal(); render(); toast('Gelöscht');
          }, true);
        },
        save: function () {
          var name = String(d.name || '').trim();
          if (!name) { toast('Bitte einen Namen eingeben', 'bad'); return; }
          if (d.price <= 0) { toast('Bitte einen Preis eingeben', 'bad'); return; }
          var target = p;
          if (!target) {
            target = { id: uid(), name: name, price: d.price, stock: d.stock, active: d.active, color: d.color, cost: d.cost, pack: d.pack };
            state.products.push(target);
            if (d.stock) logMove({ type: 'in', pid: target.id, qty: d.stock, note: 'Neues Produkt' });
          } else {
            if (target.price !== d.price) logMove({ type: 'price', pid: target.id, from: target.price, to: d.price });
            target.name = name; target.price = d.price; target.active = d.active; target.color = d.color;
            target.cost = d.cost; target.pack = d.pack;
          }
          if (!d.img) { target.pic = null; setImg(target.id, null); }
          else if (d.img === target.pic) setImg(target.id, null);
          else if (d.img !== getImg(target.id)) setImg(target.id, d.img);
          save(); closeModal(); render(); toast('Gespeichert', 'ok');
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
          state.products.push(fromCatalog(c));
          save(); render(); renderModal(); toast(c.name + ' hinzugefügt', 'ok');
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
    var typeLabel = { 'in': 'Ware rein', fix: 'Korrektur', count: 'Inventur', price: 'Preis', cash: 'Kasse', check: 'Kontrolle' };
    return '<div class="card"><h2>Lagerbestand</h2>' +
      '<p class="muted" style="margin-top:-6px">„Ware rein“ = neu eingekaufte Ware dazurechnen. „Korrigieren“ = den echten, gezählten Bestand eintragen.</p>' +
      '<table class="list"><tr><th></th><th>Produkt</th><th class="r">Bestand</th><th></th></tr>' +
      prods.map(function (p) {
        return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b>' + (p.active ? '' : ' <span class="pill">ausgeblendet</span>') + '</td>' +
          '<td class="r"><b class="' + (p.stock <= 0 ? 'minus' : '') + '">' + p.stock + '</b></td>' +
          '<td class="r" style="white-space:nowrap"><button class="btn small ok" data-a="stock-in" data-id="' + p.id + '">＋ Ware rein</button> ' +
          '<button class="btn small" data-a="stock-fix" data-id="' + p.id + '">Korrigieren</button></td></tr>';
      }).join('') + '</table></div>' +
      '<div class="card"><h2>Letzte Änderungen</h2>' + (moves.length ? '<table class="list">' + moves.map(function (m) {
        var what;
        if (m.type === 'price') what = esc(pName(m.pid)) + ': ' + eur(m.from) + ' → ' + eur(m.to);
        else if (m.type === 'cash') what = (m.amt < 0 ? 'Geld entnommen ' : 'Geld eingelegt ') + eur(Math.abs(m.amt)) + (m.note ? ' – ' + esc(m.note) : '');
        else if (m.type === 'void') what = 'Verkauf storniert (' + eur(m.amt) + ')';
        else if (m.type === 'check') what = 'Spontan-Kontrolle der Kasse: ' + diffPill(m.amt);
        else what = esc(pName(m.pid)) + ': <span class="' + (m.qty < 0 ? 'minus' : 'plus') + '">' + (m.qty > 0 ? '+' : '') + m.qty + '</span>' + (m.note ? ' <small class="muted">' + esc(m.note) + '</small>' : '');
        return '<tr><td style="white-space:nowrap"><small>' + fmtDT(m.t) + '</small></td><td>' + (typeLabel[m.type] || (m.type === 'void' ? 'Storno' : m.type)) + '</td><td>' + what + '</td></tr>';
      }).join('') + '</table>' : '<p class="muted">Noch nichts.</p>') + '</div>';
  }

  // ---------- Verkäufe
  function adminSales() {
    var list = state.sales.slice(-150).reverse();
    return '<div class="card"><h2>Verkäufe (die letzten 150)</h2>' +
      '<p class="muted" style="margin-top:-6px">Falsch gebuchte Verkäufe kann nur Herr Putz stornieren. Die Ware wird dann wieder ins Lager gebucht.</p>' +
      (list.length ? '<table class="list"><tr><th>Zeit</th><th>Artikel</th><th class="r">Summe</th><th class="r">Gegeben</th><th></th></tr>' +
        list.map(function (s) {
          return '<tr' + (s.voided ? ' style="opacity:.45;text-decoration:line-through"' : '') + '><td style="white-space:nowrap"><small>' + fmtDT(s.t) + '</small></td><td>' +
            s.i.map(function (it) { return it[1] + '× ' + esc(pName(it[0])); }).join(', ') + '</td>' +
            '<td class="r"><b>' + eur(s.tot) + '</b></td><td class="r">' + eur(s.giv) + '</td>' +
            '<td class="r">' + (s.voided ? 'storniert' : '<button class="btn small" data-a="void" data-id="' + s.id + '">Storno</button>') + '</td></tr>';
        }).join('') + '</table>' : '<p class="muted">Noch keine Verkäufe.</p>') + '</div>';
  }

  function voidSale(id) {
    var s = null;
    state.sales.forEach(function (x) { if (x.id === id) s = x; });
    if (!s || s.voided) return;
    var closed = !state.shift || state.shift.id !== s.s;
    confirmBox('Verkauf stornieren?', 'Verkauf vom ' + fmtDT(s.t) + ' über ' + eur(s.tot) + ' wird storniert und die Ware zurück ins Lager gebucht.' +
      (closed ? '<br><br><b>Hinweis:</b> Diese Schicht ist schon abgeschlossen – ihr Bericht bleibt unverändert.' : ''), 'Stornieren', function () {
      s.voided = Date.now();
      s.i.forEach(function (it) { var p = product(it[0]); if (p) p.stock += it[1]; });
      logMove({ type: 'void', amt: s.tot });
      save(); render(); toast('Storniert');
    }, true);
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
      '<div class="field"><label>Lager zählen beim Schichtende</label><button class="btn ' + (st.requireStockCount ? 'ok' : '') + '" data-a="toggle" data-k="requireStockCount">' +
      (st.requireStockCount ? '✔ Pflicht (empfohlen)' : 'Aus') + '</button></div>' +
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
      '<p class="muted" style="margin-top:-6px">Alle Daten sind nur auf diesem iPad. Mach einmal pro Woche ein Backup und speichere es in „Dateien“ oder schick es dir per Mail. Die PIN ist nicht im Backup.</p>' +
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
      '<p class="muted" style="text-align:center">SnackPilot · Version 3.0</p>';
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
        if (state.shift) {
          state.shift.cash = state.shift.cash || [];
          state.shift.cash.push({ t: Date.now(), amt: amt });
        } else if (state.cashExpected != null) {
          state.cashExpected += amt;
        }
        logMove({ type: 'cash', amt: amt });
        save(); render(); toast('Eingetragen', 'ok');
      }
    });
  }

  function changePin() {
    var first = null;
    function ask(title) {
      var buf = '';
      openModal({
        render: function () {
          var dots = ''; for (var i = 0; i < buf.length; i++) dots += '●';
          return '<h2>' + title + '</h2><p class="muted">4 bis 8 Ziffern</p><div class="np-display" style="text-align:center;letter-spacing:8px">' + (dots || '&nbsp;') + '</div>' +
            '<div class="np">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return '<button data-a="k" data-k="' + k + '">' + k + '</button>'; }).join('') +
            '<button data-a="cancel">✕</button><button data-a="k" data-k="0">0</button><button data-a="del">⌫</button></div>' +
            '<button class="btn ok block big" style="margin-top:12px" data-a="ok">OK</button>';
        },
        on: {
          k: function (el) { if (buf.length < 8) { buf += el.getAttribute('data-k'); renderModal(); } },
          del: function () { buf = buf.slice(0, -1); renderModal(); },
          cancel: function () { closeModal(); },
          ok: function () {
            if (buf.length < 4) { toast('Mindestens 4 Ziffern', 'bad'); return; }
            closeModal();
            if (first == null) { first = buf; ask('PIN wiederholen'); }
            else if (first === buf) { state.pin = buf; save(); render(); toast('PIN geändert', 'ok'); }
            else toast('PINs sind nicht gleich – nochmal versuchen', 'bad');
          }
        }
      });
    }
    ask('Neue PIN');
  }

  function allImages() {
    var imgs = {};
    state.products.forEach(function (p) { var i = getImg(p.id); if (i) imgs[p.id] = i; });
    return imgs;
  }
  function markBackup() { state.lastBackup = Date.now(); save(); render(); toast('💾 Backup gespeichert', 'ok'); }
  function exportBackup() {
    var data = JSON.parse(JSON.stringify(state));
    delete data.pin; delete data.sec; // PIN gehört nicht in die Datei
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

  function importBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      var obj;
      try { obj = JSON.parse(r.result); } catch (e) { toast('Das ist keine gültige Backup-Datei', 'bad'); return; }
      if (!obj || obj.app !== 'schulkiosk' || !obj.data) { toast('Das ist keine Kiosk-Backup-Datei', 'bad'); return; }
      confirmBox('Backup laden?', 'Backup vom ' + fmtDT(obj.exported) + ' laden? <b>Alle aktuellen Daten auf diesem iPad werden ersetzt.</b> ' +
        '(Vorher wird automatisch eine Sicherheitskopie gespeichert.)', 'Laden', function () {
        snapshot('import', 'Vor „Backup laden“', function () {
          var pin = state.pin, sec = state.sec; // PIN dieses iPads behalten
          clearAllStorage();
          state = obj.data;
          state.pin = pin; state.sec = sec;
          normalize();
          for (var id in (obj.images || {})) setImg(id, obj.images[id]);
          save(); ui.cart = {}; ui.cartOrder = []; render(); toast('Backup geladen', 'ok');
        });
      }, true);
    };
    r.readAsText(file);
  }
  function clearAllStorage() {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('kiosk-') === 0) keys.push(k); }
    keys.forEach(function (k) { localStorage.removeItem(k); });
    imgCache = {};
  }

  // ------------------------------------------------------------------ Erste Schritte (Checkliste für Herrn Putz)
  function setupItems() {
    var prods = listed().filter(function (p) { return p.active; });
    return [
      { done: state.pin !== '1234', text: 'Eigene Admin-PIN festlegen', a: 'pin' },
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
      stat('Verlust (Geld + Ware)', eur(loss), plural(shifts.length, 'Schicht', 'Schichten'), loss > 0 ? 'minus' : '') +
      '</div>';
    if (!st.count) html += '<div class="card"><p class="muted">Keine Verkäufe in diesem Zeitraum.</p></div>';
    else html += chartDays(st) + chartWeekday(st) + chartBreaks(st) + chartTop(st);
    return html + chartTheft(from);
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

  function chartTheft(from) {
    var tr = L.theftTrend(state.shifts, priceOf);
    var head;
    if (!state.shifts.length) head = '<p class="muted">Noch keine abgeschlossenen Schichten.</p>';
    else if (!tr.enough) head = '<p class="muted">Für einen Trend braucht es mindestens 6 Schichten (bisher ' + state.shifts.length + ').</p>';
    else {
      var same = tr.recent === tr.early, better = tr.recent < tr.early;
      head = '<div class="trend"><div>Verlust pro Schicht: früher Ø <b>' + eur(tr.early) + '</b> → jetzt Ø <b>' + eur(tr.recent) + '</b></div>' +
        '<span class="pill ' + (same ? '' : better ? 'ok' : 'bad') + '">' + (same ? '= gleich' : better ? '↓ weniger Verlust' : '↑ mehr Verlust') + '</span></div>' +
        '<p class="muted sub">„früher“ = erstes Drittel aller Schichten, „jetzt“ = letztes Drittel. Verlust = fehlendes Geld + fehlende Ware.</p>';
    }
    var cn = 0, csum = 0;
    state.cancels.forEach(function (c) { if (c.t >= from) { cn++; csum += c.amt; } });
    head += '<p class="muted sub">Abgebrochene Warenkörbe im gewählten Zeitraum: <b>' + cn + '</b>' + (cn ? ' (' + eur(csum) + ')' : '') + '</p>';
    var any = tr.weeks.some(function (w) { return w.loss > 0; });
    var data = tr.weeks.map(function (w) {
      return { label: shortDay(w.key), value: w.loss,
        tip: 'Woche ab ' + fmtDay(w.key) + ': Verlust ' + eur(w.loss) + ' (Geld fehlt ' + eur(w.cashLoss) + ', Ware fehlt ' + w.items + ' Stk = ' + eur(w.goods) + ') · ' + plural(w.shifts, 'Schicht', 'Schichten') };
    });
    var chart = !tr.weeks.length ? '' : any ? colChart(data, true) : '<p class="big-ok">✅ In keiner Woche hat etwas gefehlt.</p>';
    return chartCard('theft', '🕵️ Klau-Trend', 'Verlust pro Woche, alle Schichten (unabhängig vom Zeitraum oben)', head, chart,
      table(['Woche ab', 'Schichten', 'Kasse', 'Ware fehlt', 'Verlust'], tr.weeks.map(function (w) {
        return [fmtDay(w.key), w.shifts, signedEur(w.cash), w.items + ' Stk (' + eur(w.goods) + ')', eur(w.loss)];
      })), 'Tippe auf eine Säule für Details.');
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
    var html = '';
    if (!list.enoughData) html += '<p class="note">ℹ Noch wenig Daten (' + plural(list.salesDays, 'Verkaufstag', 'Verkaufstage') + '). Die Vorschläge werden genauer, je länger die App benutzt wird.</p>';
    if (buy.length) {
      html += '<div class="shop-list">' + buy.map(function (i) {
        var p = product(i.pid);
        return '<div class="shop-item"><div class="thumb">' + (p ? picHtml(p) : '') + '</div>' +
          '<div class="si-main"><b>' + esc(i.name) + '</b><small class="' + (i.stock <= 0 ? 'minus' : 'muted') + '">' +
          (i.stock <= 0 ? 'Leer!' : 'Noch ' + i.stock + ' da · ' + daysText(i.daysLeft)) + '</small></div>' +
          '<div class="si-buy"><b>' + buyText(i) + '</b>' + (i.costSum != null ? '<small class="muted">ca. ' + eur(i.costSum) + '</small>' : '') + '</div>' +
          (admin ? '<button class="btn small ok" data-a="bought" data-id="' + i.pid + '" data-q="' + i.buy + '">✔ Eingekauft</button>' : '') + '</div>';
      }).join('') + '</div>' +
        '<div class="pay-line"><span>Kostet ungefähr</span><b>' + eur(list.total) + (list.totalKnown ? '' : ' +') + '</b></div>' +
        (list.totalKnown ? '' : '<p class="muted small-note">Für manche Produkte fehlt der Einkaufspreis (Admin → Produkte & Preise).</p>');
    } else html += '<p class="big-ok">✅ Im Moment muss nichts gekauft werden.</p>';
    if (slow.length) {
      html += '<h3>😴 Verkauft sich kaum</h3><p class="muted">In 4 Wochen nichts verkauft: ' + slow.map(function (i) {
        return '<b>' + esc(i.name) + '</b> (' + i.stock + ' da)';
      }).join(', ') + '. Erstmal nicht nachkaufen – vielleicht billiger anbieten?</p>';
    }
    if (ok.length) {
      html += '<h3>👍 Genug da</h3><p class="muted">' + ok.map(function (i) {
        return esc(i.name) + ' (' + i.stock + (i.daysLeft != null ? ', ' + daysText(i.daysLeft) : '') + ')';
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
    { text: '💰 Der Kunde gibt dir einen Schein. Tippe auf „+5 €“.', target: '.quick [data-v="500"]', done: function () { var p = payInfo(); return !!p && p.given > 0 && p.given >= p.total; } },
    { text: '✅ Grün = Rückgeld. Gib es dem Kunden. Dann tippe auf „Verkauf abschließen“.', target: '.modal [data-a="done"]', done: function () { return ui.practice.sold > 0; } }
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
    state.shift = { id: 'uebung', start: Date.now(), sellers: 'Übung', startCash: 0, cash: [], checks: [] };
    state.products.forEach(function (p) { if (p.stock < 20) p.stock = 20; });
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
    if (p.done) state.setup.practiced = true;
    save();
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
          '<li><b>▶ Schicht starten:</b> Namen eintragen und das Geld in der Kasse zählen.</li>' +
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
        return '<h2>❓ Hilfe</h2><div class="help">' +
          '<h3>🛒 So verkaufst du</h3><ol class="steps">' +
          '<li>Tippe auf das <b>Produkt</b>. Jedes Tippen = 1 Stück mehr.</li>' +
          '<li>Mehr oder weniger? Im Warenkorb auf <b>＋</b> oder <b>−</b> tippen. Viele Stück? Auf die <b>Zahl</b> tippen und eintippen.</li>' +
          '<li>Tippe auf <b>💶 Bezahlen</b>.</li>' +
          '<li>Tippe an, wie viel Geld der Kunde gibt (z. B. <b>+5 €</b>). Genau passend? Dann <b>Passend</b>.</li>' +
          '<li>Die App zeigt das <b>Rückgeld in Grün</b>. Gib genau so viel zurück.</li>' +
          '<li>Tippe auf <b>✔ Verkauf abschließen</b>. Fertig!</li></ol>' +
          '<h3>↩ Vertippt?</h3><p>Vor dem Bezahlen: mit <b>−</b> weniger machen oder <b>Leeren</b> tippen. Schon abgeschlossen? Sag Herrn Putz Bescheid – nur er kann einen Verkauf stornieren. Abgebrochene Warenkörbe sieht Herr Putz im Bericht.</p>' +
          '<h3>▶ Schicht starten</h3><p>Namen aller Verkäufer eintragen. Dann das Geld in der Kasse zählen: Bei jeder Münze und jedem Schein auf die Zahl tippen und eintippen, wie viele es sind.</p>' +
          '<h3>⏹ Schicht beenden</h3><p>Geld zählen, dann die Produkte zählen. Ehrlich zählen – die App vergleicht alles mit den Verkäufen.</p>' +
          '<h3>🛒 Einkaufsliste</h3><p>Auf dem Startbildschirm. Zeigt, was gekauft werden muss und ungefähr wie viel es kostet.</p>' +
          '<h3>😵 Etwas klappt nicht?</h3><p>App schließen und neu öffnen – die Daten bleiben gespeichert. Sonst Herrn Putz holen.</p></div>' +
          '<div class="btn-row" style="margin-top:14px">' +
          (ui.practice ? '' : '<button class="btn primary" data-a="go-practice" style="flex:1">🎓 Übung starten</button>') +
          '<button class="btn" data-a="go-privacy" style="flex:1">🔒 Datenschutz</button>' +
          '<button class="btn" data-a="close" style="flex:1">Schließen</button></div>';
      },
      on: {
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
      '<li>Schichten: Namen der Verkäufer, gezähltes Geld und Differenzen</li>' +
      '<li>Abgebrochene Warenkörbe und Kontrollen (nur für Herrn Putz)</li></ul>' +
      '<h3>Wer sieht was?</h3><p>Schüler sehen den Verkauf, die Hilfe und die Einkaufsliste. Berichte, Statistik und Kassen-Differenzen sieht nur Herr Putz mit der PIN.</p>' +
      '<h3>Internet</h3><p>Die App läuft ohne Internet. Nur beim ersten Öffnen und für Updates wird sie von GitHub Pages geladen – dabei sieht GitHub, wie bei jeder Webseite, die IP-Adresse. ' +
      'Die Foto-Suche im Admin-Bereich schickt nur den Suchbegriff an Open Food Facts.</p>' +
      '<h3>Löschen</h3><p>Admin → Einstellungen: alte Verkäufe löschen oder alles löschen. Die automatischen Sicherheitskopien lassen sich dort ebenfalls löschen.</p>' +
      '<h3>Backups</h3><p>Backup-Dateien enthalten die Namen der Verkäufer (aber keine PIN). Bitte sicher aufbewahren und nicht herumschicken.</p>' +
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
          state.settings.breaks = out;
          state.setup.breaksOk = true;
          save(); closeModal(); render(); toast('Pausenzeiten gespeichert', 'ok');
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
    snapshot('daily', 'Tägliche Kopie', function (ok) { if (ok) { state.lastSnap = Date.now(); save(); } });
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
      ui.flow = { sellers: '', counts: {} };
      ui.view = 'start'; render();
    },
    'start-confirm': function () {
      var f = ui.flow;
      var sellers = String(f.sellers || '').trim();
      if (!sellers) { toast('Bitte Namen eintragen', 'bad'); var i = $('#sellers'); if (i) i.focus(); return; }
      var cash = cashFromCounts(f.counts);
      confirmBox('Schicht starten?', 'Verkäufer: <b>' + esc(sellers) + '</b><br>Geld in der Kasse: <b>' + eur(cash) + '</b>', 'Starten', function () {
        state.shift = { id: uid(), start: Date.now(), sellers: sellers, startCash: cash, startExpected: state.cashExpected, cash: [] };
        save(); ui.flow = null; ui.view = 'sell'; render();
        toast('Schicht gestartet – viel Erfolg!', 'ok');
      });
    },
    'end-shift': function () {
      if (ui.cartOrder.length) { toast('Erst den Warenkorb abschließen oder leeren', 'bad'); return; }
      ui.flow = { step: 1, counts: {}, stock: {} };
      ui.view = 'end'; render();
    },
    'end-next': function () {
      var cash = cashFromCounts(ui.flow.counts);
      confirmBox('Geld fertig gezählt?', 'Gezählt: <b>' + eur(cash) + '</b><br>Bitte nochmal prüfen – danach kann das nicht mehr geändert werden.', 'Stimmt so', function () {
        if (state.settings.requireStockCount && sellable().length) { ui.flow.step = 2; render(); }
        else finishShift();
      });
    },
    'end-back': function () { ui.flow.step = 1; render(); },
    'end-finish': function () {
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
        title: pName(id) + ' – wie viele sind noch da?', value: ui.flow.stock[id] || 0,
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
      if (ui.cartOrder.length) { var v = cartValue(ui.cart, ui.cartOrder); logCancel('clear', v.amt, v.n); }
      clearCart();
    },
    'pay': function () { if (ui.cartOrder.length) openPay(); },

    'admin': function () {
      askPin(function () { ui.view = 'admin'; ui.adminTab = 'overview'; render(); });
    },
    'admin-exit': function () { ui.view = 'sell'; ui.pinAlert = null; render(); },
    'pin-alert-ok': function () { ui.pinAlert = null; render(); },
    'setup-hide': function () { state.setup.hidden = true; save(); render(); },

    // Hilfe, Übung, Datenschutz, Einkaufsliste
    'help': function () { showHelp(); },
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
        state.shift.checks = state.shift.checks || [];
        state.shift.checks.push(c);
        logMove({ type: 'check', amt: c.diff });
        save(); ui.flow = null; ui.view = 'admin'; ui.adminTab = 'overview'; render();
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
          if (!v) return;
          product(id).stock += v;
          logMove({ type: 'in', pid: id, qty: v, note: 'Einkauf' });
          save(); render(); toast('+' + v + ' ' + pName(id) + ' im Lager', 'ok');
        }
      });
    },
    'coverdays': function () {
      numpad({
        title: 'Einkauf soll für wie viele Verkaufstage reichen?', value: state.settings.coverDays || 5,
        onOk: function (v) { state.settings.coverDays = Math.max(1, Math.min(60, v || 5)); save(); render(); }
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
            clearAllStorage();
            state = JSON.parse(rec.data);
            normalize();
            var imgs = rec.images || {};
            for (var k in imgs) setImg(k, imgs[k]);
            save(); ui.cart = {}; ui.cartOrder = []; render(); toast('Kopie geladen', 'ok');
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
          if (!v) return;
          product(id).stock += v;
          logMove({ type: 'in', pid: id, qty: v });
          save(); render(); toast('+' + v + ' ' + pName(id), 'ok');
        }
      });
    },
    'stock-fix': function (el) {
      var id = el.getAttribute('data-id');
      var p = product(id);
      numpad({
        title: p.name + ': Wie viele sind wirklich da?', hint: 'Laut App: ' + p.stock, value: p.stock,
        onOk: function (v) {
          var d = v - p.stock;
          if (!d) return;
          p.stock = v;
          logMove({ type: 'fix', pid: id, qty: d });
          save(); render(); toast('Bestand korrigiert', 'ok');
        }
      });
    },
    'void': function (el) { voidSale(el.getAttribute('data-id')); },
    'cash-out': function () { cashMove(-1); },
    'cash-in': function () { cashMove(1); },
    'fx-level': function (el) {
      var v = el.getAttribute('data-v');
      if (v === 'auto') fx('remeasure'); // bewusst „Automatisch“ gewählt → neu messen
      state.settings.fx = v; save(); render();
    },
    'toggle': function (el) { var k = el.getAttribute('data-k'); state.settings[k] = !state.settings[k]; save(); render(); },
    'lowstock': function () {
      numpad({ title: 'Warnung ab wie vielen Stück?', value: state.settings.lowStock, onOk: function (v) { state.settings.lowStock = v; save(); render(); } });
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
          state.sales = state.sales.filter(function (s) { return s.t >= limit; });
          save(); render(); toast('Gelöscht');
        });
      }, true);
    },
    'reset': function () {
      confirmBox('Wirklich ALLES löschen?', 'Alle Produkte, Verkäufe, Schichten und Fotos werden gelöscht. Das kann nicht rückgängig gemacht werden!', 'Alles löschen', function () {
        confirmBox('Ganz sicher?', 'Letzte Warnung. (Eine Sicherheitskopie wird vorher gespeichert.)', 'Ja, alles löschen', function () {
          snapshot('reset', 'Vor „Alles löschen“', function () {
            clearAllStorage(); state = defaultState(); save();
            ui.cart = {}; ui.cartOrder = []; ui.view = 'sell'; render(); toast('Alles gelöscht');
          });
        }, true);
      }, true);
    }
  };

  function moveProduct(id, dir) {
    var arr = state.products;
    var idx = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) idx = i;
    var j = idx + dir;
    while (j >= 0 && j < arr.length && arr[j].deleted) j += dir;
    if (idx < 0 || j < 0 || j >= arr.length) return;
    var t = arr[idx]; arr[idx] = arr[j]; arr[j] = t;
    save(); render();
  }

  function findAction(el, stop) {
    while (el && el !== stop) {
      if (el.getAttribute && el.getAttribute('data-a')) return el;
      el = el.parentNode;
    }
    return null;
  }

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
    var f = actions[a.getAttribute('data-a')];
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
    if ((ui.view === 'admin' || ui.view === 'check') && Date.now() - lastActivity >= AUTO_LOCK_MS) {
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
