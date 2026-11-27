// One spoken sentence → a proposal of actions. Deterministic; an LLM is never needed for this grammar.
// Actions: add_parts, remove_last, remove_label, set_qty, set_sheet, set_thickness, set_kerf, set_rate, set_band_rate,
//          edge_band, new_job. Anything unclear becomes a question instead of a guess.
import { normalize, readNumber, readLength, resolveUnitless, unitOf, MM } from './speech.js';

const SEP = new Set(['by', 'bai', 'baai', 'bye', 'buy', 'pai', 'vy', 'baay', 'into', 'cross', 'guna', 'gunaa', 'बाय', 'बाई', 'गुणा', 'x']);
const QTY_WORDS = /^(piece|pieces|pc|pcs|peace|nag|nos|no|qty|quantity|pis|पीस|नग)$/u;
const FILLER = new Set(['i', 'need', 'needs', 'want', 'make', 'cut', 'banana', 'chahiye', 'mujhe', 'humein', 'ka', 'ki', 'ke', 'ko', 'ek', 'ye', 'yeh', 'woh', 'wala', 'wali', 'wale', 'chahiye', 'banana', 'banao', 'bana', 'do', 'de',
  'dena', 'and', 'aur', 'phir', 'fir', 'then', 'also', 'hai', 'hain', 'the', 'a', 'of', 'for', 'liye', 'lambai', 'chaudai', 'chauda', 'lamba',
  'height', 'width', 'length', 'size', 'naap', ',', 'please', 'bhai', 'ji', 'और', 'का', 'की', 'के', 'को', 'चाहिए', 'वाला']);
const GRAIN = /(grain|reshe|resha|dhaari|dhari|lines?)\s*(seedha|seedhi|sidha|sidhi|seedhe|lock|fix|same|ek taraf|ghumana mat|mat ghumana|ka dhyan|dhyan|wala|wali)/u;
const JOINERS = new Set(['aur', 'phir', 'fir', 'and', 'then', ',', 'और', 'फिर']);
// words that mean she's correcting herself or adding something we can't place → ask, never guess
const UNSURE = /^(nahi|nahin|sorry|matlab|galat|wait|ruko|arre|nai|no|नहीं|गलत)$/u;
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
const GROUP = { darjan: 12, dozen: 12, 'दर्जन': 12, pair: 2, jodi: 2, jori: 2, joda: 2, 'जोड़ी': 2, 'जोड़ा': 2 };
function readQty(tokens, i) {
  // "ek darjan" = 12, "do jodi" = 4, "pair" = 2
  if (GROUP[tokens[i]]) return { qty: GROUP[tokens[i]], next: i + 1, word: true };
  { const n = readNumber(tokens, i); if (n && GROUP[tokens[n.next]]) return { qty: n.value * GROUP[tokens[n.next]], next: n.next + 1, word: true }; }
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
    // customer = words before "naya kaam"; anything after is parsed as parts for the new job
    const [beforeText, ...rest] = t.split(/(?:naya|nayi|new|नया)\s*(?:kaam|kam|job|order|काम)/u);
    const customer = beforeText.replace(/\s(ke liye|ka|ki|ke|for)\s*$/u, '').replace(/[,]/g, '').trim();
    const remainder = rest.join(' ').replace(/^\s*(shuru|start)?\s*(karo|kar do|kijiye)?\s*,?\s*/u, '').trim();
    const actions = [{ type: 'new_job', customer: customer ? titleCase(customer) : null }];
    if (remainder && !customer && !readParts(remainder.split(' ')).parts.length && !/\d/.test(remainder)) {
      actions[0].customer = titleCase(remainder.replace(/^(ke liye|for)\s+/u, '').replace(/[,]/g, '').trim());   // "naya kaam Verma ji"
    } else if (remainder) {
      const more = parseUtterance(remainder);
      if (more.intent !== 'actions') return { intent: 'unclear', question: 'not_understood', actions: [] };
      actions.push(...more.actions.filter(a => a.type !== 'new_job'));
    }
    return { intent: 'actions', actions };
  }

  // ----- parts first: any "LENGTH by LENGTH" makes this a parts sentence (settings words inside it are labels) -----
  const { parts, rest } = readParts(tokens, lastLabel);
  if (parts.length) {
    // "X ki jagah Y", "size badal ke …": an edit, not a new part → ask
    if (/(?:^|\s)(jagah|badal|badlo|badle|change|instead|bajaye|replace|ki bajay)(?=\s|$)/u.test(t)) return { intent: 'unclear', question: 'edit_or_add', actions: [] };
    // a remove command next to a size ("shelf 2 foot by 1 foot hata do"): add or remove? ask
    if (LAST.test(t) || REMOVE.test(` ${t} `)) return { intent: 'unclear', question: 'add_or_remove', actions: [] };
    const actions = [{ type: 'add_parts', parts }];
    // settings said in the same breath ("… 4 piece, 8 by 4 sheet", "… aur patti lagao") are kept, not dropped
    if (rest.trim()) { const extra = settingsActions(rest.trim(), rest.trim().split(' ')); actions.push(...extra); }
    return { intent: 'actions', actions };
  }
  if (LAST.test(t)) return { intent: 'actions', actions: [{ type: 'remove_last' }] };

  const actions = settingsActions(t, tokens);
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

