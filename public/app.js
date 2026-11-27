// Barhai Cut — phone app. Speak sizes → see what was understood → confirm → cut plan updates.
const $app = document.getElementById('app');
const S = { me: null, jobs: [], job: null, view: null, proposal: null, rec: null, busy: false };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupee = (n) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const noteId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
function feetInches(mm) {
  const totalIn = mm / 25.4;
  let ft = Math.floor(totalIn / 12);
  let inch = Math.round((totalIn - ft * 12) * 4) / 4;
  if (inch >= 12) { ft += 1; inch -= 12; }
  const frac = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[inch % 1] ?? '';
  const whole = Math.floor(inch);
  const inText = inch ? `${whole || ''}${frac}"` : '';
  return ft ? `${ft}'${inText ? ` ${inText}` : ''}` : inText || '0"';
}
// "2 foot 6 inch" — for read-aloud
function spokenSize(mm) {
  const totalIn = Math.round((mm / 25.4) * 2) / 2;
  const ft = Math.floor(totalIn / 12), inch = totalIn - ft * 12;
  return [ft ? `${ft} foot` : '', inch ? `${inch} inch` : ''].filter(Boolean).join(' ') || '0';
}
const PALETTE = ['--p1', '--p2', '--p3', '--p4', '--p5', '--p6'];
function colorFor(label, parts) {
  const labels = [...new Set(parts.map(p => p.label || '—'))];
  return `var(${PALETTE[Math.max(0, labels.indexOf(label || '—')) % PALETTE.length]})`;
}
const icon = {
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  saw: '<svg viewBox="0 0 32 32" fill="none"><rect x="2" y="7" width="28" height="18" rx="3" fill="var(--p1)" stroke="var(--ink)" stroke-width="1.6"/><path d="M12 7v18M12 16h18" stroke="var(--ink)" stroke-width="1.6"/><path d="M5 25l2-3 2 3 2-3" stroke="var(--pencil)" stroke-width="1.8" stroke-linejoin="round"/></svg>',
};

