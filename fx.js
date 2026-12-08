/*
 * SnackPilot – Effekte im Design „Clean Glass“
 * Alles, was sich bewegt, läuft nur über transform/opacity – das schafft auch ein älteres iPad flüssig.
 * Stufen: full = alle Effekte, lite = leichte Effekte, off = keine Bewegung.
 * „Automatisch“ misst beim ersten Start, wie schnell das Gerät Bilder zeichnet, und merkt sich das
 * (nur auf diesem Gerät). Bei großen Effekten misst die App weiter mit: Ruckelt es zweimal hintereinander,
 * schaltet sie von selbst auf „sparsam“ – und bleibt dabei, bis jemand „Automatisch“ neu antippt.
 */
(function (root) {
  'use strict';

  var L = root.SnackLogic;
  var doc = root.document;
  var html = doc.documentElement;
  var KEY = 'kiosk-fx-auto';
  var setting = 'auto', level = 'lite', detected = null, frameMs = null, started = false, slow = 0;
  var reduced = false;
  try { reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* altes Gerät */ }
  var raf = root.requestAnimationFrame ? function (f) { root.requestAnimationFrame(f); } : function (f) { setTimeout(function () { f(Date.now()); }, 16); };

  function layer() { return doc.getElementById('fx'); }
  function drop(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

  function apply(l) {
    level = l;
    var rest = (html.className || '').replace(/(^|\s)fx-\w+/g, '').replace(/^\s+|\s+$/g, '');
    html.className = (rest ? rest + ' ' : '') + 'fx-' + l + (l === 'off' ? '' : ' fx-anim');
    if (l !== 'full') { var fx = layer(); if (fx) fx.innerHTML = ''; flying = 0; }
  }

  // ---------------------------------------------------------------- Messen
  var measuring = false;
  function measure(frames, done) {
    if (measuring) return;
    measuring = true;
    var times = [], last = 0, n = 0;
    raf(function step(t) {
      if (last) times.push(t - last);
      last = t;
      if (++n <= frames) raf(step);
      else { measuring = false; done(L.frameMedian(times)); }
    });
  }
  function remember(l, ms) {
    detected = l; frameMs = ms;
    try { localStorage.setItem(KEY, JSON.stringify({ l: l, ms: ms })); } catch (e) { /* egal */ }
  }
  function recall() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (v && (v.l === 'full' || v.l === 'lite')) { detected = v.l; frameMs = v.ms; }
    } catch (e) { /* egal */ }
  }
  function decide(ms) {
    remember(L.fxLevel('auto', ms, false), ms);
    if (setting === 'auto' && !reduced) apply(detected);
  }
  // Sicherheitsnetz: während großer Effekte mitmessen; zweimal hintereinander zu langsam → sparsam
  function watch() {
    if (setting !== 'auto' || level !== 'full') return;
    measure(24, function (ms) {
      if (setting !== 'auto' || level !== 'full') return;
      slow = L.fxLevel('auto', ms, false) === 'full' ? 0 : slow + 1;
      if (slow >= 2) { slow = 0; remember('lite', ms); apply('lite'); }
    });
  }

  // Einstellung übernehmen (auch bei jedem render() aufrufbar – macht nur etwas, wenn sie sich ändert)
  function init(s) {
    s = s || 'auto';
    if (started && s === setting) return;
    if (!started) recall();
    started = true;
    setting = s;
    apply(setting === 'auto' && detected && !reduced ? detected : L.fxLevel(setting, null, reduced));
    if (setting === 'auto' && !reduced && !detected) setTimeout(function () { measure(30, decide); }, 300);
  }

  // ---------------------------------------------------------------- Antippen: Lichtpunkt + Hintergrund-Licht folgt
  var lastTouch = 0, pressed = null, orb = null;
  function pressTarget(el) {
    for (var i = 0; el && el.nodeType === 1 && i < 6; i++, el = el.parentNode) {
      if (el.tagName === 'BUTTON' || /(^|\s)(btn|tile)(\s|$)/.test(el.className)) return el;
    }
    return null;
  }
  function release() {
    if (pressed) { pressed.className = pressed.className.replace(/(^|\s)press(?=\s|$)/g, ''); pressed = null; }
  }
  function onDown(e) {
    if (level === 'off') return;
    var p = e.touches && e.touches[0];
    if (p) lastTouch = Date.now();
    else if (Date.now() - lastTouch < 800) return; // Maus-Ereignis direkt nach Touch ignorieren
    else p = e;
    var el = pressTarget(e.target);
    release();
    if (el) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--x', Math.round(p.clientX - r.left) + 'px');
      el.style.setProperty('--y', Math.round(p.clientY - r.top) + 'px');
      el.className += ' press';
      pressed = el;
    }
    if (level === 'full') {
      if (!orb) orb = doc.querySelector('#ambient .o3');
      if (orb) orb.style.transform = 'translate3d(' + Math.round(p.clientX - root.innerWidth / 2) + 'px,' + Math.round(p.clientY - root.innerHeight / 2) + 'px,0)';
    }
  }
  var opts = { passive: true, capture: true };
  doc.addEventListener('touchstart', onDown, opts);
  doc.addEventListener('mousedown', onDown, true);
  ['touchend', 'touchcancel', 'mouseup'].forEach(function (ev) { doc.addEventListener(ev, release, opts); });

  // ---------------------------------------------------------------- Produkt in den Warenkorb
  var flying = 0;
  function cartTarget(id) {
    var nums = doc.querySelectorAll('#cart-list .num');
    for (var i = 0; i < nums.length; i++) if (nums[i].getAttribute('data-id') === id) return nums[i];
    return doc.getElementById('cart-total');
  }
  function add(tile) {
    if (level === 'off' || !tile || flying >= 4) return;
    var fx = layer();
    if (!fx) return;
    flying++;
    var pic = tile.querySelector('.pic') || tile;
    var r = pic.getBoundingClientRect();
    var el = doc.createElement('div');
    if (level === 'lite') {
      el.className = 'fx-plus';
      el.textContent = '+1';
      el.style.left = Math.round(r.right - 34) + 'px';
      el.style.top = Math.round(r.top + 2) + 'px';
      fx.appendChild(el);
      setTimeout(function () { drop(el); flying = Math.max(0, flying - 1); }, 650);
      return;
    }
    el.className = 'fx-fly';
    el.innerHTML = '<div class="fx-fly-y">' + pic.innerHTML + '</div>';
    var inner = el.firstChild;
    el.style.transform = 'translate3d(' + Math.round(r.left + r.width / 2) + 'px,0,0)';
    inner.style.transform = 'translate3d(0,' + Math.round(r.top + r.height / 2) + 'px,0)';
    fx.appendChild(el);
    var id = tile.getAttribute('data-id');
    raf(function () {
      raf(function () {
        var t = cartTarget(id);
        if (!t) return;
        var tr = t.getBoundingClientRect();
        el.className = 'fx-fly go';
        el.style.transform = 'translate3d(' + Math.round(tr.left + tr.width / 2) + 'px,0,0)';
        inner.style.transform = 'translate3d(0,' + Math.round(tr.top + tr.height / 2) + 'px,0) scale(.32)';
        inner.style.opacity = '.35';
      });
    });
    setTimeout(function () { drop(el); flying = Math.max(0, flying - 1); }, 640);
    watch();
  }

  // ---------------------------------------------------------------- Verkauf abgeschlossen
  function success() {
    if (level === 'off') return;
    var fx = layer();
    if (!fx) return;
    var box = doc.getElementById('cart-list');
    var r = box ? box.getBoundingClientRect() : null;
    var x = r && r.width ? r.left + r.width / 2 : root.innerWidth / 2;
    var y = r && r.height ? r.top + Math.min(r.height / 2, 190) : root.innerHeight / 2;
    var el = doc.createElement('div');
    el.className = 'fx-success';
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
    var parts = '';
    if (level === 'full') {
      parts = '<div class="fx-ring"></div>';
      for (var i = 0; i < 10; i++) parts += '<i class="fx-p" style="transform:rotate(' + (i * 36 + 8) + 'deg)"><b></b></i>';
    }
    el.innerHTML = parts + '<svg class="fx-check" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7.5 7.5L37 19"/></svg>';
    fx.appendChild(el);
    setTimeout(function () { drop(el); }, 1150);
    if (box) { // Hinweis „Tippe auf ein Produkt“ kurz ausblenden, damit der Haken frei steht
      box.className += ' celebrate';
      setTimeout(function () { box.className = box.className.replace(/(^|\s)celebrate(?=\s|$)/g, ''); }, 1000);
    }
    watch();
  }

  // ---------------------------------------------------------------- Kleine Helfer
  // CSS-Animation neu starten, ohne das Layout zu erzwingen: zwischen „x“ und „x2“ wechseln
  function replay(el, cls) {
    if (!el) return;
    var c = ' ' + el.className + ' ';
    var on = c.indexOf(' ' + cls + ' ') >= 0;
    c = c.replace(' ' + cls + ' ', ' ').replace(' ' + cls + '2 ', ' ');
    el.className = (c + (on ? cls + '2' : cls)).replace(/^\s+/, '').replace(/\s+/g, ' ');
  }

  // Gleitende Markierung unter dem aktiven Tab / Schalter. Container: data-ind="name", darin .on und <i class="ind">
  var indPrev = {};
  function indicators(rootEl) {
    var boxes = rootEl.querySelectorAll('[data-ind]'), now = {};
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i], key = box.getAttribute('data-ind');
      var ind = box.querySelector('.ind'), on = box.querySelector('.on');
      if (!ind) continue;
      if (!on) { ind.style.width = '0'; continue; }
      var x = on.offsetLeft, w = on.offsetWidth, prev = indPrev[key];
      now[key] = { x: x, w: w };
      if (prev && level !== 'off' && (prev.x !== x || prev.w !== w)) {
        setInd(ind, prev.x, prev.w);
        void ind.offsetWidth; // Startpunkt festhalten
        ind.className = 'ind go';
      }
      setInd(ind, x, w);
    }
    indPrev = now;
  }
  function setInd(ind, x, w) {
    ind.style.width = w + 'px';
    ind.style.transform = 'translate3d(' + x + 'px,0,0)';
  }

  // „Automatisch“ bewusst neu gewählt: alte Messung vergessen und neu messen
  function remeasure() {
    detected = null; frameMs = null; slow = 0; started = false;
    try { localStorage.removeItem(KEY); } catch (e) { /* egal */ }
  }

  function info() { return { setting: setting, level: level, detected: detected, ms: frameMs, reduced: reduced }; }

  root.SnackFX = { init: init, remeasure: remeasure, add: add, success: success, replay: replay, indicators: indicators, info: info, level: function () { return level; } };
})(window);
