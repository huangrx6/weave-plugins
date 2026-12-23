// Exercise real storage and Unicode substring matching, never the configured user library.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNotesStore } from '../packages/notes-library/extension/notes-store.mjs';

const temp = await mkdtemp(join(tmpdir(), 'weave-notes-benchmark-'));
let store;
try {
  const root = join(temp, 'notes');
  const data = join(temp, 'data');
  await mkdir(data);
  const pad = n => String(n).padStart(2, '0');
  const body = '团队每周核对交付计划、未完成事项和下一步安排。\n'.repeat(15);
  for (let dir = 0; dir < 100; dir++) {
    const folder = join(root, '01 Projects', pad(dir));
    await mkdir(folder, { recursive: true });
    await Promise.all(Array.from({ length: 100 }, (_, i) =>
      writeFile(join(folder, pad(i) + '.md'), body + '检索编号' + pad(dir) + pad(i))));
  }
  store = await openNotesStore(data);
  await store.bind(root);
  const start = performance.now();
  const listing = await store.tree();
  const count = listing.entries.filter(item => item.kind === 'markdown').length;
  console.log({ documents: count, partial: listing.partial, treeMs: Math.round(performance.now() - start) });
  const cold = performance.now();
  const initial = await store.search('检索编号9999');
  assert.equal(initial.matches[0]?.path, '01 Projects/99/99.md');
  console.log({ firstQueryMs: Math.round(performance.now() - cold) });
  const samples = [];
  for (let i = 0; i < 20; i++) {
    const id = 99 - i;
    const before = performance.now();
    const result = await store.search('检索编号' + pad(id) + pad(id));
    samples.push(performance.now() - before);
    assert.deepEqual(result.matches.map(item => item.path), [`01 Projects/${pad(id)}/${pad(id)}.md`]);
    assert.equal(result.incomplete, false);
    assert.equal(result.nextOffset, null);
  }
  assert.equal(count, 10_000);
  samples.sort((a, b) => a - b);
  const percentile = fraction => Math.round(samples[Math.ceil(samples.length * fraction) - 1]);
  console.log({ queries: samples.length, p50Ms: percentile(0.50), p95Ms: percentile(0.95) });
} finally {
  store?.close();
  await rm(temp, { recursive: true, force: true });
}