async function api(path, { method = 'GET', body, raw, type } = {}) {
  const res = await fetch(path, { method, headers: raw ? { 'content-type': type } : body ? { 'content-type': 'application/json' } : {}, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  if ((res.headers.get('content-type') || '').startsWith('audio/')) return res.blob();
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.message || 'Kuch gadbad hui. Dobara koshish karein.'); e.status = res.status; e.code = data.error; throw e; }
  return data;
}
let toastTimer;
function toast(msg, kind = '') { const t = document.getElementById('toast'); t.textContent = msg; t.className = `show ${kind}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3200); }

// ---------- routing ----------
async function boot() {
  try { S.me = await api('/api/me'); } catch { $app.innerHTML = '<p class="empty">Server se baat nahi ho pa rahi. Internet check karein.</p>'; return; }
  window.addEventListener('hashchange', route);
  route();
}
async function route() {
  const m = location.hash.match(/^#job\/([\w-]+)/);
  if (m) { await openJob(m[1]); } else { S.job = null; await loadJobs(); renderHome(); }
}
async function loadJobs() { S.jobs = (await api('/api/jobs')).jobs; }
async function openJob(id) {
  try { S.job = await api(`/api/jobs/${id}`); renderJob(); }
  catch (e) { if (e.status === 404) { location.hash = ''; toast('Yeh kaam nahi mila'); } else toast(e.message, 'bad'); }
}
const reloadJob = () => openJob(S.job.job.id);

// ---------- home ----------
function renderHome() {
  $app.innerHTML = `
  <header class="top"><div class="brand">${icon.saw}<span>Barhai Cut</span></div></header>
  <section class="hero-home">
    <h1>Bol ke naap do. <em>Ply kam kharcho.</em></h1>
    <p>Part ka size Hindi mein boliye — “shelf sava do foot by ek foot, paanch piece”. App batayega kitni sheet lagengi, kaise kaatna hai, aur kitna kharcha.</p>
  </section>
  <div class="cta-row">
    <button class="btn primary" data-action="new-job">${icon.plus}Naya kaam</button>
    <button class="btn" data-action="sample">Sample almari</button>
  </div>
  <h2 class="sec">Pichle kaam<small>${S.jobs.length || ''}</small></h2>
  ${S.jobs.length ? `<ul class="jobs">${S.jobs.map(j => `<li><button class="job" data-action="open" data-id="${j.id}">
      <span class="thumb" aria-hidden="true"><i style="left:3px;top:3px;width:20px;height:12px"></i><i style="left:25px;top:3px;width:18px;height:12px;background:var(--p2)"></i><i style="left:3px;top:18px;width:14px;height:13px;background:var(--p3)"></i></span>
      <span class="t"><b>${esc(j.customer || 'Bina naam')}${j.title ? ` · ${esc(j.title)}` : ''}</b><small>${new Date(j.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · ${j.thickness} mm ply</small></span>
      <span class="n">${j.pieces}<small>piece</small></span></button></li>`).join('')}</ul>`
    : `<p class="empty">Abhi koi kaam nahi. “Naya kaam” dabaiye, ya pehle sample almari dekhiye.</p>`}
  <div class="hint-box"><b>Aise boliye</b><ul>
    <li>“almari ka darwaza do foot chhe inch by chhe foot, do piece”</li>
    <li>“side panel saade teen foot by derh foot, do”</li>
    <li>“900 by 450 mm chaar” · “pichla hata do” · “shelf ko aath kar do”</li>
    <li>“18 mm ply, 8 by 4 sheet” · “sheet ka rate teen hazaar do sau”</li></ul></div>
  <p class="home-mic-note">Seedha laal mic dabaiye — naya kaam apne aap ban jaayega.</p>
  ${speakBar()}`;
}

// speaking or typing from the home screen starts a new job first
async function ensureJob() {
  if (S.job) return true;
  try { const { id } = await api('/api/jobs', { method: 'POST', body: {} }); history.replaceState(null, '', `#job/${id}`); await openJob(id); return true; }
  catch (e) { toast(e.message, 'bad'); return false; }
}
const rerender = () => (S.job ? renderJob() : renderHome());

// ---------- job ----------
function renderJob() {
  const { job, parts, plan, cost, edge_band_m } = S.job;
  const unplaced = plan.too_big.reduce((a, p) => a + (p.qty || 1), 0);
  const pieces = parts.reduce((a, p) => a + p.qty, 0) - unplaced;   // only what is on the sheets; the rest is in the alert
  $app.innerHTML = `
  <header class="top">
    <button class="back" data-action="home" aria-label="Wapas">${icon.back}</button>
    <div class="grow crumb"><small>${esc(job.title || 'Kaam')}</small><b>${esc(job.customer || 'Bina naam')}</b></div>
    <button class="back" data-action="share" aria-label="WhatsApp par bhejein">${icon.share}</button>
  </header>
  <section class="summary" aria-live="polite">
    <div class="big">${plan.sheets_used}</div>
    <div class="unit">sheet lagengi <span class="gloss">sheets to buy</span><small>${feetInches(job.sheet_length)} × ${feetInches(job.sheet_width)} · ${job.thickness} mm ply</small></div>
  </section>
  <div class="stats">
    <div class="stat primary"><small>Kharcha <span class="gloss">cost</span></small><b>${cost.total != null ? rupee(cost.total) : job.sheet_rate ? rupee(0) : '<span style="font-size:14px;font-weight:600">Rate boliye</span>'}</b></div>
    <div class="stat ${plan.waste_pct > 30 ? 'warn' : ''}"><small>Bekaar <span class="gloss">waste</span></small><b>${plan.sheets_used ? `${plan.waste_pct}%` : '—'}</b></div>
    <div class="stat"><small>Piece <span class="gloss">pieces</span></small><b>${pieces}</b></div>
  </div>
  <div class="specs">
    <button class="chip" data-action="job-settings">${job.sheet_rate ? `${rupee(job.sheet_rate)} / sheet` : 'Sheet ka rate'}</button>
    <button class="chip" data-action="job-settings">Kerf ${job.kerf} mm</button>
    ${edge_band_m ? `<button class="chip" data-action="job-settings">Patti ${edge_band_m} m${cost.band != null ? ` · ${rupee(cost.band)}` : ''}</button>` : ''}
    <button class="chip add" data-action="job-settings">Rate / kerf badlo</button>
  </div>
  ${plan.too_big.length ? `<div class="alert"><span><b>Sheet se bada:</b> ${plan.too_big.map(p => `${esc(p.label || 'part')} ${feetInches(p.length_mm)} × ${feetInches(p.width_mm)}`).join(', ')}. Jod lagana padega ya badi sheet. (${unplaced} piece sheets mein nahi gine)</span></div>` : ''}
  ${plan.sheets.length ? `<div class="sheets">${plan.sheets.map(sh => sheetSvg(sh, plan, parts)).join('')}</div>` : ''}
  ${plan.offcut && plan.sheets_used ? `<p class="note" style="padding:8px 20px 0">Sheet ${plan.offcut?.sheet ?? plan.sheets_used} mein bacha tukda <span class="gloss">reusable offcut</span>: <span class="mono">${feetInches(plan.offcut.length)} × ${feetInches(plan.offcut.width)}</span> — agle kaam mein lagaiye.</p>` : ''}
  <h2 class="sec">Parts<small>${parts.length ? `${parts.length} line` : ''}</small></h2>
  ${parts.length ? `<ul class="parts">${parts.map((p, i) => `<li><button class="part" data-action="edit-part" data-id="${p.id}">
      <span class="num">${i + 1}</span><span class="sw" style="background:${colorFor(p.label, parts)}"></span>
      <span class="t"><b>${esc(p.label || `Part ${i + 1}`)}${p.grain_lock ? '<span class="tag">grain</span>' : ''}${p.edge_band ? '<span class="tag">patti</span>' : ''}</b>
        <span class="ft">${feetInches(p.length_mm)} × ${feetInches(p.width_mm)}</span><small>${p.length_mm} × ${p.width_mm} mm</small></span>
      <span class="q">${p.qty}<small> pc</small></span></button></li>`).join('')}</ul>`
    : `<div class="hint-box"><b>Pehla part boliye</b>Neeche laal mic dabaiye aur size boliye. Ya likhiye.
        <div class="say-chips">${['almari ka darwaza do foot chhe inch by chhe foot, do piece', 'shelf sava do foot by ek foot paanch piece', '18 mm ply, 8 by 4 sheet'].map(s => `<button data-action="say" data-text="${esc(s)}">“${esc(s)}”</button>`).join('')}</div></div>`}
  ${speakBar()}`;
}

function speakBar() {
  const live = S.rec?.phase === 'listening';
  return `<div class="speakbar">
    <form data-form="type"><input name="text" autocomplete="off" placeholder="Ya likhiye: 900 by 450 mm chaar" aria-label="Size likhiye" enterkeyhint="send"></form>
    <button class="mic ${live ? 'live' : ''}" data-action="mic" aria-label="${live ? 'Bas, ruko' : 'Bol ke size batao'}">${live ? icon.stop : icon.mic}</button>
  </div>${S.rec?.live ? `<div class="heard-live"><small>Sun raha hoon…</small>${esc(S.rec.live)}</div>` : ''}`;
}

// The cut plan drawn to scale on a mm grid: sheet size on the edges, every piece labelled or numbered
// (numbers match the parts list), grain arrows on grain-locked pieces, the reusable offcut hatched.
function sheetSvg(sh, plan, parts) {
  const L = plan.sheet.length, W = plan.sheet.width, M = 100;
  const num = new Map(parts.map((p, i) => [p.id, i + 1]));
  const grid = [];
  for (let x = 305; x < L; x += 305) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${W}" stroke="var(--grid)" stroke-width="3"/>`);
  for (let y = 305; y < W; y += 305) grid.push(`<line x1="0" y1="${y}" x2="${L}" y2="${y}" stroke="var(--grid)" stroke-width="3"/>`);
  // drawing scale (screen px per mm) so no text is drawn smaller than ~11px on the phone
  const k = (Math.min(window.innerWidth, 560) - 64) / (L + M);
  const minFs = 11 / k, minDim = 10 / k;
  const tiny = [];
  const pcs = sh.placed.map(p => {
    const fill = colorFor(p.label, parts);
    const full = p.label || 'Part';
    const label = full.length > 16 ? `${full.slice(0, 15)}…` : full;
    const vertical = p.h > p.w * 1.6 && p.w < 260;
    const span = vertical ? p.h : p.w, across = vertical ? p.w : p.h;
    const fs = Math.max(0, Math.min(120, across * 0.34, span / (label.length * 0.62)));
    const dims = `${feetInches(p.turned ? p.h : p.w)} × ${feetInches(p.turned ? p.w : p.h)}`;
    const fd = Math.min(Math.max(fs * 0.8, 60), span / (dims.length * 0.6));
    const showLabel = fs >= minFs, showDims = across > (showLabel ? fs * 2.7 : fd * 1.4) && fd >= minDim;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const rot = vertical ? ` transform="rotate(-90 ${cx} ${cy})"` : '';
    const n = num.get(p.part_id) ?? '';
    // too small for words: a numbered badge that matches the parts list
    const badgeR = Math.min(44 / k * 0.25, Math.min(p.w, p.h) / 2 - 4);
    if (!showLabel && badgeR * k < 7) tiny.push(`${n} · ${esc(full)}`);
    const badge = !showLabel && badgeR * k >= 7 ? `<circle class="badge" cx="${cx}" cy="${cy}" r="${badgeR}"/><text class="badge-t" x="${cx}" y="${cy + 2}" text-anchor="middle" dominant-baseline="middle" style="font-size:${badgeR * 1.2}px">${n}</text>` : '';
    // grain arrow along the piece's length (grain runs along the sheet's 8 ft side)
    const grain = parts.find(x => x.id === p.part_id)?.grain_lock && p.w > 240 ? `<path class="grain" d="M${p.x + 30} ${p.y + p.h - 26} h${Math.min(200, p.w - 60)} m-22 -14 l22 14 l-22 14"/>` : '';
    return `<g><title>${n} · ${esc(full)} ${esc(dims)}</title><rect class="piece" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${fill}"/>${grain}
      ${showLabel ? `<text class="plabel" x="${cx}" y="${cy - (showDims ? fs * 0.55 : 0)}"${rot} text-anchor="middle" dominant-baseline="middle" style="font-size:${fs}px">${n ? `${n} · ` : ''}${esc(label)}</text>` : badge}
      ${showLabel && showDims ? `<text class="pdim" x="${cx}" y="${cy + fs * 0.6}"${rot} text-anchor="middle" dominant-baseline="middle" style="font-size:${fd}px">${esc(dims)}</text>` : ''}</g>`;
  }).join('');
  const off = plan.offcut && plan.offcut.sheet === sh.index && plan.offcut.w > 150 && plan.offcut.h > 150
    ? `<rect class="offcut" fill="url(#hatch-${sh.index})" x="${plan.offcut.x}" y="${plan.offcut.y}" width="${plan.offcut.w}" height="${plan.offcut.h}"/>
       <text class="offcut-t" x="${plan.offcut.x + plan.offcut.w / 2}" y="${plan.offcut.y + plan.offcut.h / 2}" text-anchor="middle" dominant-baseline="middle"${plan.offcut.h > plan.offcut.w * 1.5 ? ` transform="rotate(-90 ${plan.offcut.x + plan.offcut.w / 2} ${plan.offcut.y + plan.offcut.h / 2})"` : ''}>bacha ${feetInches(Math.max(plan.offcut.w, plan.offcut.h))} × ${feetInches(Math.min(plan.offcut.w, plan.offcut.h))}</text>` : '';
  const labels = [...new Set(sh.placed.map(p => p.part_id))].map(id => parts.find(x => x.id === id)).filter(Boolean);
  return `<article class="sheet-card"><header>Sheet ${sh.index}<small>${sh.placed.length} piece · ${sh.used_pct}% bhari</small></header>
    <svg viewBox="${-M} ${-M} ${L + M} ${W + M}" role="img" aria-label="Sheet ${sh.index}: ${labels.map(p => esc(p.label || 'Part')).join(', ')}">
      <defs><pattern id="hatch-${sh.index}" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="40" stroke="var(--grid-strong)" stroke-width="8"/></pattern></defs>
      <text class="dimtxt" x="${L / 2}" y="${-28}" text-anchor="middle" style="font-size:${Math.max(72, minDim)}px">${feetInches(L)} (${L} mm)</text>
      <text class="dimtxt" x="${-28}" y="${W / 2}" text-anchor="middle" style="font-size:${Math.max(72, minDim)}px" transform="rotate(-90 ${-28} ${W / 2})">${feetInches(W)}</text>
      <rect class="board" x="0" y="0" width="${L}" height="${W}" stroke-width="4"/>${grid.join('')}${pcs}${off}
    </svg>
    ${tiny.length ? `<p class="note" style="padding:6px 4px 0">Chhote tukde (drawing mein bahut chhote): ${[...new Set(tiny)].map(x => { const n = tiny.filter(y => y === x).length; return n > 1 ? `${x} × ${n}` : x; }).join(', ')}</p>` : ''}
    <div class="legend">${labels.map(p => `<span><span class="num">${num.get(p.id)}</span> <i style="background:${colorFor(p.label, parts)}"></i>${esc(p.label || 'Part')}</span>`).join('')}</div></article>`;
}

// ---------- speak / type → understand → card ----------
async function understand(text, source) {
  if (!text.trim()) return;
  S.busy = true;
  try {
    const r = await api('/api/understand', { method: 'POST', body: { text, job_id: S.job?.job.id || null } });
    S.proposal = { ...r, source, noteId: noteId() };
    renderCard();
  } catch (e) { toast(e.message, 'bad'); }
  finally { S.busy = false; }
}

const QUESTIONS = {
  not_understood: 'Samajh nahi aaya. Aise boliye: “shelf do foot by ek foot, chaar piece”.',
  second_side: 'Ek hi naap mila. Dono naap boliye: “do foot by ek foot”.',
  which_part: 'Kaunsa part hatana hai? Part ka naam boliye.',
  add_or_remove: 'Part jodna hai ya hatana? Ek baar mein ek kaam boliye.',
  empty: 'Kuch suna nahi. Dobara boliye.',
};
const ISSUE = {
  unit: 'Inch hai ya cm? Chuniye:', assumed_feet: 'Foot maana hai — sahi hai?', too_big: 'Yeh sheet se bada hai. Jod lagana padega.',
  too_small: 'Bahut chhota naap hai — dobara dekhiye.', qty: 'Kitne piece? Dobara boliye.', no_job: 'Pehle naya kaam banaiye.',
  nothing_to_remove: 'Hatane ke liye kuch nahi hai.', label_not_found: 'Is naam ka part nahi mila.', label_ambiguous: 'Is naam ke kai part hain — list se tap karke badliye.',
  unclear: 'Kuch aur bhi bola jo samajh nahi aaya (jaise “nahi 5” ya ek aur number). Dobara saaf boliye.', too_many: 'Bahut zyada piece — 600 se kam rakhiye.', unknown: 'Yeh kaam samajh nahi aaya.',
  sheet: 'Sheet ka naap sahi nahi laga.', kerf: 'Kerf 0–10 mm ke beech boliye.', thickness: 'Motai 3–50 mm ke beech boliye.', rate: 'Rate sahi nahi laga.',
};

function renderCard() {
  document.getElementById('toast').className = '';   // never leave an old toast over a new question
  const P = S.proposal;
  const sheet = document.getElementById('sheet');
  if (!P) { closeSheet(); return; }
  const pr = P.proposal;
  let body = '';
  if (pr.intent !== 'actions') body = `<div class="change issue"><p class="ask" style="margin:0">${esc(QUESTIONS[pr.question] || QUESTIONS.not_understood)}</p></div>`;
  else body = pr.changes.map((c, ci) => changeHtml(c, ci)).join('');
  const actionable = pr.intent === 'actions';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Kya samjha" tabindex="-1">
    <div class="grab"></div>
    <div class="said"><small>${P.source === 'typed' ? 'Aapne likha' : 'Aapne bola'}</small><p>“${esc(P.text)}”</p></div>
    ${body}
    <div class="actions" ${actionable ? '' : 'style="grid-template-columns:1fr"'}>
      <button class="btn" data-action="close">${actionable ? 'Nahin' : 'Theek hai'}</button>
      ${actionable ? (pr.ready ? `<button class="btn primary" data-action="confirm">${icon.check}Haan, sahi hai</button>` : `<div class="waiting">${pr.changes.some(c => (c.parts || []).some(p => p.issues.includes('unit'))) ? 'Pehle unit chuniye' : 'Pehle upar theek kijiye'}</div>`) : ''}
    </div></div>`;
  openSheet();
}

function changeHtml(c, ci) {
  const issues = (list) => list.filter(i => ISSUE[i]).map(i => i === 'unit' || i === 'assumed_feet' ? '' : `<p class="ask">${ISSUE[i]}</p>`).join('');
  if (c.type === 'add_parts') return c.parts.map((p, pi) => {
    const unit = p.issues.includes('unit'), feet = p.issues.includes('assumed_feet');
    return `<div class="change ${p.issues.some(i => i !== 'assumed_feet') ? 'issue' : ''}">
      <div class="row"><div class="t"><b>${esc(p.label || 'Part')}</b>${p.grain_lock ? '<span class="tag">grain seedha</span>' : ''}
        ${unit ? `<div class="size">${p.raw.a ?? '?'} × ${p.raw.b ?? '?'} ?</div>` : `<div class="size">${feetInches(p.length_mm)} × ${feetInches(p.width_mm)}</div><div class="mm mono">${p.length_mm} × ${p.width_mm} mm · <span class="qty">× ${p.qty ?? '?'}</span></div>`}</div>
        ${unit ? `<div class="qty">× ${p.qty ?? '?'}</div>` : sketch(p)}</div>
      ${p.issues.includes('assumed_inch') ? `<p class="note">“foot” ke baad wala number inch maana hai.</p>` : ''}
      ${p.maybe_inch ? `<p class="ask">Aakhri “${p.maybe_inch}” = ${p.maybe_inch} piece maana. Inch tha?</p><div class="choices"><button class="chip on" data-action="keep-qty" data-ci="${ci}" data-pi="${pi}">${p.maybe_inch} piece</button><button class="chip" data-action="inch-not-qty" data-ci="${ci}" data-pi="${pi}">${p.maybe_inch} inch tha</button></div>` : ''}
      ${unit || feet || p.unit_chosen ? `<p class="ask">${ISSUE[unit ? 'unit' : 'assumed_feet'] || 'Unit:'}</p><div class="choices units">${['ft', 'in', 'cm', 'mm'].map(u => `<button class="chip ${(p.unit_chosen ? p.unit_chosen === u : feet && u === 'ft') ? 'on' : ''}" data-action="unit" data-ci="${ci}" data-pi="${pi}" data-unit="${u}">${{ ft: 'Foot', in: 'Inch', cm: 'cm', mm: 'mm' }[u]}</button>`).join('')}</div>` : ''}
      ${p.issues.includes('qty') || p.issues.includes('unclear') ? `<div class="choices"><button class="chip" data-action="qty-step" data-ci="${ci}" data-pi="${pi}" data-d="-1" aria-label="Ek kam">−</button><span class="chip" style="min-width:64px;justify-content:center">× ${p.qty ?? 1}</span><button class="chip" data-action="qty-step" data-ci="${ci}" data-pi="${pi}" data-d="1" aria-label="Ek zyada">+</button><span class="note" style="align-self:center">Piece theek karke “Haan” dabaiye</span></div>` : ''}
      ${issues(p.issues)}</div>`;
  }).join('');
  const target = c.target ? `${esc(c.target.label || 'Part')} · ${feetInches(c.target.length_mm)} × ${feetInches(c.target.width_mm)} · ${c.target.qty} pc` : '';
  const lines = {
    new_job: `Naya kaam${c.customer ? `: <b>${esc(c.customer)}</b>` : ''}`,
    remove_last: `Hatao: ${target}`, remove_label: `Hatao: ${target || esc(c.label)}`,
    set_qty: `${target || esc(c.label)} → <b>${c.qty} piece</b>`,
    set_sheet: `Sheet: <b>${feetInches(c.length_mm)} × ${feetInches(c.width_mm)}</b> <span class="mm mono">(${c.length_mm} × ${c.width_mm} mm)</span>`,
    set_thickness: `Ply ki motai: <b>${c.mm} mm</b>`, set_kerf: `Aari ki katai (kerf): <b>${c.mm} mm</b>`,
    set_rate: `Sheet ka rate: <b>${rupee(c.rupees)}</b>`, set_band_rate: `Patti ka rate: <b>${rupee(c.rupees)} / metre</b>`,
    edge_band: c.on ? 'Sab parts par <b>patti (edge banding)</b>' : 'Patti <b>hatao</b>',
  };
  return `<div class="change ${c.issues.length ? 'issue' : ''}"><div class="row"><div class="t">${lines[c.type] || esc(c.type)}</div></div>${issues(c.issues)}</div>`;
}

// the part drawn to scale inside an 8×4 outline: a wrong unit looks absurd before saving
function sketch(p) {
  const L = S.job?.job.sheet_length ?? 2440, W = S.job?.job.sheet_width ?? 1220;
  const big = Math.max(p.length_mm, p.width_mm), small = Math.min(p.length_mm, p.width_mm);
  const vbL = Math.max(L, big), vbW = Math.max(W, small);
  return `<svg class="sketch" viewBox="-20 -20 ${vbL + 40} ${vbW + 40}" aria-hidden="true"><rect class="s" x="0" y="0" width="${L}" height="${W}"/><rect class="p" x="0" y="0" width="${big}" height="${small}"/></svg>`;
}

const MM = { ft: 304.8, in: 25.4, cm: 10, mm: 1 };
function setUnit(ci, pi, unit) {
  const c = S.proposal.proposal.changes[ci], p = c.parts[pi];
  // convert only the side(s) said without a unit; a side with a spoken unit keeps its size
  if (p.raw.a == null && p.raw.b == null) { p.raw = { a: p.length_mm / MM.ft, b: p.width_mm / MM.ft }; }   // "teen by paanch" read as feet
  if (p.raw.a != null) p.length_mm = Math.round(p.raw.a * MM[unit]);
  if (p.raw.b != null) p.width_mm = Math.round(p.raw.b * MM[unit]);
  p.issues = p.issues.filter(i => i !== 'unit' && i !== 'assumed_feet');
  const job = S.job?.job;
  if (job) {
    const fits = Math.max(p.length_mm, p.width_mm) <= job.sheet_length && Math.min(p.length_mm, p.width_mm) <= job.sheet_width;
    p.issues = p.issues.filter(i => i !== 'too_big').concat(fits ? [] : ['too_big']);
  }
  c.issues = [...new Set(c.parts.flatMap(x => x.issues))];
  const blocking = ['unit', 'qty', 'too_small'];
  S.proposal.proposal.ready = S.proposal.proposal.changes.every(x => !x.issues.some(i => blocking.includes(i) || ['no_job', 'nothing_to_remove', 'label_not_found', 'label_ambiguous', 'sheet', 'kerf', 'thickness', 'rate'].includes(i)));
  p.unit_chosen = unit;
  renderCard();
}

async function confirm() {
  const P = S.proposal;
  if (!P || P.saving) return;
  P.saving = true;
  document.querySelectorAll('[data-action=confirm]').forEach(b => { b.disabled = true; });
  const actions = P.proposal.changes.map(c => {
    const { issues, target, candidates, ...rest } = c;
    if (c.type === 'add_parts') rest.parts = c.parts.map(({ issues: pi, ...p }) => ({ ...p, issues: [] }));
    return rest;
  });
  try {
    const res = await api('/api/apply', { method: 'POST', body: { actions, job_id: S.job?.job.id || null, text: P.text, source: P.source, note_id: P.noteId } });
    S.proposal = null; renderCard();
    const newJob = res.done.find(d => d.type === 'new_job');
    if (newJob) { location.hash = `#job/${newJob.job_id}`; toast('Naya kaam ban gaya'); return; }
    const before = S.job.plan.sheets_used;
    await reloadJob();
    if (S.job.plan.sheets_used !== before) document.querySelector('.summary .big')?.classList.add('bump');
    readBack(P, actions);
  } catch (e) { P.saving = false; toast(e.message, 'bad'); renderCard(); }
}

// short spoken confirmation, so the carpenter doesn't have to look at the screen
function readBack(P, actions) {
  const parts = actions.filter(a => a.type === 'add_parts').flatMap(a => a.parts);
  const n = S.job.plan.sheets_used;
  let text = 'Theek hai.';
  if (parts.length) text += ' ' + parts.slice(0, 3).map(p => `${p.label || 'Part'}, ${spokenSize(p.length_mm)} by ${spokenSize(p.width_mm)}, ${p.qty} piece`).join('. ') + '.';
  else if (actions.some(a => a.type.startsWith('remove'))) text += ' Hata diya.';
  text += ` Ab ${n} sheet lagengi.`;
  toast(`Ho gaya · ${n} sheet`);
  speak(text);
}
async function speak(text) {
  try {
    if (!S.me?.voice?.sarvam) throw new Error('no key');
    const blob = await api('/api/tts', { method: 'POST', body: { text } });
    await new Audio(URL.createObjectURL(blob)).play();
  } catch {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text); u.lang = 'hi-IN';
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
}

// ---------- microphone ----------
async function toggleMic() {
  if (S.rec) return stopMic();
  if (!(await ensureJob())) return;
  if (S.me.voice.sarvam && navigator.mediaDevices?.getUserMedia && window.MediaRecorder) return startRecorder();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Is browser mein mic nahi chalta. Size likh dijiye.', 'bad');
  const r = new SR(); r.lang = 'hi-IN'; r.interimResults = true; r.continuous = false;
  let final = '';
  S.rec = { phase: 'listening', live: '', stop: () => r.stop() };
  r.onresult = (e) => { let interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) final += `${e.results[i][0].transcript} `; else interim += e.results[i][0].transcript; } S.rec.live = (final + interim).trim(); rerender(); };
  r.onerror = (e) => { S.rec = null; rerender(); if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Mic nahi chala. Size likh dijiye.', 'bad'); };
  r.onend = () => { const text = final.trim() || S.rec?.live || ''; S.rec = null; rerender(); if (text) understand(text, 'browser_mic'); };
  r.start(); rerender();
}
async function startRecorder() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Mic ki permission dijiye.', 'bad'); }
  const rec = new MediaRecorder(stream); const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    S.rec = null; renderJob();
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    try { const { transcript } = await api(`/api/stt?job=${S.job.job.id}`, { method: 'POST', raw: blob, type: blob.type }); await understand(transcript, 'voice'); }
    catch (e) { toast(e.message, 'bad'); }
  };
  S.rec = { phase: 'listening', live: 'Bol rahe hain… (dobara dabaiye)', stop: () => rec.state !== 'inactive' && rec.stop() };
  rec.start(); renderJob();
  setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 28000);
}
function stopMic() { S.rec?.stop?.(); }

