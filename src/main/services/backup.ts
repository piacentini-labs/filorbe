import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { z } from 'zod';
import type { Db } from '../database/db';
import type { BackupDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { APP_SCHEMA_VERSION, hasKnownSchema } from '../database/db';
import { isBlobPath } from './util';

export type BackupKind = 'auto' | 'manual' | 'premigration' | 'prerestore';
const KEEP: Record<BackupKind, number> = { auto: 14, manual: 1000, premigration: 5, prerestore: 5 };

const BACKUP_ID = /^[0-9TZ]+-(auto|manual|premigration|prerestore)$/;
/** Le manifeste est un fichier modifiable : il est validé avant usage, car son identifiant sert à construire des chemins. */
const Manifest = z.object({
  id: z.string().regex(BACKUP_ID), createdAt: z.string().max(40), kind: z.enum(['auto', 'manual', 'premigration', 'prerestore']),
  sizeBytes: z.number(), schemaVersion: z.number().int(), sha256: z.string().regex(/^[0-9a-f]{64}$/), label: z.string().optional(),
});
/** Lit le manifeste d'un dossier ; refuse celui qui désigne un autre dossier que le sien. */
function readManifest(dir: string, id: string): BackupDto {
  const m = Manifest.parse(JSON.parse(readFileSync(join(dir, id, 'manifest.json'), 'utf8')));
  if (m.id !== id) throw new Error('manifeste incohérent');
  return m;
}

const sha256File = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

export class BackupService {
  private restoreTokens = new Map<string, { id: string; expires: number }>();
  constructor(private db: () => Db, private dir: string, private attachmentsDir?: string) { mkdirSync(dir, { recursive: true }); }

  /** Copie incrémentale des pièces jointes référencées vers `backups/_blobs` (stockage par contenu : jamais recopié deux fois). */
  private copyBlobsOut(db: Db): void {
    if (!this.attachmentsDir) return;
    for (const r of db.prepare('SELECT DISTINCT stored_path p FROM attachments').all() as { p: string }[]) {
      if (!isBlobPath(r.p)) continue;
      const src = join(this.attachmentsDir, r.p); const dst = join(this.dir, '_blobs', r.p);
      if (!existsSync(src) || existsSync(dst)) continue;
      mkdirSync(join(dst, '..'), { recursive: true }); copyFileSync(src, dst + '.tmp'); renameSync(dst + '.tmp', dst);
    }
  }
  /** Restaure les pièces jointes manquantes (sans jamais écraser un fichier existant). */
  private copyBlobsBack(dbFile: string): void {
    if (!this.attachmentsDir) return;
    const d = new Database(dbFile, { readonly: true });
    try {
      for (const r of d.prepare('SELECT DISTINCT stored_path p FROM attachments').all() as { p: string }[]) {
        if (!isBlobPath(r.p)) continue; // jamais d'écriture hors du magasin
        const src = join(this.dir, '_blobs', r.p); const dst = join(this.attachmentsDir, r.p);
        if (existsSync(dst) || !existsSync(src)) continue;
        mkdirSync(join(dst, '..'), { recursive: true }); copyFileSync(src, dst);
      }
    } finally { d.close(); }
  }

  /** Sauvegarde cohérente en WAL (API backup), vérifiée avant publication par renommage atomique. */
  async run(kind: BackupKind, label?: string, db: Db = this.db()): Promise<BackupDto> {
    const id = `${stamp()}-${kind}`;
    const tmpDir = join(this.dir, `.tmp-${id}`);
    mkdirSync(tmpDir, { recursive: true });
    const tmpDb = join(tmpDir, 'monespace.db');
    try {
      await db.backup(tmpDb);
      const chk = new Database(tmpDb, { readonly: true });
      let ok: boolean; let schemaVersion = 0;
      try {
        ok = chk.pragma('integrity_check', { simple: true }) === 'ok' && (chk.pragma('foreign_key_check') as unknown[]).length === 0;
        schemaVersion = (chk.prepare('SELECT COALESCE(MAX(version),0) v FROM schema_migrations').get() as { v: number }).v;
      } finally { chk.close(); }
      if (!ok) throw new AppError('INTERNAL', 'La sauvegarde produite est invalide : elle n\'a pas été publiée.');
      const manifest: BackupDto = { id, createdAt: new Date().toISOString(), kind, sizeBytes: statSync(tmpDb).size, schemaVersion, sha256: sha256File(tmpDb), label };
      writeFileSync(join(tmpDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
      this.copyBlobsOut(db);
      renameSync(tmpDir, join(this.dir, id));
      this.retain(kind);
      return manifest;
    } catch (e) {
      rmSync(tmpDir, { recursive: true, force: true });
      throw e;
    }
  }

  list(): BackupDto[] {
    if (!existsSync(this.dir)) return [];
    const out: BackupDto[] = [];
    for (const d of readdirSync(this.dir)) {
      if (d.startsWith('.')) continue;
      try { out.push(readManifest(this.dir, d)); } catch { /* dossier étranger ignoré */ }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private retain(kind: BackupKind): void {
    const same = this.list().filter((b) => b.kind === kind);
    for (const b of same.slice(KEEP[kind])) rmSync(join(this.dir, b.id), { recursive: true, force: true });
  }

  private resolve(id: string): { dir: string; manifest: BackupDto } {
    if (!BACKUP_ID.test(id)) throw notFound('Sauvegarde');
    const dir = join(this.dir, id);
    if (!existsSync(join(dir, 'manifest.json'))) throw notFound('Sauvegarde');
    try { return { dir, manifest: readManifest(this.dir, id) }; } catch { throw new AppError('PRECONDITION', 'Sauvegarde invalide : son manifeste est illisible ou incohérent.'); }
  }

  verify(id: string): { ok: boolean; integrity: boolean; foreignKeys: boolean; hash: boolean; schemaVersion: number } {
    const { dir, manifest } = this.resolve(id);
    const f = join(dir, 'monespace.db');
    const hash = sha256File(f) === manifest.sha256;
    const c = new Database(f, { readonly: true });
    try {
      const integrity = c.pragma('integrity_check', { simple: true }) === 'ok';
      const foreignKeys = (c.pragma('foreign_key_check') as unknown[]).length === 0;
      return { ok: hash && integrity && foreignKeys, integrity, foreignKeys, hash, schemaVersion: manifest.schemaVersion };
    } finally { c.close(); }
  }

  /** Étape 1 de la restauration : validation + jeton à usage unique (5 min). */
  restorePrepare(id: string) {
    const v = this.verify(id);
    if (!v.ok) throw new AppError('PRECONDITION', 'Sauvegarde invalide : restauration impossible.');
    if (v.schemaVersion > APP_SCHEMA_VERSION) throw new AppError('PRECONDITION', 'Sauvegarde plus récente que l\'application.');
    const token = randomBytes(24).toString('base64url');
    const { dir, manifest } = this.resolve(id);
    const count = (d: Db | Database.Database) => { const n = (t: string) => (d.prepare(`SELECT COUNT(*) c FROM ${t} WHERE deleted_at IS NULL`).get() as { c: number }).c; return { projects: n('projects'), notes: n('notes'), tasks: n('tasks'), events: n('events'), attachments: n('attachments') }; };
    // Copie temporaire ouverte en écriture : en lecture seule, SQLite ne signale pas les contraintes CHECK violées, alors que l'ouverture réelle les refuse.
    const probe = join(this.dir, `.tmp-verif-${randomBytes(6).toString('hex')}`); mkdirSync(probe);
    copyFileSync(join(dir, 'monespace.db'), join(probe, 'monespace.db'));
    const bdb = new Database(join(probe, 'monespace.db'));
    let inBackup;
    try {
      if (bdb.pragma('quick_check', { simple: true }) !== 'ok') throw new AppError('PRECONDITION', 'Sauvegarde invalide : restauration impossible.');
      if (!hasKnownSchema(bdb)) throw new AppError('PRECONDITION', "Sauvegarde refusée : sa structure n'est pas celle d'une base FILORBE.");
      inBackup = count(bdb);
    } finally { bdb.close(); rmSync(probe, { recursive: true, force: true }); }
    this.restoreTokens.set(token, { id, expires: Date.now() + 5 * 60_000 });
    return { restoreToken: token, summary: { createdAt: manifest.createdAt, schemaVersion: manifest.schemaVersion, backup: inBackup, current: count(this.db()) }, willOverwrite: true as const };
  }

  consumeRestoreToken(token: string): string {
    const t = this.restoreTokens.get(token); this.restoreTokens.delete(token);
    if (!t || t.expires < Date.now()) throw new AppError('CONFIRMATION_REQUIRED', 'Confirmation expirée : relancez la restauration.');
    return t.id;
  }

  /** Remplace le fichier de base (base fermée par l'appelant). L'état courant a été sauvegardé avant. */
  restoreFiles(id: string, dbFile: string): void {
    const { dir } = this.resolve(id);
    const tmp = dbFile + '.restoring';
    copyFileSync(join(dir, 'monespace.db'), tmp);
    // Index de recherche reconstruit depuis les textes : celui de la sauvegarde n'est jamais interrogé (failles FTS5 de SQLite).
    const d = new Database(tmp);
    try { d.prepare("INSERT INTO search_index(search_index) VALUES('rebuild')").run(); } catch (e) { d.close(); for (const ext of ['', '-wal', '-shm']) rmSync(tmp + ext, { force: true }); throw e; }
    d.close();
    for (const ext of ['-wal', '-shm']) rmSync(dbFile + ext, { force: true });
    renameSync(tmp, dbFile);
    this.copyBlobsBack(dbFile);
  }
}
