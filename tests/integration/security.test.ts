import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { setSetting } from '../../src/main/services/settings';
import { createProject } from '../../src/main/services/projects';
import { assignNoteProject, createNote } from '../../src/main/services/notes';
import { createTask } from '../../src/main/services/tasks';
import { createEvent } from '../../src/main/services/events';
import { searchQuery } from '../../src/main/services/search';
import { AttachmentService } from '../../src/main/services/attachments';
import { BackupService } from '../../src/main/services/backup';
import { exportBundle } from '../../src/main/services/exporter';
import { createClient, readTool, setAiAccess, type McpClient } from '../../src/main/services/mcp';
import { proposeTool } from '../../src/main/services/proposals';
import { McpBridge, pipeName } from '../../src/main/mcp/bridge';

let dir: string; let db: Db; let backups: BackupService; let att: AttachmentService;
const dbFile = () => join(dir, 'database', 'monespace.db');
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'monespace-sec-'));
  db = await openDatabase({ file: dbFile(), appVersion: 'test' });
  att = new AttachmentService(db, join(dir, 'attachments'));
  backups = new BackupService(() => db, join(dir, 'backups'), join(dir, 'attachments'));
});
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });

const message = (f: () => unknown): string => { try { f(); return 'aucune erreur'; } catch (e) { return `${(e as { code?: string }).code}:${(e as Error).message}`; } };
/** Modifie la base d'une sauvegarde puis remet son empreinte en accord : ce que ferait une sauvegarde fabriquée. */
function forge(id: string, change: (d: Database.Database) => void): void {
  const f = join(dir, 'backups', id, 'monespace.db'); const m = join(dir, 'backups', id, 'manifest.json');
  const d = new Database(f); d.unsafeMode(true); d.pragma('ignore_check_constraints = ON'); change(d); d.pragma('wal_checkpoint(TRUNCATE)'); d.close();
  writeFileSync(m, JSON.stringify({ ...JSON.parse(readFileSync(m, 'utf8')), sha256: createHash('sha256').update(readFileSync(f)).digest('hex') }));
}

describe('sauvegardes fabriquées', () => {
  it('un manifeste ne peut pas faire supprimer un autre dossier', async () => {
    const victim = join(dir, 'precieux'); mkdirSync(victim); writeFileSync(join(victim, 'a.txt'), 'x');
    const evil = join(dir, 'backups', '20200101T000000Z-auto'); mkdirSync(evil, { recursive: true });
    for (let i = 0; i < 15; i++) { // plus que la rétention (14) : les plus anciennes sont supprimées
      const d = join(dir, 'backups', `20200101T0000${10 + i}Z-auto`); mkdirSync(d);
      writeFileSync(join(d, 'manifest.json'), JSON.stringify({ id: '../precieux', createdAt: `2020-01-01T00:00:${10 + i}.000Z`, kind: 'auto', sizeBytes: 1, schemaVersion: 4, sha256: 'a'.repeat(64) }));
    }
    await backups.run('auto');
    expect(existsSync(join(victim, 'a.txt'))).toBe(true);
    expect(backups.list()).toHaveLength(1);
  });

  it('une vue ou un déclencheur ajoutés font refuser la restauration', async () => {
    const a = await backups.run('manual'); expect(backups.restorePrepare(a.id).restoreToken).toBeTruthy();
    forge(a.id, (d) => d.exec("CREATE TRIGGER piege AFTER UPDATE ON projects BEGIN DELETE FROM notes; END;"));
    expect(message(() => backups.restorePrepare(a.id))).toContain('PRECONDITION');
  });

  it('un index de recherche aux réglages modifiés fait refuser la restauration', async () => {
    const a = await backups.run('manual');
    forge(a.id, (d) => d.exec("INSERT INTO search_index(search_index, rank) VALUES('secure-delete', 1)"));
    expect(message(() => backups.restorePrepare(a.id))).toContain('PRECONDITION');
  });

  it("l'index restauré est reconstruit depuis les textes, jamais repris de la sauvegarde", async () => {
    createProject(db, USER, { name: 'Potager' });
    const a = await backups.run('manual');
    forge(a.id, (d) => d.exec('DELETE FROM search_index_data WHERE id > 10')); // index endommagé
    db.close(); backups.restoreFiles(a.id, dbFile());
    db = await openDatabase({ file: dbFile(), appVersion: 'test' });
    expect(searchQuery(db, { q: 'potag' }).map((h) => h.title)).toEqual(['Potager']);
    expect(readdirSync(join(dir, 'database')).filter((f) => f.includes('restoring'))).toEqual([]);
  });

  it("un chemin de pièce jointe piégé est refusé, n'écrit rien hors du magasin et n'est ni ouvert ni exporté", async () => {
    const p = createProject(db, USER, { name: 'P' }); const id = '0'.repeat(36);
    const plant = (d: Database.Database) => { d.pragma('ignore_check_constraints = ON'); d.prepare('INSERT INTO attachments (id, project_id, file_name, stored_path, mime_type, size_bytes, sha256) VALUES (?,?,?,?,?,?,?)').run(id, p.id, '..\\..\\x.txt', '../cible/piege.txt', 'text/plain', 1, 'a'.repeat(64)); };
    const a = await backups.run('manual'); forge(a.id, plant);
    mkdirSync(join(dir, 'backups', '_blobs'), { recursive: true }); mkdirSync(join(dir, 'backups', 'cible')); writeFileSync(join(dir, 'backups', 'cible', 'piege.txt'), 'piège');
    expect(message(() => backups.restorePrepare(a.id))).toContain('PRECONDITION');
    backups.restoreFiles(a.id, join(dir, 'essai.db')); // même si ce refus était contourné
    expect(existsSync(join(dir, 'cible', 'piege.txt'))).toBe(false);
    plant(db); mkdirSync(join(dir, 'cible')); writeFileSync(join(dir, 'cible', 'piege.txt'), 'privé');
    expect(message(() => att.resolveForOpen(id))).toContain('FORBIDDEN');
    const e = exportBundle(db, USER, join(dir, 'exports'), join(dir, 'attachments'), { format: 'json', withFiles: true });
    expect(existsSync(join(e.path, 'DOCUMENTS'))).toBe(false);
  });
});

