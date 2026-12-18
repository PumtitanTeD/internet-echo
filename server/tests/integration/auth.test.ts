import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_CREDENTIALS,
  startTestServer,
  TestClient,
  type TestHarness,
} from '../helpers/server.js';

let harness: TestHarness;

beforeAll(async () => {
  harness = await startTestServer();
});

afterAll(async () => {
  await harness.close();
});

describe('authentication and access control', () => {
  it('serves state to guests with no active season', async () => {
    const guest = new TestClient(harness.baseUrl);
    const me = await guest.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toBeNull();

    const state = await guest.get('/api/state');
    expect(state.status).toBe(200);
    expect(state.body.season).toBeNull();
    expect(state.body.echo).toBeNull();
    expect(state.body.user).toBeNull();
    expect(typeof state.body.serverTime).toBe('string');
  });

  it('rejects guest edits and reports', async () => {
    const guest = new TestClient(harness.baseUrl);
    const edit = await guest.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'HACK',
    });
    expect(edit.status).toBe(401);
    expect(edit.body.error.code).toBe('UNAUTHENTICATED');

    const report = await guest.post('/api/reports', { revisionId: 1, reason: 'because' });
    expect(report.status).toBe(401);
  });

  it('registers a member, sets a secure cookie, and logs in and out', async () => {
    const client = new TestClient(harness.baseUrl);
    const register = await client.register('member_alpha', 'member-password-1');
    expect(register.status).toBe(201);
    expect(register.body.user.username).toBe('member_alpha');
    expect(register.body.user.role).toBe('member');
    expect(register.body.user.password_hash).toBeUndefined();
    expect(register.body.user.passwordHash).toBeUndefined();

    const cookies = register.headers.getSetCookie();
    const sessionCookie = cookies.find((entry) => entry.startsWith('echo_session='));
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');
    expect(sessionCookie).toContain('Path=/');

    const me = await client.get('/api/auth/me');
    expect(me.body.user.username).toBe('member_alpha');

    const logout = await client.post('/api/auth/logout');
    expect(logout.status).toBe(204);
    const afterLogout = await client.get('/api/auth/me');
    expect(afterLogout.body.user).toBeNull();

    const login = await client.login('member_alpha', 'member-password-1');
    expect(login.status).toBe(200);
    expect(login.body.user.username).toBe('member_alpha');
    const afterLogin = await client.get('/api/auth/me');
    expect(afterLogin.body.user.username).toBe('member_alpha');
  });

  it('enforces unique usernames case-insensitively', async () => {
    const client = new TestClient(harness.baseUrl);
    await client.register('CaseUser', 'password-case-1');
    const duplicate = await client.register('caseuser', 'password-case-2');
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('USERNAME_TAKEN');
  });

  it('validates registration input', async () => {
    const client = new TestClient(harness.baseUrl);
    const shortName = await client.register('ab', 'password-good-1');
    expect(shortName.status).toBe(422);
    const badName = await client.register('bad name', 'password-good-1');
    expect(badName.status).toBe(422);
    const shortPassword = await client.register('valid_name', 'short');
    expect(shortPassword.status).toBe(422);
  });

  it('returns a generic error for bad credentials and rate limits repeated failures', async () => {
    const client = new TestClient(harness.baseUrl);
    const wrong = await client.login('nobody_here', 'wrong-password');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.message).toBe('Invalid username or password');

    let lastStatus = 0;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await client.login('ratelimit_target', 'wrong-password');
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('allows admin login and blocks members from admin endpoints', async () => {
    const admin = new TestClient(harness.baseUrl);
    const login = await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('admin');

    const overview = await admin.get('/api/admin/overview');
    expect(overview.status).toBe(200);

    const member = new TestClient(harness.baseUrl);
    await member.register('member_beta', 'member-password-2');
    const forbidden = await member.get('/api/admin/users');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('expires server-side sessions', async () => {
    const client = new TestClient(harness.baseUrl);
    await client.register('expiring_user', 'member-password-1');
    const before = await client.get('/api/auth/me');
    expect(before.body.user.username).toBe('expiring_user');

    harness.server.db
      .prepare(
        `UPDATE sessions SET expires_at = ?
         WHERE user_id = (SELECT id FROM users WHERE username = ?)`,
      )
      .run(new Date(Date.now() - 1000).toISOString(), 'expiring_user');

    const after = await client.get('/api/auth/me');
    expect(after.body.user).toBeNull();

    const login = await client.login('expiring_user', 'member-password-1');
    expect(login.status).toBe(200);
    const restored = await client.get('/api/auth/me');
    expect(restored.body.user.username).toBe('expiring_user');
  });

  it('does not reveal password hashes in the user list', async () => {
    const admin = new TestClient(harness.baseUrl);
    await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    const users = await admin.get('/api/admin/users');
    expect(users.status).toBe(200);
    expect(users.body.users.length).toBeGreaterThan(0);
    for (const user of users.body.users) {
      expect(user.password_hash).toBeUndefined();
      expect(user.passwordHash).toBeUndefined();
      expect(user.password).toBeUndefined();
    }
  });
});

describe('seeded admin password change', () => {
  let forcedHarness: TestHarness;

  beforeAll(async () => {
    forcedHarness = await startTestServer({ adminForcePasswordChange: true });
  });

  afterAll(async () => {
    await forcedHarness.close();
  });

  it('blocks admin tools until the seeded password is changed', async () => {
    const admin = new TestClient(forcedHarness.baseUrl);
    const login = await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
    expect(login.status).toBe(200);
    expect(login.body.user.mustChangePassword).toBe(true);

    const blocked = await admin.get('/api/admin/overview');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const change = await admin.post('/api/auth/password', {
      currentPassword: ADMIN_CREDENTIALS.password,
      newPassword: 'brand-new-admin-password-1',
    });
    expect(change.status).toBe(200);
    expect(change.body.user.mustChangePassword).toBe(false);

    const allowed = await admin.get('/api/admin/overview');
    expect(allowed.status).toBe(200);

    const oldLogin = await new TestClient(forcedHarness.baseUrl).login(
      ADMIN_CREDENTIALS.username,
      ADMIN_CREDENTIALS.password,
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await new TestClient(forcedHarness.baseUrl).login(
      ADMIN_CREDENTIALS.username,
      'brand-new-admin-password-1',
    );
    expect(newLogin.status).toBe(200);
  });
});
