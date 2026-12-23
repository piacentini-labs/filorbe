import type { Db } from '../database/db';
import type { SearchHitDto } from '@shared/dto';
import { getTags } from './tags';

type Type = 'project' | 'note' | 'task' | 'event';
export const MARK_OPEN = '\u0001';
export const MARK_CLOSE = '\u0002';

/** (Ré)indexe une entité active ; retire l'entrée si elle est en corbeille, archivée (notes) ou absente. */
export function indexEntity(db: Db, type: Type, id: string): void {
  removeEntity(db, type, id);
  let doc: { title: string; body: string; tags: string; project: string | null; category: string | null; at: string | null } | null = null;
  if (type === 'project') {
    const r = db.prepare('SELECT name, description, notes_md, created_at FROM projects WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (r) doc = { title: r.name, body: `${r.description}\n${r.notes_md}`, tags: getTags(db, 'project', id).join(' '), project: id, category: null, at: r.created_at };
  } else if (type === 'note') {
    const r = db.prepare('SELECT n.title, n.body_md, n.project_id, n.created_at, c.code FROM notes n LEFT JOIN categories c ON c.id = n.category_id WHERE n.id = ? AND n.deleted_at IS NULL AND n.archived_at IS NULL').get(id) as any;
    if (r) doc = { title: r.title, body: r.body_md, tags: getTags(db, 'note', id).join(' '), project: r.project_id, category: r.code, at: r.created_at };
  } else if (type === 'task') {
    const r = db.prepare('SELECT title, description_md, project_id, due_date, created_at FROM tasks WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (r) doc = { title: r.title, body: r.description_md, tags: getTags(db, 'task', id).join(' '), project: r.project_id, category: null, at: r.due_date ?? r.created_at };
  } else {
    const r = db.prepare('SELECT title, description_md, location, project_id, start_at, start_date FROM events WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (r) doc = { title: r.title, body: `${r.description_md}\n${r.location ?? ''}`, tags: '', project: r.project_id, category: null, at: r.start_at ?? r.start_date };
  }
  if (doc) {
    db.prepare('INSERT INTO search_index (title, body, tags, entity_type, entity_id, project_id, category, occurred_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(doc.title, doc.body, doc.tags, type, id, doc.project, doc.category, doc.at);
  }
}

export function removeEntity(db: Db, type: Type, id: string): void {
  db.prepare('DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?').run(type, id);
}

/** Requête FTS5 sûre : jamais de saisie brute dans MATCH (DATABASE.md §7.4). */
export function buildMatch(q: string): string | null {
  const terms = q.normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12).map((t) => t.slice(0, 64));
  if (!terms.length) return null;
  return terms.map((t, i) => `"${t.replace(/"/g, '""')}"${i === terms.length - 1 ? '*' : ''}`).join(' ');
}

export function searchQuery(db: Db, q: { q: string; types?: Type[]; projectId?: string | null; category?: string; from?: string; to?: string; limit?: number }): SearchHitDto[] {
  const m = buildMatch(q.q);
  if (!m) return [];
  const where = ['search_index MATCH ?'];
  const p: unknown[] = [m];
  if (q.types?.length) { where.push(`entity_type IN (${q.types.map(() => '?').join(',')})`); p.push(...q.types); }
  if (q.projectId === null) where.push('project_id IS NULL');
  else if (q.projectId) { where.push('project_id = ?'); p.push(q.projectId); }
  if (q.category) { where.push('category = ?'); p.push(q.category); }
  if (q.from) { where.push('substr(occurred_at,1,10) >= ?'); p.push(q.from); }
  if (q.to) { where.push('substr(occurred_at,1,10) <= ?'); p.push(q.to); }
  const rows = db.prepare(
    `SELECT title, entity_type, entity_id, project_id, occurred_at, snippet(search_index, 1, '${MARK_OPEN}', '${MARK_CLOSE}', '…', 12) AS excerpt FROM search_index WHERE ${where.join(' AND ')} ORDER BY bm25(search_index, 8.0, 1.0, 4.0) LIMIT ?`,
  ).all(...p, Math.min(q.limit ?? 30, 100)) as any[];
  return rows.map((r) => ({ entityType: r.entity_type, entityId: r.entity_id, projectId: r.project_id, title: r.title, excerpt: r.excerpt, occurredAt: r.occurred_at }));
}

/** Ré-indexation complète (idempotente) des éléments actifs. */
export function reindexAll(db: Db): number {
  db.prepare('DELETE FROM search_index').run();
  let n = 0;
  const run = (type: Type, sql: string) => {
    for (const r of db.prepare(sql).all() as { id: string }[]) { indexEntity(db, type, r.id); n++; }
  };
  run('project', 'SELECT id FROM projects WHERE deleted_at IS NULL');
  run('note', 'SELECT id FROM notes WHERE deleted_at IS NULL AND archived_at IS NULL');
  run('task', 'SELECT id FROM tasks WHERE deleted_at IS NULL');
  run('event', 'SELECT id FROM events WHERE deleted_at IS NULL');
  return n;
}

export function indexIsConsistent(db: Db): boolean {
  const idx = (t: string) => (db.prepare('SELECT COUNT(*) c FROM search_index WHERE entity_type = ?').get(t) as { c: number }).c;
  const cnt = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  return idx('project') === cnt('SELECT COUNT(*) c FROM projects WHERE deleted_at IS NULL')
    && idx('note') === cnt('SELECT COUNT(*) c FROM notes WHERE deleted_at IS NULL AND archived_at IS NULL')
    && idx('task') === cnt('SELECT COUNT(*) c FROM tasks WHERE deleted_at IS NULL')
    && idx('event') === cnt('SELECT COUNT(*) c FROM events WHERE deleted_at IS NULL');
}
