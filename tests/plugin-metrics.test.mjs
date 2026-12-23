import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { manageCounters, withLocalMetrics } from '../src/shared/local-metrics.mjs';
import { activate } from '../packages/task-board/extension/extension.mjs';

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'weave-counts-'));
  const plugins = [];
  t.after(() => { for (const ext of plugins) ext.cleanup(); rmSync(dir, { recursive: true, force: true }); });
  return {
    dir,
    start() {
      const ext = activate({ dataDirectory: dir });
      plugins.push(ext);
      return ext;
    },
    manage: command => manageCounters(dir, command),
    filename: join(dir, 'local-metrics.sqlite'),
  };
}

test('disabled by default, corrupt metrics cannot interrupt a board operation', async t => {
  const { start, manage, filename } = setup(t);
  assert.deepEqual(manage('status'), { enabled: false, counts: {} });
  start().dataSources['board-data'].invoke({}, 'createTask', { title: '本地' });
  assert.equal(existsSync(filename), false);
  writeFileSync(filename, 'not a database');
  assert.equal(start().dataSources['board-data'].invoke({}, 'createTask', { title: '正常' }).title, '正常');
});

test('one local counter store across windows, no user strings, disable takes effect immediately', async t => {
  const { start, manage, filename } = setup(t);
  manage('enable');
  const a = start(), b = start();
  const tool = a.durableExtension.tools.find(t => t.name === 'task_board_create');
  await tool.execute({ draft: true, tasks: [{ title: 'private_229' }, { title: 'private_230' }] });
  const data = b.dataSources['board-data'];
  const [one, two] = data.read({}).viewData.drafts;
  assert.equal(data.invoke({}, 'resolveDraft', { id: one.id, action: 'accept' }).title, 'private_229');
  data.invoke({}, 'resolveDraft', { id: two.id, action: 'dismiss' });
  assert.throws(() => data.invoke({}, 'private_231'), /private_231/);
  await assert.rejects(tool.execute({ title: '' }), /标题/);
  const counts = manage('status').counts;
  assert.deepEqual(counts, {
    'draft.proposed': 2, 'draft.accepted': 1, 'draft.dismissed': 1,
    'tool.task_board_create.ok': 1, 'tool.task_board_create.error': 1, 'panel.error': 1,
  });
  assert.ok(!readFileSync(filename).includes('private_'));
  manage('disable');
  await tool.execute({ title: 'private_232' });
  assert.deepEqual(manage('status'), { enabled: false, counts });
  assert.deepEqual(manage('clear'), { enabled: false, counts: {} });
});

test('write and undo counts skip no-ops and preserve asynchronous errors', async t => {
  const { dir, manage } = setup(t);
  manage('enable');
  const error = new Error('private');
  const wrapped = withLocalMetrics(dir, {
    durableExtension: { tools: [{ name: 'notes_library_write', execute: async unchanged => ({
      output: [{ text: JSON.stringify({ unchanged }) }],
    }) }] },
    dataSources: { notes: { async invoke(ctx, method) { if (method !== 'undoWrite') throw error; return 'saved'; } } },
  });
  await wrapped.durableExtension.tools[0].execute(true);
  await wrapped.durableExtension.tools[0].execute(false);
  assert.equal(await wrapped.dataSources.notes.invoke({}, 'undoWrite'), 'saved');
  await assert.rejects(wrapped.dataSources.notes.invoke({}, 'bad'), error);
  wrapped.cleanup();
  assert.deepEqual(manage('status').counts, {
    'tool.notes_library_write.ok': 2, 'write.saved': 1, 'write.undone': 1, 'panel.error': 1,
  });
});

test('the four offline extensions carry identical counting code', () => {
  const source = readFileSync('src/shared/local-metrics.mjs', 'utf8');
  for (const plugin of ['task-board', 'notes-library', 'keep-awake', 'excalidraw']) {
    const path = 'packages/' + plugin + '/extension/';
    assert.equal(readFileSync(path + 'local-metrics.mjs', 'utf8'), source);
    assert.match(readFileSync(path + 'extension.mjs', 'utf8'), /return withLocalMetrics\(dataDirectory,/);
  }
});
