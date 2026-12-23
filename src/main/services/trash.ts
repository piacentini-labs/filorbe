import { randomBytes } from 'node:crypto';
import type { Db } from '../database/db';
import type { Page, TrashItemDto } from '@shared/dto';
import { AppError, notFound, conflict, inTrash } from '../errors';
import { logActivity } from './activity';
import { indexEntity, removeEntity } from './search';
import { type Ctx, newId, nowIso, encodeCursor, decodeCursor, clampLimit } from './util';

type RootType = 'project' | 'note' | 'task' | 'event' | 'attachment';
const TABLE: Record<RootType, 'projects' | 'notes' | 'tasks' | 'events' | 'attachments'> = { project: 'projects', note: 'notes', task: 'tasks', event: 'events', attachment: 'attachments' };
const IDX: Partial<Record<RootType, 'project' | 'note' | 'task' | 'event'>> = { project: 'project', note: 'note', task: 'task', event: 'event' };
const LABEL_SQL: Record<RootType, string> = { project: 'name', note: "COALESCE(NULLIF(title,''), substr(body_md,1,60))", task: 'title', event: 'title', attachment: 'file_name' };

interface Batch { id: string; root_type: RootType; root_id: string; root_label: string; mode: 'single' | 'with_content' | 'detach'; counts: string; total_bytes: number; deleted_at: string; actor_type: string }

export interface TrashDeps { onBlobsOrphaned?: (paths: string[]) => void }

export class TrashService {
  private tokens = new Map<string, { batchIds: string[]; expires: number; sig: string }>();
  constructor(private db: Db, private deps: TrashDeps = {}) {}

