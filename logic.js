/*
 * SnackPilot – Rechen-Logik (ohne Bildschirm).
 * Wird im Browser als window.SnackLogic geladen und in Node getestet:  node --test
 * Geld immer in Cent (ganze Zahlen). Einfaches JavaScript für ältere iPads.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnackLogic = factory();
})(this, function () {
  'use strict';

  var DAY = 24 * 3600 * 1000;

  function pad(n) { return ('0' + n).slice(-2); }
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  // Montag der Woche
  function weekKey(t) {
    var d = new Date(t);
    var back = (d.getDay() + 6) % 7;
    return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime());
  }
  function minutesOfDay(t) { var d = new Date(t); return d.getHours() * 60 + d.getMinutes(); }
  function parseHM(s) {
    var p = String(s || '').split(':');
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }
  function sortByKey(a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; }

  // Index der Pause, in die der Zeitpunkt fällt (Anfang inklusive, Ende exklusive), sonst -1
  function breakIndex(t, breaks) {
    var m = minutesOfDay(t);
    for (var i = 0; i < (breaks || []).length; i++) {
      if (m >= parseHM(breaks[i].from) && m < parseHM(breaks[i].to)) return i;
    }
    return -1;
  }

  function salesInRange(sales, from, to) {
    return sales.filter(function (s) { return s.t >= from && s.t < to; });
  }

  // Beginn des Zeitraums: 'w' = diese Woche, '7' / '30' = so viele Tage inkl. heute, 'all' = alles
  function rangeStart(key, now) {
    var d = new Date(now);
    var back;
    if (key === 'w') back = (d.getDay() + 6) % 7;
    else if (key === '7') back = 6;
    else if (key === '30') back = 29;
    else return 0;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
  }

  function statsFor(sales, opts) {
    opts = opts || {};
    var slotMin = opts.slotMinutes || 15;
    var breaks = opts.breaks || [];
    var revenue = 0, count = 0, profit = 0, costedRevenue = 0, profitKnown = true;
    var dayMap = {}, slotMap = {}, prodMap = {};
    var br = breaks.map(function (b) { return { name: b.name, from: b.from, to: b.to, sum: 0, count: 0 }; });
    var outside = { sum: 0, count: 0 };

    sales.forEach(function (s) {
      if (s.voided) return;
      revenue += s.tot; count++;
      var dk = dayKey(s.t);
      var day = dayMap[dk] || (dayMap[dk] = { key: dk, sum: 0, count: 0 });
      day.sum += s.tot; day.count++;
      var m = minutesOfDay(s.t);
      var sm = m - m % slotMin;
      var sk = pad(Math.floor(sm / 60)) + ':' + pad(sm % 60);
      var slot = slotMap[sk] || (slotMap[sk] = { key: sk, sum: 0, count: 0 });
      slot.sum += s.tot; slot.count++;
      var bi = breakIndex(s.t, breaks);
      var bucket = bi >= 0 ? br[bi] : outside;
      bucket.sum += s.tot; bucket.count++;
      s.i.forEach(function (it) {
        var pid = it[0], qty = it[1], price = it[2], cost = it[3];
        var p = prodMap[pid] || (prodMap[pid] = { pid: pid, qty: 0, sum: 0, profit: 0, profitKnown: true });
        p.qty += qty; p.sum += qty * price;
        if (cost == null) { profitKnown = false; p.profitKnown = false; }
        else { profit += qty * (price - cost); p.profit += qty * (price - cost); costedRevenue += qty * price; }
      });
    });

    var byWeekday = [];
    for (var w = 0; w < 7; w++) byWeekday.push({ sum: 0, days: 0, avg: 0 });
    var days = Object.keys(dayMap).map(function (k) { return dayMap[k]; }).sort(sortByKey);
    days.forEach(function (d) {
      var p = d.key.split('-');
      var wd = (new Date(+p[0], +p[1] - 1, +p[2]).getDay() + 6) % 7;
      byWeekday[wd].sum += d.sum; byWeekday[wd].days++;
    });
    byWeekday.forEach(function (x) { x.avg = x.days ? Math.round(x.sum / x.days) : 0; });

    var top = Object.keys(prodMap).map(function (k) { return prodMap[k]; })
      .sort(function (a, b) { return b.qty - a.qty || b.sum - a.sum; });

    return {
      revenue: revenue, count: count, avg: count ? Math.round(revenue / count) : 0,
      profit: profit, profitKnown: profitKnown, costedRevenue: costedRevenue,
      byWeekday: byWeekday, top: top, days: days,
      slots: Object.keys(slotMap).map(function (k) { return slotMap[k]; }).sort(sortByKey),
      breaks: br, outside: outside
    };
  }

  // ---------------------------------------------------------------- Abgleich von Ware und Geld pro Schicht
  // Zeile in shift.stock. Alte Berichte haben nur die ersten 3 Werte:
  // [Produkt, Soll, gezählt (null = nicht gezählt), Name, Preis, Anfang, Anfang laut App (null = neu), Anfang gezählt 1/0,
  //  Ware rein, Korrekturen, Abschreibungen, verkauft]
  function stockRow(s, priceOf) {
    var counted = s[2] == null ? null : s[2], v = counted == null ? null : counted - s[1];
    var price = s[4] != null ? s[4] : priceOf ? priceOf(s[0]) : 0;
    var full = s.length > 5;
    return {
      pid: s[0], expected: s[1], counted: counted, name: s[3] == null ? null : s[3], price: price, full: full,
      open: full ? s[5] : null, openExpected: full ? s[6] : null, openCounted: full && !!s[7],
      openDiff: full && s[7] && s[6] != null ? s[5] - s[6] : 0,
      inn: full ? s[8] : 0, corr: full ? s[9] : 0, waste: full ? s[10] : 0, sold: full ? s[11] : 0,
      variance: v, missing: v < 0 ? -v : 0, value: v < 0 ? -v * price : 0
    };
  }

  // Lagerbewegungen einer Schicht pro Produkt. Zählungen (open/count) sind keine Bewegungen.
  function stockFlow(moves, shiftId) {
    var map = {};
    (moves || []).forEach(function (m) {
      if (m.s !== shiftId || !m.pid || !m.qty) return;
      var k = m.type === 'in' ? 'inn' : m.type === 'waste' ? 'waste' : m.type === 'fix' || m.type === 'back' ? 'corr' : null;
      if (!k) return;
      var f = map[m.pid] || (map[m.pid] = { inn: 0, corr: 0, waste: 0 });
      f[k] += k === 'waste' ? -m.qty : m.qty;
    });
    return map;
  }

  // Bestand während der Schicht von Hand korrigiert: sh.fix = [[Produkt, Name, wie oft, Stück weniger, Stück mehr]].
  // Steht an der Schicht selbst: −5 und +5 verstecken sich nicht gegenseitig, und nichts fehlt, wenn alte Bewegungen gekürzt werden.
  function addFix(sh, pid, name, qty) {
    var list = sh.fix || (sh.fix = []), f = null;
    list.forEach(function (x) { if (x[0] === pid) f = x; });
    if (!f) { f = [pid, name, 0, 0, 0]; list.push(f); }
    f[1] = name; f[2]++; f[qty < 0 ? 3 : 4] += Math.abs(qty);
  }

  // Was muss am Ende gezählt werden? Alles, was am Anfang gezählt wurde, jetzt verkauft wird oder sich bewegt hat –
  // auch wenn es während der Schicht ausgeblendet wurde.
  function trackedProducts(sh, products, flow, sold) {
    var open = {};
    (sh.open || []).forEach(function (o) { open[o[0]] = o; });
    return products.filter(function (p) {
      if (p.deleted) return false;
      return p.active || (open[p.id] && open[p.id][3]) || !!flow[p.id] || !!sold[p.id];
    });
  }

  // Soll = Anfang + Ware rein + Korrekturen − Abschreibungen − verkauft (ohne Stornos). counts: { pid: gezählt }
  function reconcile(sh, products, moves, sold, counts) {
    var flow = stockFlow(moves, sh.id), open = {};
    (sh.open || []).forEach(function (o) { open[o[0]] = o; });
    return trackedProducts(sh, products, flow, sold).map(function (p) {
      var o = open[p.id], f = flow[p.id] || { inn: 0, corr: 0, waste: 0 }, n = sold[p.id] || 0;
      var counted = !!o && o[2] != null;
      var start = !o ? 0 : counted ? o[2] : o[1];
      var c = counts[p.id];
      return [p.id, start + f.inn + f.corr - f.waste - n, c == null ? null : c, p.name, p.price,
        start, o ? o[1] : null, counted ? 1 : 0, f.inn, f.corr, f.waste, n];
    });
  }

  // Alles, was an einer abgeschlossenen Schicht noch erklärt werden muss
  function shiftIssues(sh, priceOf) {
    var rows = (sh.stock || []).map(function (s) { return stockRow(s, priceOf); });
    var r = {
      cash: sh.diff || 0,
      openCash: sh.startExpected != null ? sh.startCash - sh.startExpected : 0,
      goods: rows.filter(function (x) { return !!x.variance; }),
      openGoods: rows.filter(function (x) { return !!x.openDiff; }),
      uncounted: rows.filter(function (x) { return x.counted == null; }),
      // eigener Grund zum Nachsehen: zählt nie als fehlende Ware, auch wenn die Schlusszählung passt
      fixes: (sh.fix || []).map(function (f) { return { pid: f[0], name: f[1], count: f[2], down: f[3], up: f[4] }; }),
      countedVoids: sh.countedVoids || [],
      missing: 0, surplus: 0, value: 0, fixCount: 0, fixDown: 0, fixUp: 0
    };
    r.goods.forEach(function (x) { r.missing += x.missing; r.surplus += Math.max(0, x.variance); r.value += x.value; });
    r.fixes.forEach(function (f) { r.fixCount += f.count; r.fixDown += f.down; r.fixUp += f.up; });
    r.any = !!(r.cash || r.openCash || r.goods.length || r.openGoods.length || r.uncounted.length || r.fixes.length || r.countedVoids.length);
    return r;
  }
  // 'ok' = nichts offen, 'open' = noch prüfen, 'done' = geprüft und geklärt, 'old' = Bericht von vor diesem Update
  function reviewState(sh) {
    var rev = sh.rev;
    if (rev && rev.length) return rev[rev.length - 1].res === 'done' ? 'done' : 'open';
    if (!shiftIssues(sh).any) return 'ok';
    return rev ? 'open' : 'old';
  }

  // Produkte, bei denen in mindestens 2 Schichten etwas nicht gepasst hat (Anfangs-Zählung getrennt)
  function repeatDiffs(shifts, priceOf) {
    var map = {};
    shifts.forEach(function (sh) {
      (sh.stock || []).forEach(function (s) {
        var r = stockRow(s, priceOf);
        if (!r.variance && !r.openDiff) return;
        var m = map[r.pid] || (map[r.pid] = { pid: r.pid, name: r.name, ids: [], openIds: [], missing: 0, surplus: 0, value: 0 });
        if (r.name) m.name = r.name;
        if (r.openDiff) m.openIds.push(sh.id);
        if (r.variance) { m.ids.push(sh.id); m.missing += r.missing; m.surplus += Math.max(0, r.variance); m.value += r.value; }
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .filter(function (m) { return m.ids.length > 1 || m.openIds.length > 1; })
      .sort(function (a, b) { return b.ids.length - a.ids.length || b.value - a.value || b.openIds.length - a.openIds.length; });
  }

  // Ablauf einer Schicht, der Reihe nach – aus den vorhandenen Aufzeichnungen zusammengesetzt, nichts doppelt gespeichert.
  // who: Name, 'Herr Putz' oder '' = damals nicht aufgezeichnet (wird nicht geraten)
  function activity(sh, data) {
    var out = [], ses = sh.ses || [], end = sh.end || Infinity;
    function who(o) { return o === 'a' ? 'Herr Putz' : o != null && ses[o] ? ses[o].n : ''; }
    function add(t, k, w, x) { x = x || {}; x.t = t; x.k = k; x.who = w; x.i = out.length; out.push(x); }
    (sh.crew || []).forEach(function (c) { add(c[2], 'join', c[1]); });
    add(sh.start, 'start', who(0), { amt: sh.startCash });
    ses.forEach(function (e, i) {
      if (i) add(e.a, 'in', e.n, { take: e.tk || null });
      if (e.b && e.w !== 'e') add(e.b, 'out', e.n, { why: e.w });
    });
    data.sales.forEach(function (s) {
      if (s.s !== sh.id) return;
      add(s.t, 'sale', who(s.o), { items: s.i, amt: s.tot, id: s.id });
      if (s.voided) add(s.voided, 'void', who(s.vo), { items: s.i, amt: s.tot, id: s.id });
    });
    (data.cancels || []).forEach(function (c) {
      if (c.s !== sh.id) return;
      // Fremder Warenkorb (h): o = wem er gehörte, by = wer ihn geleert hat. Ohne by wurde das damals nicht aufgezeichnet.
      add(c.t, 'cancel', who(c.h ? c.by : c.o), { type: c.type, items: c.i || null, n: c.n, amt: c.amt, hand: !!c.h, owner: c.h ? who(c.o) : '', swap: !!c.h && c.by != null && c.by !== 'a' });
    });
    (data.moves || []).forEach(function (m) {
      if (m.s !== sh.id && !(m.s == null && m.t >= sh.start && m.t <= end)) return;
      if (m.type === 'void' || m.type === 'cash' || m.type === 'check' || m.type === 'count' || m.type === 'team') return; // steht schon an anderer Stelle
      add(m.t, 'move', who(m.o), { type: m.type, pid: m.pid, qty: m.qty, from: m.from, to: m.to, note: m.note });
    });
    (sh.cash || []).forEach(function (c) { add(c.t, 'cash', who(c.o), { amt: c.amt }); });
    (sh.checks || []).forEach(function (c) { add(c.t, 'check', who(c.o), { amt: c.diff }); });
    if (sh.end) add(sh.end, 'end', who(sh.by), { amt: sh.counted });
    (sh.rev || []).forEach(function (r) { add(r.t, 'review', 'Herr Putz', { res: r.res, note: r.note }); });
    return out.sort(function (a, b) { return a.t - b.t || a.i - b.i; });
  }

  // Fehlbetrag pro Schicht = fehlendes Geld (nur Minus) + Wert der fehlenden Ware (Preis vom Tag der Zählung, wenn bekannt)
  function shiftLoss(sh, priceOf) {
    var goods = 0, items = 0;
    (sh.stock || []).forEach(function (s) {
      var r = stockRow(s, priceOf);
      items += r.missing; goods += r.value;
    });
    var cashLoss = sh.diff < 0 ? -sh.diff : 0;
    return { cashLoss: cashLoss, goods: goods, items: items, loss: cashLoss + goods };
  }

  function diffTrend(shifts, priceOf) {
    var list = shifts.slice().sort(function (a, b) { return a.start - b.start; });
    var map = {}, losses = [];
    list.forEach(function (sh) {
      var l = shiftLoss(sh, priceOf);
      losses.push(l.loss);
      var k = weekKey(sh.start);
      var w = map[k] || (map[k] = { key: k, shifts: 0, cash: 0, cashLoss: 0, goods: 0, items: 0, loss: 0 });
      w.shifts++; w.cash += sh.diff || 0; w.cashLoss += l.cashLoss; w.goods += l.goods; w.items += l.items; w.loss += l.loss;
    });
    var enough = losses.length >= 6;
    var early = null, recent = null;
    if (enough) {
      var third = Math.floor(losses.length / 3);
      early = Math.round(sum(losses.slice(0, third)) / third);
      recent = Math.round(sum(losses.slice(losses.length - third)) / third);
    }
    return {
      weeks: Object.keys(map).map(function (k) { return map[k]; }).sort(sortByKey),
      enough: enough, early: early, recent: recent
    };
  }
  function sum(arr) { var s = 0; for (var i = 0; i < arr.length; i++) s += arr[i]; return s; }

  // Einkaufsliste: genug für coverDays Verkaufstage + 20 % Reserve, in ganzen Packungen
  function shoppingList(products, sales, opts) {
    var now = opts.now, from = now - (opts.windowDays || 28) * DAY, cover = opts.coverDays || 5;
    var sold = {}, dayMap = {}, salesDays = 0;
    sales.forEach(function (s) {
      if (s.voided || s.t < from || s.t > now) return;
      var dk = dayKey(s.t);
      if (!dayMap[dk]) { dayMap[dk] = true; salesDays++; }
      s.i.forEach(function (it) { sold[it[0]] = (sold[it[0]] || 0) + it[1]; });
    });
    var items = products.filter(function (p) { return p.active && !p.deleted; }).map(function (p) {
      var n = sold[p.id] || 0;
      var perDay = salesDays ? n / salesDays : 0;
      var target = n > 0 ? Math.ceil(n * cover * 12 / (salesDays * 10)) : 0;
      // nur kaufen, wenn der Bestand nicht für die Verkaufstage reicht – dann bis Ziel + Reserve auffüllen
      var have = Math.max(0, p.stock);
      var need = have < perDay * cover ? Math.max(0, target - have) : 0;
      var pack = p.pack > 1 ? p.pack : 1;
      var packs = need > 0 ? Math.ceil(need / pack) : 0;
      var buy = packs * pack;
      var cost = p.cost == null ? null : p.cost;
      return {
        pid: p.id, name: p.name, stock: p.stock, sold: n, perDay: perDay,
        daysLeft: perDay > 0 ? Math.round(Math.max(0, p.stock) / perDay * 10) / 10 : null,
        target: target, need: need, pack: pack, packs: packs, buy: buy,
        cost: cost, costSum: cost == null ? null : buy * cost,
        slow: n === 0 && p.stock > 0
      };
    });
    function rank(i) { return i.buy > 0 ? 0 : i.slow ? 2 : 1; }
    items.sort(function (a, b) {
      var r = rank(a) - rank(b);
      if (r) return r;
      var da = a.daysLeft == null ? Infinity : a.daysLeft, db = b.daysLeft == null ? Infinity : b.daysLeft;
      if (da !== db) return da < db ? -1 : 1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    var total = 0, totalKnown = true;
    items.forEach(function (i) {
      if (!i.buy) return;
      if (i.costSum == null) totalKnown = false; else total += i.costSum;
    });
    return { items: items, salesDays: salesDays, enoughData: salesDays >= 5, total: total, totalKnown: totalKnown };
  }

  function cancelSummary(cancels, shiftId) {
    function z() { return { count: 0, sum: 0, items: 0 }; }
    var r = { clear: z(), remove: z(), reload: z(), total: z() };
    (cancels || []).forEach(function (c) {
      if (c.s !== shiftId) return;
      [r[c.type], r.total].forEach(function (b) {
        if (!b) return;
        b.count++; b.sum += c.amt; b.items += c.n || 0;
      });
    });
    return r;
  }

  function shiftSummary(sh, sales) {
    var revenue = 0, count = 0, voids = 0, voidSum = 0, items = {};
    sales.forEach(function (s) {
      if (s.s !== sh.id) return;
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

  function spotCheck(sh, sales, counted, now) {
    var expected = shiftSummary(sh, sales).expected;
    return { t: now, expected: expected, counted: counted, diff: counted - expected };
  }

  function costFromPack(packPrice, count) {
    if (!(count > 0)) return null;
    return Math.round(packPrice / count);
  }

  function backupDue(lastBackup, now, hasData) {
    if (!hasData) return false;
    return lastBackup == null || now - lastBackup >= 7 * DAY;
  }

  // ---- PIN-Sperre: sec = { fails, until, log }
  var PIN_MAX = 5, PIN_LOCK = 5 * 60 * 1000;
  function pinStatus(sec, now) {
    var until = (sec && sec.until) || 0;
    return until > now ? { locked: true, wait: until - now } : { locked: false, wait: 0 };
  }
  function pinFailed(sec, now, lockMs) {
    sec = sec || {};
    var s = { fails: (sec.fails || 0) + 1, until: sec.until || 0, log: (sec.log || []).concat([now]).slice(-50) };
    if (s.fails >= PIN_MAX) { s.fails = 0; s.until = now + (lockMs || PIN_LOCK); }
    return s;
  }
  function pinSucceeded(sec) {
    return { unseen: (sec && sec.log) || [], sec: { fails: 0, until: 0, log: [] } };
  }

  // Sicherheitskopien: 7 tägliche + 5 andere behalten, gibt die zu löschenden IDs zurück
  function pruneSnapshots(list) {
    var daily = [], other = [];
    list.forEach(function (s) { (s.kind === 'daily' ? daily : other).push(s); });
    function newestFirst(a, b) { return b.t - a.t; }
    daily.sort(newestFirst); other.sort(newestFirst);
    return daily.slice(7).concat(other.slice(5)).map(function (s) { return s.id; });
  }

  // Achse mit runden Schritten (1, 2, 5 × 10^n), ca. 5 Schritte
  function niceScale(max) {
    if (!(max > 0)) max = 1;
    var raw = max / 5;
    var step;
    if (raw <= 1) step = 1;
    else {
      var mag = 1;
      while (mag * 10 <= raw) mag *= 10;
      var norm = raw / mag;
      step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    }
    return { max: Math.ceil(max / step) * step, step: step };
  }

  // ---------------------------------------------------------------- Effekte (Design)
  // Typische Zeit pro Bild in ms (Median, damit einzelne Ruckler nicht zählen)
  function frameMedian(list) {
    if (!list || !list.length) return null;
    var a = list.slice().sort(function (x, y) { return x - y; });
    var mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }
  // Effekt-Stufe: von Hand gewählt gilt immer; automatisch nach gemessener Bildzeit
  function fxLevel(setting, frameMs, reducedMotion) {
    if (setting === 'full' || setting === 'lite' || setting === 'off') return setting;
    if (reducedMotion) return 'off';
    if (frameMs == null) return 'lite';
    return frameMs <= 20 ? 'full' : 'lite';
  }

  return {
    DAY: DAY, pad: pad, dayKey: dayKey, weekKey: weekKey, parseHM: parseHM,
    breakIndex: breakIndex, salesInRange: salesInRange, rangeStart: rangeStart, statsFor: statsFor,
    stockRow: stockRow, addFix: addFix, stockFlow: stockFlow, trackedProducts: trackedProducts, reconcile: reconcile,
    shiftIssues: shiftIssues, reviewState: reviewState, repeatDiffs: repeatDiffs, activity: activity,
    shiftLoss: shiftLoss, diffTrend: diffTrend, shoppingList: shoppingList,
    cancelSummary: cancelSummary, shiftSummary: shiftSummary, spotCheck: spotCheck,
    costFromPack: costFromPack, backupDue: backupDue,
    pinStatus: pinStatus, pinFailed: pinFailed, pinSucceeded: pinSucceeded,
    pruneSnapshots: pruneSnapshots, niceScale: niceScale,
    frameMedian: frameMedian, fxLevel: fxLevel
  };
});
