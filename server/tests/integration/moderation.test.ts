import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_CREDENTIALS,
  createSeason,
  startTestServer,
  TestClient,
  type TestHarness,
} from '../helpers/server.js';

let harness: TestHarness;
let admin: TestClient;
let member: TestClient;
let memberId: number;
let revisionId: number;

beforeAll(async () => {
  harness = await startTestServer();
  admin = new TestClient(harness.baseUrl);
  await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
  await createSeason(admin, 'ALPHA BETA GAMMA DELTA');
  await admin.patch('/api/admin/settings', { cooldownSeconds: 0 });
  await admin.patch('/api/admin/settings', { blockedWords: ['FORBIDDEN'] });

  member = new TestClient(harness.baseUrl);
  const register = await member.register('mod_member', 'member-password-1');
  memberId = register.body.user.id;
  const edit = await member.post('/api/echo/edit', {
    baseVersion: 0,
    op: 'replace',
    index: 0,
    word: 'SIGNAL',
  });
  revisionId = edit.body.revision.id;
});

afterAll(async () => {
  await harness.close();
});

describe('reports and moderation', () => {
  it('accepts a member report and shows it in the admin queue', async () => {
    const report = await member.post('/api/reports', {
      revisionId,
      reason: 'This revision feels off-topic',
    });
    expect(report.status).toBe(201);
    expect(report.body.report.status).toBe('open');
    expect(report.body.report.version).toBe(1);
    expect(report.body.report.revisionSentence).toContain('SIGNAL');

    const duplicate = await member.post('/api/reports', {
      revisionId,
      reason: 'Duplicate report for the same revision',
    });
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.report.id).toBe(report.body.report.id);

    const mine = await member.get('/api/reports/mine');
    expect(mine.body.reports).toHaveLength(1);

    const queue = await admin.get('/api/admin/reports?status=open');
    expect(queue.body.reports.length).toBeGreaterThanOrEqual(1);
    const queued = queue.body.reports.find((entry: any) => entry.id === report.body.report.id);
    expect(queued.reporter).toBe('mod_member');

    const resolved = await admin.post(`/api/admin/reports/${report.body.report.id}/resolve`, {
      note: 'Reviewed and restored',
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.report.status).toBe('resolved');
    expect(resolved.body.report.resolvedBy).toBe(ADMIN_CREDENTIALS.username);

    const secondResolve = await admin.post(`/api/admin/reports/${report.body.report.id}/resolve`, {
      note: 'Again',
    });
    expect(secondResolve.status).toBe(422);
  });

  it('blocks filtered words for members but not audited admin edits', async () => {
    const blocked = await member.post('/api/echo/edit', {
      baseVersion: 1,
      op: 'replace',
      index: 1,
      word: 'forbidden',
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('BLOCKED_WORD');

    const adminEdit = await admin.post('/api/admin/echo/edit', {
      baseVersion: 1,
      op: 'replace',
      index: 1,
      word: 'FORBIDDEN',
      reason: 'Moderator override for testing',
    });
    expect(adminEdit.status).toBe(200);
  });

  it('reverts to an earlier version as a new audited revision', async () => {
    const before = await new TestClient(harness.baseUrl).get('/api/state');
    const version = before.body.echo.version;
    const first = await admin.post('/api/admin/echo/edit', {
      baseVersion: version,
      op: 'insert',
      index: 0,
      word: 'PRELUDE',
      reason: 'Direct edit for revert setup',
    });
    expect(first.status).toBe(200);
    const second = await admin.post('/api/admin/echo/edit', {
      baseVersion: first.body.echo.version,
      op: 'replace',
      index: 0,
      word: 'OVERRIDE',
      reason: 'Second direct edit',
    });
    expect(second.status).toBe(200);

    const revert = await admin.post('/api/admin/echo/revert', {
      targetVersion: 1,
      baseVersion: second.body.echo.version,
      reason: 'Restore the original signal',
    });
    expect(revert.status).toBe(200);
    expect(revert.body.echo.words).toEqual([
      'SIGNAL',
      'BETA',
      'GAMMA',
      'DELTA',
    ]);
    expect(revert.body.revision.operation).toBe('revert');
    expect(revert.body.echo.version).toBe(second.body.echo.version + 1);

    const history = await new TestClient(harness.baseUrl).get('/api/history?limit=20');
    const versions = history.body.revisions.map((revision: any) => revision.version);
    expect(versions).toContain(revert.body.echo.version);
    expect(versions).toContain(1);

    const audit = await admin.get('/api/admin/audit?limit=20');
    const revertEntry = audit.body.entries.find((entry: any) => entry.action === 'echo.revert');
    expect(revertEntry).toBeTruthy();
    expect(revertEntry.details.reason).toBe('Restore the original signal');
  });

  it('suspends editing while allowing read access, then lifts the suspension', async () => {
    const suspended = await admin.post(`/api/admin/users/${memberId}/suspend`, {
      reason: 'Cooling off period',
      durationSeconds: 3600,
    });
    expect(suspended.status).toBe(200);
    expect(suspended.body.user.status).toBe('suspended');

    const me = await member.get('/api/auth/me');
    expect(me.body.user.status).toBe('suspended');

    const state = await member.get('/api/state');
    expect(state.status).toBe(200);
    expect(state.body.season).toBeTruthy();

    const edit = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'BLOCKED',
    });
    expect(edit.status).toBe(403);
    expect(edit.body.error.code).toBe('ACCOUNT_SUSPENDED');

    const report = await member.post('/api/reports', { revisionId, reason: 'Still blocked' });
    expect(report.status).toBe(403);

    const login = await new TestClient(harness.baseUrl).login('mod_member', 'member-password-1');
    expect(login.status).toBe(200);

    const lifted = await admin.post(`/api/admin/users/${memberId}/lift`, {
      reason: 'Suspension served',
    });
    expect(lifted.body.user.status).toBe('active');

    const stateNow = await member.get('/api/state');
    const version = stateNow.body.echo.version;
    const allowed = await member.post('/api/echo/edit', {
      baseVersion: version,
      op: 'replace',
      index: 0,
      word: 'RESTORED',
    });
    expect(allowed.status).toBe(200);
  });

  it('lifts expired suspensions lazily', async () => {
    await admin.post(`/api/admin/users/${memberId}/suspend`, {
      reason: 'Short suspension',
      durationSeconds: 3600,
    });
    harness.server.db
      .prepare(`UPDATE users SET suspended_until = ? WHERE id = ?`)
      .run(new Date(Date.now() - 5000).toISOString(), memberId);
    const me = await member.get('/api/auth/me');
    expect(me.body.user.status).toBe('active');
  });

  it('changes roles with self and last-admin guards', async () => {
    const me = await admin.get('/api/auth/me');
    const adminId = me.body.user.id;
    const self = await admin.patch(`/api/admin/users/${adminId}/role`, { role: 'member' });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe('SELF_TARGET');

    const promote = await admin.patch(`/api/admin/users/${memberId}/role`, { role: 'admin' });
    expect(promote.status).toBe(200);
    expect(promote.body.user.role).toBe('admin');

    const demote = await admin.patch(`/api/admin/users/${memberId}/role`, { role: 'member' });
    expect(demote.status).toBe(200);
    expect(demote.body.user.role).toBe('member');
  });

  it('bans a member, revokes sessions, and supports a later lift', async () => {
    const banned = await admin.post(`/api/admin/users/${memberId}/ban`, {
      reason: 'Repeated violations',
    });
    expect(banned.status).toBe(200);
    expect(banned.body.user.status).toBe('banned');

    const me = await member.get('/api/auth/me');
    expect(me.body.user).toBeNull();
    const edit = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'NOPE',
    });
    expect(edit.status).toBe(401);

    const login = await new TestClient(harness.baseUrl).login('mod_member', 'member-password-1');
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_BANNED');

    const guestRead = await new TestClient(harness.baseUrl).get('/api/state');
    expect(guestRead.status).toBe(200);

    const lifted = await admin.post(`/api/admin/users/${memberId}/lift`, {
      reason: 'Appeal accepted',
    });
    expect(lifted.body.user.status).toBe('active');

    const relogin = await new TestClient(harness.baseUrl).login('mod_member', 'member-password-1');
    expect(relogin.status).toBe(200);
  });

  it('validates cooldown settings and exposes an immutable audit trail', async () => {
    const invalid = await admin.patch('/api/admin/settings', { cooldownSeconds: 999999 });
    expect(invalid.status).toBe(422);

    const valid = await admin.patch('/api/admin/settings', { cooldownSeconds: 120 });
    expect(valid.status).toBe(200);
    expect(valid.body.settings.cooldownSeconds).toBe(120);

    const settings = await admin.get('/api/admin/settings');
    expect(settings.body.settings.cooldownSeconds).toBe(120);

    const audit = await admin.get('/api/admin/audit?limit=100');
    expect(audit.status).toBe(200);
    const actions = audit.body.entries.map((entry: any) => entry.action);
    for (const expected of [
      'settings.cooldown',
      'settings.blocked_words',
      'echo.admin_edit',
      'echo.revert',
      'user.suspend',
      'user.lift',
      'user.role_change',
      'user.ban',
      'report.resolve',
    ]) {
      expect(actions).toContain(expected);
    }
    expect(audit.body.entries[0].createdAt).toBeTruthy();

    const page = await admin.get('/api/admin/audit?limit=3');
    expect(page.body.entries).toHaveLength(3);
    expect(page.body.nextBeforeId).toBeTruthy();
    const nextPage = await admin.get(`/api/admin/audit?limit=3&beforeId=${page.body.nextBeforeId}`);
    expect(nextPage.body.entries[0].id).toBeLessThan(page.body.entries[2].id);
  });
});
