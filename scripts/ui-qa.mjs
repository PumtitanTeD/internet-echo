/**
 * Headless Chrome UI QA and screenshot capture for Internet Echo #160.
 * Requires the server to be running on http://127.0.0.1:8787.
 *
 * Usage: node scripts/ui-qa.mjs
 * Output: docs/evidence/*.png and docs/evidence/ui-qa-report.json
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const BASE = process.env.ECHO_URL ?? 'http://127.0.0.1:8787';
const OUT_DIR = path.resolve('docs/evidence');
const PORT = 9333;

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadEnv(file = '.env') {
  const values = {};
  try {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index > 0) values[trimmed.slice(0, index)] = trimmed.slice(index + 1);
    }
  } catch {
    /* ignore */
  }
  return values;
}

const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error('No Chrome/Edge executable found.');
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
const profileDir = path.join(os.tmpdir(), `echo-ui-qa-${Date.now()}`);
mkdirSync(profileDir, { recursive: true });

const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--force-color-profile=srgb',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

async function waitForDevTools() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

await waitForDevTools();

const env = loadEnv();
const adminPassword = env.ADMIN_PASSWORD;
if (!adminPassword) throw new Error('ADMIN_PASSWORD missing from .env');

async function apiLogin() {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: env.ADMIN_USERNAME ?? 'echo_admin', password: adminPassword }),
  });
  if (!response.ok) throw new Error(`Admin login failed: ${response.status}`);
  const cookies = response.headers.getSetCookie();
  const session = cookies.find((entry) => entry.startsWith('echo_session='));
  if (!session) throw new Error('No session cookie returned');
  return session.split(';')[0].slice('echo_session='.length);
}

const sessionToken = await apiLogin();

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(targets.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.once('open', resolve);
  ws.once('error', reject);
});

let nextId = 1;
const pending = new Map();
const listeners = new Map();
const pageErrors = [];
const requests = [];
let currentLabel = 'startup';

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
    return;
  }
  if (message.method && listeners.has(message.method)) {
    for (const handler of listeners.get(message.method)) handler(message.params);
  }
  if (message.method === 'Runtime.exceptionThrown') {
    pageErrors.push({ page: currentLabel, type: 'exception', text: message.params.exceptionDetails?.text });
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    pageErrors.push({
      page: currentLabel,
      type: 'console.error',
      text: message.params.args?.map((arg) => arg.value ?? arg.description).join(' '),
    });
  }
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
    pageErrors.push({ page: currentLabel, type: 'log.error', text: message.params.entry.text });
  }
  if (message.method === 'Network.requestWillBeSent') {
    requests.push(message.params.request.url);
  }
});

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function onEvent(method, handler) {
  if (!listeners.has(method)) listeners.set(method, []);
  listeners.get(method).push(handler);
}

onEvent('Page.loadEventFired', () => {});

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result?.value;
}

async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
    screenWidth: width,
    screenHeight: height,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
}

async function navigate(url) {
  await send('Page.navigate', { url });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(150);
    const ready = await evaluate('document.readyState');
    if (ready === 'complete') break;
  }
  await sleep(700);
}

async function setTheme(theme) {
  await evaluate(`localStorage.setItem('echo.theme', '${theme}')`);
  await evaluate(`localStorage.setItem('echo.motion', 'balanced')`);
}

async function screenshot(name, url, options = {}) {
  currentLabel = name;
  const { width = 1440, height = 900, mobile = false, theme = 'dark', beforeShot } = options;
  await setViewport(width, height, mobile);
  await setTheme(theme);
  await navigate(url);
  if (beforeShot) {
    await beforeShot();
    await sleep(500);
  }
  const metrics = await evaluate(`(() => {
    const h1 = document.querySelector('h1');
    return {
      path: location.pathname,
      title: document.title,
      heading: h1 ? h1.innerText.replace(/\\s+/g, ' ').trim() : null,
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      buttons: document.querySelectorAll('button').length,
      bodyText: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 220)
    };
  })()`);
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  });
  writeFileSync(path.join(OUT_DIR, `${name}.png`), Buffer.from(shot.data, 'base64'));
  console.log(`CAPTURED ${name}  path=${metrics.path}  overflow=${metrics.overflowX}  heading=${metrics.heading}`);
  return { name, ...metrics };
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Log.enable');
await setViewport(1440, 900, false);

