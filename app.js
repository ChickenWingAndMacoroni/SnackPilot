/*
 * Schulkiosk – Kassen-App
 * Läuft komplett offline im Browser des iPads. Alle Daten bleiben im iPad (localStorage).
 * Bewusst in einfachem JavaScript geschrieben, damit es auch auf älteren iPads (iOS 12+) flüssig läuft.
 */
(function () {
  'use strict';

  var DATA_KEY = 'kiosk-data-v1';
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
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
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
      settings: { requireStockCount: true, showDiffToSellers: false, lowStock: 5 },
      seed: SEED_VERSION,
      products: CATALOG.map(fromCatalog),
      shift: null,
      shifts: [],
      sales: [],
      moves: [],
      cashExpected: null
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
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(state));
      saveFailedShown = false;
      return true;
    } catch (e) {
      if (!saveFailedShown) {
        saveFailedShown = true;
        alert('ACHTUNG: Speicher ist voll – Daten konnten nicht gespeichert werden!\nBitte Lehrer holen: Admin → Einstellungen → Backup machen und alte Verkäufe löschen.');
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
  function shiftSales(shiftId) { return state.sales.filter(function (s) { return s.s === shiftId; }); }
  function shiftSummary(sh) {
    var sales = shiftSales(sh.id);
    var revenue = 0, count = 0, voids = 0, voidSum = 0, items = {};
    sales.forEach(function (s) {
      if (s.voided) { voids++; voidSum += s.tot; return; }
      revenue += s.tot; count++;
      s.i.forEach(function (it) { items[it[0]] = (items[it[0]] || 0) + it[1]; });
    });
    var cashMoves = 0;
    (sh.cash || []).forEach(function (c) { cashMoves += c.amt; });
    return {
      revenue: revenue, count: count, voids: voids, voidSum: voidSum, items: items,
      cashMoves: cashMoves, expected: sh.startCash + revenue + cashMoves
    };
  }

  // ------------------------------------------------------------------ UI-Zustand
  var ui = {
    view: 'sell',          // sell | start | end | admin | ended
    adminTab: 'overview',
    cart: {},              // productId -> Menge
    cartOrder: [],
    flow: null,            // Daten für Schicht starten/beenden
    modals: []
  };

  // ------------------------------------------------------------------ Toast
  var toastTimer;
  function toast(msg, kind) {
    var t = $('#toast');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast hidden'; }, 2200);
  }

  // ------------------------------------------------------------------ Modals (Stapel)
  function openModal(m) { ui.modals.push(m); renderModal(); }
  function closeModal() { ui.modals.pop(); renderModal(); }
  function topModal() { return ui.modals[ui.modals.length - 1]; }
  function renderModal() {
    var wrap = $('#modal');
    var m = topModal();
    if (!m) { wrap.className = 'modal-wrap hidden'; wrap.innerHTML = ''; return; }
    wrap.className = 'modal-wrap';
    wrap.innerHTML = '<div class="modal' + (m.wide ? ' wide' : '') + '">' + m.render() + '</div>';
    if (m.focus) { var f = wrap.querySelector(m.focus); if (f) f.focus(); }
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
    if (ui.view === 'admin') app.innerHTML = renderAdmin();
    else if (ui.view === 'start') app.innerHTML = renderStart();
    else if (ui.view === 'end') app.innerHTML = renderEnd();
    else if (ui.view === 'ended') app.innerHTML = renderEnded();
    else if (!state.shift) app.innerHTML = renderNoShift();
    else { app.innerHTML = renderSell(); updateCart(); }
  }

  function topBar(info, buttons) {
    return '<div class="top"><h1>🍫 Schulkiosk</h1><div class="info">' + info + '</div>' + buttons + '</div>';
  }

  // ---------- Keine Schicht offen
  function renderNoShift() {
    var last = state.shifts[state.shifts.length - 1];
    return topBar('Keine Schicht offen', '<button class="btn light small" data-a="admin">🔒 Admin</button>') +
      '<div class="page"><div class="center-box card" style="text-align:center">' +
      '<h2 style="font-size:26px">Willkommen am Kiosk!</h2>' +
      '<p class="muted">Bevor verkauft wird, muss eine Schicht gestartet werden.<br>Dabei wird das Geld in der Kasse gezählt.</p>' +
      '<button class="btn primary big block" data-a="start-shift">▶ Schicht starten</button>' +
      (last ? '<p class="muted" style="margin-top:16px">Letzte Schicht: ' + esc(last.sellers) + ', ' + fmtDT(last.end) + '</p>' : '') +
      '</div></div>';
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
    if (!prods.length) tiles = '<div class="card">Noch keine Produkte. Der Lehrer kann sie im Admin-Bereich anlegen.</div>';
    return topBar('👤 ' + esc(sh.sellers) + ' · seit ' + fmtTime(sh.start),
      '<button class="btn light small" data-a="end-shift">⏹ Schicht beenden</button>' +
      '<button class="btn light small" data-a="admin">🔒 Admin</button>') +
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

  function updateCart() {
    var list = $('#cart-list');
    if (!list) return;
    var html = ui.cartOrder.map(function (id) {
      var p = product(id); if (!p) return '';
      var q = ui.cart[id];
      return '<div class="row"><div class="n">' + esc(p.name) + '<small>' + eur(p.price) + '</small></div>' +
        '<div class="qty"><button data-a="dec" data-id="' + id + '">−</button>' +
        '<div class="num" data-a="setqty" data-id="' + id + '">' + q + '</div>' +
        '<button data-a="inc" data-id="' + id + '">+</button></div>' +
        '<div class="lt">' + eur(p.price * q) + '</div></div>';
    }).join('');
    list.innerHTML = html || '<div class="cart-empty">Tippe auf ein Produkt,<br>um es hinzuzufügen.</div>';
    $('#cart-total').textContent = eur(cartTotal());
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
  }

  function setQty(id, q) {
    var p = product(id);
    if (!p) return;
    if (q < 0) q = 0;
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
        var diff = given - total;
        var box = given === 0
          ? '<div class="change" style="background:#f4f6f5;color:#66716d">Wie viel Geld hat der Kunde gegeben?</div>'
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
          completeSale(total, given);
          closeModal();
        }
      }
    };
    openModal(m);
  }

  function completeSale(total, given) {
    var items = ui.cartOrder.map(function (id) {
      var p = product(id);
      p.stock -= ui.cart[id];
      return [id, ui.cart[id], p.price];
    });
    state.sales.push({ id: uid(), t: Date.now(), s: state.shift.id, i: items, tot: total, giv: given });
    save();
    var change = given - total;
    ui.cart = {}; ui.cartOrder = [];
    render();
    toast('✔ Gespeichert' + (change > 0 ? ' – Rückgeld ' + eur(change) : ''), 'ok');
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
        '<td class="r" style="width:170px"><button class="numbox" style="text-align:center' + (v == null ? ';border-color:#c77700' : '') + '" data-a="stockcount" data-id="' + p.id + '">' +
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
      body += '<p class="muted">Das Ergebnis sieht der Lehrer im Admin-Bereich.</p>';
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
      counts: f.counts, stock: stockDiffs, items: sum.items
    };
    state.shifts.push(closed);
    state.cashExpected = counted;
    state.shift = null;
    save();
    ui.flow = null; ui.cart = {}; ui.cartOrder = [];
    ui.view = 'ended';
    render();
  }

  // ------------------------------------------------------------------ Admin
  function askPin(onOk) {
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
          if (buf === state.pin) { closeModal(); onOk(); }
          else { buf = ''; renderModal(); toast('Falsche PIN', 'bad'); }
        }
      }
    });
  }

  var ADMIN_TABS = [['overview', 'Übersicht'], ['products', 'Produkte & Preise'], ['stock', 'Lager'], ['shifts', 'Schichten'], ['sales', 'Verkäufe'], ['settings', 'Einstellungen']];

  function renderAdmin() {
    var tabs = '<div class="tabs">' + ADMIN_TABS.map(function (t) {
      return '<button class="' + (ui.adminTab === t[0] ? 'on' : '') + '" data-a="tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';
    var body = { overview: adminOverview, products: adminProducts, stock: adminStock, shifts: adminShifts, sales: adminSales, settings: adminSettings }[ui.adminTab]();
    var pinWarn = state.pin === '1234'
      ? '<div class="card" style="background:#fbecd2"><b>⚠ Die PIN ist noch 1234.</b> Bitte unter „Einstellungen“ ändern, sonst kommen Schüler in den Admin-Bereich.</div>' : '';
    return topBar('Admin-Bereich (Lehrer)', '<button class="btn light small" data-a="admin-exit">🔓 Sperren & zurück</button>') +
      tabs + '<div class="page">' + pinWarn + body + '</div>';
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
    var html = '<div class="stats">' +
      '<div class="stat"><div class="l">Umsatz heute</div><div class="v">' + eur(rev) + '</div></div>' +
      '<div class="stat"><div class="l">Verkäufe heute</div><div class="v">' + cnt + '</div></div>' +
      '<div class="stat"><div class="l">Kassen-Differenz (letzte 30 Schichten)</div><div class="v ' + (diffSum < 0 ? 'minus' : '') + '">' + signedEur(diffSum) + '</div></div>' +
      '<div class="stat"><div class="l">Fehlende Ware (letzte 30 Schichten)</div><div class="v ' + (lossN ? 'minus' : '') + '">' + lossN + ' Stück</div></div>' +
      '</div>';
    if (state.shift) {
      var s = shiftSummary(state.shift);
      html += '<div class="card"><h2>Offene Schicht</h2><p>👤 <b>' + esc(state.shift.sellers) + '</b> seit ' + fmtTime(state.shift.start) +
        '<br>Bisher verkauft: <b>' + eur(s.revenue) + '</b> (' + plural(s.count, 'Verkauf', 'Verkäufe') + ')' +
        '<br>Soll in der Kasse jetzt: <b>' + eur(s.expected) + '</b></p></div>';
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
      (sh.cash || []).map(function (c) { return '<tr><td>' + (c.amt < 0 ? '− Entnahme' : '+ Einlage') + ' (Lehrer) ' + fmtTime(c.t) + '</td><td class="r">' + eur(c.amt) + '</td></tr>'; }).join('') +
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
      (prods.length ? '<table class="list"><tr><th></th><th>Name</th><th class="r">Preis</th><th class="r">Lager</th><th>Status</th><th></th></tr>' +
        prods.map(function (p, i) {
          return '<tr><td><div class="thumb">' + picHtml(p) + '</div></td><td><b>' + esc(p.name) + '</b></td>' +
            '<td class="r">' + eur(p.price) + '</td><td class="r">' + p.stock + '</td>' +
            '<td>' + (p.active ? '<span class="pill ok">im Verkauf</span>' : '<span class="pill">ausgeblendet</span>') + '</td>' +
            '<td class="r" style="white-space:nowrap">' +
            '<button class="btn small" data-a="prod-up" data-id="' + p.id + '"' + (i === 0 ? ' disabled' : '') + '>↑</button> ' +
            '<button class="btn small" data-a="prod-down" data-id="' + p.id + '"' + (i === prods.length - 1 ? ' disabled' : '') + '>↓</button> ' +
            '<button class="btn small primary" data-a="prod-edit" data-id="' + p.id + '">Bearbeiten</button></td></tr>';
        }).join('') + '</table>' : '<p class="muted">Noch keine Produkte.</p>') +
      '</div><p class="muted">Tipp: Mit ↑ ↓ bestimmst du die Reihenfolge auf dem Verkaufs-Bildschirm. Den Lagerbestand änderst du im Tab „Lager“.</p>';
  }

  var pendingImage = null; // Callback für Dateiauswahl

  function productEditor(id) {
    var p = id ? product(id) : null;
    var d = {
      name: p ? p.name : '', price: p ? p.price : 0, stock: p ? p.stock : 0,
      active: p ? p.active : true, color: p ? p.color : COLORS[Math.floor(Math.random() * COLORS.length)],
      img: p ? picSrc(p) : null
    };
    var m = {
      wide: true,
      data: d,
      render: function () {
        var prev = d.img ? '<img src="' + d.img + '" alt="">' : '<div class="ph" style="background:' + esc(d.color) + '">' + esc(initials(d.name || '?')) + '</div>';
        return '<h2>' + (p ? 'Produkt bearbeiten' : 'Neues Produkt') + '</h2>' +
          '<div style="display:flex"><div style="flex:0 0 150px;margin-right:16px">' +
          '<div class="tile" style="pointer-events:none"><div class="pic">' + prev + '</div></div>' +
          '<button class="btn block small" style="margin-top:8px" data-a="img">📷 Foto / Kamera</button>' +
          '<button class="btn block small" style="margin-top:6px" data-a="web">🔎 Foto im Internet</button>' +
          (d.img ? '<button class="btn block small" style="margin-top:6px" data-a="rot">↻ Drehen</button>' +
            '<button class="btn block small" style="margin-top:6px" data-a="noimg">Foto entfernen</button>' : '') +
          '</div><div style="flex:1;min-width:0">' +
          '<div class="field"><label>Name</label><input type="text" data-bind="name" value="' + esc(d.name) + '" autocomplete="off"></div>' +
          '<div class="field"><label>Preis</label><button class="numbox" data-a="price">' + eur(d.price) + '</button></div>' +
          (p ? '' : '<div class="field"><label>Anfangs-Bestand im Lager</label><button class="numbox" data-a="stock">' + d.stock + ' Stück</button></div>') +
          '<div class="field"><label>Farbe (wenn kein Foto)</label><div class="btn-row">' + COLORS.map(function (c) {
            return '<button class="btn" data-a="color" data-c="' + c + '" style="width:44px;height:44px;padding:0;background:' + c + ';' + (c === d.color ? 'box-shadow:0 0 0 3px #1d2422' : '') + '"></button>';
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
            target = { id: uid(), name: name, price: d.price, stock: d.stock, active: d.active, color: d.color };
            state.products.push(target);
            if (d.stock) logMove({ type: 'in', pid: target.id, qty: d.stock, note: 'Neues Produkt' });
          } else {
            if (target.price !== d.price) logMove({ type: 'price', pid: target.id, from: target.price, to: d.price });
            target.name = name; target.price = d.price; target.active = d.active; target.color = d.color;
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
          'style="flex:1;padding:12px;border-radius:10px;border:2px solid #d9dfdc;font-size:18px;margin-right:8px">' +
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
    var typeLabel = { 'in': 'Ware rein', fix: 'Korrektur', count: 'Inventur', price: 'Preis', cash: 'Kasse' };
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
        else what = esc(pName(m.pid)) + ': <span class="' + (m.qty < 0 ? 'minus' : 'plus') + '">' + (m.qty > 0 ? '+' : '') + m.qty + '</span>' + (m.note ? ' <small class="muted">' + esc(m.note) + '</small>' : '');
        return '<tr><td style="white-space:nowrap"><small>' + fmtDT(m.t) + '</small></td><td>' + (typeLabel[m.type] || (m.type === 'void' ? 'Storno' : m.type)) + '</td><td>' + what + '</td></tr>';
      }).join('') + '</table>' : '<p class="muted">Noch nichts.</p>') + '</div>';
  }

  // ---------- Verkäufe
  function adminSales() {
    var list = state.sales.slice(-150).reverse();
    return '<div class="card"><h2>Verkäufe (die letzten 150)</h2>' +
      '<p class="muted" style="margin-top:-6px">Falsch gebuchte Verkäufe kann nur der Lehrer stornieren. Die Ware wird dann wieder ins Lager gebucht.</p>' +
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

      '<div class="card"><h2>Admin-PIN</h2><button class="btn primary" data-a="pin">PIN ändern</button></div>' +

      '<div class="card"><h2>Backup</h2>' +
      '<p class="muted" style="margin-top:-6px">Alle Daten sind nur auf diesem iPad. Mach regelmäßig ein Backup (z. B. einmal pro Woche) und speichere es in „Dateien“ oder schick es dir per Mail.</p>' +
      '<div class="btn-row"><button class="btn primary" data-a="export">⬇ Backup speichern</button><button class="btn" data-a="import">⬆ Backup laden</button></div>' +
      '<p class="muted">Speicher belegt: ' + (used / 1024 / 1024).toFixed(2) + ' MB von ca. 5 MB (' + pct + ' %)</p>' +
      '<div class="btn-row"><button class="btn" data-a="purge">Verkäufe älter als 90 Tage löschen</button></div></div>' +

      '<div class="card"><h2>Gefahrenzone</h2><button class="btn bad" data-a="reset">Alles löschen & neu anfangen</button></div>' +
      '<p class="muted" style="text-align:center">Schulkiosk-App · Version 1.0</p>';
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

  function exportBackup() {
    var imgs = {};
    state.products.forEach(function (p) { var i = getImg(p.id); if (i) imgs[p.id] = i; });
    var json = JSON.stringify({ app: 'schulkiosk', exported: Date.now(), data: state, images: imgs });
    var name = 'kiosk-backup-' + dayKey(Date.now()) + '.json';
    try {
      var blob = new Blob([json], { type: 'application/json' });
      if (navigator.canShare && window.File) {
        var file = new File([blob], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: name }).catch(function () { /* abgebrochen */ });
          return;
        }
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 1000);
    } catch (e) {
      infoBox('Backup', '<p>Kopiere diesen Text und speichere ihn z. B. in einer Notiz:</p><textarea style="width:100%;height:200px">' + esc(json) + '</textarea>');
    }
  }

  function importBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      var obj;
      try { obj = JSON.parse(r.result); } catch (e) { toast('Das ist keine gültige Backup-Datei', 'bad'); return; }
      if (!obj || obj.app !== 'schulkiosk' || !obj.data) { toast('Das ist keine Kiosk-Backup-Datei', 'bad'); return; }
      confirmBox('Backup laden?', 'Backup vom ' + fmtDT(obj.exported) + ' laden? <b>Alle aktuellen Daten auf diesem iPad werden ersetzt.</b>', 'Laden', function () {
        clearAllStorage();
        state = obj.data;
        normalize();
        for (var id in (obj.images || {})) setImg(id, obj.images[id]);
        save(); ui.cart = {}; ui.cartOrder = []; render(); toast('Backup geladen', 'ok');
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

    'add': function (el) { var id = el.getAttribute('data-id'); setQty(id, (ui.cart[id] || 0) + 1); },
    'inc': function (el) { var id = el.getAttribute('data-id'); setQty(id, (ui.cart[id] || 0) + 1); },
    'dec': function (el) { var id = el.getAttribute('data-id'); setQty(id, (ui.cart[id] || 0) - 1); },
    'setqty': function (el) {
      var id = el.getAttribute('data-id');
      numpad({ title: 'Anzahl ' + pName(id), value: ui.cart[id] || 0, onOk: function (v) { setQty(id, v); } });
    },
    'cart-clear': function () { clearCart(); },
    'pay': function () { if (ui.cartOrder.length) openPay(); },

    'admin': function () {
      askPin(function () { ui.view = 'admin'; ui.adminTab = 'overview'; render(); });
    },
    'admin-exit': function () { ui.view = 'sell'; render(); },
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
        state.sales = state.sales.filter(function (s) { return s.t >= limit; });
        save(); render(); toast('Gelöscht');
      }, true);
    },
    'reset': function () {
      confirmBox('Wirklich ALLES löschen?', 'Alle Produkte, Verkäufe, Schichten und Fotos werden gelöscht. Das kann nicht rückgängig gemacht werden!', 'Alles löschen', function () {
        confirmBox('Ganz sicher?', 'Letzte Warnung.', 'Ja, alles löschen', function () {
          clearAllStorage(); state = defaultState(); save();
          ui.cart = {}; ui.cartOrder = []; ui.view = 'sell'; render(); toast('Alles gelöscht');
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

  document.addEventListener('input', function (e) {
    var k = e.target.getAttribute && e.target.getAttribute('data-bind');
    if (!k) return;
    var m = topModal();
    if (m && m.data && $('#modal').contains(e.target)) m.data[k] = e.target.value;
    else if (ui.flow) ui.flow[k] = e.target.value;
  });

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
  render();

  // Dauerhaften Speicher anfragen (wird nicht automatisch gelöscht)
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }

  // Offline-Modus
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* egal */ });
    });
  }

  // für Tests
  window.__kiosk = { state: function () { return state; } };
})();
