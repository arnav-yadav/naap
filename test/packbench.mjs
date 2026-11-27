// Packing quality benchmark: 300 wardrobes, 300 kitchens, 300 random jobs vs the area lower bound.   node test/packbench.mjs
import { pack, validate } from '../server/pack.js';
let seed = 42; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const ft = (f, i = 0) => Math.round((f * 12 + i) * 25.4);
const SHEET = { length: 2440, width: 1220 };
// realistic jobs: wardrobes (H 6-7ft, W 2.5-6ft, D 1'8"-2'), kitchens, beds, TV units
function wardrobe() {
  const H = ft(pick([6, 6.5, 7])), W = ft(pick([2.5, 3, 4, 5, 6])), D = ft(pick([1.67, 1.83, 2]));
  const shelves = 3 + Math.floor(rnd() * 4), doors = W > ft(3) ? 3 : 2;
  return [{ id: 's', length_mm: H, width_mm: D, qty: 2, grain_lock: true }, { id: 'tb', length_mm: W, width_mm: D, qty: 2 }, { id: 'sh', length_mm: W - 36, width_mm: D - 20, qty: shelves },
    { id: 'd', length_mm: H - 10, width_mm: Math.round(W / doors) - 4, qty: doors, grain_lock: rnd() < 0.5 }, { id: 'p', length_mm: H - 36, width_mm: D - 20, qty: W > ft(4) ? 1 : 0 }].filter(p => p.qty);
}
function kitchen() {
  const units = 3 + Math.floor(rnd() * 5), parts = [];
  for (let u = 0; u < units; u++) { const w = ft(pick([1.5, 2, 2.5, 3])); parts.push({ id: `b${u}`, length_mm: ft(2, 9), width_mm: ft(1, 10), qty: 2 }, { id: `sh${u}`, length_mm: w - 36, width_mm: ft(1, 8), qty: 1 + Math.floor(rnd() * 2) }, { id: `dr${u}`, length_mm: ft(2, 6), width_mm: Math.round(w / 2) - 3, qty: 2 }); }
  return parts;
}
function random() { return Array.from({ length: 2 + Math.floor(rnd() * 8) }, (_, i) => ({ id: `r${i}`, length_mm: 150 + Math.floor(rnd() * 2200), width_mm: 100 + Math.floor(rnd() * 1100), qty: 1 + Math.floor(rnd() * 6), grain_lock: rnd() < 0.3 })); }
for (const [name, gen] of [['wardrobe', wardrobe], ['kitchen', kitchen], ['random', random]]) {
  const gaps = { 0: 0, 1: 0, 2: 0, '3+': 0 }; let time = 0, maxT = 0, n = 300, extraSheets = 0;
  for (let t = 0; t < n; t++) {
    const parts = gen();
    const t0 = performance.now(); const plan = pack(parts, SHEET, 3); const dt = performance.now() - t0; time += dt; maxT = Math.max(maxT, dt);
    if (validate(plan)) throw new Error('invalid plan');
    const area = plan.sheets.reduce((a, s) => a + s.placed.reduce((b, p) => b + p.w * p.h, 0), 0);
    const lb = Math.ceil(area / (SHEET.length * SHEET.width));
    const g = plan.sheets_used - lb; gaps[g >= 3 ? '3+' : g]++; extraSheets += g;
  }
  console.log(`${name.padEnd(9)} above the area lower bound: ${JSON.stringify(gaps)} · extra sheets per job ${(extraSheets / n).toFixed(2)} · avg ${(time / n).toFixed(1)} ms, max ${maxT.toFixed(0)} ms`);
}
