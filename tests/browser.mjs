import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { questions } from '../src/survey.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const root = path.resolve(import.meta.dirname, '..');
const profile = await mkdtemp(path.join(tmpdir(), 'bucharest-survey-browser-'));
const screenshot = path.join(tmpdir(), 'bucharest-survey-v2-mobile.png');
const server = await createServer({
  root,
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'isolated-survey-submission', enforce: 'pre',
    load(id) {
      if (id.replaceAll('\\', '/').endsWith('/src/surveyRepository.js')) {
        return `import { buildResponse } from '/src/survey.js';
          window.__writes = []; window.__mode = 'success';
          export async function submitResponse(answers, email) {
            window.__writes.push(buildResponse(answers, email, 'MOCK_SERVER_TIMESTAMP'));
            if (window.__mode === 'failure') throw new Error('Simulated network failure');
            if (window.__mode === 'pending') await new Promise(resolve => { window.__acknowledge = resolve; });
            localStorage.setItem('bucharest_survey_v2_completed', 'true');
          }`;
      }
    },
  }],
});
await server.listen();
const origin = server.resolvedUrls.local[0];
const browser = spawn(process.env.SURVEY_BROWSER || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
let socket;
let nextId = 0;
const pending = new Map();
const failures = [];
const remoteRequests = [];
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }

