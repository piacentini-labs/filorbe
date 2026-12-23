import type { Db } from '../database/db';
import type { Page, ProjectDto, ProjectStatus } from '@shared/dto';
import { AppError, notFound, conflict } from '../errors';
import { getFolder } from './folders';
import { logActivity } from './activity';
import { indexEntity } from './search';
import { type Ctx, newId, nowIso } from './util';

/** UPDATE à concurrence optimiste ; ignore les éléments en corbeille (convention D07 : `deleted_at IS NULL`). */
export function bump(db: Db, table: 'projects' | 'notes' | 'tasks' | 'events', id: string, v: number, setSql: string, params: unknown[]): void {
  const r = db.prepare(`UPDATE ${table} SET ${setSql} WHERE id = ? AND version = ? AND deleted_at IS NULL`).run(...params, id, v);
  if (r.changes === 0) {
    const row = db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(id);
    throw row ? conflict() : notFound();
  }
}

const COLS = `p.*,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status IN ('todo','in_progress','waiting')) AS open_tasks,
  (SELECT COUNT(*) FROM notes n WHERE n.project_id = p.id AND n.deleted_at IS NULL AND n.archived_at IS NULL) AS notes_count,
  (SELECT COUNT(*) FROM events e WHERE e.project_id = p.id AND e.deleted_at IS NULL) AS events_count,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status = 'done') AS done_tasks,
  (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status <> 'cancelled') AS live_tasks`;

export function toProjectDto(r: any): ProjectDto {
  const progress = r.progress_override ?? (r.live_tasks === 0 ? null : Math.floor((100 * r.done_tasks) / r.live_tasks));
  return {
    id: r.id, name: r.name, description: r.description, priority: r.priority, status: r.status, previousStatus: r.previous_status,
    aiAccess: r.ai_access, folderId: r.folder_id ?? null, color: r.color, notesMd: r.notes_md, progress, progressOverride: r.progress_override,
    counts: { openTasks: r.open_tasks, notes: r.notes_count, events: r.events_count },
    createdAt: r.created_at, updatedAt: r.updated_at, completedAt: r.completed_at, archivedAt: r.archived_at, version: r.version,
  };
}

export function getProject(db: Db, id: string): ProjectDto {
  const r = db.prepare(`SELECT ${COLS} FROM projects p WHERE p.id = ? AND p.deleted_at IS NULL`).get(id);
  if (!r) throw notFound('Projet');
  return toProjectDto(r);
}

export function assertProjectActive(db: Db, id: string | null | undefined): void {
  if (!id) return;
  const r = db.prepare('SELECT deleted_at FROM projects WHERE id = ?').get(id) as { deleted_at: string | null } | undefined;
  if (!r) throw notFound('Projet');
  if (r.deleted_at) throw new AppError('IN_TRASH', 'Le projet est dans la corbeille.');
}

export function listProjects(db: Db, q: { status?: ProjectStatus[]; text?: string; archived?: boolean }): Page<ProjectDto> {
  const where = ['p.deleted_at IS NULL'];
  const p: unknown[] = [];
  where.push(q.archived ? "p.status = 'archived'" : "p.status <> 'archived'");
  if (q.status?.length) { where.push(`p.status IN (${q.status.map(() => '?').join(',')})`); p.push(...q.status); }
  if (q.text) { where.push("p.name LIKE ? ESCAPE '!'"); p.push('%' + q.text.replace(/[%_!]/g, '!$&') + '%'); }
  const rows = db.prepare(`SELECT ${COLS} FROM projects p WHERE ${where.join(' AND ')} ORDER BY p.priority_rank DESC, p.name COLLATE NOCASE LIMIT 500`).all(...p);
  return { items: rows.map(toProjectDto), nextCursor: null };
}

