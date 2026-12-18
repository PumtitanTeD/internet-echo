/**
 * Local live smoke test against a running server on http://127.0.0.1:8787.
 * Reads the seeded admin password from .env, creates a season if none exists,
 * registers a member, performs one member edit and two audited admin edits,
 * and files one report. Idempotent: if an active season already exists it only
 * verifies state and exits.
 *
 * Usage: node scripts/live-smoke.mjs
 */
import { readFileSync } from 'node:fs';

const BASE = process.env.ECHO_URL ?? 'http://127.0.0.1:8787';

function loadEnv(path = '.env') {
  const values = {};
  try {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index <= 0) continue;
      values[trimmed.slice(0, index)] = trimmed.slice(index + 1);
    }
  } catch {
    /* fall back to process env */
  }
  return values;
}

const env = loadEnv();
const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? env.ADMIN_USERNAME ?? 'echo_admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? env.ADMIN_PASSWORD;

if (!ADMIN_PASSWORD) {
  console.error('FAIL: ADMIN_PASSWORD not found in .env');
  process.exit(1);
}

class Client {
  cookie = '';

  async request(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    const session = setCookies.find((entry) => entry.startsWith('echo_session='));
    if (session) this.cookie = session.split(';')[0];
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: response.status, body: parsed };
  }

  get(path) {
    return this.request('GET', path);
  }

  post(path, body) {
    return this.request('POST', path, body);
  }

  patch(path, body) {
    return this.request('PATCH', path, body);
  }
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const admin = new Client();
const health = await admin.get('/api/health');
check('health endpoint', health.status === 200 && health.body.ok === true, `status ${health.status}`);

const login = await admin.post('/api/auth/login', {
  username: ADMIN_USERNAME,
  password: ADMIN_PASSWORD,
});
check('admin login', login.status === 200 && login.body.user?.role === 'admin', `status ${login.status}`);
if (login.status !== 200) {
  console.error('Cannot continue without admin login.');
  process.exit(1);
}

let state = await admin.get('/api/state');
let season = state.body.season;

if (!season) {
  const sentence = 'A SINGLE SENTENCE CONNECTS EVERY STRANGER';
  const created = await admin.post('/api/admin/seasons', {
    startingSentence: sentence,
    durationSeconds: 259200,
  });
  check('create season', created.status === 201 && created.body.season.status === 'active');
  season = created.body.season;

  const member = new Client();
  let registered = await member.post('/api/auth/register', {
    username: 'echo_tester',
    password: 'tester-password-160',
  });
  if (registered.status === 409) {
    registered = await member.post('/api/auth/login', {
      username: 'echo_tester',
      password: 'tester-password-160',
    });
  }
  check('member session', registered.status === 200 || registered.status === 201);

  const edit = await member.post('/api/echo/edit', {
    baseVersion: 0,
    op: 'replace',
    index: 1,
    word: 'SHARED',
  });
  check('member replace', edit.status === 200 && edit.body.echo.version === 1, `v${edit.body?.echo?.version}`);

  const inserted = await admin.post('/api/admin/echo/edit', {
    baseVersion: 1,
    op: 'insert',
    index: 6,
    word: 'QUIETLY',
    reason: 'Seed demo revision with an audited admin insert',
  });
  check('admin insert', inserted.status === 200 && inserted.body.echo.version === 2);

  const replaced = await admin.post('/api/admin/echo/edit', {
    baseVersion: 2,
    op: 'replace',
    index: 5,
    word: 'VOICE',
    reason: 'Seed demo revision: stranger becomes voice',
  });
  check('admin replace', replaced.status === 200 && replaced.body.echo.version === 3);

  const history = await admin.get('/api/history?limit=10');
  const target = history.body.revisions.find((revision) => revision.version === 1);
  if (target) {
    const report = await member.post('/api/reports', {
      revisionId: target.id,
      reason: 'Demo report: verifying the moderation queue end to end',
    });
    check('member report', report.status === 201 && report.body.report.status === 'open');
  }

  state = await admin.get('/api/state');
  season = state.body.season;
}

check('active season present', Boolean(season) && season.status === 'active', season ? `season ${season.id}` : 'none');
check('sentence has words', (state.body.echo?.words?.length ?? 0) >= 1, state.body.echo?.words?.join(' '));

const history = await admin.get('/api/history?limit=10');
check('revision history', history.status === 200 && history.body.revisions.length >= 1, `${history.body.revisions?.length} revisions`);

const overview = await admin.get('/api/admin/overview');
check('admin overview', overview.status === 200 && typeof overview.body.overview.revisions === 'number');

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) process.exit(1);

console.log('\nLive state:');
console.log(`  season:  ${season.id} (${season.status})`);
console.log(`  words:   ${state.body.echo.words.join(' ')}`);
console.log(`  version: ${state.body.echo.version}`);
console.log(`  url:     ${BASE}`);
