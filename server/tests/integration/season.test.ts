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

beforeAll(async () => {
  harness = await startTestServer();
  admin = new TestClient(harness.baseUrl);
  await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
  member = new TestClient(harness.baseUrl);
  await member.register('season_member', 'member-password-1');
});

afterAll(async () => {
  await harness.close();
});

describe('seasons and archives', () => {
  it('lets an admin open a season with revision 0', async () => {
    const created = await createSeason(admin, 'THE FIRST SIGNAL', 3600);
    expect(created.season.status).toBe('active');
    expect(created.season.id).toBeGreaterThan(0);
    expect(created.echo.version).toBe(0);
    expect(created.echo.words).toEqual(['THE', 'FIRST', 'SIGNAL']);

    const history = await new TestClient(harness.baseUrl).get('/api/history?limit=10');
    expect(history.body.revisions).toHaveLength(1);
    expect(history.body.revisions[0].version).toBe(0);
    expect(history.body.revisions[0].operation).toBe('create');
    expect(history.body.revisions[0].actor).toBe(ADMIN_CREDENTIALS.username);
  });

  it('rejects member season creation and a second active season', async () => {
    const memberAttempt = await member.post('/api/admin/seasons', {
      startingSentence: 'MEMBER SEASON',
      durationSeconds: 3600,
    });
    expect(memberAttempt.status).toBe(403);

    const second = await admin.post('/api/admin/seasons', {
      startingSentence: 'SECOND SEASON',
      durationSeconds: 3600,
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('SEASON_CLOSED');
  });

  it('validates the starting sentence and duration', async () => {
    const invalidSentence = await admin.post('/api/admin/seasons', {
      startingSentence: 'HELLO, WORLD!',
      durationSeconds: 3600,
    });
    expect(invalidSentence.status).toBe(422);
    expect(invalidSentence.body.error.code).toBe('VALIDATION_ERROR');
    const noActive = await new TestClient(harness.baseUrl).post('/api/admin/seasons', {
      startingSentence: 'X',
      durationSeconds: 3600,
    });
    expect(noActive.status).toBe(401);

    await harness.server.db
      .prepare(`UPDATE seasons SET ends_at = ? WHERE status = 'active'`)
      .run(new Date(Date.now() - 1000).toISOString());
    harness.server.runExpirySweep();

    const badSentence = await admin.post('/api/admin/seasons', {
      startingSentence: 'HELLO, WORLD!',
      durationSeconds: 3600,
    });
    expect(badSentence.status).toBe(422);

    const badDuration = await admin.post('/api/admin/seasons', {
      startingSentence: 'VALID WORDS',
      durationSeconds: 10,
    });
    expect(badDuration.status).toBe(422);

    const restored = await createSeason(admin, 'ARCHIVE BOUNDARY', 3600);
    expect(restored.season.status).toBe('active');
  });

  it('closes expired seasons, archives them, and blocks edits', async () => {
    const activeBefore = await admin.get('/api/state');
    const seasonId = activeBefore.body.season.id;
    await member.post('/api/echo/edit', {
      baseVersion: 0,
      op: 'replace',
      index: 0,
      word: 'ARCHIVED',
    });

    harness.server.db
      .prepare(`UPDATE seasons SET ends_at = ? WHERE id = ?`)
      .run(new Date(Date.now() - 5000).toISOString(), seasonId);
    harness.server.runExpirySweep();

    const state = await new TestClient(harness.baseUrl).get('/api/state');
    expect(state.body.season).toBeNull();

    const detail = await new TestClient(harness.baseUrl).get(`/api/seasons/${seasonId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.season.status).toBe('closed');
    expect(detail.body.season.closedAt).toBeTruthy();
    expect(detail.body.season.sentence).toBe('ARCHIVED BOUNDARY');
    expect(detail.body.revisionCount).toBe(2);

    const edit = await member.post('/api/echo/edit', {
      baseVersion: 1,
      op: 'replace',
      index: 0,
      word: 'REVIVE',
    });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('NO_ACTIVE_SEASON');

    const audit = await admin.get('/api/admin/audit?limit=50');
    const closeEntry = audit.body.entries.find(
      (entry: any) => entry.action === 'season.auto_close' && entry.targetId === String(seasonId),
    );
    expect(closeEntry).toBeTruthy();
  });

  it('opens a fresh season after close without touching the archive', async () => {
    const seasons = await new TestClient(harness.baseUrl).get('/api/seasons');
    const closed = seasons.body.seasons.find((season: any) => season.status === 'closed');
    expect(closed).toBeTruthy();
    const closedId = closed.id;

    const created = await createSeason(admin, 'A NEW BEGINNING', 3600);
    expect(created.season.id).not.toBe(closedId);
    expect(created.echo.version).toBe(0);

    const archive = await new TestClient(harness.baseUrl).get(`/api/seasons/${closedId}`);
    expect(archive.body.season.status).toBe('closed');
    expect(archive.body.season.sentence).toBe('ARCHIVED BOUNDARY');

    const history = await new TestClient(harness.baseUrl).get(
      `/api/history?seasonId=${closedId}&limit=10`,
    );
    expect(history.body.revisions).toHaveLength(2);
    expect(history.body.revisions[0].version).toBe(1);
  });
});
