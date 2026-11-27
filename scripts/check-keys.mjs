// One-minute check that SARVAM_API_KEY works: Sarvam reads a size aloud in Hindi, Sarvam transcribes it back,
// and the built-in parser reads the size. Uses a few paise of credit.   npm run check-keys
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }
const { voiceStatus, speak, transcribe } = await import('../server/voice.js');
const { parseUtterance } = await import('../server/parser.js');
const ms = (t0) => `${Math.round(performance.now() - t0)} ms`;
if (!voiceStatus().sarvam) { console.log('SARVAM_API_KEY not set: the app runs keyless (phone mic / typing; the size parser never needs a key).'); process.exit(0); }
let t0 = performance.now();
try {
  const wav = await speak('अलमारी का दरवाज़ा दो फुट छह इंच बाय छह फुट, दो पीस', 'hi-IN');
  console.log(`✓ Sarvam read-aloud: ${wav.length} bytes in ${ms(t0)}`);
  t0 = performance.now();
  const r = await transcribe(wav, 'audio/wav', []);
  console.log(`✓ Sarvam speech-to-text: "${r.transcript}" in ${ms(t0)}`);
  const p = parseUtterance(r.transcript);
  const part = p.actions?.[0]?.parts?.[0];
  console.log(part ? `  → ${part.label ?? 'Part'} ${part.length_mm} × ${part.width_mm} mm × ${part.qty}${part.issues.length ? ` (asks: ${part.issues.join(', ')})` : ''}` : `  → ${p.intent} (${p.question})`);
  const good = part && Math.abs(part.length_mm - 762) <= 3 && Math.abs(part.width_mm - 1829) <= 3 && part.qty === 2;
  console.log(good ? '✓ Understood correctly: 762 × 1829 mm × 2' : '✗ Not the expected 762 × 1829 mm × 2 (see above)');
  process.exitCode = good ? 0 : 1;
} catch (e) { console.log(`✗ Sarvam: ${e.message}`); process.exitCode = 1; }
