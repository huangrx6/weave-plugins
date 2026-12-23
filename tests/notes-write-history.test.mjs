import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate } from '../packages/notes-library/extension/extension.mjs';
import { openNotesStore } from '../packages/notes-library/extension/notes-store.mjs';
import { changedRegion, reviewWrite } from '../packages/notes-library/extension/write-history.mjs';

async function setup(t) {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'notes-history-'));
  const root = join(dataDirectory, 'library');
  const trash = join(dataDirectory, 'trash');
  await mkdir(root);
  const store = await openNotesStore(dataDirectory);
  const { library } = await store.bind(root);
  store.close();
  const native = { reviewWrite: () => true, trashItem: path => rename(path, trash) };
  let ext = await activate({ dataDirectory }, () => native);
  t.after(async () => { ext.cleanup(); await rm(dataDirectory, { force: true, recursive: true }); });
  const invoke = (method, args = {}) => ext.dataSources['library-data'].invoke({}, method, { library: library.id, ...args });
  const write = async (text, revision = null, options) => {
    const tool = ext.durableExtension.tools.find(t => t.name === 'notes_library_write');
    const result = await tool.execute({ path: 'A.md', text, revision }, {}, options);
    return JSON.parse(result.output[0].text);
  };
  return { native, write, invoke, file: join(root, 'A.md'), trash, root, dataDirectory,
    restart: async () => { ext.cleanup(); ext = await activate({ dataDirectory }, () => native); } };
}

test('review shows changed lines as literal text and supports paging with default cancel', async () => {
  assert.deepEqual(changedRegion('a\nb\nc', 'a\n<n>\nc'), { line: 2, removed: 'b\n', added: '<n>\n' });
  assert.deepEqual(changedRegion('abc', 'abc\n'), { line: 1, removed: 'abc', added: 'abc\n' });
  const seen = [];
  const result = await reviewWrite(async options => {
    seen.push(options);
    return { response: seen.length < 3 ? 2 : 1 };
  }, { path: 'A.md', before: null, after: 'a'.repeat(480) + '<literal>' });
  assert.equal(result, false);
  assert.equal(seen[0].defaultId, 1);
  assert.match(seen[1].detail, /<literal>/);
  assert.equal(seen[2].detail, seen[0].detail);
});

test('cancel, aborted review, unload and concurrent edits leave the file and history untouched', async t => {
  const { native, write, invoke, file, restart } = await setup(t);
  native.reviewWrite = change => {
    assert.deepEqual(change, { path: 'A.md', before: null, after: 'new' });
    return false;
  };
  await assert.rejects(write('new'), /取消/);
  const abort = new AbortController();
  native.reviewWrite = () => { abort.abort(); return true; };
  await assert.rejects(write('new', null, { abortSignal: abort.signal }));
  native.reviewWrite = async () => { await restart(); return true; };
  await assert.rejects(write('new'), /关闭/);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  native.reviewWrite = async () => { await writeFile(file, 'manual'); return true; };
  await assert.rejects(write('new'), /变化/);
  assert.equal(await readFile(file, 'utf8'), 'manual');
  assert.deepEqual(await invoke('writeActivity'), []);
});

test('AI edits survive restart, expose only metadata, and undo in order without overwriting drafts', async t => {
  const { native, write, invoke, file, trash, restart } = await setup(t);
  const first = await write('原文');
  const second = await write('修改', first.revision);
  native.reviewWrite = () => assert.fail('unnecessary review');
  assert.equal((await write('修改', second.revision)).unchanged, true);
  await assert.rejects(write('过期', first.revision), /变化/);
  await restart();
  const items = await invoke('writeActivity');
  assert.deepEqual(items.map(item => item.isNew), [false, true]);
  assert.doesNotMatch(JSON.stringify(items), /原文|修改/);
  const undo = index => invoke('undoWrite', { id: items[index].id });
  await assert.rejects(undo(1), /修改/);
  await invoke('writeDraft', { path: 'A.md', text: 'draft', revision: second.revision });
  await assert.rejects(undo(0), /草稿/);
  await invoke('writeDraft', { path: 'A.md', text: null });
  assert.equal((await undo(0)).trashed, false);
  assert.equal(await readFile(file, 'utf8'), '原文');
  await assert.rejects(undo(0), /撤销/);
  assert.equal((await undo(1)).trashed, true);
  assert.equal(await readFile(trash, 'utf8'), '原文');
  assert.ok((await invoke('writeActivity')).every(item => item.status === 'undone'));
});

test('a switched library never receives the previous library’s history or undo', async t => {
  const { native, write, invoke, dataDirectory } = await setup(t);
  await write('first');
  const [{ id }] = await invoke('writeActivity');
  const next = join(dataDirectory, 'other');
  await mkdir(next);
  await writeFile(join(next, 'A.md'), 'first');
  native.chooseDirectory = () => next;
  const { library } = await invoke('chooseDirectory');
  assert.deepEqual(await invoke('writeActivity', { library: library.id }), []);
  await assert.rejects(invoke('undoWrite', { library: library.id, id }), /不可用/);
  assert.equal(await readFile(join(next, 'A.md'), 'utf8'), 'first');
});
