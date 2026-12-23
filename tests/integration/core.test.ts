import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, loadMigrations, SchemaTooNewError, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { createProject, getProject, archiveProject, restoreProject, setProjectStatus, listProjects, updateProject } from '../../src/main/services/projects';
import { createNote, getNote, updateNote, listNotes, assignNoteProject, noteRevisions, setNoteStatus } from '../../src/main/services/notes';
import { createTask, createTaskFromNote, getTask, listTasks, setTaskStatus, listUnscheduled } from '../../src/main/services/tasks';
import { createEvent, createEventFromTask, listEventsRange, moveEvent } from '../../src/main/services/events';
import { TrashService } from '../../src/main/services/trash';
import { searchQuery, indexIsConsistent, reindexAll, buildMatch } from '../../src/main/services/search';
import { BackupService } from '../../src/main/services/backup';
import { exportProject, demote } from '../../src/main/services/exporter';
import { getDashboard } from '../../src/main/services/dashboard';
import { listActivity } from '../../src/main/services/activity';
import { getAllSettings, setSetting } from '../../src/main/services/settings';
import { AppError } from '../../src/main/errors';

let dir: string; let db: Db; let trash: TrashService;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'monespace-test-'));
  db = await openDatabase({ file: join(dir, 'monespace.db'), appVersion: 'test' });
  trash = new TrashService(db);
});
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });

const code = (fn: () => unknown): string => { try { fn(); return 'no-error'; } catch (e) { return e instanceof AppError ? e.code : String((e as Error).message); } };

describe('base et migrations', () => {
  it('migre depuis zéro, active WAL/FK/auto_vacuum incrémental et charge les catégories système', () => {
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('auto_vacuum', { simple: true })).toBe(2);
    expect(db.pragma('secure_delete', { simple: true })).toBe(2);
    expect((db.prepare('SELECT COUNT(*) c FROM categories WHERE is_system = 1').get() as any).c).toBe(9);
    expect(db.pragma('user_version', { simple: true })).toBe(loadMigrations().length);
  });
  it('refuse une base plus récente que l\'application', async () => {
    db.prepare("INSERT INTO schema_migrations (version, name, checksum, app_version) VALUES (99,'x','x','x')").run(); db.close();
    await expect(openDatabase({ file: join(dir, 'monespace.db'), appVersion: 't' })).rejects.toBeInstanceOf(SchemaTooNewError);
    db = await openDatabase({ file: join(dir, 'autre.db'), appVersion: 't' });
  });
  it('bloque le démarrage si une migration appliquée a été modifiée', async () => {
    db.prepare('UPDATE schema_migrations SET checksum = ? WHERE version = 1').run('altéré'); db.close();
    await expect(openDatabase({ file: join(dir, 'monespace.db'), appVersion: 't' })).rejects.toThrow(/modifiée/);
    db = await openDatabase({ file: join(dir, 'autre.db'), appVersion: 't' });
  });
});

describe('projets', () => {
  it('crée, modifie avec concurrence optimiste, archive sans toucher au contenu, restaure', () => {
    const p = createProject(db, USER, { name: 'Projet Alpha', priority: 'high' });
    const n = createNote(db, USER, { projectId: p.id, title: 'Note de démonstration', category: 'problem' });
    const up = updateProject(db, USER, p.id, p.version, { description: 'Description de démonstration' });
    expect(up.version).toBe(p.version + 1);
    expect(code(() => updateProject(db, USER, p.id, p.version, { description: 'périmé' }))).toBe('CONFLICT');
    const arch = archiveProject(db, USER, p.id, up.version);
    expect(arch.status).toBe('archived'); expect(arch.previousStatus).toBe('to_start');
    expect(getNote(db, n.id).projectId).toBe(p.id);
    expect(listProjects(db, {}).items).toHaveLength(0); expect(listProjects(db, { archived: true }).items).toHaveLength(1);
    const back = restoreProject(db, USER, p.id, arch.version);
    expect(back.status).toBe('to_start'); expect(back.archivedAt).toBeNull();
  });
  it('« terminé » renseigne completed_at ; progression calculée', () => {
    const p = createProject(db, USER, { name: 'P' });
    const t1 = createTask(db, USER, { title: 'a', projectId: p.id }); createTask(db, USER, { title: 'b', projectId: p.id });
    setTaskStatus(db, USER, t1.id, t1.version, 'done');
    expect(getProject(db, p.id).progress).toBe(50);
    const done = setProjectStatus(db, USER, p.id, getProject(db, p.id).version, 'done');
    expect(done.completedAt).not.toBeNull();
  });
});

