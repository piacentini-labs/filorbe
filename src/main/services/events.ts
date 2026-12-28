import { DateTime } from 'luxon';
import type { Db } from '../database/db';
import type { EventDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { indexEntity } from './search';
import { assertProjectActive, bump } from './projects';
import { type Ctx, newId, systemZone } from './util';

const SEL = 'SELECT e.*, p.name AS project_name FROM events e LEFT JOIN projects p ON p.id = e.project_id';

function toDto(r: any): EventDto {
  return {
    id: r.id, title: r.title, descriptionMd: r.description_md, location: r.location, allDay: !!r.all_day, startAt: r.start_at, endAt: r.end_at,
    startDate: r.start_date, endDate: r.end_date, timezone: r.timezone, projectId: r.project_id, projectName: r.project_name, taskId: r.task_id,
    origin: r.origin, status: r.status, isReadOnly: !!r.is_read_only, createdAt: r.created_at, updatedAt: r.updated_at, version: r.version,
  };
}

export function getEvent(db: Db, id: string): EventDto {
  const r = db.prepare(`${SEL} WHERE e.id = ? AND e.deleted_at IS NULL`).get(id);
  if (!r) throw notFound('Événement');
  return toDto(r);
}

export function listEventsRange(db: Db, q: { from: string; to: string; projectId?: string | null }): EventDto[] {
  // Les journées entières sont des dates locales : la plage (instants UTC, fin exclusive) est ramenée au premier et au dernier jour locaux touchés.
  const fromDate = DateTime.fromISO(q.from).toISODate()!; const lastDate = DateTime.fromISO(q.to).minus({ milliseconds: 1 }).toISODate()!;
  if (DateTime.fromISO(q.to).diff(DateTime.fromISO(q.from), 'days').days > 400) throw new AppError('VALIDATION', 'Plage trop large (400 jours maximum).');
  const rows = db.prepare(
    `${SEL} WHERE e.deleted_at IS NULL AND ((e.all_day = 0 AND e.start_at < ? AND e.end_at > ?) OR (e.all_day = 1 AND e.start_date <= ? AND e.end_date > ?)) ${q.projectId === null ? 'AND e.project_id IS NULL' : q.projectId ? 'AND e.project_id = ?' : ''} ORDER BY COALESCE(e.start_at, e.start_date || 'T00:00:00.000Z') LIMIT 2000`,
  ).all(q.to, q.from, lastDate, fromDate, ...(q.projectId ? [q.projectId] : []));
  return rows.map(toDto);
}

interface Times { allDay: boolean; startAt?: string; endAt?: string; startDate?: string; endDate?: string }

/** Normalise début/fin : fin « journée entière » exclusive, durée par défaut 1 h. */
export function normalizeTimes(t: Times): { all_day: number; start_at: string | null; end_at: string | null; start_date: string | null; end_date: string | null } {
  if (t.allDay) {
    if (!t.startDate) throw new AppError('VALIDATION', 'Date de début requise.', { startDate: ['Requis'] });
    const end = t.endDate ?? DateTime.fromISO(t.startDate).plus({ days: 1 }).toISODate()!;
    if (end <= t.startDate) throw new AppError('VALIDATION', 'La fin doit suivre le début (fin exclusive).', { endDate: ['Invalide'] });
    return { all_day: 1, start_at: null, end_at: null, start_date: t.startDate, end_date: end };
  }
  if (!t.startAt) throw new AppError('VALIDATION', 'Heure de début requise.', { startAt: ['Requis'] });
  const end = t.endAt ?? DateTime.fromISO(t.startAt).plus({ hours: 1 }).toUTC().toISO()!;
  if (end < t.startAt) throw new AppError('VALIDATION', 'La fin précède le début.', { endAt: ['Invalide'] });
  return { all_day: 0, start_at: t.startAt, end_at: end, start_date: null, end_date: null };
}

export function createEvent(db: Db, ctx: Ctx, i: Times & { title: string; descriptionMd?: string; location?: string; timezone?: string; projectId?: string | null; taskId?: string | null; origin?: string }): EventDto {
  const tm = normalizeTimes(i);
  assertProjectActive(db, i.projectId);
  if (i.taskId) { const t = db.prepare('SELECT 1 FROM tasks WHERE id = ? AND deleted_at IS NULL').get(i.taskId); if (!t) throw notFound('Tâche'); }
  const id = newId();
  db.transaction(() => {
    db.prepare('INSERT INTO events (id, title, description_md, location, all_day, start_at, end_at, start_date, end_date, timezone, project_id, task_id, origin) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.title.trim(), i.descriptionMd ?? '', i.location ?? null, tm.all_day, tm.start_at, tm.end_at, tm.start_date, tm.end_date, i.timezone ?? systemZone(), i.projectId ?? null, i.taskId ?? null, i.origin ?? 'local');
    indexEntity(db, 'event', id);
    logActivity(db, ctx, { action: 'event.created', entityType: 'event', entityId: id, projectId: i.projectId ?? null, summary: `Événement « ${i.title.trim()} » créé` });
  })();
  return getEvent(db, id);
}

export function createEventFromTask(db: Db, ctx: Ctx, taskId: string, t: Times & { timezone?: string }): EventDto {
  const task = db.prepare('SELECT title, project_id FROM tasks WHERE id = ? AND deleted_at IS NULL').get(taskId) as { title: string; project_id: string | null } | undefined;
  if (!task) throw notFound('Tâche');
  return createEvent(db, ctx, { ...t, title: task.title, projectId: task.project_id, taskId, origin: 'task' });
}

function assertWritable(e: EventDto): void {
  if (e.isReadOnly) throw new AppError('FORBIDDEN', 'Événement en lecture seule.');
}

export function updateEvent(db: Db, ctx: Ctx, id: string, v: number, patch: { title?: string; descriptionMd?: string; location?: string | null; projectId?: string | null }): EventDto {
  const cur = getEvent(db, id); assertWritable(cur);
  if (patch.projectId) assertProjectActive(db, patch.projectId);
  const map: Record<string, string> = { title: 'title', descriptionMd: 'description_md', location: 'location', projectId: 'project_id' };
  const sets: string[] = []; const params: unknown[] = [];
  for (const [k, val] of Object.entries(patch)) if (val !== undefined) { sets.push(`${map[k]} = ?`); params.push(k === 'title' ? String(val).trim() : val); }
  if (!sets.length) return cur;
  db.transaction(() => {
    bump(db, 'events', id, v, sets.join(', '), params);
    indexEntity(db, 'event', id);
    logActivity(db, ctx, { action: 'event.updated', entityType: 'event', entityId: id, projectId: cur.projectId, summary: `Événement « ${cur.title} » modifié` });
  })();
  return getEvent(db, id);
}

export function moveEvent(db: Db, ctx: Ctx, id: string, v: number, t: Times): EventDto {
  const cur = getEvent(db, id); assertWritable(cur);
  const tm = normalizeTimes(t);
  db.transaction(() => {
    bump(db, 'events', id, v, 'all_day = ?, start_at = ?, end_at = ?, start_date = ?, end_date = ?', [tm.all_day, tm.start_at, tm.end_at, tm.start_date, tm.end_date]);
    indexEntity(db, 'event', id);
    logActivity(db, ctx, { action: 'event.moved', entityType: 'event', entityId: id, projectId: cur.projectId, summary: `Événement « ${cur.title} » déplacé` });
  })();
  return getEvent(db, id);
}
