import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, preview } from 'vite';
import { buildResponse, questions } from '../src/survey.js';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const answers = Object.fromEntries(questions.map((q) => [q.id, q.max ? [q.options[0].value] : q.options[0].value]));
answers.q4_cross_check = 'no';
const payload = buildResponse(answers, 'private@example.invalid', 'TEST_DATE');
const mock = `
export const configured=true;
window.__listens=0;window.__stops=0;window.__logins=0;
let publish;let signedIn=false;
const docs=()=>[{...${JSON.stringify(payload)},id:'one',submittedAt:new Date(Date.now()-60000)}];
window.__arrive=()=>{publish({status:'ready',documents:[...docs(),{...docs()[0],id:'two',email:''}]});};
window.__empty=()=>{publish({status:'ready',documents:[]});};
window.__denied=()=>{window.__stops++;publish({status:'permission-denied',documents:[]})};
export function startSession(cb){publish=cb;cb({status:'signed-out',documents:[]});return()=>{window.__stops++}};
export async function login(email,password){window.__logins++;if(password==='bad')throw Error('bad');if(email==='outsider@example.invalid'){publish({status:'unauthorized',documents:[]});return;}signedIn=true;window.__listens++;publish({status:'ready',documents:docs()})};
export async function logout(){if(signedIn)window.__stops++;signedIn=false;publish({status:'signed-out',documents:[]})};
`;
const server = await createServer({ root: path.resolve(import.meta.dirname, '..'), server: { host: '127.0.0.1', port: 0 }, plugins: [{
  name: 'isolated-dashboard', enforce: 'pre', load(id) {
    if (id.replaceAll('\\', '/').endsWith('/src/admin/adminClient.js')) return mock;
  },
}] });
await server.listen(); const origin = server.resolvedUrls.local[0];
const profile = await mkdtemp(path.join(tmpdir(), 'survey-admin-browser-'));
const browser = spawn(process.env.SURVEY_BROWSER || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let socket; let builtServer; let id = 0; const pending = new Map(); const exceptions = []; const external = []; const requests = []; let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
try {
  let port; for (let i = 0; i < 100; i++) { try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; } catch { await delay(100); } }
  assert.ok(port);
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => socket.addEventListener('open', r, { once: true }));
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { const p = pending.get(message.id); pending.delete(message.id); message.error ? p.reject(Error(JSON.stringify(message.error))) : p.resolve(message.result); }
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
    if (message.method === 'Network.requestWillBeSent' && /^https?:/.test(message.params.request.url) && !message.params.request.url.startsWith(origin)) external.push(message.params.request.url);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const next = ++id; pending.set(next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
  const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  const wait = async (expression) => { for (let i = 0; i < 150; i++) { if (await evaluate(`Boolean(${expression})`)) return; await delay(50); } throw Error(`Timeout: ${expression}`); };
  const click = async (selector) => { await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await delay(80); };
  const input = async (selector, value) => { await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`); await delay(30); };
  const select = async (selector, value) => { await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('change',{bubbles:true}));})()`); await delay(80); };
  const authenticate = async (email, password) => { await input('[name=email]', email); await input('[name=password]', password); await click('.admin-login button'); };
  await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate', { url: `${origin}admin` }); await wait("document.querySelector('.admin-login')");
  check(await evaluate("window.__listens===0 && !document.body.textContent.includes('private@example.invalid')"), 'Signed-out: no listener, no emails');
  await authenticate('admin@example.invalid', 'bad');
  check(await evaluate("document.querySelector('[role=alert]') && window.__listens===0"), 'Login failure handled without read');
  await authenticate('outsider@example.invalid', 'test-only');
  check(await evaluate("window.__listens===0 && !document.querySelector('#overview') && !document.body.textContent.includes('private@example.invalid')"), 'Unauthorized: dashboard and email absent');
  await click('.admin-header button'); await wait("document.querySelector('.admin-login')");
  await authenticate('admin@example.invalid', 'test-only'); await wait("document.querySelector('#overview')");
  check(await evaluate("document.querySelector('[data-testid=sample]').textContent==='1'"), 'Initial sample');
  check(await evaluate("!document.body.textContent.includes('private@example.invalid')"), 'Email hidden by default');
  check(await evaluate("document.querySelectorAll('.distribution').length===11"), 'All questions and Q4 follow-up rendered');
  for (const q of questions) check(await evaluate(`document.getElementById(${JSON.stringify(q.id)}).textContent.includes(${JSON.stringify(q.title)})`), `Romanian title ${q.id}`);
  for (const width of [320, 390, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 }); await delay(100);
    check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), `No overflow at ${width}`);
  }
  await evaluate('window.__arrive()'); await wait("document.querySelector('[data-testid=sample]').textContent==='2'"); checks++;
  await select('#segment-filter', 'visitor');
  check(await evaluate("document.querySelector('[data-testid=sample]').textContent==='0' && Boolean(document.querySelector('.admin-empty'))"), 'Segment empty state');
  await select('#segment-filter', 'all'); await select('#date-filter', '7');
  check(await evaluate("document.querySelector('[data-testid=sample]').textContent==='2'"), 'Date filter');
  await select('#chart-filter', '30');
  check(await evaluate("document.querySelectorAll('.admin-day').length===30"), '30-day chart');
  await click('#emails button');
  check(await evaluate("document.querySelector('.admin-email-list').textContent.includes('private@example.invalid')"), 'Explicit private email reveal');
  await click('#emails button');
  check(await evaluate("!document.body.textContent.includes('private@example.invalid')"), 'Email conceal');
  await evaluate('window.__denied()'); await wait("!document.querySelector('#overview')");
  check(await evaluate("!document.body.textContent.includes('private@example.invalid')"), 'Permission denial clears data');
  await click('.admin-header button'); await wait("document.querySelector('.admin-login')");
  await authenticate('admin@example.invalid', 'test-only'); await wait("document.querySelector('#overview')");
  await evaluate('window.__empty()');
  check(await evaluate("document.querySelector('[data-testid=sample]').textContent==='0'"), 'Realtime empty state');
  await click('.admin-header button');
  check(await evaluate("!document.querySelector('#overview') && window.__stops>0"), 'Logout clears dashboard and detaches');
  check(exceptions.length === 0, `Browser exceptions: ${exceptions.join(', ')}`);
  check(external.length === 0, 'No production or external requests');
  // Exercise actual built routing and verify the public page does not fetch admin assets.
  builtServer = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  const builtOrigin = builtServer.resolvedUrls.local[0];
  await send('Network.setBlockedURLs', { urls: ['*googleapis.com*', '*firebaseio.com*'] });
  await send('Page.navigate', { url: builtOrigin }); await wait("document.querySelector('.intro-screen')");
  check(!requests.some((url) => url.startsWith(builtOrigin) && /\/Admin-[^/]+\.(js|css)/.test(url)), 'Built public route never loads admin JS/CSS');
  await send('Page.navigate', { url: `${builtOrigin}admin` }); await wait("document.querySelector('.admin-login')");
  check(await evaluate("document.querySelector('.admin-login button').disabled"), 'Actual unconfigured build fails closed');
  check(await evaluate("!document.querySelector('#overview') && !document.body.textContent.includes('private@example.invalid')"), 'Built admin unauthenticated: no private data');
  check(exceptions.length === 0, 'Built routes: no runtime exceptions');
  console.log(`PASS: ${checks} dashboard browser assertions; simulated auth/transport plus disabled built routes, no production reads/writes.`);
} finally { socket?.close(); browser.kill(); await server.close(); if (builtServer) await new Promise((r) => builtServer.httpServer.close(r)); await delay(500); await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }