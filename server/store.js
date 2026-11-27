// SQLite storage (Node's built-in driver) and the job logic: parts, settings, plans, history.
// Everything a sentence changes goes through applyActions after the carpenter confirms the card.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pack, edgeBandMetres } from './pack.js';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS workshops (id TEXT PRIMARY KEY, name TEXT, lang TEXT NOT NULL DEFAULT 'hinglish', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  customer TEXT, title TEXT,
  sheet_length INTEGER NOT NULL DEFAULT 2440, sheet_width INTEGER NOT NULL DEFAULT 1220,
  thickness INTEGER NOT NULL DEFAULT 18, kerf REAL NOT NULL DEFAULT 3,
  sheet_rate INTEGER, band_rate INTEGER, version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parts (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, label TEXT, length_mm INTEGER NOT NULL, width_mm INTEGER NOT NULL, qty INTEGER NOT NULL,
  grain_lock INTEGER NOT NULL DEFAULT 0, edge_band INTEGER NOT NULL DEFAULT 0, heard TEXT, removed_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  at TEXT NOT NULL, source TEXT, transcript TEXT, detail TEXT NOT NULL DEFAULT '{}'
);
`;

export class StoreError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const now = () => new Date().toISOString();
export const newId = (p) => `${p}_${crypto.randomBytes(6).toString('base64url')}`;

export function openStore(file = process.env.DB_PATH || './data/barhai.db') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const workshopExists = (db, id) => Boolean(id && db.prepare('SELECT 1 FROM workshops WHERE id = ?').get(String(id)));
export function ensureWorkshop(db, id) {
  if (id && db.prepare('SELECT 1 FROM workshops WHERE id = ?').get(id)) return id;
  const ws = newId('w');
  db.prepare('INSERT INTO workshops (id, created_at) VALUES (?, ?)').run(ws, now());
  return ws;
}

export function createJob(db, workshopId, { customer = null, title = null } = {}) {
  if (db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE workshop_id = ?').get(workshopId).n >= 300) throw new StoreError('too_many', 'Too many jobs. Delete some old ones first.', 409);
  const id = newId('j');
  const prev = db.prepare('SELECT * FROM jobs WHERE workshop_id = ? ORDER BY created_at DESC LIMIT 1').get(workshopId);
  // a new job keeps the last job's sheet, thickness, kerf and rates: the same workshop buys the same ply
  db.prepare(`INSERT INTO jobs (id, workshop_id, customer, title, sheet_length, sheet_width, thickness, kerf, sheet_rate, band_rate, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, workshopId, clean(customer, 40), clean(title, 60),
    prev?.sheet_length ?? 2440, prev?.sheet_width ?? 1220, prev?.thickness ?? 18, prev?.kerf ?? 3, prev?.sheet_rate ?? null, prev?.band_rate ?? null, now(), now());
  return id;
}
const clean = (s, n) => { const v = String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n); return v || null; };

export function listJobs(db, workshopId) {
  return db.prepare(`SELECT j.*, (SELECT COALESCE(SUM(qty), 0) FROM parts p WHERE p.job_id = j.id AND p.removed_at IS NULL) AS pieces
    FROM jobs j WHERE workshop_id = ? ORDER BY updated_at DESC LIMIT 50`).all(workshopId);
}

export function getJob(db, workshopId, jobId) {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ? AND workshop_id = ?').get(String(jobId ?? ''), workshopId);
  if (!job) throw new StoreError('not_found', 'Job not found.', 404);
  return job;
}

export function jobParts(db, jobId) {
  return db.prepare('SELECT * FROM parts WHERE job_id = ? AND removed_at IS NULL ORDER BY seq').all(jobId)
    .map(p => ({ ...p, grain_lock: Boolean(p.grain_lock), edge_band: Boolean(p.edge_band) }));
}

// The full picture for a job: parts, cut plan, materials and cost.
export function jobView(db, workshopId, jobId) {
  const job = getJob(db, workshopId, jobId);
  const parts = jobParts(db, jobId);
  const plan = pack(parts, { length: job.sheet_length, width: job.sheet_width }, job.kerf);
  const band = edgeBandMetres(parts);
  const cost = {
    sheets: job.sheet_rate ? plan.sheets_used * job.sheet_rate : null,
    band: job.band_rate && band ? Math.round(band * job.band_rate) : null,
  };
  cost.total = cost.sheets == null && cost.band == null ? null : (cost.sheets ?? 0) + (cost.band ?? 0);
  return { job, parts, plan, edge_band_m: band, cost };
}

