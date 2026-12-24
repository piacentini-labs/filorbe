import { DateTime } from 'luxon';
import type { Db } from '../database/db';
import type { NoteDto, NoteRevisionDto, Page } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { indexEntity } from './search';
import { assertProjectActive, bump } from './projects';
import { getTags, setTags } from './tags';
import { type Ctx, newId, nowIso, encodeCursor, decodeCursor, clampLimit } from './util';

const SEL = `SELECT n.*, c.code AS category_code, p.name AS project_name FROM notes n
  LEFT JOIN categories c ON c.id = n.category_id LEFT JOIN projects p ON p.id = n.project_id`;

function toDto(db: Db, r: any): NoteDto {
  const links = db.prepare('SELECT l.task_id FROM note_task_links l JOIN tasks t ON t.id = l.task_id WHERE l.note_id = ? AND t.deleted_at IS NULL').all(r.id) as { task_id: string }[];
  return {
    id: r.id, projectId: r.project_id, projectName: r.project_name, kind: r.kind, title: r.title, bodyMd: r.body_md, category: r.category_code,
    status: r.status, resolvedAt: r.resolved_at, archivedAt: r.archived_at, tags: getTags(db, 'note', r.id), origin: r.origin,
    linkedTaskIds: links.map((l) => l.task_id), createdAt: r.created_at, updatedAt: r.updated_at, version: r.version,
  };
}

export function getNote(db: Db, id: string): NoteDto {
  const r = db.prepare(`${SEL} WHERE n.id = ? AND n.deleted_at IS NULL`).get(id);
  if (!r) throw notFound('Note');
  return toDto(db, r);
}

function categoryId(db: Db, code: string | null | undefined): string | null {
  if (!code) return null;
  const r = db.prepare("SELECT id FROM categories WHERE scope = 'note' AND code = ?").get(code) as { id: string } | undefined;
  return r?.id ?? null;
}

/** Bornes UTC d'une journée locale [début, fin[ : à utiliser pour comparer une date locale à un horodatage UTC (journées de 23 h et 25 h comprises). */
export const dayStartUtc = (d: string) => DateTime.fromISO(d).startOf('day').toUTC().toISO()!;
export const dayEndUtc = (d: string) => DateTime.fromISO(d).plus({ days: 1 }).startOf('day').toUTC().toISO()!;

