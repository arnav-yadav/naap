// Spoken Hindi / Hinglish / English measurements → millimetres. Deterministic, no AI.
// Handles: Hindi number words (ek … sau, hazaar), Devanagari words and digits, Hindi fractions
// (sava, sadhe, paune, dedh, dhai, aadha), foot/inch/cm/mm/meter in many spellings, 2'6", "2 ft 6 in".

export const MM = { ft: 304.8, in: 25.4, cm: 10, mm: 1, m: 1000 };
const BY = /^(by|bai|baai|bye|buy|pai|vy|baay|into|cross|guna|gunaa|x|बाय|बाई|गुणा|lambai|lamba|lambi|length|लंबाई)$/u;

const ONES = {
  zero: 0, shunya: 0, ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, che: 6, chhah: 6, chah: 6, six: 6, saat: 7, sat: 7, seven: 7,
  aath: 8, ath: 8, eight: 8, nau: 9, nine: 9, das: 10, dus: 10, ten: 10,
  gyarah: 11, gyara: 11, eleven: 11, barah: 12, bara: 12, baarah: 12, baara: 12, twelve: 12, terah: 13, tera: 13, thirteen: 13,
  chaudah: 14, chauda: 14, fourteen: 14, pandrah: 15, pandra: 15, fifteen: 15, solah: 16, sola: 16, sixteen: 16,
  satrah: 17, satra: 17, seventeen: 17, atharah: 18, athara: 18, attharah: 18, eighteen: 18,
  unnis: 19, unees: 19, nineteen: 19, bees: 20, bis: 20, twenty: 20, ikkis: 21, ikkees: 21, bais: 22, baees: 22,
  teis: 23, chaubis: 24, chaubees: 24, pachis: 25, pachees: 25, chhabbis: 26, chhabbees: 26,
  sattais: 27, sattaees: 27, athais: 28, atthais: 28, untis: 29, unatis: 29, tees: 30, thirty: 30,
  ikattis: 31, battis: 32, tetis: 33, chautis: 34, paintis: 35, chhattis: 36, chhatis: 36, saintis: 37, adtis: 38, artis: 38,
  untalis: 39, chalis: 40, chaalis: 40, forty: 40, iktalis: 41, bayalis: 42, taintalis: 43, chavalis: 44, paintalis: 45,
  chhiyalis: 46, saintalis: 47, artalis: 48, unchas: 49, pachas: 50, pachaas: 50, fifty: 50, saath: 60, sixty: 60,
  sattar: 70, seventy: 70, assi: 80, eighty: 80, nabbe: 90, ninety: 90,
  // Devanagari
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20,
  'बाईस': 22, 'चौबीस': 24, 'पच्चीस': 25, 'तीस': 30, 'छत्तीस': 36, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90,
};
const SCALE = { sau: 100, hundred: 100, 'सौ': 100, hazaar: 1000, hazar: 1000, thousand: 1000, 'हज़ार': 1000, 'हजार': 1000 };
// fractions that come BEFORE a number: "sava do" = 2¼, "sadhe teen" = 3½, "paune teen" = 2¾
const PRE = { sava: 0.25, savaa: 0.25, 'सवा': 0.25, sadhe: 0.5, saade: 0.5, saadhe: 0.5, sade: 0.5, 'साढ़े': 0.5, 'साढे': 0.5, paune: -0.25, pone: -0.25, 'पौने': -0.25 };
// fractions that ARE a number
const WHOLE_FRAC = { dedh: 1.5, derh: 1.5, dedh_: 1.5, 'डेढ़': 1.5, 'डेढ': 1.5, dhai: 2.5, dhaai: 2.5, 'ढाई': 2.5, aadha: 0.5, adha: 0.5, 'आधा': 0.5, half: 0.5 };

