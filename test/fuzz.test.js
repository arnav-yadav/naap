// Random utterances from the parser's own vocabulary: never crash, never slow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance } from '../server/parser.js';
import * as S from '../server/store.js';

test('fuzz: 1,500 random utterances never crash parse + prepare, each under 100 ms', () => {
  const db = S.openStore(':memory:'); const ws = S.ensureWorkshop(db, null); const job = S.createJob(db, ws, {});
  const V = ('shelf side panel darwaza top drawer back patti sava sadhe paune dedh dhai ek do teen char paanch chhe sau foot feet ft inch mm cm by bai x lambai chaudai ' +
    "piece pcs nag darjan pair grain seedha nahi hata pichla kar ko se aur , . 2 6 10 18 36 450 900 2440 8 4 ply sheet kerf rate rupaye patti naya kaam jagah point दो फुट इंच बाय 2'6\" 6x2 4pcs x2 1.5 1/2 ( ) -5").split(' ');
  let seed = 3; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let i = 0; i < 1500; i++) {
    const text = Array.from({ length: 1 + rnd(i % 10 === 0 ? 150 : 18) }, () => V[rnd(V.length)]).join(rnd(6) ? ' ' : '').slice(0, 600);
    const t0 = performance.now();
    S.prepare(db, ws, job, parseUtterance(text));
    assert.ok(performance.now() - t0 < 100, `slow: ${text.slice(0, 80)}`);
  }
});
