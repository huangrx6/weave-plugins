import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { activate } from '../../packages/notes-library/extension/extension.mjs';
import { withPanel } from './plugin-host.mjs';

// Only the native picker and approval dialog are supplied by this test.
// withPanel removes the entire temporary directory, including the two selected roots.
let library, repository;
const reviews = [];
await withPanel('notes-library', 'library-data', async context => {
  const root = await realpath(context.dataDirectory);
  library = join(root, 'library');
  repository = join(root, 'project');
  await mkdir(library);
  await mkdir(repository);
  await copyFile(new URL('../../package.json', import.meta.url), join(repository, 'package.json'));
  const choices = [library, repository];
  return activate(context, () => ({
    chooseDirectory: () => choices.shift(),
    reviewProjects(roots) {
      reviews.push(roots);
      return roots.length === 1 && roots[0] === repository;
    },
  }));
}, async host => {
  const { page, panel, calls } = host;
  const button = name => panel.getByRole('button', { name, exact: true });
  const resize = value => page.locator('iframe').evaluate((frame, px) => {
    frame.width = String(px);
    frame.height = '580';
  }, value);
  async function checkLayout() {
    const overflow = await panel.locator('.ps-shell').evaluate(shell => {
      const panels = [document.documentElement, shell, ...shell.querySelectorAll('.ps-body, .ps-scroller, .ps-wrap, .ps-submit, .ps-line, .ps-fields, .ps-file, .ps-preview')];
      return panels.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map(el => [el.className || el.tagName, el.clientWidth, el.scrollWidth]);
    });
    assert.deepEqual(overflow, [], 'Project workspace must not scroll horizontally');
  }

  await host.invoke('chooseDirectory');
  await host.start();
  await button('项目').click();
  await button('新建项目').click();
  const title = '协作手册';
  const folder = '共创空间/' + title;
  const home = folder + '/导览.md';
  const topic = folder + '/会议纪要/设计评审.md';
  const omitted = folder + '/会议纪要/庆功会.md';
  await panel.getByLabel('项目名称', { exact: true }).fill(title);
  await button('选择仓库').click();
  const agents = panel.getByRole('checkbox', { name: 'AGENTS.md' });
  assert.equal(await agents.isChecked(), false);
  await agents.check();
  await panel.getByLabel('库内目录', { exact: true }).fill(folder);
  await panel.getByLabel('主页（相对目录）').fill('导览.md');
  await panel.getByText('提取、保存与分享模板', { exact: true }).click();
  const json = panel.getByLabel('模板 JSON');
  const topics = panel.getByLabel(/^专题清单/);
  const prior = await topics.inputValue();
  await json.fill(JSON.stringify({ name: '错误', paths: ['../越界.md'] }));
  await button('导入清单').click();
  await panel.getByRole('alert').waitFor();
  assert.equal(await topics.inputValue(), prior);
  await json.fill('```json\n' + JSON.stringify({ name: '协作', paths: ['会议纪要/设计评审.md', '会议纪要/庆功会.md'] }) + '\n```');
  await button('导入清单').click();
  await panel.getByText(/已填入专题清单/).waitFor();
  assert.equal(await topics.inputValue(), '会议纪要/设计评审.md\n会议纪要/庆功会.md');
  await panel.getByText('提取、保存与分享模板', { exact: true }).click();

  await resize(375);
  await checkLayout();
  await button('预览改动').click();
  await panel.locator('.ps-preview summary').filter({ hasText: home }).waitFor();
  await panel.locator('.ps-preview summary').filter({ hasText: topic }).waitFor();
  await panel.locator('.ps-preview summary').filter({ hasText: 'AGENTS.md' }).waitFor();
  await checkLayout();
  const homePreview = panel.locator('.ps-preview').first().locator('pre');
  assert.match(await homePreview.innerText(), /庆功会/);
  await panel.getByRole('checkbox', { name: '纳入 ' + omitted, exact: true }).uncheck();
  await button('重新预览').click();
  await button('确认应用').waitFor();
  assert.equal(await panel.locator('.ps-preview summary').filter({ hasText: omitted }).count(), 0);
  assert.doesNotMatch(await homePreview.innerText(), /庆功会/);
  assert.match(await homePreview.innerText(), /设计评审/);
  assert.deepEqual(await readdir(library), []);
  assert.deepEqual(await readdir(repository), ['package.json']);
  assert.equal(reviews.length, 0);
  await button('确认应用').click();
  await button('打开主页').waitFor();
  await checkLayout();
  assert.deepEqual(reviews, [[repository]]);
  assert.equal(calls.filter(call => call.method === 'projectApply').length, 1);
  assert.deepEqual(await readdir(library), ['共创空间']);
  assert.ok((await readFile(join(repository, 'AGENTS.md'), 'utf8')).includes(home));
  const written = await readFile(join(library, home), 'utf8');
  assert.ok(written.includes(title));
  assert.doesNotMatch(written, /庆功会/);
  await assert.rejects(readFile(join(library, omitted)), { code: 'ENOENT' });
  assert.ok((await readFile(join(library, topic), 'utf8')).includes('设计评审'));

  await page.evaluate(() => {
    window.addEventListener('message', ({ data }) => {
      if (data.type === 'view:openTemporaryChat') window.projectChat = data;
    });
  });
  await button('资料').click();
  await panel.getByPlaceholder('搜索项目内的标题和正文').fill('设计评审');
  await button('引用 ' + topic + ' 提问').click();
  await panel.getByPlaceholder('输入想了解的问题').fill('评审前需要准备什么？');
  await panel.getByText(/指定优先阅读的笔记/).click();
  await panel.getByRole('checkbox', { name: home }).check();
  await panel.getByText('预览对话内容').click();
  const prompt = await panel.locator('.ps-question pre').textContent();
  assert.ok(prompt.includes(topic) && prompt.includes(home) && prompt.includes('评审前需要准备什么？'));
  assert.ok(!prompt.includes(repository) && !prompt.includes(written));
  assert.ok(await panel.locator('.ps-question').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await page.evaluate(() => window.projectChat), undefined);
  await button('打开对话').click();
  await page.waitForFunction(() => window.projectChat);
  const message = await page.evaluate(() => window.projectChat);
  assert.notEqual(message.autoSubmit, true);
  assert.equal(message.prompt, '$[plugin:studio.notes-library|知识库] ' + prompt);
  await writeFile(join(library, topic), '# 设计评审\n\n请参考 `unit-99.ts`。');
  for (let i = 0; i < 81; i++) await writeFile(join(repository, 'unit-' + (i + 19) + '.ts'), '');
  await button('维护').click();
  await panel.getByText(/提到变更文件的笔记/).waitFor();
  await panel.locator('.ps-impacts').getByText('project/unit-99.ts').waitFor();
  assert.ok(await button('标记已核对').isDisabled());
  await button('下一页').click();
  await panel.getByText('81–81 / 81').waitFor();
  assert.equal(await panel.locator('.ps-change-list').innerText(), 'unit-99.ts');
  await checkLayout();
  await button('分析影响').click();
  assert.ok(await panel.getByRole('checkbox', { name: topic }).isChecked());
  await button('取消').click();
  await button('标记已核对').click();
  await button('确认').click();
  await panel.getByText(/已检查的范围内没有发现变更/).waitFor();

  await button('打开主页').click();
  const editor = panel.locator('.typora-prosemirror');
  await editor.locator('h1').filter({ hasText: title }).waitFor();
  await panel.locator('.notes-nav-scrim').waitFor({ state: 'hidden' });
  assert.ok(await panel.locator('.note-reading').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await editor.getByRole('link', { name: /庆功会/ }).count(), 0);
  await editor.getByRole('link', { name: /设计评审/ }).click({ modifiers: ['ControlOrMeta'] });
  await editor.locator('h1').filter({ hasText: '设计评审' }).waitFor();
  await resize(1200);
  await button('展开目录').click();
  const current = panel.locator('.tree-row[data-current]').filter({ hasText: '设计评审' });
  await current.waitFor();
  await button('折叠全部').click();
  await current.waitFor({ state: 'hidden' });
  await button('定位当前文件').click();
  await current.waitFor();
});

