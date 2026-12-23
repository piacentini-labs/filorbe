import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { createProject } from '../../src/main/services/projects';
import { createNote } from '../../src/main/services/notes';
import { AttachmentService, safeFileName } from '../../src/main/services/attachments';
import { TrashService } from '../../src/main/services/trash';
import { BackupService } from '../../src/main/services/backup';
import { AppError } from '../../src/main/errors';

let dir: string; let db: Db; let att: AttachmentService; let trash: TrashService; let src: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'monespace-att-')); src = join(dir, 'src'); mkdirSync(src);
  db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' });
  att = new AttachmentService(db, join(dir, 'attachments'), [join(dir, 'database')]);
  trash = new TrashService(db, { onBlobsOrphaned: (p) => att.removeBlobs(p) });
});
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });
const png = (name: string, extra = '') => { const f = join(src, name); writeFileSync(f, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(extra)])); return f; };
const fail = async (p: Promise<unknown>): Promise<string> => { try { await p; return 'no-error'; } catch (e) { return e instanceof AppError ? e.code + ':' + e.message : String(e); } };
const blobs = (): string[] => readdirSync(join(dir, 'attachments')).filter((d) => !d.startsWith('.')).flatMap((d) => readdirSync(join(dir, 'attachments', d)));

describe('pièces jointes', () => {
  it('importe un fichier : copie, empreinte, type, liste, ouverture', async () => {
    const p = createProject(db, USER, { name: 'P' });
    const a = await att.add(USER, { type: 'project', id: p.id }, png('capture.png', 'x'));
    expect(a.fileName).toBe('capture.png'); expect(a.mimeType).toBe('image/png'); expect(a.sha256).toHaveLength(64); expect(a.missing).toBe(false);
    expect(att.list('project', p.id)).toHaveLength(1);
    expect(existsSync(att.resolveForOpen(a.id).path)).toBe(true);
    expect((await att.verify(a.id)).ok).toBe(true);
  });
  it('dédoublonne : un même contenu n\'est stocké qu\'une fois', async () => {
    const p = createProject(db, USER, { name: 'P' }); const n = createNote(db, USER, { title: 'n', projectId: p.id } as never);
    await att.add(USER, { type: 'project', id: p.id }, png('a.png', 'same')); await att.add(USER, { type: 'note', id: n.id }, png('b.png', 'same'));
    expect(blobs()).toHaveLength(1);
  });
  it('refuse : exécutable, extension trompeuse, dossier interne, élément en corbeille, élément inconnu', async () => {
    const p = createProject(db, USER, { name: 'P' });
    const exe = join(src, 'x.exe'); writeFileSync(exe, 'MZ');
    expect(await fail(att.add(USER, { type: 'project', id: p.id }, exe))).toContain('VALIDATION');
    const fake = join(src, 'faux.png'); writeFileSync(fake, 'pas une image');
    expect(await fail(att.add(USER, { type: 'project', id: p.id }, fake))).toContain('ne correspond pas');
    const svg = join(src, 'a.svg'); writeFileSync(svg, '<svg/>'); expect(await fail(att.add(USER, { type: 'project', id: p.id }, svg))).toContain('VALIDATION');
    mkdirSync(join(dir, 'database')); writeFileSync(join(dir, 'database', 'secret.txt'), 'x');
    expect(await fail(att.add(USER, { type: 'project', id: p.id }, join(dir, 'database', 'secret.txt')))).toContain('FORBIDDEN');
    expect(await fail(att.add(USER, { type: 'project', id: '00000000-0000-7000-8000-00000000ffff' }, png('c.png')))).toContain('NOT_FOUND');
    trash.trash(USER, 'project', p.id, p.version, 'with_content');
    expect(await fail(att.add(USER, { type: 'project', id: p.id }, png('d.png')))).toContain('IN_TRASH');
  });
  it('les archives sont stockées mais jamais ouvertes automatiquement', async () => {
    const p = createProject(db, USER, { name: 'P' }); const z = join(src, 'a.zip'); writeFileSync(z, Buffer.from([0x50, 0x4b, 3, 4]));
    const a = await att.add(USER, { type: 'project', id: p.id }, z); expect(att.resolveForOpen(a.id).openable).toBe(false);
  });
  it('détecte une altération et un fichier manquant', async () => {
    const p = createProject(db, USER, { name: 'P' }); const a = await att.add(USER, { type: 'project', id: p.id }, png('a.png', '1'));
    const path = att.resolveForOpen(a.id).path; writeFileSync(path, 'altéré');
    expect((await att.verify(a.id)).ok).toBe(false);
    rmSync(path); expect((await att.verify(a.id)).missing).toBe(true); expect(att.list('project', p.id)[0]!.missing).toBe(true);
  });
  it('corbeille puis restauration conservent le fichier ; purge supprime le blob orphelin', async () => {
    const p = createProject(db, USER, { name: 'P' }); const a = await att.add(USER, { type: 'project', id: p.id }, png('a.png', '2'));
    const r = trash.trash(USER, 'attachment', a.id, null); expect(att.list('project', p.id)).toHaveLength(0); expect(blobs()).toHaveLength(1);
    trash.restore(USER, r.batchId, undefined as never); expect(att.list('project', p.id)).toHaveLength(1);
    const r2 = trash.trash(USER, 'attachment', a.id, null);
    const prev = trash.purgePreview({ batchIds: [r2.batchId] } as never) as { purgeToken: string };
    trash.purge(USER, prev.purgeToken); expect(blobs()).toHaveLength(0);
  });
  it('un blob partagé n\'est pas supprimé tant qu\'une autre pièce le référence', async () => {
    const p = createProject(db, USER, { name: 'P' }); const n = createNote(db, USER, { title: 'n', projectId: p.id } as never);
    const a1 = await att.add(USER, { type: 'project', id: p.id }, png('a.png', '3')); await att.add(USER, { type: 'note', id: n.id }, png('b.png', '3'));
    const r = trash.trash(USER, 'attachment', a1.id, null); const prev = trash.purgePreview({ batchIds: [r.batchId] } as never) as { purgeToken: string };
    trash.purge(USER, prev.purgeToken); expect(blobs()).toHaveLength(1);
  });
  it('la sauvegarde conserve les pièces jointes et la restauration les remet', async () => {
    const p = createProject(db, USER, { name: 'P' }); const a = await att.add(USER, { type: 'project', id: p.id }, png('a.png', '4'));
    const bs = new BackupService(() => db, join(dir, 'backups'), join(dir, 'attachments'));
    const b = await bs.run('manual'); expect(existsSync(join(dir, 'backups', '_blobs', a.sha256.slice(0, 2), `${a.sha256}.png`))).toBe(true);
    rmSync(att.resolveForOpen(a.id).path); db.pragma('wal_checkpoint(TRUNCATE)'); db.close();
    bs.restoreFiles(b.id, join(dir, 'm.db'));
    expect(blobs()).toHaveLength(1);
  });
  it('assainit les noms de fichiers', () => {
    expect(safeFileName('C:\\x\\a:b*c?.txt')).toBe('a_b_c_.txt'); expect(safeFileName('CON.txt')).toBe('_CON.txt'); expect(safeFileName('..')).toBe('_');
  });
});
