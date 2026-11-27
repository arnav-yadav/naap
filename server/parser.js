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
const REMOVE = /\s(hata|hatao|hatado|mita|mitao|delete|remove|हटा|हटाओ)(\s|$)/u;
const NEW_JOB = /(naya|nayi|new|नया)\s*(kaam|kam|job|order|काम)/u;
const EDGE = /(?:^|\s)(edge\s*band(ing)?|patti|beading|पट्टी)(?=\s|$)/u;
const NO = /(?:^|\s)(nahi|nahin|mat|no|not|band|hata|hatao|nikal|nikalo|remove|हटा|हटाओ|नहीं)(?=\s|$)/u;
const ROLE = /(?:^|\s)(lambai|chaudai|size|naap|length|width|लंबाई|चौड़ाई)(?=\s|$)/u;

const titleCase = (s) => s.replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

function labelFrom(tokens) {
  const words = tokens.filter(t => !FILLER.has(t) && !/^\d/.test(t) && !unitOf(t) && !SEP.has(t) && !QTY_WORDS.test(t));
  return words.length ? titleCase(words.slice(0, 4).join(' ')) : null;
}

// "12 piece", "qty 2", "do piece", or a trailing bare number after a dimension
function readQty(tokens, i) {
  if (QTY_WORDS.test(tokens[i] ?? '')) { const n = readNumber(tokens, i + 1); if (n) return { qty: n.value, next: n.next, word: true }; }
  const n = readNumber(tokens, i);
  if (!n) return null;
  // "do" right before a verb is "give/do", not 2 ("hata do", "kar do")
  if (unitOf(tokens[n.next] ?? '')) return null;               // that's the next length, not a quantity
  if (SEP.has(tokens[n.next] ?? '')) return null;
  // "…, 2 side panel 6 foot by 2 foot": a number followed by a label word is the NEXT part's count
  const after = tokens[n.next] ?? '';
  const laterPart = tokens.slice(n.next).some(x => SEP.has(x));
  if (laterPart && after && after !== ',' && !QTY_WORDS.test(after) && !FILLER.has(after) && !readNumber(tokens, n.next) && /\p{L}/u.test(after) && !/^(grain|reshe|resha|dhaari|dhari)$/u.test(after)) return null;
  const word = QTY_WORDS.test(tokens[n.next] ?? '');
  return { qty: n.value, next: word ? n.next + 1 : n.next, word };
}

