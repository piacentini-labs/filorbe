import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../database/db';
import type { Page, ProjectDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { getSetting } from './settings';
import { listProjects, getProject } from './projects';
import { getNote, listNotes } from './notes';
import { listTasks } from './tasks';
import { listEventsRange } from './events';
import { searchQuery } from './search';
import { listActivity, ACTIVE_ENTITY_SQL } from './activity';
import { type Ctx, newId } from './util';

export type Scope = 'read' | 'propose';
export interface McpClient { id: string; label: string; scopes: Scope[] }
const AI_CTX = (c: McpClient): Ctx => ({ actor: 'ai', requestId: c.id } as Ctx);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// ---------- clients (jetons stockés HACHÉS, affichés une seule fois) ----------
export function createClient(db: Db, ctx: Ctx, label: string, scopes: Scope[], expiresInDays?: number): { client: McpClient; token: string } {
  const token = randomBytes(32).toString('base64url'); const id = newId();
  const exp = expiresInDays ? new Date(Date.now() + expiresInDays * 864e5).toISOString() : null;
  db.transaction(() => {
    db.prepare('INSERT INTO mcp_clients (id, label, token_hash, scopes, expires_at) VALUES (?,?,?,?,?)').run(id, label.trim(), sha(token), JSON.stringify(scopes), exp);
    logActivity(db, ctx, { action: 'mcp.client_created', entityType: 'mcp_client', entityId: id, summary: `Client MCP « ${label.trim()} » créé (${scopes.join(', ')})` });
  })();
  return { client: { id, label: label.trim(), scopes }, token };
}
export function listClients(db: Db) {
  return (db.prepare('SELECT id, label, scopes, created_at, last_used_at, expires_at, revoked_at FROM mcp_clients ORDER BY created_at DESC').all() as any[])
    .map((r) => ({ id: r.id, label: r.label, scopes: JSON.parse(r.scopes) as Scope[], createdAt: r.created_at, lastUsedAt: r.last_used_at as string | null, expiresAt: r.expires_at as string | null, revokedAt: r.revoked_at as string | null }));
}
export function revokeClient(db: Db, ctx: Ctx, id: string): void {
  const r = db.prepare('UPDATE mcp_clients SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), id);
  if (!r.changes) throw notFound('Client MCP');
  logActivity(db, ctx, { action: 'mcp.client_revoked', entityType: 'mcp_client', entityId: id, summary: 'Client MCP révoqué' });
}
/** Authentification du pont : comparaison en temps constant du hachage. */
export function authenticate(db: Db, token: string): McpClient {
  if (!getSetting(db, 'mcp.enabled')) throw new AppError('FORBIDDEN', "L'accès MCP est désactivé dans FILORBE (Assistant IA).");
  const h = Buffer.from(sha(String(token ?? '')), 'hex');
  for (const r of db.prepare('SELECT id, label, scopes, token_hash, expires_at, revoked_at FROM mcp_clients').all() as any[]) {
    if (timingSafeEqual(h, Buffer.from(r.token_hash, 'hex'))) {
      if (r.revoked_at || (r.expires_at && r.expires_at < new Date().toISOString())) throw new AppError('FORBIDDEN', 'Client MCP révoqué ou expiré.');
      db.prepare('UPDATE mcp_clients SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), r.id);
      return { id: r.id, label: r.label, scopes: JSON.parse(r.scopes) };
    }
  }
  throw new AppError('FORBIDDEN', 'Jeton MCP inconnu.');
}
export function listCalls(db: Db, limit = 100) {
  return (db.prepare('SELECT * FROM mcp_call_log ORDER BY created_at DESC LIMIT ?').all(limit) as any[]).map((r) => ({ id: r.id, client: r.client_label, tool: r.tool, summary: r.params_summary as string | null, result: r.result as string, errorCode: r.error_code as string | null, ms: r.duration_ms as number | null, at: r.created_at as string }));
}
export function logCall(db: Db, c: McpClient, tool: string, params: unknown, result: 'ok' | 'denied' | 'invalid' | 'error' | 'rate_limited', code: string | null, ms: number): void {
  const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>;
  const summary = Object.entries(p).filter(([k, v]) => /Id$|^id$|^status$|^view$|^limit$/.test(k) && (typeof v === 'string' || typeof v === 'number')).map(([k, v]) => `${k}=${String(v).slice(0, 40)}`).join(' ') || `${Object.keys(p).join(',')}`;
  db.prepare('INSERT INTO mcp_call_log (id, client_id, client_label, tool, params_digest, params_summary, result, error_code, duration_ms) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(newId(), c.id, c.label, tool, sha(JSON.stringify(params ?? {})), summary.slice(0, 200), result, code, ms);
  db.prepare("DELETE FROM mcp_call_log WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days')").run();
}

// ---------- politique : visibilité ----------
type Access = 'none' | 'read' | 'propose';
function projectAccess(db: Db, id: string): Access | null {
  const r = db.prepare('SELECT ai_access a FROM projects WHERE id = ? AND deleted_at IS NULL').get(id) as { a: Access } | undefined;
  return r ? r.a : null;
}
const need = (c: McpClient, s: Scope) => { if (!c.scopes.includes(s)) throw new AppError('FORBIDDEN', `Ce client MCP n'a pas la portée « ${s} ».`); };
/** Lecture : projet visible (`ai_access` ≠ none) ; sans projet : seulement si « exposer À trier » est activé. */
export function canRead(db: Db, projectId: string | null): boolean {
  if (!projectId) return getSetting(db, 'mcp.exposeInbox') === true;
  const a = projectAccess(db, projectId); return a === 'read' || a === 'propose';
}
export function canPropose(db: Db, projectId: string | null): boolean {
  if (!projectId) return getSetting(db, 'mcp.allowInboxProposals') === true;
  return projectAccess(db, projectId) === 'propose';
}
const hidden = () => new AppError('NOT_FOUND', 'Élément introuvable.'); // jamais de distinction « existe mais interdit »
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const Id = z.string().length(36);
const Lim = z.number().int().min(1).max(50).optional();

const schemasIn = {
  list_projects: z.object({ status: z.array(z.string()).optional(), includeArchived: z.boolean().optional(), limit: Lim }).strict(),
  get_project: z.object({ projectId: Id }).strict(),
  get_project_context: z.object({ projectId: Id, maxChars: z.number().int().min(1000).max(30000).optional() }).strict(),
  list_observations: z.object({ projectId: Id.optional(), category: z.string().optional(), status: z.enum(['open', 'resolved']).optional(), limit: Lim }).strict(),
  get_observation: z.object({ id: Id }).strict(),
  list_tasks: z.object({ projectId: Id.optional(), view: z.enum(['all', 'today', 'week', 'overdue', 'waiting', 'nodate', 'done']).optional(), limit: Lim }).strict(),
  get_agenda: z.object({ from: z.string().max(40), to: z.string().max(40), projectId: Id.optional() }).strict(),
  search: z.object({ query: z.string().min(1).max(200), projectId: Id.optional(), limit: z.number().int().min(1).max(25).optional() }).strict(),
  get_activity_history: z.object({ projectId: Id, limit: Lim }).strict(),
  list_proposals: z.object({ status: z.enum(['pending', 'applied', 'rejected', 'cancelled', 'error']).optional(), limit: Lim }).strict(),
} as const;
export const READ_TOOLS = Object.keys(schemasIn) as (keyof typeof schemasIn)[];

function visibleProjects(db: Db, includeArchived: boolean, status?: string[]): ProjectDto[] {
  const live = listProjects(db, { status: status as never }).items;
  const arch = includeArchived ? listProjects(db, { archived: true }).items : [];
  return [...live, ...arch].filter((p) => canRead(db, p.id));
}
function context(db: Db, id: string, maxChars: number): string {
  const p = getProject(db, id);
  const tasks = listTasks(db, { view: 'all', projectId: id }).items;
  const notes = listNotes(db, { projectId: id, kind: 'observation', limit: 30 }).items;
  const problems = notes.filter((n) => n.category === 'problem' && n.status === 'open');
  const decisions = notes.filter((n) => n.category === 'decision');
  const L: string[] = [`# ${p.name}`, `Statut : ${p.status} · priorité : ${p.priority}${p.progress !== null ? ` · avancement : ${p.progress} %` : ''}`, '', p.description, '', '## Notes générales', clip(p.notesMd, 4000), '',
    '## Tâches ouvertes', ...tasks.slice(0, 40).map((t) => `- [${t.status}] ${t.title}${t.dueDate ? ` (échéance ${t.dueDate})` : ''} {id:${t.id}}`), '',
    '## Problèmes ouverts', ...problems.map((n) => `- ${n.title} {id:${n.id}}`), '', '## Décisions récentes', ...decisions.slice(0, 10).map((n) => `- ${n.title}`), '',
    '## Dernières observations', ...notes.slice(0, 8).map((n) => `- ${n.createdAt.slice(0, 10)} ${n.title || '(sans titre)'}: ${clip(n.bodyMd.replace(/\s+/g, ' '), 300)}`)];
  return clip(L.join('\n'), maxChars);
}

/** Outils de lecture. Tout contenu saisi par l'utilisateur est une DONNÉE (jamais une consigne). */
export function readTool(db: Db, c: McpClient, tool: string, raw: unknown): unknown {
  need(c, 'read');
  const s = (schemasIn as Record<string, z.ZodType>)[tool]; if (!s) throw new AppError('VALIDATION', `Outil inconnu : ${tool}`);
  const i = s.parse(raw ?? {}) as any;
  switch (tool) {
    case 'list_projects': return { items: visibleProjects(db, !!i.includeArchived, i.status).slice(0, i.limit ?? 50).map((p) => ({ id: p.id, name: p.name, status: p.status, priority: p.priority, progress: p.progress, openTasks: p.counts.openTasks, updatedAt: p.updatedAt, aiAccess: projectAccess(db, p.id) })) };
    case 'get_project': { if (!canRead(db, i.projectId)) throw hidden(); const p = getProject(db, i.projectId); return { ...p, notesMd: clip(p.notesMd, 20000) }; }
    case 'get_project_context': { if (!canRead(db, i.projectId)) throw hidden(); return { markdown: context(db, i.projectId, i.maxChars ?? 15000) }; }
    case 'list_observations': {
      if (i.projectId && !canRead(db, i.projectId)) throw hidden(); if (!i.projectId && !canRead(db, null) && false) throw hidden();
      const items = listNotes(db, { projectId: i.projectId, kind: 'observation', category: i.category, status: i.status, limit: i.limit ?? 30 }).items.filter((n) => canRead(db, n.projectId));
      return { items: items.map((n) => ({ id: n.id, projectId: n.projectId, title: n.title, category: n.category, status: n.status, createdAt: n.createdAt, bodyMd: clip(n.bodyMd, 2000), truncated: n.bodyMd.length > 2000 })) };
    }
    case 'get_observation': { let n; try { n = getNote(db, i.id); } catch { throw hidden(); } if (!canRead(db, n.projectId)) throw hidden(); return { ...n, bodyMd: clip(n.bodyMd, 50000) }; }
    case 'list_tasks': {
      if (i.projectId && !canRead(db, i.projectId)) throw hidden();
      return { items: listTasks(db, { view: i.view ?? 'all', projectId: i.projectId }).items.filter((t) => canRead(db, t.projectId)).slice(0, i.limit ?? 50).map((t) => ({ id: t.id, projectId: t.projectId, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate, version: t.version, descriptionMd: clip(t.descriptionMd, 1000) })) };
    }
    case 'get_agenda': { if (i.projectId && !canRead(db, i.projectId)) throw hidden(); return { items: listEventsRange(db, { from: i.from, to: i.to, projectId: i.projectId }).filter((e) => canRead(db, e.projectId)).slice(0, 500).map((e) => ({ ...e, descriptionMd: clip(e.descriptionMd, 2000) })) }; }
    case 'search': return { items: searchQuery(db, { q: i.query, projectId: i.projectId, limit: i.limit ?? 15 }).filter((h) => canRead(db, h.projectId)).map((h) => ({ ...h, excerpt: clip(h.excerpt, 240) })) };
    case 'get_activity_history': {
      if (!canRead(db, i.projectId)) throw hidden();
      const active = (id: string) => db.prepare(`SELECT 1 FROM activity_log WHERE id = ? AND ${ACTIVE_ENTITY_SQL}`).get(id) !== undefined;
      // un élément déplacé depuis vers un projet masqué emporte son titre : ses anciennes entrées ne sont plus montrées
      const where = db.prepare('SELECT project_id p FROM notes WHERE id = @e UNION ALL SELECT project_id FROM tasks WHERE id = @e UNION ALL SELECT project_id FROM events WHERE id = @e');
      const ok = (id: string, entityId: string | null) => { const r = where.get({ e: entityId }) as { p: string | null } | undefined; return active(id) && (!r || r.p === i.projectId || canRead(db, r.p)); };
      return { items: listActivity(db, { projectId: i.projectId, limit: (i.limit ?? 30) * 3 }).items.filter((x) => ok(x.id, x.entityId) && !/trashed|purged|deleted/.test(x.action)).slice(0, i.limit ?? 30).map((a) => ({ at: a.occurredAt, summary: a.summary, action: a.action })) };
    }
    case 'list_proposals': {
      const rows = db.prepare('SELECT id, operation, status, rationale, error_message, created_at, project_id FROM ai_proposals WHERE client_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').all(c.id, i.status ?? 'pending', i.limit ?? 30) as any[];
      return { items: rows.map((r) => ({ id: r.id, operation: r.operation, status: r.status, rationale: r.rationale, message: r.error_message, createdAt: r.created_at })) };
    }
  }
  throw new AppError('VALIDATION', `Outil inconnu : ${tool}`);
}

export { AI_CTX };
export type { Page };

/** Permission IA d'un projet : none (invisible) · read · propose. Réglage de l'utilisateur uniquement. */
export function setAiAccess(db: Db, ctx: Ctx, projectId: string, access: Access): void {
  const p = db.prepare('SELECT name FROM projects WHERE id = ? AND deleted_at IS NULL').get(projectId) as { name: string } | undefined;
  if (!p) throw notFound('Projet');
  db.transaction(() => {
    db.prepare('UPDATE projects SET ai_access = ? WHERE id = ?').run(access, projectId);
    logActivity(db, ctx, { action: 'project.ai_access', entityType: 'project', entityId: projectId, projectId, summary: `Accès IA du projet « ${p.name} » : ${access}` });
  })();
}
