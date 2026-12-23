import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { setSetting } from '../../src/main/services/settings';
import { createProject, getProject } from '../../src/main/services/projects';
import { createNote } from '../../src/main/services/notes';
import { createTask, getTask, listTasks } from '../../src/main/services/tasks';
import { createClient, revokeClient, setAiAccess } from '../../src/main/services/mcp';
import { acceptProposal, rejectProposal, listProposals } from '../../src/main/services/proposals';
import { McpBridge } from '../../src/main/mcp/bridge';

let dir: string; let db: Db; let bridge: McpBridge; let child: ChildProcessWithoutNullStreams; let token: string; let clientId: string;
let buf = ''; const waiters = new Map<number, (m: any) => void>(); let nextId = 1;
const rpc = (method: string, params?: unknown) => new Promise<any>((res) => { const id = nextId++; waiters.set(id, res); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const tool = async (name: string, args: unknown = {}) => { const r = await rpc('tools/call', { name, arguments: args }); const text = r.result.content[0].text as string; return { isError: r.result.isError as boolean, text, data: r.result.isError ? null : JSON.parse(text) }; };

async function boot(): Promise<void> {
  child = spawn(process.execPath, [resolve('mcp/mcp-server.cjs')], { env: { ...process.env, MONESPACE_DATA_DIR: dir, MONESPACE_MCP_TOKEN: token }, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdout.setEncoding('utf8'); child.stdout.on('data', (c: string) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters.get(m.id)?.(m); waiters.delete(m.id); } });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'monespace-mcp-'));
  db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' });
  setSetting(db, 'mcp.enabled', true);
  const c = createClient(db, USER, 'Claude Code test', ['read', 'propose']); token = c.token; clientId = c.client.id;
  bridge = new McpBridge(() => db, dir, 'test', () => undefined); bridge.start();
  await new Promise((r) => setTimeout(r, 300));
  await boot();
});
afterEach(() => { child?.kill(); bridge.stop(); try { db.close(); } catch { /* */ } rmSync(dir, { recursive: true, force: true }); });