await navigate(BASE);
await send('Network.setCookie', {
  name: 'echo_session',
  value: sessionToken,
  url: BASE,
  path: '/',
  httpOnly: true,
  sameSite: 'Lax',
});

const report = [];
report.push(await screenshot('home-dark', `${BASE}/`, { theme: 'dark' }));
report.push(await screenshot('home-light', `${BASE}/`, { theme: 'light' }));
report.push(await screenshot('history-dark', `${BASE}/history`));
report.push(await screenshot('archive-dark', `${BASE}/archive`));
report.push(await screenshot('season-record-dark', `${BASE}/archive/1`));

report.push(
  await screenshot('editor-desktop-dark', `${BASE}/`, {
    beforeShot: async () => {
      await evaluate(`document.querySelector('.sentence-word')?.click()`);
      await sleep(500);
    },
  }),
);

report.push(
  await screenshot('home-mobile-dark', `${BASE}/`, {
    width: 390,
    height: 844,
    mobile: true,
  }),
);

report.push(
  await screenshot('editor-mobile-dark', `${BASE}/`, {
    width: 390,
    height: 844,
    mobile: true,
    beforeShot: async () => {
      await evaluate(`document.querySelector('.sentence-word')?.click()`);
      await sleep(500);
    },
  }),
);

report.push(await screenshot('admin-overview-dark', `${BASE}/admin`));
report.push(await screenshot('admin-users-dark', `${BASE}/admin/users`));
report.push(await screenshot('admin-reports-dark', `${BASE}/admin/reports`));
report.push(await screenshot('admin-seasons-dark', `${BASE}/admin/seasons`));
report.push(await screenshot('admin-audit-dark', `${BASE}/admin/audit`));
report.push(await screenshot('admin-settings-dark', `${BASE}/admin/settings`));

await send('Network.deleteCookies', { name: 'echo_session', url: BASE });
await evaluate(`localStorage.setItem('echo.theme','dark')`);
report.push(await screenshot('login-dark', `${BASE}/login`));
report.push(await screenshot('register-dark', `${BASE}/register`));

const failures = report.filter((entry) => entry.overflowX > 1);
const externalRequests = [
  ...new Set(
    requests.filter(
      (url) =>
        !url.startsWith(BASE) &&
        !url.startsWith('data:') &&
        !url.startsWith('blob:') &&
        !url.startsWith(BASE.replace(/^http/, 'ws')),
    ),
  ),
];
const reportPayload = {
  generatedAt: new Date().toISOString(),
  baseUrl: BASE,
  pages: report,
  horizontalOverflowFailures: failures,
  consoleErrors: pageErrors,
  totalRequests: requests.length,
  externalRequests,
};
writeFileSync(path.join(OUT_DIR, 'ui-qa-report.json'), JSON.stringify(reportPayload, null, 2));

console.log(`\nPages captured: ${report.length}`);
console.log(`Horizontal overflow failures: ${failures.length}`);
console.log(`Console/runtime errors: ${pageErrors.length}`);
console.log(`Requests observed: ${requests.length}; external: ${externalRequests.length}`);
for (const error of pageErrors) console.log(`  ERROR [${error.page}] ${error.text}`);
for (const url of externalRequests) console.log(`  EXTERNAL ${url}`);

try {
  ws.close();
} catch {
  /* ignore */
}
chrome.kill();
await sleep(500);
try {
  rmSync(profileDir, { recursive: true, force: true });
} catch {
  /* chrome may still hold a lock */
}

if (failures.length > 0 || pageErrors.length > 0 || externalRequests.length > 0) {
  process.exitCode = 1;
}
