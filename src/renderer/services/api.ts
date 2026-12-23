import type { Result, IpcError } from '@shared/contract';
import type {
  ActivityDto, AppInfo, AttachmentDto, McpState, ProposalDto, BackupDto, CategoryDto, DashboardDto, EventDto, NoteDto, NoteRevisionDto, Page, FolderDto, ProjectDto, SearchHitDto, TaskDto, TrashItemDto,
} from '@shared/dto';

export class ApiError extends Error {
  code: IpcError['code']; fieldErrors?: Record<string, string[]>;
  constructor(e: IpcError) { super(e.message); this.code = e.code; this.fieldErrors = e.fieldErrors; }
}

export interface Counts { projects: number; notes: number; tasks: number; events: number; attachments: number }
type Bridge = Record<string, Record<string, (input?: unknown) => Promise<Result<unknown>>>>;
const bridge = (): Bridge => (window as unknown as { monEspace: Bridge }).monEspace;
async function call<T>(ns: string, method: string, input?: unknown): Promise<T> {
  const r = (await bridge()[ns]![method]!(input)) as Result<T>;
  if (!r.ok) throw new ApiError(r.error);
  return r.data;
}
const c = <T>(ns: string, m: string) => (i?: any) => call<T>(ns, m, i);

export const api = {
  app: { getInfo: c<AppInfo>('app', 'getInfo'), openDataFolder: c<void>('app', 'openDataFolder'), openExternal: c<{ opened: boolean }>('app', 'openExternal') },
  settings: { getAll: c<Record<string, unknown>>('settings', 'getAll'), set: c<void>('settings', 'set') },
  projects: {
    list: c<Page<ProjectDto>>('projects', 'list'), get: c<ProjectDto>('projects', 'get'), create: c<ProjectDto>('projects', 'create'), update: c<ProjectDto>('projects', 'update'),
    setStatus: c<ProjectDto>('projects', 'setStatus'), archive: c<ProjectDto>('projects', 'archive'), restore: c<ProjectDto>('projects', 'restore'),
    trashPreview: c<{ notes: number; tasks: number; events: number; attachments: number }>('projects', 'trashPreview'), trash: c<{ batchId: string }>('projects', 'trash'), setAiAccess: c<void>('projects', 'setAiAccess'), setFolder: c<void>('projects', 'setFolder'),
  },
  folders: {
    list: c<FolderDto[]>('folders', 'list'), create: c<FolderDto>('folders', 'create'), rename: c<FolderDto>('folders', 'rename'), delete: c<{ movedProjects: number }>('folders', 'delete'),
    move: c<FolderDto[]>('folders', 'move'), setCollapsed: c<FolderDto>('folders', 'setCollapsed'),
  },
  attachments: {
    list: c<AttachmentDto[]>('attachments', 'list'), add: c<{ added: AttachmentDto[]; errors: string[]; cancelled: boolean }>('attachments', 'add'), open: c<{ opened: boolean }>('attachments', 'open'),
    verify: c<{ ok: boolean; missing: boolean }>('attachments', 'verify'), trash: c<{ batchId: string }>('attachments', 'trash'),
  },
  mcp: {
    getState: c<McpState>('mcp', 'getState'), clientCreate: c<{ client: { id: string; label: string }; token: string; command: string }>('mcp', 'clientCreate'), clientRevoke: c<void>('mcp', 'clientRevoke'), setEnabled: c<void>('mcp', 'setEnabled'),
  },
  proposals: { list: c<ProposalDto[]>('proposals', 'list'), accept: c<ProposalDto>('proposals', 'accept'), reject: c<ProposalDto>('proposals', 'reject') },
  reminders: { test: c<{ shown: boolean }>('reminders', 'test') },
  exportsBundle: c<{ files: string[]; projects: number }>('exports', 'bundle'),
  notes: {
    list: c<Page<NoteDto>>('notes', 'list'), get: c<NoteDto>('notes', 'get'), create: c<NoteDto>('notes', 'create'), update: c<NoteDto>('notes', 'update'),
    setStatus: c<NoteDto>('notes', 'setStatus'), assignProject: c<NoteDto>('notes', 'assignProject'), archive: c<NoteDto>('notes', 'archive'), unarchive: c<NoteDto>('notes', 'unarchive'),
    revisions: c<NoteRevisionDto[]>('notes', 'revisions'), trash: c<{ batchId: string }>('notes', 'trash'),
  },
  tasks: {
    list: c<Page<TaskDto>>('tasks', 'list'), listUnscheduled: c<TaskDto[]>('tasks', 'listUnscheduled'), get: c<TaskDto>('tasks', 'get'), create: c<TaskDto>('tasks', 'create'),
    createFromNote: c<TaskDto>('tasks', 'createFromNote'), update: c<TaskDto>('tasks', 'update'), setStatus: c<TaskDto>('tasks', 'setStatus'), trash: c<{ batchId: string }>('tasks', 'trash'),
  },
  events: {
    listRange: c<EventDto[]>('events', 'listRange'), get: c<EventDto>('events', 'get'), create: c<EventDto>('events', 'create'), createFromTask: c<EventDto>('events', 'createFromTask'),
    update: c<EventDto>('events', 'update'), move: c<EventDto>('events', 'move'), trash: c<{ batchId: string }>('events', 'trash'),
  },
  categories: { list: c<CategoryDto[]>('categories', 'list') },
  search: { query: c<SearchHitDto[]>('search', 'query') },
  dashboard: { get: c<DashboardDto>('dashboard', 'get') },
  activity: { list: c<Page<ActivityDto>>('activity', 'list') },
  exports: { run: c<{ files: string[] }>('exports', 'run') },
  backups: {
    list: c<BackupDto[]>('backups', 'list'), run: c<BackupDto>('backups', 'run'), verify: c<{ ok: boolean; integrity: boolean; foreignKeys: boolean; hash: boolean }>('backups', 'verify'),
    restorePrepare: c<{ restoreToken: string; summary: { createdAt: string; schemaVersion: number; backup: Counts; current: Counts } }>('backups', 'restorePrepare'), restoreConfirm: c<void>('backups', 'restoreConfirm'),
  },
  trash: {
    list: c<Page<TrashItemDto>>('trash', 'list'), get: c<{ item: TrashItemDto; contents: { type: string; id: string; label: string }[] }>('trash', 'get'),
    stats: c<{ batches: number; totalBytes: number }>('trash', 'stats'), restore: c<{ restored: { type: string; id: string }[] }>('trash', 'restore'),
    purgePreview: c<{ purgeToken: string; counts: { notes: number; tasks: number; events: number; attachments: number; roots: number }; totalBytes: number; includesProjects: boolean; labels: string[] }>('trash', 'purgePreview'),
    purge: c<{ purged: unknown[]; bytesFreed: number }>('trash', 'purge'),
  },
  on: {
    dataChanged: (cb: () => void) => (bridge() as any).on.dataChanged(cb) as () => void,
    quickCaptureOpen: (cb: () => void) => (bridge() as any).on.quickCaptureOpen(cb) as () => void,
    navigate: (cb: (p: { route: string }) => void) => (bridge() as any).on.navigate(cb) as () => void,
  },
};