// ---------- proposals ----------
// Check a parsed sentence against the job and describe exactly what would change. Nothing is written here.
export function prepare(db, workshopId, jobId, parsed) {
  const job = jobId ? getJob(db, workshopId, jobId) : null;
  const parts = job ? jobParts(db, job.id) : [];
  const out = { intent: parsed.intent, question: parsed.question ?? null, changes: [], ready: false };
  if (parsed.intent !== 'actions') return out;
  for (const a of (Array.isArray(parsed.actions) ? parsed.actions : []).slice(0, 20)) {
    if (!a || typeof a !== 'object') continue;
    const c = { ...a, issues: [] };
    if (a.type === 'new_job') { out.changes.push(c); continue; }
    if (!job) { c.issues.push('no_job'); out.changes.push(c); continue; }
    if (a.type === 'add_parts') {
      // never trust the phone: re-check every number (the card may have been edited, or the request forged)
      const list = Array.isArray(a.parts) ? a.parts.slice(0, 50) : [];
      if (!list.length) c.issues.push('unit');
      const existing = parts.reduce((s, p) => s + p.qty, 0);
      c.parts = list.map(raw => {
        const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
        const p = { label: typeof raw.label === 'string' ? raw.label.slice(0, 40) : null, length_mm: num(raw.length_mm), width_mm: num(raw.width_mm),
          qty: num(raw.qty), grain_lock: Boolean(raw.grain_lock), heard: typeof raw.heard === 'string' ? raw.heard : null,
          raw: raw.raw && typeof raw.raw === 'object' ? { a: num(raw.raw.a), b: num(raw.raw.b) } : { a: null, b: null },
          ...(Number.isInteger(raw.maybe_inch) ? { maybe_inch: raw.maybe_inch } : {}) };
        const issues = (Array.isArray(raw.issues) ? raw.issues : []).filter(i => typeof i === 'string').slice(0, 10);
        const okLen = (v) => Number.isFinite(v) && v >= 20 && v <= 5000;
        if (p.length_mm == null || p.width_mm == null) issues.push('unit');
        else if (!okLen(p.length_mm) || !okLen(p.width_mm)) issues.push('too_small');
        if (!Number.isInteger(p.qty) || p.qty < 1 || p.qty > 200) issues.push('qty');
        if (okLen(p.length_mm)) p.length_mm = Math.round(p.length_mm);
        if (okLen(p.width_mm)) p.width_mm = Math.round(p.width_mm);
        const L = Math.max(p.length_mm ?? 0, p.width_mm ?? 0), W = Math.min(p.length_mm ?? 0, p.width_mm ?? 0);
        if (p.length_mm != null && p.width_mm != null) {
          if (p.length_mm < 20 || p.width_mm < 20) issues.push('too_small');
          const fits = p.grain_lock ? p.length_mm <= job.sheet_length && p.width_mm <= job.sheet_width : L <= job.sheet_length && W <= job.sheet_width;
          if (!fits) issues.push('too_big');
        }
        return { ...p, issues: [...new Set(issues)] };
      });
      if (existing + c.parts.reduce((s, p) => s + (Number.isInteger(p.qty) ? p.qty : 0), 0) > 600) c.issues.push('too_many');
      c.issues = [...new Set([...c.issues, ...c.parts.flatMap(p => p.issues)])];
    }
    if (a.type === 'remove_last') {
      const last = parts[parts.length - 1];
      if (!last) c.issues.push('nothing_to_remove'); else c.target = summary(last);
    }
    if (a.type === 'remove_label' || a.type === 'set_qty') {
      const hits = findByLabel(parts, a.label);
      if (!hits.length) c.issues.push('label_not_found');
      else if (hits.length > 1) { c.issues.push('label_ambiguous'); c.candidates = hits.map(summary); }
      else c.target = summary(hits[0]);
      if (a.type === 'set_qty' && (!Number.isInteger(a.qty) || a.qty < 1 || a.qty > 200)) c.issues.push('qty');
    }
    if (a.type === 'set_sheet') { c.length_mm = Number(a.length_mm); c.width_mm = Number(a.width_mm); if (!(c.length_mm >= 300 && c.length_mm <= 3700 && c.width_mm >= 300 && c.width_mm <= c.length_mm)) c.issues.push('sheet'); }
    if (a.type === 'set_kerf') { c.mm = Number(a.mm); if (!(c.mm >= 0 && c.mm <= 10)) c.issues.push('kerf'); }
    if (a.type === 'set_thickness') { c.mm = Number(a.mm); if (!(c.mm >= 3 && c.mm <= 50)) c.issues.push('thickness'); }
    if (a.type === 'set_rate' || a.type === 'set_band_rate') { c.rupees = Number(a.rupees); if (!(c.rupees > 0 && c.rupees <= 50000)) c.issues.push('rate'); }
    if (a.type === 'set_qty') c.qty = Number(a.qty);
    if (a.type === 'edge_band') c.on = Boolean(a.on);
    if (!['new_job', 'add_parts', 'remove_last', 'remove_label', 'set_qty', 'set_sheet', 'set_thickness', 'set_kerf', 'set_rate', 'set_band_rate', 'edge_band'].includes(a.type)) c.issues.push('unknown');
    out.changes.push(c);
  }
  // "too_big" and "assumed_feet" are shown but don't block: the carpenter can see and decide.
  // A size we couldn't pin down, a missing target, or an out-of-range value blocks confirm.
  const blocking = new Set(['unit', 'qty', 'unclear', 'too_small', 'too_many', 'unknown', 'no_job', 'nothing_to_remove', 'label_not_found', 'label_ambiguous', 'sheet', 'kerf', 'thickness', 'rate']);
  out.ready = out.changes.length > 0 && out.changes.every(c => !c.issues.some(i => blocking.has(i)));
  return out;
}

