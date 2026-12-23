import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { activate } from '../packages/excalidraw/extension/extension.mjs';
import { openTaskStore } from '../packages/task-board/extension/store.mjs';
import { parseQuickTask, deadlineLabel } from '../packages/task-board/extension/ui/quick.js';
import { createKeepAwakeEngine } from '../packages/keep-awake/extension/core/engine.mjs';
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
  const legacy = invoke('list', { query: '旧图' }).items[0];
  assert.equal(legacy.title, '旧图');
  const { boardId } = invoke('createBoard', { title: '草图' });
  for (let n = 0; n < 50; n++) invoke('createBoard', { title: '项目 ' + n });
  const pages = [0, 24, 48].flatMap((offset) => invoke('list', { offset }).items);
  assert.equal(new Set(pages.map((item) => item.ref)).size, 52);
  assert.equal(invoke('list').items.length, 24);
  invoke('appearance', { boardId, theme: 'dark', grid: true });
  invoke('renameBoard', { boardId, title: '新的标题' });
  assert.equal(invoke('list', { query: '新的' }).items[0].ref, boardId);
  const next = (await import('../packages/excalidraw/extension/extension.mjs?restart')).activate({
    dataDirectory,
  }).dataSources.scene;
  assert.deepEqual(next.invoke({}, 'selectBoard', { boardId }).appearance, { theme: 'dark', grid: true });
  assert.equal(next.invoke({}, 'list', { query: 'boardRef="' + boardId + '"' }).items[0].title, '新的标题');
  next.invoke({}, 'deleteBoard', { boardId });
  assert.throws(() => next.invoke({}, 'selectBoard', { boardId }), /找不到/);
  next.invoke({}, 'deleteBoard', { boardId: legacy.ref });
  assert.throws(() => next.invoke({}, 'selectBoard', { boardId: legacy.ref }), /找不到/);
  assert.equal(next.invoke({}, 'list').total, 50);
});

test('legacy siblings remain independent when a non-active board is edited or removed', async (t) => {
  const dataDirectory = directory(t);
  const root = path.join(dataDirectory, 'sessions');
  fs.mkdirSync(path.join(root, '42'), { recursive: true });
  const boards = [
    { id: 'first', title: '旧图一' },
    { id: 'second', title: '旧图二' },
  ];
  fs.writeFileSync(path.join(root, '42.boards.json'), JSON.stringify({ boards, activeBoardId: 'first' }));
  for (const { id, title } of boards) {
    fs.writeFileSync(
      path.join(root, '42', id + '.excalidraw.json'),
      JSON.stringify({ title, revision: 1, scene: { elements: [], files: {} } }),
    );
  }
  const ext = activate({ dataDirectory });
  const invoke = (method, p) => ext.dataSources.scene.invoke({}, method, p);
  const first = invoke('list', { query: '旧图一' }).items[0];
  const second = invoke('list', { query: '旧图二' }).items[0];
  const text = { type: 'text', text: '开始', id: 'note', x: 0, y: 0, width: 100, height: 20 };
  const saved = invoke('save', { boardId: second.ref, revision: 1, scene: { elements: [text] } });
  assert.equal(saved.boardId, second.ref);
  const read = ext.durableExtension.tools.find((tool) => tool.name === 'excalidraw_read');
  const view = JSON.parse((await read.execute({ boardRef: second.ref })).output[0].text);
  assert.equal(view.annotations[0].text, '开始');
  assert.equal(view.elementCount, 1);
  invoke('deleteBoard', { boardId: second.ref });
  assert.equal(invoke('selectBoard', { boardId: first.ref }).revision, 1);
  assert.equal(invoke('list').total, 1);
  assert.throws(() => invoke('reference', { boardId: second.ref }), /找不到/);
});

