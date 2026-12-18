import type { DatabaseSync } from 'node:sqlite';
import type { AuditRow } from '../db/types.js';

export interface AuditInput {
  actorId: number | null;
  action: string;
  targetType?: string | null;
  targetId?: string | number | null;
  details?: Record<string, unknown>;
  now?: Date;
}

export function logAudit(db: DatabaseSync, input: AuditInput): number {
  const now = (input.now ?? new Date()).toISOString();
  const result = db
    .prepare(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.actorId,
      input.action,
      input.targetType ?? null,
      input.targetId === undefined || input.targetId === null ? null : String(input.targetId),
      JSON.stringify(input.details ?? {}),
      now,
    );
  return Number(result.lastInsertRowid);
}

export interface AuditDto {
  id: number;
  actor: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export function listAudit(
  db: DatabaseSync,
  beforeId: number | null,
  limit: number,
): { entries: AuditDto[]; nextBeforeId: number | null } {
  const rows = (
    beforeId === null
      ? db
          .prepare(
            `SELECT a.*, u.username AS actor_username FROM audit_log a
             LEFT JOIN users u ON u.id = a.actor_id
             ORDER BY a.id DESC LIMIT ?`,
          )
          .all(limit)
      : db
          .prepare(
            `SELECT a.*, u.username AS actor_username FROM audit_log a
             LEFT JOIN users u ON u.id = a.actor_id
             WHERE a.id < ? ORDER BY a.id DESC LIMIT ?`,
          )
          .all(beforeId, limit)
  ) as unknown as AuditRow[];

  const entries = rows.map((row) => {
    let details: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(row.details);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        details = parsed as Record<string, unknown>;
      }
    } catch {
      details = {};
    }
    return {
      id: Number(row.id),
      actor: row.actor_username ?? null,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      details,
      createdAt: row.created_at,
    };
  });
  const nextBeforeId = rows.length === limit ? Number(rows[rows.length - 1]?.id) : null;
  return { entries, nextBeforeId };
}