export function parseUtterance(text, { lastLabel = null } = {}) {
  const t = normalize(text);
  if (!t) return { intent: 'unclear', question: 'empty', actions: [] };
  const tokens = t.split(' ');

  if (NEW_JOB.test(t)) {
    const before = t.split(NEW_JOB)[0].replace(/\s(ke liye|ka|ki|ke|for)\s*$/u, '').trim();
    const after = (t.match(/(?:naya|nayi|new|नया)\s*(?:kaam|kam|job|order|काम)\s+(.+)$/u)?.[1] ?? '').replace(/^(ke liye|for)\s+/u, '');
    const customer = (before || after || '').replace(/[,]/g, '').trim();
    return { intent: 'actions', actions: [{ type: 'new_job', customer: customer ? titleCase(customer) : null }] };
  }
  if (LAST.test(t)) return { intent: 'actions', actions: [{ type: 'remove_last' }] };

  // ----- parts first: any "LENGTH by LENGTH" makes this a parts sentence (settings words inside it are labels) -----
  const parts = readParts(tokens, lastLabel);
  if (parts.length) return { intent: 'actions', actions: [{ type: 'add_parts', parts }] };

  // ----- settings sentences: sheet size, ply thickness, kerf, rates, edge banding -----
  const actions = [];
  if (/(?:^|\s)(sheet|board|ply|plywood|शीट|प्लाई)(?=\s|$)/u.test(t)) {
    const thick = t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:ka\s*|ki\s*)?(?:ply|plywood|board|sheet|प्लाई)/u) || t.match(/(?:ply|plywood|board)\s*(\d+(?:\.\d+)?)\s*mm/u);
    if (thick) actions.push({ type: 'set_thickness', mm: Number(thick[1]) });
    const size = t.match(/(\d+)\s*by\s*(\d+)\s*(?:ft|foot|feet|ka)?\s*(?:sheet|board|ply)|(?:sheet|board)\s*(?:size\s*)?(\d+)\s*by\s*(\d+)/u);
    if (size) {
      const a = Number(size[1] ?? size[3]), b = Number(size[2] ?? size[4]);
      const toMm = (v) => (v <= 12 ? Math.round(v * 304.8) : v);
      // trade sizes: 8x4 ft is sold as 2440 × 1220 mm
      const trade = { '8x4': [2440, 1220], '7x4': [2135, 1220], '6x4': [1830, 1220], '6x3': [1830, 915], '7x3': [2135, 915] }[`${Math.max(a, b)}x${Math.min(a, b)}`];
      const [L, W] = trade ?? [toMm(Math.max(a, b)), toMm(Math.min(a, b))];
      actions.push({ type: 'set_sheet', length_mm: L, width_mm: W });
    }
  }
  const kerfWord = tokens.findIndex(x => /^(kerf|blade|aari|आरी)$/u.test(x));   // whole words only ("almaari" is not "aari")
  if (kerfWord >= 0) {
    const n = readNumber(tokens, kerfWord + 1) ?? readNumber(tokens, kerfWord + 3);
    if (n) actions.push({ type: 'set_kerf', mm: n.value });
  } else {
    const m = t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:kerf|blade)(?=\s|$)/u);
    if (m) actions.push({ type: 'set_kerf', mm: Number(m[1]) });
  }
  // rates: each rate word takes the next number; it's the patti rate if "patti/edge" is said just before it
  tokens.forEach((x, k) => {
    if (!/^(rate|daam|dam|price|bhav|keemat|रेट|दाम)$/u.test(x)) return;
    let n = null;
    for (let j = k + 1; j < Math.min(tokens.length, k + 5) && !n; j++) if (!/^(rate|daam|price|patti|edge|sheet)$/u.test(tokens[j])) n = readNumber(tokens, j);
    if (!n || n.value <= 0) return;
    const near = tokens.slice(Math.max(0, k - 3), k).join(' ');
    actions.push({ type: /(patti|edge|banding|beading|पट्टी)/u.test(near) ? 'set_band_rate' : 'set_rate', rupees: n.value });
  });
  if (EDGE.test(t) && !actions.some(a => a.type === 'set_band_rate')) actions.push({ type: 'edge_band', on: !NO.test(t.replace(EDGE, ' ')) });
  if (actions.length) return { intent: 'actions', actions };

  // ----- quantity change: "shelf ko paanch se aath kar do", "shelf aath piece kar do" (never with a size or unit) -----
  const qtyChange = t.match(/^(.*?)\s(?:ko\s)?(?:(\S+(?:\s\S+)?)\s(?:se|से)\s)?(\S+(?:\s\S+)?)\s(?:piece\s|pcs\s|nag\s)?(?:kar|karo|kardo|कर)(\s|$)/u);
  if (qtyChange && !tokens.some(x => unitOf(x) || SEP.has(x)) && !ROLE.test(` ${t} `)) {
    const target = qtyChange[1].replace(/\s(ko|ka|ki|ke)$/u, '').trim();
    const nt = qtyChange[3].split(' ');
    const n = readNumber(nt, 0);
    if (n && target && n.next >= nt.length - (QTY_WORDS.test(nt[nt.length - 1]) ? 1 : 0)) return { intent: 'actions', actions: [{ type: 'set_qty', label: titleCase(target), qty: n.value }] };
  }
  // ----- remove by label: "headboard hata do" -----
  if (REMOVE.test(` ${t} `)) {
    const label = t.split(REMOVE)[0].replace(/\s(ko|ka|ki|wala|wali)$/u, '').trim();
    if (label) return { intent: 'actions', actions: [{ type: 'remove_label', label: titleCase(label) }] };
    return { intent: 'unclear', question: 'which_part', actions: [] };
  }

  // a lone size with no "by": ask for the other side instead of guessing
  if (tokens.some((tk, k) => readLength(tokens, k) && unitOf(tokens[readLength(tokens, k).next - 1] ?? ''))) return { intent: 'unclear', question: 'second_side', actions: [] };
  return { intent: 'unclear', question: 'not_understood', actions: [] };
}

