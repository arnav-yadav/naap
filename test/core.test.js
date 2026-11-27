// Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance } from '../server/parser.js';
import { readNumber, feetInches, normalize } from '../server/speech.js';
import { pack, validate, edgeBandMetres } from '../server/pack.js';

const parts = (text) => {
  const p = parseUtterance(text);
  assert.equal(p.intent, 'actions', `${text} → ${p.intent} ${p.question || ''}`);
  return p.actions[0].parts.map(x => [x.label, x.length_mm, x.width_mm, x.qty, ...(x.grain_lock ? ['grain'] : []), ...x.issues]);
};
const action = (text) => parseUtterance(text).actions;

test('Hindi numbers and fractions', () => {
  const n = (s) => readNumber(normalize(s).split(' '), 0)?.value;
  assert.equal(n('sava do'), 2.25);
  assert.equal(n('sadhe teen'), 3.5);
  assert.equal(n('paune teen'), 2.75);
  assert.equal(n('dhai'), 2.5);
  assert.equal(n('dedh'), 1.5);
  assert.equal(n('paanch sau'), 500);
  assert.equal(n('chaar sau pachaas'), 450);
  assert.equal(n('do hazaar paanch sau'), 2500);
  assert.equal(n('बाईस'), 22);
  assert.equal(n('२४'), 24);
});

test('spoken parts → millimetres and quantity (spec utterances)', () => {
  assert.deepEqual(parts('almari ka darwaza do foot chhe inch by chhe foot, do piece'), [['Almari Darwaza', 762, 1829, 2]]);
  assert.deepEqual(parts('shelf sava do foot by ek foot paanch'), [['Shelf', 686, 305, 5]]);
  assert.deepEqual(parts('side panel saade teen foot lambai derh foot chaudai do'), [['Side Panel', 1067, 457, 2]]);
  assert.deepEqual(parts('top dhai foot by paune teen foot ek'), [['Top', 762, 838, 1]]);
  assert.deepEqual(parts('36 inch by 24 inch teen'), [[null, 914, 610, 3]]);
  assert.deepEqual(parts('900 by 450 mm chaar'), [[null, 900, 450, 4]]);
  assert.deepEqual(parts('ek meter by paanch sau mm do'), [[null, 1000, 500, 2]]);
  assert.deepEqual(parts('drawer front bais inch by saat inch chaar'), [['Drawer Front', 559, 178, 4]]);
  assert.deepEqual(parts('2 ft 6 in x 6 ft qty 2'), [[null, 762, 1829, 2]]);
  assert.deepEqual(parts(`2'6" x 6' 2`), [[null, 762, 1829, 2]]);
  assert.deepEqual(parts('do foot dus inch by chaar foot'), [[null, 864, 1219, 1]]);
  assert.deepEqual(parts('kitchen shutter sava do foot by saade teen foot, 6 piece, grain seedha'), [['Kitchen Shutter', 686, 1067, 6, 'grain']]);
  assert.deepEqual(parts('अलमारी का दरवाज़ा दो फुट छह इंच बाय छह फुट दो पीस'), [['अलमारी दरवाज़ा', 762, 1829, 2]]);
  assert.deepEqual(parts('shelf 600 by 400 mm 12 piece aur side 2 foot by 1 foot 2'), [['Shelf', 600, 400, 12], ['Side', 610, 305, 2]]);
});

test('unclear sizes are questions, never guesses', () => {
  assert.deepEqual(parts('teen by paanch'), [[null, 914, 1524, 1, 'unit']]);   // no unit said at all → ask (foot is pre-filled)
  assert.deepEqual(parts('36 by 24 teen'), [[null, null, null, 3, 'unit']]);           // inch or cm? ask
  assert.equal(parseUtterance('tel ki tanki').intent, 'unclear');
  assert.equal(parseUtterance('shelf do foot').question, 'second_side');
});