export function createProject(db: Db, ctx: Ctx, i: { name: string; description?: string; priority?: string; status?: ProjectStatus; color?: string; notesMd?: string; folderId?: string | null }): ProjectDto {
  if (i.status === 'archived') throw new AppError('VALIDATION', "Utilisez « Archiver » pour archiver un projet.");
  if (i.folderId) getFolder(db, i.folderId);
  const id = newId();
  const status = i.status ?? 'to_start';
  db.transaction(() => {
    db.prepare('INSERT INTO projects (id, name, description, priority, status, color, notes_md, completed_at, folder_id) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, i.name.trim(), i.description ?? '', i.priority ?? 'normal', status, i.color ?? null, i.notesMd ?? '', status === 'done' ? nowIso() : null, i.folderId ?? null);
    indexEntity(db, 'project', id);
    logActivity(db, ctx, { action: 'project.created', entityType: 'project', entityId: id, projectId: id, summary: `Projet « ${i.name.trim()} » créé` });
  })();
  return getProject(db, id);
}

export function updateProject(db: Db, ctx: Ctx, id: string, v: number, patch: Record<string, unknown>): ProjectDto {
  const map: Record<string, string> = { name: 'name', description: 'description', priority: 'priority', color: 'color', notesMd: 'notes_md', progressOverride: 'progress_override' };
  const sets: string[] = []; const params: unknown[] = [];
  for (const [k, val] of Object.entries(patch)) if (k in map && val !== undefined) { sets.push(`${map[k]} = ?`); params.push(typeof val === 'string' && k === 'name' ? val.trim() : val); }
  if (!sets.length) return getProject(db, id);
  db.transaction(() => {
    bump(db, 'projects', id, v, sets.join(', '), params);
    indexEntity(db, 'project', id);
    logActivity(db, ctx, { action: 'project.updated', entityType: 'project', entityId: id, projectId: id, summary: 'Projet modifié', changes: { fields: Object.keys(patch) } });
  })();
  return getProject(db, id);
}

export function setProjectStatus(db: Db, ctx: Ctx, id: string, v: number, status: Exclude<ProjectStatus, 'archived'>): ProjectDto {
  const cur = getProject(db, id);
  if (cur.status === 'archived') throw new AppError('PRECONDITION', 'Projet archivé : restaurez-le d\'abord.');
  db.transaction(() => {
    bump(db, 'projects', id, v, 'status = ?, completed_at = ?', [status, status === 'done' ? (cur.completedAt ?? nowIso()) : null]);
    logActivity(db, ctx, { action: 'project.status', entityType: 'project', entityId: id, projectId: id, summary: `Statut du projet « ${cur.name} » : ${cur.status} → ${status}` });
  })();
  return getProject(db, id);
}

export function archiveProject(db: Db, ctx: Ctx, id: string, v: number): ProjectDto {
  const cur = getProject(db, id);
  if (cur.status === 'archived') throw new AppError('PRECONDITION', 'Projet déjà archivé.');
  db.transaction(() => {
    bump(db, 'projects', id, v, "status = 'archived', previous_status = ?, archived_at = ?", [cur.status, nowIso()]);
    logActivity(db, ctx, { action: 'project.archived', entityType: 'project', entityId: id, projectId: id, summary: `Projet « ${cur.name} » archivé` });
  })();
  return getProject(db, id);
}

export function restoreProject(db: Db, ctx: Ctx, id: string, v: number): ProjectDto {
  const cur = getProject(db, id);
  if (cur.status !== 'archived') throw new AppError('PRECONDITION', 'Ce projet n\'est pas archivé.');
  db.transaction(() => {
    bump(db, 'projects', id, v, 'status = ?, previous_status = NULL, archived_at = NULL', [cur.previousStatus ?? 'to_start']);
    logActivity(db, ctx, { action: 'project.unarchived', entityType: 'project', entityId: id, projectId: id, summary: `Projet « ${cur.name} » désarchivé` });
  })();
  return getProject(db, id);
}

export function projectTrashPreview(db: Db, id: string) {
  getProject(db, id);
  const c = (sql: string) => (db.prepare(sql).get(id) as { c: number }).c;
  return {
    notes: c('SELECT COUNT(*) c FROM notes WHERE project_id = ? AND deleted_at IS NULL'),
    tasks: c('SELECT COUNT(*) c FROM tasks WHERE project_id = ? AND deleted_at IS NULL'),
    events: c('SELECT COUNT(*) c FROM events WHERE project_id = ? AND deleted_at IS NULL'),
    attachments: c('SELECT COUNT(*) c FROM attachments WHERE project_id = ? AND deleted_at IS NULL'),
  };
}