await withPanel('notes-library', 'library-data', async context => {
  const root = await realpath(context.dataDirectory);
  library = join(root, 'library');
  await mkdir(join(library, '手记'), { recursive: true });
  await copyFile(new URL('../../README.md', import.meta.url), join(library, '手记', '入口.md'));
  return activate(context, () => ({ chooseDirectory: () => library }));
}, async ({ panel, invoke, start, page }) => {
  const original = await readFile(join(library, '手记', '入口.md'), 'utf8');
  await invoke('chooseDirectory');
  await invoke('setAppearance', { theme: 'minimal-white' });
  await start();
  await page.locator('iframe').evaluate(frame => { frame.height = '580'; });
  const click = name => panel.getByRole('button', { name, exact: true }).click();
  await panel.locator('.tree-row').filter({ hasText: '手记' }).first().click({ button: 'right' });
  await panel.getByText('在项目中打开或关联', { exact: true }).click();
  await panel.getByRole('heading', { name: '关联已有目录' }).waitFor();
  assert.equal(await panel.getByLabel('主页（相对目录）').inputValue(), '入口.md');
  await click('预览改动');
  await panel.getByText('保留原文', { exact: true }).waitFor();
  await click('确认应用');
  await click('资料');
  await panel.getByPlaceholder('搜索项目内的标题和正文').fill('入口');
  await panel.locator('.ps-docs button').filter({ hasText: '入口.md' }).waitFor();
  await click('维护');
  await panel.getByText(/上次检查/).waitFor();
  await click('解除关联');
  await click('确认');
  await panel.getByRole('heading', { name: '把项目和资料放在一起' }).waitFor();
  assert.deepEqual(await readdir(join(library, '手记')), ['入口.md']);
  assert.equal(await readFile(join(library, '手记', '入口.md'), 'utf8'), original);
});

