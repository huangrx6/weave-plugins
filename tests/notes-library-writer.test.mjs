import test from 'node:test';
import assert from 'node:assert/strict';
import { createNoteWriter } from '../src/notes-library-ui/noteWriter.ts';

function setup() {
  const original = { text: '初始内容', path: '项目.md', revision: 'v1' };
  let draft = { note: original, text: '第一次修改' };
  const writes = [], clears = [], errors = [], events = [];
  const writer = createNoteWriter({
    current: () => draft,
    update: value => { draft = value; },
    write({ text }, revision) {
      const { resolve, reject, promise } = Promise.withResolvers();
      writes.push({ text, revision, resolve, reject });
      return promise;
    },
    clear: path => clears.push(path),
    report: error => errors.push(error.message),
    setSaving: state => events.push(state),
  });
  return {
    writer, writes, clears, errors, events, original,
    current: () => draft,
    type: text => { draft = { ...draft, text }; },
    finish(i) {
      const { resolve, text } = writes[i];
      resolve({ status: 'saved', note: { ...original, text, revision: 'v' + (i + 2) } });
    },
  };
}

test('tab changes wait for edits during a save, share writes and respect the last destination', async () => {
  const { writer, writes, clears, events, type, finish, current } = setup();
  const first = writer.save();
  type('第二次修改');
  assert.equal(writer.save(), first);
  const visited = [];
  writer.leave(() => visited.push('B'));
  type('最终内容');
  writer.leave(() => visited.push('C'));
  assert.equal(writes.length, 1);
  finish(0);
  await Promise.resolve();
  assert.equal(writes[1].text, '最终内容');
  assert.equal(writes[1].revision, 'v2');
  assert.deepEqual(clears, []);
  assert.deepEqual(visited, []);
  finish(1);
  assert.equal(await first, true);
  assert.deepEqual(visited, ['C']);
  assert.deepEqual(clears, ['项目.md']);
  assert.deepEqual(events, [true, false]);
  assert.equal(current().note.revision, 'v3');
  assert.equal(writer.saving, false);
});

test('undo during save writes the original text against the new revision, and returning cancels pending navigation', async () => {
  const { writer, writes, type, finish, original } = setup();
  writer.leave(() => assert.fail('stale navigation'));
  const saved = writer.save();
  type(original.text);
  writer.cancelNavigation();
  finish(0);
  await Promise.resolve();
  assert.equal(writes[1].text, original.text);
  assert.equal(writes[1].revision, 'v2');
  finish(1);
  assert.equal(await saved, true);
});

test('failed and conflicting writes keep the latest edit and its recovery copy until explicit resolution', async () => {
  const { writer, writes, clears, errors, type, finish, original, current } = setup();
  const failed = writer.save();
  writer.leave(() => assert.fail('left after failure'));
  writes[0].reject(new Error('磁盘不可写'));
  assert.equal(await failed, false);
  assert.deepEqual(errors, ['磁盘不可写']);
  const retry = writer.save();
  writer.leave(() => assert.fail('left during conflict'));
  type('最后输入');
  const external = { ...original, text: '外部修改', revision: 'v8' };
  writes[1].resolve({ status: 'conflict', current: external });
  assert.equal(await retry, false);
  assert.equal(current().external, external);
  assert.equal(current().text, '最后输入');
  assert.equal(await writer.save(), false);
  assert.deepEqual(clears, []);
  const keep = writer.save(external.revision);
  assert.equal(writes[2].revision, 'v8');
  finish(2);
  assert.equal(await keep, true);
  assert.deepEqual(clears, ['项目.md']);
});

test('a changed disk readback cannot silently replace edits or trigger another write', async () => {
  const { writer, writes, current, clears, original } = setup();
  const saving = writer.save();
  const replaced = { ...original, revision: 'v3', text: '不同的文件内容' };
  writes[0].resolve({ status: 'saved', note: replaced });
  assert.equal(await saving, false);
  assert.equal(current().external, replaced);
  assert.equal(current().text, '第一次修改');
  assert.deepEqual(clears, []);
});
