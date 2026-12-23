import { z } from 'zod';

// ---------- Types communs ----------
export const Id = z.string().length(36);
export const LocalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const IsoInstant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/);

export const PROJECT_STATUSES = ['idea', 'to_start', 'in_progress', 'on_hold', 'struggling', 'done', 'archived'] as const;
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const TASK_STATUSES = ['todo', 'in_progress', 'waiting', 'done', 'cancelled'] as const;
export const NOTE_KINDS = ['observation', 'note'] as const;
export const NOTE_STATUSES = ['open', 'resolved'] as const;
export const NOTE_CATEGORIES = ['progress', 'problem', 'decision', 'idea', 'test', 'result', 'important_info', 'change', 'other'] as const;
export const TASK_VIEWS = ['all', 'today', 'week', 'overdue', 'waiting', 'no_due', 'done'] as const;

export const ProjectStatus = z.enum(PROJECT_STATUSES);
export const Priority = z.enum(PRIORITIES);
export const TaskStatus = z.enum(TASK_STATUSES);
export const NoteKind = z.enum(NOTE_KINDS);
export const NoteStatus = z.enum(NOTE_STATUSES);
export const NoteCategory = z.enum(NOTE_CATEGORIES);

const Tags = z.array(z.string().trim().min(1).max(50)).max(20);
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const Page = { cursor: z.string().max(200).optional(), limit: z.number().int().min(1).max(200).optional() };
const V = z.number().int().min(1);