  // ---------- mise à la corbeille ----------
  trash(ctx: Ctx, type: Exclude<RootType, never>, id: string, v: number | null, mode: 'single' | 'with_content' | 'detach' = 'single'): { batchId: string } {
    const db = this.db;
    const table = TABLE[type];
    if (type === 'project' && mode === 'single') mode = 'with_content';
    if (type !== 'project') mode = 'single';
    const row = db.prepare(`SELECT *, ${LABEL_SQL[type]} AS label FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(id) as any;
    if (!row) throw notFound();
    if (v !== null && row.version !== undefined && row.version !== v) throw conflict();
    if (type === 'event' && row.is_read_only) throw new AppError('FORBIDDEN', 'Événement en lecture seule.');
    const batchId = newId(); const now = nowIso();
    const label = String(row.label ?? '').trim() || '(sans titre)';
    const projectId: string | null = type === 'project' ? id : (row.project_id ?? null);
    db.transaction(() => {
      db.prepare("INSERT INTO deletion_batches (id, root_type, root_id, root_label, mode, counts, total_bytes, actor_type) VALUES (?,?,?,?,?, '{}', 0, ?)")
        .run(batchId, type, id, label.slice(0, 300), mode, ctx.actor === 'ai' ? 'system' : ctx.actor);
      const mark = (t: string, where: string, ...p: unknown[]) => db.prepare(`UPDATE ${t} SET deleted_at = ?, deletion_batch_id = ? WHERE ${where} AND deleted_at IS NULL`).run(now, batchId, ...p);
      let detached: Record<string, string[]> | undefined;
      mark(table, 'id = ?', id);
      if (type === 'project') {
        if (mode === 'with_content') {
          mark('notes', 'project_id = ?', id); mark('tasks', 'project_id = ?', id); mark('events', 'project_id = ?', id);
        } else {
          detached = {};
          for (const t of ['notes', 'tasks', 'events'] as const) {
            detached[t] = (db.prepare(`SELECT id FROM ${t} WHERE project_id = ? AND deleted_at IS NULL LIMIT 500`).all(id) as { id: string }[]).map((r) => r.id);
            db.prepare(`UPDATE ${t} SET project_id = NULL WHERE project_id = ? AND deleted_at IS NULL`).run(id);
          }
        }
      }
      // pièces jointes : directes, ou appartenant à un élément de ce lot
      db.prepare(`UPDATE attachments SET deleted_at = ?, deletion_batch_id = ? WHERE deleted_at IS NULL AND (
        id = ? OR project_id IN (SELECT id FROM projects WHERE deletion_batch_id = ?) OR note_id IN (SELECT id FROM notes WHERE deletion_batch_id = ?)
        OR task_id IN (SELECT id FROM tasks WHERE deletion_batch_id = ?) OR event_id IN (SELECT id FROM events WHERE deletion_batch_id = ?))`)
        .run(now, batchId, type === 'attachment' ? id : '', batchId, batchId, batchId, batchId);
      const c = (t: string) => (db.prepare(`SELECT COUNT(*) c FROM ${t} WHERE deletion_batch_id = ?`).get(batchId) as { c: number }).c;
      const counts = { notes: c('notes'), tasks: c('tasks'), events: c('events'), attachments: c('attachments') };
      const bytes = (db.prepare('SELECT COALESCE(SUM(size_bytes),0) s FROM attachments WHERE deletion_batch_id = ?').get(batchId) as { s: number }).s;
      db.prepare('UPDATE deletion_batches SET counts = ?, total_bytes = ? WHERE id = ?').run(JSON.stringify(counts), bytes, batchId);
      // retrait de l'index de recherche
      for (const [ty, tb] of [['project', 'projects'], ['note', 'notes'], ['task', 'tasks'], ['event', 'events']] as const) {
        for (const r of db.prepare(`SELECT id FROM ${tb} WHERE deletion_batch_id = ?`).all(batchId) as { id: string }[]) removeEntity(db, ty, r.id);
      }
      logActivity(db, ctx, { action: `${type}.trashed`, entityType: type, entityId: id, projectId, summary: `${this.noun(type)} « ${label} » mis à la corbeille`, changes: { mode, counts, detached } });
    })();
    return { batchId };
  }

  private noun(t: RootType): string { return { project: 'Projet', note: 'Note', task: 'Tâche', event: 'Événement', attachment: 'Pièce jointe' }[t]; }

  // ---------- consultation ----------
  private toItem(b: Batch): TrashItemDto {
    let parentInTrash = false;
    if (b.root_type === 'note' || b.root_type === 'task' || b.root_type === 'event') {
      const r = this.db.prepare(`SELECT p.deleted_at FROM ${TABLE[b.root_type]} x JOIN projects p ON p.id = x.project_id WHERE x.id = ?`).get(b.root_id) as { deleted_at: string | null } | undefined;
      parentInTrash = !!r?.deleted_at;
    }
    return { batchId: b.id, rootType: b.root_type, rootId: b.root_id, label: b.root_label, mode: b.mode, counts: JSON.parse(b.counts), totalBytes: b.total_bytes, deletedAt: b.deleted_at, actorType: b.actor_type, parentInTrash };
  }

  list(q: { rootType?: RootType; text?: string; cursor?: string; limit?: number }): Page<TrashItemDto> {
    const where: string[] = []; const p: unknown[] = [];
    if (q.rootType) { where.push('root_type = ?'); p.push(q.rootType); }
    if (q.text) { where.push("root_label LIKE ? ESCAPE '!'"); p.push('%' + q.text.replace(/[%_!]/g, '!$&') + '%'); }
    const cur = decodeCursor(q.cursor);
    if (cur) { where.push('(deleted_at, id) < (?, ?)'); p.push(cur[0], cur[1]); }
    const limit = clampLimit(q.limit);
    const rows = this.db.prepare(`SELECT * FROM deletion_batches ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY deleted_at DESC, id DESC LIMIT ?`).all(...p, limit + 1) as Batch[];
    const page = rows.slice(0, limit); const last = page[page.length - 1];
    return { items: page.map((b) => this.toItem(b)), nextCursor: rows.length > limit && last ? encodeCursor(last.deleted_at, last.id) : null };
  }

  get(batchId: string) {
    const b = this.db.prepare('SELECT * FROM deletion_batches WHERE id = ?').get(batchId) as Batch | undefined;
    if (!b) throw notFound('Lot de corbeille');
    const contents = this.db.prepare(`
      SELECT 'project' AS type, id, name AS label FROM projects WHERE deletion_batch_id = @b
      UNION ALL SELECT 'note', id, COALESCE(NULLIF(title,''), substr(body_md,1,60)) FROM notes WHERE deletion_batch_id = @b
      UNION ALL SELECT 'task', id, title FROM tasks WHERE deletion_batch_id = @b
      UNION ALL SELECT 'event', id, title FROM events WHERE deletion_batch_id = @b
      UNION ALL SELECT 'attachment', id, file_name FROM attachments WHERE deletion_batch_id = @b LIMIT 200`).all({ b: batchId }) as { type: string; id: string; label: string }[];
    return { item: this.toItem(b), contents };
  }

  stats(): { batches: number; totalBytes: number } {
    const r = this.db.prepare('SELECT COUNT(*) c, COALESCE(SUM(total_bytes),0) s FROM deletion_batches').get() as { c: number; s: number };
    return { batches: r.c, totalBytes: r.s };
  }

  // ---------- restauration ----------
  restore(ctx: Ctx, batchId: string, strategy: 'default' | 'to_inbox' = 'default'): { restored: { type: string; id: string }[] } {
    const db = this.db;
    const b = db.prepare('SELECT * FROM deletion_batches WHERE id = ?').get(batchId) as Batch | undefined;
    if (!b) throw notFound('Lot de corbeille');
    const restored: { type: string; id: string }[] = [];
    db.transaction(() => {
      const clear = (t: string, where: string, ...p: unknown[]) => db.prepare(`UPDATE ${t} SET deleted_at = NULL, deletion_batch_id = NULL WHERE ${where}`).run(...p);
      const rootTable = TABLE[b.root_type];
      if (b.root_type === 'project') {
        clear('projects', 'id = ? AND deletion_batch_id = ?', b.root_id, batchId);
      } else if (b.root_type === 'attachment') {
        try { clear('attachments', 'id = ? AND deletion_batch_id = ?', b.root_id, batchId); } catch { throw inTrash("Restaurez d'abord l'élément auquel appartient cette pièce jointe."); }
      } else {
        const proj = db.prepare(`SELECT x.project_id, p.deleted_at FROM ${rootTable} x LEFT JOIN projects p ON p.id = x.project_id WHERE x.id = ?`).get(b.root_id) as { project_id: string | null; deleted_at: string | null } | undefined;
        if (proj?.project_id && proj.deleted_at) {
          if (strategy !== 'to_inbox') throw inTrash('Le projet de cet élément est dans la corbeille : restaurez-le d\'abord, ou restaurez cet élément dans « À trier ».');
          db.prepare(`UPDATE ${rootTable} SET project_id = NULL, deleted_at = NULL, deletion_batch_id = NULL WHERE id = ? AND deletion_batch_id = ?`).run(b.root_id, batchId);
        } else clear(rootTable, 'id = ? AND deletion_batch_id = ?', b.root_id, batchId);
      }
      // dépendants du lot (parent déjà actif)
      for (const t of ['notes', 'tasks', 'events', 'attachments'] as const) {
        const ids = (db.prepare(`SELECT id FROM ${t} WHERE deletion_batch_id = ?`).all(batchId) as { id: string }[]).map((r) => r.id);
        if (ids.length) clear(t, 'deletion_batch_id = ?', batchId);
        const ty = t === 'attachments' ? null : IDX[t.slice(0, -1) as RootType];
        for (const i of ids) { restored.push({ type: t.slice(0, -1), id: i }); if (ty) indexEntity(db, ty, i); }
      }
      restored.push({ type: b.root_type, id: b.root_id });
      const ty = IDX[b.root_type]; if (ty) indexEntity(db, ty, b.root_id);
      db.prepare('DELETE FROM deletion_batches WHERE id = ?').run(batchId);
      logActivity(db, ctx, { action: `${b.root_type}.restored`, entityType: b.root_type, entityId: b.root_id, summary: `${this.noun(b.root_type)} « ${b.root_label} » restauré depuis la corbeille`, changes: { strategy } });
    })();
    return { restored };
  }

  // ---------- purge (suppression définitive) ----------
  purgePreview(sel: { batchIds: string[] } | { all: true }) {
    const batches = ('all' in sel
      ? this.db.prepare('SELECT * FROM deletion_batches').all()
      : this.db.prepare(`SELECT * FROM deletion_batches WHERE id IN (${sel.batchIds.map(() => '?').join(',')})`).all(...sel.batchIds)) as Batch[];
    if (!batches.length) throw notFound('Corbeille vide');
    if ('batchIds' in sel && batches.length !== new Set(sel.batchIds).size) throw notFound('Lot de corbeille');
    const counts = { notes: 0, tasks: 0, events: 0, attachments: 0, roots: batches.length };
    let totalBytes = 0;
    for (const b of batches) { const c = JSON.parse(b.counts); counts.notes += c.notes; counts.tasks += c.tasks; counts.events += c.events; counts.attachments += c.attachments; totalBytes += b.total_bytes; }
    const ids = batches.map((b) => b.id).sort();
    const purgeToken = randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + 5 * 60_000;
    this.tokens.set(purgeToken, { batchIds: ids, expires: expiresAt, sig: this.signature(ids) });
    return { purgeToken, counts, totalBytes, includesProjects: batches.some((b) => b.root_type === 'project'), expiresAt: new Date(expiresAt).toISOString(), labels: batches.slice(0, 20).map((b) => b.root_label) };
  }

  private signature(ids: string[]): string {
    const rows = this.db.prepare(`SELECT id, deleted_at, counts FROM deletion_batches WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids) as any[];
    return JSON.stringify(rows);
  }