describe('notes et observations', () => {
  it('conserve created_at, historise les révisions et la capture sans projet va dans « À trier »', () => {
    const n = createNote(db, USER, { title: 'idée', bodyMd: 'v1', origin: 'quick_capture' });
    expect(n.projectId).toBeNull();
    expect(listNotes(db, { projectId: null }).items).toHaveLength(1);
    const u = updateNote(db, USER, n.id, n.version, { bodyMd: 'v2' });
    expect(u.createdAt).toBe(n.createdAt);
    expect(noteRevisions(db, n.id)[0]!.bodyMd).toBe('v1');
    expect(() => db.prepare('UPDATE notes SET created_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', n.id)).toThrow(/immutable/);
    const p = createProject(db, USER, { name: 'P' });
    const as = assignNoteProject(db, USER, n.id, u.version, p.id);
    expect(as.projectId).toBe(p.id); expect(listNotes(db, { projectId: null }).items).toHaveLength(0);
    expect(setNoteStatus(db, USER, n.id, as.version, 'resolved').resolvedAt).not.toBeNull();
  });
  it('refuse une note vide et pagine à clé', () => {
    expect(code(() => createNote(db, USER, {}))).toBe('VALIDATION');
    for (let i = 0; i < 5; i++) createNote(db, USER, { title: 'n' + i });
    const p1 = listNotes(db, { limit: 2 }); const p2 = listNotes(db, { limit: 2, cursor: p1.nextCursor! });
    expect(p1.items).toHaveLength(2); expect(p2.items).toHaveLength(2);
    expect(new Set([...p1.items, ...p2.items].map((n) => n.id)).size).toBe(4);
  });
  it('l\'activité ne copie jamais le corps des notes', () => {
    const n = createNote(db, USER, { title: 't', bodyMd: 'SECRET-CONTENU' });
    updateNote(db, USER, n.id, n.version, { bodyMd: 'SECRET-AUTRE' });
    const all = JSON.stringify(db.prepare('SELECT summary, changes FROM activity_log').all());
    expect(all).not.toContain('SECRET');
  });
});

describe('tâches et agenda', () => {
  it('observation → tâche sans perdre l\'observation ; vues du jour / retard / sans échéance', () => {
    const n = createNote(db, USER, { title: 'Tâche de démonstration' });
    const t = createTaskFromNote(db, USER, n.id, { dueDate: '2026-11-10' });
    expect(t.origin).toBe('observation'); expect(t.originNoteId).toBe(n.id);
    expect(getNote(db, n.id).title).toBe('Tâche de démonstration'); expect(getNote(db, n.id).linkedTaskIds).toEqual([t.id]);
    createTask(db, USER, { title: 'aujourd\'hui', dueDate: '2026-11-12' }); createTask(db, USER, { title: 'sans date' });
    expect(listTasks(db, { view: 'overdue' }, '2026-11-12').items.map((x) => x.title)).toEqual(['Tâche de démonstration']);
    expect(listTasks(db, { view: 'today' }, '2026-11-12').items).toHaveLength(1);
    expect(listTasks(db, { view: 'no_due' }, '2026-11-12').items).toHaveLength(1);
    expect(listTasks(db, { view: 'week' }, '2026-11-12').items).toHaveLength(2); // semaine du 9 au 15 : tâche du 10 et du 12
  });
  it('tâche → événement planifié ; événements « journée entière » à fin exclusive', () => {
    const t = createTask(db, USER, { title: 'Réunion' });
    expect(listUnscheduled(db)).toHaveLength(1);
    const e = createEventFromTask(db, USER, t.id, { allDay: false, startAt: '2026-11-12T09:00:00.000Z' });
    expect(e.endAt).toBe('2026-11-12T10:00:00.000Z'); expect(listUnscheduled(db)).toHaveLength(0); expect(getTask(db, t.id).scheduled).toBe(true);
    const j = createEvent(db, USER, { title: 'Férié', allDay: true, startDate: '2026-11-11' });
    expect(j.endDate).toBe('2026-11-12');
    const r = listEventsRange(db, { from: '2026-11-11T00:00:00.000Z', to: '2026-11-12T00:00:00.000Z' });
    expect(r.map((x) => x.title)).toEqual(['Férié']);
    const moved = moveEvent(db, USER, e.id, e.version, { allDay: false, startAt: '2026-11-13T09:00:00.000Z', endAt: '2026-11-13T11:00:00.000Z' });
    expect(moved.startAt).toBe('2026-11-13T09:00:00.000Z');
  });
});

