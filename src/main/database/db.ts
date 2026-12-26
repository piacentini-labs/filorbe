import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

export class SchemaTooNewError extends Error {
  constructor(public dbVersion: number) { super(`La base est plus récente (v${dbVersion}) que l'application (v${APP_SCHEMA_VERSION}).`); }
}

export interface Migration { version: number; name: string; sql: string; checksum: string }

const embedded = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Migrations embarquées dans le bundle (jamais lues depuis un chemin utilisateur). */
export function loadMigrations(): Migration[] {
  return Object.entries(embedded).map(([path, sql]) => {
    const f = path.split('/').pop()!;
    return { version: parseInt(f.slice(0, 4), 10), name: f.slice(5, -4), sql, checksum: createHash('sha256').update(sql).digest('hex') };
  }).sort((x, y) => x.version - y.version);
}

/** Version de schéma attendue = dernière migration embarquée. */
export const APP_SCHEMA_VERSION = Math.max(...Object.keys(embedded).map((p) => parseInt(p.split('/').pop()!.slice(0, 4), 10)));

export function applyPragmas(db: Db): void {
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('temp_store = MEMORY');
  db.pragma('journal_size_limit = 67108864');
  db.pragma('secure_delete = FAST');
}

export function currentVersion(db: Db): number {
  const t = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  if (!t) return 0;
  return (db.prepare('SELECT COALESCE(MAX(version),0) v FROM schema_migrations').get() as { v: number }).v;
}

/**
 * Refuse une base dont le schéma contient autre chose que ce que créent nos migrations (vue, déclencheur ou table ajoutés),
 * ou dont l'index de recherche porte des réglages inhabituels : une sauvegarde peut venir d'ailleurs et avoir été fabriquée.
 */
export function hasKnownSchema(db: Db): boolean {
  const read = (d: Db) => d.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite!_%' ESCAPE '!'").all() as { type: string; name: string; sql: string }[];
  const key = (o: { type: string; name: string; sql: string }) => `${o.type}|${o.name}|${o.sql.replace(/\s+/g, ' ')}`;
  const ref = new Database(':memory:');
  try {
    const v = currentVersion(db);
    for (const m of loadMigrations()) if (m.version <= v) ref.exec(m.sql);
    const known = new Set(read(ref).map(key));
    if (!read(db).every((o) => known.has(key(o)))) return false;
    return (db.prepare("SELECT COUNT(*) c FROM search_index_config WHERE k <> 'version'").get() as { c: number }).c === 0;
  } finally { ref.close(); }
}

export interface OpenOptions { file: string; appVersion: string; beforeMigrate?: (db: Db, pending: Migration[]) => Promise<void> | void }

/** Ouvre la base : auto_vacuum à la création, refus d'une base trop récente, checksum, migrations transactionnelles. */
export async function openDatabase(opts: OpenOptions): Promise<Db> {
  const fresh = !existsSync(opts.file);
  mkdirSync(dirname(opts.file), { recursive: true });
  const db = new Database(opts.file);
  if (fresh) db.pragma('auto_vacuum = INCREMENTAL'); // doit précéder la première table (DATABASE.md §1.1)
  applyPragmas(db);
  const migrations = loadMigrations();
  const cur = currentVersion(db);
  const latest = migrations.length ? migrations[migrations.length - 1]!.version : 0;
  if (cur > latest) { db.close(); throw new SchemaTooNewError(cur); }
  if (cur > 0) {
    const applied = db.prepare('SELECT version, checksum FROM schema_migrations').all() as { version: number; checksum: string }[];
    for (const a of applied) {
      const m = migrations.find((x) => x.version === a.version);
      if (m && m.checksum !== a.checksum) { db.close(); throw new Error(`Migration ${a.version} modifiée après application : démarrage bloqué.`); }
    }
  }
  const pending = migrations.filter((m) => m.version > cur);
  if (pending.length) {
    if (cur > 0 && opts.beforeMigrate) await opts.beforeMigrate(db, pending);
    for (const m of pending) {
      db.transaction(() => {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations (version, name, checksum, app_version) VALUES (?,?,?,?)').run(m.version, m.name, m.checksum, opts.appVersion);
      })();
      db.pragma(`user_version = ${m.version}`);
    }
  }
  const qc = db.pragma('quick_check', { simple: true });
  if (qc !== 'ok') { db.close(); throw new Error('Base corrompue (quick_check) : restauration recommandée.'); }
  return db;
}
