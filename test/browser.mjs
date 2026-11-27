// End-to-end in headless Chrome. Start the server, then: BASE=http://localhost:3090 node test/browser.mjs
import { Chrome } from './chrome.mjs';
const BASE = process.env.BASE || 'http://localhost:3090';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
const type = async (c, text) => {
  await c.input('.speakbar input', text);
  await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
  await c.wait(`(document.querySelector(".said p")?.textContent || "").includes(${JSON.stringify(text.slice(0, 12))})`);
  await sleep(150);
};
const sheets = (c) => c.evaluate('Number(document.querySelector(".summary .big").textContent)');

const c = await Chrome.start();
try {
  await c.viewport(390, 844, true);
  await c.navigate(BASE);
  await c.wait('Boolean(document.querySelector("[data-action=sample]"))');
  check('home opens without any key', true);
  check('mic is on the home screen', await c.evaluate('Boolean(document.querySelector(".speakbar .mic"))'));
  await c.click('[data-action=new-job]');
  await c.wait('Boolean(document.querySelector(".summary"))');
  check('new job shows example sentences', (await c.evaluate('document.querySelectorAll(".say-chips button").length')) === 3);

  await type(c, 'almari ka darwaza do foot chhe inch by chhe foot, do piece');
  check('card reads back feet-inch and mm', /2' 6" × 6'/.test(await c.text('.sheet .change')) && /762 × 1829 mm/.test(await c.text('.sheet .change')));
  await c.click('[data-action=confirm]');
  await c.wait('Boolean(document.querySelector(".sheet-card"))');
  check('confirm draws the cut plan: two 2\'6" doors side by side are 5 ft > 4 ft, so 2 sheets', (await sheets(c)) === 2);

  await type(c, '36 by 24 teen');
  check('unclear unit asks and blocks confirm', /Inch hai ya cm/.test(await c.text('.sheet')) && !(await c.evaluate('Boolean(document.querySelector("[data-action=confirm]"))')) && /Pehle unit chuniye/.test(await c.text('.sheet')));
  await c.evaluate('document.querySelector("[data-action=unit][data-unit=in]").click()');
  await sleep(150);
  check('choosing inch converts and enables confirm', /914 × 610 mm/.test(await c.text('.sheet .change')) && await c.evaluate('Boolean(document.querySelector("[data-action=confirm]"))'));
  await c.click('[data-action=confirm]');
  await c.wait('document.querySelectorAll(".part").length === 2');
  check('second part added', true);

  await type(c, 'pichla hata do');
  check('undo card names the part', /Hatao/.test(await c.text('.sheet .change')));
  await c.click('[data-action=confirm]');
  await c.wait('document.querySelectorAll(".part").length === 1');
  check('undo removed the last part', true);

  await type(c, 'sheet ka rate teen hazaar do sau');
  await c.click('[data-action=confirm]');
  await c.wait('/₹3,200/.test(document.querySelector(".specs").textContent)');
  check('rate by voice → cost = sheets × rate', (await c.text('.stats')).includes(`₹${((await sheets(c)) * 3200).toLocaleString('en-IN')}`));

  await type(c, 'nau foot by do foot');
  check('too-big part warned on the card', /sheet se bada/i.test(await c.text('.sheet')));
  await c.click('[data-action=close]');

  await c.click('[data-action=home]');
  await c.wait('document.querySelectorAll(".job").length >= 1');
  await c.click('[data-action=sample]');
  await c.wait('document.querySelectorAll(".sheet-card").length >= 2');
  check('sample wardrobe plan has several sheets', (await sheets(c)) >= 2);
  check('no JS errors', c.errors.length === 0, c.errors.map(e => e.exception?.description || e.text).join(' | ').slice(0, 300));
} catch (err) {
  check('flow completed', false, err.message);
} finally { await c.close(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} browser checks passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