  purge(ctx: Ctx, purgeToken: string): { purged: { type: string; id: string }[]; bytesFreed: number } {
    const t = this.tokens.get(purgeToken);
    this.tokens.delete(purgeToken); // usage unique
    if (!t || t.expires < Date.now()) throw new AppError('CONFIRMATION_REQUIRED', 'Confirmation expirée ou invalide : relancez la suppression.');
    if (t.sig !== this.signature(t.batchIds)) throw conflict();
    const db = this.db; const purged: { type: string; id: string }[] = []; let bytes = 0;
    const blobPaths: string[] = [];
    db.transaction(() => {
      for (const id of t.batchIds) {
        const b = db.prepare('SELECT * FROM deletion_batches WHERE id = ?').get(id) as Batch;
        bytes += b.total_bytes;
        for (const r of db.prepare('SELECT stored_path FROM attachments WHERE deletion_batch_id = ?').all(id) as { stored_path: string }[]) blobPaths.push(r.stored_path);
        if (b.root_type === 'project') {
          for (const tb of ['notes', 'tasks', 'events'] as const) db.prepare(`UPDATE ${tb} SET project_id = NULL WHERE project_id = ? AND deleted_at IS NOT NULL AND deletion_batch_id <> ?`).run(b.root_id, id);
        }
        for (const tb of ['attachments', 'notes', 'tasks', 'events', 'projects'] as const) db.prepare(`DELETE FROM ${tb} WHERE deletion_batch_id = ?`).run(id);
        db.prepare('DELETE FROM deletion_batches WHERE id = ?').run(id);
        purged.push({ type: b.root_type, id: b.root_id });
        logActivity(db, ctx, { action: `${b.root_type}.purged`, entityType: b.root_type, entityId: b.root_id, summary: `${this.noun(b.root_type)} « ${b.root_label} » supprimé définitivement`, changes: { label: b.root_label, counts: JSON.parse(b.counts), bytes: b.total_bytes } });
      }
      // lots dont la racine a disparu par CASCADE (ex. pièce jointe d'un élément purgé)
      for (const tb of ['project', 'note', 'task', 'event', 'attachment'] as const) {
        db.prepare(`DELETE FROM deletion_batches WHERE root_type = ? AND NOT EXISTS (SELECT 1 FROM ${TABLE[tb]} x WHERE x.id = deletion_batches.root_id)`).run(tb);
      }
      if (t.batchIds.length > 1) logActivity(db, ctx, { action: 'trash.purged', entityType: 'system', summary: `${t.batchIds.length} éléments supprimés définitivement` });
    })();
    // blobs devenus orphelins (aucune ligne ne les référence) : suppression immédiate après COMMIT
    const orphan = [...new Set(blobPaths)].filter((p) => !db.prepare('SELECT 1 FROM attachments WHERE stored_path = ? LIMIT 1').get(p));
    if (orphan.length) this.deps.onBlobsOrphaned?.(orphan);
    try { db.pragma('incremental_vacuum(1000)'); } catch { /* non bloquant */ }
    return { purged, bytesFreed: bytes };
  }
}
