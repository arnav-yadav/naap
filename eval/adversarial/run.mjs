import { clear, tricky } from './cases.mjs';
const R = new URL('../../server/', import.meta.url).href;
const { parseUtterance } = await import(R + 'parser.js');
const S = await import(R + 'store.js');
const BLOCK = new Set(['unit','qty','unclear']);
function ctx() {
  const db = S.openStore(':memory:'); const ws = S.ensureWorkshop(db, null); const job = S.createJob(db, ws, { customer: 'X' });
  for (const t of ['shelf do foot by ek foot chaar','side panel saat foot by do foot do','drawer front 16 inch by 6 inch chaar','headboard paanch foot by do foot ek']) S.applyActions(db, ws, job, parseUtterance(t));
  return { db, ws, job };
}
const res = { CORRECT:0, ASKED_OK:0, OVER:0, WRONG:0, GRAIN:0 }; const out = [];
const all = [...clear.map(r => ['clear', ...r]), ...tricky.map(r => ['tricky', ...r])];
for (const [cat, text, exp, note] of all) {
  const p = parseUtterance(text); const c = ctx(); const prep = S.prepare(c.db, c.ws, c.job, p);
  const asked = p.intent !== 'actions' || !prep.ready || (p.actions[0]?.parts ?? []).some(x => x.issues.some(i => BLOCK.has(i)));
  const types = (p.actions ?? []).map(a => a.type);
  const parts = p.actions?.[0]?.type === 'add_parts' ? p.actions[0].parts : [];
  let verdict;
  if (exp === 'ASK') verdict = asked ? 'CORRECT' : 'WRONG';
  else if (asked) verdict = cat === 'clear' ? 'OVER' : 'ASKED_OK';
  else if (exp.parts) {
    const ok = types[0] === 'add_parts' && parts.length === exp.parts.length && exp.parts.every((w, k) => Math.abs(parts[k].length_mm - w[0]) <= 3 && Math.abs(parts[k].width_mm - w[1]) <= 3 && parts[k].qty === w[2]);
    const extraOk = JSON.stringify(types.slice(1)) === JSON.stringify(exp.extra ?? []);
    const grainOk = ok && exp.parts.every((w, k) => Boolean(w[3]) === Boolean(parts[k].grain_lock));
    verdict = ok && extraOk ? (grainOk ? 'CORRECT' : 'GRAIN') : 'WRONG';
  } else {
    const want = exp.cmd.map(x => Array.isArray(x) ? x : [x, {}]);
    const ok = types.join('+') === want.map(w => w[0]).join('+') && want.every(([t, f], k) => Object.entries(f).every(([key, v]) => key === 'label' ? String(p.actions[k][key]).toLowerCase() === v.toLowerCase() : p.actions[k][key] === v));
    verdict = ok ? 'CORRECT' : 'WRONG';
  }
  res[verdict]++;
  const got = p.intent !== 'actions' ? `ASK(${p.question})` : p.actions.map(a => a.type === 'add_parts' ? a.parts.map(x => `${x.length_mm}x${x.width_mm}x${x.qty}${x.grain_lock?'g':''}[${x.issues.join(',')}]${x.maybe_inch?'mi'+x.maybe_inch:''}${x.label?'{'+x.label+'}':''}`).join(';') : `${a.type}${JSON.stringify(Object.fromEntries(Object.entries(a).filter(([k])=>k!=='type')))}`).join(' + ') + (prep.ready ? '' : ` NOTREADY:${prep.changes.flatMap(c=>c.issues).join(',')}`);
  out.push(`${verdict.padEnd(8)} ${cat.padEnd(6)} ${text}  =>  ${got}${note ? '  ('+note+')' : ''}`);
}
console.log(all.length, clear.length, tricky.length, res);
console.log(out.filter(l => !l.startsWith('CORRECT')).join('\n'));
