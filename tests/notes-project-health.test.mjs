import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openNotesStore } from '../packages/notes-library/extension/notes-store.mjs';
import { generatePages } from '../packages/notes-library/extension/project-templates.mjs';
import { auditPages } from '../packages/notes-library/extension/project-health.mjs';

async function setup(t, files) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-project-audit-'));
  let store;
  t.after(async () => { store?.close(); await fs.rm(temp, { recursive: true, force: true }); });
  const root = path.join(temp, 'notes');
  await fs.mkdir(root);
  for (const [file, text] of Object.entries(files)) {
    const absolute = path.join(root, file);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, text);
  }
  store = await openNotesStore(temp);
  const { library: { id } } = await store.bind(root);
  const tree = await store.tree(id);
  return { store, id, tree, audit: (project, listing = tree) => auditPages(store, id, project, listing) };
}

test('audit resolves generated links, aliases, relative and encoded targets without reading outside the selected project', async t => {
  const project = { name: '站点', folder: '项目', home: '项目/入口/开始.md', paths: ['设计/稿 (1) #9.md', '开发/稿 (1) #9.md'] };
  const files = Object.fromEntries(generatePages(project).map(page => [page.path, page.text]));
  files[project.home] += [
    '[外部](https://example.com/other.md) [邮件](mailto:test@example.com) [跳转](#锚点)',
    '[协议](//example.com/file.md) [资源](../assets/manual.pdf) [程序](../script.js)',
    '[其他库内笔记](<../../参考/带 空格.markdown>#小节) [[参考/带 空格#小节|原文]]',
    '[[唯一名字]] ![[附件.png]] [括号](../A(2).md) [文档](../A%282%29.md "书签")',
    '`[示例](不存在.md)` 和 `[[不会创建]]`',
    '~~~js', '[[排除]]', '~~~',
    '````md', '```', '[示例](示例.md)', '````',
    '    [代码](跳过.md)',
    '[[丢失#部分|别名]] [[丢失]] [多次](../未写.md#起点) [重复](../未写.md)',
  ].join('\n');
  files['项目/A(2).md'] = '[找不到](./缺少%20空格.markdown)';
  files['参考/带 空格.markdown'] = '[[库外不扫]]';
  files['参考/唯一名字.md'] = Buffer.from([0xff, 0xff]);
  files['项目同名/另一个库.md'] = '[[无关]]';
  files['项目/assets/manual.pdf'] = '';
  files['独立目录/附件.png'] = '';
  const { audit, store, id } = await setup(t, files);
  const auditResult = await audit(project);
  assert.equal(auditResult.partial, false);
  assert.deepEqual(auditResult.issues.map(issue => issue.path), [project.home, project.home, '项目/A(2).md']);
  assert.match(auditResult.issues[0].reason, /丢失/);
  assert.match(auditResult.issues[1].reason, /未写\.md/);
  assert.match(auditResult.issues[2].reason, /缺少 空格/);
  assert.equal((await store.read(project.home, id)).text, files[project.home]);
});

test('partial listings never prove a page or directory is missing, but full scans report each at the closest useful level', async t => {
  const { audit } = await setup(t, { '记录/现有.md': '[[缺页]]' });
  const absent = { folder: '未创建', home: '未创建/入口.md' };
  const moved = { folder: '记录', home: '记录/入口.md' };
  assert.deepEqual(await audit(absent, { entries: [], partial: true }), { issues: [], partial: true });
  const folder = await audit(absent);
  assert.deepEqual(folder.issues.map(item => item.path), ['未创建']);
  assert.match(folder.issues[0].reason, /目录/);
  const home = await audit(moved);
  assert.deepEqual(home.issues.map(item => item.path), ['记录/入口.md', '记录/现有.md']);
  assert.match(home.issues[0].reason, /主页/);
});

test('same-name wiki links are ambiguous only when no local or qualified target can resolve', async t => {
  const { audit } = await setup(t, {
    '首页.md': '[[笔记]] [[甲/笔记]] [[乙/笔记#锚点]]',
    '甲/笔记.md': '[[笔记]]',
    '乙/笔记.md': '[回到首页](../首页.md)',
  });
  const result = await audit({ folder: '', home: '首页.md' });
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0].reason, /同名/);
  assert.equal(result.partial, false);
});

test('unreadable pages and byte budgets mark coverage partial, without diagnosing unscanned links', async t => {
  const large = 'x'.repeat(2 * 1024 * 1024);
  const { audit } = await setup(t, {
    '说明.md': large, 'a.md': Buffer.from([0xff, 0x00]), 'b.md': large, 'c.md': '[[超出预算]]',
  });
  assert.deepEqual(await audit({ home: '说明.md' }), { partial: true, issues: [] });
});

test('homepage is checked first and the file budget is bounded even for large projects', async t => {
  const files = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + '.md', '']));
  files['最后的主页.md'] = '[[首页缺少的说明]]';
  files['99.md'] = '[[略过]]';
  const { audit } = await setup(t, files);
  const result = await audit({ home: '最后的主页.md' });
  assert.equal(result.partial, true);
  assert.deepEqual(result.issues.map(item => item.path), ['最后的主页.md']);
});

test('repeated links and large reports stop at their respective limits', async t => {
  const { audit } = await setup(t, {
    '重复/首页.md': '[[首页]] '.repeat(4000) + '[[最后一条]]',
    '问题/首页.md': Array.from({ length: 100 }, (_, i) => '[跳转](' + i + '.md)').join('\n'),
  });
  assert.deepEqual(await audit({ folder: '重复', home: '重复/首页.md' }), { issues: [], partial: true });
  const result = await audit({ folder: '问题', home: '问题/首页.md' });
  assert.equal(result.partial, true);
  assert.equal(result.issues.length, 40);
});
