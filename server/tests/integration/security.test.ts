import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  ADMIN_CREDENTIALS,
  createSeason,
  startTestServer,
  TestClient,
  type TestHarness,
} from '../helpers/server.js';

let harness: TestHarness;

beforeAll(async () => {
  harness = await startTestServer();
  harness.config.allowedOrigins.push(harness.baseUrl);
});

afterAll(async () => {
  await harness.close();
});

describe('security controls', () => {
  it('sets defensive headers', async () => {
    const response = await new TestClient(harness.baseUrl).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const csp = response.headers.get('content-security-policy');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  it('rejects cross-origin mutations but accepts the configured origin', async () => {
    const client = new TestClient(harness.baseUrl);
    const crossOrigin = await client.request(
      'POST',
      '/api/auth/login',
      { username: ADMIN_CREDENTIALS.username, password: ADMIN_CREDENTIALS.password },
      { Origin: 'http://evil.example' },
    );
    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.body.error.code).toBe('FORBIDDEN');

    const sameOrigin = await client.request(
      'POST',
      '/api/auth/login',
      { username: ADMIN_CREDENTIALS.username, password: ADMIN_CREDENTIALS.password },
      { Origin: harness.baseUrl },
    );
    expect(sameOrigin.status).toBe(200);
  });

  it('rejects SQL-injection-shaped usernames and XSS-shaped words', async () => {
    const client = new TestClient(harness.baseUrl);
    const sql = await client.register("admin'; DROP TABLE users; --", 'password-injection-1');
    expect(sql.status).toBe(422);
    const tables = harness.server.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'`)
      .get();
    expect(tables).toBeTruthy();

    const admin = new TestClient(harness.baseUrl);
    await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    await createSeason(admin, 'SAFE WORDS');
    await admin.patch('/api/admin/settings', { cooldownSeconds: 0 });
    const member = new TestClient(harness.baseUrl);
    await member.register('xss_member', 'member-password-1');
    const xss = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: '<script>alert(1)</script>',
    });
    expect(xss.status).toBe(422);
    const state = await new TestClient(harness.baseUrl).get('/api/state');
    expect(state.body.echo.words).toEqual(['SAFE', 'WORDS']);
  });

  it('ignores invalid session cookies and never exposes hashes', async () => {
    const client = new TestClient(harness.baseUrl);
    client.cookie = 'echo_session=forged-token-value';
    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toBeNull();

    const admin = new TestClient(harness.baseUrl);
    await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    const users = await admin.get('/api/admin/users');
    const serialized = JSON.stringify(users.body);
    expect(serialized).not.toContain('scrypt$');
  });

  it('rejects an admin trying to moderate themselves', async () => {
    const admin = new TestClient(harness.baseUrl);
    await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    const me = await admin.get('/api/auth/me');
    const id = me.body.user.id;
    const selfBan = await admin.post(`/api/admin/users/${id}/ban`, { reason: 'self test' });
    expect(selfBan.status).toBe(403);
    expect(selfBan.body.error.code).toBe('SELF_TARGET');
    const selfSuspend = await admin.post(`/api/admin/users/${id}/suspend`, {
      reason: 'self test',
      durationSeconds: 3600,
    });
    expect(selfSuspend.status).toBe(403);
  });

  it('rejects a WebSocket upgrade from a disallowed origin', async () => {
    const opened = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`${harness.baseUrl.replace(/^http/, 'ws')}/ws`, {
        headers: { Origin: 'http://evil.example' },
      });
      const timer = setTimeout(() => {
        ws.terminate();
        resolve(false);
      }, 2000);
      ws.once('open', () => {
        clearTimeout(timer);
        ws.close();
        resolve(true);
      });
      ws.once('error', () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    expect(opened).toBe(false);
  });

  it('blocks a suspended account from admin endpoints even if promoted', async () => {
    const admin = new TestClient(harness.baseUrl);
    await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    const member = new TestClient(harness.baseUrl);
    const registered = await member.register('suspended_admin', 'member-password-1');
    const userId = registered.body.user.id;

    const suspended = await admin.post(`/api/admin/users/${userId}/suspend`, {
      reason: 'Clearance pending review',
      durationSeconds: 3600,
    });
    expect(suspended.status).toBe(200);

    const promoted = await admin.patch(`/api/admin/users/${userId}/role`, { role: 'admin' });
    expect(promoted.status).toBe(200);

    const session = new TestClient(harness.baseUrl);
    const login = await session.login('suspended_admin', 'member-password-1');
    expect(login.status).toBe(200);
    const blocked = await session.get('/api/admin/overview');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });
});
