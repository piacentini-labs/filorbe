import type { Channel } from '@shared/contract';
import type { Db } from '../database/db';
import type { TrashService } from '../services/trash';
import type { BackupService } from '../services/backup';
import { AppError } from '../errors';
import { USER } from '../services/util';
import * as projects from '../services/projects';
import * as mcp from '../services/mcp';
import * as proposals from '../services/proposals';
import * as folders from '../services/folders';
import type { AttachmentService } from '../services/attachments';
import * as notes from '../services/notes';
import * as tasks from '../services/tasks';
import * as events from '../services/events';
import { getAllSettings, getSetting, setSetting } from '../services/settings';
import { searchQuery } from '../services/search';
import { getDashboard, listCategories } from '../services/dashboard';
import { listActivity } from '../services/activity';
import { exportProject, exportBundle } from '../services/exporter';
import type { AppInfo } from '@shared/dto';

export interface Platform {
  info(): AppInfo;
  openDataFolder(): void;
  openExternal(url: string): Promise<{ opened: boolean }>;
  reveal(path: string): void;
  exportsDir: string;
  restoreAndRestart(backupId: string): Promise<void>;
  pickFiles(): Promise<string[]>;
  openPath(path: string): Promise<string>;
  mcpServerPath(): string;
  mcpDrop(): void;
  mcpActive(): boolean;
  notify(title: string, body: string, route: string): boolean;
  settingChanged(key: string, value: unknown): void;
}
export interface Deps { db: () => Db; trash: TrashService; attachments: AttachmentService; backups: BackupService; platform: Platform }

type Handler = (input: any) => unknown | Promise<unknown>;

