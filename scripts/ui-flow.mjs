/**
 * UI interaction test: guest guard, real login, keyword editor flow,
 * Ctrl+Enter submission, Escape dismissal, history rendering.
 * Requires server on http://127.0.0.1:8787 and a built client.
 *
 * Usage: node scripts/ui-flow.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const BASE = process.env.ECHO_URL ?? 'http://127.0.0.1:8787';
const OUT_DIR = path.resolve('docs/evidence');
const PORT = 9334;
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((candidate) => existsSync(candidate));

if (!CHROME) {
  console.error('No Chrome/Edge found');
  process.exit(1);
}

function loadEnv(file = '.env') {
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index > 0) values[trimmed.slice(0, index)] = trimmed.slice(index + 1);
  }
  return values;
}

const env = loadEnv();
const username = env.ADMIN_USERNAME ?? 'echo_admin';
const password = env.ADMIN_PASSWORD;
if (!password) throw new Error('ADMIN_PASSWORD missing');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(OUT_DIR, { recursive: true });
const profile = path.join(os.tmpdir(), `echo-ui-flow-${Date.now()}`);
mkdirSync(profile, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

async function waitDevTools() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (response.ok) return;
    } catch {
      /* wait */
    }
    await sleep(250);
  }
  throw new Error('DevTools did not start');
}

await waitDevTools();
const target = await (
  await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.once('open', resolve);
  ws.once('error', reject);
});

let nextId = 1;
const pending = new Map();
const consoleErrors = [];
ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(message.params.exceptionDetails?.text ?? 'exception');
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    consoleErrors.push(
      message.params.args?.map((arg) => arg.value ?? arg.description).join(' ') ?? 'console.error',
    );
  }
});

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? 'Evaluation failed');
  }
  return result.result?.value;
}

async function navigate(url) {
  await send('Page.navigate', { url });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    await sleep(100);
    if ((await evaluate('document.readyState')) === 'complete') break;
  }
  await sleep(600);
}

async function waitFor(expression, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: 1440,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});

// 1. Guest route guard
await send('Network.clearBrowserCookies');
await navigate(`${BASE}/admin`);
await waitFor(`location.pathname === '/login'`, 'guest redirect to login');
check('guest /admin redirects to /login', (await evaluate('location.pathname')) === '/login');

// 2. Real login through the UI
await waitFor(`!!document.querySelector('.auth-terminal form')`, 'login form');
const credentials = JSON.stringify({ username, password });
await evaluate(`(() => {
  const { username, password } = ${credentials};
  const setValue = (element, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const inputs = document.querySelectorAll('.auth-terminal input');
  setValue(inputs[0], username);
  setValue(inputs[1], password);
  document.querySelector('.auth-terminal form').requestSubmit();
  return true;
})()`);
await waitFor(`location.pathname === '/admin'`, 'admin login redirect', 15000);
check('admin UI login reaches /admin', (await evaluate('location.pathname')) === '/admin');
check(
  'admin sidebar visible',
  await evaluate(`!!document.querySelector('.admin-sidebar')`),
);

// 3. Home, theme toggle, and motion preference
await navigate(`${BASE}/`);
await waitFor(`document.querySelectorAll('.sentence-word').length > 0`, 'sentence tokens');
const initial = await evaluate(`fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).then(s => ({
  version: s.echo?.version, words: s.echo?.words, user: s.user?.username
}))`);
check('authenticated home state', initial.user === username, `@${initial.user} v${initial.version}`);

const currentWord = initial.words?.[6];
const uiWord = currentWord === 'FOREVER' ? 'ETERNAL' : 'FOREVER';
const realtimeWord = uiWord === 'TOGETHER' ? 'ALWAYS' : 'TOGETHER';

