import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { activate } from '../packages/notes-library/extension/extension.mjs';

async function setup(t) {
  const temp = await fs.realpath(await fs.mkdtemp(join(os.tmpdir(), 'notes-projects-')));
  const dataDirectory = join(temp, 'data'), libraryRoot = join(temp, 'vault'), repo = join(temp, 'client');
  let ext, library;
  t.after(async () => {
    ext?.cleanup();
    await fs.rm(temp, { force: true, recursive: true });
  });
  for (const dir of [libraryRoot, repo, dataDirectory]) await fs.mkdir(dir);
  await fs.writeFile(join(repo, 'package.json'), JSON.stringify({
    scripts: { test: 'never run this script' }, dependencies: { react: 'latest' },
  }));
  const approvals = [], revealed = [];
  const native = {
    chooseDirectory: () => libraryRoot,
    reviewProjects: roots => { approvals.push(roots); return true; },
    showItemInFolder: file => revealed.push(file),
  };
  async function restart() {
    ext?.cleanup();
    ext = await activate({ dataDirectory }, () => native);
  }
  await restart();
  function invoke(method, params = {}, context = {}) {
    return ext.dataSources['library-data'].invoke(context, method, { library, ...params });
  }
  async function tool(name, params = {}) {
    const target = ext.durableExtension.tools.find(item => item.name === 'notes_library_' + name);
    const result = await target.execute(params, {});
    return JSON.parse(result.output[0].text);
  }
  library = (await invoke('chooseDirectory')).library.id;
  native.chooseDirectory = () => repo;
  const selected = await invoke('projectChoose');
  const form = {
    name: '手册', goal: '记录渠道隔离方案', folder: '随记/手册', home: '先看这里.md', paths: ['研发/验证.md', '决策.md'],
    repos: [selected.id], agents: [], mode: 'manual',
  };
  const preview = options => invoke('projectPreview', { ...form, ...options });
  const apply = ({ token }) => invoke('projectApply', { token });
  return { temp, repo, libraryRoot, invoke, tool, native, approvals, revealed, selected, form, preview, apply, restart };
}

test('Preview and apply a custom project, retain existing notes, and search the selected folder through real tools', async t => {
  const { temp, libraryRoot, repo, invoke, preview, apply, approvals, selected, revealed, tool, form, restart } = await setup(t);
  const folder = join(libraryRoot, form.folder);
  await fs.mkdir(folder, { recursive: true });
  await fs.mkdir(folder + '备份');
  await fs.writeFile(join(folder + '备份', '旧稿.md'), '记录渠道隔离方案');
  await fs.writeFile(join(folder, '决策.md'), '自定义正文');
  const rules = join(repo, 'AGENTS.md');
  await fs.writeFile(rules, '# 只保留在本地的已有约定\n');
  assert.ok(selected.stack.includes('React'));
  assert.ok((await invoke('projectSuggest', { repos: form.repos })).some(file => file.includes('界面')));
  const proposal = await preview({ agents: form.repos });
  assert.equal(approvals.length, 0);
  assert.equal(proposal.rows.find(row => row.path.endsWith('/决策.md')).action, '保留原文');
  assert.deepEqual(await fs.readdir(folder), ['决策.md']);
  assert.equal(await fs.readFile(rules, 'utf8'), '# 只保留在本地的已有约定\n');
  const project = await apply(proposal);
  assert.deepEqual(approvals, [[repo]]);
  assert.equal(project.home, form.folder + '/' + form.home);
  assert.equal(await fs.readFile(join(folder, '决策.md'), 'utf8'), '自定义正文');
  const merged = await fs.readFile(rules, 'utf8');
  assert.ok(merged.startsWith('# 只保留在本地的已有约定\n'));
  assert.ok(merged.includes(project.home));
  assert.ok((await fs.readFile(join(folder, '研发/验证.md'), 'utf8')).includes('npm run test'));
  await assert.rejects(apply(proposal));
  await restart();
  const { projects } = await invoke('projectList');
  assert.equal(projects[0].home, project.home);
  const catalog = await tool('projects');
  assert.equal(catalog[0].id, project.id);
  const detail = await tool('projects', { id: project.id });
  assert.deepEqual(detail.repos[0].entries, ['package.json']);
  assert.ok((await tool('read', { path: detail.home })).text.includes('研发/验证.md'));
  const query = '渠道隔离';
  const scoped = await tool('search', { folder: project.folder, query });
  assert.deepEqual(scoped.matches.map(row => row.path), [project.home]);
  assert.equal((await tool('search', { query })).matches.length, 2);
  await assert.rejects(tool('search', { folder: '../client', query }));
  const publicData = JSON.stringify({ selected, proposal, projects, detail, scoped });
  assert.ok(!publicData.includes(temp));
  assert.doesNotMatch(publicData, /只保留在本地的已有约定|never run this script/);
  const target = { id: project.id, repo: selected.id };
  await invoke('projectReveal', { ...target, file: 'package.json' });
  await assert.rejects(invoke('projectReveal', { ...target, file: '../AGENTS.md' }));
  assert.deepEqual(revealed, [join(repo, 'package.json')]);
});

