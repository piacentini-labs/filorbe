import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from '../database/db';
import type { BackupDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { APP_SCHEMA_VERSION } from '../database/db';

export type BackupKind = 'auto' | 'manual' | 'premigration' | 'prerestore';
const KEEP: Record<BackupKind, number> = { auto: 14, manual: 1000, premigration: 5, prerestore: 5 };

const sha256File = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

export class BackupService {
  private restoreTokens = new Map<string, { id: string; expires: number }>();
  constructor(private db: () => Db, private dir: string, private attachmentsDir?: string) { mkdirSync(dir, { recursive: true }); }

  /** Copie incrémentale des pièces jointes référencées vers `backups/_blobs` (stockage par contenu : jamais recopié deux fois). */
  private copyBlobsOut(db: Db): void {
    if (!this.attachmentsDir) return;
    for (const r of db.prepare('SELECT DISTINCT stored_path p FROM attachments').all() as { p: string }[]) {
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
      const mf = join(this.dir, d, 'manifest.json');
      try { out.push(JSON.parse(readFileSync(mf, 'utf8'))); } catch { /* dossier étranger ignoré */ }
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private retain(kind: BackupKind): void {
    const same = this.list().filter((b) => b.kind === kind);
    for (const b of same.slice(KEEP[kind])) rmSync(join(this.dir, b.id), { recursive: true, force: true });
  }

  private resolve(id: string): { dir: string; manifest: BackupDto } {
    if (!/^[0-9TZ]+-(auto|manual|premigration|prerestore)$/.test(id)) throw notFound('Sauvegarde');
    const dir = join(this.dir, id);
    if (!existsSync(join(dir, 'manifest.json'))) throw notFound('Sauvegarde');
    return { dir, manifest: JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) };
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
    this.restoreTokens.set(token, { id, expires: Date.now() + 5 * 60_000 });
    const { dir, manifest } = this.resolve(id);
    const count = (d: Db | Database.Database) => { const n = (t: string) => (d.prepare(`SELECT COUNT(*) c FROM ${t} WHERE deleted_at IS NULL`).get() as { c: number }).c; return { projects: n('projects'), notes: n('notes'), tasks: n('tasks'), events: n('events'), attachments: n('attachments') }; };
    const bdb = new Database(join(dir, 'monespace.db'), { readonly: true });
    let inBackup; try { inBackup = count(bdb); } finally { bdb.close(); }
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
    for (const ext of ['-wal', '-shm']) rmSync(dbFile + ext, { force: true });
    copyFileSync(join(dir, 'monespace.db'), dbFile + '.restoring');
    renameSync(dbFile + '.restoring', dbFile);
    this.copyBlobsBack(dbFile);
  }
}