// [count] [label] LENGTH by LENGTH [qty] [grain …] [, …]
function readParts(tokens, lastLabel) {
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
    if (/^(sheet|board|ply|plywood|शीट|प्लाई)$/u.test(tokens[b.next] ?? '')) { i = b.next + 1; labelStart = i; continue; }   // "8 by 4 sheet" is the sheet size
    const ra = a.unitless ? resolveUnitless(a.value, b.unit) : { mm: a.mm, assumed: null };
    const rb = b.unitless ? resolveUnitless(b.value, a.unit) : { mm: b.mm, assumed: null };
    let j = b.next;
    let k = j; while (tokens[k] === ',') k++;          // "…, do piece"
    const q = readQty(tokens, k);
    // a count said before the label: "4 shelf 2 foot by 1 foot", "chaar shelf …"
    const labelTokens = tokens.slice(labelStart, i);
    const lead = readNumber(labelTokens, 0);
    const leadQty = lead && lead.next < labelTokens.length && /\p{L}/u.test(labelTokens[lead.next]) && !FILLER.has(labelTokens[lead.next]) && !unitOf(labelTokens[lead.next]) ? lead : null;
    let qty = 1;
    if (q) { qty = q.qty; j = q.next; } else if (leadQty) qty = leadQty.value;
    // "2 foot by 1 foot 6": the 6 was read as 6 pieces; offer "6 inch tha" on the card
    const maybeInch = q && !q.word && b.unit === 'ft' && !b.assumedInch && q.qty > 0 && q.qty < 12 ? q.qty : null;
    while (tokens[j] === ',') j++;
    // label before the size, else words said right after it ("6 foot by 2 foot almaari side")
    let trailing = null;
    if (!labelFrom(leadQty ? labelTokens.slice(leadQty.next) : labelTokens)) {
      let e = j; while (e < tokens.length && !readNumber(tokens, e) && !GRAIN.test(tokens.slice(e, e + 2).join(' ')) && tokens[e] !== ',') e++;
      trailing = labelFrom(tokens.slice(j, e)); if (trailing) j = e;
    }
    const label = labelFrom(leadQty ? labelTokens.slice(leadQty.next) : labelTokens) ?? trailing ?? lastLabel ?? null;
    // grain: "grain seedha" right after the part (or in its label), but not "grain lock nahi"
    const after = tokens.slice(j, j + 6).join(' ').replace(/ , /g, ' ');
    const gm = after.match(GRAIN);
    const grain = (Boolean(gm) && !NO.test(after.slice(gm.index, gm.index + gm[0].length + 8))) || GRAIN.test(labelTokens.join(' '));
    const issues = [];
    if (ra.mm == null || rb.mm == null) issues.push('unit');                         // "36 by 24" → inch or cm?
    else if (!a.unitless && b.unitless) issues.push('unit');                         // "1 foot by 8": 8 foot or 8 inch? ask ("do by ek foot" is fine)
    else if (ra.assumed === 'ft' && rb.assumed === 'ft') issues.push('assumed_feet');
    if (a.assumedInch || b.assumedInch) issues.push('assumed_inch');                 // "1 foot 10" read as 1' 10"
    if (!Number.isInteger(qty) || qty < 1 || qty > 200) issues.push('qty');
    // the unit-less side keeps its spoken number so the unit buttons can convert just that side
    parts.push({
      label, length_mm: ra.mm == null ? null : Math.round(ra.mm), width_mm: rb.mm == null ? null : Math.round(rb.mm),
      qty: Number.isInteger(qty) ? qty : null, grain_lock: grain, issues, ...(maybeInch ? { maybe_inch: maybeInch } : {}),
      heard: tokens.slice(labelStart, j).join(' '), raw: { a: a.unitless ? a.value : null, b: b.unitless ? b.value : null },
    });
    i = j; labelStart = j;
    if (gm && after.startsWith(gm[0])) { const skip = gm[0].split(' ').length; i += skip; labelStart = i; }
  }
  return parts;
}

export { MM };