test('Revisiting project settings offers updated documentation rules while preserving manual edits', async t => {
  const { repo, approvals, preview, apply, form } = await setup(t);
  const agents = form.repos;
  const rules = join(repo, 'AGENTS.md');
  const project = await apply(await preview({ agents }));
  const options = { agents, id: project.id, version: project.version, goal: '优化响应时间' };
  const update = await preview(options);
  assert.equal(update.rows.find(row => row.kind === 'agents').action, '仅更新托管段');
  const edited = (await fs.readFile(rules, 'utf8')).replace('## 项目知识库', '## 团队自定规则');
  await fs.writeFile(rules, edited);
  const conflict = await preview(options);
  const suggestion = conflict.rows.find(row => row.kind === 'agents');
  assert.equal(suggestion.action, '保留原文');
  assert.match(suggestion.warning, /手动合并/);
  assert.match(suggestion.text, /优化响应时间[\s\S]*更新已有文档[\s\S]*新增专题文档/);
  assert.doesNotMatch(suggestion.text, /团队自定规则/);
  await apply(conflict);
  assert.deepEqual(approvals, [[repo]]);
  assert.equal(await fs.readFile(rules, 'utf8'), edited);
});

test('Cancel, stale rules, untrusted paths and files created after preview never overwrite existing content', async t => {
  const { native, repo, invoke, preview, apply, form, libraryRoot } = await setup(t);
  const agents = join(repo, 'AGENTS.md');
  await assert.rejects(preview({ repos: [repo] }));
  await assert.rejects(preview({ paths: ['../跨目录.md'] }));
  await assert.rejects(preview({ repos: [...form.repos, ...form.repos] }));
  native.reviewProjects = () => false;
  await assert.rejects(apply(await preview({ agents: form.repos })), /取消/);
  await assert.rejects(fs.stat(agents), { code: 'ENOENT' });
  native.reviewProjects = async () => {
    await fs.writeFile(agents, '新写入的规则');
    return true;
  };
  await assert.rejects(apply(await preview({ agents: form.repos })), /AGENTS/);
  assert.equal(await fs.readFile(agents, 'utf8'), '新写入的规则');
  assert.deepEqual(await fs.readdir(libraryRoot), []);
  const pending = await preview();
  const folder = join(libraryRoot, form.folder);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(join(folder, form.home), '新建主页');
  await assert.rejects(apply(pending));
  assert.equal(await fs.readFile(join(folder, form.home), 'utf8'), '新建主页');
  assert.deepEqual(await fs.readdir(folder), [form.home]);
  assert.deepEqual((await invoke('projectList')).projects, []);
});

test('Maintenance refreshes the generated index, records review boundaries and protects drafts and manual edits', async t => {
  const { preview, apply, repo, invoke, libraryRoot, approvals } = await setup(t);
  const project = await apply(await preview({ mode: 'auto', report: '自动/导航.md' }));
  assert.deepEqual(approvals, []);
  const check = () => invoke('projectCheck', { id: project.id });
  const review = ({ token }) => invoke('projectReview', { token });
  const report = join(libraryRoot, project.report);
  const home = join(libraryRoot, project.home);
  const original = await fs.readFile(home, 'utf8');
  assert.equal((await check()).project.status.total, 0);
  await fs.writeFile(join(repo, 'main.ts'), 'not copied');
  const first = await check();
  assert.deepEqual(first.project.status.changes[0].files, ['main.ts']);
  const index = await fs.readFile(report, 'utf8');
  assert.ok(index.includes('main.ts'));
  assert.ok(!index.includes('not copied'));
  assert.equal(await fs.readFile(home, 'utf8'), original);
  const reviewed = await review(first);
  assert.equal(reviewed.status.total, 0);
  await assert.rejects(review(first));
  assert.equal((await check()).project.status.total, 0);
  const saved = await invoke('read', { path: project.report });
  await invoke('writeDraft', { path: project.report, text: '临时草稿', revision: saved.revision });
  await fs.unlink(join(repo, 'main.ts'));
  const paused = await check();
  assert.equal(paused.project.status.warnings.length, 1);
  await assert.rejects(review(paused));
  assert.equal(await fs.readFile(report, 'utf8'), index);
  await invoke('writeDraft', { path: project.report, text: null });
  await fs.writeFile(report, '改为手动编辑');
  await fs.writeFile(home, '# 自定义\n\n[找不到](失效链接.md)');
  const manual = await check();
  assert.ok(manual.project.status.warnings.length);
  assert.ok(manual.project.status.issues.some(issue => issue.path === project.home));
  assert.equal(await fs.readFile(report, 'utf8'), '改为手动编辑');
});

