export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export type ProjectStatus = 'idea' | 'to_start' | 'in_progress' | 'on_hold' | 'struggling' | 'done' | 'archived';
export type TaskStatus = 'todo' | 'in_progress' | 'waiting' | 'done' | 'cancelled';

export interface ProjectDto {
  id: string; name: string; description: string; priority: Priority; status: ProjectStatus; previousStatus: ProjectStatus | null;
  aiAccess: 'none' | 'read' | 'propose'; folderId: string | null; color: string | null; notesMd: string; progress: number | null; progressOverride: number | null;
  counts: { openTasks: number; notes: number; events: number };
  createdAt: string; updatedAt: string; completedAt: string | null; archivedAt: string | null; version: number;
}
export interface FolderDto { id: string; name: string; sortOrder: number; collapsed: boolean; projectCount: number; version: number }
export interface NoteDto {
  id: string; projectId: string | null; projectName: string | null; kind: 'observation' | 'note'; title: string; bodyMd: string;
  category: string | null; status: 'open' | 'resolved'; resolvedAt: string | null; archivedAt: string | null; tags: string[];
  origin: string; linkedTaskIds: string[]; createdAt: string; updatedAt: string; version: number;
}
export interface NoteRevisionDto { revision: number; title: string; bodyMd: string; editedAt: string; actorType: string }
export interface TaskDto {
  id: string; projectId: string | null; projectName: string | null; title: string; descriptionMd: string; priority: Priority; status: TaskStatus;
  startDate: string | null; dueDate: string | null; dueTime: string | null; completedAt: string | null; origin: string;
  originNoteId: string | null; tags: string[]; scheduled: boolean; createdAt: string; updatedAt: string; version: number;
}
export interface EventDto {
  id: string; title: string; descriptionMd: string; location: string | null; allDay: boolean; startAt: string | null; endAt: string | null;
  startDate: string | null; endDate: string | null; timezone: string; projectId: string | null; projectName: string | null; taskId: string | null;
  origin: string; status: string; isReadOnly: boolean; createdAt: string; updatedAt: string; version: number;
}
export interface CategoryDto { code: string; label: string; scope: 'project' | 'note' }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface SearchHitDto { entityType: 'project' | 'note' | 'task' | 'event'; entityId: string; projectId: string | null; title: string; excerpt: string; occurredAt: string | null }
export interface ActivityDto { id: string; occurredAt: string; actorType: string; action: string; entityType: string; entityId: string | null; projectId: string | null; summary: string }
export interface DashboardDto {
  activeProjects: ProjectDto[]; strugglingProjects: ProjectDto[]; tasksToday: TaskDto[]; tasksOverdue: TaskDto[]; tasksNoDate: TaskDto[];
  upcoming: { kind: 'task' | 'event'; id: string; title: string; when: string }[]; latestObservations: NoteDto[]; recentActivity: ActivityDto[]; inboxCount: number; trashCount: number;
}
export interface TrashItemDto {
  batchId: string; rootType: 'project' | 'note' | 'task' | 'event' | 'attachment'; rootId: string; label: string; mode: 'single' | 'with_content' | 'detach';
  counts: { notes: number; tasks: number; events: number; attachments: number }; totalBytes: number; deletedAt: string; actorType: string; parentInTrash: boolean;
}
export interface AttachmentDto { id: string; ownerType: 'project' | 'note' | 'task' | 'event'; ownerId: string; fileName: string; mimeType: string; sizeBytes: number; sha256: string; addedAt: string; missing: boolean }
export interface McpClientDto { id: string; label: string; scopes: ('read' | 'propose')[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null; revokedAt: string | null }
export interface McpState { enabled: boolean; exposeInbox: boolean; allowInboxProposals: boolean; clients: McpClientDto[]; calls: { id: string; client: string; tool: string; summary: string | null; result: string; errorCode: string | null; ms: number | null; at: string }[]; serverPath: string; bridgeActive: boolean; pending: number }
export interface ProposalDto {
  id: string; origin: string; operation: string; label: string; status: string; projectId: string | null; projectName: string | null; payload: any; editedPayload: any | null;
  rationale: string | null; current: Record<string, unknown> | null; targetTitle: string | null; conflicts: string[]; errorMessage: string | null; createdAt: string; decidedAt: string | null; version: number;
}
export interface BackupDto { id: string; createdAt: string; kind: string; sizeBytes: number; schemaVersion: number; sha256: string; label?: string }
export interface AppInfo { version: string; electron: string; chrome: string; node: string; schemaVersion: number; platform: string; dataDir: string }
