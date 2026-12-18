import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createEchoServer } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { ADMIN_CREDENTIALS, TestClient } from '../helpers/server.js';

describe('restart persistence', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'internet-echo-persist-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    DATABASE_PATH: path.join(dir, 'echo.db'),
    ADMIN_USERNAME: ADMIN_CREDENTIALS.username,
    ADMIN_PASSWORD: ADMIN_CREDENTIALS.password,
    ADMIN_FORCE_PASSWORD_CHANGE: 'false',
    COOLDOWN_SECONDS: '0',
    SEASON_TICK_SECONDS: '3600',
  });

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore windows locks */
    }
  });

  it('preserves sentence, revisions, users, and sessions across a restart', async () => {
    const first = await createEchoServer(config, () => {});
    await first.start();
    let memberCookie: string | null = null;
    let seasonId = 0;
    let memberId = 0;
    try {
      const admin = new TestClient(first.baseUrl());
      await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
      const season = await admin.post('/api/admin/seasons', {
        startingSentence: 'PERSIST ME',
        durationSeconds: 3600,
      });
      expect(season.status).toBe(201);
      seasonId = season.body.season.id;

      const member = new TestClient(first.baseUrl());
      const registered = await member.register('persist_member', 'member-password-1');
      memberId = registered.body.user.id;
      memberCookie = member.cookie;
      const edit = await member.post('/api/echo/edit', {
        baseVersion: 0,
        op: 'replace',
        index: 0,
        word: 'STILL',
      });
      expect(edit.status).toBe(200);
      expect(edit.body.echo.version).toBe(1);
    } finally {
      await first.close();
    }

    const second = await createEchoServer(config, () => {});
    await second.start();
    try {
      const resumed = new TestClient(second.baseUrl());
      resumed.cookie = memberCookie;
      const state = await resumed.get('/api/state');
      expect(state.status).toBe(200);
      expect(state.body.season.id).toBe(seasonId);
      expect(state.body.echo.version).toBe(1);
      expect(state.body.echo.words).toEqual(['STILL', 'ME']);
      expect(state.body.user.username).toBe('persist_member');
      expect(state.body.user.id).toBe(memberId);

      const me = await resumed.get('/api/auth/me');
      expect(me.body.user.username).toBe('persist_member');

      const history = await resumed.get('/api/history?limit=10');
      expect(history.body.revisions).toHaveLength(2);
      expect(history.body.revisions[0].version).toBe(1);

      const admin = new TestClient(second.baseUrl());
      const login = await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
      expect(login.status).toBe(200);

      const admins = second.db
        .prepare(`SELECT COUNT(*) AS count FROM users WHERE role = 'admin'`)
        .get() as { count: number };
      expect(Number(admins.count)).toBe(1);

      const revisionCheck = second.db
        .prepare('SELECT version, words FROM echo_state WHERE season_id = ?')
        .get(seasonId) as { version: number; words: string };
      expect(revisionCheck.version).toBe(1);
      expect(revisionCheck.words).toContain('STILL');
    } finally {
      await second.close();
    }
  });

  it('closes an expired season during startup after a restart', async () => {
    const dir2 = mkdtempSync(path.join(os.tmpdir(), 'internet-echo-expiry-'));
    const config2 = loadConfig({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      DATABASE_PATH: path.join(dir2, 'echo.db'),
      ADMIN_USERNAME: ADMIN_CREDENTIALS.username,
      ADMIN_PASSWORD: ADMIN_CREDENTIALS.password,
      ADMIN_FORCE_PASSWORD_CHANGE: 'false',
      COOLDOWN_SECONDS: '0',
      SEASON_TICK_SECONDS: '3600',
    });
    let first: Awaited<ReturnType<typeof createEchoServer>> | null = null;
    let second: Awaited<ReturnType<typeof createEchoServer>> | null = null;
    try {
      first = await createEchoServer(config2, () => {});
      await first.start();
      const admin = new TestClient(first.baseUrl());
      await admin.login(ADMIN_CREDENTIALS.username, ADMIN_CREDENTIALS.password);
      const created = await admin.post('/api/admin/seasons', {
        startingSentence: 'EXPIRE ON BOOT',
        durationSeconds: 60,
      });
      expect(created.status).toBe(201);
      const seasonId = created.body.season.id;
      first.db
        .prepare('UPDATE seasons SET ends_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 10_000).toISOString(), seasonId);
      await first.close();
      first = null;

      second = await createEchoServer(config2, () => {});
      await second.start();
      const state = await new TestClient(second.baseUrl()).get('/api/state');
      expect(state.body.season).toBeNull();

      const seasons = await new TestClient(second.baseUrl()).get('/api/seasons');
      const archived = seasons.body.seasons.find((season: any) => season.id === seasonId);
      expect(archived.status).toBe('closed');
      expect(archived.closedAt).toBeTruthy();
    } finally {
      if (first) await first.close().catch(() => {});
      if (second) await second.close().catch(() => {});
      try {
        rmSync(dir2, { recursive: true, force: true });
      } catch {
        /* ignore windows locks */
      }
    }
  });
});
