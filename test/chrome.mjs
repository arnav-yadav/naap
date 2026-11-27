import { spawn } from 'node:child_process';
import { mkdtemp, readdir, access, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

export class Chrome {
  constructor(process, profile) {
    this.process = process; this.profile = profile; this.buffer = ''; this.sequence = 0; this.pending = new Map(); this.waiters = []; this.errors = []; this.stderr = '';
    process.stderr.on('data', data => { this.stderr = (this.stderr + data.toString()).slice(-16000); });
    process.stdio[3].on('error', () => {});
    process.stdio[4].on('data', data => {
      this.buffer += data.toString(); let end;
      while ((end = this.buffer.indexOf('\0')) >= 0) {
        const raw = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1);
        if (!raw) continue;
        const message = JSON.parse(raw);
        if (message.id) {
          const pending = this.pending.get(message.id);
          if (pending) { clearTimeout(pending.timer); this.pending.delete(message.id); message.error ? pending.reject(new Error(message.error.message)) : pending.resolve(message.result); }
        } else {
          if (message.method === 'Runtime.exceptionThrown') this.errors.push(message.params.exceptionDetails);
          for (const waiter of this.waiters.slice()) if (waiter.method === message.method && (!waiter.session || waiter.session === message.sessionId)) { this.waiters.splice(this.waiters.indexOf(waiter), 1); clearTimeout(waiter.timer); waiter.resolve(message.params); }
        }
      }
    });
    process.on('exit', () => { for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(`Browser exited: ${this.stderr.slice(-1200)}`)); } this.pending.clear(); });
  }
  static async start() {
    let binary = process.env.DABBA_BROWSER_BINARY;
    if (!binary) {
      const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
      const entries = await readdir(cache).catch(() => []);
      const versions = entries.filter(name => name.startsWith('chromium_headless_shell-')).sort((a, b) => Number(b.split('-').at(-1)) - Number(a.split('-').at(-1)));
      for (const version of versions) {
        const candidate = path.join(cache, version, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
        try { await access(candidate); binary = candidate; break; } catch {}
      }
      binary ??= '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    }
    const profile = await mkdtemp(path.join(tmpdir(), 'dabbadesk-browser-'));
    const child = spawn(binary, ['--headless=new', '--no-sandbox', '--single-process', '--no-zygote', '--in-process-gpu', '--disable-gpu', '--disable-software-rasterizer', '--no-first-run', '--no-default-browser-check', '--password-store=basic', '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    const chrome = new Chrome(child, profile);
    try {
      chrome.version = await chrome.send('Browser.getVersion');
      const target = await chrome.send('Target.createTarget', { url: 'about:blank' });
      const attached = await chrome.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
      chrome.session = attached.sessionId;
      await chrome.page('Runtime.enable'); await chrome.page('Page.enable');
      return chrome;
    } catch (error) { await chrome.close(); throw error; }
  }
  send(method, params = {}, sessionId) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 12000);
      this.pending.set(id, { resolve, reject, timer });
      this.process.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });
  }
  page(method, params = {}) { return this.send(method, params, this.session); }
  event(method) {
    return new Promise((resolve, reject) => {
      const waiter = { method, session: this.session, resolve, timer: setTimeout(() => { this.waiters.splice(this.waiters.indexOf(waiter), 1); reject(new Error(`No event: ${method}`)); }, 12000) };
      this.waiters.push(waiter);
    });
  }
  async navigate(url) { const loaded = this.event('Page.loadEventFired'); await this.page('Page.navigate', { url }); await loaded; await this.wait('Boolean(document.querySelector("#app button, #app input"))'); }
  async reload() { const loaded = this.event('Page.loadEventFired'); await this.page('Page.reload'); await loaded; await this.wait('Boolean(document.querySelector("#app button, #app input"))'); }
  async evaluate(expression) {
    const result = await this.page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  async wait(condition) {
    const end = Date.now() + 6000;
    while (Date.now() < end) { if (await this.evaluate(condition)) return; await new Promise(resolve => setTimeout(resolve, 30)); }
    throw new Error(`Condition did not become true: ${condition}`);
  }
  async input(selector, value) {
    await this.evaluate(`(() => { const element=document.querySelector(${JSON.stringify(selector)}); if(!element) throw Error('Missing input'); element.value=${JSON.stringify(String(value))}; element.dispatchEvent(new Event('input',{bubbles:true})); element.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  }
  async click(selector) {
    await this.evaluate(`(() => { const element=document.querySelector(${JSON.stringify(selector)}); if(!element) throw Error('Missing control '+${JSON.stringify(selector)}); if(element.disabled) throw Error('Disabled control '+${JSON.stringify(selector)}); element.click(); return true; })()`);
  }
  async text(selector) { return this.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`); }
  async screenshot(filename) { const result = await this.page('Page.captureScreenshot', { format: 'png' }); await writeFile(filename, Buffer.from(result.data, 'base64')); }
  async viewport(width, height, mobile = false) { await this.page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); }
  async newTab(url) {
    const target = await this.send('Target.createTarget', { url: 'about:blank' });
    const attached = await this.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const previous = this.session; this.session = attached.sessionId;
    try { await this.page('Runtime.enable'); await this.page('Page.enable'); await this.navigate(url); }
    finally { this.session = previous; }
    return { targetId: target.targetId, session: attached.sessionId };
  }
  async inTab(tab, action) { const previous = this.session; this.session = tab.session; try { return await action(); } finally { this.session = previous; } }
  async closeTab(tab) { await this.send('Target.closeTarget', { targetId: tab.targetId }); }
  async close() {
    if (this.process.exitCode === null) { const exited = new Promise(resolve => this.process.once('exit', resolve)); this.process.kill(); await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]); }
    await rm(this.profile, { recursive: true, force: true }).catch(() => {});
  }
}