const themeBefore = await evaluate(`document.documentElement.dataset.theme`);
await evaluate(`document.querySelector('button[aria-label^="Switch to "]').click()`);
await sleep(250);
const themeAfter = await evaluate(`document.documentElement.dataset.theme`);
check(
  'theme toggle flips and persists',
  themeAfter !== themeBefore &&
    (await evaluate(`localStorage.getItem('echo.theme')`)) === themeAfter,
  `${themeBefore} -> ${themeAfter}`,
);
await evaluate(`document.querySelector('button[aria-label^="Switch to "]').click()`);
await sleep(200);

await navigate(`${BASE}/settings`);
await waitFor(`document.querySelectorAll('.choice-card--motion').length === 4`, 'motion choices');
await evaluate(`(() => {
  const buttons = [...document.querySelectorAll('.choice-card--motion')];
  buttons.find((button) => button.innerText.includes('REDUCED')).click();
  return true;
})()`);
await sleep(250);
check(
  'motion preset applies and persists',
  (await evaluate(`document.documentElement.dataset.motion`)) === 'reduced' &&
    (await evaluate(`localStorage.getItem('echo.motion')`)) === 'reduced',
);
await evaluate(`(() => {
  const buttons = [...document.querySelectorAll('.choice-card--motion')];
  buttons.find((button) => button.innerText.includes('BALANCED')).click();
  return true;
})()`);
await navigate(`${BASE}/`);
await waitFor(`document.querySelectorAll('.sentence-word').length > 0`, 'sentence tokens again');

// 4. Editor opens with the selected word prefilled
await evaluate(`document.querySelectorAll('.sentence-word')[6].click()`);
await waitFor(`!!document.querySelector('.terminal-editor')`, 'terminal editor');
check(
  'editor opens in replace mode with prefilled word',
  await evaluate(
    `document.querySelector('.editor-tab[aria-selected="true"]').textContent.trim() === 'REPLACE' &&
     document.querySelector('.word-input input').value === ${JSON.stringify(currentWord)}`,
  ),
);

// 5. Escape closes the editor
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await waitFor(`!document.querySelector('.terminal-editor')`, 'editor close on Escape');
check('Escape dismisses editor', !(await evaluate(`!!document.querySelector('.terminal-editor')`)));

// 6. Reopen and submit with Ctrl+Enter
await evaluate(`document.querySelectorAll('.sentence-word')[6].click()`);
await waitFor(`!!document.querySelector('.terminal-editor')`, 'editor reopen');
await evaluate(`(() => {
  const setValue = (element, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setValue(document.querySelector('.word-input input'), ${JSON.stringify(uiWord)});
  setValue(
    document.querySelector('.terminal-editor input[placeholder^="Why"]'),
    'UI end-to-end verification of the audited admin editor'
  );
  document.querySelector('.terminal-editor').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })
  );
  return true;
})()`);

await waitFor(`!document.querySelector('.terminal-editor')`, 'editor close after submit', 12000);
await sleep(1200);
const after = await evaluate(`fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).then(s => ({
  version: s.echo?.version, words: s.echo?.words
}))`);
check(
  'Ctrl+Enter commits the edit',
  after.version === initial.version + 1 && after.words?.includes(uiWord),
  `v${after.version}: ${after.words?.join(' ')}`,
);
check(
  'home renders the new word',
  await evaluate(`document.querySelector('.sentence').innerText.includes(${JSON.stringify(uiWord)})`),
);

// 7. Real-time push from a separate API client
const loginResponse = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, password }),
});
const sessionCookie = loginResponse.headers
  .getSetCookie()
  .find((entry) => entry.startsWith('echo_session='))
  .split(';')[0];
const realtimeEdit = await fetch(`${BASE}/api/admin/echo/edit`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
  body: JSON.stringify({
    baseVersion: after.version,
    op: 'replace',
    index: 6,
    word: realtimeWord,
    reason: 'Real-time broadcast verification from a second client',
  }),
});
check('second client edit accepted', realtimeEdit.status === 200, `status ${realtimeEdit.status}`);
await waitFor(
  `document.querySelector('.sentence')?.innerText.includes(${JSON.stringify(realtimeWord)})`,
  'live WebSocket update in the browser',
  8000,
);
const liveState = await evaluate(`fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).then(s => ({
  version: s.echo?.version, words: s.echo?.words
}))`);
check(
  'browser receives the live update without reload',
  liveState.version === after.version + 1 && liveState.words?.includes(realtimeWord),
  `v${liveState.version}`,
);

