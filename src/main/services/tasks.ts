import type { Db } from '../database/db';
import type { Page, TaskDto, TaskStatus } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { indexEntity } from './search';
import { assertProjectActive, bump } from './projects';
import { getNote } from './notes';
import { getTags, setTags } from './tags';
import { type Ctx, newId, nowIso, todayLocal, weekBounds } from './util';

const OPEN = "('todo','in_progress','waiting')";
const SEL = `SELECT t.*, p.name AS project_name,
  EXISTS (SELECT 1 FROM events e WHERE e.task_id = t.id AND e.status <> 'cancelled' AND e.deleted_at IS NULL) AS scheduled,
  (SELECT l.note_id FROM note_task_links l JOIN notes n ON n.id = l.note_id AND n.deleted_at IS NULL WHERE l.task_id = t.id AND l.relation = 'origin') AS origin_note_id
  FROM tasks t LEFT JOIN projects p ON p.id = t.project_id`;

function toDto(db: Db, r: any): TaskDto {
  return {
    id: r.id, projectId: r.project_id, projectName: r.project_name, title: r.title, descriptionMd: r.description_md, priority: r.priority, status: r.status,
    startDate: r.start_date, dueDate: r.due_date, dueTime: r.due_time, completedAt: r.completed_at, origin: r.origin, originNoteId: r.origin_note_id ?? null,
    tags: getTags(db, 'task', r.id), scheduled: !!r.scheduled, createdAt: r.created_at, updatedAt: r.updated_at, version: r.version,
  };
}

export function getTask(db: Db, id: string): TaskDto {
  const r = db.prepare(`${SEL} WHERE t.id = ? AND t.deleted_at IS NULL`).get(id);
  if (!r) throw notFound('Tâche');
  return toDto(db, r);
}

export function listTasks(db: Db, q: { view: string; projectId?: string | null; text?: string }, today = todayLocal()): Page<TaskDto> {
  const where = ['t.deleted_at IS NULL']; const p: unknown[] = []; let order = 't.priority_rank DESC, t.due_date IS NULL, t.due_date, t.created_at DESC';
  const w = weekBounds(today);
  switch (q.view) {
    case 'today': where.push(`t.status IN ${OPEN}`, 't.due_date = ?'); p.push(today); order = 't.priority_rank DESC, t.due_time'; break;
    case 'week': where.push(`t.status IN ${OPEN}`, 't.due_date BETWEEN ? AND ?'); p.push(w.start, w.end); order = 't.due_date, t.priority_rank DESC'; break;
    case 'overdue': where.push(`t.status IN ${OPEN}`, 't.due_date < ?'); p.push(today); order = 't.due_date'; break;
    case 'waiting': where.push("t.status = 'waiting'"); break;
    case 'no_due': where.push(`t.status IN ${OPEN}`, 't.due_date IS NULL'); break;
    case 'done': where.push("t.status = 'done'"); order = 't.completed_at DESC'; break;
    default: where.push(`t.status IN ${OPEN}`);
  }
  if (q.projectId === null) where.push('t.project_id IS NULL');
  else if (q.projectId) { where.push('t.project_id = ?'); p.push(q.projectId); }
  if (q.text) { where.push("t.title LIKE ? ESCAPE '!'"); p.push('%' + q.text.replace(/[%_!]/g, '!$&') + '%'); }
  const rows = db.prepare(`${SEL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 500`).all(...p);
  return { items: rows.map((r) => toDto(db, r)), nextCursor: null };
}

export function listUnscheduled(db: Db, projectId?: string | null): TaskDto[] {
  const rows = db.prepare(`${SEL} WHERE t.deleted_at IS NULL AND t.status IN ${OPEN} AND NOT EXISTS (SELECT 1 FROM events e WHERE e.task_id = t.id AND e.status <> 'cancelled' AND e.deleted_at IS NULL) ${projectId === null ? 'AND t.project_id IS NULL' : projectId ? 'AND t.project_id = ?' : ''} ORDER BY t.priority_rank DESC, t.due_date IS NULL, t.due_date LIMIT 200`).all(...(projectId ? [projectId] : []));
  return rows.map((r) => toDto(db, r));
}

function checkDates(start?: string | null, due?: string | null, time?: string | null): void {
  if (time && !due) throw new AppError('VALIDATION', "Une heure d'échéance exige une date.", { dueTime: ['Date requise'] });
  if (start && due && start > due) throw new AppError('VALIDATION', "La date de début suit l'échéance.", { startDate: ['Début après échéance'] });
}

