// One spoken sentence → a proposal of actions. Deterministic; an LLM is never needed for this grammar.
// Actions: add_parts, remove_last, remove_label, set_qty, set_sheet, set_thickness, set_kerf, set_rate, set_band_rate,
//          edge_band, new_job. Anything unclear becomes a question instead of a guess.
import { normalize, readNumber, readLength, resolveUnitless, unitOf, MM } from './speech.js';

const SEP = new Set(['by', 'bai', 'baai', 'bye', 'into', 'cross', 'guna', 'gunaa', 'बाय', 'बाई', 'गुणा', 'x']);
const QTY_WORDS = /^(piece|pieces|pc|pcs|peace|nag|nos|no|qty|quantity|pis|पीस|नग)$/u;
const FILLER = new Set(['ka', 'ki', 'ke', 'ko', 'ek', 'ye', 'yeh', 'woh', 'wala', 'wali', 'wale', 'chahiye', 'banana', 'banao', 'bana', 'do', 'de',
  'dena', 'and', 'aur', 'phir', 'fir', 'then', 'also', 'hai', 'hain', 'the', 'a', 'of', 'for', 'liye', 'lambai', 'chaudai', 'chauda', 'lamba',
  'height', 'width', 'length', 'size', 'naap', ',', 'please', 'bhai', 'ji', 'और', 'का', 'की', 'के', 'को', 'चाहिए', 'वाला']);
const GRAIN = /(grain|reshe|resha|dhaari|dhari|lines?)\s*(seedha|seedhi|sidha|sidhi|seedhe|lock|fix|same|ek taraf)/u;
const LAST = /(pichla|pichhla|pichhle|pichle|last|aakhri|akhri|पिछला)\s*(wala|vala|part|piece|line)?\s*(hata|hatao|hata do|mita|mitao|cancel|delete|remove|हटा)/u;
const REMOVE = /\s(hata|hatao|hatado|mita|mitao|delete|remove|nikal|nikalo|हटा|हटाओ)(\s|$)/u;
const NEW_JOB = /(naya|nayi|new|नया)\s*(kaam|kam|job|order|काम)/u;
const EDGE = /(edge\s*band(ing)?|patti|beading|पट्टी)/u;
const NO = /(nahi|nahin|mat|no|not|band|हटा|नहीं)/u;

const titleCase = (s) => s.replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

function labelFrom(tokens) {
  const words = tokens.filter(t => !FILLER.has(t) && !/^\d/.test(t) && !unitOf(t) && !SEP.has(t) && !QTY_WORDS.test(t));
  return words.length ? titleCase(words.slice(0, 4).join(' ')) : null;
}

// "12 piece", "qty 2", "do piece", or a trailing bare number after a dimension
function readQty(tokens, i) {
  if (QTY_WORDS.test(tokens[i] ?? '')) { const n = readNumber(tokens, i + 1); if (n) return { qty: n.value, next: n.next }; }
  const n = readNumber(tokens, i);
  if (!n) return null;
  // "do" right before a verb is "give/do", not 2 ("hata do", "kar do")
  if (unitOf(tokens[n.next] ?? '')) return null;               // that's the next length, not a quantity
  if (SEP.has(tokens[n.next] ?? '')) return null;
  const next = QTY_WORDS.test(tokens[n.next] ?? '') ? n.next + 1 : n.next;
  return { qty: n.value, next };
}

