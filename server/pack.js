// Guillotine sheet packing — every cut goes edge to edge, which is how a carpenter (or panel saw) cuts ply.
// Parts are placed largest first, best-short-side-fit across the free rectangles of all open sheets.
// Kerf (blade width) is left only between pieces, never at the sheet edge. Parts rotate unless grain-locked.

// sheet: { length, width } in mm (length along x). parts: [{ id, label, length_mm, width_mm, qty, grain_lock }]
export function pack(parts, sheet, kerf = 3) {
  const L = sheet.length, W = sheet.width;
  const pieces = [];
  const tooBig = [];
  const MAX_PIECES = 800;   // a job is capped at 600 pieces; this guards the server against anything larger
  for (const p of parts) {
    for (let n = 0; n < (p.qty || 0); n++) {
      const fitsAsIs = p.length_mm <= L && p.width_mm <= W;
      const fitsTurned = !p.grain_lock && p.width_mm <= L && p.length_mm <= W;
      if (!fitsAsIs && !fitsTurned) { if (n === 0) tooBig.push({ id: p.id, label: p.label, length_mm: p.length_mm, width_mm: p.width_mm, qty: p.qty }); continue; }
      if (pieces.length >= MAX_PIECES) break;
      pieces.push({ part_id: p.id, label: p.label, l: p.length_mm, w: p.width_mm, grain: Boolean(p.grain_lock), n: n + 1, of: p.qty });
    }
  }
  // try several orders / cut directions / rotation preferences and keep the best plan
  const orders = [
    (a, b) => b.l * b.w - a.l * a.w || Math.max(b.l, b.w) - Math.max(a.l, a.w),
    (a, b) => Math.max(b.l, b.w) - Math.max(a.l, a.w) || b.l * b.w - a.l * a.w,
    (a, b) => Math.min(b.l, b.w) - Math.min(a.l, a.w) || Math.max(b.l, b.w) - Math.max(a.l, a.w),
    (a, b) => b.l - a.l || b.w - a.w,
  ];
  let bestPlan = null, bestOrder = null, bestOpts = null;
  const tryIt = (list, split, turn) => {
    const plan = packOnce(list, L, W, kerf, split, turn);
    if (!bestPlan || better(plan, bestPlan)) { bestPlan = plan; bestOrder = list; bestOpts = [split, turn]; }
  };
  for (const order of orders) for (const split of ['short', 'long']) for (const turn of ['free', 'never', 'always']) tryIt([...pieces].sort(order), split, turn);
  // then a seeded search: swap a few pieces in the best order and keep improvements (same input → same plan)
  let seed = 1234567;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  // small swaps around the best order, plus every fifth try a full reshuffle to escape local optima (seeded).
  const lowerBound = Math.ceil(pieces.reduce((a, p) => a + p.l * p.w, 0) / (L * W));
  // deterministic: a fixed number of tries for the job size (the time limit is only a safety net), so the same job
  // always shows the same plan
  const until = Date.now() + 250;
  const maxIter = pieces.length > 1 ? Math.min(600, Math.floor(120000 / pieces.length)) : 0;
  for (let k = 0; k < maxIter && bestPlan.length > lowerBound && Date.now() < until; k++) {
    let list;
    if (k % 5 === 4) { list = [...pieces]; for (let i = list.length - 1; i > 0; i--) { const j = rnd(i + 1); [list[i], list[j]] = [list[j], list[i]]; } }
    else { list = [...bestOrder]; for (let s = 0; s < 1 + rnd(3); s++) { const i = rnd(list.length), j = rnd(list.length); [list[i], list[j]] = [list[j], list[i]]; } }
    for (const split of ['short', 'long']) for (const turn of k % 5 === 4 ? ['free', 'never', 'always'] : [bestOpts[1]]) tryIt(list, split, turn);
  }
  return summarize(bestPlan, L, W, kerf, pieces.length, tooBig);
}

// fewer sheets wins; then the bigger leftover offcut on the last sheet (more reusable), then fewer pieces on the last sheet
function better(a, b) {
  if (a.length !== b.length) return a.length < b.length;
  const offA = biggestFree(a[a.length - 1]), offB = biggestFree(b[b.length - 1]);
  return offA > offB;
}
const biggestFree = (s) => (s ? s.free.reduce((m, r) => Math.max(m, r.w * r.h), 0) : 0);