describe('serveur MCP + pont + propositions', () => {
  it('annonce les outils, lit les projets et le contexte', async () => {
    const tools = (await rpc('tools/list')).result.tools.map((t: any) => t.name);
    expect(tools).toEqual(expect.arrayContaining(['list_projects', 'get_project_context', 'propose_task', 'propose_task_update', 'cancel_proposal']));
    expect(tools.some((n: string) => /delete|remove|purge|sql/.test(n))).toBe(false); // aucun outil de suppression ni de SQL
    const p = createProject(db, USER, { name: 'Projet A' }); createTask(db, USER, { title: 'Corriger le bug', projectId: p.id });
    createNote(db, USER, { title: 'Erreur 500', projectId: p.id, category: 'problem' });
    const list = await tool('list_projects'); expect(list.data.items[0].name).toBe('Projet A');
    const ctx = await tool('get_project_context', { projectId: p.id });
    expect(ctx.data.markdown).toContain('Corriger le bug'); expect(ctx.data.markdown).toContain('Erreur 500');
  });

  it('une proposition ne modifie RIEN tant que l\'utilisateur n\'a pas accepté', async () => {
    const p = createProject(db, USER, { name: 'P' }); setAiAccess(db, USER, p.id, 'propose');
    const r = await tool('propose_task', { projectId: p.id, title: 'Tâche proposée', rationale: 'à faire' });
    expect(r.data.status).toBe('pending'); expect(r.data.message).toContain('validation');
    expect(listTasks(db, { view: 'all', projectId: p.id }).items).toHaveLength(0);
    const [prop] = listProposals(db, 'pending'); expect(prop!.origin).toBe('Claude Code test');
    const done = acceptProposal(db, USER, prop!.id); expect(done.status).toBe('applied');
    const t = listTasks(db, { view: 'all', projectId: p.id }).items[0]!; expect(t.title).toBe('Tâche proposée');
    expect((db.prepare('SELECT origin FROM tasks WHERE id = ?').get(t.id) as { origin: string }).origin).toBe('ai');
  });

  it('observation, décision, refus avec motif et annulation', async () => {
    const p = createProject(db, USER, { name: 'P' }); setAiAccess(db, USER, p.id, 'propose');
    const o = await tool('propose_observation', { projectId: p.id, title: 'Modif réalisée', bodyMd: 'x', category: 'change' });
    const d = await tool('propose_decision', { projectId: p.id, title: 'Choix SQLite', bodyMd: 'raisons' });
    expect(acceptProposal(db, USER, d.data.proposalId).status).toBe('applied');
    expect((db.prepare("SELECT c.code FROM notes n JOIN categories c ON c.id = n.category_id WHERE n.title = 'Choix SQLite'").get() as { code: string }).code).toBe('decision');
    expect(rejectProposal(db, USER, o.data.proposalId, 'pas pertinent').status).toBe('rejected');
    const mine = await tool('list_proposals', { status: 'rejected' }); expect(mine.data.items[0].message).toBe('pas pertinent');
    const c = await tool('propose_task', { projectId: p.id, title: 'à annuler' }); expect((await tool('cancel_proposal', { proposalId: c.data.proposalId })).data.status).toBe('cancelled');
    expect((await tool('propose_decision', { title: 'sans projet', bodyMd: 'x' })).isError).toBe(true);
  });

  it('clôture de tâche : acceptée si la tâche n\'a pas changé, refusée (conflit) sinon', async () => {
    const p = createProject(db, USER, { name: 'P' }); setAiAccess(db, USER, p.id, 'propose');
    const t = createTask(db, USER, { title: 'T', projectId: p.id });
    const a = await tool('propose_task_update', { taskId: t.id, patch: { status: 'done' }, base: { status: 'todo' } });
    expect(acceptProposal(db, USER, a.data.proposalId).status).toBe('applied'); expect(getTask(db, t.id).status).toBe('done'); expect(getTask(db, t.id).completedAt).not.toBeNull();
    const t2 = createTask(db, USER, { title: 'T2', projectId: p.id });
    const b = await tool('propose_task_update', { taskId: t2.id, patch: { status: 'done' }, base: { status: 'todo' } });
    db.prepare("UPDATE tasks SET status='in_progress' WHERE id = ?").run(t2.id); // l'utilisateur a changé la tâche entre-temps
    expect(() => acceptProposal(db, USER, b.data.proposalId)).toThrow(/a changé/);
    expect(getTask(db, t2.id).status).toBe('in_progress');
    expect(listProposals(db, 'error')).toHaveLength(1);
    const bad = await tool('propose_task_update', { taskId: t2.id, patch: { title: 'interdit' } }); expect(bad.isError).toBe(true); // liste blanche de champs
  });

  it('permissions : « none » invisible, « read » sans propositions, « À trier » masqué par défaut', async () => {
    const hid = createProject(db, USER, { name: 'Secret' }); setAiAccess(db, USER, hid.id, 'none');
    const ro = createProject(db, USER, { name: 'Lecture' });
    expect((await tool('list_projects')).data.items.map((i: any) => i.name)).toEqual(['Lecture']);
    expect((await tool('get_project', { projectId: hid.id })).isError).toBe(true);
    const r = await tool('propose_task', { projectId: ro.id, title: 'x' }); expect(r.isError).toBe(true); expect(r.text).toContain('propositions');
    const loose = createNote(db, USER, { title: 'note libre' });
    expect((await tool('get_observation', { id: loose.id })).isError).toBe(true);
    setSetting(db, 'mcp.exposeInbox', true); expect((await tool('get_observation', { id: loose.id })).isError).toBe(false);
    createTask(db, USER, { title: 'corbeille', projectId: ro.id }); // la corbeille reste invisible
  });

  it('paramètres invalides, interrupteur coupé, client révoqué, jeton inconnu', async () => {
    expect((await tool('get_project', { projectId: 'x' })).isError).toBe(true);
    expect((await tool('list_projects', { inconnu: 1 })).isError).toBe(true);
    setSetting(db, 'mcp.enabled', false);
    const off = await tool('list_projects'); expect(off.isError).toBe(true);
    setSetting(db, 'mcp.enabled', true); expect((await tool('list_projects')).isError).toBe(false);
    revokeClient(db, USER, clientId); expect((await tool('list_projects')).isError).toBe(true);
    child.kill(); token = 'faux'; buf = ''; await boot(); expect((await tool('list_projects')).isError).toBe(true);
  });

  it('journalise chaque appel sans contenu libre', async () => {
    const p = createProject(db, USER, { name: 'P' }); setAiAccess(db, USER, p.id, 'propose');
    await tool('propose_observation', { projectId: p.id, title: 'SECRET-TITRE', bodyMd: 'SECRET-CORPS' });
    const rows = db.prepare('SELECT * FROM mcp_call_log').all() as any[];
    expect(rows.length).toBeGreaterThan(0); expect(JSON.stringify(rows)).not.toContain('SECRET'); expect(rows[0].params_digest).toHaveLength(64);
    expect(getProject(db, p.id).aiAccess).toBe('propose');
  });
});
