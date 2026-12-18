import type { DatabaseSync } from 'node:sqlite';
import { nowIso, parseWords } from '../db/mappers.js';
import type {
  CooldownInfo,
  EchoDto,
  EchoRow,
  RevisionDto,
  RevisionRow,
  SeasonSummary,
  UserRow,
} from '../db/types.js';
import { ApiError } from '../domain/errors.js';
import {
  applyOperation,
  cooldownRemainingSeconds,
  isEditOperation,
  MAX_WORDS,
  normalizedSentenceEquals,
  validateWord,
} from '../domain/tokens.js';
import { validateReason } from '../security/validation.js';
import { logAudit } from './audit.js';
import { isSuspensionActive } from './auth.js';
import { toEchoDto, type SeasonService } from './season.js';
import { getBlockedWords, getCooldownSeconds } from './settings.js';

export function toRevisionDto(row: RevisionRow): RevisionDto {
  return {
    id: Number(row.id),
    seasonId: Number(row.season_id),
    version: Number(row.version),
    actor: row.actor_username ?? null,
    operation: row.operation,
    position: row.position === null ? null : Number(row.position),
    oldWord: row.old_word,
    newWord: row.new_word,
    oldWords: row.old_words === null ? null : parseWords(row.old_words),
    newWords: parseWords(row.new_words),
    note: row.note,
    createdAt: row.created_at,
  };
}

export interface EchoEditResult {
  echo: EchoDto;
  revision: RevisionDto;
  cooldown: CooldownInfo;
}

export interface EditInput {
  actor: UserRow;
  baseVersion: unknown;
  op: unknown;
  index: unknown;
  word?: unknown;
  adminBypass?: boolean;
  reason?: unknown;
}

function parseBaseVersion(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'baseVersion must be a non-negative whole number', {
      field: 'baseVersion',
    });
  }
  return value;
}

function parseIndex(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Word position must be a whole number', {
      field: 'index',
    });
  }
  return value;
}

