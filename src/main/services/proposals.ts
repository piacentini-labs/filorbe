import { z } from 'zod';
import type { Db } from '../database/db';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { canPropose, canRead, type McpClient } from './mcp';
import { getProject, updateProject, setProjectStatus } from './projects';
import { createNote } from './notes';
import { createTask, getTask, updateTask, setTaskStatus } from './tasks';
import { createEvent } from './events';
import { type Ctx, newId, USER } from './util';

const Id = z.string().length(36);
const Rat = z.string().max(2000).optional();
const Key = z.string().max(100).optional();
const Status = z.enum(['todo', 'in_progress', 'waiting', 'done', 'cancelled']);
const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Charges utiles validées (`.strict()`), identiques côté création et côté application. */
export const payloadSchemas = {
  'note.create': z.object({ projectId: Id.nullable().optional(), kind: z.enum(['observation', 'note']).optional(), title: z.string().min(1).max(200), bodyMd: z.string().max(20000), category: z.string().max(40).optional(), tags: z.array(z.string().max(40)).max(10).optional() }).strict(),
  'task.create': z.object({ projectId: Id.nullable().optional(), title: z.string().min(1).max(200), descriptionMd: z.string().max(20000).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), dueDate: Date10.optional(), dueTime: z.string().regex(/^\d{2}:\d{2}$/).optional() }).strict(),
  'task.update': z.object({ taskId: Id, patch: z.object({ status: Status.optional(), descriptionMd: z.string().max(20000).optional() }).strict().refine((p) => Object.keys(p).length > 0, 'au moins un champ'), base: z.object({ status: Status.optional(), descriptionMd: z.string().optional() }).strict().optional() }).strict(),
  'project.update': z.object({ projectId: Id, patch: z.object({ status: z.enum(['idea', 'to_start', 'in_progress', 'on_hold', 'struggling', 'done']).optional(), name: z.string().min(1).max(200).optional(), description: z.string().max(5000).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), notesMd: z.string().max(20000).optional() }).strict().refine((p) => Object.keys(p).length > 0, 'au moins un champ'), base: z.record(z.string(), z.unknown()).optional() }).strict(),
  'event.create': z.object({ projectId: Id.nullable().optional(), title: z.string().min(1).max(200), descriptionMd: z.string().max(20000).optional(), location: z.string().max(200).optional(), allDay: z.boolean(), startAt: z.string().max(40).optional(), endAt: z.string().max(40).optional(), startDate: Date10.optional(), endDate: Date10.optional() }).strict(),
} as const;
export type Operation = keyof typeof payloadSchemas;

const TOOL_OP: Record<string, Operation> = { propose_observation: 'note.create', propose_decision: 'note.create', propose_task: 'task.create', propose_task_update: 'task.update', propose_project_update: 'project.update', propose_event: 'event.create' };
export const PROPOSE_TOOLS = [...Object.keys(TOOL_OP), 'cancel_proposal'];

const HOURLY = 30; const MAX_PENDING = 100;