test('commands: undo, quantity change, settings, new job', () => {
  assert.deepEqual(action('pichla hata do'), [{ type: 'remove_last' }]);
  assert.deepEqual(action('shelf ko paanch se aath kar do'), [{ type: 'set_qty', label: 'Shelf', qty: 8 }]);
  assert.deepEqual(action('headboard hata do'), [{ type: 'remove_label', label: 'Headboard' }]);
  assert.deepEqual(action('18 mm ply, 8 by 4 sheet'), [{ type: 'set_thickness', mm: 18 }, { type: 'set_sheet', length_mm: 2440, width_mm: 1220 }]);
  assert.deepEqual(action('kerf chaar mm'), [{ type: 'set_kerf', mm: 4 }]);
  assert.deepEqual(action('sheet ka rate do hazaar paanch sau'), [{ type: 'set_rate', rupees: 2500 }]);
  assert.deepEqual(action('edge banding chahiye'), [{ type: 'edge_band', on: true }]);
  assert.deepEqual(action('Sharma ji ke liye naya kaam'), [{ type: 'new_job', customer: 'Sharma Ji' }]);
});

test('feet-inch read-back', () => {
  assert.equal(feetInches(762), `2' 6"`);
  assert.equal(feetInches(686), `2' 3"`);
  assert.equal(feetInches(1829), `6'`);
  assert.equal(feetInches(178), `7"`);
});

const SHEET = { length: 2440, width: 1220 };
const P = (l, w, qty, extra = {}) => ({ id: `${l}x${w}`, label: `${l}x${w}`, length_mm: l, width_mm: w, qty, ...extra });

test('golden: 12 pieces of 600×400 fit one 8×4 sheet with 3 mm kerf; 13 need two', () => {
  const one = pack([P(600, 400, 12)], SHEET, 3);
  assert.equal(one.sheets_used, 1);
  assert.equal(validate(one), null);
  assert.equal(one.waste_pct, 3.3);
  assert.equal(pack([P(600, 400, 13)], SHEET, 3).sheets_used, 2);
});

test('golden: kerf counts between pieces but not at the edge', () => {
  // 1220 + 3 + 1217 = 2440: exactly fits; 1220 + 3 + 1220 = 2443 does not share the sheet
  assert.equal(pack([P(1220, 1220, 1), P(1217, 1220, 1)], SHEET, 3).sheets_used, 1);
  assert.equal(pack([P(1220, 1220, 2)], SHEET, 3).sheets_used, 2);
  assert.equal(pack([P(2440, 1220, 1)], SHEET, 3).sheets_used, 1, 'a part exactly the sheet size fits');
});

test('grain-locked parts never rotate; too-big parts are reported, not dropped silently', () => {
  const plan = pack([P(1000, 2000, 1, { grain_lock: true })], SHEET, 3);
  assert.equal(plan.sheets_used, 0);
  assert.equal(plan.too_big.length, 1);
  const turned = pack([P(1000, 2000, 1)], SHEET, 3);
  assert.equal(turned.sheets_used, 1);
  assert.equal(turned.sheets[0].placed[0].turned, true);
  assert.equal(pack([P(2743, 610, 1)], SHEET, 3).too_big.length, 1, '9 ft does not fit an 8 ft sheet');
});

test('random wardrobes: every layout valid, never worse than one part per sheet', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = 0; t < 200; t++) {
    const list = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => P(100 + Math.floor(rnd() * 2200), 80 + Math.floor(rnd() * 1100), 1 + Math.floor(rnd() * 6), { id: `p${i}`, grain_lock: rnd() < 0.3 }));
    const plan = pack(list, SHEET, 3);
    assert.equal(validate(plan), null, JSON.stringify(list));
    const placed = plan.sheets.reduce((a, s) => a + s.placed.length, 0);
    assert.equal(placed + plan.too_big.reduce((a, b) => a + list.find(p => p.id === b.id).qty, 0), list.reduce((a, p) => a + p.qty, 0));
  }
});

test('edge band metres = perimeter × qty + 5%', () => {
  assert.equal(edgeBandMetres([{ length_mm: 600, width_mm: 400, qty: 2, edge_band: true }, { length_mm: 1000, width_mm: 1000, qty: 1, edge_band: false }]), 4.2);
});

