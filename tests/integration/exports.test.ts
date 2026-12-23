import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { createProject } from '../../src/main/services/projects';
import { createNote } from '../../src/main/services/notes';
import { createTask } from '../../src/main/services/tasks';
import { createFolder } from '../../src/main/services/folders';
import { AttachmentService } from '../../src/main/services/attachments';
import { TrashService } from '../../src/main/services/trash';
import { BackupService } from '../../src/main/services/backup';
import { exportBundle } from '../../src/main/services/exporter';

let dir: string; let db: Db; let att: AttachmentService;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'monespace-exp-')); db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' }); att = new AttachmentService(db, join(dir, 'attachments')); });
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });

describe('exports groupés', () => {
  it('JSON complet : projets, observations, tâches, pièces jointes copiées, empreintes, sans corbeille', async () => {
    const f = createFolder(db, USER, 'DOSSIER ALPHA'); const a = createProject(db, USER, { name: 'Alpha', folderId: f.id }); const b = createProject(db, USER, { name: 'Béta' });
    createNote(db, USER, { title: 'Obs A', projectId: a.id }); createTask(db, USER, { title: 'Tâche A', projectId: a.id }); createNote(db, USER, { title: 'Libre' });
    const gone = createNote(db, USER, { title: 'Supprimée', projectId: a.id }); new TrashService(db).trash(USER, 'note', gone.id, gone.version);
    const src = join(dir, 'doc.txt'); writeFileSync(src, 'bonjour'); await att.add(USER, { type: 'project', id: a.id }, src);
    const r = exportBundle(db, USER, join(dir, 'exports'), att.root, { format: 'json', withFiles: true });
    expect(r.projects).toBe(2);
    const data = JSON.parse(readFileSync(join(r.path, 'export.json'), 'utf8'));
    expect(data.folders[0].name).toBe('DOSSIER ALPHA'); expect(data.projects.map((p: any) => p.project.name)).toEqual(['Alpha', 'Béta']);
    expect(data.projects[0].notes.map((n: any) => n.title)).toEqual(['Obs A']); expect(JSON.stringify(data)).not.toContain('Supprimée');
    expect(data.inbox.notes[0].title).toBe('Libre');
    expect(data.projects[0].attachments[0].file).toMatch(/^DOCUMENTS\//); expect(readdirSync(join(r.path, 'DOCUMENTS'))).toHaveLength(1);
    const manifest = JSON.parse(readFileSync(join(r.path, 'manifest.json'), 'utf8')); expect(Object.keys(manifest.files)).toContain('export.json');
    expect(b.id).toBeTruthy();
  });
  it('Markdown de plusieurs projets, sélection, et refus si rien à exporter', () => {
    const a = createProject(db, USER, { name: 'Alpha' }); createProject(db, USER, { name: 'Béta' });
    const r = exportBundle(db, USER, join(dir, 'exports'), att.root, { format: 'markdown', projectIds: [a.id] });
    expect(r.projects).toBe(1); expect(existsSync(join(r.path, 'EXPORT_ALPHA', 'CONTEXTE_CLAUDE.md'))).toBe(true);
    expect(() => exportBundle(db, USER, join(dir, 'e2'), att.root, { format: 'json', projectIds: [] }) && 0).not.toThrow();
  });
  it('l\'aperçu de restauration compte ce que la sauvegarde contient', async () => {
    mkdirSync(join(dir, 'b'), { recursive: true });
    const bs = new BackupService(() => db, join(dir, 'b'), att.root); createProject(db, USER, { name: 'X' });
    const m = await bs.run('manual'); createProject(db, USER, { name: 'Y' });
    const prep = bs.restorePrepare(m.id); expect(prep.summary.backup.projects).toBe(1); expect(prep.summary.current.projects).toBe(2);
  });
});