// ---------- Entrées ----------
export const schemas = {
  empty: z.object({}).strict(),
  idOnly: z.object({ id: Id }).strict(),
  idV: z.object({ id: Id, v: V }).strict(),

  settingsSet: z.object({ key: z.string().max(80), value: z.unknown() }).strict(),
  openExternal: z.object({ url: z.string().max(2048) }).strict(),

  projectsList: z.object({ status: z.array(ProjectStatus).optional(), text: z.string().max(200).optional(), archived: z.boolean().optional(), ...Page }).strict(),
  projectsCreate: z.object({
    name: z.string().trim().min(1).max(200), description: z.string().max(5000).optional(), priority: Priority.optional(),
    status: ProjectStatus.optional(), color: Color.optional(), notesMd: z.string().max(200000).optional(), folderId: Id.nullable().optional(),
  }).strict(),
  projectsUpdate: z.object({
    id: Id, v: V,
    patch: z.object({ name: z.string().trim().min(1).max(200).optional(), description: z.string().max(5000).optional(), priority: Priority.optional(), color: Color.nullable().optional(), notesMd: z.string().max(200000).optional(), progressOverride: z.number().int().min(0).max(100).nullable().optional() }).strict(),
  }).strict(),
  projectsSetStatus: z.object({ id: Id, v: V, status: ProjectStatus.exclude(['archived']) }).strict(),
  projectsSetFolder: z.object({ id: Id, folderId: Id.nullable() }).strict(),
  foldersCreate: z.object({ name: z.string().trim().min(1).max(100) }).strict(),
  foldersRename: z.object({ id: Id, name: z.string().trim().min(1).max(100) }).strict(),
  foldersMove: z.object({ id: Id, direction: z.enum(['up', 'down']) }).strict(),
  foldersSetCollapsed: z.object({ id: Id, collapsed: z.boolean() }).strict(),
  attachmentsList: z.object({ ownerType: z.enum(['project', 'note', 'task', 'event']), ownerId: Id }).strict(),
  attachmentsAdd: z.object({ ownerType: z.enum(['project', 'note', 'task', 'event']), ownerId: Id }).strict(),
  mcpClientCreate: z.object({ label: z.string().trim().min(1).max(100), scopes: z.array(z.enum(['read', 'propose'])).min(1), expiresInDays: z.number().int().min(1).max(3650).optional() }).strict(),
  mcpSetEnabled: z.object({ enabled: z.boolean(), exposeInbox: z.boolean().optional(), allowInboxProposals: z.boolean().optional() }).strict(),
  proposalsList: z.object({ status: z.enum(['pending', 'applied', 'rejected', 'cancelled', 'error']).optional() }).strict(),
  proposalsAccept: z.object({ id: Id, editedPayload: z.record(z.string(), z.unknown()).optional() }).strict(),
  proposalsReject: z.object({ id: Id, reason: z.string().max(500).optional() }).strict(),
  projectsSetAiAccess: z.object({ id: Id, access: z.enum(['none', 'read', 'propose']) }).strict(),
  exportsBundle: z.object({ format: z.enum(['json', 'markdown']), projectIds: z.array(Id).max(500).optional(), withFiles: z.boolean().optional() }).strict(),
  projectsTrash: z.object({ id: Id, v: V, mode: z.enum(['with_content', 'detach']) }).strict(),

  notesList: z.object({
    projectId: Id.nullable().optional(), kind: NoteKind.optional(), category: NoteCategory.optional(), status: NoteStatus.optional(),
    from: LocalDate.optional(), to: LocalDate.optional(), text: z.string().max(200).optional(), archived: z.boolean().optional(), ...Page,
  }).strict(),
  notesCreate: z.object({
    projectId: Id.nullable().optional(), kind: NoteKind.optional(), title: z.string().max(300).optional(), bodyMd: z.string().max(1000000).optional(),
    category: NoteCategory.optional(), tags: Tags.optional(), origin: z.enum(['manual', 'quick_capture']).optional(),
  }).strict(),
  notesUpdate: z.object({
    id: Id, v: V,
    patch: z.object({ title: z.string().max(300).optional(), bodyMd: z.string().max(1000000).optional(), category: NoteCategory.nullable().optional(), tags: Tags.optional() }).strict(),
  }).strict(),
  notesSetStatus: z.object({ id: Id, v: V, status: NoteStatus }).strict(),
  notesAssignProject: z.object({ id: Id, v: V, projectId: Id.nullable() }).strict(),

  tasksList: z.object({ view: z.enum(TASK_VIEWS), projectId: Id.nullable().optional(), text: z.string().max(200).optional(), ...Page }).strict(),
  tasksCreate: z.object({
    title: z.string().trim().min(1).max(300), descriptionMd: z.string().max(200000).optional(), projectId: Id.nullable().optional(),
    priority: Priority.optional(), startDate: LocalDate.nullable().optional(), dueDate: LocalDate.nullable().optional(), dueTime: LocalTime.nullable().optional(), tags: Tags.optional(),
  }).strict(),
  tasksCreateFromNote: z.object({
    noteId: Id,
    overrides: z.object({ title: z.string().trim().min(1).max(300).optional(), dueDate: LocalDate.optional(), priority: Priority.optional(), projectId: Id.nullable().optional() }).strict().optional(),
  }).strict(),
  tasksUpdate: z.object({
    id: Id, v: V,
    patch: z.object({
      title: z.string().trim().min(1).max(300).optional(), descriptionMd: z.string().max(200000).optional(), projectId: Id.nullable().optional(),
      priority: Priority.optional(), startDate: LocalDate.nullable().optional(), dueDate: LocalDate.nullable().optional(), dueTime: LocalTime.nullable().optional(), tags: Tags.optional(),
    }).strict(),
  }).strict(),
  tasksSetStatus: z.object({ id: Id, v: V, status: TaskStatus }).strict(),
  tasksUnscheduled: z.object({ projectId: Id.nullable().optional() }).strict(),

  eventsListRange: z.object({ from: IsoInstant, to: IsoInstant, projectId: Id.nullable().optional() }).strict(),
  eventsCreate: z.object({
    title: z.string().trim().min(1).max(300), descriptionMd: z.string().max(200000).optional(), location: z.string().max(500).optional(),
    allDay: z.boolean(), startAt: IsoInstant.optional(), endAt: IsoInstant.optional(), startDate: LocalDate.optional(), endDate: LocalDate.optional(),
    timezone: z.string().max(60).optional(), projectId: Id.nullable().optional(), taskId: Id.nullable().optional(),
  }).strict(),
  eventsCreateFromTask: z.object({ taskId: Id, startAt: IsoInstant.optional(), endAt: IsoInstant.optional(), startDate: LocalDate.optional(), endDate: LocalDate.optional(), allDay: z.boolean(), timezone: z.string().max(60).optional() }).strict(),
  eventsUpdate: z.object({
    id: Id, v: V,
    patch: z.object({ title: z.string().trim().min(1).max(300).optional(), descriptionMd: z.string().max(200000).optional(), location: z.string().max(500).nullable().optional(), projectId: Id.nullable().optional() }).strict(),
  }).strict(),
  eventsMove: z.object({ id: Id, v: V, allDay: z.boolean(), startAt: IsoInstant.optional(), endAt: IsoInstant.optional(), startDate: LocalDate.optional(), endDate: LocalDate.optional() }).strict(),

  searchQuery: z.object({ q: z.string().max(256), types: z.array(z.enum(['project', 'note', 'task', 'event'])).optional(), projectId: Id.nullable().optional(), category: NoteCategory.optional(), from: LocalDate.optional(), to: LocalDate.optional(), limit: z.number().int().min(1).max(100).optional() }).strict(),
  activityList: z.object({ projectId: Id.optional(), entityType: z.string().max(30).optional(), actionPrefix: z.string().max(40).optional(), ...Page }).strict(),

  exportsRun: z.object({
    projectId: Id,
    scope: z.enum(['full', 'period', 'open_tasks']),
    from: LocalDate.optional(), to: LocalDate.optional(),
  }).strict(),
  backupsRun: z.object({ label: z.string().max(60).optional() }).strict(),
  backupsVerify: z.object({ backupId: z.string().max(80) }).strict(),
  backupsRestorePrepare: z.object({ backupId: z.string().max(80) }).strict(),
  backupsRestoreConfirm: z.object({ restoreToken: z.string().max(100), confirmation: z.literal('RESTAURER') }).strict(),

  trashList: z.object({ rootType: z.enum(['project', 'note', 'task', 'event', 'attachment']).optional(), text: z.string().max(200).optional(), ...Page }).strict(),
  trashGet: z.object({ batchId: Id }).strict(),
  trashRestore: z.object({ batchId: Id, strategy: z.enum(['default', 'to_inbox']).optional() }).strict(),
  trashPurgePreview: z.union([z.object({ batchIds: z.array(Id).min(1).max(500) }).strict(), z.object({ all: z.literal(true) }).strict()]),
  trashPurge: z.object({ purgeToken: z.string().max(100), confirmation: z.literal('SUPPRIMER') }).strict(),
  trashTrashItem: z.object({ id: Id, v: V }).strict(),
};
export type Schemas = typeof schemas;
