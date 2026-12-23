// PIN-Prüfwerte mit voller Rundenzahl.  Starten mit:  node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const make = require('../auth.js');
const browser = { crypto: crypto.webcrypto, Promise, Uint8Array };

test('Prüfwert ist PBKDF2-SHA-256 mit eigenem Salz und genug Runden', async () => {
  const A = make(browser);
  const a = await A.create('48151623'), b = await A.create('48151623');
  assert.deepEqual(Object.keys(a).sort(), ['h', 'n', 's']);
  assert.ok(a.n >= 100000 && a.n <= 600000, 'Runden: ' + a.n);
  assert.match(a.s, /^[0-9a-f]{32}$/);
  assert.notEqual(a.s, b.s, 'gleiche PIN, anderes Salz');
  assert.notEqual(a.h, b.h);
  // unabhängig nachgerechnet mit Node
  assert.equal(a.h, crypto.pbkdf2Sync('48151623', Buffer.from(a.s, 'hex'), a.n, 32, 'sha256').toString('hex'));
  assert.equal(await A.verify('48151623', a), true);
  assert.equal(await A.verify('48151624', a), false);
  assert.equal(await A.verify('4815162', a), false);
});

test('Ohne Web Crypto: available() = false, create/verify schlagen fehl statt etwas Unsicheres zu tun', async () => {
  for (const c of [undefined, {}, { getRandomValues() {} }]) {
    const A = make({ crypto: c, Promise, Uint8Array });
    assert.equal(A.available(), false);
    await assert.rejects(A.create('4815'));
    await assert.rejects(A.verify('4815', { s: '00', n: 1, h: '00' }));
  }
});
