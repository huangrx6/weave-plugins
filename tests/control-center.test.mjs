import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const center = { viewParams: { surface: 'control-center' } };

async function setup(t, name, native) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-center-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const mod = await import('../packages/' + name + '/extension/extension.mjs');
  const ext = await mod.activate({ dataDirectory: root }, native);
  t.after(() => ext.cleanup?.() ?? ext.dispose?.());
  return ext.dataSources;
}

test('all official plugin views specify their global control center surface', () => {
  for (const name of ['keep-awake', 'task-board', 'notes-library', 'asset-library', 'excalidraw', 'ppt-studio']) {
    const manifest = JSON.parse(fs.readFileSync(new URL('../packages/' + name + '/extension/pi-studio.extension.json', import.meta.url)));
    const { view, slot } = manifest.contributes.panels.find(p => p.view);
    assert.equal(view.scope, 'global');
    assert.equal(view.controlCenter, name === 'keep-awake' ? 'inline' : 'app');
    assert.equal(slot, name === 'keep-awake' ? 'session.detail' : 'tool.view');
  }
});

test('the gallery projects refs, never scene content', async t => {
  const { scene } = await setup(t, 'excalidraw');
  const { boardId } = scene.invoke({}, 'createBoard', { title: '地图' });
  const row = scene.read(center).viewData.items[0];
  assert.equal(row.id, boardId);
  assert.equal(scene.invoke({}, 'selectBoard', { boardId: row.id }).title, '地图');
  assert.equal(row.scene, undefined);
});

test('presentation summaries do not move the document open in another window', async t => {
  const api = (await setup(t, 'ppt-studio'))['ppt-data'];
  const a = { webContentsId: 1 }, b = { webContentsId: 2 };
  const deck = await api.invoke(a, 'createDeck', { sample: true });
  const row = api.read(center).viewData.items[0];
  assert.equal(row.id, deck.id);
  assert.equal(row.preview, undefined);
  await api.invoke(b, 'selectDeck', { deckId: row.id });
  await api.invoke(a, 'showHome');
  assert.equal(api.read(a).viewData.activeDeck, null);
  assert.equal(api.read(b).viewData.activeDeck.id, deck.id);
});

test('note identifiers resolve inside the selected library without exposing directory paths', async t => {
  const notes = fs.mkdtempSync(path.join(os.tmpdir(), 'weave-center-library-'));
  t.after(() => fs.rmSync(notes, { recursive: true, force: true }));
  const api = (await setup(t, 'notes-library', () => ({ chooseDirectory: () => notes })))['library-data'];
  assert.deepEqual(api.read(center).viewData.items, []);
  await api.invoke({}, 'chooseDirectory');
  await api.invoke({}, 'setView', { tabs: ['notes/hello.md'], lastPath: 'notes/hello.md' });
  const [row] = api.read(center).viewData.items;
  assert.equal(row.title, 'hello.md');
  assert.equal(api.read({}).viewData.view.launchPaths[row.id], 'notes/hello.md');
  assert.ok(!JSON.stringify(row).includes('notes/'));
});