function packOnce(pieces, L, W, kerf, split, turn) {
  const sheets = [];
  const newSheet = () => { const s = { index: sheets.length + 1, free: [{ x: 0, y: 0, w: L, h: W }], placed: [] }; sheets.push(s); return s; };

  for (const pc of pieces) {
    let best = null;
    for (const s of sheets) {
      for (let f = 0; f < s.free.length; f++) {
        const fr = s.free[f];
        const options = pc.grain ? [false] : turn === 'never' ? [false, true] : turn === 'always' ? [true, false] : [false, true];
        for (const turned of options) {
          const w = turned ? pc.w : pc.l, h = turned ? pc.l : pc.w;
          if (w > fr.w || h > fr.h) continue;
          const score = Math.min(fr.w - w, fr.h - h);              // best short side fit
          const score2 = Math.max(fr.w - w, fr.h - h);
          // 'never'/'always' prefer one orientation, only falling back to the other when it doesn't fit anywhere
          const pref = turn === 'free' ? 0 : (turned === (turn === 'always') ? 0 : 1);
          if (!best || pref < best.pref || (pref === best.pref && (score < best.score || (score === best.score && score2 < best.score2)))) best = { s, f, w, h, turned, score, score2, pref };
        }
      }
    }
    if (!best) {
      const s = newSheet();
      const turned = !pc.grain && !(pc.l <= L && pc.w <= W);
      best = { s, f: 0, w: turned ? pc.w : pc.l, h: turned ? pc.l : pc.w, turned };
    }
    const { s, f, w, h, turned } = best;
    const fr = s.free[f];
    s.placed.push({ x: fr.x, y: fr.y, w, h, turned, label: pc.label, part_id: pc.part_id, n: pc.n, of: pc.of });
    // split the leftover: right strip and bottom strip, kerf between this piece and its neighbours.
    // Split along the shorter leftover so the bigger offcut stays whole (better reuse).
    const rightW = fr.w - w - kerf, bottomH = fr.h - h - kerf;
    s.free.splice(f, 1);
    const splitHorizontal = split === 'short' ? (fr.w - w) < (fr.h - h) : (fr.w - w) >= (fr.h - h);
    const right = splitHorizontal ? { x: fr.x + w + kerf, y: fr.y, w: rightW, h } : { x: fr.x + w + kerf, y: fr.y, w: rightW, h: fr.h };
    const bottom = splitHorizontal ? { x: fr.x, y: fr.y + h + kerf, w: fr.w, h: bottomH } : { x: fr.x, y: fr.y + h + kerf, w, h: bottomH };
    for (const r of [right, bottom]) if (r.w > 0 && r.h > 0) s.free.push(r);
  }

  return sheets;
}

function summarize(sheets, L, W, kerf, pieceCount, tooBig) {
  const sheetArea = L * W;
  const used = sheets.reduce((a, s) => a + s.placed.reduce((b, p) => b + p.w * p.h, 0), 0);
  // the biggest reusable offcut on the last sheet ("bacha hua tukda")
  const last = sheets[sheets.length - 1];
  // the reusable offcut on the last sheet: the larger of the full-width strip below all pieces or the
  // full-height strip right of them (each comes off in one straight cut), else the biggest free rectangle
  let offcut = { w: 0, h: 0 };
  if (last && last.placed.length) {
    const maxX = Math.max(...last.placed.map(p => p.x + p.w)), maxY = Math.max(...last.placed.map(p => p.y + p.h));
    const right = { x: maxX + kerf, y: 0, w: L - maxX - kerf, h: W }, below = { x: 0, y: maxY + kerf, w: L, h: W - maxY - kerf };
    const inner = last.free.reduce((m, r) => (r.w * r.h > m.w * m.h ? r : m), { w: 0, h: 0 });
    offcut = [right, below, inner].filter(r => r.w > 0 && r.h > 0).reduce((m, r) => (r.w * r.h > m.w * m.h ? r : m), { w: 0, h: 0 });
  }
  return {
    sheet: { length: L, width: W }, kerf,
    sheets: sheets.map(s => ({ index: s.index, placed: s.placed, used_pct: round1(100 * s.placed.reduce((b, p) => b + p.w * p.h, 0) / sheetArea) })),
    sheets_used: sheets.length,
    pieces: pieceCount,
    waste_pct: sheets.length ? round1(100 * (1 - used / (sheets.length * sheetArea))) : 0,
    offcut: offcut.w > 0 ? { length: Math.round(Math.max(offcut.w, offcut.h)), width: Math.round(Math.min(offcut.w, offcut.h)), sheet: sheets.length, x: offcut.x, y: offcut.y, w: offcut.w, h: offcut.h } : null,
    too_big: tooBig,
  };
}

const round1 = (n) => Math.round(n * 10) / 10;

// Edge banding: perimeter of every banded piece, + 5% for trimming, in metres.
export function edgeBandMetres(parts) {
  const mm = parts.filter(p => p.edge_band).reduce((a, p) => a + 2 * (p.length_mm + p.width_mm) * p.qty, 0);
  return Math.ceil((mm / 1000) * 1.05 * 10) / 10;
}

// Every placement inside its sheet, none overlapping, kerf respected. Used by tests and as a runtime guard.
export function validate(plan) {
  for (const s of plan.sheets) {
    for (const p of s.placed) {
      if (p.x < 0 || p.y < 0 || p.x + p.w > plan.sheet.length + 1e-6 || p.y + p.h > plan.sheet.width + 1e-6) return `piece outside sheet ${s.index}`;
    }
    for (let i = 0; i < s.placed.length; i++) for (let j = i + 1; j < s.placed.length; j++) {
      const a = s.placed[i], b = s.placed[j];
      const apart = a.x + a.w + plan.kerf <= b.x + 1e-6 || b.x + b.w + plan.kerf <= a.x + 1e-6 || a.y + a.h + plan.kerf <= b.y + 1e-6 || b.y + b.h + plan.kerf <= a.y + 1e-6;
      if (!apart) return `pieces overlap on sheet ${s.index}`;
    }
  }
  return null;
}
