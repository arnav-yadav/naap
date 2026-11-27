import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../server/store.js';
import { parseUtterance } from '../server/parser.js';
import { validate } from '../server/pack.js';

function setup() {
  const db = S.openStore(':memory:');
  const ws = S.ensureWorkshop(db, null);
  const job = S.createJob(db, ws, { customer: 'Gupta ji' });
  const say = (text) => S.prepare(db, ws, job, parseUtterance(text));
  const apply = (text) => S.applyActions(db, ws, job, parseUtterance(text), { transcript: text });
  return { db, ws, job, say, apply, view: () => S.jobView(db, ws, job) };
}

test('speak → card → confirm adds parts; the plan and cost update', () => {
  const t = setup();
  assert.equal(t.say('shelf sava do foot by ek foot paanch').ready, true);
  t.apply('shelf sava do foot by ek foot paanch');
  t.apply('sheet ka rate teen hazaar do sau');
  const v = t.view();
  assert.deepEqual(v.parts.map(p => [p.label, p.length_mm, p.width_mm, p.qty]), [['Shelf', 686, 305, 5]]);
  assert.equal(v.plan.sheets_used, 1);
  assert.equal(v.cost.total, 3200);
  assert.equal(validate(v.plan), null);
});

test('an unclear unit blocks confirm, and apply re-checks on the server', () => {
  const t = setup();
  assert.equal(t.say('36 by 24 teen').ready, false);
  assert.throws(() => t.apply('36 by 24 teen'), (e) => e.code === 'not_ready');
  assert.throws(() => S.applyActions(t.db, t.ws, t.job, { intent: 'actions', actions: [{ type: 'set_kerf', mm: 99 }] }), (e) => e.code === 'not_ready');
  assert.throws(() => S.applyActions(t.db, t.ws, t.job, { intent: 'actions', actions: [{ type: 'add_parts', parts: [{ label: 'x', length_mm: 5, width_mm: 300, qty: 1, issues: [] }] }] }), (e) => e.code === 'not_ready');
});

test('"pichla hata do" removes the last line; nothing to remove is a question', () => {
  const t = setup();
  assert.equal(t.say('pichla hata do').ready, false);
  t.apply('shelf do foot by ek foot chaar');
  t.apply('headboard paanch foot by do foot');
  assert.equal(t.say('pichla hata do').changes[0].target.label, 'Headboard');
  t.apply('pichla hata do');
  assert.deepEqual(t.view().parts.map(p => p.label), ['Shelf']);
});

test('quantity change by name; two parts with the same name ask which one', () => {
  const t = setup();
  t.apply('shelf do foot by ek foot chaar');
  t.apply('shelf ko paanch se aath kar do');
  assert.equal(t.view().parts[0].qty, 8);
  t.apply('shelf teen foot by ek foot do');
  const p = t.say('shelf ko das kar do');
  assert.ok(p.changes[0].issues.includes('label_ambiguous'));
  assert.equal(p.ready, false);
});

test('a part bigger than the sheet is shown on the card (not blocked) and reported by the plan', () => {
  const t = setup();
  const p = t.say('nau foot by do foot');
  assert.ok(p.changes[0].issues.includes('too_big'));
  t.apply('nau foot by do foot');
  assert.equal(t.view().plan.too_big.length, 1);
});

test('a new job keeps the workshop\'s sheet, kerf and rate', () => {
  const t = setup();
  t.apply('kerf chaar mm');
  t.apply('sheet ka rate do hazaar paanch sau');
  const r = S.applyActions(t.db, t.ws, t.job, parseUtterance('Verma ji ke liye naya kaam'));
  const j = S.getJob(t.db, t.ws, r.done[0].job_id);
  assert.deepEqual([j.customer, j.kerf, j.sheet_rate], ['Verma Ji', 4, 2500]);
});

test('jobs are private to a workshop', () => {
  const t = setup();
  const other = S.ensureWorkshop(t.db, null);
  assert.throws(() => S.jobView(t.db, other, t.job), (e) => e.status === 404);
});

test('sample wardrobe plan is valid and priced', () => {
  const t = setup();
  const id = S.seedSampleJob(t.db, t.ws);
  const v = S.jobView(t.db, t.ws, id);
  assert.equal(validate(v.plan), null);
  assert.ok(v.plan.sheets_used >= 2 && v.plan.sheets_used <= 4);
  assert.equal(v.cost.total, v.plan.sheets_used * 3200);
});

test('editing a part validates ranges', () => {
  const t = setup();
  t.apply('shelf do foot by ek foot chaar');
  const id = t.view().parts[0].id;
  assert.throws(() => S.editPart(t.db, t.ws, t.job, id, { qty: 0 }));
  S.editPart(t.db, t.ws, t.job, id, { qty: 6, edge_band: true });
  const v = t.view();
  assert.equal(v.parts[0].qty, 6);
  assert.ok(v.edge_band_m > 0);
});

test('review: the server re-checks forged part values and setting values', () => {
  const t = setup();
  const forge = (parts) => S.prepare(t.db, t.ws, t.job, { intent: 'actions', actions: [{ type: 'add_parts', parts }] });
  assert.equal(forge([{ label: 'x', length_mm: 600, width_mm: 400, qty: -5 }]).ready, false);
  assert.equal(forge([{ label: 'x', length_mm: 600, width_mm: 400, qty: 2.5 }]).ready, false);
  assert.equal(forge([{ label: 'x', length_mm: 'abc', width_mm: 400, qty: 1 }]).ready, false);
  assert.equal(forge([{ label: 'x', length_mm: null, width_mm: 400, qty: 1 }]).ready, false);
  assert.equal(forge([{ label: 'x', length_mm: 600, width_mm: 400, qty: 200 }, { label: 'y', length_mm: 600, width_mm: 400, qty: 200 }, { label: 'z', length_mm: 600, width_mm: 400, qty: 201 }]).ready, false);
  assert.equal(forge([{ label: 'x', length_mm: 600, width_mm: 400, qty: 2 }]).ready, true, 'missing issues array is fine');
  const sheet = S.prepare(t.db, t.ws, t.job, { intent: 'actions', actions: [{ type: 'set_sheet', length_mm: 2440, width_mm: 99999 }] });
  assert.equal(sheet.ready, false);
  assert.equal(S.prepare(t.db, t.ws, t.job, { intent: 'actions', actions: [{ type: 'drop_tables' }] }).ready, false);
});