const UNIT_WORDS = [
  ['ft', /^(foot|feet|ft|fut|futt|fit|feat|food|फुट|फ़ुट|फीट|फ़ीट|'|’)$/u],
  ['in', /^(inch|inches|in|inc|ench|इंच|"|”)$/u],
  ['cm', /^(cm|cms|centi|centimeter|centimetre|सेंटीमीटर|सेमी)$/u],
  ['mm', /^(mm|millimeter|millimetre|mili|milli|मिमी|एमएम)$/u],
  ['m', /^(m|meter|metre|mtr|मीटर)$/u],
];
export const unitOf = (tok) => UNIT_WORDS.find(([, re]) => re.test(tok))?.[0] ?? null;

export function normalize(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[०-९]/g, d => String('०१२३४५६७८९'.indexOf(d)))
    .replace(/(\d)\s*(?:'|’)\s*(\d+)\s*(?:"|”)/g, '$1 ft $2 in')      // 2'6" → 2 ft 6 in (inch mark required: 6' 2 = 6 ft, qty 2)
    .replace(/(\d)\s*(?:'|’)/g, '$1 ft ').replace(/(\d)\s*(?:"|”)/g, '$1 in ')
    .replace(/(\d)\s*(?:ft|feet|foot)\s*(\d+)\s*(?:in|inch)\b/g, '$1 ft $2 in')   // 2ft6in
    .replace(/(\d)(pcs|pc|pieces|piece|nos|nag)\b/g, '$1 $2')                       // 4pcs
    .replace(/([a-z\u0900-\u097f]\s)x(\d+)(?=\s|$)/gu, '$1qty $2')                   // "6 ft x2" = 2 pieces (glued x, after a word)
    .replace(/(^|\s)(\S+) \2 (piece|pieces|pcs|pc|nag)(?=\s|$)/g, '$1$2 $3')          // "chaar chaar piece" = 4 piece
    .replace(/(\d)(mm|cm|ft|in|m)\b/g, '$1 $2')
    .replace(/(\d)\s*[x×✕*]\s*(\d)/g, '$1 by $2')
    .replace(/\s+[x×✕*]\s+/g, ' by ')
    .replace(/[,;।|]/g, ' , ').replace(/[?!]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Read a number starting at tokens[i]. Returns { value, next } or null.
// "do hazaar paanch sau" = 2500, "sava do" = 2.25, "dhai" = 2.5, "2.5" = 2.5, "chaar sau pachaas" = 450.
export function readNumber(tokens, i) {
  let j = i, pre = 0;
  if (PRE[tokens[j]] !== undefined && j + 1 < tokens.length) { pre = PRE[tokens[j]]; j++; }
  const one = (t) => (/^\d+(?:\.\d+)?$/.test(t) ? Number(t) : ONES[t] ?? WHOLE_FRAC[t]);
  let first = one(tokens[j]);
  if (first === undefined && SCALE[tokens[j]] && !pre) { first = 1; j--; }   // "sau piece" = 100, "hazaar" = 1000
  if (first === undefined) return null;
  let total = 0, cur = first, scaled = false;
  const isWord = (t) => !/^\d/.test(t ?? '');
  // English tens + ones: "twenty four"
  if (isWord(tokens[j]) && first >= 20 && first <= 90 && first % 10 === 0 && isWord(tokens[j + 1]) && ONES[tokens[j + 1]] >= 1 && ONES[tokens[j + 1]] <= 9 && !SCALE[tokens[j + 2]]) { cur += ONES[tokens[j + 1]]; j++; }
  j++;
  // compounds with sau / hazaar ("chaar sau pachaas", "do hazaar paanch sau"). Only spoken number WORDS
  // after a scale word add on; digits never merge ("600 by 400 12" is 400 and then 12 pieces).
  while (j < tokens.length) {
    const sc = SCALE[tokens[j]];
    if (sc !== undefined) { cur = (cur || 1) * sc; j++; scaled = true; if (sc === 1000) { total += cur; cur = 0; } continue; }
    if (!scaled || !isWord(tokens[j])) break;
    const n = one(tokens[j]);
    if (n !== undefined && n < 100 && !(j + 1 < tokens.length && SCALE[tokens[j + 1]])) { cur += n; j++; continue; }
    if (n !== undefined && total >= 1000 && n < 10 && SCALE[tokens[j + 1]] === 100) { cur = n; j++; continue; }
    break;
  }
  let value = total + cur;
  // "teen point do" = 3.2
  if (/^(point|dashamlav|दशमलव)$/u.test(tokens[j] ?? '')) { const d = one(tokens[j + 1]); if (d !== undefined && d < 10) { value += d / 10; j += 2; } }
  if (pre) value = pre < 0 ? value + pre : value + pre;   // sava/sadhe add, paune subtracts
  return { value, next: j };
}

// A length: one or more (number unit) pairs ("do foot chhe inch"), or a bare number.
// Returns { mm, next, unit, unitless } or null.
export function readLength(tokens, i) {
  let j = i, mm = 0, parts = 0, unit = null, bare = null;
  while (j < tokens.length) {
    const n = readNumber(tokens, j);
    if (!n) break;
    const u = unitOf(tokens[n.next] ?? '');
    // "paanch foot chhe by …" / "1 foot 10, 2": after feet, a bare number under 12 is inches ONLY when more follows
    // (a "by", or another number = the quantity). A lone last number ("ek foot paanch") is the quantity.
    if (!u && parts === 1 && unit === 'ft' && n.value > 0 && n.value < 12) {
      let k = n.next; while (tokens[k] === ',') k++;
      const nx = tokens[n.next] ?? '';
      if (BY.test(nx) || (k < tokens.length && readNumber(tokens, k) && !unitOf(tokens[readNumber(tokens, k).next] ?? ''))) {
        return { mm: mm + n.value * MM.in, next: n.next, unit, unitless: false, assumedInch: true };
      }
    }
    if (!u) { if (parts === 0) bare = n; break; }
    // inches after feet ("do foot chhe inch") but never feet after inches
    if (parts > 0 && !(unit === 'ft' && u === 'in')) break;
    mm += n.value * MM[u];
    unit = unit ?? u; parts++; j = n.next + 1;
    if (u !== 'ft') break;
  }
  if (parts) return { mm, next: j, unit, unitless: false };
  if (bare) return { mm: null, value: bare.value, next: bare.next, unit: null, unitless: true };
  return null;
}

// Unit-less numbers: a dimension with a unit on the other side borrows it ("do by ek foot");
// otherwise ≤ 12 → feet (said aloud), ≥ 100 → mm, anything else is a question.
export function resolveUnitless(value, partnerUnit) {
  if (partnerUnit) return { mm: value * MM[partnerUnit], assumed: partnerUnit };
  if (value <= 12) return { mm: value * MM.ft, assumed: 'ft' };
  if (value >= 100) return { mm: value, assumed: 'mm' };
  return { mm: null, assumed: null };
}

// mm → what a carpenter says back: 762 → 2' 6"
export function feetInches(mm) {
  const totalIn = mm / 25.4;
  let ft = Math.floor(totalIn / 12);
  let inch = Math.round((totalIn - ft * 12) * 4) / 4;   // to ¼ inch
  if (inch >= 12) { ft += 1; inch -= 12; }
  const frac = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[inch % 1] ?? '';
  const whole = Math.floor(inch);
  const inText = inch ? `${whole || ''}${frac}"` : '';
  return ft ? `${ft}'${inText ? ` ${inText}` : ''}` : inText || '0"';
}