/** Outils d'écriture : ils créent UNIQUEMENT une proposition `pending`. Aucune donnée métier n'est modifiée. */
export function proposeTool(db: Db, c: McpClient, tool: string, raw: any): { proposalId: string; status: string; message: string } {
  if (!c.scopes.includes('propose')) throw new AppError('FORBIDDEN', "Ce client MCP n'a pas la portée « propose ».");
  if (tool === 'cancel_proposal') {
    const id = Id.parse(raw?.proposalId);
    const r = db.prepare("UPDATE ai_proposals SET status='cancelled', decided_at=? WHERE id=? AND client_id=? AND status='pending'").run(new Date().toISOString(), id, c.id);
    if (!r.changes) throw notFound('Proposition en attente');
    return { proposalId: id, status: 'cancelled', message: 'Proposition annulée.' };
  }
  const op = TOOL_OP[tool]; if (!op) throw new AppError('VALIDATION', `Outil inconnu : ${tool}`);
  const { rationale, idempotencyKey, ...rest } = (raw ?? {}) as Record<string, unknown>;
  Rat.parse(rationale); Key.parse(idempotencyKey);
  if (tool === 'propose_decision') { if (!rest.projectId) throw new AppError('VALIDATION', 'Une décision doit être rattachée à un projet.'); rest.category = 'decision'; rest.kind = 'observation'; }
  if (tool === 'propose_observation') rest.kind = 'observation';
  if (tool === 'propose_event') delete rest.action;
  const payload = payloadSchemas[op].parse(rest) as any;
  const projectId: string | null = op === 'task.update' ? ((db.prepare('SELECT project_id p FROM tasks WHERE id = ? AND deleted_at IS NULL').get(payload.taskId) as { p: string | null } | undefined)?.p ?? undefined) as never : op === 'project.update' ? payload.projectId : payload.projectId ?? null;
  if (op === 'task.update' && !db.prepare('SELECT 1 FROM tasks WHERE id = ? AND deleted_at IS NULL').get(payload.taskId)) throw notFound('Tâche');
  if (op === 'project.update' && !db.prepare('SELECT 1 FROM projects WHERE id = ? AND deleted_at IS NULL').get(payload.projectId)) throw notFound('Projet');
  // cible invisible pour Claude : même réponse que si elle n'existait pas
  if (!canPropose(db, projectId ?? null) && op.endsWith('.update') && !canRead(db, projectId ?? null)) throw notFound(op === 'task.update' ? 'Tâche' : 'Projet');
  if (!canPropose(db, projectId ?? null)) throw new AppError('FORBIDDEN', "Ce projet n'autorise pas les propositions de Claude (réglage « Accès IA » du projet).");
  const dup = idempotencyKey ? db.prepare('SELECT id, status FROM ai_proposals WHERE client_id = ? AND idempotency_key = ?').get(c.id, idempotencyKey) as { id: string; status: string } | undefined : undefined;
  if (dup) return { proposalId: dup.id, status: dup.status, message: 'Proposition déjà enregistrée (clé d\'idempotence).' };
  const hour = (db.prepare("SELECT COUNT(*) n FROM ai_proposals WHERE client_id = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')").get(c.id) as { n: number }).n;
  const pending = (db.prepare("SELECT COUNT(*) n FROM ai_proposals WHERE status = 'pending'").get() as { n: number }).n;
  if (hour >= HOURLY) throw new AppError('BUSY', `Limite de ${HOURLY} propositions par heure atteinte.`);
  if (pending >= MAX_PENDING) throw new AppError('BUSY', `Trop de propositions en attente (${MAX_PENDING}) : l'utilisateur doit en traiter avant d'en créer d'autres.`);
  const id = newId(); const targetId = op === 'task.update' ? payload.taskId : op === 'project.update' ? payload.projectId : null;
  const tv = op === 'task.update' ? getTask(db, payload.taskId).version : op === 'project.update' ? getProject(db, payload.projectId).version : null;
  db.transaction(() => {
    db.prepare('INSERT INTO ai_proposals (id, client_id, origin, idempotency_key, operation, target_type, target_id, project_id, target_version, payload, rationale, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, c.id, c.label, idempotencyKey ?? null, op, op.startsWith('task.u') ? 'task' : op.startsWith('project') ? 'project' : null, targetId, projectId ?? null, tv, JSON.stringify(payload), (rationale as string | undefined) ?? null, new Date(Date.now() + 30 * 864e5).toISOString());
    logActivity(db, { actor: 'ai', requestId: c.id }, { action: 'proposal.created', entityType: 'proposal', entityId: id, projectId: projectId ?? null, summary: `Proposition de « ${c.label} » : ${LABEL[op]}` });
  })();
  return { proposalId: id, status: 'pending', message: "Proposition enregistrée. Elle sera appliquée seulement après validation de l'utilisateur dans FILORBE." };
}

export const LABEL: Record<Operation, string> = { 'note.create': 'nouvelle observation', 'task.create': 'nouvelle tâche', 'task.update': 'modification de tâche', 'project.update': 'modification de projet', 'event.create': 'nouvel événement' };

export interface ProposalDto {
  id: string; origin: string; operation: Operation; label: string; status: string; projectId: string | null; projectName: string | null; payload: any; editedPayload: any | null;
  rationale: string | null; current: Record<string, unknown> | null; targetTitle: string | null; conflicts: string[]; errorMessage: string | null; createdAt: string; decidedAt: string | null; version: number;
}
function toDto(db: Db, r: any): ProposalDto {
  const payload = JSON.parse(r.payload); const edited = r.edited_payload ? JSON.parse(r.edited_payload) : null; const eff = edited ?? payload;
  let current: Record<string, unknown> | null = null; let title: string | null = null; const conflicts: string[] = [];
  try {
    if (r.operation === 'task.update') { const t = getTask(db, payload.taskId); current = { status: t.status, descriptionMd: t.descriptionMd }; title = t.title; for (const k of Object.keys(payload.base ?? {})) if ((payload.base as any)[k] !== (current as any)[k]) conflicts.push(k); }
    if (r.operation === 'project.update') { const p = getProject(db, payload.projectId); current = { status: p.status, name: p.name, description: p.description, priority: p.priority, notesMd: p.notesMd }; title = p.name; for (const k of Object.keys(payload.base ?? {})) if ((payload.base as any)[k] !== (current as any)[k]) conflicts.push(k); }
  } catch { conflicts.push('(cible introuvable ou en corbeille)'); }
  const pn = eff.projectId ?? r.project_id ? (db.prepare('SELECT name FROM projects WHERE id = ?').get(eff.projectId ?? r.project_id) as { name: string } | undefined)?.name ?? null : null;
  return { id: r.id, origin: r.origin, operation: r.operation, label: LABEL[r.operation as Operation], status: r.status, projectId: r.project_id, projectName: pn, payload, editedPayload: edited, rationale: r.rationale, current, targetTitle: title, conflicts, errorMessage: r.error_message, createdAt: r.created_at, decidedAt: r.decided_at, version: r.version };
}
export function listProposals(db: Db, status?: string): ProposalDto[] {
  const rows = status ? db.prepare('SELECT * FROM ai_proposals WHERE status = ? ORDER BY created_at DESC LIMIT 200').all(status) : db.prepare('SELECT * FROM ai_proposals ORDER BY created_at DESC LIMIT 200').all();
  db.prepare("UPDATE ai_proposals SET status='cancelled', decided_at=? WHERE status='pending' AND expires_at < ?").run(new Date().toISOString(), new Date().toISOString());
  return (rows as any[]).map((r) => toDto(db, r));
}
export const pendingCount = (db: Db): number => (db.prepare("SELECT COUNT(*) n FROM ai_proposals WHERE status IN ('pending','error')").get() as { n: number }).n;

/** Application d'une proposition par les services habituels, en UNE transaction ; conflit par champ → refus explicite. */
export function acceptProposal(db: Db, ctx: Ctx, id: string, editedPayload?: unknown): ProposalDto {
  const row = db.prepare('SELECT * FROM ai_proposals WHERE id = ?').get(id) as any;
  if (!row) throw notFound('Proposition');
  if (row.status !== 'pending' && row.status !== 'error') throw new AppError('PRECONDITION', 'Cette proposition a déjà été traitée.');
  const op = row.operation as Operation;
  const payload: any = payloadSchemas[op].parse(editedPayload ?? (row.edited_payload ? JSON.parse(row.edited_payload) : JSON.parse(row.payload)));
  if (editedPayload !== undefined) db.prepare('UPDATE ai_proposals SET edited_payload = ? WHERE id = ?').run(JSON.stringify(payload), id);
  let applied: { type: string; id: string };
  try {
    applied = db.transaction(() => {
      switch (op) {
        case 'note.create': { const n = createNote(db, USER, { ...payload, origin: 'ai' }); return { type: 'note', id: n.id }; }
        case 'task.create': { const t = createTask(db, USER, { ...payload, origin: 'ai' }); return { type: 'task', id: t.id }; }
        case 'event.create': { const e = createEvent(db, USER, { ...payload, origin: 'ai' }); return { type: 'event', id: e.id }; }
        case 'task.update': {
          const cur = getTask(db, payload.taskId);
          for (const k of Object.keys(payload.base ?? {})) if ((payload.base as any)[k] !== (cur as any)[k]) throw new AppError('PRECONDITION', `La tâche a changé depuis la lecture de Claude (champ « ${k} »). Refusez ou modifiez la proposition.`);
          let t = cur;
          if (payload.patch.status && payload.patch.status !== cur.status) t = setTaskStatus(db, USER, t.id, t.version, payload.patch.status);
          if (payload.patch.descriptionMd !== undefined) t = updateTask(db, USER, t.id, t.version, { descriptionMd: payload.patch.descriptionMd });
          return { type: 'task', id: t.id };
        }
        case 'project.update': {
          const cur = getProject(db, payload.projectId);
          for (const k of Object.keys(payload.base ?? {})) if ((payload.base as any)[k] !== (cur as any)[k]) throw new AppError('PRECONDITION', `Le projet a changé depuis la lecture de Claude (champ « ${k} »). Refusez ou modifiez la proposition.`);
          let p = cur; const { status, ...rest } = payload.patch;
          if (Object.keys(rest).length) p = updateProject(db, USER, p.id, p.version, rest);
          if (status && status !== p.status) p = setProjectStatus(db, USER, p.id, p.version, status);
          return { type: 'project', id: p.id };
        }
      }
    })();
  } catch (e) {
    db.prepare("UPDATE ai_proposals SET status='error', error_code=?, error_message=? WHERE id=?").run(e instanceof AppError ? e.code : 'INTERNAL', (e as Error).message.slice(0, 500), id);
    throw e;
  }
  db.transaction(() => {
    db.prepare("UPDATE ai_proposals SET status='applied', decided_at=?, applied_at=?, applied_entity_type=?, applied_entity_id=?, error_code=NULL, error_message=NULL WHERE id=?").run(new Date().toISOString(), new Date().toISOString(), applied.type, applied.id, id);
    logActivity(db, ctx, { action: 'proposal.applied', entityType: 'proposal', entityId: id, projectId: row.project_id, summary: `Proposition de « ${row.origin} » acceptée : ${LABEL[op]}` });
  })();
  return toDto(db, db.prepare('SELECT * FROM ai_proposals WHERE id = ?').get(id));
}

export function rejectProposal(db: Db, ctx: Ctx, id: string, reason?: string): ProposalDto {
  const row = db.prepare('SELECT * FROM ai_proposals WHERE id = ?').get(id) as any;
  if (!row) throw notFound('Proposition');
  if (row.status !== 'pending' && row.status !== 'error') throw new AppError('PRECONDITION', 'Cette proposition a déjà été traitée.');
  db.transaction(() => {
    db.prepare("UPDATE ai_proposals SET status='rejected', decided_at=?, error_message=? WHERE id=?").run(new Date().toISOString(), reason?.slice(0, 500) ?? null, id);
    logActivity(db, ctx, { action: 'proposal.rejected', entityType: 'proposal', entityId: id, projectId: row.project_id, summary: `Proposition de « ${row.origin} » refusée : ${LABEL[row.operation as Operation]}` });
  })();
  return toDto(db, db.prepare('SELECT * FROM ai_proposals WHERE id = ?').get(id));
}