test('AI can create, search and edit by reference without a session, even across threads', async (t) => {
  const dataDirectory = directory(t);
  const ext = activate({ dataDirectory, revealPanel: () => assert.fail('unexpected panel switch') });
  const scene = ext.dataSources.scene;
  const invoke = (method, params) => scene.invoke({}, method, params);
  const run = async (name, args, api) => {
    const tool = ext.durableExtension.tools.find((tool) => tool.name === 'excalidraw_' + name);
    return JSON.parse((await tool.execute(args, api, {})).output[0].text);
  };
  const first = invoke('createBoard');
  assert.equal(first.title, '未命名画板');
  assert.equal(invoke('createBoard').title, '未命名画板 2');
  assert.equal(first.reference, 'boardRef="' + first.boardId + '"');
  assert.equal(invoke('list', { query: first.reference }).items[0].ref, first.boardId);
  assert.equal(invoke('list', { query: first.boardId }).items[0].ref, first.boardId);
  assert.equal(first.reference, invoke('reference', { boardId: first.boardId }));
  const request = { title: '登录流程', nodes: [{ id: 'a', label: '输入' }], edges: [] };
  const created = await run('draw', request);
  const second = await run('draw', request, { conversationId: 53 });
  assert.notEqual(created.boardRef, second.boardRef);
  assert.equal(invoke('list', { aiOnly: true }).total, 2);
  const found = await run('list', { query: '登录' }, { conversationId: 'thread:beta' });
  assert.equal(found.total, 2);
  assert.deepEqual(found.boards.map((b) => b.boardRef).sort(), [created.boardRef, second.boardRef].sort());
  assert.deepEqual(Object.keys(found.boards[0]).sort(), ['boardRef', 'title', 'updatedAt']);
  const { boardRef } = created;
  const initial = await run('read', { boardRef });
  assert.equal(initial.nodes.length, 1);
  const change = {
    boardRef,
    mode: 'append',
    revision: initial.revision,
    nodes: [{ id: 'b', label: '验证' }],
  };
  const next = await run('draw', change, { conversationId: 'thread:gamma' });
  assert.equal(next.boardRef, boardRef);
  assert.equal(next.revision, initial.revision + 1);
  assert.equal((await run('read', { boardRef })).nodes.length, 2);
  assert.equal((await run('read', { boardRef: second.boardRef })).nodes.length, 1);
  await assert.rejects(run('draw', change), /最新版本/);
  await assert.rejects(run('draw', { ...request, mode: 'replace' }), /画板引用/);
  await assert.rejects(run('draw', { ...request, boardRef: '' }), /无效/);
  assert.equal(invoke('list').total, 4);
  invoke('deleteBoard', { boardId: boardRef });
  await assert.rejects(run('read', { boardRef }), /找不到/);
  assert.throws(() => invoke('copyReference', { boardId: boardRef }), /找不到/);
  assert.equal((await run('list', { query: '登录' })).total, 1);
  assert.ok(fs.readdirSync(path.join(dataDirectory, 'sessions')).every((name) => name.startsWith('local_')));
});