export function parseUtterance(text, { lastLabel = null } = {}) {
  const t = normalize(text);
  if (!t) return { intent: 'unclear', question: 'empty', actions: [] };
  const actions = [];
  const notes = [];

  if (NEW_JOB.test(t)) {
    const m = t.match(/(?:ke liye|ka|ki|ke|for)\s+(?:naya|nayi|new)|(?:naya|nayi|new)\s+(?:kaam|kam|job|order)\s+(.+)$/u);
    const before = t.split(NEW_JOB)[0].replace(/\s(ke liye|ka|ki|ke|for)\s*$/u, '').trim();
    const customer = (before || (m && m[1]) || '').replace(/[,]/g, '').trim();
    return { intent: 'actions', actions: [{ type: 'new_job', customer: customer ? titleCase(customer) : null }] };
  }
  if (LAST.test(t)) return { intent: 'actions', actions: [{ type: 'remove_last' }] };

  const tokens = t.split(' ');

  // ----- settings sentences: sheet size, ply thickness, kerf, rates, edge banding -----
  if (/(sheet|board|ply|plywood|शीट|प्लाई)/u.test(t) && !/(shelf|darwaza|door|panel|top|drawer|shutter|side)/u.test(t)) {
    const thick = t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:ka\s*|ki\s*)?(?:ply|plywood|board|sheet|प्लाई)/u) || t.match(/(?:ply|plywood|board)\s*(\d+(?:\.\d+)?)\s*mm/u);
    if (thick) actions.push({ type: 'set_thickness', mm: Number(thick[1]) });
    const size = t.match(/(\d+)\s*by\s*(\d+)\s*(?:ft|foot|feet|ka)?\s*(?:sheet|board|ply)|(?:sheet|board)\s*(?:size\s*)?(\d+)\s*by\s*(\d+)/u);
    if (size) {
      const a = Number(size[1] ?? size[3]), b = Number(size[2] ?? size[4]);
      const toMm = (v) => (v <= 12 ? Math.round(v * 304.8 / 10) * 10 + (v === 8 ? 0 : 0) : v);
      // trade sizes: 8x4 ft is sold as 2440 × 1220 mm
      const trade = { '8x4': [2440, 1220], '7x4': [2135, 1220], '6x4': [1830, 1220], '6x3': [1830, 915], '7x3': [2135, 915] }[`${Math.max(a, b)}x${Math.min(a, b)}`];
      const [L, W] = trade ?? [toMm(Math.max(a, b)), toMm(Math.min(a, b))];
      actions.push({ type: 'set_sheet', length_mm: L, width_mm: W });
    }
  }
  const kerf = t.match(/(?:kerf|blade|aari|katai|cut)\s*(?:ki\s*)?(?:motai\s*)?(\d+(?:\.\d+)?)\s*mm|(\d+(?:\.\d+)?)\s*mm\s*(?:kerf|blade)/u);
  if (kerf) actions.push({ type: 'set_kerf', mm: Number(kerf[1] ?? kerf[2]) });
  else if (/(kerf|blade|aari)/u.test(t)) {
    const i = tokens.findIndex(x => /^(kerf|blade|aari)$/.test(x));
    const n = readNumber(tokens, i + 1);
    if (n) actions.push({ type: 'set_kerf', mm: n.value });
  }
  if (/(rate|daam|dam|price|bhav|keemat|रेट|दाम)/u.test(t)) {
    const i = tokens.findIndex(x => /^(rate|daam|dam|price|bhav|keemat|रेट|दाम)$/u.test(x));
    let n = null;
    for (let k = i + 1; k < tokens.length && !n; k++) n = readNumber(tokens, k);
    if (n && n.value > 0) actions.push({ type: /(patti|edge|beading)/u.test(t) ? 'set_band_rate' : 'set_rate', rupees: n.value });
  }
  if (EDGE.test(t) && !/(rate|daam|price)/u.test(t)) actions.push({ type: 'edge_band', on: !NO.test(t.replace(EDGE, '')) });
  if (actions.length) return { intent: 'actions', actions };

  // ----- quantity change: "shelf ko paanch se aath kar do", "shelf aath piece kar do" -----
  const qtyChange = t.match(/^(.*?)\s(?:ko\s)?(?:(\S+(?:\s\S+)?)\s(?:se|से)\s)?(\S+(?:\s\S+)?)\s(?:piece\s|pcs\s|nag\s)?(?:kar|karo|kardo|कर)(\s|$)/u);
  if (qtyChange && !/by/.test(t)) {
    const target = qtyChange[1].replace(/\s(ko|ka|ki|ke)$/u, '').trim();
    const nt = qtyChange[3].split(' ');
    const n = readNumber(nt, 0);
    if (n && target) return { intent: 'actions', actions: [{ type: 'set_qty', label: titleCase(target), qty: n.value }] };
  }
  // ----- remove by label: "headboard hata do" -----
  if (REMOVE.test(` ${t} `)) {
    const label = t.split(REMOVE)[0].replace(/\s(ko|ka|ki|wala|wali)$/u, '').trim();
    if (label) return { intent: 'actions', actions: [{ type: 'remove_label', label: titleCase(label) }] };
    return { intent: 'unclear', question: 'which_part', actions: [] };
  }

  // ----- parts: [label] LENGTH by LENGTH [qty] [, …] -----
  const parts = [];
  let i = 0, labelStart = 0;
  while (i < tokens.length) {
    const a = readLength(tokens, i);
    // "saade teen foot lambai derh foot chaudai": the role words act as the separator
    const roleSep = a && /^(lambai|lamba|lambi|length|लंबाई)$/u.test(tokens[a.next] ?? '');
    if (!a || !(SEP.has(tokens[a.next] ?? '') || roleSep)) { i++; continue; }
    const b = readLength(tokens, a.next + 1);
    if (!b) { i++; continue; }
    if (/^(chaudai|chauda|chaudi|width|चौड़ाई)$/u.test(tokens[b.next] ?? '')) b.next++;
    // "do by ek foot": the unit-less side borrows the other side's unit
    const ra = a.unitless ? resolveUnitless(a.value, b.unit) : { mm: a.mm, assumed: null };
    const rb = b.unitless ? resolveUnitless(b.value, a.unit) : { mm: b.mm, assumed: null };
    let j = b.next;
    let k = j; while (tokens[k] === ',') k++;          // "…, do piece"
    const q = readQty(tokens, k);
    let qty = 1;
    if (q) { qty = q.qty; j = q.next; }
    while (tokens[j] === ',') j++;
    const label = labelFrom(tokens.slice(labelStart, i)) ?? lastLabel ?? null;
    const grain = GRAIN.test(tokens.slice(j, j + 5).join(' ').replace(/ , /g, ' ')) || GRAIN.test(tokens.slice(labelStart, i).join(' '));
    const issues = [];
    if (ra.mm == null || rb.mm == null) issues.push('unit');                   // "36 by 24" → inch or mm?
    else if (ra.assumed === 'ft' && rb.assumed === 'ft') issues.push('assumed_feet');   // say it back, she confirms
    if (!Number.isInteger(qty) || qty < 1 || qty > 200) issues.push('qty');
    parts.push({
      label, length_mm: ra.mm == null ? null : Math.round(ra.mm), width_mm: rb.mm == null ? null : Math.round(rb.mm),
      qty: Number.isInteger(qty) ? qty : null, grain_lock: grain, issues,
      heard: tokens.slice(labelStart, j).join(' '), raw: { a: a.unitless ? a.value : null, b: b.unitless ? b.value : null },
    });
    i = j; labelStart = j;
    { const m = tokens.slice(j, j + 5).join(' ').match(GRAIN); if (m && tokens.slice(j).join(' ').startsWith(m[0])) { i += m[0].split(' ').length; labelStart = i; } }
  }
  if (parts.length) return { intent: 'actions', actions: [{ type: 'add_parts', parts }], notes };

  // a lone size with no "by": ask for the other side instead of guessing
  if (tokens.some((tk, k) => readLength(tokens, k) && unitOf(tokens[readLength(tokens, k).next - 1] ?? ''))) return { intent: 'unclear', question: 'second_side', actions: [] };
  return { intent: 'unclear', question: 'not_understood', actions: [] };
}

export { MM };
