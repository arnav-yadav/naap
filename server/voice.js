// Sarvam speech-to-text and read-aloud. Optional: without SARVAM_API_KEY the app uses the browser's
// own speech recognition / voice, or typing. The measurement grammar itself never needs an AI.
const env = (k) => (process.env[k] || '').trim();

export class VoiceError extends Error { constructor(code, message, status = 502) { super(message); this.code = code; this.status = status; } }
export const voiceStatus = () => ({ sarvam: Boolean(env('SARVAM_API_KEY')) });

// Carpentry words Sarvam should not "correct" into common words.
const KEYTERMS = ['sava', 'sadhe', 'paune', 'dhai', 'dedh', 'foot', 'inch', 'ply', 'plywood', 'shelf', 'darwaza', 'almari', 'shutter', 'drawer',
  'kerf', 'edge banding', 'patti', 'by', 'piece', 'chaudai', 'lambai', 'grain', 'side panel', 'headboard', 'mm'];

export async function transcribe(audio, mimeType, labels = []) {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new VoiceError('key_not_set', 'Speech key not set (SARVAM_API_KEY). Use the phone mic button or type the size.', 503);
  if (!audio?.length) throw new VoiceError('empty_audio', 'No audio received.', 400);
  const ext = /ogg|opus/.test(mimeType) ? 'ogg' : /mp4|m4a|aac/.test(mimeType) ? 'm4a' : /mpeg|mp3/.test(mimeType) ? 'mp3' : /wav/.test(mimeType) ? 'wav' : 'webm';
  const terms = [...new Set([...labels, ...KEYTERMS].map(x => String(x).slice(0, 64)))].slice(0, 50);
  const attempt = async (withTerms) => {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mimeType || 'audio/webm' }), `size.${ext}`);
    form.append('model', env('SARVAM_STT_MODEL') || 'saaras:v4');
    form.append('mode', env('SARVAM_STT_MODE') || 'codemix');
    form.append('language_code', 'unknown');
    if (withTerms) form.append('keyterms', JSON.stringify(terms));
    return fetch('https://api.sarvam.ai/speech-to-text', { method: 'POST', headers: { 'api-subscription-key': key }, body: form, signal: AbortSignal.timeout(45000) });
  };
  let res = await attempt(true);
  if (res.status === 400 || res.status === 422) { const first = await res.text(); res = await attempt(false); if (!res.ok) throw new VoiceError('stt_failed', `Speech service rejected the audio: ${first.slice(0, 200)}`); }
  if (!res.ok) throw new VoiceError('stt_failed', `Speech service error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const transcript = String(data.transcript ?? '').trim();
  if (!transcript) throw new VoiceError('stt_empty', 'Could not hear any words. Please try again.', 422);
  return { transcript, language: data.language_code ?? null };
}

export async function speak(text, lang = 'hi-IN') {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new VoiceError('key_not_set', 'Voice key not set. Using the phone’s own voice.', 503);
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST', headers: { 'api-subscription-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text: String(text).slice(0, 2400), language_code: lang, speaker: env('SARVAM_TTS_SPEAKER') || 'priya', model: env('SARVAM_TTS_MODEL') || 'bulbul:v3' }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new VoiceError('tts_failed', `Voice service error ${res.status}`);
  const b64 = (await res.json()).audios?.[0];
  if (!b64) throw new VoiceError('tts_failed', 'Voice service returned no audio.');
  return Buffer.from(b64, 'base64');
}