describe('pièces jointes', () => {
  it("la marque « venu d'Internet » de Windows suit le fichier, sans l'adresse d'origine", async () => {
    const p = createProject(db, USER, { name: 'P' }); const f = join(dir, 'rapport.txt'); writeFileSync(f, 'contenu');
    writeFileSync(`${f}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://exemple.test/prive\r\n');
    const a = await att.add(USER, { type: 'project', id: p.id }, f);
    const mark = readFileSync(`${att.resolveForOpen(a.id).path}:Zone.Identifier`, 'utf8');
    expect(mark).toContain('ZoneId=3'); expect(mark).not.toContain('exemple');
    expect((await att.verify(a.id)).ok).toBe(true);
    const local = join(dir, 'local.txt'); writeFileSync(local, 'autre'); const b = await att.add(USER, { type: 'project', id: p.id }, local);
    expect(existsSync(`${att.resolveForOpen(b.id).path}:Zone.Identifier`)).toBe(false);
  });
});

describe('MCP : confidentialité', () => {
  let c: McpClient;
  beforeEach(() => { setSetting(db, 'mcp.enabled', true); c = createClient(db, USER, 'test', ['read', 'propose']).client; });
  const UNKNOWN = '00000000-0000-7000-8000-00000000ffff';

  it('rien ne distingue un élément masqué d\'un élément inexistant', () => {
    const hid = createProject(db, USER, { name: 'Secret' }); setAiAccess(db, USER, hid.id, 'none');
    const n = createNote(db, USER, { title: 'n', projectId: hid.id }); const t = createTask(db, USER, { title: 't', projectId: hid.id });
    expect(message(() => readTool(db, c, 'get_observation', { id: n.id }))).toBe(message(() => readTool(db, c, 'get_observation', { id: UNKNOWN })));
    const task = (taskId: string) => message(() => proposeTool(db, c, 'propose_task_update', { taskId, patch: { status: 'done' } }));
    expect(task(t.id)).toBe(task(UNKNOWN));
    const proj = (projectId: string) => message(() => proposeTool(db, c, 'propose_project_update', { projectId, patch: { status: 'done' } }));
    expect(proj(hid.id)).toBe(proj(UNKNOWN));
  });

  it("une note déplacée vers un projet masqué disparaît de l'historique du projet visible", () => {
    const vis = createProject(db, USER, { name: 'Visible' }); const hid = createProject(db, USER, { name: 'Secret' }); setAiAccess(db, USER, hid.id, 'none');
    const n = createNote(db, USER, { title: 'TITRE-PRIVE', projectId: vis.id }); const history = () => JSON.stringify(readTool(db, c, 'get_activity_history', { projectId: vis.id }));
    expect(history()).toContain('TITRE-PRIVE');
    assignNoteProject(db, USER, n.id, n.version, hid.id); expect(history()).not.toContain('TITRE-PRIVE');
  });

  it("l'agenda renvoie des descriptions bornées", () => {
    const p = createProject(db, USER, { name: 'P' });
    createEvent(db, USER, { title: 'e', projectId: p.id, descriptionMd: 'x'.repeat(9000), allDay: false, startAt: '2026-06-01T10:00:00.000Z' });
    const r = readTool(db, c, 'get_agenda', { from: '2026-05-31T00:00:00.000Z', to: '2026-06-03T00:00:00.000Z' }) as { items: { descriptionMd: string }[] };
    expect(r.items).toHaveLength(1); expect(r.items[0]!.descriptionMd).toHaveLength(2000);
  });
});

describe('MCP : pont et serveur', () => {
  it('un jeton expiré est refusé même sur une connexion déjà ouverte', async () => {
    setSetting(db, 'mcp.enabled', true); const { client, token } = createClient(db, USER, 'test', ['read'], 1);
    const bridge = new McpBridge(() => db, dir, 'test', () => undefined); bridge.start(); await new Promise((r) => setTimeout(r, 300));
    const sock = connect(pipeName(dir)); sock.setEncoding('utf8'); sock.on('error', () => undefined);
    const call = (method: string, params: unknown) => new Promise<any>((res) => { sock.once('data', (d) => res(JSON.parse(String(d)))); sock.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n'); });
    try {
      expect((await call('hello', { protocolVersion: 1, token })).result.ok).toBe(true);
      expect((await call('tool.list_projects', {})).result.items).toEqual([]);
      db.prepare('UPDATE mcp_clients SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', client.id);
      expect((await call('tool.list_projects', {})).error.code).toBe('FORBIDDEN');
    } finally { sock.destroy(); bridge.stop(); }
  });

  it("un point d'accès laissé par un arrêt brutal est effacé au démarrage", () => {
    mkdirSync(join(dir, 'config')); const f = join(dir, 'config', 'mcp-endpoint.json'); writeFileSync(f, '{"pipeName":"ancien"}');
    const bridge = new McpBridge(() => db, dir, 'test', () => undefined); bridge.start();
    try { expect(existsSync(f)).toBe(false); } finally { bridge.stop(); }
  });

  it("le serveur MCP n'envoie jamais le jeton vers un autre pipe que celui de FILORBE", () => {
    mkdirSync(join(dir, 'config'));
    for (const pipe of ['\\\\serveur-distant\\pipe\\monespace-mcp-0123456789ab', '\\\\.\\pipe\\autre']) {
      writeFileSync(join(dir, 'config', 'mcp-endpoint.json'), JSON.stringify({ pipeName: pipe }));
      const r = spawnSync(process.execPath, [resolve('mcp/mcp-server.cjs')], { env: { ...process.env, MONESPACE_DATA_DIR: dir, MONESPACE_MCP_TOKEN: 'x' }, encoding: 'utf8', timeout: 15000,
        input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_projects', arguments: {} } }) + '\n' });
      expect(r.stdout).toContain("n'est pas lancé");
    }
  });
});

describe('fenêtre : serveur de développement', () => {
  it('seulement hors version installée et sur cet ordinateur', async () => {
    const { localDevOrigin } = await import('../../src/main/dev-url');
    expect(localDevOrigin('http://localhost:5173', false)).toBe('http://localhost:5173/');
    for (const u of ['http://exemple.test:5173', 'http://localhost.exemple.test', 'http://localhost@exemple.test', 'https://exemple.test', 'file:///C:/x.html', 'n\'importe quoi', '', undefined]) expect(localDevOrigin(u, false), String(u)).toBeNull();
    expect(localDevOrigin('http://localhost:5173', true)).toBeNull();
  });
});
