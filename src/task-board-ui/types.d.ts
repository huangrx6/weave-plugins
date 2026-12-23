import type { Status } from './status.js';

export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export type TaskType = 'feature' | 'bug' | 'improvement' | 'chore';
export type DateField = 'plannedStartAt' | 'plannedEndAt' | 'actualStartAt' | 'actualEndAt';
export type View = 'today' | 'board' | 'list' | 'archive';

export type Recurrence = 'none' | 'daily' | 'weekly' | 'monthly';
export type Reminder = 'none' | 'due' | '15m' | '1h' | '1d';
interface TaskFields {
  recurrence?: Recurrence;
  reminder?: Reminder;
  title: string;
  details: string;
  type: TaskType;
  status: Status;
  priority: Priority;
  projects: string[];
}
export type Form = Required<TaskFields> & Record<DateField, string>;
export type Patch = Partial<TaskFields & Record<DateField, string | null> & { note: string }>;
export interface Task extends TaskFields, Record<DateField, string | null> {
  id: string;
  revision: number;
  updatedAt: string;
  archivedAt: string | null;
  nextTaskId?: string;
  activityCount: number;
  latestNote: string | null;
}
export interface Activity {
  id: string;
  kind: string;
  body: string;
  fromStatus: Status | null;
  toStatus: Status | null;
  createdAt: string;
}
export interface Editor {
  task: Task | null;
  activities: Activity[];
  loadingActivities: boolean;
  form: Form;
  projectDraft: string;
  noteDraft: string;
  busy: boolean;
  error: string;
  conflicts: Set<keyof Form>;
}
export interface Column {
  tasks: Task[];
  total: number;
  limit: number;
  hasMore: boolean;
  remaining: number;
  archiveRevision?: string;
}
export type Columns = Record<Status, Column>;
export interface Snapshot {
  autoSuggestions?: boolean;
  alerts?: { id: string; title: string; notifyAt: string }[];
  drafts?: (TaskFields & { id: string; plannedStartAt: string | null; plannedEndAt: string | null })[];
  allProjects?: string[];
  tasks?: Task[];
  columns?: Columns;
  total: number;
  nextOffset: number | null;
  counts?: Record<'active' | 'archived' | 'today', number>;
  statusSummary?: {
    total: number;
    byStatus: Record<Status, { total: number; highPriority: number; withNotes: number }>;
  };
}
export interface Detail {
  task: Task;
  activities?: Activity[];
}
export type Lifecycle = 'archiveTask' | 'restoreTask' | 'reopenTask';
type Version = Pick<Task, 'id' | 'revision'>;
export type Actions = Record<Lifecycle, [Version, Detail]> & {
  getTaskDetail: [{ id: string }, Detail];
  updateTask: [Version & { fields: Patch }, Task];
  dismissReminder: [{id: string; notifyAt: string}, void];
  setAutoSuggestions: [{ enabled: boolean }, boolean];
  resolveDraft: [{ id: string; action: 'accept' | 'dismiss' }, Task | null];
  createTask: [{ id: string; fields: Patch } | (Patch & { title: string }), Task];
  deleteNote: [{ taskId: string; activityId: string }, Detail];
  addNote: [{ taskId: string; body: string }, Detail];
  batchUpdate: [{ items: Version[]; field: string; value: string }, unknown];
  archiveDone: [{ filter: object; revision: string }, { archivedCount: number }];
};

export type HostMessage = { protocol: string } & (
  | { type: 'host:context'; theme?: string; tokens?: Record<string, unknown>;
      workspaces?: { name: string; path: string }[]; invocable?: boolean }
  | { type: 'host:snapshot'; data?: Snapshot; loading?: boolean; error?: string; invocable?: boolean }
  | { type: 'host:response'; requestId: string; ok: boolean; result?: unknown; error?: string }
);