describe('corbeille (D07)', () => {
  function seed() {
    const p = createProject(db, USER, { name: 'Projet A' });
    const n = createNote(db, USER, { projectId: p.id, title: 'note-a', bodyMd: 'contenu unique zebra' });
    const t = createTask(db, USER, { projectId: p.id, title: 'tache-a' });
    const e = createEvent(db, USER, { projectId: p.id, title: 'evt-a', allDay: true, startDate: '2026-11-12' });
    return { p, n, t, e };
  }
  it('projet avec contenu : tout disparaît partout puis revient d\'un bloc', () => {
    const { p, n } = seed();
    expect(searchQuery(db, { q: 'zebra' })).toHaveLength(1);
    const { batchId } = trash.trash(USER, 'project', p.id, p.version, 'with_content');
    expect(listProjects(db, {}).items).toHaveLength(0); expect(listNotes(db, {}).items).toHaveLength(0);
    expect(listTasks(db, { view: 'all' }).items).toHaveLength(0); expect(listEventsRange(db, { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' })).toHaveLength(0);
    expect(searchQuery(db, { q: 'zebra' })).toHaveLength(0); expect(indexIsConsistent(db)).toBe(true);
    expect(code(() => getNote(db, n.id))).toBe('NOT_FOUND');
    expect(code(() => createNote(db, USER, { projectId: p.id, title: 'x' }))).toBe('IN_TRASH');
    expect(code(() => updateProject(db, USER, p.id, 1, { name: 'x' }))).toBe('NOT_FOUND');
    expect(getDashboard(db).trashCount).toBe(1);
    expect(trash.get(batchId).item.counts).toMatchObject({ notes: 1, tasks: 1, events: 1 });
    trash.restore(USER, batchId);
    expect(getNote(db, n.id).title).toBe('note-a'); expect(searchQuery(db, { q: 'zebra' })).toHaveLength(1); expect(indexIsConsistent(db)).toBe(true);
    expect(trash.stats().batches).toBe(0);
  });
  it('mode détacher : le contenu passe dans « À trier » / sans projet', () => {
    const { p, n, t } = seed();
    trash.trash(USER, 'project', p.id, p.version, 'detach');
    expect(getNote(db, n.id).projectId).toBeNull(); expect(getTask(db, t.id).projectId).toBeNull();
    expect(listNotes(db, { projectId: null }).items).toHaveLength(1);
  });
  it('restaurer un enfant dont le projet est en corbeille : IN_TRASH, ou vers « À trier »', () => {
    const { p, n } = seed();
    const nb = trash.trash(USER, 'note', n.id, n.version).batchId;
    const pb = trash.trash(USER, 'project', p.id, p.version, 'with_content').batchId;
    expect(trash.list({}).items.find((i) => i.batchId === nb)!.parentInTrash).toBe(true);
    expect(code(() => trash.restore(USER, nb))).toBe('IN_TRASH');
    trash.restore(USER, nb, 'to_inbox');
    expect(getNote(db, n.id).projectId).toBeNull();
    trash.restore(USER, pb);
    expect(getProject(db, p.id).counts.notes).toBe(0);
  });
  it('purge : aperçu + jeton à usage unique, suppression physique, historique conservé sans contenu', () => {
    const { p, n } = seed();
    const { batchId } = trash.trash(USER, 'project', p.id, p.version, 'with_content');
    expect(code(() => trash.purge(USER, 'jeton-bidon'))).toBe('CONFIRMATION_REQUIRED');
    const prev = trash.purgePreview({ batchIds: [batchId] });
    expect(prev.includesProjects).toBe(true); expect(prev.counts.notes).toBe(1);
    const res = trash.purge(USER, prev.purgeToken);
    expect(res.purged).toEqual([{ type: 'project', id: p.id }]);
    expect(code(() => trash.purge(USER, prev.purgeToken))).toBe('CONFIRMATION_REQUIRED'); // jeton rejoué
    for (const t of ['projects', 'notes', 'tasks', 'events', 'note_revisions', 'deletion_batches']) expect((db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c).toBe(0);
    expect(searchQuery(db, { q: 'zebra' })).toHaveLength(0); expect(code(() => getNote(db, n.id))).toBe('NOT_FOUND');
    const acts = listActivity(db, { actionPrefix: 'project.' }).items.map((a) => a.action);
    expect(acts).toContain('project.trashed'); expect(acts).toContain('project.purged');
    expect(JSON.stringify(db.prepare('SELECT summary, changes FROM activity_log').all())).not.toContain('zebra');
  });
  it('purge refusée si le lot a changé depuis l\'aperçu ; un lot orphelin ne bloque pas la purge du projet', () => {
    const { p, n, t } = seed();
    const nb = trash.trash(USER, 'note', n.id, n.version).batchId;
    const pb = trash.trash(USER, 'project', p.id, p.version, 'with_content').batchId;
    const prev = trash.purgePreview({ batchIds: [pb] });
    trash.purge(USER, prev.purgeToken);
    const left = trash.list({}).items;
    expect(left.map((i) => i.batchId)).toEqual([nb]);
    expect((db.prepare('SELECT project_id FROM notes WHERE id = ?').get(n.id) as any).project_id).toBeNull();
    trash.restore(USER, nb);
    expect(getNote(db, n.id).projectId).toBeNull();
    expect(code(() => getTask(db, t.id))).toBe('NOT_FOUND');
    const e2 = trash.trash(USER, 'note', n.id, null).batchId;
    const p2 = trash.purgePreview({ all: true });
    trash.restore(USER, e2);
    expect(code(() => trash.purge(USER, p2.purgeToken))).toBe('CONFLICT'); // l'état de la corbeille a changé depuis l'aperçu
  });
  it('note et tâche isolées : mise à la corbeille réversible, la tâche issue d\'une note survit à la purge de la note', () => {
    const n = createNote(db, USER, { title: 'obs' }); const t = createTaskFromNote(db, USER, n.id);
    const b = trash.trash(USER, 'note', n.id, n.version).batchId;
    expect(getTask(db, t.id).originNoteId).toBeNull();
    trash.purge(USER, trash.purgePreview({ batchIds: [b] }).purgeToken);
    expect(getTask(db, t.id).title).toBe('obs');
  });
  it('éléments en corbeille non modifiables ni rattachables (garde-fous SQL)', () => {
    const { p, n } = seed();
    trash.trash(USER, 'project', p.id, p.version, 'with_content');
    expect(() => db.prepare('INSERT INTO notes (id, project_id, title) VALUES (?,?,?)').run('0'.repeat(36), p.id, 'x')).toThrow(/in trash/);
    expect(() => db.prepare('UPDATE notes SET deleted_at = NULL, deletion_batch_id = NULL WHERE id = ?').run(n.id)).toThrow(/in trash/);
  });
});

describe('recherche', () => {
  it('accents, préfixes et syntaxe FTS malveillante', () => {
    createNote(db, USER, { title: 'Réunion équipe', bodyMd: 'Contenu de référence' });
    expect(searchQuery(db, { q: 'reunion equ' })).toHaveLength(1);
    expect(searchQuery(db, { q: 'refer' })).toHaveLength(1);
    for (const evil of ['"', 'NEAR(', '*', '-', 'a OR b', 'title:x', '")--']) expect(() => searchQuery(db, { q: evil })).not.toThrow();
    expect(buildMatch('   ')).toBeNull();
  });
  it('réindexation idempotente et filtre catégorie', () => {
    createNote(db, USER, { title: 'a', bodyMd: 'mot', category: 'decision' }); createNote(db, USER, { title: 'b', bodyMd: 'mot' });
    reindexAll(db); reindexAll(db);
    expect(indexIsConsistent(db)).toBe(true);
    expect(searchQuery(db, { q: 'mot', category: 'decision' })).toHaveLength(1);
  });
});

describe('sauvegarde et export', () => {
  it('sauvegarde cohérente en WAL, vérifiable, restaurable ; jeton de restauration à usage unique', async () => {
    const p = createProject(db, USER, { name: 'Avant' });
    const bs = new BackupService(() => db, join(dir, 'backups'));
    const b = await bs.run('manual', 'test');
    expect(bs.verify(b.id).ok).toBe(true); expect(bs.list()).toHaveLength(1);
    createProject(db, USER, { name: 'Après' });
    const prep = bs.restorePrepare(b.id);
    const id = bs.consumeRestoreToken(prep.restoreToken);
    expect(() => bs.consumeRestoreToken(prep.restoreToken)).toThrow();
    const file = join(dir, 'monespace.db'); db.close();
    bs.restoreFiles(id, file);
    db = await openDatabase({ file, appVersion: 't' });
    expect(listProjects(db, {}).items.map((x) => x.name)).toEqual(['Avant']); expect(p.name).toBe('Avant');
  });
  it('une sauvegarde altérée est détectée', async () => {
    const bs = new BackupService(() => db, join(dir, 'backups'));
    const b = await bs.run('manual');
    writeFileSync(join(dir, 'backups', b.id, 'monespace.db'), 'corrompu');
    expect(() => bs.verify(b.id)).toThrow();
    expect(() => bs.verify('../../etc')).toThrow();
  });
  it('export Markdown : fichiers attendus, titres rétrogradés, refus d\'écraser un dossier étranger, aucun contenu en corbeille', () => {
    const p = createProject(db, USER, { name: 'Projet Alpha' });
    createNote(db, USER, { projectId: p.id, title: 'P1', bodyMd: '# Titre\ntexte', category: 'problem' });
    const gone = createNote(db, USER, { projectId: p.id, title: 'SUPPRIMEE', bodyMd: 'x' });
    trash.trash(USER, 'note', gone.id, gone.version);
    const out = join(dir, 'exports');
    const r = exportProject(db, USER, out, { projectId: p.id, scope: 'full' });
    expect(r.path.endsWith('EXPORT_PROJET_ALPHA')).toBe(true);
    for (const f of ['README.md', 'PRESENTATION.md', 'ETAT_ACTUEL.md', 'HISTORIQUE.md', 'PROBLEMES.md', 'TACHES.md', 'DECISIONS.md', 'CONTEXTE_CLAUDE.md', 'manifest.json']) expect(existsSync(join(r.path, f))).toBe(true);
    const hist = readFileSync(join(r.path, 'HISTORIQUE.md'), 'utf8');
    expect(hist).toContain('##### Titre'); expect(hist).not.toContain('SUPPRIMEE'); expect(hist).toContain('<!-- id:');
    exportProject(db, USER, out, { projectId: p.id, scope: 'open_tasks' });
    expect(readdirSync(join(out, '_archive'))).toHaveLength(1);
    const p2 = createProject(db, USER, { name: 'Autre' });
    rmSync(join(out, 'EXPORT_AUTRE'), { recursive: true, force: true });
    writeFileSync(join(out, 'EXPORT_AUTRE'), 'fichier'); // existe mais sans manifest
    expect(code(() => exportProject(db, USER, out, { projectId: p2.id, scope: 'full' }))).not.toBe('no-error');
    expect(demote('# a\n## b')).toBe('##### a\n##### b'.replace('##### b', '###### b'));
  });
});

describe('réglages', () => {
  it('valeurs par défaut, validation stricte, clé inconnue refusée', () => {
    expect(getAllSettings(db)['ui.theme']).toBe('system');
    setSetting(db, 'ui.theme', 'dark'); expect(getAllSettings(db)['ui.theme']).toBe('dark');
    expect(code(() => setSetting(db, 'ui.theme', 'rose'))).toBe('VALIDATION');
    expect(code(() => setSetting(db, 'inconnu', 1))).toBe('VALIDATION');
  });
});

import { contract, CHANNELS } from '../../src/shared/contract';
describe('contrat IPC', () => {
  it('la liste des canaux du preload correspond exactement au contrat', () => {
    expect([...CHANNELS].sort()).toEqual(Object.keys(contract).sort());
  });
});

describe('projet actif : filtres « tous / sans projet / un projet » (changer de projet ne modifie aucune donnée)', () => {
  it('tâches, événements, recherche et notes suivent le filtre ; null = sans projet, undefined = tous', () => {
    const a = createProject(db, USER, { name: 'A' }); const b = createProject(db, USER, { name: 'B' });
    createTask(db, USER, { title: 'ta', projectId: a.id }); createTask(db, USER, { title: 'tb', projectId: b.id }); createTask(db, USER, { title: 'tlibre' });
    createEvent(db, USER, { title: 'ea', projectId: a.id, allDay: true, startDate: '2026-11-12' }); createEvent(db, USER, { title: 'elibre', allDay: true, startDate: '2026-11-12' });
    createNote(db, USER, { projectId: a.id, title: 'na', bodyMd: 'motclef' }); createNote(db, USER, { title: 'nlibre', bodyMd: 'motclef' });
    const titles = (x: { items: { title: string }[] }) => x.items.map((t) => t.title).sort();
    expect(titles(listTasks(db, { view: 'all' }))).toEqual(['ta', 'tb', 'tlibre']);
    expect(titles(listTasks(db, { view: 'all', projectId: a.id }))).toEqual(['ta']);
    expect(titles(listTasks(db, { view: 'all', projectId: null }))).toEqual(['tlibre']);
    expect(listUnscheduled(db, null).map((t) => t.title)).toEqual(['tlibre']);
    const range = { from: '2026-11-01T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' };
    expect(listEventsRange(db, range)).toHaveLength(2);
    expect(listEventsRange(db, { ...range, projectId: a.id }).map((e) => e.title)).toEqual(['ea']);
    expect(listEventsRange(db, { ...range, projectId: null }).map((e) => e.title)).toEqual(['elibre']);
    expect(searchQuery(db, { q: 'motclef' })).toHaveLength(2);
    expect(searchQuery(db, { q: 'motclef', projectId: a.id }).map((h) => h.title)).toEqual(['na']);
    expect(searchQuery(db, { q: 'motclef', projectId: null }).map((h) => h.title)).toEqual(['nlibre']);
    // lecture seule : aucun filtre n'a modifié de version
    expect((db.prepare('SELECT SUM(version) s FROM tasks').get() as any).s).toBe(3);
  });
  it('le réglage ui.scope est mémorisable et validé', () => {
    expect(getAllSettings(db)['ui.scope']).toBe('all');
    setSetting(db, 'ui.scope', 'inbox'); expect(getAllSettings(db)['ui.scope']).toBe('inbox');
    expect(code(() => setSetting(db, 'ui.scope', 'x'.repeat(50)))).toBe('VALIDATION');
  });
});
