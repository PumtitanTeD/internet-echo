import type { DatabaseSync } from 'node:sqlite';
import { parseWords } from '../db/mappers.js';
import type { ReportDto, ReportRow, UserRow } from '../db/types.js';
import { ApiError } from '../domain/errors.js';
import { validateId, validateReason } from '../security/validation.js';
import { logAudit } from './audit.js';

interface ReportJoinRow extends ReportRow {
  reporter_username: string;
  resolver_username: string | null;
  revision_version: number;
  season_id: number;
  new_words: string;
  actor_username: string;
}

const REPORT_SELECT = `
  SELECT r.*, rep.username AS reporter_username, res.username AS resolver_username,
         rev.version AS revision_version, rev.season_id AS season_id,
         rev.new_words AS new_words, rev.actor_username AS actor_username
  FROM reports r
  JOIN users rep ON rep.id = r.reporter_id
  LEFT JOIN users res ON res.id = r.resolved_by
  JOIN revisions rev ON rev.id = r.revision_id
`;

function toReportDto(row: ReportJoinRow): ReportDto {
  return {
    id: Number(row.id),
    revisionId: Number(row.revision_id),
    version: Number(row.revision_version),
    reporter: row.reporter_username,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    resolvedBy: row.resolver_username ?? null,
    resolutionNote: row.resolution_note,
    revisionSentence: parseWords(row.new_words).join(' '),
    revisionActor: row.actor_username,
  };
}

export class ReportService {
  constructor(private readonly db: DatabaseSync) {}

  create(reporter: UserRow, rawRevisionId: unknown, rawReason: unknown): ReportDto {
    const revisionId = validateId(rawRevisionId, 'revisionId');
    const reason = validateReason(rawReason, 'reason', 5, 500);
    const revision = this.db
      .prepare(
        `SELECT rev.id, rev.season_id FROM revisions rev WHERE rev.id = ?`,
      )
      .get(revisionId) as { id: number; season_id: number } | undefined;
    if (!revision) throw new ApiError(404, 'NOT_FOUND', 'Revision not found');

    const now = new Date().toISOString();
    try {
      this.db
        .prepare(
          `INSERT INTO reports (revision_id, reporter_id, reason, status, created_at)
           VALUES (?, ?, ?, 'open', ?)`,
        )
        .run(revisionId, reporter.id, reason, now);
    } catch (error) {
      if (String(error).includes('UNIQUE')) {
        const existing = this.db
          .prepare(
            `${REPORT_SELECT} WHERE r.reporter_id = ? AND r.revision_id = ? AND r.status = 'open'`,
          )
          .get(reporter.id, revisionId) as unknown as ReportJoinRow | undefined;
        if (existing) return toReportDto(existing);
      }
      throw error;
    }

    const report = this.db
      .prepare(`${REPORT_SELECT} WHERE r.reporter_id = ? AND r.revision_id = ? ORDER BY r.id DESC LIMIT 1`)
      .get(reporter.id, revisionId) as unknown as ReportJoinRow | undefined;
    if (!report) throw new ApiError(500, 'INTERNAL', 'Report creation failed');
    return toReportDto(report);
  }

  listMine(userId: number): ReportDto[] {
    const rows = this.db
      .prepare(`${REPORT_SELECT} WHERE r.reporter_id = ? ORDER BY r.id DESC LIMIT 100`)
      .all(userId) as unknown as ReportJoinRow[];
    return rows.map(toReportDto);
  }

  listForAdmin(status: 'open' | 'resolved' | 'dismissed' | 'all'): ReportDto[] {
    const rows =
      status === 'all'
        ? (this.db
            .prepare(`${REPORT_SELECT} ORDER BY r.id DESC LIMIT 200`)
            .all() as unknown as ReportJoinRow[])
        : (this.db
            .prepare(`${REPORT_SELECT} WHERE r.status = ? ORDER BY r.id DESC LIMIT 200`)
            .all(status) as unknown as ReportJoinRow[]);
    return rows.map(toReportDto);
  }

  resolve(
    reportId: number,
    admin: UserRow,
    outcome: 'resolved' | 'dismissed',
    rawNote: unknown,
  ): ReportDto {
    let note: string | null = null;
    if (rawNote !== undefined && rawNote !== null && rawNote !== '') {
      note = validateReason(rawNote, 'note', 1, 500);
    }
    const report = this.db
      .prepare('SELECT * FROM reports WHERE id = ?')
      .get(reportId) as unknown as ReportRow | undefined;
    if (!report) throw new ApiError(404, 'NOT_FOUND', 'Report not found');
    if (report.status !== 'open') {
      throw new ApiError(422, 'NO_OP', 'This report has already been handled', {
        status: report.status,
      });
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ?, resolution_note = ?
         WHERE id = ? AND status = 'open'`,
      )
      .run(outcome, now, admin.id, note, reportId);
    logAudit(this.db, {
      actorId: admin.id,
      action: outcome === 'resolved' ? 'report.resolve' : 'report.dismiss',
      targetType: 'report',
      targetId: reportId,
      details: { revisionId: report.revision_id, note },
    });
    const updated = this.db
      .prepare(`${REPORT_SELECT} WHERE r.id = ?`)
      .get(reportId) as unknown as ReportJoinRow | undefined;
    if (!updated) throw new ApiError(500, 'INTERNAL', 'Report update failed');
    return toReportDto(updated);
  }
}