export class EchoService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly seasons: SeasonService,
  ) {}

  getActive(): { season: SeasonSummary; echo: EchoDto } | null {
    const season = this.seasons.getActiveSummary();
    if (!season) return null;
    const echo = this.seasons.getEcho(season.id);
    return echo ? { season, echo } : null;
  }

  getCooldownInfo(user: UserRow | null, now = new Date()): CooldownInfo {
    const seconds = getCooldownSeconds(this.db);
    const lastEditAt = user?.last_edit_at ?? null;
    const remaining = user ? cooldownRemainingSeconds(lastEditAt, seconds, now.getTime()) : 0;
    return { seconds, remaining, lastEditAt, active: remaining > 0 };
  }

  getHistory(
    seasonId: number,
    beforeVersion: number | null,
    limit: number,
  ): { revisions: RevisionDto[]; nextBeforeVersion: number | null } {
    const season = this.seasons.getSummary(seasonId);
    if (!season) throw new ApiError(404, 'NOT_FOUND', 'Season not found');
    const rows = (
      beforeVersion === null
        ? this.db
            .prepare(
              `SELECT * FROM revisions WHERE season_id = ? ORDER BY version DESC LIMIT ?`,
            )
            .all(seasonId, limit)
        : this.db
            .prepare(
              `SELECT * FROM revisions WHERE season_id = ? AND version < ?
               ORDER BY version DESC LIMIT ?`,
            )
            .all(seasonId, beforeVersion, limit)
    ) as unknown as RevisionRow[];
    const revisions = rows.map(toRevisionDto);
    const nextBeforeVersion =
      revisions.length === limit ? (revisions[revisions.length - 1]?.version ?? null) : null;
    return { revisions, nextBeforeVersion };
  }

  getRevision(revisionId: number): RevisionDto | null {
    const row = this.db
      .prepare('SELECT * FROM revisions WHERE id = ?')
      .get(revisionId) as unknown as RevisionRow | undefined;
    return row ? toRevisionDto(row) : null;
  }

  private assertActorCanEdit(actorId: number, now: Date): UserRow {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(actorId) as unknown as UserRow | undefined;
    if (!row) throw new ApiError(401, 'UNAUTHENTICATED', 'Session no longer valid');
    if (row.status === 'banned') {
      throw new ApiError(403, 'ACCOUNT_BANNED', 'This account is permanently banned');
    }
    if (isSuspensionActive(row, now.getTime())) {
      throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your editing privileges are suspended');
    }
    return row;
  }

  edit(input: EditInput): EchoEditResult {
    const op = input.op;
    if (!isEditOperation(op)) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Operation must be replace, insert, or delete', {
        field: 'op',
      });
    }
    const baseVersion = parseBaseVersion(input.baseVersion);
    const index = parseIndex(input.index);
    const adminBypass = Boolean(input.adminBypass);
    if (adminBypass) {
      validateReason(input.reason, 'reason', 3, 500);
    }

    const now = new Date();
    const nowString = now.toISOString();
    const actor = this.assertActorCanEdit(input.actor.id, now);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const season = this.db
        .prepare(`SELECT * FROM seasons WHERE status = 'active' LIMIT 1`)
        .get() as unknown as { id: number; ends_at: string } | undefined;
      if (!season) {
        throw new ApiError(409, 'NO_ACTIVE_SEASON', 'No season is active right now');
      }
      if (Date.parse(season.ends_at) <= now.getTime()) {
        throw new ApiError(409, 'SEASON_CLOSED', 'This season has ended');
      }

      const state = this.db
        .prepare(
          `SELECT es.*, u.username AS updated_by_username
           FROM echo_state es LEFT JOIN users u ON u.id = es.updated_by
           WHERE es.season_id = ?`,
        )
        .get(season.id) as unknown as EchoRow | undefined;
      if (!state) throw new ApiError(500, 'INTERNAL', 'Echo state missing');

      const current = toEchoDto(state);
      if (current.version !== baseVersion) {
        throw new ApiError(409, 'VERSION_CONFLICT', 'The sentence changed while you were editing', {
          current: {
            version: current.version,
            words: current.words,
            updatedAt: current.updatedAt,
            updatedBy: current.updatedBy,
          },
          baseVersion,
        });
      }

      const cooldownSeconds = getCooldownSeconds(this.db);
      const remaining = adminBypass
        ? 0
        : cooldownRemainingSeconds(actor.last_edit_at, cooldownSeconds, now.getTime());
      if (remaining > 0) {
        throw new ApiError(429, 'COOLDOWN_ACTIVE', 'Cooldown active - let the echo settle', {
          retryAfterSeconds: remaining,
          cooldownSeconds,
        });
      }

      if (!adminBypass && op !== 'delete') {
        const candidate = validateWord(input.word);
        if (getBlockedWords(this.db).includes(candidate)) {
          throw new ApiError(422, 'BLOCKED_WORD', 'That word is blocked by the server filter', {
            word: candidate,
          });
        }
      }

      const result = applyOperation(current.words, op, index, input.word ?? null);
      const nextVersion = current.version + 1;
      const nextWordsJson = JSON.stringify(result.words);
      const oldWordsJson = JSON.stringify(current.words);

      const insert = this.db
        .prepare(
          `INSERT INTO revisions (season_id, version, actor_id, actor_username, operation,
             position, old_word, new_word, old_words, new_words, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          season.id,
          nextVersion,
          actor.id,
          actor.username,
          adminBypass ? 'admin_edit' : op,
          result.position,
          result.oldWord,
          result.newWord,
          oldWordsJson,
          nextWordsJson,
          adminBypass ? validateReason(input.reason, 'reason', 3, 500) : null,
          nowString,
        );

      this.db
        .prepare(
          `UPDATE echo_state SET version = ?, words = ?, updated_at = ?, updated_by = ?
           WHERE season_id = ?`,
        )
        .run(nextVersion, nextWordsJson, nowString, actor.id, season.id);
      this.db
        .prepare('UPDATE users SET last_edit_at = ? WHERE id = ?')
        .run(nowString, actor.id);

      if (adminBypass) {
        logAudit(this.db, {
          actorId: actor.id,
          action: 'echo.admin_edit',
          targetType: 'season',
          targetId: season.id,
          details: {
            seasonId: season.id,
            version: nextVersion,
            op,
            position: result.position,
            oldWord: result.oldWord,
            newWord: result.newWord,
            reason: validateReason(input.reason, 'reason', 3, 500),
          },
          now,
        });
      }

      this.db.exec('COMMIT');

      const echo: EchoDto = {
        seasonId: Number(season.id),
        version: nextVersion,
        words: result.words,
        updatedAt: nowString,
        updatedBy: actor.username,
      };
      const revision: RevisionDto = {
        id: Number(insert.lastInsertRowid),
        seasonId: Number(season.id),
        version: nextVersion,
        actor: actor.username,
        operation: adminBypass ? 'admin_edit' : op,
        position: result.position,
        oldWord: result.oldWord,
        newWord: result.newWord,
        oldWords: current.words,
        newWords: result.words,
        note: adminBypass ? validateReason(input.reason, 'reason', 3, 500) : null,
        createdAt: nowString,
      };
      return {
        echo,
        revision,
        cooldown: this.getCooldownInfo({ ...actor, last_edit_at: nowString }, now),
      };
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* no active transaction */
      }
      throw error;
    }
  }

  revert(input: {
    actor: UserRow;
    targetVersion: unknown;
    baseVersion: unknown;
    reason: unknown;
  }): EchoEditResult {
    const targetVersion = parseBaseVersion(input.targetVersion);
    const baseVersion = parseBaseVersion(input.baseVersion);
    const reason = validateReason(input.reason, 'reason', 3, 500);
    const now = new Date();
    const nowString = now.toISOString();
    const actor = this.assertActorCanEdit(input.actor.id, now);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const season = this.db
        .prepare(`SELECT * FROM seasons WHERE status = 'active' LIMIT 1`)
        .get() as unknown as { id: number; ends_at: string } | undefined;
      if (!season) throw new ApiError(409, 'NO_ACTIVE_SEASON', 'No season is active right now');
      if (Date.parse(season.ends_at) <= now.getTime()) {
        throw new ApiError(409, 'SEASON_CLOSED', 'This season has ended');
      }

      const state = this.db
        .prepare(
          `SELECT es.*, u.username AS updated_by_username
           FROM echo_state es LEFT JOIN users u ON u.id = es.updated_by
           WHERE es.season_id = ?`,
        )
        .get(season.id) as unknown as EchoRow | undefined;
      if (!state) throw new ApiError(500, 'INTERNAL', 'Echo state missing');
      const current = toEchoDto(state);
      if (current.version !== baseVersion) {
        throw new ApiError(409, 'VERSION_CONFLICT', 'The sentence changed while you were editing', {
          current: {
            version: current.version,
            words: current.words,
            updatedAt: current.updatedAt,
            updatedBy: current.updatedBy,
          },
          baseVersion,
        });
      }

      const target = this.db
        .prepare('SELECT * FROM revisions WHERE season_id = ? AND version = ?')
        .get(season.id, targetVersion) as unknown as RevisionRow | undefined;
      if (!target) {
        throw new ApiError(404, 'NOT_FOUND', 'That version does not exist in the active season');
      }
      const targetWords = parseWords(target.new_words);
      if (targetWords.length < 1 || targetWords.length > MAX_WORDS) {
        throw new ApiError(422, 'VALIDATION_ERROR', 'That revision cannot be restored');
      }
      if (normalizedSentenceEquals(current.words, targetWords)) {
        throw new ApiError(422, 'NO_OP', 'The sentence already matches that version');
      }

      const nextVersion = current.version + 1;
      const nextWordsJson = JSON.stringify(targetWords);
      const insert = this.db
        .prepare(
          `INSERT INTO revisions (season_id, version, actor_id, actor_username, operation,
             position, old_word, new_word, old_words, new_words, note, created_at)
           VALUES (?, ?, ?, ?, 'revert', NULL, NULL, NULL, ?, ?, ?, ?)`,
        )
        .run(
          season.id,
          nextVersion,
          actor.id,
          actor.username,
          JSON.stringify(current.words),
          nextWordsJson,
          `Reverted to v${targetVersion}: ${reason}`,
          nowString,
        );

      this.db
        .prepare(
          `UPDATE echo_state SET version = ?, words = ?, updated_at = ?, updated_by = ?
           WHERE season_id = ?`,
        )
        .run(nextVersion, nextWordsJson, nowString, actor.id, season.id);
      this.db
        .prepare('UPDATE users SET last_edit_at = ? WHERE id = ?')
        .run(nowString, actor.id);

      logAudit(this.db, {
        actorId: actor.id,
        action: 'echo.revert',
        targetType: 'season',
        targetId: season.id,
        details: {
          seasonId: season.id,
          targetVersion,
          fromVersion: current.version,
          toVersion: nextVersion,
          reason,
        },
        now,
      });
      this.db.exec('COMMIT');

      return {
        echo: {
          seasonId: Number(season.id),
          version: nextVersion,
          words: targetWords,
          updatedAt: nowString,
          updatedBy: actor.username,
        },
        revision: {
          id: Number(insert.lastInsertRowid),
          seasonId: Number(season.id),
          version: nextVersion,
          actor: actor.username,
          operation: 'revert',
          position: null,
          oldWord: null,
          newWord: null,
          oldWords: current.words,
          newWords: targetWords,
          note: `Reverted to v${targetVersion}: ${reason}`,
          createdAt: nowString,
        },
        cooldown: this.getCooldownInfo({ ...actor, last_edit_at: nowString }, now),
      };
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* no active transaction */
      }
      throw error;
    }
  }
}
