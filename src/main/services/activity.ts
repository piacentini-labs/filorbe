import type { Db } from '../database/db';
import type { ActivityDto } from '@shared/dto';
import { newId, type Ctx, clampLimit } from './util';

export interface LogInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  projectId?: string | null;
  summary: string;
  changes?: unknown;
}

/** Journal d'activité append-only. Aucun contenu volumineux dans `changes` (DATABASE.md §3.10). */
export function logActivity(db: Db, ctx: Ctx, e: LogInput): void {
  db.prepare(
    'INSERT INTO activity_log (id, actor_type, action, entity_type, entity_id, project_id, summary, changes, request_id) VALUES (?,?,?,?,?,?,?,?,?)',
  ).run(newId(), ctx.actor, e.action, e.entityType, e.entityId ?? null, e.projectId ?? null, e.summary.slice(0, 300), e.changes === undefined ? null : JSON.stringify(e.changes), ctx.requestId ?? null);
}

/** Fragment SQL : exclut les entrées dont l'entité est en corbeille (leurs titres ne doivent fuiter ni vers un export ni vers MCP). */
export const ACTIVE_ENTITY_SQL = `(entity_id IS NULL OR entity_id NOT IN (SELECT id FROM notes WHERE deleted_at IS NOT NULL UNION ALL SELECT id FROM tasks WHERE deleted_at IS NOT NULL UNION ALL SELECT id FROM events WHERE deleted_at IS NOT NULL UNION ALL SELECT id FROM attachments WHERE deleted_at IS NOT NULL))`;

export function listActivity(db: Db, q: { projectId?: string; entityType?: string; actionPrefix?: string; cursor?: string; limit?: number }) {
  const where: string[] = [];
  const p: unknown[] = [];
  if (q.projectId) { where.push('project_id = ?'); p.push(q.projectId); }
  if (q.entityType) { where.push('entity_type = ?'); p.push(q.entityType); }
  if (q.actionPrefix) { where.push("action LIKE ? ESCAPE '!'"); p.push(q.actionPrefix.replace(/[%_!]/g, '!$&') + '%'); }
  const offset = q.cursor ? parseInt(q.cursor, 10) || 0 : 0;
  const limit = clampLimit(q.limit, 50);
  const rows = db.prepare(`SELECT * FROM activity_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`).all(...p, limit + 1, offset) as any[];
  const items: ActivityDto[] = rows.slice(0, limit).map((r) => ({
    id: r.id, occurredAt: r.occurred_at, actorType: r.actor_type, action: r.action, entityType: r.entity_type,
    entityId: r.entity_id, projectId: r.project_id, summary: r.summary,
  }));
  return { items, nextCursor: rows.length > limit ? String(offset + limit) : null };
}