const overflow = await evaluate(
  `Math.max(0, document.documentElement.scrollWidth - window.innerWidth)`,
);
check('no horizontal overflow after edits', overflow === 0, `${overflow}px`);

await send('Page.captureScreenshot', { format: 'png', fromSurface: true }).then((shot) => {
  writeFileSync(path.join(OUT_DIR, 'home-after-ui-edit.png'), Buffer.from(shot.data, 'base64'));
});

// 8. History reflects the UI edit and the live update
await navigate(`${BASE}/history`);
await waitFor(`document.querySelectorAll('.timeline__card').length > 0`, 'history cards');
const historyText = await evaluate(`document.body.innerText`);
check(
  'history shows the new revisions',
  historyText.includes(realtimeWord) && historyText.includes(uiWord) && historyText.includes('ADMIN'),
);
check(
  'history shows revert and report controls',
  historyText.includes('REVERT TO THIS') && historyText.includes('REPORT'),
);

// 9. WebSocket drop and automatic reconnect
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    (() => {
      const Native = window.WebSocket;
      window.__echoSockets = [];
      class InstrumentedWebSocket extends Native {
        constructor(...args) {
          super(...args);
          window.__echoSockets.push(this);
        }
      }
      window.WebSocket = InstrumentedWebSocket;
    })();
  `,
});
await navigate(`${BASE}/`);
await waitFor(
  `(window.__echoSockets ?? []).some((socket) => socket.readyState === 1)`,
  'live instrumented socket',
  10000,
);
const socketCountBefore = await evaluate(`window.__echoSockets.length`);
await evaluate(`(() => {
  const socket = [...window.__echoSockets].reverse().find((entry) => entry.readyState === 1);
  socket.close(4000, 'qa reconnect test');
  return true;
})()`);
await waitFor(
  `window.__echoSockets.length > ${socketCountBefore}`,
  'replacement socket after drop',
  12000,
);
await waitFor(
  `document.querySelector('.status')?.innerText.includes('LIVE')`,
  'live status after reconnect',
  10000,
);
check(
  'browser reconnects and resyncs after WebSocket drop',
  (await evaluate(`window.__echoSockets.length`)) > socketCountBefore,
);

// 10. Mobile navigation drawer
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
  screenWidth: 390,
  screenHeight: 844,
});
await navigate(`${BASE}/`);
await waitFor(`!!document.querySelector('.menu-btn')`, 'mobile menu button');
await evaluate(`document.querySelector('.menu-btn').click()`);
await waitFor(`document.querySelector('.nav')?.classList.contains('nav--open')`, 'mobile nav open');
check('mobile navigation drawer opens', true);
await send('Page.captureScreenshot', { format: 'png', fromSurface: true }).then((shot) => {
  writeFileSync(path.join(OUT_DIR, 'home-mobile-menu.png'), Buffer.from(shot.data, 'base64'));
});

const report = {
  generatedAt: new Date().toISOString(),
  admin: username,
  before: { version: initial.version, words: initial.words },
  after: { version: after.version, words: after.words },
  checks: results,
  consoleErrors,
};
writeFileSync(path.join(OUT_DIR, 'ui-flow-report.json'), JSON.stringify(report, null, 2));
console.log(`\n${results.filter((result) => result.ok).length}/${results.length} UI checks passed.`);
console.log(`Console errors: ${consoleErrors.length}`);
if (consoleErrors.length > 0) console.log(consoleErrors.join('\n'));

try {
  ws.close();
} catch {
  /* ignore */
}
chrome.kill();
await sleep(500);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  /* ignore */
}

if (results.some((result) => !result.ok) || consoleErrors.length > 0) process.exitCode = 1;