export function listNotes(db: Db, q: { projectId?: string | null; kind?: string; category?: string; status?: string; from?: string; to?: string; text?: string; archived?: boolean; cursor?: string; limit?: number }): Page<NoteDto> {
  const where = ['n.deleted_at IS NULL']; const p: unknown[] = [];
  where.push(q.archived ? 'n.archived_at IS NOT NULL' : 'n.archived_at IS NULL');
  if (q.projectId === null) where.push('n.project_id IS NULL');
  else if (q.projectId) { where.push('n.project_id = ?'); p.push(q.projectId); }
  if (q.kind) { where.push('n.kind = ?'); p.push(q.kind); }
  if (q.category) { where.push('c.code = ?'); p.push(q.category); }
  if (q.status) { where.push('n.status = ?'); p.push(q.status); }
  if (q.from) { where.push('n.created_at >= ?'); p.push(dayStartUtc(q.from)); }
  if (q.to) { where.push('n.created_at < ?'); p.push(dayEndUtc(q.to)); }
  if (q.text) { where.push("(n.title LIKE ? ESCAPE '!' OR n.body_md LIKE ? ESCAPE '!')"); const t = '%' + q.text.replace(/[%_!]/g, '!$&') + '%'; p.push(t, t); }
  const cur = decodeCursor(q.cursor);
  if (cur) { where.push('(n.created_at, n.id) < (?, ?)'); p.push(cur[0], cur[1]); }
  const limit = clampLimit(q.limit);
  const rows = db.prepare(`${SEL} WHERE ${where.join(' AND ')} ORDER BY n.created_at DESC, n.id DESC LIMIT ?`).all(...p, limit + 1) as any[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { items: page.map((r) => toDto(db, r)), nextCursor: rows.length > limit && last ? encodeCursor(last.created_at, last.id) : null };
}

export function createNote(db: Db, ctx: Ctx, i: { projectId?: string | null; kind?: 'observation' | 'note'; title?: string; bodyMd?: string; category?: string; tags?: string[]; origin?: 'manual' | 'quick_capture' | 'ai' | 'import' }): NoteDto {
  const title = (i.title ?? '').trim(); const body = i.bodyMd ?? '';
  if (!title && !body.trim()) throw new AppError('VALIDATION', 'Saisissez un titre ou un contenu.', { title: ['Titre ou contenu requis'] });
  assertProjectActive(db, i.projectId);
  const id = newId();
  db.transaction(() => {
    db.prepare('INSERT INTO notes (id, project_id, kind, title, body_md, category_id, origin) VALUES (?,?,?,?,?,?,?)')
      .run(id, i.projectId ?? null, i.kind ?? 'observation', title, body, categoryId(db, i.category), i.origin ?? 'manual');
    if (i.tags?.length) setTags(db, 'note', id, i.tags);
    indexEntity(db, 'note', id);
    logActivity(db, ctx, { action: 'note.created', entityType: 'note', entityId: id, projectId: i.projectId ?? null, summary: `Note « ${title || body.slice(0, 40)} » créée` });
  })();
  return getNote(db, id);
}

export function updateNote(db: Db, ctx: Ctx, id: string, v: number, patch: { title?: string; bodyMd?: string; category?: string | null; tags?: string[] }): NoteDto {
  const cur = getNote(db, id);
  const sets: string[] = []; const params: unknown[] = [];
  const contentChanged = (patch.title !== undefined && patch.title !== cur.title) || (patch.bodyMd !== undefined && patch.bodyMd !== cur.bodyMd);
  if (patch.title !== undefined) { sets.push('title = ?'); params.push(patch.title.trim()); }
  if (patch.bodyMd !== undefined) { sets.push('body_md = ?'); params.push(patch.bodyMd); }
  if (patch.category !== undefined) { sets.push('category_id = ?'); params.push(categoryId(db, patch.category)); }
  const newTitle = patch.title !== undefined ? patch.title.trim() : cur.title; const newBody = patch.bodyMd ?? cur.bodyMd;
  if (!newTitle && !newBody.trim()) throw new AppError('VALIDATION', 'Titre ou contenu requis.');
  db.transaction(() => {
    if (sets.length) bump(db, 'notes', id, v, sets.join(', '), params);
    else if (patch.tags === undefined) return;
    else bump(db, 'notes', id, v, 'title = title', []);
    if (contentChanged) {
      const rev = ((db.prepare('SELECT COALESCE(MAX(revision),0) r FROM note_revisions WHERE note_id = ?').get(id) as { r: number }).r) + 1;
      db.prepare('INSERT INTO note_revisions (id, note_id, revision, title, body_md, category_id, edited_at, actor_type) VALUES (?,?,?,?,?,?,?,?)')
        .run(newId(), id, rev, cur.title, cur.bodyMd, null, nowIso(), ctx.actor);
      db.prepare('DELETE FROM note_revisions WHERE note_id = ? AND revision <= ?').run(id, rev - 50);
    }
    if (patch.tags) setTags(db, 'note', id, patch.tags);
    indexEntity(db, 'note', id);
    logActivity(db, ctx, { action: 'note.updated', entityType: 'note', entityId: id, projectId: cur.projectId, summary: `Note « ${newTitle || newBody.slice(0, 40)} » modifiée`, changes: { fields: Object.keys(patch), bodyMd: patch.bodyMd !== undefined ? 'changed' : undefined } });
  })();
  return getNote(db, id);
}

export function setNoteStatus(db: Db, ctx: Ctx, id: string, v: number, status: 'open' | 'resolved'): NoteDto {
  const cur = getNote(db, id);
  db.transaction(() => {
    bump(db, 'notes', id, v, 'status = ?, resolved_at = ?', [status, status === 'resolved' ? nowIso() : null]);
    logActivity(db, ctx, { action: status === 'resolved' ? 'note.resolved' : 'note.reopened', entityType: 'note', entityId: id, projectId: cur.projectId, summary: `Observation « ${cur.title || 'sans titre'} » ${status === 'resolved' ? 'résolue' : 'rouverte'}` });
  })();
  return getNote(db, id);
}

export function assignNoteProject(db: Db, ctx: Ctx, id: string, v: number, projectId: string | null): NoteDto {
  assertProjectActive(db, projectId);
  const cur = getNote(db, id);
  db.transaction(() => {
    bump(db, 'notes', id, v, 'project_id = ?', [projectId]);
    indexEntity(db, 'note', id);
    logActivity(db, ctx, { action: 'note.assigned', entityType: 'note', entityId: id, projectId, summary: `Note « ${cur.title || 'sans titre'} » rattachée`, changes: { from: cur.projectId, to: projectId } });
  })();
  return getNote(db, id);
}

export function setNoteArchived(db: Db, ctx: Ctx, id: string, v: number, archived: boolean): NoteDto {
  const cur = getNote(db, id);
  db.transaction(() => {
    bump(db, 'notes', id, v, 'archived_at = ?', [archived ? nowIso() : null]);
    indexEntity(db, 'note', id);
    logActivity(db, ctx, { action: archived ? 'note.archived' : 'note.unarchived', entityType: 'note', entityId: id, projectId: cur.projectId, summary: `Note « ${cur.title || 'sans titre'} » ${archived ? 'archivée' : 'désarchivée'}` });
  })();
  return getNote(db, id);
}

export function noteRevisions(db: Db, id: string): NoteRevisionDto[] {
  getNote(db, id);
  return (db.prepare('SELECT revision, title, body_md, edited_at, actor_type FROM note_revisions WHERE note_id = ? ORDER BY revision DESC').all(id) as any[])
    .map((r) => ({ revision: r.revision, title: r.title, bodyMd: r.body_md, editedAt: r.edited_at, actorType: r.actor_type }));
}