/** Un handler par canal du contrat : aucune règle métier ici, uniquement appel de service (docs/ARCHITECTURE.md §5). */
export function buildHandlers(d: Deps): Record<Channel, Handler> {
  const db = () => d.db();
  return {
    'app:get-info': () => d.platform.info(),
    'app:open-data-folder': () => d.platform.openDataFolder(),
    'app:open-external': (i) => d.platform.openExternal(i.url),
    'settings:get-all': () => getAllSettings(db()),
    'settings:set': (i) => { setSetting(db(), i.key, i.value); d.platform.settingChanged(i.key, i.value); },
    'reminders:test': () => ({ shown: d.platform.notify('MON ESPACE', 'Les notifications Windows fonctionnent.', '/settings') }),

    'projects:list': (i) => projects.listProjects(db(), i),
    'projects:get': (i) => projects.getProject(db(), i.id),
    'projects:create': (i) => projects.createProject(db(), USER, i),
    'projects:update': (i) => projects.updateProject(db(), USER, i.id, i.v, i.patch),
    'projects:set-status': (i) => projects.setProjectStatus(db(), USER, i.id, i.v, i.status),
    'projects:archive': (i) => projects.archiveProject(db(), USER, i.id, i.v),
    'projects:restore': (i) => projects.restoreProject(db(), USER, i.id, i.v),
    'projects:trash-preview': (i) => projects.projectTrashPreview(db(), i.id),
    'projects:trash': (i) => d.trash.trash(USER, 'project', i.id, i.v, i.mode),

    'projects:set-folder': (i) => folders.setProjectFolder(db(), USER, i.id, i.folderId),
    'folders:list': () => folders.listFolders(db()),
    'folders:create': (i) => folders.createFolder(db(), USER, i.name),
    'folders:rename': (i) => folders.renameFolder(db(), USER, i.id, i.name),
    'folders:delete': (i) => folders.deleteFolder(db(), USER, i.id),
    'folders:move': (i) => folders.moveFolder(db(), i.id, i.direction),
    'folders:set-collapsed': (i) => folders.setFolderCollapsed(db(), i.id, i.collapsed),

    'notes:list': (i) => notes.listNotes(db(), i),
    'notes:get': (i) => notes.getNote(db(), i.id),
    'notes:create': (i) => notes.createNote(db(), USER, i),
    'notes:update': (i) => notes.updateNote(db(), USER, i.id, i.v, i.patch),
    'notes:set-status': (i) => notes.setNoteStatus(db(), USER, i.id, i.v, i.status),
    'notes:assign-project': (i) => notes.assignNoteProject(db(), USER, i.id, i.v, i.projectId),
    'notes:archive': (i) => notes.setNoteArchived(db(), USER, i.id, i.v, true),
    'notes:unarchive': (i) => notes.setNoteArchived(db(), USER, i.id, i.v, false),
    'notes:revisions': (i) => notes.noteRevisions(db(), i.id),
    'notes:trash': (i) => d.trash.trash(USER, 'note', i.id, i.v),

    'tasks:list': (i) => tasks.listTasks(db(), i),
    'tasks:list-unscheduled': (i) => tasks.listUnscheduled(db(), i.projectId),
    'tasks:get': (i) => tasks.getTask(db(), i.id),
    'tasks:create': (i) => tasks.createTask(db(), USER, i),
    'tasks:create-from-note': (i) => tasks.createTaskFromNote(db(), USER, i.noteId, i.overrides),
    'tasks:update': (i) => tasks.updateTask(db(), USER, i.id, i.v, i.patch),
    'tasks:set-status': (i) => tasks.setTaskStatus(db(), USER, i.id, i.v, i.status),
    'tasks:trash': (i) => d.trash.trash(USER, 'task', i.id, i.v),

    'events:list-range': (i) => events.listEventsRange(db(), i),
    'events:get': (i) => events.getEvent(db(), i.id),
    'events:create': (i) => events.createEvent(db(), USER, i),
    'events:create-from-task': (i) => events.createEventFromTask(db(), USER, i.taskId, i),
    'events:update': (i) => events.updateEvent(db(), USER, i.id, i.v, i.patch),
    'events:move': (i) => events.moveEvent(db(), USER, i.id, i.v, i),
    'events:trash': (i) => d.trash.trash(USER, 'event', i.id, i.v),

    'categories:list': () => listCategories(db()),
    'search:query': (i) => searchQuery(db(), i),
    'dashboard:get': () => getDashboard(db()),
    'activity:list': (i) => listActivity(db(), i),

    'exports:run': (i) => {
      const r = exportProject(db(), USER, d.platform.exportsDir, i);
      d.platform.reveal(r.path);
      return { files: r.files };
    },
    'exports:bundle': (i) => {
      const r = exportBundle(db(), USER, d.platform.exportsDir, d.attachments.root, i);
      d.platform.reveal(r.path);
      return { files: r.files, projects: r.projects };
    },
    'backups:list': () => d.backups.list(),
    'backups:run': (i) => d.backups.run('manual', i.label),
    'backups:verify': (i) => d.backups.verify(i.backupId),
    'backups:restore-prepare': (i) => d.backups.restorePrepare(i.backupId),
    'backups:restore-confirm': async (i) => { const id = d.backups.consumeRestoreToken(i.restoreToken); await d.platform.restoreAndRestart(id); },

    'attachments:list': (i) => d.attachments.list(i.ownerType, i.ownerId),
    'attachments:add': async (i) => {
      const files = await d.platform.pickFiles(); const added = []; const errors: string[] = [];
      for (const f of files) { try { added.push(await d.attachments.add(USER, { type: i.ownerType, id: i.ownerId }, f)); } catch (e) { errors.push(`${f.split(/[\/]/).pop()} : ${(e as Error).message}`); } }
      return { added, errors, cancelled: files.length === 0 };
    },
    'attachments:open': async (i) => { const r = d.attachments.resolveForOpen(i.id); if (r.openable) { const err = await d.platform.openPath(r.path); if (err) throw new AppError('INTERNAL', `Ouverture impossible : ${err}`); } else d.platform.reveal(r.path); return { opened: r.openable }; },
    'attachments:verify': (i) => d.attachments.verify(i.id),
    'attachments:trash': (i) => d.trash.trash(USER, 'attachment', i.id, null),
    'mcp:get-state': () => ({
      enabled: getSetting(db(), 'mcp.enabled') === true, exposeInbox: getSetting(db(), 'mcp.exposeInbox') === true, allowInboxProposals: getSetting(db(), 'mcp.allowInboxProposals') === true,
      clients: mcp.listClients(db()), calls: mcp.listCalls(db(), 30), serverPath: d.platform.mcpServerPath(), bridgeActive: d.platform.mcpActive(), pending: proposals.pendingCount(db()),
    }),
    'mcp:client-create': (i) => {
      const r = mcp.createClient(db(), USER, i.label, i.scopes, i.expiresInDays);
      return { client: r.client, token: r.token, command: `claude mcp add --transport stdio --scope user --env MONESPACE_MCP_TOKEN=${r.token} monespace -- node "${d.platform.mcpServerPath()}"` };
    },
    'mcp:client-revoke': (i) => { mcp.revokeClient(db(), USER, i.id); d.platform.mcpDrop(); },
    'mcp:set-enabled': (i) => {
      setSetting(db(), 'mcp.enabled', i.enabled);
      if (i.exposeInbox !== undefined) setSetting(db(), 'mcp.exposeInbox', i.exposeInbox);
      if (i.allowInboxProposals !== undefined) setSetting(db(), 'mcp.allowInboxProposals', i.allowInboxProposals);
      if (!i.enabled) d.platform.mcpDrop();
    },
    'proposals:list': (i) => proposals.listProposals(db(), i.status),
    'proposals:accept': (i) => proposals.acceptProposal(db(), USER, i.id, i.editedPayload),
    'proposals:reject': (i) => proposals.rejectProposal(db(), USER, i.id, i.reason),
    'projects:set-ai-access': (i) => mcp.setAiAccess(db(), USER, i.id, i.access),
    'trash:list': (i) => d.trash.list(i),
    'trash:get': (i) => d.trash.get(i.batchId),
    'trash:stats': () => d.trash.stats(),
    'trash:restore': (i) => d.trash.restore(USER, i.batchId, i.strategy),
    'trash:purge-preview': (i) => d.trash.purgePreview(i),
    'trash:purge': (i) => d.trash.purge(USER, i.purgeToken),
  };
}

/** Canaux de lecture : aucun événement `evt:data-changed` n'est émis pour eux. */
export const isReadChannel = (c: string): boolean => /:(list|get|get-all|list-range|list-unscheduled|query|trash-preview|stats|purge-preview|revisions|verify|restore-prepare|get-info|get-state|open-data-folder|open-external|open|test)$/.test(c);
