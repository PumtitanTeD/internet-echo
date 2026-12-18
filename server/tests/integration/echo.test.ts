import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN_CREDENTIALS,
  createSeason,
  openWs,
  startTestServer,
  TestClient,
  type TestHarness,
} from '../helpers/server.js';

let harness: TestHarness;
let admin: TestClient;
let member: TestClient;

async function expireActiveSeason(): Promise<void> {
  harness.server.db
    .prepare(`UPDATE seasons SET ends_at = ? WHERE status = 'active'`)
    .run(new Date(Date.now() - 5000).toISOString());
  harness.server.runExpirySweep();
}

async function setCooldown(seconds: number): Promise<void> {
  const response = await admin.patch('/api/admin/settings', { cooldownSeconds: seconds });
  expect(response.status).toBe(200);
}

beforeAll(async () => {
  harness = await startTestServer();
  admin = new TestClient(harness.baseUrl);
  await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
  member = new TestClient(harness.baseUrl);
  await member.register('echo_member', 'member-password-1');
  await createSeason(admin, 'THE QUICK BROWN FOX');
  await setCooldown(0);
});

afterAll(async () => {
  await harness.close();
});

describe('echo engine', () => {
  it('applies replace, insert, and delete with immutable revisions', async () => {
    const replace = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'a',
    });
    expect(replace.status).toBe(200);
    expect(replace.body.echo.version).toBe(1);
    expect(replace.body.echo.words).toEqual(['A', 'QUICK', 'BROWN', 'FOX']);
    expect(replace.body.revision.operation).toBe('replace');
    expect(replace.body.revision.oldWord).toBe('THE');
    expect(replace.body.revision.newWord).toBe('A');
    expect(replace.body.revision.actor).toBe('echo_member');

    const insert = await member.post('/api/echo/edit', {
      baseVersion: 1,
      op: 'insert',
      index: 2,
      word: 'very',
    });
    expect(insert.status).toBe(200);
    expect(insert.body.echo.version).toBe(2);
    expect(insert.body.echo.words).toEqual(['A', 'QUICK', 'VERY', 'BROWN', 'FOX']);
    expect(insert.body.revision.position).toBe(2);

    const del = await member.post('/api/echo/edit', {
      baseVersion: 2,
      op: 'delete',
      index: 3,
    });
    expect(del.status).toBe(200);
    expect(del.body.echo.version).toBe(3);
    expect(del.body.echo.words).toEqual(['A', 'QUICK', 'VERY', 'FOX']);
    expect(del.body.revision.oldWord).toBe('BROWN');
    expect(del.body.revision.newWord).toBeNull();

    const history = await new TestClient(harness.baseUrl).get('/api/history?limit=10');
    expect(history.status).toBe(200);
    expect(history.body.revisions).toHaveLength(4);
    expect(history.body.revisions[0].version).toBe(3);
    expect(history.body.revisions[3].operation).toBe('create');
    expect(history.body.revisions[3].version).toBe(0);
  });

  it('rejects a stale baseVersion with 409 and the current state', async () => {
    const stale = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'ZOMBIE',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details.current.version).toBe(3);
    expect(stale.body.error.details.current.words).toEqual(['A', 'QUICK', 'VERY', 'FOX']);

    const history = await new TestClient(harness.baseUrl).get('/api/history?limit=10');
    expect(history.body.revisions).toHaveLength(4);
  });

  it('accepts exactly one of ten simultaneous edits at the same version', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'STARTING POINT');
    const requests = Array.from({ length: 10 }, (_, index) =>
      member.post('/api/echo/edit', {
        baseVersion: 0,
        op: 'replace',
        index: 1,
        word: `WORD${String.fromCharCode(65 + index)}`,
      }),
    );
    const responses = await Promise.all(requests);
    const successes = responses.filter((response) => response.status === 200);
    const conflicts = responses.filter((response) => response.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('VERSION_CONFLICT');
    }

    const state = await new TestClient(harness.baseUrl).get('/api/state');
    expect(state.body.echo.version).toBe(1);
    const history = await new TestClient(harness.baseUrl).get('/api/history?limit=10');
    expect(history.body.revisions).toHaveLength(2);
  });

  it('enforces the cooldown server-side and returns retryAfterSeconds', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'COOLDOWN TEST');
    await setCooldown(300);
    harness.server.db
      .prepare(`UPDATE users SET last_edit_at = NULL WHERE username = 'echo_member'`)
      .run();

    const invalid = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'NOT!VALID',
    });
    expect(invalid.status).toBe(422);

    const first = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'FIRST',
    });
    expect(first.status).toBe(200);
    expect(first.body.cooldown.remaining).toBeGreaterThan(0);

    const second = await member.post('/api/echo/edit', {
      baseVersion: 1,
      op: 'replace',
      index: 0,
      word: 'SECOND',
    });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('COOLDOWN_ACTIVE');
    expect(second.body.error.details.retryAfterSeconds).toBeGreaterThan(250);
    expect(second.body.error.details.retryAfterSeconds).toBeLessThanOrEqual(300);

    await setCooldown(0);
    const third = await member.post('/api/echo/edit', {
      baseVersion: 1,
      op: 'replace',
      index: 0,
      word: 'SECOND',
    });
    expect(third.status).toBe(200);
  });

  it('rejects invalid words, positions, and no-op edits atomically', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'VALIDATION TARGET');
    await setCooldown(0);

    const cases: Array<{ body: Record<string, unknown>; code?: string }> = [
      { body: { baseVersion: 0, op: 'replace', index: 0, word: 'BAD!' } },
      { body: { baseVersion: 0, op: 'replace', index: 0, word: 'TWO WORDS' } },
      { body: { baseVersion: 0, op: 'replace', index: 0, word: 'VALIDATION' } },
      { body: { baseVersion: 0, op: 'replace', index: 9, word: 'VALID' } },
      { body: { baseVersion: 0, op: 'insert', index: 3, word: 'VALID' } },
      { body: { baseVersion: 0, op: 'delete', index: 2 } },
      { body: { baseVersion: 0, op: 'move', index: 0, word: 'VALID' } },
    ];
    for (const testCase of cases) {
      const response = await member.post('/api/echo/edit', testCase.body);
      expect([422, 400]).toContain(response.status);
    }

    const state = await new TestClient(harness.baseUrl).get('/api/state');
    expect(state.body.echo.version).toBe(0);
    expect(state.body.echo.words).toEqual(['VALIDATION', 'TARGET']);
  });

  it('enforces the 50-word ceiling and the 1-word floor', async () => {
    await expireActiveSeason();
    await createSeason(admin, Array.from({ length: 50 }, () => 'WORD').join(' '));

    const over = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'insert',
      index: 0,
      word: 'EXTRA',
    });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('VALIDATION_ERROR');

    await expireActiveSeason();
    await createSeason(admin, 'SOLO');
    const lastDelete = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'delete',
      index: 0,
    });
    expect(lastDelete.status).toBe(422);
    expect(lastDelete.body.error.message).toMatch(/at least one/i);
  });

  it('rejects a blocked word for members but allows an audited admin edit', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'FILTER CHECK');
    await admin.patch('/api/admin/settings', { blockedWords: ['CURSED'] });

    const blocked = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'cursed',
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('BLOCKED_WORD');

    const adminEdit = await admin.post('/api/admin/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'CURSED',
      reason: 'Testing audited bypass',
    });
    expect(adminEdit.status).toBe(200);
    expect(adminEdit.body.echo.words[0]).toBe('CURSED');

    const audit = await admin.get('/api/admin/audit?limit=20');
    const entry = audit.body.entries.find((item: any) => item.action === 'echo.admin_edit');
    expect(entry).toBeTruthy();
    expect(entry.details.reason).toBe('Testing audited bypass');
  });

  it('paginates history with a stable version cursor', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'PAGE ONE');
    await setCooldown(0);
    for (let version = 1; version <= 4; version += 1) {
      const response = await member.post('/api/echo/edit', {
        baseVersion: version - 1,
        op: 'replace',
        index: 0,
        word: `PAGE${String.fromCharCode(64 + version)}`,
      });
      expect(response.status).toBe(200);
    }
    const firstPage = await new TestClient(harness.baseUrl).get('/api/history?limit=2');
    expect(firstPage.body.revisions.map((revision: any) => revision.version)).toEqual([4, 3]);
    expect(firstPage.body.nextBeforeVersion).toBe(3);

    const secondPage = await new TestClient(harness.baseUrl).get(
      `/api/history?limit=2&beforeVersion=${firstPage.body.nextBeforeVersion}`,
    );
    expect(secondPage.body.revisions.map((revision: any) => revision.version)).toEqual([2, 1]);
    expect(secondPage.body.nextBeforeVersion).toBe(1);

    const thirdPage = await new TestClient(harness.baseUrl).get(
      `/api/history?limit=2&beforeVersion=${secondPage.body.nextBeforeVersion}`,
    );
    expect(thirdPage.body.revisions.map((revision: any) => revision.version)).toEqual([0]);
    expect(thirdPage.body.nextBeforeVersion).toBeNull();
  });

  it('broadcasts accepted edits over WebSocket and resyncs on reconnect', async () => {
    await expireActiveSeason();
    await createSeason(admin, 'LIVE SIGNAL');
    await setCooldown(0);
    const socket = await openWs(harness.baseUrl);
    const hello = await socket.waitFor('hello');
    expect(hello.payload.season.id).toBeTruthy();

    const edit = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'PULSE',
    });
    expect(edit.status).toBe(200);
    const update = await socket.waitFor('echo.updated');
    expect(update.payload.echo.version).toBe(1);
    expect(update.payload.echo.words[0]).toBe('PULSE');
    expect(update.payload.revision.actor).toBe('echo_member');
    socket.close();

    const memberSocket = await openWs(harness.baseUrl, member.cookie);
    const memberHello = await memberSocket.waitFor('hello');
    expect(memberHello.payload.user.username).toBe('echo_member');
    expect(memberHello.payload.echo.version).toBe(1);
    memberSocket.close();
  });

  it('returns 409 NO_ACTIVE_SEASON when no season is open', async () => {
    await expireActiveSeason();
    const response = await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'ORPHAN',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('NO_ACTIVE_SEASON');
    const state = await new TestClient(harness.baseUrl).get('/api/state');
    expect(state.body.season).toBeNull();
  });
});