function settingsActions(t, tokens) {
  // ----- settings sentences: sheet size, ply thickness, kerf, rates, edge banding -----
  const actions = [];
  if (/(?:^|\s)(sheet|board|ply|plywood|शीट|प्लाई)(?=\s|$)/u.test(t)) {
    const thick = t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:ka\s*|ki\s*)?(?:ply|plywood|board|sheet|प्लाई)/u) || t.match(/(?:ply|plywood|board|sheet)\s*(\d+(?:\.\d+)?)\s*mm/u);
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
  const before = t.match(/(\d+(?:\.\d+)?)\s*mm\s*(?:ka\s*)?(?:kerf|blade)(?=\s|$)/u);
  if (before) actions.push({ type: 'set_kerf', mm: Number(before[1]) });
  else if (kerfWord >= 0) {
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
  { const m = t.match(/(\d+(?:\.\d+)?)\s*(?:rupaye|rupay|rupees|rs)(?=\s|$)/u); if (m && EDGE.test(t) && !actions.some(a => a.type === 'set_band_rate')) actions.push({ type: 'set_band_rate', rupees: Number(m[1]) }); }
  if (EDGE.test(t) && !actions.some(a => a.type === 'set_band_rate')) actions.push({ type: 'edge_band', on: !NO.test(t.replace(EDGE, ' ')) });
  return actions;
}

