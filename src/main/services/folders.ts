import type { Db } from '../database/db';
import type { FolderDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { type Ctx, newId } from './util';

const SELECT = `SELECT f.*, (SELECT COUNT(*) FROM projects p WHERE p.folder_id = f.id AND p.deleted_at IS NULL AND p.status <> 'archived') AS project_count FROM folders f`;
const toDto = (r: any): FolderDto => ({ id: r.id, name: r.name, sortOrder: r.sort_order, collapsed: r.collapsed === 1, projectCount: r.project_count, version: r.version });

export function listFolders(db: Db): FolderDto[] {
  return (db.prepare(`${SELECT} ORDER BY f.sort_order, f.name COLLATE NOCASE`).all() as any[]).map(toDto);
}
export function getFolder(db: Db, id: string): FolderDto {
  const r = db.prepare(`${SELECT} WHERE f.id = ?`).get(id);
  if (!r) throw notFound('Dossier');
  return toDto(r);
}
const clean = (name: string): string => name.trim();
function guardDup(e: unknown): never {
  if (e instanceof Error && /UNIQUE/.test(e.message)) throw new AppError('VALIDATION', 'Un dossier porte déjà ce nom.', { name: ['Nom déjà utilisé'] });
  throw e;
}

export function createFolder(db: Db, ctx: Ctx, name: string): FolderDto {
  const id = newId(); const n = clean(name);
  try {
    db.transaction(() => {
      const max = (db.prepare('SELECT COALESCE(MAX(sort_order), -1) m FROM folders').get() as { m: number }).m;
      db.prepare('INSERT INTO folders (id, name, sort_order) VALUES (?,?,?)').run(id, n, max + 1);
      logActivity(db, ctx, { action: 'folder.created', entityType: 'system', entityId: id, summary: `Dossier « ${n} » créé` });
    })();
  } catch (e) { guardDup(e); }
  return getFolder(db, id);
}

export function renameFolder(db: Db, ctx: Ctx, id: string, name: string): FolderDto {
  const cur = getFolder(db, id); const n = clean(name);
  try {
    db.transaction(() => {
      db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(n, id);
      logActivity(db, ctx, { action: 'folder.renamed', entityType: 'system', entityId: id, summary: `Dossier « ${cur.name} » renommé en « ${n} »` });
    })();
  } catch (e) { guardDup(e); }
  return getFolder(db, id);
}

/** Supprime le dossier SEUL : ses projets passent dans « Sans dossier » (clé étrangère ON DELETE SET NULL), rien d'autre n'est modifié. */
export function deleteFolder(db: Db, ctx: Ctx, id: string): { movedProjects: number } {
  const cur = getFolder(db, id);
  const moved = (db.prepare('SELECT COUNT(*) c FROM projects WHERE folder_id = ?').get(id) as { c: number }).c; // y compris archivés/corbeille
  db.transaction(() => {
    db.prepare('DELETE FROM folders WHERE id = ?').run(id);
    logActivity(db, ctx, { action: 'folder.deleted', entityType: 'system', entityId: id, summary: `Dossier « ${cur.name} » supprimé (${moved} projet(s) conservé(s) dans « Sans dossier »)`, changes: { movedProjects: moved } });
  })();
  return { movedProjects: moved };
}

export function moveFolder(db: Db, id: string, direction: 'up' | 'down'): FolderDto[] {
  getFolder(db, id);
  db.transaction(() => {
    const ids = (db.prepare('SELECT id FROM folders ORDER BY sort_order, name COLLATE NOCASE').all() as { id: string }[]).map((r) => r.id);
    const i = ids.indexOf(id); const j = direction === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    const up = db.prepare('UPDATE folders SET sort_order = ? WHERE id = ? AND sort_order <> ?');
    ids.forEach((x, k) => up.run(k, x, k));
  })();
  return listFolders(db);
}

export function setFolderCollapsed(db: Db, id: string, collapsed: boolean): FolderDto {
  getFolder(db, id);
  db.prepare('UPDATE folders SET collapsed = ? WHERE id = ?').run(collapsed ? 1 : 0, id);
  return getFolder(db, id);
}

/** Range un projet dans un dossier (ou « Sans dossier » avec null). Ne touche à aucune autre donnée du projet. */
export function setProjectFolder(db: Db, ctx: Ctx, projectId: string, folderId: string | null): void {
  const p = db.prepare('SELECT name, folder_id FROM projects WHERE id = ? AND deleted_at IS NULL').get(projectId) as { name: string; folder_id: string | null } | undefined;
  if (!p) throw notFound('Projet');
  const f = folderId ? getFolder(db, folderId) : null;
  if (p.folder_id === folderId) return;
  db.transaction(() => {
    db.prepare('UPDATE projects SET folder_id = ? WHERE id = ?').run(folderId, projectId);
    logActivity(db, ctx, { action: 'project.moved', entityType: 'project', entityId: projectId, projectId, summary: `Projet « ${p.name} » déplacé vers ${f ? `« ${f.name} »` : '« Sans dossier »'}` });
  })();
}