try {
  let debugPort;
  for (let i = 0; i < 100; i++) {
    try { debugPort = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(100); }
  }
  assert.ok(debugPort, 'Edge remote debugger started');
  const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.text);
    if (message.method === 'Network.requestWillBeSent' && /^https?:/.test(message.params.request.url) && !message.params.request.url.startsWith(origin)) remoteRequests.push(message.params.request.url);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const waitFor = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await evaluate(`Boolean(${expression})`)) return; await delay(50); }
    throw new Error(`Timed out: ${expression}`);
  };
  const click = async (selector) => {
    check(await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), `exists: ${selector}`);
    await evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); element.focus(); element.click(); })()`);
    await delay(35);
  };
  const input = async (selector, value) => {
    await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await delay(35);
  };
  const heading = () => evaluate(`document.querySelector('h1')?.textContent`);
  const next = () => click('button[type="submit"]');
  const back = () => click('.navigation .back');
  const select = (q, value) => click(`#${q}-${value}`);
  const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  const reload = async () => {
    await evaluate('window.__beforeReload = true');
    await send('Page.reload');
    await waitFor(`!window.__beforeReload && window.__writes && document.querySelector('h1')`);
  };
  const layout = async (label) => {
    check(await evaluate(`(() => { const ids = [...document.querySelectorAll('[id]')].map(el => el.id); return new Set(ids).size === ids.length; })()`), `Unique control IDs: ${label}`);
    check(await evaluate('document.documentElement.scrollWidth <= innerWidth'), `No horizontal overflow: ${label}`);
    check(await evaluate(`[...document.querySelectorAll('.answer-option, .button, input[type="text"], input[type="email"]')].every(el => el.getBoundingClientRect().height >= 44)`), `Touch targets: ${label}`);
    check(await evaluate(`getComputedStyle(document.querySelector('.survey-shell'), '::before').backgroundImage.includes('map-bg.jpg')`), `Map preserved: ${label}`);
  };
  const restart = async () => {
    await evaluate('localStorage.clear()');
    await reload();
    await waitFor(`document.querySelector('.intro-screen') && window.__writes`);
    await click('.intro-screen button');
  };
  await send('Runtime.enable');
  await send('Network.enable');
  await resize(390, 844);
  await send('Page.navigate', { url: origin });
  await waitFor(`document.querySelector('.intro-screen') && window.__writes`);
  await layout('mobile intro');
  check(await evaluate(`!document.querySelector('dialog, .privacy-footer, .privacy-link, .data-notice')`), 'No modal or prominent privacy footer on intro');
  await restart();

  // Full path: native keyboard controls, all options, conditional validation, and persistence.
  await next();
  check((await heading()) === questions[0].title, 'Empty question cannot advance');
  await evaluate(`document.querySelector('input[type="radio"]').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  check(await evaluate(`document.querySelector('input[type="radio"]').checked`), 'Keyboard Space selects radio');
  await next();
  await select('q2_search_frequency', 'once'); await next();
  check(await evaluate(`document.querySelectorAll('.answer-option').length === 8`), 'Q3 all 8 options rendered');
  await select('q3_discovery_source', 'other'); await next();
  check((await heading()) === questions[2].title, 'Q3 empty other blocks next');
  await evaluate(`document.querySelector('#q3_discovery_source-other-text').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await delay(60);
  check((await heading()) === questions[2].title, 'Enter cannot bypass conditional validation');
  await input('#q3_discovery_source-other-text', 'Blog local');
  await select('q3_discovery_source', 'tiktok');
  check(await evaluate(`!document.querySelector('#q3_discovery_source-other-text')`), 'Q3 other input hidden');
  await select('q3_discovery_source', 'other');
  check(await evaluate(`document.querySelector('#q3_discovery_source-other-text').value === ''`), 'Q3 stale text cleared');
  await input('#q3_discovery_source-other-text', 'Blog local'); await next();
  await select('q4_cross_check', 'yes'); await next();
  check((await heading()) === questions[3].title, 'Q4 requires follow-up');
  await select('q4_checked_information', 'other'); await next();
  check((await heading()) === questions[3].title, 'Q4 other requires text');
  await input('#q4_checked_information-other-text', 'Accesibilitate');
  await select('q4_checked_information', 'prices_menu');
  check(await evaluate(`document.querySelector('#q4_checked_information-distance').disabled`), 'Q4 max 2 enforced');
  await layout('mobile Q4 expanded');
  await next(); await back();
  check(await evaluate(`document.querySelector('#q4_checked_information-other-text').value === 'Accesibilitate'`), 'Back preserves Q4 text');
  await select('q4_cross_check', 'no'); await select('q4_cross_check', 'yes');
  check(await evaluate(`document.querySelectorAll('.conditional-followup input:checked').length === 0`), 'Q4 stale follow-up cleared');
  await select('q4_cross_check', 'no'); await next();
  await select('q5_difficulties', 'other'); await next();
  check((await heading()) === questions[4].title, 'Q5 other requires text');
  await input('#q5_difficulties-other-text', 'Aglomerație');
  await select('q5_difficulties', 'outdated_prices');
  check(await evaluate(`document.querySelector('#q5_difficulties-hard_to_compare').disabled`), 'Q5 max 2 enforced');
  await select('q5_difficulties', 'none');
  check(await evaluate(`document.querySelectorAll('.choices input:checked').length === 1 && !document.querySelector('#q5_difficulties-other-text')`), 'Q5 none exclusive and clears other');
  await next(); await select('q6_decision_time', '5_to_15'); await next();
  for (const option of ['prices', 'atmosphere', 'distance']) await select('q7_important_information', option);
  check(await evaluate(`document.querySelector('.selection-count').textContent === '3/3 selectate' && document.querySelector('#q7_important_information-menu').disabled`), 'Q7 counter and limit');
  await resize(768, 1024); await layout('tablet Q7');
  await resize(1440, 900); await layout('desktop Q7');
  check(await evaluate(`document.documentElement.scrollHeight <= innerHeight`), 'Desktop standard question fits viewport');
  await resize(320, 740); await layout('small phone Q7');
  await next(); await back();
  check(await evaluate(`document.querySelectorAll('.choices input:checked').length === 3`), 'Back preserves multi-select');
  await next(); await select('q8_review_format', 'combination'); await next();
  await select('q9_review_history', 'no'); await next();
  await select('q10_review_motivation', 'help_others'); await next();
  check(await evaluate(`!document.querySelector('.data-notice, details, dialog, .privacy-footer, .privacy-link')`), 'No privacy section or modal on email screen');
  await layout('small phone email screen');
  await input('#email', 'invalid'); await next();
  check(await evaluate(`window.__writes.length === 0 && document.querySelector('#email') !== null`), 'Invalid email never submits');
  await input('#email', '');
  await evaluate(`window.__mode = 'failure'`); await next();
  check(await evaluate(`document.querySelector('[role="alert"]').textContent.includes('nu au putut fi salvate') && !document.querySelector('.success-screen')`), 'Failure shown, no premature success');
  await evaluate(`window.__mode = 'pending'`); await next();
  check(await evaluate(`document.querySelector('button[type="submit"]').disabled && !document.querySelector('.success-screen')`), 'Pending disables submit, awaits acknowledgment');
  await evaluate(`document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))`);
  check(await evaluate('window.__writes.length === 2'), 'Duplicate submission blocked while pending');
  await evaluate('window.__acknowledge()');
  await waitFor(`document.querySelector('.success-screen')`);
  check(await evaluate(`!('email' in window.__writes.at(-1)) && window.__writes.at(-1).surveyVersion === '2.0'`), 'Empty optional email omitted');
  await evaluate(`Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copied = text; } } });`);
  await click('.success-screen button');
  check(await evaluate(`window.__copied === location.origin + '/'`), 'Copy-link fallback');
  await evaluate(`Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { window.__shared = data; } })`);
  await click('.success-screen button');
  check(await evaluate(`window.__shared.url === location.origin + '/'`), 'Web Share path');
  await evaluate(`window.__shared = null; Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('Cancelled', 'AbortError'); } })`);
  await click('.success-screen button');
  check(await evaluate(`!window.__shared && !document.querySelector('.success-screen input')`), 'Share cancellation does not show manual fallback');
  await evaluate(`Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('Permission denied'); } } })`);
  await click('.success-screen button');
  check(await evaluate(`document.querySelector('.success-screen input').value === location.origin + '/'`), 'Denied clipboard shows selectable manual copy link');
  await reload(); await waitFor(`document.querySelector('.success-screen')`);
  check(await evaluate('window.__writes.length === 0'), 'Completed reload blocks new response');

  // Deloc route and dynamic progress, also verify old v1 completion does not block v2.
  await evaluate(`localStorage.clear(); localStorage.setItem('survey_completed', 'true')`);
  await reload(); await waitFor(`document.querySelector('.intro-screen')`);
  await click('.intro-screen button');
  await select('q1_bucharest_connection', 'moved_for_university'); await next();
  await select('q2_search_frequency', 'never'); await next();
  check((await heading()) === questions[4].generalTitle, 'Deloc uses general difficulty wording');
  check(await evaluate(`document.querySelector('.progress-caption').textContent.includes('3 din 7')`), 'Skipped progress total 7');
  await select('q5_difficulties', 'none'); await next();
  check((await heading()) === questions[6].title, 'Deloc skips Q6');
  await select('q7_important_information', 'menu'); await next();
  await select('q8_review_format', 'text'); await next();
  await select('q9_review_history', 'text'); await next();
  await select('q10_review_motivation', 'none'); await next();
  await input('#email', ' person@example.ro '); await next();
  await waitFor(`document.querySelector('.success-screen')`);
  check(await evaluate(`Object.keys(window.__writes[0].answers).length === 7 && window.__writes[0].email === 'person@example.ro'`), 'Deloc payload excludes skipped answers; valid email trimmed');
  await restart();
  await select('q1_bucharest_connection', 'visitor'); await next();
  await select('q2_search_frequency', 'once'); await next();
  await select('q3_discovery_source', 'instagram'); await next();
  await back(); await back();
  await select('q2_search_frequency', 'never'); await next();
  check((await heading()) === questions[4].generalTitle, 'Changing Q2 recalculates route');
  await back(); await select('q2_search_frequency', 'once'); await next();
  check(await evaluate(`document.querySelectorAll('input:checked').length === 0`), 'Previously skipped answers do not reappear');
  await resize(390, 844); await select('q3_discovery_source', 'other');
  await input('#q3_discovery_source-other-text', 'Blog local');
  await delay(300);
  const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(screenshot, Buffer.from(image.data, 'base64'));
  check(failures.length === 0, `No browser exceptions: ${failures.join(', ')}`);
  check(remoteRequests.length === 0, `No external or Firebase requests: ${remoteRequests.join(', ')}`);
  console.log(`PASS: ${checks} browser assertions. Phone 320/390, tablet 768, desktop 1440. Screenshot: ${screenshot}`);
} finally {
  socket?.close();
  browser.kill();
  await server.close();
  await delay(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}