test('offcut: the full strip left after the pieces (one straight cut), not a fragment', () => {
  const plan = pack([P(864, 533, 4)], SHEET, 3);
  // 2 × 864 + 3 = 1731 used along the length → right strip 2440 − 1731 − 3 = 706 × 1220
  assert.deepEqual([plan.offcut.length, plan.offcut.width, plan.offcut.x, plan.offcut.y], [1220, 706, 1734, 0]);
});

test('review: feet then a bare number is inches only when more follows; else the quantity (with an inch offer)', () => {
  assert.deepEqual(parts('side 6 foot by 1 foot 10, 2'), [['Side', 1829, 559, 2, 'assumed_inch']]);
  assert.deepEqual(parts('paanch foot chhe by do foot'), [[null, 1676, 610, 1, 'assumed_inch']]);
  const p = parseUtterance('top 3 foot by 2 foot 6').actions[0].parts[0];
  assert.deepEqual([p.length_mm, p.width_mm, p.qty, p.maybe_inch], [914, 610, 6, 6]);
  assert.deepEqual(parts('shelf sava do foot by ek foot paanch'), [['Shelf', 686, 305, 5]]);
});

test('review: counts before labels, labels after sizes, unit asked when only the first side has one', () => {
  assert.deepEqual(parts('4 shelf 2 foot by 1 foot'), [['Shelf', 610, 305, 4]]);
  assert.deepEqual(parts('chaar shelf do foot by ek foot'), [['Shelf', 610, 305, 4]]);
  assert.deepEqual(parts('shelf do foot by ek foot, 2 side panel 6 foot by 2 foot'), [['Shelf', 610, 305, 1], ['Side Panel', 1829, 610, 2]]);
  assert.deepEqual(parts('6 foot by 2 foot almaari side'), [['Almaari Side', 1829, 610, 1]]);
  assert.deepEqual(parts('side 1 foot by 8'), [['Side', 305, 2438, 1, 'unit']]);
  assert.deepEqual(parts('do by ek foot'), [[null, 610, 305, 1]]);
});

test('review: words inside part sentences never become settings or commands', () => {
  assert.deepEqual(parts('6 foot by 2 foot almaari side'), [['Almaari Side', 1829, 610, 1]]);   // "almaari" ⊃ "aari"
  assert.deepEqual(parts('back patti 2 foot 10 inch by 4 inch, 3'), [['Back Patti', 864, 102, 3]]);
  assert.deepEqual(parts('back 4 foot by 3 foot 6 mm ply'), [['Back', 1219, 914, 1, 'unclear']]);   // a different ply → ask
  assert.deepEqual(parts('shelf 2 foot by 1 foot, 4 nikalo'), [['Shelf', 610, 305, 4]]);
  assert.deepEqual(parts('shelf 2 foot by 1 foot, grain lock nahi'), [['Shelf', 610, 305, 1]]);
  assert.equal(parseUtterance('shelf ko 2 foot kar do').intent, 'unclear');
  assert.equal(parseUtterance('shelf ki lambai teen foot kar do').intent, 'unclear');
  assert.deepEqual(action('patti hata do'), [{ type: 'edge_band', on: false }]);
  assert.deepEqual(action('dono taraf patti lagao'), [{ type: 'edge_band', on: true }]);
  assert.deepEqual(action('rate 3200 aur patti rate 20'), [{ type: 'set_rate', rupees: 3200 }, { type: 'set_band_rate', rupees: 20 }]);
});

test('review: a forged huge quantity cannot freeze the packer', () => {
  const t0 = Date.now();
  const plan = pack([P(300, 200, 50000)], SHEET, 3);
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(plan.pieces <= 800);
});

test('packing is deterministic: the same job always gives the same plan', () => {
  const list = [P(1829, 560, 2, { grain_lock: true }), P(900, 560, 2), P(870, 540, 4), P(1820, 448, 2, { grain_lock: true }), P(870, 100, 3), P(686, 305, 5)];
  assert.equal(JSON.stringify(pack(list, SHEET, 3).sheets), JSON.stringify(pack(list, SHEET, 3).sheets));
});