// Same titles in two projects must remain distinguishable. Removing a
// reference project also removes its selected notes from the outgoing draft.
await withPanel('notes-library', 'library-data', async context => {
  const root = await realpath(context.dataDirectory);
  library = join(root, 'library');
  await mkdir(library);
  return activate(context, () => ({ chooseDirectory: () => library }));
}, async ({ panel, invoke, start }) => {
  const { library: { id } } = await invoke('chooseDirectory');
  for (const folder of ['旧版', '新版']) {
    const { token } = await invoke('projectPreview', { library: id, folder, name: '手册', home: '入口.md', goal: '',
      repos: [], paths: ['接口.md'], mode: 'manual' });
    await invoke('projectApply', { library: id, token });
  }
  await start();
  const click = name => panel.getByRole('button', { name, exact: true }).click();
  await click('项目');
  await click('项目问答');
  await panel.getByText(/一起参考其他项目/).click();
  const other = panel.getByRole('checkbox', { name: /旧版/ });
  await other.check();
  await panel.getByText(/指定优先阅读的笔记/).click();
  for (const folder of ['新版', '旧版']) {
    await panel.getByRole('checkbox', { name: folder + '/接口.md' }).check();
  }
  await panel.getByText('预览对话内容').click();
  const preview = panel.locator('.ps-question pre');
  assert.match(await preview.innerText(), /新版\/接口.md.*旧版\/接口.md/);
  await panel.getByRole('checkbox', { name: /手册.*旧版/ }).uncheck();
  assert.doesNotMatch(await preview.innerText(), /旧版/);
  assert.match(await preview.innerText(), /新版\/接口.md/);
  await click('取消');
});