// ---------- part edit / job settings / share ----------
function editPart(id) {
  const p = S.job.parts.find(x => x.id === id);
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Part badlo" tabindex="-1"><div class="grab"></div>
    <form data-form="part" data-id="${p.id}">
      <label class="field">Naam<input name="label" value="${esc(p.label || '')}" maxlength="40"></label>
      <div class="three"><label class="field">Lambai (mm)<input name="length_mm" type="number" inputmode="numeric" value="${p.length_mm}" min="20" max="5000"></label>
      <label class="field">Chaudai (mm)<input name="width_mm" type="number" inputmode="numeric" value="${p.width_mm}" min="20" max="5000"></label>
      <label class="field">Piece<input name="qty" type="number" inputmode="numeric" value="${p.qty}" min="1" max="200"></label></div>
      <label class="toggle"><input type="checkbox" name="grain_lock" ${p.grain_lock ? 'checked' : ''}>Grain seedha rakho (ghumana nahi)</label>
      <label class="toggle"><input type="checkbox" name="edge_band" ${p.edge_band ? 'checked' : ''}>Patti (edge banding) lagegi</label>
      ${p.heard && p.heard !== 'sample' ? `<p class="note">Suna tha: “${esc(p.heard)}”</p>` : ''}
      <div class="actions"><button class="btn" type="button" data-action="delete-part" data-id="${p.id}" style="color:var(--pencil)">Hatao</button><button class="btn primary" type="submit">${icon.check}Save</button></div>
    </form></div>`;
  openSheet();
}
function jobSettings() {
  const j = S.job.job;
  const presets = [[2440, 1220, '8×4'], [2135, 1220, '7×4'], [1830, 1220, '6×4'], [1830, 915, '6×3']];
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Kaam ki setting" tabindex="-1"><div class="grab"></div>
    <form data-form="job">
      <div class="two"><label class="field">Customer<input name="customer" value="${esc(j.customer || '')}" maxlength="40"></label>
      <label class="field">Kaam<input name="title" value="${esc(j.title || '')}" maxlength="60" placeholder="Almari, kitchen…"></label></div>
      <p class="field" style="margin-bottom:0">Sheet ka size (foot)</p>
      <div class="choices">${presets.map(([l, w, n]) => `<button type="button" class="chip ${j.sheet_length === l && j.sheet_width === w ? 'on' : ''}" data-action="preset" data-l="${l}" data-w="${w}">${n}</button>`).join('')}</div>
      <input type="hidden" name="sheet_length" value="${j.sheet_length}"><input type="hidden" name="sheet_width" value="${j.sheet_width}">
      <div class="three"><label class="field">Motai (mm)<input name="thickness" type="number" inputmode="numeric" value="${j.thickness}"></label>
      <label class="field">Kerf (mm)<input name="kerf" type="number" inputmode="decimal" step="0.5" value="${j.kerf}"></label>
      <label class="field">₹ / sheet<input name="sheet_rate" type="number" inputmode="numeric" value="${j.sheet_rate ?? ''}"></label></div>
      <label class="field">Patti (edge banding) ₹ / metre<input name="band_rate" type="number" inputmode="numeric" value="${j.band_rate ?? ''}" placeholder="jaise 12"></label>
      <div class="actions"><button class="btn" type="button" data-action="delete-job" style="color:var(--pencil)">Kaam mitao</button><button class="btn primary" type="submit">${icon.check}Save</button></div>
    </form></div>`;
  openSheet();
}
function shareText() {
  const { job, parts, plan, cost, edge_band_m } = S.job;
  const lines = [`*${job.customer || 'Kaam'}${job.title ? ` — ${job.title}` : ''}*`, `${job.thickness} mm ply, sheet ${feetInches(job.sheet_length)} × ${feetInches(job.sheet_width)}`, '',
    ...parts.map(p => `• ${p.label || 'Part'}: ${feetInches(p.length_mm)} × ${feetInches(p.width_mm)} (${p.length_mm}×${p.width_mm} mm) — ${p.qty} pc${p.grain_lock ? ', grain seedha' : ''}`), '',
    `Sheet chahiye: *${plan.sheets_used}*  ·  bekaar ${plan.waste_pct}%`,
    ...(edge_band_m ? [`Patti: ${edge_band_m} m`] : []),
    ...(cost.total != null ? [`Material kharcha: *${rupee(cost.total)}*`] : []), '', '— Barhai Cut se banaya'];
  return lines.join('\n');
}
async function share() {
  const text = shareText();
  if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'home') location.hash = '';
  if (a === 'open') location.hash = `#job/${el.dataset.id}`;
  if (a === 'new-job') { const { id } = await api('/api/jobs', { method: 'POST', body: {} }); location.hash = `#job/${id}`; }
  if (a === 'sample') { try { const { id } = await api('/api/jobs/sample', { method: 'POST' }); location.hash = `#job/${id}`; } catch (err) { toast(err.message, 'bad'); } }
  if (a === 'mic') toggleMic();
  if (a === 'say') understand(el.dataset.text, 'typed');
  if (a === 'close') { S.proposal = null; renderCard(); }
  if (a === 'confirm') confirm();
  if (a === 'unit') setUnit(Number(el.dataset.ci), Number(el.dataset.pi), el.dataset.unit);
  if (a === 'keep-qty') { const p = S.proposal.proposal.changes[Number(el.dataset.ci)].parts[Number(el.dataset.pi)]; delete p.maybe_inch; renderCard(); }
  if (a === 'qty-step') {   // fix the count right on the card
    const pr = S.proposal.proposal, c = pr.changes[Number(el.dataset.ci)], p = c.parts[Number(el.dataset.pi)];
    p.qty = Math.max(1, Math.min(200, (Number.isInteger(p.qty) ? p.qty : 1) + Number(el.dataset.d)));
    p.issues = p.issues.filter(i => i !== 'qty' && i !== 'unclear');
    c.issues = [...new Set(c.parts.flatMap(x => x.issues))];
    pr.ready = pr.changes.every(x => !x.issues.some(i => ['unit', 'qty', 'unclear', 'too_small', 'too_many', 'unknown', 'no_job', 'nothing_to_remove', 'label_not_found', 'label_ambiguous', 'sheet', 'kerf', 'thickness', 'rate'].includes(i)));
    renderCard();
  }
  if (a === 'inch-not-qty') {   // "2 foot 6": the 6 was inches, not pieces
    const p = S.proposal.proposal.changes[Number(el.dataset.ci)].parts[Number(el.dataset.pi)];
    p.width_mm = Math.round(p.width_mm + p.maybe_inch * 25.4); p.qty = 1; delete p.maybe_inch; renderCard();
  }
  if (a === 'edit-part') editPart(el.dataset.id);
  if (a === 'delete-part') { await api(`/api/jobs/${S.job.job.id}/parts/${el.dataset.id}`, { method: 'PATCH', body: { remove: true } }); closeSheet(); await reloadJob(); toast('Part hata diya'); }
  if (a === 'job-settings') jobSettings();
  if (a === 'preset') { const f = el.closest('form'); f.sheet_length.value = el.dataset.l; f.sheet_width.value = el.dataset.w; f.querySelectorAll('[data-action=preset]').forEach(b => b.classList.toggle('on', b === el)); }
  if (a === 'delete-job') { if (!window.confirm('Yeh kaam mita dein?')) return; await api(`/api/jobs/${S.job.job.id}`, { method: 'DELETE' }); closeSheet(); location.hash = ''; }
  if (a === 'share') share();
});
document.getElementById('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') { S.proposal = null; closeSheet(); } });
let returnFocus = null;
function openSheet() {
  const sheet = document.getElementById('sheet');
  if (sheet.hidden) returnFocus = document.activeElement;
  sheet.hidden = false;
  $app.inert = true;                      // nothing behind the sheet can be tabbed to or tapped
  sheet.querySelector('.sheet')?.focus({ preventScroll: true });
}
function closeSheet() {
  const s = document.getElementById('sheet'); s.hidden = true; s.innerHTML = '';
  $app.inert = false;
  if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.getElementById('sheet').hidden) { S.proposal = null; closeSheet(); } });
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, kind = f.dataset.form;
  if (kind === 'type') { const text = f.text.value.trim(); if (!text) return; f.text.value = ''; if (!(await ensureJob())) return; understand(text, 'typed'); }
  if (kind === 'part') {
    const d = Object.fromEntries(new FormData(f));
    try { await api(`/api/jobs/${S.job.job.id}/parts/${f.dataset.id}`, { method: 'PATCH', body: { label: d.label, length_mm: Number(d.length_mm), width_mm: Number(d.width_mm), qty: Number(d.qty), grain_lock: Boolean(d.grain_lock), edge_band: Boolean(d.edge_band) } }); closeSheet(); await reloadJob(); }
    catch (err) { toast(err.message, 'bad'); }
  }
  if (kind === 'job') {
    const d = Object.fromEntries(new FormData(f));
    const job = S.job.job.id;
    const actions = [{ type: 'set_sheet', length_mm: Number(d.sheet_length), width_mm: Number(d.sheet_width) }];
    if (d.thickness !== '') actions.push({ type: 'set_thickness', mm: Number(d.thickness) });
    if (d.kerf !== '') actions.push({ type: 'set_kerf', mm: Number(d.kerf) });   // an empty field keeps the old value, never 0
    if (d.sheet_rate) actions.push({ type: 'set_rate', rupees: Number(d.sheet_rate) });
    if (d.band_rate) actions.push({ type: 'set_band_rate', rupees: Number(d.band_rate) });
    try {
      await api(`/api/jobs/${job}`, { method: 'PATCH', body: { customer: d.customer, title: d.title } });
      await api('/api/apply', { method: 'POST', body: { actions, job_id: job, source: 'typed' } });
      closeSheet(); await reloadJob();
    } catch (err) { toast(err.message, 'bad'); }
  }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
