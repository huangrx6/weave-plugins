import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NotesError, openNotesStore } from '../packages/notes-library/extension/notes-store.mjs';
import { builtinTemplates, extractPaths, generatePages, normalizePaths, suggestPaths } from '../packages/notes-library/extension/project-templates.mjs';

test('template choices stay editable and recommendations use only detected signals', () => {
  const templates = builtinTemplates();
  const light = templates.find(item => item.id === 'light');
  assert.deepEqual(suggestPaths([]), light.paths);
  assert.deepEqual(suggestPaths([{ stack: [], entries: ['README.md'] }]), light.paths);
  assert.deepEqual(templates.find(item => item.id === 'blank').paths, []);
  light.paths.length = 0;
  assert.ok(suggestPaths([]).length);
  const backend = { stack: ['Go'], entries: ['api/openapi.yml', '.github/workflows/check.yml'] };
  const paths = suggestPaths([backend]);
  assert.ok(paths.some(name => name.includes('接口')));
  assert.ok(paths.some(name => name.includes('部署')));
  assert.ok(!paths.some(name => /界面|协作/.test(name)));
  const both = suggestPaths([backend, { stack: ['Vue'], entries: [] }]);
  assert.ok(both.some(name => name.includes('界面')));
  assert.ok(both.some(name => name.includes('协作')));
  assert.deepEqual(normalizePaths(both), both);
});

test('recommendations use the scanned inventory even when the first 24 shortcuts are build files', () => {
  const entries = Array.from({ length: 24 }, (_, i) => 'module-' + i + '/pom.xml');
  const other = ['orders/src/OrderController.java', 'db/migrations/v3.sql', 'ui/views/New.tsx', 'orders/tests/OrderTest.java'];
  const repo = { name: 'shop', stack: ['Maven'], entries, files: Object.fromEntries([...entries, ...other].map(file => [file, 'private-stamp'])) };
  const paths = suggestPaths([repo]);
  const pages = generatePages({ name: '商店', home: '文档/入口.md', paths }, [repo]);
  const find = word => pages.find(page => page.path.includes(word)).text;
  assert.match(find('入口'), /架构与边界[\s\S]*决策记录[\s\S]*维护约定/);
  assert.match(find('接口'), /OrderController\.java/);
  assert.match(find('数据'), /db\/migrations\/v3\.sql/);
  assert.match(find('界面'), /ui\/views\/New.tsx/);
  assert.match(find('验证'), /OrderTest\.java[\s\S]*性能优化/);
  assert.doesNotMatch(JSON.stringify(pages), /private-stamp/);
});

test('extraction selects only relative Markdown names, excluding the custom home and sibling folders', () => {
  const entry = path => ({ path, kind: 'markdown', get text() { throw new Error('template read the body'); } });
  const entries = [
    entry('资料/开始/总览.MD'), entry('资料/工程/目录.markdown'), entry('资料/工作.md'), entry('资料/工作.MD'),
    entry('资料/.private/a.md'), entry('资料/../越界.md'), entry('资料库/备忘.md'),
    { path: '资料/网页.html', kind: 'html' }, { path: '资料/文件夹.md', kind: 'folder' },
  ];
  assert.deepEqual(extractPaths(entries, '资料', '资料/开始/总览.MD'), ['工程/目录.markdown', '工作.md']);
  assert.deepEqual(extractPaths(entries, '', '资料/工作.md'), ['资料/开始/总览.MD', '资料/工程/目录.markdown', '资料库/备忘.md']);
  assert.equal(extractPaths(Array.from({ length: 42 }, (_, i) => entry(i + '.md'))).length, 30);
});

test('selectors reject traversal, conflicting names and unsafe combined paths before writing anything', () => {
  assert.deepEqual(normalizePaths(['café.md', 'cafe\u0301.md', 'CAFÉ.md']), ['café.md']);
  for (const name of ['/abs.md', 'x//y.md', '../x.md', 'x/./a.md', 'D:\\x.md', 'a\\b.md', '.git/a.md', 'node_modules/x.md', 'A.html', 'nul.md', 'a\n.md', null]) {
    assert.throws(() => normalizePaths([name]), NotesError);
  }
  assert.throws(() => normalizePaths(['a.md', 'A.md/主题.md']), NotesError);
  assert.throws(() => normalizePaths(Array.from({ length: 31 }, (_, i) => i + '.md')), NotesError);
  const project = { name: '站点', folder: '资料', home: '资料/索引.md' };
  assert.throws(() => generatePages({ ...project, home: '资料库/索引.md' }), NotesError);
  assert.throws(() => generatePages({ ...project, paths: ['索引.md/文档.md'] }), NotesError);
  assert.throws(() => generatePages({ ...project, paths: ['a/'.repeat(23) + '主题.md'] }), NotesError);
});

