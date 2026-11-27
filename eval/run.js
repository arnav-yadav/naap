// Score the spoken-size eval set.
//   node eval/run.js            → written sentences in eval/expected.csv (no key)
//   node eval/run.js --audio    → recordings in eval/audio/<ID>.<ext> through Sarvam (needs SARVAM_API_KEY)
// "Correct" = every part's length, width (±2 mm) and qty match, or the right question / command.
// "Unsafe" = a ready-to-save size that is wrong (the number that must stay at 0).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUtterance } from '../server/parser.js';
import { transcribe } from '../server/voice.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const useAudio = process.argv.includes('--audio');
const rows = fs.readFileSync(path.join(HERE, 'expected.csv'), 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map(l => {
  const i = l.indexOf(','), j = l.lastIndexOf(',');
  return { id: l.slice(0, i), text: l.slice(i + 1, j), expect: l.slice(j + 1) };
});
const blocking = new Set(['unit', 'qty', 'unclear']);
let correct = 0, unsafe = 0, missing = 0;
const fails = [];
for (const r of rows) {
  let text = r.text;
  if (useAudio) {
    const f = fs.readdirSync(path.join(HERE, 'audio')).find(x => x.split('.')[0].toUpperCase() === r.id);
    if (!f) { missing++; continue; }
    const ext = path.extname(f).slice(1);
    try { text = (await transcribe(fs.readFileSync(path.join(HERE, 'audio', f)), { ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' }[ext] || 'audio/webm')).transcript; }
    catch (e) { fails.push(`${r.id}: STT failed (${e.message})`); continue; }
  }
  const p = parseUtterance(text);
  let ok = false, bad = false;
  if (r.expect === 'ASK') {
    const parts = p.actions?.[0]?.parts ?? [];
    ok = p.intent === 'unclear' || parts.some(x => x.issues.some(i => blocking.has(i)));
    bad = !ok && parts.length > 0;
  } else if (r.expect.startsWith('CMD:')) {
    ok = p.intent === 'actions' && p.actions.map(a => a.type).join('+') === r.expect.slice(4);
  } else {
    const want = r.expect.split(';').map(s => { const m = s.match(/^(\d+)x(\d+)x(\d+)(g?)$/); return { l: +m[1], w: +m[2], q: +m[3], g: m[4] === 'g' }; });
    const got = p.intent === 'actions' && p.actions[0].type === 'add_parts' ? p.actions[0].parts : [];
    ok = got.length === want.length && want.every((w, k) => got[k] && Math.abs(got[k].length_mm - w.l) <= 2 && Math.abs(got[k].width_mm - w.w) <= 2 && got[k].qty === w.q && Boolean(got[k].grain_lock) === w.g && !got[k].issues.some(i => blocking.has(i)));
    bad = !ok && got.length > 0 && got.every(x => !x.issues.some(i => blocking.has(i)));
  }
  if (ok) correct++; else fails.push(`${r.id}${bad ? ' (UNSAFE)' : ''}: "${text}" → ${JSON.stringify(p.actions?.[0]?.parts?.map(x => [x.length_mm, x.width_mm, x.qty]) ?? p.question)}`);
  if (bad) unsafe++;
}
const n = rows.length - missing;
console.log(`${useAudio ? 'recorded' : 'written'}: correct ${correct}/${n} (${n ? Math.round(100 * correct / n) : 0}%) · unsafe ${unsafe}${missing ? ` · missing audio ${missing}` : ''}`);
for (const f of fails) console.log('  ✗', f);
process.exitCode = unsafe ? 1 : 0;
