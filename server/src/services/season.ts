import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.js';
import { nowIso, parseWords } from '../db/mappers.js';
import type { EchoDto, EchoRow, SeasonRow, SeasonSummary, UserRow } from '../db/types.js';
import { ApiError } from '../domain/errors.js';
import { parseSentence } from '../domain/tokens.js';
import { validateEndsAt, validateSeasonDuration } from '../security/validation.js';
import { logAudit } from './audit.js';

export interface SeasonCreation {
  startingSentence: unknown;
  durationSeconds?: unknown;
  endsAt?: unknown;
}

export function toEchoDto(row: EchoRow): EchoDto {
  return {
    seasonId: Number(row.season_id),
    version: Number(row.version),
    words: parseWords(row.words),
    updatedAt: row.updated_at,
    updatedBy: row.updated_by_username ?? null,
  };
}

export function toSeasonSummary(row: SeasonRow): SeasonSummary {
  const words = parseWords(row.words);
  return {
    id: Number(row.id),
    status: row.status,
    startingSentence: row.starting_sentence,
    durationSeconds: Number(row.duration_seconds),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    closedAt: row.closed_at,
    createdBy: row.created_by_username ?? null,
    createdAt: row.created_at,
    version: Number(row.version ?? 0),
    wordCount: words.length,
    sentence: words.join(' '),
  };
}

const SEASON_SELECT = `
  SELECT s.*, u.username AS created_by_username, es.version, es.words
  FROM seasons s
  LEFT JOIN users u ON u.id = s.created_by
  LEFT JOIN echo_state es ON es.season_id = s.id
`;

export class SeasonService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly config: AppConfig,
  ) {}

  listSummaries(limit = 100): SeasonSummary[] {
    const rows = this.db
      .prepare(`${SEASON_SELECT} ORDER BY s.id DESC LIMIT ?`)
      .all(limit) as unknown as SeasonRow[];
    return rows.map(toSeasonSummary);
  }

  getSummary(seasonId: number): SeasonSummary | null {
    const row = this.db
      .prepare(`${SEASON_SELECT} WHERE s.id = ?`)
      .get(seasonId) as unknown as SeasonRow | undefined;
    return row ? toSeasonSummary(row) : null;
  }

  getActiveSummary(): SeasonSummary | null {
    const row = this.db
      .prepare(`${SEASON_SELECT} WHERE s.status = 'active' LIMIT 1`)
      .get() as unknown as SeasonRow | undefined;
    return row ? toSeasonSummary(row) : null;
  }

  getEcho(seasonId: number): EchoDto | null {
    const row = this.db
      .prepare(
        `SELECT es.*, u.username AS updated_by_username
         FROM echo_state es LEFT JOIN users u ON u.id = es.updated_by
         WHERE es.season_id = ?`,
      )
      .get(seasonId) as unknown as EchoRow | undefined;
    return row ? toEchoDto(row) : null;
  }

  revisionCount(seasonId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM revisions WHERE season_id = ?')
      .get(seasonId) as { count: number };
    return Number(row.count);
  }

  create(actor: UserRow, input: SeasonCreation): { season: SeasonSummary; echo: EchoDto } {
    const words = parseSentence(input.startingSentence);
    const startsAt = new Date();
    let endsAt: Date;
    if (input.endsAt !== undefined && input.endsAt !== null && input.endsAt !== '') {
      endsAt = validateEndsAt(input.endsAt, startsAt.getTime());
    } else {
      const durationSeconds = validateSeasonDuration(input.durationSeconds ?? 3600);
      endsAt = new Date(startsAt.getTime() + durationSeconds * 1000);
    }
    const durationSeconds = Math.max(60, Math.round((endsAt.getTime() - startsAt.getTime()) / 1000));
    if (durationSeconds < 60 || durationSeconds > 60 * 60 * 24 * 30) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Season duration must be between 1 minute and 30 days', {
        field: 'durationSeconds',
      });
    }

    const now = startsAt.toISOString();
    const wordsJson = JSON.stringify(words);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const active = this.db
        .prepare(`SELECT id FROM seasons WHERE status = 'active' LIMIT 1`)
        .get() as { id: number } | undefined;
      if (active) {
        throw new ApiError(409, 'SEASON_CLOSED', 'A season is already active. Let it end before opening the next one.');
      }
      const result = this.db
        .prepare(
          `INSERT INTO seasons (status, starting_sentence, duration_seconds, starts_at, ends_at, created_by, created_at)
           VALUES ('active', ?, ?, ?, ?, ?, ?)`,
        )
        .run(words.join(' '), durationSeconds, now, endsAt.toISOString(), actor.id, now);
      const seasonId = Number(result.lastInsertRowid);

      this.db
        .prepare(
          `INSERT INTO echo_state (season_id, version, words, updated_at, updated_by)
           VALUES (?, 0, ?, ?, ?)`,
        )
        .run(seasonId, wordsJson, now, actor.id);

      this.db
        .prepare(
          `INSERT INTO revisions (season_id, version, actor_id, actor_username, operation,
             position, old_word, new_word, old_words, new_words, note, created_at)
           VALUES (?, 0, ?, ?, 'create', NULL, NULL, NULL, NULL, ?, ?, ?)`,
        )
        .run(seasonId, actor.id, actor.username, wordsJson, 'Season opened', now);

      logAudit(this.db, {
        actorId: actor.id,
        action: 'season.create',
        targetType: 'season',
        targetId: seasonId,
        details: {
          startingSentence: words.join(' '),
          durationSeconds,
          endsAt: endsAt.toISOString(),
        },
        now: startsAt,
      });
      this.db.exec('COMMIT');

      const season = this.getSummary(seasonId);
      const echo = this.getEcho(seasonId);
      if (!season || !echo) throw new ApiError(500, 'INTERNAL', 'Season creation failed');
      return { season, echo };
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* no active transaction */
      }
      if (error instanceof ApiError) throw error;
      if (String(error).includes('UNIQUE')) {
        throw new ApiError(409, 'SEASON_CLOSED', 'A season is already active');
      }
      throw error;
    }
  }

  /** Close every active season whose end time has passed. Returns closed summaries. */
  closeExpired(now = new Date()): SeasonSummary[] {
    const nowString = now.toISOString();
    const expired = this.db
      .prepare(`SELECT id FROM seasons WHERE status = 'active' AND ends_at <= ?`)
      .all(nowString) as unknown as Array<{ id: number }>;
    const closed: SeasonSummary[] = [];

    for (const { id } of expired) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = this.db
          .prepare(
            `UPDATE seasons SET status = 'closed', closed_at = ?
             WHERE id = ? AND status = 'active'`,
          )
          .run(nowString, id);
        if (Number(result.changes) === 0) {
          this.db.exec('ROLLBACK');
          continue;
        }
        logAudit(this.db, {
          actorId: null,
          action: 'season.auto_close',
          targetType: 'season',
          targetId: id,
          details: { closedAt: nowString },
          now,
        });
        this.db.exec('COMMIT');
        const summary = this.getSummary(id);
        if (summary) closed.push(summary);
      } catch (error) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          /* no active transaction */
        }
        throw error;
      }
    }
    return closed;
  }
}
