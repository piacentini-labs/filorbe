import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, loadMigrations, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { createProject, getProject, archiveProject, restoreProject, listProjects } from '../../src/main/services/projects';
import { createNote } from '../../src/main/services/notes';
import { createTask } from '../../src/main/services/tasks';
import { createFolder, renameFolder, deleteFolder, moveFolder, listFolders, setFolderCollapsed, setProjectFolder } from '../../src/main/services/folders';
import { TrashService } from '../../src/main/services/trash';
import { AppError } from '../../src/main/errors';

let dir: string; let db: Db;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'monespace-fold-')); db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' }); });
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });
const code = (fn: () => unknown): string => { try { fn(); return 'no-error'; } catch (e) { return e instanceof AppError ? e.code : String((e as Error).message); } };
const UNKNOWN = '00000000-0000-7000-8000-00000000ffff';

describe('migration 0002 sur une base existante', () => {
  it("conserve les données d'une base v1 et ajoute les dossiers", async () => {
    const f = join(dir, 'v1.db'); const m1 = loadMigrations()[0]!;
    const old = new Database(f); old.pragma('foreign_keys = ON'); old.exec(m1.sql);
    old.prepare('INSERT INTO schema_migrations (version, name, checksum, app_version) VALUES (?,?,?,?)').run(1, m1.name, m1.checksum, 'old'); old.pragma('user_version = 1');
    old.prepare("INSERT INTO projects (id, name) VALUES ('00000000-0000-7000-8000-000000000001','Ancien projet')").run(); old.close();
    let before = 0;
    const d2 = await openDatabase({ file: f, appVersion: 'new', beforeMigrate: (_d, pending) => { before = pending.length; } });
    expect(before).toBe(loadMigrations().length - 1);
    expect(d2.pragma('user_version', { simple: true })).toBe(loadMigrations().length);
    expect(getProject(d2, '00000000-0000-7000-8000-000000000001').folderId).toBeNull();
    expect(d2.pragma('foreign_key_check')).toEqual([]);
    d2.close();
  });
});

describe('dossiers', () => {
  it('crée, renomme, refuse les doublons (casse ignorée), ordonne et replie', () => {
    const a = createFolder(db, USER, 'Dossier Alpha'); const b = createFolder(db, USER, 'Dossier Gamma'); const c = createFolder(db, USER, 'Dossier Beta');
    expect(listFolders(db).map((x) => x.name)).toEqual(['Dossier Alpha', 'Dossier Gamma', 'Dossier Beta']);
    expect(code(() => createFolder(db, USER, 'dossier alpha'))).toBe('VALIDATION');
    expect(renameFolder(db, USER, a.id, 'Dossier Delta').name).toBe('Dossier Delta');
    expect(code(() => renameFolder(db, USER, b.id, 'DOSSIER BETA'))).toBe('VALIDATION');
    moveFolder(db, c.id, 'up'); expect(listFolders(db).map((x) => x.name)).toEqual(['Dossier Delta', 'Dossier Beta', 'Dossier Gamma']);
    moveFolder(db, a.id, 'up'); expect(listFolders(db)[0]!.name).toBe('Dossier Delta'); // déjà en tête : sans effet
    moveFolder(db, a.id, 'down'); expect(listFolders(db).map((x) => x.name)).toEqual(['Dossier Beta', 'Dossier Delta', 'Dossier Gamma']);
    expect(setFolderCollapsed(db, a.id, true).collapsed).toBe(true);
    expect(listFolders(db).find((x) => x.id === a.id)!.collapsed).toBe(true);
  });

  it('crée un projet dans un dossier, le déplace, compte les projets, refuse un dossier inconnu', () => {
    const a = createFolder(db, USER, 'A'); const b = createFolder(db, USER, 'B');
    const p = createProject(db, USER, { name: 'P1', folderId: a.id });
    expect(p.folderId).toBe(a.id); expect(listFolders(db).find((x) => x.id === a.id)!.projectCount).toBe(1);
    setProjectFolder(db, USER, p.id, b.id); expect(getProject(db, p.id).folderId).toBe(b.id);
    setProjectFolder(db, USER, p.id, null); expect(getProject(db, p.id).folderId).toBeNull();
    expect(code(() => createProject(db, USER, { name: 'X', folderId: UNKNOWN }))).toBe('NOT_FOUND');
    expect(code(() => setProjectFolder(db, USER, p.id, UNKNOWN))).toBe('NOT_FOUND');
  });

  it('supprimer un dossier ne supprime AUCUN projet ni contenu : tout passe dans « Sans dossier »', () => {
    const a = createFolder(db, USER, 'A');
    const p1 = createProject(db, USER, { name: 'P1', folderId: a.id }); const p2 = createProject(db, USER, { name: 'P2', folderId: a.id });
    const n = createNote(db, USER, { title: 'obs', projectId: p1.id } as never); const t = createTask(db, USER, { title: 'tâche', projectId: p1.id } as never);
    archiveProject(db, USER, p2.id, getProject(db, p2.id).version);
    const trash = new TrashService(db);
    const p3 = createProject(db, USER, { name: 'P3', folderId: a.id }); trash.trash(USER, 'project', p3.id, p3.version, 'with_content');
    const r = deleteFolder(db, USER, a.id);
    expect(r.movedProjects).toBe(3);
    expect(listFolders(db)).toEqual([]);
    expect(getProject(db, p1.id).folderId).toBeNull(); expect(getProject(db, p2.id).folderId).toBeNull();
    expect(listProjects(db, {}).items.map((x) => x.name)).toEqual(['P1']);
    expect((db.prepare('SELECT COUNT(*) c FROM projects').get() as { c: number }).c).toBe(3);
    expect((db.prepare('SELECT COUNT(*) c FROM notes WHERE id = ?').get(n.id) as { c: number }).c).toBe(1);
    expect((db.prepare('SELECT COUNT(*) c FROM tasks WHERE id = ?').get(t.id) as { c: number }).c).toBe(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('archivage, restauration et corbeille conservent le dossier', () => {
    const a = createFolder(db, USER, 'A'); const p = createProject(db, USER, { name: 'P', folderId: a.id });
    const arch = archiveProject(db, USER, p.id, p.version); expect(arch.folderId).toBe(a.id);
    expect(listFolders(db)[0]!.projectCount).toBe(0); // archivé : non compté
    const back = restoreProject(db, USER, p.id, arch.version); expect(back.folderId).toBe(a.id); expect(listFolders(db)[0]!.projectCount).toBe(1);
    const trash = new TrashService(db); const r = trash.trash(USER, 'project', p.id, back.version, 'with_content');
    trash.restore(USER, r.batchId, undefined as never); expect(getProject(db, p.id).folderId).toBe(a.id);
  });
});
