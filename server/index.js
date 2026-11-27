// Barhai Cut — HTTP server (Node standard library only).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import * as S from './store.js';
import { parseUtterance } from './parser.js';
import { transcribe, speak, voiceStatus, VoiceError } from './voice.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, '..', 'public');
// optional .env (keys are never required)
try { for (const line of fs.readFileSync(path.join(ROOT, '..', '.env'), 'utf8').split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); } } catch { /* no .env */ }

const PORT = Number(process.env.PORT || 3000);
const db = S.openStore();
const COOKIE = 'bc_ws';
const MAX_BODY = 6 * 1024 * 1024;

const ip = (req) => {
  const hdr = String(process.env.CLIENT_IP_HEADER || '').toLowerCase();
  if (hdr && req.headers[hdr]) return String(req.headers[hdr]).split(',')[0].trim();
  return String(req.socket.remoteAddress || '');
};
const hits = new Map();
function limit(key, max, ms) {
  const t = Date.now(), h = (hits.get(key) || []).filter(x => t - x < ms);
  if (h.length >= max) throw new S.StoreError('rate', 'Too many requests. Please wait a little.', 429);
  h.push(t); hits.set(key, h);
}
const HOUR = 3600_000;

const safeDecode = (v) => { try { return decodeURIComponent(v || ''); } catch { return ''; } };   // one bad cookie must not break every request
function cookies(req) { return Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(([k]) => k).map(([k, v]) => [k, safeDecode(v)])); }
// No accounts: each phone gets its own private workshop, remembered by a cookie.
function workshop(req, res) {
  const have = cookies(req)[COOKIE];
  // a new private workshop per phone; creating one is rate-limited per IP so a script can't fill the database
  if (!have || !S.workshopExists(db, have)) limit(`ws-new:${ip(req)}`, 60, HOUR);
  const id = S.ensureWorkshop(db, have);
  if (id !== have) {
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('set-cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${secure}`);
  }
  return id;
}

async function body(req, raw = false) {
  if (!raw) {
    // JSON only, and same-site when the browser says where it came from
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) throw new S.StoreError('content_type', 'Send JSON.', 415);
    const origin = req.headers.origin;
    if (origin) { let ok = false; try { ok = new URL(origin).host === req.headers.host; } catch { /* bad origin */ } if (!ok) throw new S.StoreError('origin', 'Cross-site request refused.', 403); }
  }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw new S.StoreError('too_large', 'Upload too large.', 413); chunks.push(c); }
  const buf = Buffer.concat(chunks);
  if (raw) return buf;
  if (!buf.length) return {};
  let v; try { v = JSON.parse(buf.toString('utf8')); } catch { throw new S.StoreError('json', 'Invalid JSON.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new S.StoreError('json', 'Expected a JSON object.');
  return v;
}
function send(res, status, data, headers = {}) {
  if (Buffer.isBuffer(data)) { res.writeHead(status, { 'content-type': 'application/octet-stream', ...headers }); return res.end(data); }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

const applied = new Map();   // note_id → result (a double tap applies once)

const routes = [
  ['GET', /^\/api\/health$/, () => ({ ok: true, voice: voiceStatus() })],
  ['GET', /^\/api\/me$/, (req, res) => ({ workshop: workshop(req, res), voice: voiceStatus() })],
  ['GET', /^\/api\/jobs$/, (req, res) => ({ jobs: S.listJobs(db, workshop(req, res)) })],
  ['POST', /^\/api\/jobs$/, async (req, res) => { const b = await body(req); return { id: S.createJob(db, workshop(req, res), b) }; }],
  ['POST', /^\/api\/jobs\/sample$/, (req, res) => { const ws = workshop(req, res); limit(`sample:${ws}`, 20, HOUR); return { id: S.seedSampleJob(db, ws) }; }],
  ['GET', /^\/api\/jobs\/([\w-]+)$/, (req, res, m) => { const ws = workshop(req, res); return { ...S.jobView(db, ws, m[1]), history: S.history(db, m[1]) }; }],
  ['PATCH', /^\/api\/jobs\/([\w-]+)$/, async (req, res, m) => { S.updateJob(db, workshop(req, res), m[1], await body(req)); return { ok: true }; }],
  ['DELETE', /^\/api\/jobs\/([\w-]+)$/, (req, res, m) => { S.deleteJob(db, workshop(req, res), m[1]); return { ok: true }; }],
  ['PATCH', /^\/api\/jobs\/([\w-]+)\/parts\/([\w-]+)$/, async (req, res, m) => { S.editPart(db, workshop(req, res), m[1], m[2], await body(req)); return { ok: true }; }],
  ['GET', /^\/api\/jobs\/([\w-]+)\/version$/, (req, res, m) => ({ version: S.getJob(db, workshop(req, res), m[1]).version })],

  // speak → card: parse the sentence and say exactly what would change; nothing is saved
  ['POST', /^\/api\/understand$/, async (req, res) => {
    const ws = workshop(req, res);
    limit(`parse:${ip(req)}`, 600, HOUR);
    const b = await body(req);
    const text = String(b.text ?? '').slice(0, 600);
    const jobId = b.job_id ? S.getJob(db, ws, b.job_id).id : null;   // only your own jobs
    const parsed = parseUtterance(text);
    return { text, parsed, proposal: S.prepare(db, ws, jobId, parsed) };
  }],
  // confirm: the server re-checks the (possibly edited) actions before writing
  ['POST', /^\/api\/apply$/, async (req, res) => {
    const ws = workshop(req, res);
    const b = await body(req);
    const key = b.note_id ? `${ws}:${String(b.note_id).slice(0, 64)}` : null;
    if (key && applied.has(key)) return { ...applied.get(key), repeated: true };
    const parsed = { intent: 'actions', actions: Array.isArray(b.actions) ? b.actions.slice(0, 20) : [] };
    const result = S.applyActions(db, ws, b.job_id || null, parsed, { source: ['voice', 'typed', 'browser_mic', 'sample'].includes(b.source) ? b.source : 'typed', transcript: b.text });
    if (key) { applied.set(key, result); setTimeout(() => applied.delete(key), 30 * 60_000).unref(); }
    return result;
  }],
  ['POST', /^\/api\/stt$/, async (req, res) => {
    const ws = workshop(req, res);
    limit(`stt:${ws}`, 120, HOUR); limit(`stt-ip:${ip(req)}`, 300, HOUR);
    const audio = await body(req, true);
    const jobId = new URL(req.url, 'http://x').searchParams.get('job');
    const labels = jobId ? S.jobParts(db, S.getJob(db, ws, jobId).id).map(p => p.label).filter(Boolean) : [];
    return transcribe(audio, String(req.headers['content-type'] || 'audio/webm'), labels);
  }],
  ['POST', /^\/api\/tts$/, async (req, res) => {
    const ws = workshop(req, res);
    limit(`tts:${ws}`, 120, HOUR);
    const b = await body(req);
    const wav = await speak(String(b.text ?? '').slice(0, 1200), b.lang === 'en' ? 'en-IN' : 'hi-IN');
    return { __raw: wav };
  }],
];

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2' };
function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'bad_url' }); }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, { error: 'not_found' });
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': rel === '/sw.js' ? 'no-cache' : 'public, max-age=300' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, { error: 'bad_url' }); }
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('permissions-policy', 'microphone=(self)');
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
  const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
  if (!route) return send(res, 404, { error: 'not_found' });
  try {
    const out = await route[2](req, res, url.pathname.match(route[1]));
    if (out?.__raw) return send(res, 200, out.__raw, { 'content-type': 'audio/wav' });
    send(res, 200, out);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500 && !(err instanceof VoiceError)) console.error(err);
    send(res, status, { error: err.code || 'server_error', message: status === 500 ? 'Something went wrong. Please try again.' : err.message });
  }
});

process.on('unhandledRejection', (e) => console.error('unhandled', e));
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { server.close(() => { try { db.close(); } catch { /* closed */ } process.exit(0); }); setTimeout(() => process.exit(0), 4000).unref(); });

server.listen(PORT, () => {
  console.log(`Barhai Cut running on http://localhost:${PORT}`);
  console.log(`Speech (Sarvam): ${voiceStatus().sarvam ? 'on' : 'key not set → phone mic / typing'} · Measurements: built-in Hindi parser (no key needed)`);
});