test('Templates copy paths alone, moves follow the library, and forgetting an association preserves all files', async t => {
  const { invoke, preview, apply, libraryRoot, form, tool } = await setup(t);
  const project = await apply(await preview({ repos: [] }));
  const paths = await invoke('projectExtract', { folder: form.folder, home: project.home });
  assert.deepEqual(paths.sort(), form.paths.slice().sort());
  const [template] = await invoke('projectTemplate', { name: '日常文档', paths });
  assert.deepEqual(template.paths, paths);
  assert.deepEqual(await invoke('projectTemplate', { id: template.id }), []);
  const stale = await preview({ id: project.id, version: project.version, repos: [], paths: ['额外.md'] });
  await invoke('move', { path: project.folder, parent: '', name: '专题' });
  await assert.rejects(apply(stale));
  const moved = await tool('projects', { id: project.id });
  assert.equal(moved.home, '专题/' + form.home);
  await assert.rejects(invoke('projectForget', { id: project.id, version: project.version }));
  await invoke('projectForget', { id: moved.id, version: moved.version });
  assert.deepEqual(await tool('projects'), []);
  assert.ok((await fs.readFile(join(libraryRoot, moved.home), 'utf8')).includes(form.goal));
});

test('Switching libraries invalidates choices and unapplied previews', async t => {
  const { invoke, native, preview, form, temp, libraryRoot, tool } = await setup(t);
  const pending = await preview();
  const other = join(temp, 'other');
  await fs.mkdir(other);
  native.chooseDirectory = () => other;
  const { library } = await invoke('chooseDirectory');
  await assert.rejects(invoke('projectApply', { library: library.id, token: pending.token }));
  await assert.rejects(invoke('projectPreview', { ...form, library: library.id }));
  assert.deepEqual(await tool('projects'), []);
  assert.deepEqual(await fs.readdir(libraryRoot), []);
  assert.deepEqual(await fs.readdir(other), []);
});

test('Independent repositories can share a project, while unreadable sources and superseded checks cannot be acknowledged', async t => {
  const { native, temp, repo, invoke, preview, apply, selected, approvals } = await setup(t);
  const server = join(temp, 'server');
  await fs.mkdir(server);
  await fs.writeFile(join(server, 'go.mod'), 'module example.test/app');
  native.chooseDirectory = () => server;
  const other = await invoke('projectChoose');
  const project = await apply(await preview({ repos: [selected.id, other.id], agents: [other.id], mode: 'remind' }));
  assert.deepEqual(approvals, [[server]]);
  assert.equal(project.repos.length, 2);
  assert.ok((await fs.readFile(join(server, 'AGENTS.md'), 'utf8')).includes('go test ./...'));
  await assert.rejects(fs.stat(join(repo, 'AGENTS.md')), { code: 'ENOENT' });
  const check = () => invoke('projectCheck', { id: project.id });
  const acknowledge = ({ token }) => invoke('projectReview', { token });
  await fs.writeFile(join(server, 'main.go'), 'package main');
  const first = await check();
  assert.equal(first.project.status.changes[0].id, other.id);
  await fs.writeFile(join(repo, 'main.ts'), 'export {}');
  const second = await check();
  assert.equal(second.project.status.total, 2);
  await assert.rejects(acknowledge(first));
  await fs.rename(server, server + '-moved');
  const interrupted = await check();
  assert.equal(interrupted.project.status.partial, true);
  assert.ok(interrupted.project.status.warnings.length);
  await assert.rejects(acknowledge(interrupted));
  await fs.rename(server + '-moved', server);
  const restored = await check();
  assert.equal(restored.project.status.total, 2);
  assert.equal((await acknowledge(restored)).status.total, 0);
});

