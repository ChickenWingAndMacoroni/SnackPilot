/* „Deine erste Schicht“ – Anleitung zum Mitmachen. Alles hier ist erfunden: Namen, PIN, Waren, Preise.
   window.SnackTutorial(opts) gibt ein Fenster für openModal() zurück: { wide, render, on }.
   opts: team, openCount, closeCount = so ist dieser Kiosk eingestellt; redraw(), close(), practice() oder null.
   Kein Speicher, kein Netz, keine Timer, keine Verbindung zur echten Kasse. Der Stand lebt nur in diesem einen Fenster.
   Keine id-Attribute verwenden: Hinter dem Fenster liegt evtl. die echte Kasse mit ihren IDs. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ Beispiel-Welt
  var WARE = {
    keks: { n: 'Keks', many: 'Kekse', e: '🍪', p: 60 },
    saft: { n: 'Saft', many: 'Säfte', e: '🥤', p: 120 },
    brezel: { n: 'Brezel', many: 'Brezeln', e: '🥨', p: 90 }
  };
  var IDS = ['keks', 'saft', 'brezel'];
  var PIN = '2580'; // steht genau so auf dem Bildschirm, gehört zu niemandem

  function eur(c) { return Math.floor(c / 100) + ',' + ('0' + (c % 100)).slice(-2) + ' €'; }
  function coin(c) { return c >= 100 ? (c / 100) + ' €' : c + ' ct'; }
  function pieces(id, n) { return n + ' ' + (n === 1 ? WARE[id].n : WARE[id].many); }
  function sum(cart) { var t = 0; IDS.forEach(function (id) { t += (cart[id] || 0) * WARE[id].p; }); return t; }
  function rep(html, n) { var s = ''; while (n-- > 0) s += html; return s; }
  function b(action, label, cls, attrs) { return '<button class="' + (cls || 'btn') + '" data-a="' + action + '"' + (attrs || '') + '>' + label + '</button>'; }
  function id(v) { return ' data-id="' + v + '"'; }

  // ------------------------------------------------------------------ Kapitel (passend zu den Einstellungen des Kiosks)
  function chapters(o) {
    var list = [];

    list.push(o.team ? {
      id: 'start', icon: '👤', title: 'Anmelden', sub: 'Mit der eigenen PIN', steps: [
        { kind: 'pin', t: 'Melde dich an', p: 'Du bist heute <b>Mia</b>. Tippe auf den Namen und gib die Beispiel-PIN <b>' + PIN + '</b> ein. Deine echte PIN gehört nicht hierher.' },
        { kind: 'choice', t: 'Ben verkauft heute mit', p: 'Was macht ihr vor dem Start?', a: [
          ['Ben verkauft einfach unter meinem Namen', 'Dann stehen Bens Verkäufe bei dir. Jeder braucht die eigene Anmeldung.'],
          ['Ben tippt auf seinen Namen und gibt selbst seine PIN ein', 'Richtig. Jeder meldet sich selbst an, danach geht es für alle weiter.', 1],
          ['Ben sagt mir seine PIN, ich tippe sie ein', 'Eine PIN bleibt geheim, auch unter Freunden. Ben tippt sie selbst.']] },
        { kind: 'choice', t: 'PIN vergessen', p: 'Deine PIN fällt dir nicht mehr ein. Was hilft?', a: [
          ['Ich probiere, bis eine passt', 'Nach 5 falschen PINs ist dein Name kurz gesperrt. Es gibt einen leichteren Weg.'],
          ['Ich nehme die PIN von Ben', 'Dann sieht es so aus, als hätte Ben verkauft.'],
          ['Ich frage Herrn Putz nach einer neuen PIN', 'Genau. Nachsehen kann er die alte PIN nicht, aber er gibt dir sofort eine neue.', 1]] }]
    } : {
      id: 'start', icon: '👤', title: 'Namen eintragen', sub: 'Wer verkauft heute?', steps: [
        { kind: 'names', t: 'Wer verkauft heute?', p: '<b>Mia und Ben</b> verkaufen, Cem hat frei. Trage alle ein, die verkaufen. In echt schreibst du die Namen mit der Tastatur.', want: ['Mia', 'Ben'] },
        { kind: 'choice', t: 'Cem löst euch ab', p: 'In der zweiten Pause verkauft Cem allein. Was macht ihr?', a: [
          ['Cem verkauft einfach weiter', 'Dann steht im Bericht, ihr hättet verkauft. Cem fehlt darin ganz.'],
          ['Schicht beenden, dann startet Cem eine neue', 'Richtig. So hat jede Schicht die passenden Namen und ihr eigenes Zählen.', 1]] }]
    });

    list.push({
      id: 'geld', icon: '💶', title: 'Geld zählen', sub: 'Vor dem ersten Verkauf', steps: [
        { kind: 'num', money: 1, t: 'Was liegt in der Kasse?', p: 'Tippe die <b>Anzahl</b> ein, nicht den Wert in Euro. Was nicht da ist, bleibt 0.',
          f: [[1000, 1], [200, 3], [50, 4]], ok: 'Stimmt. Das Zusammenrechnen macht die App.' },
        { kind: 'choice', t: 'Gestern waren es 20 €', p: 'Ihr zählt zweimal und kommt beide Male auf 18 €. Was trägst du ein?', a: [
          ['20 €, damit es zu gestern passt', 'Dann fehlen am Ende 2 €, und es sieht nach eurer Schicht aus.'],
          ['18 €, so viel ist wirklich da', 'Richtig. Der alte Unterschied gehört dann nicht zu eurer Schicht.', 1],
          ['20 €, und ich lege 2 € von mir dazu', 'Bitte nie eigenes Geld in die Kasse legen. Trage ein, was da ist.']] }]
    });

    if (o.openCount) list.push({
      id: 'ware', icon: '📦', title: 'Ware zählen', sub: 'Auch 0 ist eine Zahl', steps: [
        { kind: 'num', t: 'Was liegt im Regal?', p: 'Zähle jedes Fach und tippe die Zahl ein. Ist ein Fach leer, tippst du <b>0</b>.',
          f: [['keks', 5], ['brezel', 0], ['saft', 3]], ok: 'Fertig gezählt. Alte Fehler gehören so nicht zu eurer Schicht.' }]
    });

    list.push({
      id: 'verkauf', icon: '🛒', title: 'Verkaufen', sub: 'Antippen, ändern, abbrechen', steps: [
        { kind: 'cart', t: 'Lea möchte 2 Kekse und 1 Saft', p: 'Tippe auf die Produkte. Jeder Tipp legt 1 Stück in den Warenkorb.', from: {}, want: { keks: 2, saft: 1 },
          ok: '2 Kekse und 1 Saft kosten 2,40 €. Das rechnet die App für dich.' },
        { kind: 'cart', t: 'Lea überlegt es sich anders', p: 'Jetzt will sie <b>3 Kekse</b> und <b>keinen Saft</b>. Ändere die Mengen im Warenkorb mit +&nbsp;und&nbsp;−.', from: { keks: 2, saft: 1 }, want: { keks: 3 },
          ok: 'Passt. Bei 0 verschwindet der Saft. In echt kannst du auch auf die Zahl tippen und sie eingeben.' },
        { kind: 'cart', t: 'Lea hat ihr Geld vergessen', p: 'Sie kauft doch nichts. Brich den Verkauf ab.', from: { keks: 3 }, want: {},
          ok: 'Der Warenkorb ist leer und nichts ist verkauft. Herr Putz sieht den Abbruch im Bericht. Das ist normal.' }]
    });

    list.push({
      id: 'zahlen', icon: '💰', title: 'Kassieren', sub: 'Zu wenig, passend, Rückgeld', steps: [
        { kind: 'pay', t: 'Lea ist mit Geld zurück', p: '3 Kekse kosten 1,80 €. Lea gibt dir zuerst <b>1 €</b>. Tippe an, was du bekommst.', total: 180, goods: '3 Kekse', who: 'Lea', gives: [100, 100],
          ok: 'Genau so: erst „Gespeichert“ abwarten, dann Ware und Rückgeld geben.' },
        { kind: 'pay', t: 'Tom zahlt genau', p: '2 Säfte kosten 2,40 €. Tom legt genau <b>2,40 €</b> hin. Dafür gibt es einen eigenen Knopf.', total: 240, goods: '2 Säfte', who: 'Tom', gives: [240], exact: 1,
          ok: '„Passend“ heißt: Der Kunde bekommt nichts zurück.' },
        { kind: 'change', t: 'Lege das Rückgeld hin', p: 'Sara zahlt eine Brezel für 0,90 € mit 5 €. Die App zeigt <b>Rückgeld 4,10 €</b>. Nimm die passenden Münzen.', want: 410,
          ok: '4,10 €. Zähle das Rückgeld laut vor, dann merkt ihr Fehler sofort.' }]
    });

    list.push({
      id: 'panne', icon: '⚠️', title: 'Wenn etwas schiefgeht', sub: 'Speichern, Fehler, kaputte Ware', steps: [
        { kind: 'pay', t: 'Die App speichert nicht', p: 'Sara hat für die Brezel 5 € gegeben, alles ist eingetippt. Schließe den Verkauf ab.', total: 90, goods: '1 Brezel', who: 'Sara', gives: [500], given: 500, fail: 1,
          ok: 'Gut gelöst, der Verkauf steht genau einmal drin. Klappt es öfter nicht: Kasse offen lassen und Herrn Putz holen.' },
        { kind: 'choice', t: 'Zu viel eingetippt', p: 'Du hast 3 Kekse statt 2 verkauft, und der Verkauf ist schon gespeichert. Was nun?', a: [
          ['Herrn Putz Bescheid sagen', 'Richtig. Nur er kann einen gespeicherten Verkauf stornieren.', 1],
          ['Beim nächsten Kunden einen Keks weniger eintippen', 'Dann sind zwei Verkäufe falsch statt einem.'],
          ['Den Verkauf richtig nochmal eintippen', 'Dann stehen beide im Bericht: 5 Kekse statt 2.']] },
        { kind: 'choice', t: '„Schenkst du mir einen Keks?“', p: 'Ein Freund fragt an der Kasse. Was antwortest du?', a: [
          ['„Na gut, aber nur einen.“', 'Dann fehlt ein Keks, und später weiß niemand warum.'],
          ['„Ich tippe ihn ein, du zahlst später.“', 'Dann fehlt Geld in der Kasse. Verkauft wird nur gegen Geld.'],
          ['„Das darf nur Herr Putz erlauben.“', 'Genau. Erlaubt er es, schreibt er den Keks in der App ab.', 1]] },
        { kind: 'choice', t: 'Eine Brezel fällt runter', p: 'Die kann niemand mehr essen. Was machst du?', a: [
          ['Wegwerfen und weitermachen', 'Dann stimmt der Bestand nicht mehr, und niemand weiß warum.'],
          ['Zur Seite legen und Herrn Putz sagen', 'Richtig. Er schreibt sie ab, dann stimmt der Bestand wieder.', 1],
          ['Als Verkauf eintippen', 'Dann fehlen 0,90 € in der Kasse.']] }]
    });

    if (o.team) list.push({
      id: 'wechsel', icon: '🔒', title: 'Sperren und übergeben', sub: 'Mit offenem Warenkorb', steps: [
        { kind: 'desk', t: 'Du musst kurz weg', p: 'Niemand übernimmt solange. Sperre die Kasse. Der Weg führt über deinen Namen oben links.', goal: 'lock',
          ok: 'Gesperrt. Die Schicht läuft weiter, und nur mit PIN geht es wieder auf.' },
        { kind: 'desk', t: 'Ben übernimmt mittendrin', p: 'Tom hat 1 Saft bestellt und wartet noch. Übergib die Kasse an Ben, ohne dass etwas verloren geht.', goal: 'take', cart: 1,
          ok: 'Tom bekommt seinen Saft. Im Bericht steht, dass Ben den Warenkorb übernommen hat.' }]
    });

    var end = {
      id: 'ende', icon: '🏁', title: 'Schicht beenden', sub: 'Zählen, was wirklich da ist', steps: [
        { kind: 'num', money: 1, t: 'Zähle das Geld', p: 'Ben meint: „Da müssten 26 € drin sein.“ Zähle selbst und trage ein, was du siehst.',
          f: [[2000, 1], [200, 1], [50, 4]], ok: 'Richtig. Es zählt, was da ist, nicht was da sein müsste.' }]
    };
    if (o.closeCount) end.steps.push({
      kind: 'num', t: 'Zähle die Ware', p: 'Ben meint: „Es müssten noch 6 Kekse sein.“ Zähle selbst. Leere Fächer bekommen eine <b>0</b>.', said: { keks: 6 },
      f: [['keks', 4], ['saft', 0], ['brezel', 2]], ok: 'Alles gezählt, auch das leere Fach.'
    });
    end.steps.push({
      kind: 'choice', t: 'Es passt nicht zusammen', p: 'Ihr merkt am Ende: Da fehlt etwas. Was machst du?', a: [
        ['Die Zahl ändern, bis es passt', 'Dann findet niemand den Fehler, und er taucht morgen wieder auf.'],
        ['Mein eigenes Geld dazulegen', 'Bitte nicht. Dann stimmt auch die Kasse nicht mehr.'],
        ['Nochmal zählen, die echte Zahl eintragen, Herrn Putz sagen', 'Richtig. Verzählen passiert. Ein Unterschied gehört zur ganzen Schicht, nicht zu einer Person.', 1]]
    });
    list.push(end);
    return list;
  }

  // ------------------------------------------------------------------ Übungsarten
  // init(s) = Anfangszustand, html(s, w) = Anzeige, on[Aktion](s, w, el, say, win) = Tippen.
  // say(Text) = Hinweis zum nochmal Versuchen, say(Text, 'info') = Zwischenschritt, win(Text) = geschafft
  var KINDS = {};

  function keypad() {
    return '<div class="np tut-np">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(function (k) { return b('k', k, 'key', ' data-k="' + k + '"'); }).join('') +
      b('del', '⌫', 'key', ' aria-label="Ziffer löschen"') + b('k', '0', 'key', ' data-k="0"') + b('ok', 'OK', 'key tut-ok') + '</div>';
  }
  function press(w, el, max) { if (w.buf.length < max) w.buf = (w.buf === '0' ? '' : w.buf) + el.getAttribute('data-k'); }

  // ---------- Frage mit Antworten
  KINDS.choice = {
    init: function () { return { wrong: {}, right: null }; },
    html: function (s, w) {
      return '<div class="tut-answers">' + s.a.map(function (a, i) {
        var cls = w.right === i ? ' ok' : w.wrong[i] ? ' tut-wrong' : '';
        return b('pick', '<span>' + a[0] + '</span><i>' + (w.right === i ? '✔' : w.wrong[i] ? '✕' : '') + '</i>', 'btn tut-answer' + cls, ' data-i="' + i + '"');
      }).join('') + '</div>';
    },
    on: {
      pick: function (s, w, el, say, win) {
        var i = +el.getAttribute('data-i'), a = s.a[i];
        if (!a) return;
        if (a[2]) { w.right = i; win(a[1]); } else { w.wrong[i] = true; say(a[1]); }
      }
    }
  };

  // ---------- Anmelden mit der Beispiel-PIN
  KINDS.pin = {
    init: function () { return { open: false, buf: '', done: false }; },
    html: function (s, w) {
      return '<div class="who">' + b('sign-in', (w.done ? '✔ ' : '👤 ') + 'Mia', 'btn' + (w.done ? ' ok' : ''), id('mia')) + b('sign-in', '👤 Ben', 'btn', id('ben')) + '</div>' +
        (w.open ? '<div class="tut-narrow"><div class="np-display tut-dots" aria-label="' + w.buf.length + ' Ziffern">' + (rep('●', w.buf.length) || '&nbsp;') + '</div>' + keypad() + '</div>' : '');
    },
    on: {
      'sign-in': function (s, w, el, say) {
        if (el.getAttribute('data-id') !== 'mia') { say('Das ist Bens Name. Du bist heute Mia.'); return; }
        w.open = true; say('Jetzt die Beispiel-PIN eintippen: ' + PIN + '.', 'info');
      },
      k: function (s, w, el) { if (w.buf.length < 8) w.buf += el.getAttribute('data-k'); },
      del: function (s, w) { w.buf = w.buf.slice(0, -1); },
      ok: function (s, w, el, say, win) {
        var right = w.buf === PIN, short = w.buf.length < 4;
        w.buf = '';
        if (right) { w.open = false; w.done = true; win('Du bist angemeldet. Beim Verkaufen selbst brauchst du keine PIN mehr.'); }
        else say(short ? 'Eine PIN hat mindestens 4 Ziffern. Tippe ' + PIN + '.' : 'Falsche PIN. Kein Problem, tippe nochmal: ' + PIN + '.');
      }
    }
  };

  // ---------- Namen ohne Anmeldung
  KINDS.names = {
    init: function () { return { list: [] }; },
    html: function (s, w) {
      return '<div class="np-display tut-field">' + (w.list.join(', ') || '<span class="muted">Namen eintragen</span>') + '</div>' +
        '<div class="who">' + ['Mia', 'Cem', 'Ben'].map(function (n) { return b('name', (w.list.indexOf(n) >= 0 ? '✔ ' : '＋ ') + n, 'btn' + (w.list.indexOf(n) >= 0 ? ' ok' : ''), id(n)); }).join('') + '</div>' +
        b('ok', 'Fertig', 'btn primary big block');
    },
    on: {
      name: function (s, w, el) {
        var n = el.getAttribute('data-id'), i = w.list.indexOf(n);
        if (i >= 0) w.list.splice(i, 1); else w.list.push(n);
      },
      ok: function (s, w, el, say, win) {
        var miss = s.want.filter(function (n) { return w.list.indexOf(n) < 0; });
        if (miss.length) say(miss.join(' und ') + (miss.length > 1 ? ' fehlen' : ' fehlt') + ' noch. Alle, die verkaufen, gehören dazu.');
        else if (w.list.length > s.want.length) say('Cem hat heute frei. Tippe nochmal auf Cem, dann ist er weg.');
        else win('Mia und Ben stehen drin. So weiß Herr Putz, wen er bei Fragen anspricht.');
      }
    }
  };

  // ---------- Zählen: Münzen und Scheine (money) oder Ware. f = [[Wert oder Produkt, richtige Anzahl]]
  KINDS.num = {
    init: function () { return { v: {}, at: 0, buf: '' }; },
    html: function (s, w) {
      var total = 0, open = 0;
      var fields = s.f.map(function (f, i) {
        var v = w.v[i], on = i === w.at && v == null, shown = on && w.buf !== '' ? w.buf : v;
        if (v == null) open++; else if (s.money) total += v * f[0];
        var box = b('field', shown == null ? (s.money ? '?' : 'Zählen…') : shown + (s.money ? '×' : ' Stück'), 'numbox' + (v == null ? ' pending' : '') + (on ? ' tut-on' : ''), ' data-i="' + i + '"');
        if (s.money) return '<div class="denom"><div class="d">' + coin(f[0]) + '</div>' + box + '<div class="s">= ' + eur((v || 0) * f[0]) + '</div></div>';
        return '<div class="tut-shelf"><div class="tut-stock"><b>' + WARE[f[0]].many + '</b><span>' + (rep(WARE[f[0]].e, f[1]) || '<i>leeres Fach</i>') + '</span></div>' + box + '</div>';
      }).join('');
      return '<div class="pay-cols"><div>' + (s.money
        ? '<div class="tut-tray">' + s.f.map(function (f) { return rep('<span class="tut-coin' + (f[0] >= 500 ? ' tut-bill' : f[0] < 100 ? ' tut-cent' : '') + '">' + coin(f[0]) + '</span>', f[1]); }).join('') + '</div>' +
          '<div class="denoms tut-denoms">' + fields + '</div><div class="pay-line"><span>Gesamt</span><b>' + eur(total) + '</b></div>'
        : fields) + '</div><div>' + (open ? keypad() : '') + '</div></div>';
    },
    on: {
      field: function (s, w, el) { var i = +el.getAttribute('data-i'); if (s.f[i]) { delete w.v[i]; w.at = i; w.buf = ''; } },
      k: function (s, w, el) { press(w, el, 3); },
      del: function (s, w) { w.buf = w.buf.slice(0, -1); },
      ok: function (s, w, el, say, win) {
        var f = s.f[w.at], v = parseInt(w.buf, 10), name = s.money ? coin(f[0]) : WARE[f[0]].many, i;
        if (w.buf === '') { say(s.money ? 'Tippe zuerst die Anzahl für ' + name + ' ein.' : 'Bitte eine Zahl eintippen. Nichts da? Dann 0.'); return; }
        w.buf = '';
        if (v !== f[1]) {
          if (s.money && v * 100 === f[0] * f[1]) say('Das ist der Wert in Euro. Wie viele Stück liegen da: ' + name + '?');
          else if (s.said && s.said[f[0]] === v) say('Das hat Ben geschätzt. Zähle, was wirklich im Fach liegt.');
          else say(!f[1] ? 'Das Fach ist leer. Tippe 0.' : 'Zähle nochmal: ' + name + '. Tippe die Zahl neu ein.');
          return;
        }
        w.v[w.at] = v;
        for (i = 0; i < s.f.length; i++) if (w.v[i] == null) break;
        if (i === s.f.length) { win(s.ok); return; }
        w.at = i; say('Stimmt. Weiter mit: ' + (s.money ? coin(s.f[i][0]) : WARE[s.f[i][0]].many) + '.', 'info');
      }
    }
  };

  // ---------- Warenkorb
  function cartRows(cart, edit) {
    var rows = IDS.filter(function (k) { return cart[k]; }).map(function (k) {
      return '<div class="row"><div class="n">' + WARE[k].n + '<small>' + eur(WARE[k].p) + '</small></div>' + (edit
        ? '<div class="qty">' + b('dec', '−', '', id(k) + ' aria-label="Ein ' + WARE[k].n + ' weniger"') + '<div class="num">' + cart[k] + '</div>' + b('inc', '+', '', id(k) + ' aria-label="Ein ' + WARE[k].n + ' mehr"') + '</div>'
        : '<div class="n tut-qty">' + cart[k] + '×</div>') + '<div class="lt">' + eur(cart[k] * WARE[k].p) + '</div></div>';
    }).join('');
    return rows || '<div class="cart-empty">Noch nichts im Warenkorb.</div>';
  }
  function cartCheck(s, w, say, win) {
    var left = [], over = false;
    IDS.forEach(function (k) {
      var is = w.cart[k] || 0, d = (s.want[k] || 0) - is;
      if (d) left.push(pieces(k, Math.abs(d)) + (d > 0 ? ' dazu' : ' weg'));
      if (d < 0 && is > (s.from[k] || 0)) over = true;
    });
    if (!left.length) win(s.ok);
    else if (!sum(s.want)) say('Einzeln mit − geht auch. Schneller ist „Leeren“.', 'info');
    else if (over) say('Etwas zu viel. Noch offen: ' + left.join(', ') + '. Weniger geht im Warenkorb mit −.');
    else say('Gut. Noch offen: ' + left.join(', ') + '.', 'info');
  }
  function cartStep(d) {
    return function (s, w, el, say, win) {
      var k = el.getAttribute('data-id');
      if (!WARE[k]) return;
      w.cart[k] = Math.max(0, Math.min(9, (w.cart[k] || 0) + d));
      if (d > 0 && !sum(s.want)) say('Lea kauft gerade nichts. Leere den Warenkorb.');
      else cartCheck(s, w, say, win);
    };
  }
  KINDS.cart = {
    init: function (s) { var c = {}; IDS.forEach(function (k) { c[k] = s.from[k] || 0; }); return { cart: c }; },
    html: function (s, w) {
      return '<div class="pay-cols"><div><div class="tut-tiles">' + IDS.map(function (k) {
        var q = w.cart[k];
        return b('add', '<span class="tut-pic">' + WARE[k].e + '</span><span class="name">' + WARE[k].n + '</span><span class="price">' + eur(WARE[k].p) + '</span>' + (q ? '<span class="badge">' + q + '</span>' : ''), 'tile' + (q ? ' in-cart' : ''), id(k));
      }).join('') + '</div></div><div class="tut-cart"><div class="cart-head"><span>Warenkorb</span>' + b('cart-clear', 'Leeren', 'btn small', sum(w.cart) ? '' : ' disabled') + '</div>' +
        cartRows(w.cart, true) + '<div class="total"><span>Summe</span><b>' + eur(sum(w.cart)) + '</b></div></div></div>';
    },
    on: {
      add: cartStep(1), inc: cartStep(1), dec: cartStep(-1),
      'cart-clear': function (s, w, el, say, win) {
        w.cart = {};
        if (sum(s.want)) say('Jetzt ist alles weg. Macht nichts: Tippe die Produkte einfach neu an.'); else win(s.ok);
      }
    }
  };

  // ---------- Bezahlen. gives = was der Kunde nacheinander hinlegt; fail = so oft klappt das Speichern nicht
  KINDS.pay = {
    init: function (s) { return { given: s.given || 0, n: 0, fails: s.fail || 0, failed: false, saved: false }; },
    html: function (s, w) {
      var d = w.given - s.total;
      var box = w.saved ? '<div class="change ok">✔ Gespeichert' + (d ? '<span class="big">' + eur(d) + '</span>Rückgeld' : '') + '</div>'
        : w.failed ? '<div class="change bad"><b>Verkauf NICHT gespeichert!</b><br>Rückgeld wäre ' + eur(d) + '</div>'
          : !w.given ? '<div class="change">Wie viel Geld hat der Kunde gegeben?</div>'
            : d < 0 ? '<div class="change bad">Es fehlen noch<span class="big">' + eur(-d) + '</span></div>'
              : '<div class="change ok">Rückgeld<span class="big">' + eur(d) + '</span></div>';
      // nach dem Tippen auf „Abschließen“ zählt nur noch: gespeichert oder nicht, und was dann kommt
      var quick = w.saved || w.failed ? '' : '<div class="quick tut-quick">' + b('exact', 'Passend', 'exact') + [50, 100, 200, 500].map(function (v) { return b('addm', '+' + (v < 100 ? '0,50' : v / 100 + ' €'), '', ' data-v="' + v + '"'); }).join('') + b('clr', 'C', '', ' aria-label="Betrag löschen"') + '</div>';
      return '<div class="pay-cols"><div><div class="pay-line"><span>Summe</span><b>' + eur(s.total) + '</b></div><div class="pay-line"><span>Gegeben</span><b>' + eur(w.given) + '</b></div>' + box + '</div>' +
        '<div>' + quick + (w.saved ? '' : b('done', '✔ Verkauf abschließen', 'btn ok block', d < 0 ? ' disabled' : '')) +
        (w.failed ? b('sale-new', '🆕 Verkauf neu eintippen', 'btn block tut-gap') : '') +
        b('hand-out', '🤝 ' + s.goods + (w.given > s.total ? ' und ' + eur(d) : '') + ' herausgeben', 'btn block' + (w.saved ? ' primary big' : ' tut-gap')) + '</div></div>';
    },
    // was bisher auf dem Tisch liegt
    due: function (s, w) { var t = 0, i; for (i = 0; i <= w.n; i++) t += s.gives[i]; return t; },
    paid: function (s, w, say) {
      var due = KINDS.pay.due(s, w), last = w.n === s.gives.length - 1;
      w.failed = false;
      if (w.given !== due && s.exact) say('Für genau ' + eur(due) + ' gibt es „Passend“. Das ist leichter als Zusammentippen.');
      else if (w.given !== due) {
        say(s.who + ' hat dir ' + eur(due) + ' gegeben. ' + (w.given < due ? 'Tippe weiter oder auf C und nochmal.' : 'Tippe auf C und nochmal.'));
      } else if (!last) {
        w.n++;
        say('Es fehlen noch ' + eur(s.total - due) + '. Du fragst nach, und ' + s.who + ' legt noch ' + coin(s.gives[w.n]) + ' dazu.', 'info');
      } else say(w.given === s.total ? 'Kein Rückgeld nötig. Jetzt den Verkauf abschließen.' : 'Das Rückgeld steht da. Jetzt den Verkauf abschließen.', 'info');
    },
    on: {
      addm: function (s, w, el, say) { if (w.given < 5000) w.given += +el.getAttribute('data-v'); KINDS.pay.paid(s, w, say); },
      exact: function (s, w, el, say) {
        w.given = s.total;
        if (s.exact) KINDS.pay.paid(s, w, say);
        else { w.failed = false; say('„Passend“ heißt: Der Kunde gibt genau ' + eur(s.total) + '. ' + s.who + ' hat dir ' + eur(KINDS.pay.due(s, w)) + ' gegeben. Tippe auf C.'); }
      },
      clr: function (s, w, el, say) { w.given = 0; w.failed = false; say('Alles auf null. ' + s.who + ' hat dir ' + eur(KINDS.pay.due(s, w)) + ' gegeben.', 'info'); },
      done: function (s, w, el, say) {
        if (w.saved || w.given < s.total) return;
        if (w.given !== KINDS.pay.due(s, w) || w.n < s.gives.length - 1) { KINDS.pay.paid(s, w, say); return; }
        if (w.fails) { w.fails--; w.failed = true; say('Nichts ist verloren, der Warenkorb ist noch da. Was machst du jetzt?', 'info'); return; }
        w.failed = false; w.saved = true;
        say('Gespeichert. Jetzt darfst du ' + s.goods + (w.given > s.total ? ' und ' + eur(w.given - s.total) + ' Rückgeld' : '') + ' herausgeben.', 'info');
      },
      'sale-new': function (s, w, el, say) { say('Nicht neu anfangen, sonst steht der Verkauf vielleicht doppelt drin. Tippe nochmal auf „Verkauf abschließen“.'); },
      'hand-out': function (s, w, el, say, win) {
        if (w.saved) win(s.ok);
        else say(w.failed ? 'Halt, der Verkauf ist noch nicht gespeichert. Tippe zuerst nochmal auf „Verkauf abschließen“.' : 'Noch nicht. Erst abschließen und auf „Gespeichert“ warten.');
      }
    }
  };

  // ---------- Rückgeld legen
  KINDS.change = {
    init: function () { return { got: [] }; },
    sum: function (w) { return w.got.reduce(function (a, v) { return a + v; }, 0); },
    html: function (s, w) {
      return '<div class="tut-tray tut-hand">' + (w.got.map(function (v) { return '<span class="tut-coin' + (v < 100 ? ' tut-cent' : '') + '">' + coin(v) + '</span>'; }).join('') || '<span class="muted">Hier liegt dein Rückgeld.</span>') + '</div>' +
        '<div class="pay-line"><span>Hingelegt</span><b>' + eur(KINDS.change.sum(w)) + '</b></div>' +
        '<div class="quick tut-quick">' + [200, 100, 50, 20, 10].map(function (v) { return b('coin', coin(v), '', ' data-v="' + v + '"'); }).join('') + b('clr', 'C', '', ' aria-label="Neu legen"') + '</div>';
    },
    on: {
      coin: function (s, w, el, say, win) {
        var t;
        if (w.got.length < 20) w.got.push(+el.getAttribute('data-v'));
        t = KINDS.change.sum(w);
        if (t === s.want) win(s.ok);
        else if (t > s.want) say('Das sind ' + eur(t - s.want) + ' zu viel. Tippe auf C und lege neu.');
        else say('Es fehlen noch ' + eur(s.want - t) + '.', 'info');
      },
      clr: function (s, w, el, say) { w.got = []; say('Neu legen: ' + eur(s.want) + ' sollen es werden.', 'info'); }
    }
  };

  // ---------- Kasse sperren und übergeben
  KINDS.desk = {
    init: function () { return { at: 'desk', op: 'Mia' }; },
    html: function (s, w) {
      if (w.at === 'locked') return '<div class="tut-screen tut-center"><div class="big-emoji">🔒</div><b>Kasse gesperrt</b><p class="muted">Wer verkauft jetzt?</p></div>';
      if (w.at === 'menu') return '<div class="tut-screen"><b>👤 Mia ist an der Kasse</b>' + b('lock', '🔒 Kasse sperren', 'btn primary block tut-gap') + '<p class="muted">⇄ Kasse übergeben an</p>' +
        b('sign-in', '👤 Ben', 'btn block', id('ben')) + b('no', 'Zurück zum Verkauf', 'btn block tut-gap') + '</div>';
      if (w.at === 'cart') return '<div class="tut-screen"><b>🛒 Offener Warenkorb</b><p>Ben hat seine PIN eingegeben. <b>Mia</b> hat noch 1 Saft (1,20 €) im Warenkorb. Was soll damit passieren?</p>' +
        b('take', 'Übernehmen und weiter verkaufen', 'btn primary block') + b('drop', 'Warenkorb leeren', 'btn block tut-gap') + b('no', 'Doch nicht wechseln', 'btn block tut-gap') + '</div>';
      return '<div class="tut-screen"><div class="tut-bar">' + b('operator', '👤 <b>' + w.op + '</b> ⇄', 'btn small op-btn') + '<span class="muted">Schicht läuft</span></div>' + cartRows(s.cart ? { saft: 1 } : {}, false) + '</div>';
    },
    on: {
      operator: function (s, w, el, say) { w.at = 'menu'; say(s.goal === 'lock' ? 'Hier kannst du sperren oder übergeben.' : 'Wem gibst du die Kasse?', 'info'); },
      lock: function (s, w, el, say, win) {
        if (s.goal === 'lock') { w.at = 'locked'; win(s.ok); } else say('Sperren wäre gut, wenn niemand da ist. Ben steht aber schon bereit.');
      },
      'sign-in': function (s, w, el, say) {
        if (s.goal === 'lock') { say('Ben ist gerade nicht da. Sperre die Kasse, solange du weg bist.'); return; }
        w.at = 'cart'; say('Die App fragt immer nach. Tom wartet noch auf seinen Saft.', 'info');
      },
      take: function (s, w, el, say, win) { w.at = 'desk'; w.op = 'Ben'; win(s.ok); },
      drop: function (s, w, el, say) { say('Dann müsste Tom neu bestellen. Leeren passt nur, wenn der Kunde nichts mehr kauft.'); },
      no: function (s, w, el, say) { w.at = 'desk'; say(s.goal === 'lock' ? 'Tippe oben links auf deinen Namen.' : 'Ben wartet noch. Tippe oben links auf deinen Namen.', 'info'); }
    }
  };

  // ------------------------------------------------------------------ Das Fenster
  root.SnackTutorial = function (opts) {
    var list = chapters(opts), done = {}, view = 'home', ch = 0, st = 0, w = null, msg = null, solved = false;
    var HINT = 'Probier es aus. Hier kann nichts kaputtgehen.';

    function step() { return list[ch].steps[st]; }
    function key(c, i) { return list[c].id + '/' + i; }
    function finished(c) { return list[c].steps.every(function (s, i) { return done[key(c, i)]; }); }
    function count() { return list.filter(function (c, i) { return finished(i); }).length; }
    function firstOpen() { for (var i = 0; i < list.length; i++) if (!finished(i)) return i; return -1; }

    // Beim Neuzeichnen wird das ganze Fenster ersetzt – ohne das hier springt es auf kleinen Bildschirmen nach oben
    function box() { var d = root.document; return d && d.querySelector ? d.querySelector('#modal .modal') : null; }
    function draw(keep) {
      var el = keep && box(), top = el ? el.scrollTop : 0;
      opts.redraw();
      if (top && (el = box())) el.scrollTop = top;
    }
    function open(c, i) { view = 'step'; ch = c; st = i; w = KINDS[step().kind].init(step()); msg = null; solved = false; draw(); }
    function show(v) { view = v; w = null; msg = null; solved = false; draw(); }

    function home() {
      var n = count(), at = firstOpen(), started = Object.keys(done).length > 0;
      return '<div class="tut-top"><h2>🎓 Deine erste Schicht</h2>' + b('close', '✕', 'btn small', ' aria-label="Anleitung schließen"') + '</div>' +
        '<p class="tut-lead">Spiel eine ganze Schicht einmal durch. Alles hier ist ein Beispiel, nichts wird gespeichert.</p>' +
        progress(n + ' von ' + list.length + ' Kapiteln geschafft', n / list.length) +
        '<div class="tut-list">' + list.map(function (c, i) {
          var ok = finished(i);
          return b('chapter', '<span class="tut-ico" aria-hidden="true">' + c.icon + '</span><span class="tut-txt"><b>' + (i + 1) + '. ' + c.title + '</b><small>' + c.sub + '</small></span><span class="tut-state">' + (ok ? '✔<span class="tut-sr"> geschafft</span>' : '›') + '</span>',
            'btn tut-chapter' + (ok ? ' tut-done' : '') + (started && i === at ? ' tut-next' : ''), id(c.id));
        }).join('') + '</div><div class="tut-foot"><div class="btn-row">' + (at < 0
          ? b('restart', '🔁 Nochmal von vorn', 'btn', ' style="flex:1"') + b('close', 'Fertig', 'btn primary', ' style="flex:1"')
          : b('start', started ? '▶ Weiter mit „' + list[at].title + '“' : '▶ Los geht’s', 'btn primary big', ' style="flex:1"')) + '</div></div>';
    }
    function progress(label, part) {
      return '<div class="tut-progress"><span>' + label + '</span><div><i style="width:' + Math.round(part * 100) + '%"></i></div></div>';
    }
    function lesson() {
      var c = list[ch], s = step(), ok = solved || done[key(ch, st)];
      return '<div class="tut-top">' + b('overview', '☰ Übersicht', 'btn small') + '<span class="tut-where"><b>Kapitel ' + (ch + 1) + ' von ' + list.length + '</b><small>Schritt ' + (st + 1) + ' von ' + c.steps.length + '</small></span>' +
        b('close', '✕', 'btn small', ' aria-label="Anleitung schließen"') + '</div>' +
        '<div class="tut-steps" aria-hidden="true">' + c.steps.map(function (x, i) { return '<i class="' + (i === st ? 'on' : done[key(ch, i)] ? 'ok' : '') + '"></i>'; }).join('') + '</div>' +
        '<div class="tut-body"><p class="tut-tag">' + c.icon + ' ' + c.title + ' <span class="pill">Beispiel</span></p><h2>' + s.t + '</h2><p class="tut-task">' + s.p + '</p>' +
        '<div class="tut-play' + (solved ? ' tut-solved' : '') + '">' + KINDS[s.kind].html(s, w) + '</div></div>' +
        '<div class="tut-foot"><div class="tut-msg ' + (solved ? 'ok' : msg ? msg.k : '') + '" role="status">' + (solved ? '✔ ' : msg && msg.k === 'bad' ? '↺ ' : '') + (msg ? msg.t : HINT) + '</div>' +
        '<div class="btn-row tut-nav">' + b('back', '◀<span class="tut-sr"> Zurück</span>', 'btn') + b('retry', '↺ Nochmal', 'btn') +
        b('next', ok ? 'Weiter ▶' : 'Überspringen', 'btn' + (solved ? ' primary' : ''), ' style="flex:1"') + '</div></div>';
    }
    function finish() {
      var open = list.filter(function (c, i) { return !finished(i); });
      return '<div class="tut-top"><span class="tut-where"></span>' + b('close', '✕', 'btn small', ' aria-label="Anleitung schließen"') + '</div>' +
        '<div class="tut-body tut-center"><div class="big-emoji">' + (open.length ? '👍' : '🎉') + '</div><h2>' + (open.length ? 'Fast geschafft!' : 'Geschafft! Du bist bereit.') + '</h2>' +
        (open.length ? '<p class="tut-lead">Diese Kapitel sind noch offen:</p><div class="tut-list">' + open.map(function (c) { return b('chapter', '<span class="tut-ico" aria-hidden="true">' + c.icon + '</span><span class="tut-txt"><b>' + c.title + '</b></span><span class="tut-state">›</span>', 'btn tut-chapter', id(c.id)); }).join('') + '</div>'
          : '<ul class="tut-keep"><li>💾 Erst „Gespeichert“, dann Ware und Rückgeld geben.</li><li>🔢 Eintragen, was wirklich da ist.</li><li>🙋 Unsicher? Herrn Putz fragen, bevor du weitermachst.</li></ul>') + '</div>' +
        '<div class="tut-foot">' + (opts.practice ? b('practice', '🎓 Jetzt an der Übungskasse probieren', 'btn primary block tut-gap') : '') +
        '<div class="btn-row">' + b('restart', '🔁 Nochmal von vorn', 'btn', ' style="flex:1"') + b('overview', '☰ Übersicht', 'btn', ' style="flex:1"') + b('close', 'Fertig', 'btn' + (opts.practice ? '' : ' primary'), ' style="flex:1"') + '</div></div>';
    }

    // ---------- Aktionen
    var on = {
      start: function () { var at = firstOpen(); open(at < 0 ? 0 : at, 0); },
      chapter: function (el) { var v = el.getAttribute('data-id'); list.forEach(function (c, i) { if (c.id === v) open(i, 0); }); },
      overview: function () { show('home'); },
      next: function () {
        if (view !== 'step') return;
        if (st + 1 < list[ch].steps.length) open(ch, st + 1);
        else if (ch + 1 < list.length) open(ch + 1, 0);
        else show('done');
      },
      back: function () {
        if (view !== 'step') return;
        if (st) open(ch, st - 1);
        else if (ch) open(ch - 1, list[ch - 1].steps.length - 1);
        else show('home');
      },
      retry: function () { if (view === 'step') open(ch, st); },
      restart: function () { done = {}; open(0, 0); },
      practice: function () { if (opts.practice) opts.practice(); },
      close: function () { opts.close(); }
    };
    function say(t, k) { msg = { t: t, k: k || 'bad' }; }
    function win(t) { msg = { t: t }; solved = true; done[key(ch, st)] = true; }
    function play(action) {
      on[action] = function (el) {
        var fn = view === 'step' && !solved && KINDS[step().kind].on[action];
        if (!fn) return;
        msg = null;
        fn(step(), w, el, say, win);
        draw(true);
      };
    }
    for (var k in KINDS) for (var a in KINDS[k].on) if (!on[a]) play(a);

    return { wide: true, on: on, render: function () { return '<div class="tut">' + (view === 'home' ? home() : view === 'done' ? finish() : lesson()) + '</div>'; } };
  };
})(window);
