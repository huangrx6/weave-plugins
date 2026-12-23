import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { openNotesStore } from '../packages/notes-library/extension/notes-store.mjs';
import { openSearchIndex } from '../packages/notes-library/extension/search-index.mjs';

async function fixture(t) {
  const base = await fs.mkdtemp(join(tmpdir(), 'notes-fts-'));
  const data = join(base, 'data');
  const root = join(base, 'library');
  await fs.mkdir(data);
  await fs.mkdir(root);
  const store = await openNotesStore(data);
  await store.bind(root);
  t.after(async () => {
    store.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, data, root, store };
}

test('FTS5 persists incremental stamps, reads only changed bodies and removes deleted candidates', async t => {
  const { data } = await fixture(t);
  const file = join(data, 'index.sqlite');
  let entries = ['甲.md', '乙.md'].map(path => ({ kind: 'markdown', path }));
  const list = async () => ({ entries });
  let reads = 0;
  const inspect = async (path, stamp) => {
    if (stamp === '1') return null;
    reads++;
    return { stamp: '1', text: path + (reads === 3 ? '改后' : '原文') };
  };
  const make = () => openSearchIndex(file, inspect);
  let index = make();
  t.after(() => index.close());
  const find = async query => [...(await index.find(query, list, true)).paths].sort();
  assert.deepEqual(await find('原文'), ['乙.md', '甲.md']);
  assert.equal(reads, 2);
  index.close();
  index = make();
  assert.equal((await find('文')).length, 2);
  assert.equal(reads, 2);
  entries = entries.slice(1);
  index.invalidate('乙.md');
  assert.deepEqual(await find('原文'), []);
  assert.deepEqual(await find('改后'), ['乙.md']);
  assert.equal(reads, 3);
});

test('indexed search handles Chinese, emoji, quotes, literal operators, large and invalid UTF-8 files', async t => {
  const { store, root, data } = await fixture(t);
  const text = '📝周报第一周，SQL "* OR ([a]+) 𠮷野家 Iİıi éCOLE Straße a\0b';
  await fs.writeFile(join(root, '文字.md'), text);
  await fs.writeFile(join(root, 'large.html'), 'x'.repeat(280_000) + '尾部查询');
  await fs.writeFile(join(root, 'invalid.md'), Buffer.from([255]));
  for (const query of ['报', '周报', '周报第', '📝周', '"* OR', '([a]+)', '𠮷野家', 'école', 'straße', 'a\0b']) {
    const response = await store.search(query);
    assert.deepEqual(response.matches.map(x => x.name), ['文字.md'], query);
    assert.equal(response.incomplete, true);
  }
  assert.equal((await store.search('尾部查询')).matches[0].name, 'large.html');
  assert.equal((await store.search('strasse')).matches.length, 0);
  assert.ok((await fs.readdir(data)).some(name => name.endsWith('.sqlite')));
});

test('search follows saves, external writes, rename, deletion, rebind and cancellation', async t => {
  const { store, root, base } = await fixture(t);
  await fs.writeFile(join(root, 'source.md'), '旧内容');
  assert.equal((await store.search('旧内容')).matches.length, 1);
  const { revision } = await store.read('source.md');
  await store.save({ path: 'source.md', text: '新内容', revision });
  assert.equal((await store.search('新内容')).matches.length, 1);
  assert.equal((await store.search('旧内容')).matches.length, 0);
  const eventually = async (query, expected) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const paths = (await store.search(query)).matches.map(x => x.path);
      if (JSON.stringify(paths) === JSON.stringify(expected)) return;
      await delay(50);
    }
    assert.fail('No watcher refresh for ' + query);
  };
  await fs.writeFile(join(root, 'source.md'), '外部改写');
  await eventually('外部改写', ['source.md']);
  await fs.rename(join(root, 'source.md'), join(root, 'renamed.md'));
  await eventually('外部改写', ['renamed.md']);
  await fs.unlink(join(root, 'renamed.md'));
  await eventually('renamed', []);
  await store.save({ path: 'private.md', text: '不跨库', revision: null });
  assert.equal((await store.search('不跨库')).matches.length, 1);
  const other = join(base, 'other');
  await fs.mkdir(other);
  await store.bind(other);
  assert.equal((await store.search('不跨库')).matches.length, 0);
  await assert.rejects(store.search('周报', { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('a corrupt disposable index falls back to file search', async t => {
  const { store, root, data } = await fixture(t);
  const file = join(data, 'search-v1-' + store.state().library.id + '.sqlite');
  await fs.writeFile(file, 'corrupt db');
  await fs.writeFile(join(root, 'note.md'), '仍能查到');
  assert.equal((await store.search('能查到')).matches.length, 1);
});