test('A conflicting index or draft stops the whole operation before any new topic, home or rules are created', async t => {
  const { invoke, form, repo, preview, apply, libraryRoot } = await setup(t);
  const options = { mode: 'auto', report: '导航.md', agents: form.repos };
  const folder = join(libraryRoot, form.folder);
  const pending = await preview(options);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(join(folder, options.report), '用户自建的导航页');
  await assert.rejects(apply(pending), /索引/);
  assert.deepEqual(await fs.readdir(folder), [options.report]);
  await assert.rejects(fs.stat(join(repo, 'AGENTS.md')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(join(folder, options.report), 'utf8'), '用户自建的导航页');
  await fs.unlink(join(folder, options.report));
  const project = await apply(await preview(options));
  const edit = { ...options, paths: ['新的专题.md'], id: project.id, version: project.version };
  const change = await preview(edit);
  const { revision } = await invoke('read', { path: project.report });
  await invoke('writeDraft', { path: project.report, revision, text: '正在编辑' });
  await assert.rejects(preview(edit), /草稿/);
  await assert.rejects(apply(change), /草稿/);
  await assert.rejects(fs.stat(join(folder, '新的专题.md')), { code: 'ENOENT' });
  assert.equal((await invoke('readDraft', { path: project.report })).text, '正在编辑');
  await invoke('writeDraft', { path: project.report, text: null });
  const proposed = await preview(edit);
  await fs.writeFile(join(libraryRoot, project.report), '用户更新过的导航页');
  await assert.rejects(apply(proposed), /索引/);
  await assert.rejects(fs.stat(join(folder, '新的专题.md')), { code: 'ENOENT' });
});

test('Pausing and resuming preserves only a verified index, and source templates omit the bound home and index', async t => {
  const { invoke, preview, apply, libraryRoot, repo, form, restart } = await setup(t);
  const options = { mode: 'auto', report: '记录/最近.md', home: '从这里开始.md' };
  const created = await apply(await preview(options));
  const index = join(libraryRoot, created.report);
  const initial = await fs.readFile(index, 'utf8');
  const edit = (current, mode) => preview({ ...options, mode, id: current.id, version: current.version, paths: [] });
  const extract = () => invoke('projectExtract', { folder: form.folder, home: form.folder + '/决策.md' });
  // The destination's suggested home happens to be a regular topic at the source.
  assert.deepEqual((await extract()).sort(), form.paths.slice().sort());
  const paused = await apply(await edit(created, 'manual'));
  assert.equal(paused.report, created.report);
  await fs.writeFile(join(repo, 'index.js'), 'export {}');
  await invoke('projectCheck', { id: paused.id });
  assert.equal(await fs.readFile(index, 'utf8'), initial);
  assert.deepEqual((await extract()).sort(), form.paths.slice().sort());
  await restart();
  const resumed = await apply(await edit(paused, 'auto'));
  assert.ok((await fs.readFile(index, 'utf8')).includes('index.js'));
  await fs.writeFile(index, '保留手动编写的索引');
  const { project } = await invoke('projectCheck', { id: resumed.id });
  assert.ok(project.status.warnings.length);
  const manual = await apply(await edit(resumed, 'manual'));
  await restart();
  await assert.rejects(edit(manual, 'auto'), /索引/);
  const fresh = await apply(await preview({ ...options, report: '另一个索引.md', id: manual.id, version: manual.version, paths: [] }));
  assert.match(await fs.readFile(join(libraryRoot, fresh.report), 'utf8'), /index\.js/);
  assert.equal(await fs.readFile(index, 'utf8'), '保留手动编写的索引');
});

test('Two checks in the same millisecond invalidate only the older confirmation', async t => {
  const { invoke, preview, apply, repo } = await setup(t);
  const project = await apply(await preview());
  const check = () => invoke('projectCheck', { id: project.id });
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = await check();
  await fs.writeFile(join(repo, 'new.ts'), 'export {}');
  const second = await check();
  assert.ok(second.project.status.checked > first.project.status.checked);
  assert.equal(second.project.status.total, 1);
  await assert.rejects(invoke('projectReview', { token: first.token }));
  const reviewed = await invoke('projectReview', { token: second.token });
  assert.equal(reviewed.status.total, 0);
});

test('Extracting from a library root is allowed and unavailable source folders are rejected', async t => {
  const { invoke, preview, apply } = await setup(t);
  const project = await apply(await preview({ folder: '', mode: 'auto', report: '入口.md' }));
  assert.deepEqual((await invoke('projectExtract', { folder: '' })).sort(), ['决策.md', '研发/验证.md']);
  for (const folder of ['找不到', project.home]) {
    await assert.rejects(invoke('projectExtract', { folder }), /已有目录/);
  }
});

test('Binding existing notes cannot silently create a missing homepage or link to a deleted note', async t => {
  const { form, libraryRoot, preview, apply, invoke } = await setup(t);
  await assert.rejects(preview({ bind: true }), /现有的项目主页/);
  const root = join(libraryRoot, form.folder);
  await fs.mkdir(root, { recursive: true });
  const home = join(root, form.home);
  await fs.writeFile(home, '# 已有入口');
  const proposal = await preview({ bind: true });
  await fs.unlink(home);
  await assert.rejects(apply(proposal), /笔记已移动/);
  assert.deepEqual(await fs.readdir(root), []);
  assert.deepEqual((await invoke('projectList')).projects, []);
});

test('Changes beyond the first page are reviewable and linked to the right project notes without storing prose', async t => {
  const { repo, invoke, preview, apply, libraryRoot, tool, temp } = await setup(t);
  const project = await apply(await preview({ mode: 'auto', report: '自动.md' }));
  const note = project.folder + '/决策.md';
  await fs.writeFile(join(libraryRoot, note), '不持久化这段正文。见 `part-164.ts` 和 `part-164.ts`。');
  await fs.writeFile(join(libraryRoot, '同名.md'), 'part-164.ts');
  await fs.writeFile(join(libraryRoot, project.home), 'not-part-164.ts  /private/part-164.ts');
  for (let n = 0; n < 165; n++) await fs.writeFile(join(repo, 'part-' + String(n).padStart(3, '0') + '.ts'), 'test');
  const { project: { status }, token } = await invoke('projectCheck', { id: project.id });
  const [{ id, nextOffset, count }] = status.changes;
  assert.equal(count, 165);
  assert.equal(nextOffset, 80);
  assert.deepEqual(status.impacts, [{ path: note, sources: [{ id, file: 'part-164.ts' }] }]);
  const config = (await fs.readdir(join(temp, 'data'))).find(file => file.startsWith('projects-'));
  assert.doesNotMatch(await fs.readFile(join(temp, 'data', config), 'utf8'), /不持久化/);
  const args = { id: project.id, repo: id, checked: status.checked, offset: 80 };
  const second = await tool('projects', args);
  assert.equal(second.nextOffset, 160);
  const page = offset => invoke('projectChanges', { token, repo: id, offset });
  await page(160);
  await assert.rejects(invoke('projectReview', { token }), /未展示/);
  assert.deepEqual(await page(80), second);
  await assert.rejects(page(-1));
  await assert.rejects(invoke('projectReview', { token }), /未展示/);
  const last = await page(160);
  assert.equal(last.nextOffset, null);
  assert.equal(last.files.length, 5);
  const reviewed = await invoke('projectReview', { token });
  assert.deepEqual(reviewed.status.impacts, []);
  await assert.rejects(page(80));
  await assert.rejects(tool('projects', args));
});

test('Impact matches skip ambiguous paths across repositories, even if only one changed', async t => {
  const { repo, native, selected, preview, apply, temp, libraryRoot, invoke } = await setup(t);
  const other = join(temp, 'server');
  await fs.mkdir(other);
  await fs.writeFile(join(other, 'main.ts'), 'unchanged');
  native.chooseDirectory = () => other;
  const second = await invoke('projectChoose');
  const project = await apply(await preview({ repos: [selected.id, second.id] }));
  await fs.writeFile(join(repo, 'main.ts'), 'changed');
  await fs.writeFile(join(libraryRoot, project.home), 'main.ts');
  const note = project.folder + '/决策.md';
  await fs.writeFile(join(libraryRoot, note), '`client/main.ts`');
  const result = await invoke('projectCheck', { id: project.id });
  assert.deepEqual(result.project.status.impacts, [{ path: note, sources: [{ id: selected.id, file: 'main.ts' }] }]);
});

test('AI template import validates the entire response before returning editable paths and never writes', async t => {
  const { invoke, libraryRoot } = await setup(t);
  const read = json => invoke('projectImport', { json });
  const template = { name: '指南', paths: ['设计/原型.md', '验证.md'] };
  assert.deepEqual(await read(JSON.stringify(template)), template);
  assert.deepEqual(await read('```json\r\n' + JSON.stringify(template) + '\r\n```'), template);
  for (const bad of ['../笔记.md', '/tmp/test.md', '子目录', '笔记.md\n另一篇.md']) {
    await assert.rejects(read(JSON.stringify({ ...template, paths: [...template.paths, bad] })));
  }
  await assert.rejects(read(JSON.stringify({ ...template, name: ' ' })));
  await assert.rejects(read('解释文字' + JSON.stringify(template)));
  assert.deepEqual((await invoke('projectList')).templates, []);
  assert.deepEqual(await fs.readdir(libraryRoot), []);
});