test('AI list paginates and failed drawing leaves no new board or stuck lock', async (t) => {
  const ext = activate({ dataDirectory: directory(t) });
  const { scene } = ext.dataSources;
  const run = (name, args) => ext.durableExtension.tools.find((tool) => tool.name === name).execute(args);
  for (let n = 0; n < 25; n++) scene.invoke({}, 'createBoard', { title: '图 ' + n });
  const page = async (offset) => JSON.parse((await run('excalidraw_list', { offset })).output[0].text);
  const first = await page(0);
  assert.equal(first.nextOffset, 24);
  const last = await page(first.nextOffset);
  assert.equal(last.nextOffset, null);
  assert.equal(new Set([...first.boards, ...last.boards].map((b) => b.boardRef)).size, 25);
  const invalid = { nodes: [], edges: [{ from: 'x', to: 'y' }] };
  await assert.rejects(run('excalidraw_draw', invalid));
  const { boardRef } = first.boards[0];
  await assert.rejects(run('excalidraw_draw', { ...invalid, boardRef, revision: 0 }));
  assert.equal(scene.invoke({}, 'list').total, 25);
  assert.equal(scene.invoke({}, 'selectBoard', { boardId: boardRef }).drawing, false);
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
  await assert.rejects(read({}), /引用无效/);
  const shared = await read({ boardRef: boardId });
  assert.equal(shared.title, '主图');
  assert.equal(shared.boards, undefined);
  const request = { boardRef: boardId, mode: 'replace', nodes: [{ id: 'n', label: '开始' }], edges: [] };
  await assert.rejects(execute('excalidraw_draw', request), /版本/);
  await execute('excalidraw_draw', { ...request, revision: before.revision });
  const current = invoke('selectBoard', { boardId });
  assert.ok(current.scene.elements.length);
  assert.equal(current.versions.length, 1);
  await assert.rejects(read({}), /引用无效/);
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

test('wake control stays global with optional generation hooks and no selected conversation', (t) => {
  const url = new URL('../packages/keep-awake/extension/pi-studio.extension.json', import.meta.url);
  const { permissions, contributes } = JSON.parse(fs.readFileSync(url, 'utf8'));
  assert.deepEqual(permissions.sort(), ['agent.hooks', 'agent.tools', 'ui.commands', 'ui.data', 'ui.panels']);
  assert.deepEqual(contributes.tools.map(tool => tool.name), ['keep_awake_status']);
  const chip = contributes.panels.find((panel) => panel.slot === 'tool.widget');
  const detail = contributes.panels.find((panel) => panel.id === chip.details);
  assert.equal(detail.slot, 'session.detail');
  assert.equal(detail.view.scope, 'global');

  const engine = createKeepAwakeEngine({
    blocker: createBlocker(),
    powerMonitor: createPowerMonitor(),
    store: createMemoryStore(),
  });
  t.after(() => engine.close());
  engine.invoke('startIndefinite');
  assert.equal(engine.snapshot.active, true);
  assert.equal(engine.snapshot.endsAt, null);
  engine.invoke('stop');
  assert.equal(engine.snapshot.mode, 'off');
  engine.invoke('startDuration', { minutes: 75, pin: true });
  assert.equal(engine.snapshot.options.favoriteMinutes, 75);
  engine.invoke('startDuration', { minutes: 5 });
  assert.equal(engine.snapshot.options.lastMinutes, 5);
  assert.equal(engine.snapshot.options.favoriteMinutes, 75);
});

test('reports keep notes inside the local date range, while the board shows the latest note', (t) => {
  let clock = '2026-12-15T23:59:59';
  const store = openTaskStore(directory(t), () => new Date(clock));
  t.after(() => store.close());
  const task = store.createTask({ title: '验收', note: '准备' });
  clock = '2026-12-16T00:00:00';
  store.addNote(task.id, '开始验收');
  store.addNote(task.id, '验收通过');
  clock = '2026-12-17T00:00:00';
  store.addNote(task.id, '已发布');
  const { progressed } = store.summarizePeriod({ from: '2026-12-16', to: '2026-12-16' });
  assert.deepEqual(progressed[0].notes.map(note => note.body), ['开始验收', '验收通过']);
  assert.equal(progressed[0].latestNote, '验收通过');
  assert.equal(store.get(task.id).latestNote, '已发布');
});

test('offline empty states ship the same full-size illustrations as the catalog', () => {
  for (const name of ['task-board', 'notes-library', 'excalidraw', 'ppt-studio']) {
    const root = new URL(`../packages/${name}/`, import.meta.url);
    const art = fs.readFileSync(new URL('assets/artwork.webp', root));
    const ui = new URL('extension/ui/', root);
    const files = fs.readdirSync(ui, { recursive: true }).filter(file => /(^|[\\/])artwork(?:-[\w-]+)?\.webp$/.test(file));
    assert.equal(files.length, 1, name);
    assert.ok(fs.readFileSync(new URL(files[0], ui)).equals(art), name);
  }
});

test('board reads page visible objects with bindings and reject changes between pages', async t => {
  const ext = activate({ dataDirectory: directory(t) });
  const scene = ext.dataSources.scene;
  const { boardId: boardRef } = scene.invoke({}, 'createBoard', { title: '大型画板' });
  const elements = Array.from({ length: 210 }, (_, n) => ({
    type: 'text', id: 'a' + n, text: '节点说明' + n, x: n, y: 50, width: 12, height: 20,
  }));
  elements.push({ ...elements[0], id: 'deleted', isDeleted: true },
    { ...elements[1], id: 'shape', type: 'rectangle' },
    { ...elements[2], id: 'label', containerId: 'shape', text: '边界节点' },
    { ...elements[3], id: 'connector', type: 'arrow', startBinding: { elementId: 'shape' } },
    { ...elements[4], id: 'frame', type: 'frame', name: '分组' });
  const save = revision => scene.invoke({}, 'save', { boardId: boardRef, revision, scene: { elements } });
  save(0);
  const tool = ext.durableExtension.tools.find(item => item.name === 'excalidraw_read');
  const read = async args => JSON.parse((await tool.execute({ boardRef, ...args })).output[0].text);
  const first = await read({});
  assert.ok(first.nextOffset > 0);
  const pages = [first];
  while (pages.at(-1).nextOffset !== null) {
    assert.ok(pages.length < 10);
    pages.push(await read({ offset: pages.at(-1).nextOffset, revision: first.revision }));
  }
  assert.deepEqual(pages.flatMap(p => p.annotations.map(x => x.id)), elements.slice(0, 210).map(x => x.id));
  assert.equal(pages.flatMap(p => p.nodes)[0].label, '边界节点');
  assert.equal(pages.flatMap(p => p.edges)[0].from, 'shape');
  assert.equal(pages.flatMap(p => p.other)[0].name, '分组');
  save(1);
  await assert.rejects(read({ offset: first.nextOffset, revision: first.revision }), /版本/);
  await assert.rejects(read({ offset: -1 }), /范围/);
});

test('panel mutations refresh the control center without sending scenes, including manual saves and deletes', async t => {
  const scene = activate({ dataDirectory: directory(t) }).dataSources.scene;
  const snapshots = [];
  t.after(scene.subscribe({ viewParams: { surface: 'control-center' } }, data => snapshots.push(data.viewData)));
  const run = (method, args) => scene.invoke({}, method, args);
  const { boardId } = run('createBoard', { title: '草图' });
  assert.equal(snapshots.at(-1)?.items[0]?.id, boardId);
  run('renameBoard', { boardId, title: '处理流程' });
  assert.equal(snapshots.at(-1).items[0].title, '处理流程');
  const before = snapshots.length;
  run('save', { boardId, revision: 0, scene: { elements: [] } });
  assert.ok(snapshots.length > before);
  assert.equal(snapshots.at(-1).items[0].scene, undefined);
  run('deleteBoard', { boardId });
  assert.equal(snapshots.at(-1).items.length, 0);
});