test('a new project can have just the home without repositories or inferred commands', () => {
  const project = { name: '小记', home: '索引.md' };
  const pages = generatePages(project);
  assert.deepEqual(pages.map(page => page.path), ['索引.md']);
  assert.doesNotMatch(pages[0].text, /关联仓库|按主题查阅|npm|git/);
  assert.deepEqual(generatePages({ ...project, paths: ['索引.MD'] }), pages);
});

test('managed index gets its own link but no editable page or slot in a 30-topic template', () => {
  const project = { name: '站点', folder: '文档', home: '文档/入口.md', report: '文档/自动/来源 1.md',
    paths: Array.from({ length: 30 }, (_, i) => i + '.md') };
  const pages = generatePages(project);
  assert.equal(pages.length, 31);
  assert.ok(!pages.some(page => page.path === project.report));
  assert.ok(pages[0].text.includes('[仓库索引](自动/来源%201.md)'));
  for (const report of ['其他/来源.md', '文档/0.MD', '文档/0.md/下级.md', '文档/入口.md', '文档/../来源.md']) {
    assert.throws(() => generatePages({ ...project, report }), NotesError);
  }
});

test('generated topics distinguish evidence from unverified instructions and keep custom subjects', () => {
  const repos = [
    { name: 'web', stack: ['React'], entries: ['src/Home.tsx'], commands: ['pnpm test'], partial: true },
    { name: 'server', stack: ['Go'], entries: ['api/openapi.yml'], commands: ['go test ./...'], partial: false },
  ];
  const project = { name: '地图', home: '开场.md', goal: '让第一次出门的用户找到车站', paths: [...suggestPaths(repos), '现场走访/东站.md'] };
  const pages = generatePages(project, repos);
  assert.deepEqual(generatePages(project, repos), pages);
  assert.match(pages[0].text, /web.*React.*部分/);
  assert.match(pages[0].text, /server.*Go/);
  const find = word => pages.find(page => page.path.includes(word)).text;
  assert.match(find('验证'), /未运行[\s\S]*web.*pnpm test[\s\S]*server.*go test/);
  assert.match(find('界面'), /src\/Home\.tsx/);
  assert.doesNotMatch(find('界面'), /openapi/);
  assert.match(find('接口'), /api\/openapi\.yml/);
  assert.match(find('东站'), /# 东站[\s\S]*「东站」/);
  assert.doesNotMatch(find('东站'), /找到车站/);
  assert.match(pages[0].text, /找到车站/);
});

test('real notes store resolves both directions for a nested home and duplicate titles', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-project-pages-'));
  let store;
  t.after(async () => { store?.close(); await fs.rm(temp, { recursive: true, force: true }); });
  const folder = '档案/站点';
  const home = folder + '/阅读 (1)/索引 #1.md';
  const paths = ['前端/FAQ (A) % #1.md', '后端/FAQ (A) % #1.md', '参考 [A].markdown'];
  const pages = generatePages({ name: '产品 [A]', folder, home, paths, goal: '文本\n<script> **标题**' });
  assert.doesNotMatch(pages[0].text, /<script>|\*\*标题\*\*/);
  const root = path.join(temp, 'root');
  await fs.mkdir(root);
  store = await openNotesStore(temp);
  const { library: { id: library } } = await store.bind(root);
  for (const page of pages) {
    await fs.mkdir(path.dirname(path.join(root, page.path)), { recursive: true });
    assert.equal((await store.save({ ...page, library, revision: null })).status, 'saved');
  }
  const links = await store.backlinks(home, { library });
  assert.deepEqual(links.map(item => item.path).sort(), paths.map(file => folder + '/' + file).sort());
  for (const link of links) {
    assert.deepEqual((await store.backlinks(link.path, { library })).map(item => item.path), [home]);
  }
});
