// Run after build:notes-ui with playwright-core and CHROMIUM_PATH, as for notes-attachments.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const ui = new URL('../../packages/notes-library/extension/ui/', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://notes.local') return route.abort();
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<iframe width="1200" height="680" sandbox="allow-scripts allow-downloads" src="/index.html"></iframe>',
    });
    const asset = new URL(url.pathname.slice(1), ui);
    assert.ok(asset.href.startsWith(ui.href));
    return route.fulfill({ path: fileURLToPath(asset), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.addInitScript(() => {
    if (window.parent !== window) return;
    const entries = ['A.md', 'B.md', 'C.md'].map(name => ({ name, path: name, parent: '', kind: 'markdown' }));
    const notes = Object.fromEntries(entries.map(e => [e.path, { ...e, text: e.name, revision: '1', format: 'markdown' }]));
    notes['B.md'].text = [
      ...Array.from({ length: 360 }, (_, i) => '## 标题 ' + i + '\n\n正文内容'),
      '> [!FAQ]- 提问\n> 设备**接口**',
      '> [!example] 示例\n> 设备接口',
      '## 重复标题', '## 重复标题', '## 重复标题-2',
    ].join('\n\n');
    const view = { mode: 'live', tabs: Object.keys(notes), lastPath: 'A.md', outline: true };
    window.writes = [];
    window.addEventListener('message', event => {
      const { protocol, type, method, params, requestId } = event.data;
      const send = body => event.source.postMessage({ protocol, requestId, ...body }, '*');
      if (type === 'view:ready') send({
        type: 'host:snapshot', data: { library: { id: 'test', name: 'Library' }, revision: 1, sections: [], view },
      });
      if (type !== 'view:invoke') return;
      let result = null;
      if (method === 'tree') result = { entries, sections: {}, partial: false };
      if (method === 'setView') result = Object.assign(view, params);
      if (method === 'read') result = notes[params.path];
      if (method === 'backlinks') result = [];
      if (method === 'writeActivity') result = [{ id: 'w1', path: 'A.md', created: Date.now(), isNew: false, status: 'saved' }];
      if (method === 'undoWrite') {
        window.undone = params;
        result = { path: 'A.md', trashed: false };
      }
      if (method === 'search') result = params.offset === 95
        ? { matches: [entries[2]], nextOffset: null }
        : { matches: [entries[0], { ...entries[1], excerpt: '设备接口' }], nextOffset: 95 };
      if (method === 'save') {
        const note = notes[params.path];
        window.writes.push(params);
        const finish = () => {
          if (params.revision !== note.revision) return send({ type: 'host:response', ok: true, result: { status: 'conflict', current: note } });
          note.text = params.text;
          note.revision += 'a';
          send({ type: 'host:response', ok: true, result: { status: 'saved', note } });
        };
        if (window.writes.length === 1) window.finish = finish;
        else finish();
        return;
      }
      send({ type: 'host:response', ok: true, result });
    });
  });
  await page.goto('http://notes.local/');
  const frame = page.frameLocator('iframe');
  const tab = name => frame.locator('.notes-tab-label', { hasText: name });
  const query = frame.getByLabel('搜索标题和正文');
  await tab('A').waitFor();
  const control = name => frame.getByRole('button', { name, exact: true });
  await frame.locator('.typora-prosemirror').waitFor();
  assert.ok(await frame.locator('.notes-shell > .pane-toggle').evaluate(el => {
    const tree = document.querySelector('.notes-sidebar').getBoundingClientRect();
    const body = document.querySelector('.notes-content').getBoundingClientRect();
    const handle = el.getBoundingClientRect();
    return tree.top === body.top && tree.bottom === body.bottom && tree.right < body.left &&
      Math.abs(handle.left + handle.right - tree.right - body.left) < 2 &&
      Math.abs(handle.top + handle.bottom - tree.top - tree.bottom) < 2;
  }), 'The notes sidebar and reader should float side by side with a centered handle');
  await control('收起目录').click();
  await control('展开目录').click();
  await control('知识库主题').click();
  assert.equal(await control('跟随 Weave').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await control('专注阅读').click();
  await frame.locator('.notes-shell[data-focus=true]').waitFor();
  assert.equal(await frame.locator('.notes-sidebar').count(),0);
  await control('退出专注阅读').click();
  await frame.locator('.notes-sidebar').waitFor();
  await control('专注阅读').click();
  await frame.locator('.typora-prosemirror').press('Escape');
  await frame.locator('.notes-sidebar').waitFor();
  assert.equal(await frame.locator('.typora-prosemirror').innerText(), 'A.md');
  await frame.getByRole('button', { name: '更多', exact: true }).click();
  await frame.getByText('AI 写入记录', { exact: true }).click();
  const undo = frame.getByRole('button', { name: '撤销修改 A.md' });
  await undo.click();
  await undo.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.undone), { library: 'test', id: 'w1' });
  await query.fill('设备');
  await frame.locator('.search-hit').nth(1).waitFor();
  await frame.locator('.search-pages').getByText('下一页').click();
  await frame.locator('.search-hit[data-path="C.md"]').waitFor();
  assert.equal(await frame.locator('.search-hit').count(), 1);
  await frame.locator('.search-pages').getByText('上一页').click();
  await frame.locator('.search-hit').nth(1).waitFor();
  await query.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(await frame.locator('.note-find').count(), 0);
  assert.equal(await frame.locator('.typora-prosemirror').innerText(), 'A.md');
  await query.fill('设备接口');
  await frame.locator('.search-hit').nth(1).waitFor();
  await query.press('ArrowDown');
  await query.press('Enter');
  const input = frame.getByLabel('在笔记中查找');
  const status = frame.locator('.note-find [role=status]');
  await status.filter({ hasText: '1 / 2' }).waitFor();
  assert.equal(await frame.locator('[data-folded]').count(), 0);
  assert.ok(await frame.locator('.note-reading').evaluate(el => el.scrollTop > 10000));
  const ids = await frame.locator('[data-heading-idx]').evaluateAll(nodes => nodes.map(n => n.id));
  assert.equal(new Set(ids).size, 363);
  await input.press('Enter');
  await status.filter({ hasText: '2 / 2' }).waitFor();
  await input.press('Shift+Enter');
  await status.filter({ hasText: '1 / 2' }).waitFor();
  // An unmodified file ending in a heading must remain byte-for-byte intact.
  const content = await frame.locator('.typora-prosemirror').evaluate(el => el.editor.getJSON());
  assert.equal(content.content.at(-1).type, 'heading');
  await frame.locator('.notes-shell > [aria-label="收起目录"]').click();
  await page.locator('iframe').evaluate(el => { el.width = '375'; });
  await control('展开目录').click();
  assert.ok(await control('收起目录').evaluate(el => {
    const tree = document.querySelector('.notes-sidebar').getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return Math.abs(tree.right - (rect.left + rect.right)/2) < 1;
  }));
  await control('收起目录').click();
  const layout = await frame.locator('.note-find').evaluate(el => [el.clientWidth, el.scrollWidth, el.clientHeight]);
  assert.ok(layout[1] <= layout[0] + 1 && layout[2] <= 32);
  await page.locator('iframe').evaluate(el => { el.width = '1200'; });
  await input.fill('[!FAQ]');
  await frame.getByText('在源码中查看').click();
  const source = frame.getByLabel('笔记源码');
  await status.filter({ hasText: '1 / 1' }).waitFor();
  assert.equal(await source.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), '[!FAQ]');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.writes.length), 0);
  await source.fill('第一版');
  await source.press('Control+s');
  await page.waitForFunction(() => window.writes.length === 1);
  await source.fill('第二版');
  await tab('A').click();
  await tab('C').click();
  await page.evaluate(() => window.finish());
  await frame.locator('textarea').filter({ hasText: 'C.md' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.writes.map(w => [w.text, w.revision])), [['第一版', '1'], ['第二版', '1a']]);
  await source.press('Control+/');
  const prose = frame.locator('.typora-prosemirror');
  await prose.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/example');
  await frame.locator('.typora-slash-item.is-selected').filter({ hasText: '示例' }).waitFor();
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('测试例子');
  await prose.locator('[data-callout="example"] .callout-title').filter({ hasText: '测试例子' }).waitFor();
  await frame.locator('.typora-paper-tail').click();
  await frame.locator('.typora-prosemirror:focus').waitFor();
  await page.keyboard.insertText('文末正文');
  await frame.locator('.typora-prosemirror > p:last-child').filter({ hasText: '文末正文' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Note search, folding, outline, save ordering and slash command passed.');
} finally {
  await browser.close();
}