// [count] [label] LENGTH by LENGTH [qty] [label] [grain …] [, …]
// Every token must be accounted for. A number or correction word we couldn't place marks the nearest part
// 'unclear' (blocking), so the app asks instead of silently saving half of what was said.
function readParts(tokens, lastLabel) {
  const parts = [];
  const skipped = [];   // sheet-size phrases inside a parts sentence: handed back as settings
  const hasNumber = (list) => list.some((x, k) => readNumber(list, k) && !/^(ek|do|de)$/u.test(x));
  let i = 0, labelStart = 0;
  while (i < tokens.length) {
    const a = readLength(tokens, i);
    const roleSep = a && /^(lambai|lamba|lambi|length|लंबाई)$/u.test(tokens[a.next] ?? '');
    if (!a || !(SEP.has(tokens[a.next] ?? '') || roleSep)) { i++; continue; }
    const b = readLength(tokens, a.next + 1);
    if (!b) { i++; continue; }
    if (/^(chaudai|chauda|chaudi|width|चौड़ाई)$/u.test(tokens[b.next] ?? '')) b.next++;
    // the sheet's own size, not a part: "8 by 4 sheet", "sheet 8 by 4", "8x4 ka sheet"
    const labelTokens = tokens.slice(labelStart, i).filter((x, k, arr) => !(k === 0 && JOINERS.has(x)) && x !== ',');
    while (labelTokens.length && JOINERS.has(labelTokens[0])) labelTokens.shift();
    const sheetAfter = /^(sheet|board|ply|plywood|शीट|प्लाई)$/u.test(tokens[b.next] ?? '') || (tokens[b.next] === 'ka' && /^(sheet|board|शीट)$/u.test(tokens[b.next + 1] ?? ''));
    const sheetBefore = labelTokens.length && labelTokens.every(x => /^(sheet|board|ply|plywood|ka|ki|size|शीट)$/u.test(x)) && labelTokens.some(x => /^(sheet|board|शीट)$/u.test(x));
    if (sheetAfter || sheetBefore) { const end = b.next + (sheetAfter ? (tokens[b.next] === 'ka' ? 2 : 1) : 0); skipped.push(tokens.slice(sheetBefore ? labelStart : i, end).join(' ') + (sheetBefore ? '' : '')); if (sheetBefore && !/sheet|board/.test(skipped.at(-1))) skipped[skipped.length - 1] += ' sheet'; if (!sheetAfter) skipped[skipped.length - 1] = `${tokens.slice(i, end).join(' ')} sheet`; i = end; labelStart = i; continue; }

    const ra = a.unitless ? resolveUnitless(a.value, b.unit) : { mm: a.mm, assumed: null };
    const rb = b.unitless ? resolveUnitless(b.value, a.unit) : { mm: b.mm, assumed: null };
    let j = b.next;
    let k = j; while (tokens[k] === ',') k++;
    // "… ke 2 piece", "… bas ek", "… total 4": skip a little filler before the count
    { let f = k; while (/^(ke|ka|ki|bas|total|sirf|kul|qty)$/u.test(tokens[f] ?? '') && f < k + 2) f++; if (f > k && readQty(tokens, f)) k = f; }
    let q = readQty(tokens, k);
    // "2100 x 560 x 2": a third "by" followed by a plain count and nothing more is the quantity
    if (!q && SEP.has(tokens[k] ?? '')) { const n = readNumber(tokens, k + 1); const nx = n && tokens[n.next]; if (n && Number.isInteger(n.value) && n.value <= 200 && !unitOf(nx ?? '') && (!nx || nx === ',' || QTY_WORDS.test(nx) || JOINERS.has(nx))) q = { qty: n.value, next: QTY_WORDS.test(nx ?? '') ? n.next + 1 : n.next, word: true }; }
    // count said before the label: "4 shelf …", "aur chaar shelf …"
    let lead = readNumber(labelTokens, 0);
    let leadQty = lead && lead.next < labelTokens.length && /\p{L}/u.test(labelTokens[lead.next]) && !FILLER.has(labelTokens[lead.next]) && !unitOf(labelTokens[lead.next]) ? lead : null;
    // a single count inside the label: "shelf ke 4 piece …", "kitchen ke liye 4 shutter …", "I need 4 shelves …"
    let midIdx = -1;
    if (!leadQty) {
      const nums = labelTokens.map((x, k2) => (readNumber(labelTokens, k2) && !/^(ek|do|de)$/u.test(x) || /^\d+$/.test(x) ? k2 : -1)).filter(k2 => k2 >= 0);
      if (nums.length === 1) {
        const n = readNumber(labelTokens, nums[0]); const nx = labelTokens[n.next] ?? '';
        if (n && Number.isInteger(n.value) && n.value >= 1 && n.value <= 200 && (QTY_WORDS.test(nx) || (/\p{L}/u.test(nx) && !unitOf(nx) && !FILLER.has(nx)))) { midIdx = nums[0]; leadQty = { value: n.value, next: n.next, mid: true }; }
      }
    }
    const issues = [];
    if (q) j = q.next;
    while (tokens[j] === ',') j++;
    // label words: before the size, else right after it ("2 foot by 1 foot shelf 4")
    const labelWords = leadQty ? (leadQty.mid ? [...labelTokens.slice(0, midIdx), ...labelTokens.slice(leadQty.next)] : labelTokens.slice(leadQty.next)) : labelTokens;
    let label = labelFrom(labelWords), trailingEnd = j;
    if (!label) {
      let e = j; while (e < tokens.length && !readNumber(tokens, e) && !GRAIN.test(tokens.slice(e, e + 3).join(' ')) && tokens[e] !== ',' && !UNSURE.test(tokens[e]) && !JOINERS.has(tokens[e])) e++;
      const tl = labelFrom(tokens.slice(j, e));
      if (tl && !readLength(tokens, e)?.next) { label = tl; trailingEnd = e; }
      else if (tl && !SEP.has(tokens[readLength(tokens, e)?.next] ?? '')) { label = tl; trailingEnd = e; }
    }
    j = trailingEnd;
    // grain right after ("grain seedha"), not negated ("grain lock nahi")
    const after = tokens.slice(j, j + 6).join(' ').replace(/ , /g, ' ');
    const gm = after.match(GRAIN);
    const grainNegated = gm && !/(ghumana mat|mat ghumana)/u.test(gm[0]) && NO.test(after.slice(gm.index + gm[0].length, gm.index + gm[0].length + 8));
    const grain = (Boolean(gm) && !grainNegated) || GRAIN.test(labelTokens.join(' '));
    if (gm && after.startsWith(gm[0])) { j += gm[0].split(' ').length; if (NO.test(` ${tokens[j] ?? ''} `)) j++; }
    while (tokens[j] === ',') j++;
    // a quantity after the trailing label or the grain words ("… shelf 4", "… grain seedha do piece")
    if (!q) { const q2 = readQty(tokens, j); if (q2) { q = q2; j = q2.next; } }
    while (tokens[j] === ',') j++;
    let qty = 1;
    // "ek bahut lamba shelf … 3 piece": a leading "ek" is the article "a", not a count
    if (q && leadQty && leadQty.value === 1 && /^(ek|a|an|one|एक)$/u.test(labelTokens[0] ?? '')) leadQty = null;
    if (q && leadQty && q.qty !== leadQty.value) issues.push('qty');                     // "4 shelf … 2": which count?
    if (q) qty = q.qty; else if (leadQty) qty = leadQty.value;
    // numbers left inside the label ("twenty shelf …" misheard, "2 foot 6 aur aadha …") → ask
    if (hasNumber(labelWords)) issues.push('unclear');
    const maybeInch = q && !q.word && b.unit === 'ft' && !b.assumedInch && q.qty > 0 && q.qty < 12 ? q.qty : null;

    if (ra.mm == null || rb.mm == null) issues.push('unit');
    else if (!a.unitless && b.unitless) issues.push('unit');
    else if (ra.assumed === 'ft' && rb.assumed === 'ft') issues.push('unit');          // "shelf 2 by 1": no unit at all → ask
    if (a.assumedInch || b.assumedInch) issues.push('assumed_inch');
    if (!Number.isInteger(qty) || qty < 1 || qty > 200) issues.push('qty');
    parts.push({
      label: label ?? lastLabel ?? null, length_mm: ra.mm == null ? null : Math.round(ra.mm), width_mm: rb.mm == null ? null : Math.round(rb.mm),
      qty: Number.isInteger(qty) ? qty : null, grain_lock: grain, issues: [...new Set(issues)], ...(maybeInch ? { maybe_inch: maybeInch } : {}),
      heard: tokens.slice(labelStart, j).join(' '), raw: { a: a.unitless ? a.value : null, b: b.unitless ? b.value : null },
    });
    // anything right after this part that isn't a joiner or the next part's label/size: a correction or extra number → ask
    let e = j; while (JOINERS.has(tokens[e])) e++;
    if (e < tokens.length && (UNSURE.test(tokens[e]) || SEP.has(tokens[e]) || (readNumber(tokens, e) && !nextPartStarts(tokens, e)))) parts[parts.length - 1].issues.push('unclear');
    i = j; labelStart = j;
  }
  // words after the last part that we used for nothing (other than settings, returned as `rest`)
  const last = parts[parts.length - 1];
  const restTokens = last ? tokens.slice(labelStart) : [];
  if (last && restTokens.some(x => UNSURE.test(x)) && !last.issues.includes('unclear')) last.issues.push('unclear');
  // a number, digit or quantity word left over that isn't a setting ("… dono taraf 2", "… for piece") → ask
  if (last && !last.issues.includes('unclear') && restTokens.some((x, k) => readNumber(restTokens, k) || /\d/.test(x) || QTY_WORDS.test(x)) && !settingsActions(restTokens.join(' '), restTokens).length) last.issues.push('unclear');
  return { parts, rest: [...skipped, restTokens.join(' ')].filter(Boolean).join(' , ') };
}

// does a part start at e? ("4 shelf 2 foot by …", "shelf 2 foot by …")
function nextPartStarts(tokens, e) {
  for (let k = e; k < Math.min(tokens.length, e + 7); k++) {
    const a = readLength(tokens, k);
    if (a && (SEP.has(tokens[a.next] ?? '') || /^(lambai|lamba)$/u.test(tokens[a.next] ?? ''))) return true;
  }
  return false;
}

export { MM };
