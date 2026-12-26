import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { activate } from '../../packages/notes-library/extension/extension.mjs';
import { withPanel } from './plugin-host.mjs';

// Exercise the settings shared by the notes and project views without opening a real file manager.
let settingsRoot;
const openedFolder = Promise.withResolvers();
await withPanel('notes-library', 'library-data', async context => {
  settingsRoot = join(await realpath(context.dataDirectory), '知识库项目资料与产品设计评审记录-2026');
  await mkdir(join(settingsRoot, '项目'), { recursive: true });
  await writeFile(join(settingsRoot, '项目', '现有笔记.md'), '保留原文');
  const choices = [settingsRoot, null];
  return activate(context, () => ({
    chooseDirectory: () => choices.shift(),
    openPath: path => { openedFolder.resolve(path); return ''; },
  }));
}, async ({ panel, page, invoke, start, calls }) => {
  await invoke('chooseDirectory');
  await invoke('setAppearance', { theme: 'minimal-white' });
  await start();
  const open = panel.getByRole('button', { name: '知识库设置', exact: true });
  const dialog = panel.getByRole('dialog', { name: '知识库设置' });
  await open.click();
  await dialog.getByRole('button', { name: '切换目录' }).click();
  await dialog.getByRole('button', { name: '切换目录' }).waitFor();
  await dialog.locator('[title="知识库项目资料与产品设计评审记录-2026"]').waitFor();
  assert.equal(calls.filter(call => call.method === 'chooseDirectory').length, 1);
  for (const width of [920, 375, 320]) {
    await page.locator('iframe').evaluate((frame, size) => { frame.width = String(size); }, width);
    assert.ok(await dialog.evaluate(el => {
      const columns = selector => [...el.querySelectorAll(selector)].map(item => {
        const { x, width, height } = item.getBoundingClientRect();
        const { color, strokeWidth } = getComputedStyle(item);
        return [x, width, height, color, strokeWidth].join();
      });
      const icons = columns('.settings-row > svg');
      const actions = columns('.settings-row > button');
      return icons.length === 2 && icons[0] === icons[1] && actions.length === 2 && actions[0] === actions[1]
        && !el.querySelector('header > svg') && el.scrollWidth === el.clientWidth;
    }), 'Keep the two icon and button columns aligned at ' + width);
  }
  await dialog.getByRole('button', { name: /^在 .+ 中打开$/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await openedFolder.promise, settingsRoot);
  await page.locator('iframe').evaluate(frame => { frame.width = '920'; });
  await open.click();
  await dialog.getByRole('button', { name: '一键补齐' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await readFile(join(settingsRoot, '项目', '现有笔记.md'), 'utf8'), '保留原文');
  assert.ok(!(await readdir(settingsRoot)).includes('01 Projects'));
  assert.ok((await readFile(join(settingsRoot, '99 System', 'notes-spec.md'), 'utf8')).length);
  await open.click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
});

// Only the native picker and approval dialog are supplied by this test.
// withPanel removes the entire temporary directory, including the two selected roots.
let library, repository;
const reviews = [];
async function checkFooter(panel, active) {
  const footer = panel.locator('.library-footer:visible');
  await footer.getByRole('button', { name: active, exact: true, pressed: true }).waitFor();
  assert.deepEqual(await footer.locator('nav button').allTextContents(), ['笔记', '项目', '设置']);
  assert.equal(await footer.locator('button[aria-pressed=true]').count(), 1);
  assert.ok(await footer.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const buttons = [...el.querySelectorAll('nav button')];
    const first = buttons[0].getBoundingClientRect();
    const icons = buttons.map(button => button.querySelector('svg').getBoundingClientRect().width);
    const inset = parseFloat(getComputedStyle(el).getPropertyValue('--pane-gap'));
    return Math.abs(bounds.bottom + inset - innerHeight) < 2 && el.scrollWidth <= el.clientWidth + 1 &&
      icons.every(width => width === icons[0]) && buttons.every(button => {
        const item = button.getBoundingClientRect();
        return Math.abs(item.width - first.width) < 1 && item.height === first.height &&
          item.top === first.top && button.scrollWidth <= button.clientWidth + 1;
      });
  }), 'Keep the switch, library and settings together at the bottom');
}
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
      const panels = [document.documentElement, shell, ...shell.querySelectorAll('.ps-body, .ps-scroller, .ps-wrap, .ps-submit, .ps-line, .ps-repo, .ps-pair, .ps-template, .ps-maintain, .ps-outline-list, .ps-file, .ps-preview, .ps-paper, .ps-review-bar')];
      return panels.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map(el => [el.className || el.tagName, el.clientWidth, el.scrollWidth]);
    });
    assert.deepEqual(overflow, [], 'Project workspace must not scroll horizontally');
  }

  await host.invoke('chooseDirectory');
  await host.start();
  await checkFooter(panel, '笔记');
  await button('项目').click();
  await checkFooter(panel, '项目');
  await button('知识库设置').click();
  const settings = panel.getByRole('dialog', { name: '知识库设置' });
  await settings.getByRole('button', { name: '关闭' }).click();
  await button('笔记').click();
  await checkFooter(panel, '笔记');
  await button('项目').click();
  await button('新建项目').click();
  assert.equal(await panel.locator('.ps-setup select, .ps-setup datalist').count(), 0);
  assert.ok(await panel.locator('.ps-submit').evaluate(el => {
    const pane = el.closest('.ps-body');
    return pane.getBoundingClientRect().top === 0 && el.getBoundingClientRect().top === pane.clientTop;
  }));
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
  await panel.locator('.ps-outline').getByText('project/AGENTS.md').waitFor();
  await button('专题模板').click();
  await panel.getByRole('menuitemradio', { name: /软件研发/ }).click();
  await panel.locator('.ps-outline').getByText('架构与边界').waitFor();
  await button('工程').click();
  assert.equal(await panel.locator('.ps-outline').getByText('架构与边界').count(), 0);
  await button('工程').click();
  await button('专题模板').press('Enter');
  await panel.getByRole('menuitemradio', { name: /按仓库推荐/ }).press('Enter');
  await panel.locator('.ps-outline').getByText('界面与交互').waitFor();
  await button('维护方式').click();
  await panel.getByRole('menuitemradio', { name: /自动维护索引/ }).click();
  assert.equal(await panel.getByLabel('索引路径').inputValue(), '仓库索引.md');
  await button('维护方式').click();
  await panel.getByRole('menuitemradio', { name: /提醒我/ }).click();
  assert.equal(await panel.getByLabel('索引路径').count(), 0);
  await checkLayout();
  await panel.getByLabel('库内目录', { exact: true }).fill(folder);
  await panel.getByLabel('主页（相对目录）').fill('导览.md');
  await button('更多模板操作').click();
  await panel.getByRole('menuitem', { name: '导入 JSON' }).click();
  const json = panel.getByLabel('模板 JSON');
  const topics = panel.getByLabel(/^专题清单/);
  assert.equal(await topics.count(), 0);
  await panel.getByRole('button', { name: /^编辑清单/ }).click();
  const prior = await topics.inputValue();
  await topics.fill('设计/需求.md\n研发/接口.md\n设计/交互.md');
  await panel.locator('.ps-path[title="设计/交互.md"]').waitFor();
  assert.deepEqual(await panel.locator('.ps-path span').allTextContents(), ['导览', '设计', '需求', '交互', '研发', '接口', 'project/AGENTS.md']);
  await topics.fill(prior);
  await json.fill(JSON.stringify({ name: '错误', paths: ['../越界.md'] }));
  await button('导入清单').click();
  await panel.getByRole('alert').waitFor();
  assert.equal(await topics.inputValue(), prior);
  await json.fill('```json\n' + JSON.stringify({ name: '协作', paths: ['会议纪要/设计评审.md', '会议纪要/庆功会.md'] }) + '\n```');
  await button('导入清单').click();
  await panel.getByText(/已填入专题清单/).waitFor();
  assert.equal(await topics.inputValue(), '会议纪要/设计评审.md\n会议纪要/庆功会.md');
  assert.equal(await json.count(), 0);

  await resize(375);
  await checkLayout();
  await checkFooter(panel, '项目');
  await button('预览改动').click();
  const file = path => button('预览 ' + path);
  const list = panel.getByRole('button', { name: /^改动清单/ });
  const homePreview = panel.locator('.ps-paper');
  await homePreview.getByRole('heading', { name: title }).waitFor();
  assert.match(await homePreview.innerText(), /庆功会/);
  await homePreview.getByRole('button', { name: /设计评审/ }).click();
  await homePreview.getByRole('heading', { name: '设计评审' }).waitFor();
  await homePreview.getByRole('button', { name: title }).click();
  await list.click();
  await file(home).waitFor();
  await file(topic).waitFor();
  await file('project/AGENTS.md').click();
  await homePreview.getByRole('heading', { name: '每次变更都要核对文档' }).waitFor();
  assert.match(await homePreview.innerText(), /更新已有文档[\s\S]*新增专题文档/);
  await button('源码').click();
  assert.match(await panel.locator('.ps-preview pre').innerText(), /### 每次变更都要核对文档/);
  await button('阅读').click();
  for (const width of [375, 360, 390, 412]) {
    await resize(width);
    await checkLayout();
  }
  await resize(1200);
  await file(home).click();
  await checkLayout();
  await resize(375);
  await list.click();
  await panel.getByRole('checkbox', { name: '纳入 ' + omitted, exact: true }).uncheck();
  assert.equal(await button('确认应用').count(), 0);
  await button('重新预览').click();
  await button('确认应用').waitFor();
  await list.click();
  assert.equal(await file(omitted).count(), 0);
  assert.doesNotMatch(await homePreview.innerText(), /庆功会/);
  assert.match(await homePreview.innerText(), /设计评审/);
  assert.deepEqual(await readdir(library), []);
  assert.deepEqual(await readdir(repository), ['package.json']);
  assert.equal(reviews.length, 0);
  await button('确认应用').click();
  await button('打开主页').waitFor();
  await checkLayout();
  await checkFooter(panel, '项目');
  assert.deepEqual(reviews, [[repository]]);
  assert.equal(calls.filter(call => call.method === 'projectApply').length, 1);
  assert.deepEqual(await readdir(library), ['共创空间']);
  assert.ok((await readFile(join(repository, 'AGENTS.md'), 'utf8')).includes(home));
  const written = await readFile(join(library, home), 'utf8');
  assert.ok(written.includes(title));
  assert.doesNotMatch(written, /庆功会/);
  await assert.rejects(readFile(join(library, omitted)), { code: 'ENOENT' });
  assert.ok((await readFile(join(library, topic), 'utf8')).includes('设计评审'));

  await button('项目设置').click();
  await panel.getByLabel('项目目标').fill('优化团队协作流程');
  await agents.check();
  await button('预览改动').click();
  await homePreview.getByRole('heading', { name: '每次变更都要核对文档' }).waitFor();
  assert.match(await homePreview.innerText(), /优化团队协作流程/);
  await button('返回调整').click();
  await button('取消').click();
  assert.equal(reviews.length, 1);
  assert.doesNotMatch(await readFile(join(repository, 'AGENTS.md'), 'utf8'), /优化团队协作流程/);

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
  assert.equal(await panel.locator('.clipboard-strip').count(), 0, 'Releasing the right button must not cut the folder');
  await panel.getByText('在项目中打开或关联', { exact: true }).click();
  await panel.getByRole('heading', { name: '关联已有目录' }).waitFor();
  assert.equal(await panel.getByLabel('主页（相对目录）').inputValue(), '入口.md');
  await click('选择库内目录');
  await panel.getByRole('option', { name: '知识库根目录' }).click();
  assert.equal(await panel.getByLabel('库内目录', { exact: true }).inputValue(), '');
  await panel.getByLabel('库内目录', { exact: true }).press('ArrowDown');
  await panel.getByLabel('库内目录', { exact: true }).press('ArrowDown');
  await panel.getByLabel('库内目录', { exact: true }).press('Enter');
  assert.equal(await panel.getByLabel('库内目录', { exact: true }).inputValue(), '手记');
  await click('选择项目主页');
  await panel.getByRole('option', { name: '入口.md' }).click();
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
  await panel.getByRole('heading', { name: '项目空间' }).waitFor();
  await click('关联 手记');
  assert.equal(await panel.getByLabel('库内目录', { exact: true }).inputValue(), '手记');
  assert.equal(await panel.getByLabel('主页（相对目录）').inputValue(), '入口.md');
  await click('取消');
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

await withPanel('notes-library', 'library-data', async context => {
  const root = await realpath(context.dataDirectory);
  library = join(root, 'notes');
  repository = join(root, 'client');
  await mkdir(repository);
  await writeFile(join(repository, 'main.ts'), '');
  for (const parent of ['前端', '服务端']) {
    const folder = join(library, '研发', parent, '接口');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, '主页.md'), '# 接口');
  }
  for (let i = 0; i < 22; i++) {
    const folder = join(library, '研发', '模块' + i);
    await mkdir(folder);
    await writeFile(join(folder, '主页.md'), '# 设计');
  }
  const picks = [library, null, repository];
  return activate(context, () => ({ chooseDirectory: () => picks.shift() }));
}, async ({ panel, start, invoke, page }) => {
  await invoke('chooseDirectory');
  await start();
  const click = name => panel.getByRole('button', { name, exact: true }).click();
  await panel.locator('.sidebar-resizer').press('Home');
  await panel.locator('.sidebar-resizer[aria-valuenow="196"]').waitFor();
  await checkFooter(panel, '笔记');
  await click('项目');
  await click('展开 研发');
  await click('展开 研发/服务端');
  await panel.getByRole('button', { name: '关联 研发/服务端/接口' }).waitFor();
  assert.ok(await panel.locator('.ps-folders nav').evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop > 0;
  }));
  await checkFooter(panel, '项目');
  await panel.getByLabel('搜索可关联目录').fill('接口');
  assert.equal(await panel.locator('.ps-folder').count(), 2);
  await click('关联 研发/前端/接口');
  assert.equal(await panel.getByLabel('库内目录', { exact: true }).inputValue(), '研发/前端/接口');
  await panel.locator('.ps-path[title="研发/前端/接口"]').waitFor();
  assert.equal(await panel.locator('.ps-path strong').innerText(), '接口');
  const location = panel.getByLabel('库内目录', { exact: true });
  await location.fill('模块21');
  await panel.getByRole('option', { name: '研发/模块21' }).click();
  assert.equal(await location.inputValue(), '研发/模块21');
  await location.press('ArrowUp');
  await panel.locator('[role="option"][data-highlighted]').waitFor();
  await location.press('Escape');
  await panel.getByRole('listbox').waitFor({ state: 'hidden' });
  assert.equal(await location.inputValue(), '研发/模块21');
  await click('取消');
  await click('从本地仓库创建');
  await panel.getByRole('heading', { name: '项目空间' }).waitFor();
  await click('从本地仓库创建');
  await panel.getByRole('heading', { name: '新建项目' }).waitFor();
  assert.equal(await panel.getByLabel('项目名称').inputValue(), 'client');
  assert.equal(await panel.getByLabel('AGENTS.md').isChecked(), false);
  await page.locator('iframe').evaluate(el => { el.width = '360'; el.height = '500'; });
  await click('取消');
  assert.ok(await panel.locator('.ps-start img').evaluate(async image => {
    await image.decode();
    return image.naturalWidth > 0;
  }));
  assert.ok(await panel.locator('.ps-start').evaluate(el => el.scrollWidth <= el.clientWidth));
  assert.deepEqual(await readdir(repository), ['main.ts']);
  assert.deepEqual(await readdir(library), ['研发']);
});
