import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { activate } from '../packages/excalidraw/extension/extension.mjs';
import { openTaskStore } from '../packages/task-board/extension/store.mjs';
import { parseQuickTask, deadlineLabel } from '../packages/task-board/extension/ui/quick.js';
import { createKeepAwakeEngine } from '../packages/keep-awake/extension/core/engine.mjs';
import { trackTasks } from '../packages/keep-awake/extension/core/tasks.mjs';
import { createBlocker, createPowerMonitor, createMemoryStore } from './helpers/keep-awake-fakes.mjs';

function directory(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-plugin-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('gallery pages independent boards, preserves legacy links and stores appearance per board', async (t) => {
  const dataDirectory = directory(t);
  fs.writeFileSync(
    path.join(dataDirectory, '42.excalidraw.json'),
    JSON.stringify({ title: '旧图', revision: 1, scene: { elements: [], files: {} } }),
  );
  const { scene } = activate({ dataDirectory }).dataSources;
  const invoke = (method, p) => scene.invoke({}, method, p);
  assert.equal(scene.read({}).viewData.home, true);
  const legacy = invoke('list', { chatOnly: true }).items[0];
  assert.equal(legacy.title, '旧图');
  const { boardId } = invoke('createBoard', { title: '草图' });
  for (let n = 0; n < 50; n++) invoke('createBoard', { title: '项目 ' + n });
  const pages = [0, 24, 48].flatMap((offset) => invoke('list', { offset }).items);
  assert.equal(new Set(pages.map((item) => item.ref)).size, 52);
  assert.equal(invoke('list').items.length, 24);
  invoke('favorite', { boardId, value: true });
  invoke('appearance', { boardId, theme: 'dark', grid: true });
  invoke('renameBoard', { boardId, title: '新的标题' });
  assert.equal(invoke('list', { query: '新的', favorites: true }).items[0].ref, boardId);
  const next = (await import('../packages/excalidraw/extension/extension.mjs?restart')).activate({
    dataDirectory,
  }).dataSources.scene;
  assert.deepEqual(next.invoke({}, 'selectBoard', { boardId }).appearance, { theme: 'dark', grid: true });
  assert.equal(next.invoke({}, 'list', { favorites: true }).total, 1);
  next.invoke({}, 'deleteBoard', { boardId });
  assert.throws(() => next.invoke({}, 'selectBoard', { boardId }), /找不到/);
  next.invoke({}, 'deleteBoard', { boardId: legacy.ref });
  assert.throws(() => next.invoke({}, 'selectBoard', { boardId: legacy.ref }), /找不到/);
  assert.equal(next.invoke({}, 'list').total, 50);
});

test('shared board tools only expose the selected board, guard revisions and restore pre-AI contents', async (t) => {
  const ext = activate({ dataDirectory: directory(t) });
  const scene = ext.dataSources.scene;
  const invoke = (method, p) => scene.invoke({}, method, p);
  t.after(scene.subscribe({}, () => {}));
  const { boardId } = invoke('createBoard', { title: '主图' });
  const before = invoke('save', { boardId, revision: 0, scene: { elements: [], files: {} } });
  const execute = (name, args) =>
    ext.durableExtension.tools
      .find((tool) => tool.name === name)
      .execute(args, { conversationId: 55 }, { abortSignal: new AbortController().signal });
  const read = async (args) => JSON.parse((await execute('excalidraw_read', args)).output[0].text);
  assert.equal((await read({})).title, '');
  const shared = await read({ boardRef: boardId });
  assert.equal(shared.title, '主图');
  assert.equal(shared.boards, undefined);
  const request = { boardRef: boardId, mode: 'replace', nodes: [{ id: 'n', label: '开始' }], edges: [] };
  await assert.rejects(execute('excalidraw_draw', request), /版本/);
  await execute('excalidraw_draw', { ...request, revision: before.revision });
  const current = invoke('selectBoard', { boardId });
  assert.ok(current.scene.elements.length);
  assert.equal(current.versions.length, 1);
  assert.equal((await read({})).title, '');
  assert.throws(() => invoke('save', { boardId, revision: before.revision, scene: before.scene }), /更新/);
  const restored = invoke('restore', { boardId, revision: current.revision, version: current.versions[0] });
  assert.deepEqual(restored.scene, before.scene);
  assert.equal(restored.revision, current.revision + 1);
  assert.equal(restored.versions.length, 2);
});

test('deadline labels use local calendar dates instead of rounding up hours', () => {
  const now = new Date(2026, 11, 31, 1, 0);
  assert.equal(deadlineLabel(new Date(2027, 0, 1, 18, 0), now), '明天 18:00 截止');
  assert.equal(deadlineLabel(new Date(2027, 0, 2, 9, 5), now), '后天 09:05 截止');
  assert.equal(deadlineLabel(new Date(+now - 60000), now), '已逾期 1 分钟');
});

test('quick task scheduling, Today, important, overdue and transactional bulk edits', (t) => {
  const now = () => new Date('2026-12-17T10:00:00');
  const store = openTaskStore(directory(t), now);
  t.after(() => store.close());
  const parsed = parseQuickTask('明天下午3点半 完成登录页面 高优', now());
  assert.deepEqual(parsed, {
    title: '完成登录页面',
    priority: 'high',
    plannedEndAt: new Date('2026-12-18T15:30:00').toISOString(),
  });
  assert.deepEqual(parseQuickTask('上线紧急修复'), { title: '上线紧急修复' });
  const a = store.createTask({ ...parsed, projects: ['研发'] });
  const b = store.createTask({ title: '今日', plannedEndAt: now().toISOString() });
  store.createTask({ title: '已逾期', plannedEndAt: new Date(+now() - 1000).toISOString() });
  store.createTask({ title: '进行中', status: 'in_progress' });
  store.createTask({ title: '未排期' });
  store.createTask({ title: '已完成', plannedEndAt: now().toISOString(), status: 'done' });
  const titles = (filter) =>
    store
      .query({ ...filter, perColumn: true })
      .tasks.map((task) => task.title)
      .sort();
  assert.equal(store.query({}).counts.today, 3);
  assert.equal(store.query({ view: 'archive' }).counts.today, 3);
  assert.equal(store.query({ today: true, perColumn: true }).total, store.query({}).counts.today);
  assert.deepEqual(titles({ today: true }), ['今日', '已逾期', '进行中'].sort());
  assert.deepEqual(titles({ focus: 'important' }), [a.title]);
  assert.deepEqual(titles({ focus: 'overdue' }), ['已逾期']);
  assert.throws(
    () => store.batchUpdate({ items: [a, { ...b, revision: -1 }], field: 'priority', value: 'low' }),
    /变化/,
  );
  assert.equal(store.get(a.id).revision, a.revision);
  store.batchUpdate({ items: [a, b], field: 'addProject', value: '上线' });
  assert.deepEqual(store.get(a.id).projects, ['研发', '上线']);
  assert.deepEqual(store.get(b.id).projects, ['上线']);
});

test('wake tracking isolates chats, observes cancellation and never stops a replacement timer', (t) => {
  const engine = createKeepAwakeEngine({
    blocker: createBlocker(),
    powerMonitor: createPowerMonitor(),
    store: createMemoryStore(),
  });
  const tasks = trackTasks(engine);
  t.after(() => {
    tasks.close();
    engine.close();
  });
  const { beforeRequest, afterRun } = tasks.hook.handlers;
  const first = { taskId: 1, conversationId: 55 },
    other = { taskId: 2, conversationId: 99 };
  const context = { durableSessionId: '55' };
  assert.throws(() => tasks.invoke(context, 'followTask'), /没有/);
  beforeRequest(null, first);
  beforeRequest(null, other);
  tasks.invoke(context, 'followTask');
  assert.equal(engine.snapshot.endsAt - engine.snapshot.startedAt, 7200000);
  afterRun(null, other);
  assert.equal(tasks.status(context).trackingHere, true);
  afterRun(null, first);
  assert.equal(engine.snapshot.mode, 'off');
  const cancel = new AbortController();
  beforeRequest(null, first, { abortSignal: cancel.signal });
  tasks.invoke(context, 'followTask');
  cancel.abort();
  assert.equal(engine.snapshot.mode, 'off');
  beforeRequest(null, first);
  tasks.invoke(context, 'followTask');
  tasks.invoke(context, 'startDuration', { minutes: 75, pin: true });
  afterRun(null, first);
  assert.equal(engine.snapshot.mode, 'duration');
  assert.equal(engine.snapshot.options.favoriteMinutes, 75);
  assert.equal(engine.snapshot.options.lastMinutes, 75);
});
