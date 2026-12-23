import { schemas } from './schemas';
import type { Channel } from './channels';

/** Liste blanche unique des canaux IPC (docs/IPC_CONTRACTS.md). Le preload et le processus principal en dérivent leurs tables. */
export const contract = {
  'app:get-info': schemas.empty,
  'app:open-data-folder': schemas.empty,
  'app:open-external': schemas.openExternal,
  'settings:get-all': schemas.empty,
  'settings:set': schemas.settingsSet,

  'projects:list': schemas.projectsList,
  'projects:get': schemas.idOnly,
  'projects:create': schemas.projectsCreate,
  'projects:update': schemas.projectsUpdate,
  'projects:set-status': schemas.projectsSetStatus,
  'projects:archive': schemas.idV,
  'projects:restore': schemas.idV,
  'projects:trash-preview': schemas.idOnly,
  'projects:trash': schemas.projectsTrash,
  'projects:set-folder': schemas.projectsSetFolder,
  'folders:list': schemas.empty,
  'folders:create': schemas.foldersCreate,
  'folders:rename': schemas.foldersRename,
  'folders:delete': schemas.idOnly,
  'folders:move': schemas.foldersMove,
  'folders:set-collapsed': schemas.foldersSetCollapsed,

  'notes:list': schemas.notesList,
  'notes:get': schemas.idOnly,
  'notes:create': schemas.notesCreate,
  'notes:update': schemas.notesUpdate,
  'notes:set-status': schemas.notesSetStatus,
  'notes:assign-project': schemas.notesAssignProject,
  'notes:archive': schemas.idV,
  'notes:unarchive': schemas.idV,
  'notes:revisions': schemas.idOnly,
  'notes:trash': schemas.trashTrashItem,

  'tasks:list': schemas.tasksList,
  'tasks:list-unscheduled': schemas.tasksUnscheduled,
  'tasks:get': schemas.idOnly,
  'tasks:create': schemas.tasksCreate,
  'tasks:create-from-note': schemas.tasksCreateFromNote,
  'tasks:update': schemas.tasksUpdate,
  'tasks:set-status': schemas.tasksSetStatus,
  'tasks:trash': schemas.trashTrashItem,

  'events:list-range': schemas.eventsListRange,
  'events:get': schemas.idOnly,
  'events:create': schemas.eventsCreate,
  'events:create-from-task': schemas.eventsCreateFromTask,
  'events:update': schemas.eventsUpdate,
  'events:move': schemas.eventsMove,
  'events:trash': schemas.trashTrashItem,

  'categories:list': schemas.empty,
  'search:query': schemas.searchQuery,
  'dashboard:get': schemas.empty,
  'activity:list': schemas.activityList,

  'exports:run': schemas.exportsRun,
  'exports:bundle': schemas.exportsBundle,
  'backups:list': schemas.empty,
  'backups:run': schemas.backupsRun,
  'backups:verify': schemas.backupsVerify,
  'backups:restore-prepare': schemas.backupsRestorePrepare,
  'backups:restore-confirm': schemas.backupsRestoreConfirm,

  'attachments:list': schemas.attachmentsList,
  'attachments:add': schemas.attachmentsAdd,
  'attachments:open': schemas.idOnly,
  'attachments:verify': schemas.idOnly,
  'attachments:trash': schemas.idOnly,
  'mcp:get-state': schemas.empty,
  'mcp:client-create': schemas.mcpClientCreate,
  'mcp:client-revoke': schemas.idOnly,
  'mcp:set-enabled': schemas.mcpSetEnabled,
  'proposals:list': schemas.proposalsList,
  'proposals:accept': schemas.proposalsAccept,
  'proposals:reject': schemas.proposalsReject,
  'projects:set-ai-access': schemas.projectsSetAiAccess,
  'reminders:test': schemas.empty,
  'trash:list': schemas.trashList,
  'trash:get': schemas.trashGet,
  'trash:stats': schemas.empty,
  'trash:restore': schemas.trashRestore,
  'trash:purge-preview': schemas.trashPurgePreview,
  'trash:purge': schemas.trashPurge,
} as const satisfies Record<Channel, unknown>;

export { CHANNELS, EVENT_CHANNELS, type Channel, type EventChannel } from './channels';

export interface DataChanged { entity: 'project' | 'note' | 'task' | 'event' | 'trash' | 'settings' | 'backup'; op: 'create' | 'update' | 'trash' | 'restore' | 'purge' | 'bulk' }

export type ErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'FORBIDDEN' | 'PRECONDITION' | 'IN_TRASH' | 'CONFIRMATION_REQUIRED' | 'BUSY' | 'RATE_LIMITED' | 'INTERNAL';
export interface IpcError { code: ErrorCode; message: string; fieldErrors?: Record<string, string[]>; requestId: string }
export type Result<T> = { ok: true; data: T } | { ok: false; error: IpcError };
