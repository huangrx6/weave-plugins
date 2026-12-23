// Pure runtime module shared by the sandboxed panel and the Node extension.
export const STATUS_LABELS = Object.freeze({
    todo: '待办',
    in_progress: '进行中',
    blocked: '受阻',
    done: '已完成',
});
export const TASK_STATUSES = Object.freeze(Object.keys(STATUS_LABELS));
export function isStatus(value) {
    return typeof value === 'string' && Object.hasOwn(STATUS_LABELS, value);
}
