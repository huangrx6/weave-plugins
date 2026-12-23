import { createRequire } from 'node:module';

export const RECURRENCES = ['none', 'daily', 'weekly', 'monthly'];
const offsets = { due: 0, '15m': 15, '1h': 60, '1d': 1440 };
export const REMINDERS = ['none', ...Object.keys(offsets)];

export function reminderTime(task) {
  if (!task.plannedEndAt && ((task.reminder && task.reminder !== 'none') || (task.recurrence && task.recurrence !== 'none'))) {
    throw new Error('设置重复或提醒时，请先选择计划结束时间');
  }
  if (!task.reminder || task.reminder === 'none' || task.status === 'done') return null;
  return new Date(Date.parse(task.plannedEndAt) - offsets[task.reminder] * 60000).toISOString();
}

const calendarDay = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;

// Use local calendar arithmetic. A short month clamps the due day for that
// occurrence only. Jump straight over missed periods without generating a backlog.
export function nextPeriod(task, time, anchor) {
  const due = new Date(task.plannedEndAt);
  const now = new Date(time);
  const monthly = task.recurrence === 'monthly';
  const interval = task.recurrence === 'weekly' ? 7 : 1;
  let count = Math.max(1, monthly
    ? (now.getFullYear() - due.getFullYear()) * 12 + now.getMonth() - due.getMonth()
    : Math.floor((calendarDay(now) - calendarDay(due)) / interval));
  function advance(n) {
    const date = new Date(due);
    if (monthly) {
      date.setMonth(date.getMonth() + n + 1, 0);
      date.setDate(Math.min(anchor ?? due.getDate(), date.getDate()));
    } else date.setDate(date.getDate() + n * interval);
    return date;
  }
  let end = advance(count);
  if (end <= now) end = advance(++count);
  let start = null;
  if (task.plannedStartAt) {
    const date = new Date(task.plannedStartAt);
    date.setDate(date.getDate() + calendarDay(end) - calendarDay(due));
    start = new Date(Math.min(date.getTime(), end.getTime())).toISOString();
  }
  return { plannedStartAt: start, plannedEndAt: end.toISOString() };
}

const require = createRequire(import.meta.url);
function desktopAlert(rows, failed) {
  const { Notification } = require('electron');
  if (!Notification?.isSupported()) return failed();
  const extra = rows.length > 3 ? '\n另有 ' + (rows.length - 3) + ' 项，请在看板查看。' : '';
  const notice = new Notification({
    title: rows.length > 1 ? `任务看板 · ${rows.length} 项提醒` : '任务看板 · 到期提醒',
    body: rows.slice(0, 3).map(item => item.title + ' · ' + new Date(item.due).toLocaleString()).join('\n') + extra,
  });
  notice.once('failed', failed);
  notice.show();
}

// Only the extension owns the timer. All windows share a persisted claim, and
// the periodic recheck handles sleep/wake, clock changes and external DB edits.
export function startReminders(store, refresh, notify = desktopAlert, now = () => new Date()) {
  let closed = false;
  let timer;
  function reset() {
    if (closed) return;
    clearTimeout(timer);
    let delay = 60000;
    try {
      const next = store.nextReminder();
      if (next) delay = Math.max(50, Math.min(delay, Date.parse(next) - now().getTime()));
    } catch { /* Retry a busy database on the next tick. */ }
    timer = setTimeout(tick, delay);
    timer.unref?.();
  }
  function tick() {
    if (closed) return;
    try {
      const rows = store.claimReminders();
      if (rows.length) {
        const failed = () => {
          if (closed) return;
          try {
            store.failedReminders(rows);
            refresh();
          } catch { /* A notification failure must not interrupt the main process. */ }
        };
        try { notify(rows, failed); } catch { failed(); }
      }
    } catch { /* A failed transaction has no claim and will be retried. */ }
    finally { reset(); }
  }
  reset();
  return { reset, close() { closed = true; clearTimeout(timer); } };
}
