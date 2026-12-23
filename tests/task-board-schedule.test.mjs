import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openTaskStore } from '../packages/task-board/extension/store.mjs';
import { activate } from '../packages/task-board/extension/extension.mjs';
import { nextPeriod } from '../packages/task-board/extension/schedule.mjs';

function fixture(t, start = '2024-01-20T10:00:00Z') {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'tasks-schedule-'));
  let clock = new Date(start);
  const now = () => new Date(clock);
  const store = openTaskStore(dataDirectory, now);
  t.after(() => { store.close(); rmSync(dataDirectory, { recursive: true, force: true }); });
  return { dataDirectory, now, store, advance: time => { clock = new Date(time); } };
}

const finish = (store, task) => store.updateTask({ id: task.id, revision: task.revision, status: 'done' });
const at = (m, d, h = 9) => new Date(2024, m - 1, d, h, 30).toISOString();

test('monthly recurrence clamps the day once, preserves local time and never duplicates on reopen', t => {
  const { store } = fixture(t);
  const task = store.createTask({ title: '月结', projects: ['财务'], priority: 'high', type: 'feature',
    details: '核对明细', note: '第一期进度', plannedStartAt: at(1, 30), plannedEndAt: at(1, 31),
    recurrence: 'monthly', reminder: '1h' });
  const done = finish(store, task);
  const feb = store.get(done.nextTaskId);
  assert.equal(feb.plannedEndAt, at(2, 29));
  assert.equal(feb.plannedStartAt, at(2, 28));
  assert.equal(feb.status, 'todo');
  assert.equal(feb.reminder, '1h');
  assert.equal(feb.actualEndAt, null);
  assert.equal(feb.latestNote, null);
  assert.equal(feb.details, task.details);
  assert.deepEqual(feb.projects, task.projects);
  const mar = store.get(finish(store, feb).nextTaskId);
  assert.equal(mar.plannedEndAt, at(3, 31));
  assert.equal(mar.plannedStartAt, at(3, 30));
  assert.throws(() => finish(store, task), /更新/);
  const reopened = store.reopenTask(done.id, done.revision, 'todo').task;
  assert.equal(finish(store, reopened).nextTaskId, feb.id);
  assert.equal(store.query().total, 3);
});

test('overdue daily and weekly schedules skip missed dates and preserve wall clock across DST', () => {
  const prior = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const task = { recurrence: 'daily', plannedEndAt: at(3, 9) };
    const { plannedEndAt } = nextPeriod(task, at(3, 9), 9);
    assert.equal(plannedEndAt, at(3, 10));
    assert.equal(Date.parse(plannedEndAt) - Date.parse(at(3, 9)), 23 * 3600000);
    assert.equal(nextPeriod(task, at(4, 8), 9).plannedEndAt, at(4, 9));
    assert.equal(nextPeriod({ ...task, recurrence: 'weekly' }, at(4, 8), 9).plannedEndAt, at(4, 13));
  } finally {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  }
});

test('invalid schedules and batch conflicts roll back tasks, new occurrences and reminder changes', t => {
  const { store } = fixture(t);
  assert.throws(() => store.createTask({ title: 'no date', reminder: 'due' }), /计划结束/);
  assert.throws(() => store.suggestTasks([{ title: 'no date', recurrence: 'daily' }]), /计划结束/);
  assert.throws(() => store.createTask({ title: 'invalid', recurrence: 'hourly' }), /重复/);
  assert.equal(store.query().total, 0);
  const a = store.createTask({ title: '发周报', recurrence: 'weekly', plannedEndAt: at(1, 22), reminder: 'due' });
  const b = store.createTask({ title: '其他' });
  assert.throws(() => store.batchUpdate({ items: [a, { id: b.id, revision: 2 }], field: 'status', value: 'done' }), /变化/);
  assert.equal(store.query().total, 2);
  assert.equal(store.get(a.id).status, 'todo');
  assert.equal(store.nextReminder(), a.plannedEndAt);
  store.batchUpdate({ items: [a, b], field: 'status', value: 'done' });
  assert.equal(store.query().total, 3);
  assert.equal(store.nextReminder(), at(1, 29));
});

test('reminders persist across instances, are claimed once per schedule, can be moved, disabled or deleted', t => {
  const { store, dataDirectory, now, advance } = fixture(t, at(1, 20));
  const task = store.createTask({ title: '评审', reminder: '15m', plannedEndAt: at(1, 21) });
  const other = openTaskStore(dataDirectory, now);
  try {
    assert.deepEqual(store.claimReminders(), []);
    advance(Date.parse(at(1, 21)) - 15 * 60000);
    const first = other.claimReminders();
    assert.equal(first[0].id, task.id);
    assert.deepEqual(store.claimReminders(), []);
    other.failedReminders(first);
    assert.equal(store.reminderAlerts()[0].id, task.id);
    store.dismissReminder(first[0]);
    assert.deepEqual(store.reminderAlerts(), []);
    store.updateTask({ id: task.id, title: '标题改动' });
    assert.deepEqual(store.claimReminders(), []);
    store.updateTask({ id: task.id, plannedEndAt: at(1, 22) });
    advance(at(1, 23));
    assert.equal(other.claimReminders().length, 1);
    store.updateTask({ id: task.id, reminder: 'none', plannedEndAt: null });
    assert.equal(store.nextReminder(), null);
    const moved = store.updateTask({ id: task.id, reminder: 'due', plannedEndAt: at(1, 23) });
    store.deleteTask(task.id, moved.revision);
    assert.equal(store.nextReminder(), null);
  } finally { other.close(); }
});

test('migration from v2 keeps existing task revisions and creates no reminders', t => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-v2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openTaskStore(dir);
  const original = store.createTask({ title: '旧任务', plannedEndAt: at(1, 1) });
  store.close();
  const db = new DatabaseSync(join(dir, 'tasks.sqlite'));
  db.exec('DROP TABLE task_schedules; PRAGMA user_version=2');
  db.close();
  const upgraded = openTaskStore(dir);
  try {
    assert.deepEqual(upgraded.get(original.id), original);
    assert.equal(upgraded.nextReminder(), null);
  } finally { upgraded.close(); }
});

test('tool and timer trigger one desktop notification with in-panel fallback when unavailable', async t => {
  const { dataDirectory, now } = fixture(t);
  let count = 0;
  const delivered = Promise.withResolvers();
  const ext = activate({ dataDirectory, now }, { notify(rows, failed) {
    count++;
    failed();
    delivered.resolve(rows);
  } });
  try {
    const tool = ext.durableExtension.tools.find(tool => tool.name === 'task_board_create');
    await tool.execute({ title: '检查', plannedEndAt: at(1, 1), reminder: 'due', recurrence: 'weekly' });
    const timer = setTimeout(() => delivered.reject(new Error('missing notification')), 2000);
    try { assert.equal((await delivered.promise)[0].title, '检查'); } finally { clearTimeout(timer); }
    assert.equal(count, 1);
    const data = ext.dataSources['board-data'];
    const [alert] = data.read({}).viewData.alerts;
    data.invoke({}, 'dismissReminder', alert);
    assert.deepEqual(data.read({}).viewData.alerts, []);
  } finally { ext.cleanup(); }
});
