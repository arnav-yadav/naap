// Capture key screens (light + dark). Start the server, then: BASE=http://localhost:3090 node test/screens.mjs <outDir>
import { Chrome } from './chrome.mjs';
import { mkdir } from 'node:fs/promises';
const BASE = process.env.BASE || 'http://localhost:3090';
const OUT = process.argv[2] || 'test/screens';
const MODES = (process.argv[3] || 'both') === 'both' ? ['light', 'dark'] : [process.argv[3]];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await mkdir(OUT, { recursive: true });
for (const mode of MODES) {
  const c = await Chrome.start();
  try {
    await c.viewport(390, 844, true);
    await c.page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
    await c.navigate(BASE);
    await c.wait('Boolean(document.querySelector("[data-action=sample]"))');
    await sleep(500); await c.screenshot(`${OUT}/${mode}-01-home.png`);
    await c.click('[data-action=sample]');
    await c.wait('Boolean(document.querySelector(".sheet-card"))');
    await sleep(500); await c.screenshot(`${OUT}/${mode}-02-plan.png`);
    await c.evaluate('window.scrollTo(0, 700)'); await sleep(300); await c.screenshot(`${OUT}/${mode}-03-parts.png`);
    await c.evaluate('window.scrollTo(0, 0)');
    await c.input('.speakbar input', 'kitchen shutter sava do foot by saade teen foot, 6 piece, grain seedha');
    await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
    await c.wait('Boolean(document.querySelector(".sheet .change"))'); await sleep(500);
    await c.screenshot(`${OUT}/${mode}-04-card.png`);
    await c.click('[data-action=confirm]');
    await c.wait('!document.querySelector(".sheet .change")'); await sleep(800);
    await c.screenshot(`${OUT}/${mode}-05-after.png`);
    await c.input('.speakbar input', '36 by 24 teen');
    await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
    await c.wait('Boolean(document.querySelector(".sheet .change"))'); await sleep(500);
    await c.screenshot(`${OUT}/${mode}-06-unit-question.png`);
    console.log(mode, 'errors', c.errors.length, c.errors.map(e => e.exception?.description || e.text).join(' | ').slice(0, 400));
  } finally { await c.close(); }
}