export function createTask(db: Db, ctx: Ctx, i: { title: string; descriptionMd?: string; projectId?: string | null; priority?: string; startDate?: string | null; dueDate?: string | null; dueTime?: string | null; tags?: string[]; origin?: string }): TaskDto {
  checkDates(i.startDate, i.dueDate, i.dueTime);
  assertProjectActive(db, i.projectId);
  const id = newId();
  db.transaction(() => {
    db.prepare('INSERT INTO tasks (id, project_id, title, description_md, priority, start_date, due_date, due_time, origin) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, i.projectId ?? null, i.title.trim(), i.descriptionMd ?? '', i.priority ?? 'normal', i.startDate ?? null, i.dueDate ?? null, i.dueTime ?? null, i.origin ?? 'manual');
    if (i.tags?.length) setTags(db, 'task', id, i.tags);
    indexEntity(db, 'task', id);
    logActivity(db, ctx, { action: 'task.created', entityType: 'task', entityId: id, projectId: i.projectId ?? null, summary: `Tâche « ${i.title.trim()} » créée` });
  })();
  return getTask(db, id);
}

/** Observation → tâche : l'observation d'origine n'est jamais modifiée (§CdC 7.5). */
export function createTaskFromNote(db: Db, ctx: Ctx, noteId: string, o: { title?: string; dueDate?: string; priority?: string; projectId?: string | null } = {}): TaskDto {
  const n = getNote(db, noteId);
  const title = (o.title ?? (n.title || n.bodyMd.split('\n')[0]!.slice(0, 120))).trim();
  if (!title) throw new AppError('VALIDATION', 'Titre de tâche requis.');
  const projectId = o.projectId === undefined ? n.projectId : o.projectId;
  assertProjectActive(db, projectId);
  const id = newId();
  db.transaction(() => {
    db.prepare("INSERT INTO tasks (id, project_id, title, priority, due_date, origin) VALUES (?,?,?,?,?, 'observation')").run(id, projectId, title, o.priority ?? 'normal', o.dueDate ?? null);
    db.prepare("INSERT INTO note_task_links (note_id, task_id, relation) VALUES (?,?, 'origin')").run(noteId, id);
    indexEntity(db, 'task', id);
    logActivity(db, ctx, { action: 'task.created', entityType: 'task', entityId: id, projectId, summary: `Tâche « ${title} » créée depuis une observation`, changes: { noteId } });
  })();
  return getTask(db, id);
}

export function updateTask(db: Db, ctx: Ctx, id: string, v: number, patch: Record<string, any>): TaskDto {
  const cur = getTask(db, id);
  checkDates(patch.startDate !== undefined ? patch.startDate : cur.startDate, patch.dueDate !== undefined ? patch.dueDate : cur.dueDate, patch.dueTime !== undefined ? patch.dueTime : cur.dueTime);
  if (patch.projectId) assertProjectActive(db, patch.projectId);
  const map: Record<string, string> = { title: 'title', descriptionMd: 'description_md', projectId: 'project_id', priority: 'priority', startDate: 'start_date', dueDate: 'due_date', dueTime: 'due_time' };
  const sets: string[] = []; const params: unknown[] = [];
  for (const [k, val] of Object.entries(patch)) if (k in map && val !== undefined) { sets.push(`${map[k]} = ?`); params.push(k === 'title' ? String(val).trim() : val); }
  if (patch.dueDate === null && patch.dueTime === undefined) { sets.push('due_time = NULL'); }
  db.transaction(() => {
    if (sets.length) bump(db, 'tasks', id, v, sets.join(', '), params); else if (patch.tags !== undefined) bump(db, 'tasks', id, v, 'title = title', []);
    if (patch.tags) setTags(db, 'task', id, patch.tags);
    indexEntity(db, 'task', id);
    logActivity(db, ctx, { action: 'task.updated', entityType: 'task', entityId: id, projectId: patch.projectId !== undefined ? patch.projectId : cur.projectId, summary: `Tâche « ${cur.title} » modifiée`, changes: { fields: Object.keys(patch) } });
  })();
  return getTask(db, id);
}

export function setTaskStatus(db: Db, ctx: Ctx, id: string, v: number, status: TaskStatus): TaskDto {
  const cur = getTask(db, id);
  db.transaction(() => {
    bump(db, 'tasks', id, v, 'status = ?, completed_at = ?', [status, status === 'done' ? (cur.completedAt ?? nowIso()) : null]);
    logActivity(db, ctx, { action: status === 'done' ? 'task.completed' : 'task.status', entityType: 'task', entityId: id, projectId: cur.projectId, summary: `Tâche « ${cur.title} » : ${cur.status} → ${status}` });
  })();
  return getTask(db, id);
}
