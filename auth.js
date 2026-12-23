/*
 * SnackPilot – PINs sicher speichern und prüfen (window.SnackAuth).
 * Gespeichert wird nie die PIN selbst, sondern nur ein Prüfwert: PBKDF2-SHA-256 aus dem Browser (Web Crypto)
 * mit eigenem Zufalls-Salz pro PIN. Keine selbst gebaute Verschlüsselung.
 * Web Crypto gibt es ab iOS 11, aber nur über HTTPS (oder localhost) – available() sagt, ob es geht.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.SnackAuth = factory(root);
})(this, function (root) {
  'use strict';

  // Mehr Runden = Ausprobieren dauert länger. Die Zahl richtet sich nach dem Gerät (Ziel: unter einer halben Sekunde)
  // und steht bei jedem Prüfwert dabei.
  var MIN_ROUNDS = 100000, MAX_ROUNDS = 600000, TARGET_MS = 400;
  var rounds = 0;

  function available() {
    var c = root.crypto;
    return !!(c && c.getRandomValues && c.subtle && c.subtle.importKey && c.subtle.deriveBits && root.Promise && root.Uint8Array);
  }
  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }
  function fromHex(hex) {
    var out = new root.Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  function derive(pin, salt, n) {
    var key = new root.Uint8Array(pin.length); // PINs sind nur Ziffern, also 1 Byte pro Zeichen
    for (var i = 0; i < pin.length; i++) key[i] = pin.charCodeAt(i);
    return root.crypto.subtle.importKey('raw', key, { name: 'PBKDF2' }, false, ['deriveBits']).then(function (k) {
      return root.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: n, hash: { name: 'SHA-256' } }, k, 256);
    }).then(function (bits) { return toHex(new root.Uint8Array(bits)); });
  }
  function pickRounds() {
    if (rounds) return root.Promise.resolve(rounds);
    var t = Date.now();
    return derive('0000', new root.Uint8Array(16), MIN_ROUNDS).then(function () {
      var ms = Math.max(1, Date.now() - t);
      rounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, Math.round(MIN_ROUNDS * TARGET_MS / ms / 10000) * 10000));
      return rounds;
    });
  }

  // → Promise mit { s: Salz, n: Runden, h: Prüfwert }
  function create(pin) {
    if (!available()) return root.Promise.reject(new Error('Web Crypto fehlt'));
    var salt = root.crypto.getRandomValues(new root.Uint8Array(16));
    return pickRounds().then(function (n) {
      return derive(pin, salt, n).then(function (h) { return { s: toHex(salt), n: n, h: h }; });
    });
  }
  // → Promise mit true/false. Technische Fehler landen in reject – das ist dann keine „falsche PIN“.
  function verify(pin, cred) {
    if (!available()) return root.Promise.reject(new Error('Web Crypto fehlt'));
    return derive(pin, fromHex(cred.s), cred.n).then(function (h) {
      var diff = h.length ^ cred.h.length;
      for (var i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ cred.h.charCodeAt(i);
      return diff === 0;
    });
  }

  return { available: available, create: create, verify: verify, MIN_ROUNDS: MIN_ROUNDS, MAX_ROUNDS: MAX_ROUNDS };
});
