// Pure runtime module shared by the sandboxed panel and the Node extension.
export const STATUS_LABELS = Object.freeze({
  todo: '待办',
  in_progress: '进行中',
  blocked: '受阻',
  done: '已完成',
});
export type Status = keyof typeof STATUS_LABELS;
export const TASK_STATUSES = Object.freeze(Object.keys(STATUS_LABELS) as Status[]);
export function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && Object.hasOwn(STATUS_LABELS, value);
}
