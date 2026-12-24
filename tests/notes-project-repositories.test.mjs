import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  diffRepository, inspectRepository, planAgents, revealSource, writeAgents,
} from '../packages/notes-library/extension/project-repositories.mjs';

const project = { name: '工具箱', folder: '产品/工具箱', home: '产品/工具箱/从这里开始.md', goal: '按标签检索文档' };

async function repository(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'weave-notes-project-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const root = await fs.realpath(dir);
  async function put(relative, data = '') {
    const file = path.join(root, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    return file;
  }
  return { root, put, agents: path.join(root, 'AGENTS.md') };
}

test('An empty project has no invented stack or commands and its new AGENTS.md does not trigger drift', async t => {
  const { root, agents } = await repository(t);
  const start = await inspectRepository(root);
  assert.deepEqual(start.entries, []);
  assert.deepEqual(start.stack, []);
  assert.deepEqual(start.commands, []);
  assert.equal(start.partial, false);
  const plan = await planAgents(root, project, start);
  assert.equal(plan.before, null);
  assert.deepEqual(await fs.readdir(root), []);
  assert.ok(plan.preview.includes(project.home));
  assert.ok(plan.preview.includes(project.goal));
  assert.ok(!plan.after.includes(root));
  await writeAgents(root, plan);
  assert.equal(await fs.readFile(agents, 'utf8'), plan.after);
  const end = await inspectRepository(root);
  assert.equal(end.revision, start.revision);
  const again = await planAgents(root, project, end);
  assert.equal(again.before, again.after);
  await writeAgents(root, again);
  assert.deepEqual(await fs.readdir(root), ['AGENTS.md']);
});

test('AGENTS makes document maintenance part of delivery and keeps repeated build files out of the rules', async t => {
  const { root, put } = await repository(t);
  for (let i = 0; i < 10; i++) await put('module-' + i + '/pom.xml');
  const scan = await inspectRepository(root);
  const report = project.folder + '/自动/索引.md';
  const { preview, after } = await planAgents(root, { ...project, report }, scan);
  assert.ok(after.includes(preview));
  assert.ok(preview.indexOf('每次变更') < preview.indexOf('pom.xml'));
  assert.equal(preview.match(/pom\.xml/g).length, 1);
  assert.match(preview, /需求调整、缺陷修复、性能优化、重构/);
  assert.match(preview, /更新已有文档[\s\S]*新增专题文档[\s\S]*相对链接[\s\S]*链接回主页/);
  for (const word of ['回归用例', '前后指标', '兼容性', '回滚', '未执行', '无需改文档', '阻塞原因', report]) {
    assert.ok(preview.includes(word), word);
  }
  assert.ok(!preview.includes(root));
});

test('A mixed repository exposes relative paths and declared script names, without evaluating project code', async t => {
  const { root, put } = await repository(t);
  await put('package.json', JSON.stringify({
    scripts: { test: 'touch NEVER_RUN', 'test; echo SHOULD_NOT_APPEAR': 'node foo.js', dev: 1 },
    dependencies: { react: 'latest' },
  }));
  await put('pnpm-lock.yaml');
  await put('web/src/main.tsx');
  await put('web/package.json', JSON.stringify({ dependencies: { vue: '*' }, scripts: { build: 'tsc' } }));
  await put('lib/go.mod');
  await put('pyproject.toml');
  await put('tests/test_guide.py');
  await put('README.md', 'do not return source content');
  for (const ignored of ['.env.local', 'vendor/x.rs', 'dist/bundle.js', 'credentials.json', '.git/config.json',
    'node_modules/a/package.json', 'config/private-key.json', 'secret.yml', 'tokens/dev.ts', 'foo.pem']) await put(ignored);
  const state = await inspectRepository(root);
  assert.deepEqual(state.commands, ['pnpm run test', 'python -m pytest']);
  for (const tag of ['Go', 'Node.js', 'Python', 'React', 'TypeScript', 'Vue', 'pnpm']) assert.ok(state.stack.includes(tag));
  assert.equal(state.partial, false);
  assert.ok(state.entries.includes('web/src/main.tsx'));
  assert.equal(Object.keys(state.files).length, 8);
  assert.doesNotMatch(JSON.stringify(state), /NEVER_RUN|SHOULD_NOT_APPEAR|source content/);
  assert.ok(!JSON.stringify(state).includes(root));
  assert.ok(!(await fs.readdir(root)).includes('NEVER_RUN'));
  assert.equal((await inspectRepository(root)).revision, state.revision);

  await put('web/src/main.tsx', 'export default 1');
  await fs.unlink(path.join(root, 'pnpm-lock.yaml'));
  await put('src/lib.rs');
  const changed = await inspectRepository(root);
  assert.notEqual(changed.revision, state.revision);
  assert.deepEqual(diffRepository(state, changed), ['pnpm-lock.yaml', 'src/lib.rs', 'web/src/main.tsx']);
});

test('Partial scans reject invalid or oversized manifests and avoid reporting unseen files as removed', async t => {
  const { root, put } = await repository(t);
  const first = await put('first.md');
  const original = await inspectRepository(root);
  await fs.unlink(first);
  await put('package.json', '{not JSON}');
  await put('app/package.json', ' '.repeat(260 * 1024));
  await put('sub/'.repeat(16) + 'deep.js');
  const next = await inspectRepository(root);
  assert.equal(next.partial, true);
  assert.deepEqual(next.commands, []);
  assert.deepEqual(diffRepository(original, next), ['app/package.json', 'package.json']);
});

test('Existing rules and CRLF are preserved, a changed manual paragraph is never replaced', async t => {
  const { root, put, agents } = await repository(t);
  const original = '\uFEFF# 已有约定\r\n\r\n保留人工规则\r\n';
  await put('AGENTS.md', original);
  const scan = await inspectRepository(root);
  const addition = await planAgents(root, project, scan);
  assert.ok(addition.after.startsWith(original));
  assert.doesNotMatch(addition.after, /(?<!\r)\n/);
  await writeAgents(root, addition);
  const suffix = '\r\n## 后续规则\r\n其他手动内容。\r\n';
  await fs.appendFile(agents, suffix);
  const updated = await planAgents(root, { ...project, home: '文档/新主页.md' }, scan);
  assert.ok(updated.after.endsWith(suffix));
  assert.ok(updated.after.startsWith(original));
  assert.ok(updated.after.includes('文档/新主页.md'));
  assert.ok(!updated.after.includes(project.home));
  assert.equal(updated.after.match(/<!-- weave:project /g).length, 1);
  await writeAgents(root, updated);

  const manual = updated.after.replace('新主页.md', '自己改的路径.md');
  await put('AGENTS.md', manual);
  const protectedPlan = await planAgents(root, project, scan);
  assert.ok(protectedPlan.warning);
  assert.equal(protectedPlan.after, manual);
  assert.ok(protectedPlan.preview.includes(project.home));
  await writeAgents(root, protectedPlan);
  assert.equal(await fs.readFile(agents, 'utf8'), manual);
});

test('Stale, modified and concurrent write plans cannot overwrite the current file', async t => {
  const { root, put, agents } = await repository(t);
  const scan = await inspectRepository(root);
  const initial = await planAgents(root, project, scan);
  await assert.rejects(writeAgents(root, { ...initial, after: 'unreviewed' }), /重新预览/);
  await put('AGENTS.md', 'already created');
  await assert.rejects(writeAgents(root, initial), /重新预览/);
  const plans = await Promise.all(['a', 'b'].map(name => planAgents(root, { ...project, name }, scan)));
  const results = await Promise.allSettled(plans.map(plan => writeAgents(root, plan)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(await fs.readFile(agents, 'utf8'), plans[results.findIndex(r => r.status === 'fulfilled')].after);
  assert.deepEqual(await fs.readdir(root), ['AGENTS.md']);
});

test('Only currently listed source files can be revealed, with no absolute paths in returned values or errors', async t => {
  const { root, put } = await repository(t);
  const entry = await put('src/main.ts');
  await put('src/credentials.json');
  for (let i = 0; i < 30; ++i) await put('docs/' + i + '.md');
  const { entries } = await inspectRepository(root);
  assert.equal(entries.length, 24);
  let calls = 0;
  assert.equal(await revealSource(root, 'src/main.ts', file => {
    assert.equal(file, entry);
    calls++;
    return file;
  }), undefined);
  const excluded = Array.from({ length: 30 }, (_, index) => 'docs/' + index + '.md').find(file => !entries.includes(file));
  for (const relative of [entry, excluded, 'src/credentials.json', 'src/../src/main.ts', '../README.md']) {
    await assert.rejects(revealSource(root, relative, () => calls++), error => !error.message.includes(root));
  }
  await fs.unlink(entry);
  await assert.rejects(revealSource(root, 'src/main.ts', () => calls++));
  assert.equal(calls, 1);
  await assert.rejects(inspectRepository(entry), error => !error.message.includes(root));
});

test('Root, file and intermediate symlinks are not followed', { skip: process.platform === 'win32' }, async t => {
  const { root, put, agents } = await repository(t);
  const outside = await repository(t);
  const other = await outside.put('entry.js', 'external');
  const local = await put('src/main.ts');
  await fs.symlink(other, agents);
  await fs.symlink(other, path.join(root, 'entry.js'));
  await fs.symlink(outside.root, path.join(root, 'lib'));
  await fs.link(other, path.join(root, 'hardlink.js'));
  const scan = await inspectRepository(root);
  assert.deepEqual(scan.entries, ['src/main.ts']);
  await assert.rejects(planAgents(root, project, scan));
  await assert.rejects(inspectRepository(path.join(root, 'lib')));
  await assert.rejects(revealSource(root, 'lib/entry.js', assert.fail));
  await fs.unlink(agents);
  const plan = await planAgents(root, project, scan);
  await fs.symlink(other, agents);
  await assert.rejects(writeAgents(root, plan));
  assert.equal(await fs.readFile(other, 'utf8'), 'external');
  assert.equal(await fs.readFile(local, 'utf8'), '');
});

test('Invalid text and paths stop unsafe updates and the generated block omits local paths', async t => {
  const { root, put } = await repository(t);
  const scan = await inspectRepository(root);
  const plan = await planAgents(root, { ...project, goal: '部署在 ' + root }, scan);
  assert.ok(!plan.after.includes(root));
  for (const home of [root, '../outside.md', 'C:\\private\\home.md', '~/personal.md']) {
    await assert.rejects(planAgents(root, { ...project, home }, scan));
  }
  await put('AGENTS.md', Buffer.from([0xff, 0]));
  await assert.rejects(planAgents(root, project, scan));
});