const summary = (p) => ({ id: p.id, label: p.label, length_mm: p.length_mm, width_mm: p.width_mm, qty: p.qty });
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function findByLabel(parts, label) {
  const q = norm(label);
  const exact = parts.filter(p => norm(p.label) === q);
  if (exact.length) return exact;
  return parts.filter(p => p.label && (norm(p.label).includes(q) || q.includes(norm(p.label))));
}

// Apply a confirmed proposal. Re-prepares server-side, so a stale or tampered card is never trusted.
export function applyActions(db, workshopId, jobId, parsed, { source = 'voice', transcript = null } = {}) {
  return tx(db, () => {
    const prepared = prepare(db, workshopId, jobId, parsed);
    if (!prepared.ready) throw new StoreError('not_ready', 'Something is unclear. Please fix the highlighted line.');
    let job = jobId ? getJob(db, workshopId, jobId) : null;
    const done = [];
    for (const c of prepared.changes) {
      if (c.type === 'new_job') { const id = createJob(db, workshopId, { customer: c.customer }); job = getJob(db, workshopId, id); done.push({ type: 'new_job', job_id: id }); continue; }
      if (c.type === 'add_parts') {
        let seq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM parts WHERE job_id = ?').get(job.id).m;
        for (const p of c.parts) {
          db.prepare('INSERT INTO parts (id, job_id, seq, label, length_mm, width_mm, qty, grain_lock, heard) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(newId('p'), job.id, ++seq, p.label, p.length_mm, p.width_mm, p.qty, p.grain_lock ? 1 : 0, clean(p.heard, 200));
        }
        done.push({ type: 'add_parts', count: c.parts.length });
      }
      if (c.type === 'remove_last' || c.type === 'remove_label') { db.prepare('UPDATE parts SET removed_at = ? WHERE id = ?').run(now(), c.target.id); done.push({ type: 'removed', label: c.target.label }); }
      if (c.type === 'set_qty') { db.prepare('UPDATE parts SET qty = ? WHERE id = ?').run(c.qty, c.target.id); done.push({ type: 'qty', label: c.target.label, qty: c.qty }); }
      if (c.type === 'set_sheet') db.prepare('UPDATE jobs SET sheet_length = ?, sheet_width = ? WHERE id = ?').run(c.length_mm, c.width_mm, job.id);
      if (c.type === 'set_thickness') db.prepare('UPDATE jobs SET thickness = ? WHERE id = ?').run(Math.round(c.mm), job.id);
      if (c.type === 'set_kerf') db.prepare('UPDATE jobs SET kerf = ? WHERE id = ?').run(c.mm, job.id);
      if (c.type === 'set_rate') db.prepare('UPDATE jobs SET sheet_rate = ? WHERE id = ?').run(Math.round(c.rupees), job.id);
      if (c.type === 'set_band_rate') db.prepare('UPDATE jobs SET band_rate = ? WHERE id = ?').run(Math.round(c.rupees), job.id);
      if (c.type === 'edge_band') db.prepare('UPDATE parts SET edge_band = ? WHERE job_id = ? AND removed_at IS NULL').run(c.on ? 1 : 0, job.id);
      if (c.type.startsWith('set_') || c.type === 'edge_band') done.push({ type: c.type });
    }
    if (job) {
      db.prepare('UPDATE jobs SET version = version + 1, updated_at = ? WHERE id = ?').run(now(), job.id);
      db.prepare('INSERT INTO events (job_id, at, source, transcript, detail) VALUES (?, ?, ?, ?, ?)').run(job.id, now(), source, clean(transcript, 500), JSON.stringify({ done }));
    }
    return { job_id: job?.id ?? null, done };
  });
}

// Direct edits from the parts list (tap to fix a line).
export function editPart(db, workshopId, jobId, partId, input) {
  const job = getJob(db, workshopId, jobId);
  const p = db.prepare('SELECT * FROM parts WHERE id = ? AND job_id = ? AND removed_at IS NULL').get(String(partId), job.id);
  if (!p) throw new StoreError('not_found', 'Part not found.', 404);
  if (input.remove) { db.prepare('UPDATE parts SET removed_at = ? WHERE id = ?').run(now(), p.id); }
  else {
    const n = (v, lo, hi, label) => { const x = Number(v); if (!Number.isFinite(x) || x < lo || x > hi) throw new StoreError('invalid', `${label} out of range.`); return Math.round(x); };
    db.prepare('UPDATE parts SET label = ?, length_mm = ?, width_mm = ?, qty = ?, grain_lock = ?, edge_band = ? WHERE id = ?').run(
      input.label !== undefined ? clean(input.label, 40) : p.label,
      input.length_mm !== undefined ? n(input.length_mm, 20, 5000, 'Length') : p.length_mm,
      input.width_mm !== undefined ? n(input.width_mm, 20, 5000, 'Width') : p.width_mm,
      input.qty !== undefined ? n(input.qty, 1, 200, 'Quantity') : p.qty,
      input.grain_lock !== undefined ? (input.grain_lock ? 1 : 0) : p.grain_lock,
      input.edge_band !== undefined ? (input.edge_band ? 1 : 0) : p.edge_band, p.id);
  }
  db.prepare('UPDATE jobs SET version = version + 1, updated_at = ? WHERE id = ?').run(now(), job.id);
}

export function updateJob(db, workshopId, jobId, input) {
  const job = getJob(db, workshopId, jobId);
  db.prepare('UPDATE jobs SET customer = ?, title = ?, updated_at = ?, version = version + 1 WHERE id = ?')
    .run(input.customer !== undefined ? clean(input.customer, 40) : job.customer, input.title !== undefined ? clean(input.title, 60) : job.title, now(), job.id);
}

export function deleteJob(db, workshopId, jobId) {
  const job = getJob(db, workshopId, jobId);
  db.prepare('DELETE FROM jobs WHERE id = ?').run(job.id);
}

// A ready-made wardrobe job so anyone (judges with no keys) sees a full plan in one tap.
export function seedSampleJob(db, workshopId) {
  const id = createJob(db, workshopId, { customer: 'Sharma ji', title: 'Almari (sample)' });
  // a 3-foot wardrobe as a carpenter would say it (feet-inch), converted to mm
  const ftin = (ft, inch = 0) => Math.round((ft * 12 + inch) * 25.4);
  const rows = [
    ['Side Panel', ftin(6), ftin(1, 10), 2, 1], ['Top / Bottom', ftin(2, 11), ftin(1, 10), 2, 0], ['Shelf', ftin(2, 10), ftin(1, 9), 4, 0],
    ['Darwaza', ftin(6), ftin(1, 5.5), 2, 1], ['Back Patti', ftin(2, 10), ftin(0, 4), 3, 0],
  ];
  rows.forEach(([label, l, w, q, g], i) => db.prepare('INSERT INTO parts (id, job_id, seq, label, length_mm, width_mm, qty, grain_lock, heard) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(newId('p'), id, i + 1, label, l, w, q, g, 'sample'));
  db.prepare('UPDATE jobs SET sheet_rate = 3200 WHERE id = ?').run(id);
  return id;
}

export function history(db, jobId) {
  return db.prepare('SELECT at, source, transcript, detail FROM events WHERE job_id = ? ORDER BY id DESC LIMIT 30').all(jobId).map(e => ({ ...e, detail: JSON.parse(e.detail) }));
}
