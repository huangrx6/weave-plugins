// Run after npm run build:notes-ui with playwright-core and Chromium available.
// Set CHROMIUM_PATH to use an existing browser. Only synthetic files are served.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const ui = new URL('../../packages/notes-library/extension/ui/', import.meta.url);
const pdf = await PDFDocument.create();
for (let i = 1; i <= 3; i++) pdf.addPage([600, 800]).drawText('Sample ' + i, { x: 50, y: 600 });
const dataUrl = await pdf.saveAsBase64({ dataUri: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let breakImport = true;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://notes.local') return route.abort();
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html',
      body: '<iframe width="1200" height="680" sandbox="allow-scripts allow-downloads" src="/index.html"></iframe>',
    });
    // Simulate an older open tab requesting a chunk removed by a plugin upgrade.
    if (breakImport && url.pathname.includes('/PdfWorkspace-')) return route.abort();
    const asset = new URL(url.pathname.slice(1), ui);
    assert.ok(asset.href.startsWith(ui.href));
    await route.fulfill({ path: fileURLToPath(asset), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.addInitScript(dataUrl => {
    if (window.parent !== window) return;
    const entries = ['sample.pdf', 'broken.pdf'].map(name => ({ path: name, name, parent: '', kind: 'pdf' }));
    const image = document.createElement('canvas');
    image.width = 120;
    image.height = 80;
    entries.push({ path: 'test.png', name: 'test.png', parent: '', kind: 'image' });
    window.saves = [];
    window.addEventListener('message', event => {
      const { type, protocol, requestId, method, params } = event.data;
      if (type === 'view:ready') event.source.postMessage({
        protocol, type: 'host:snapshot', data: { library: { id: 'test', name: 'Library' }, revision: 1, sections: [] },
      }, '*');
      if (type !== 'view:invoke') return;
      let result;
      if (method === 'tree') result = { entries, sections: {}, partial: false };
      if (method === 'setView') result = params;
      if (method === 'readAttachment') result = {
        ...entries.find(e => e.path === params.path), ext: '.pdf', revision: 'r0', size: 1024,
        dataUrl: params.path === 'sample.pdf' ? dataUrl : 'data:application/pdf;base64,!',
      };
      if (method === 'readAttachment' && params.path === 'test.png') {
        Object.assign(result, { ext: '.png', mimeType: 'image/png', dataUrl: image.toDataURL() });
      }
      if (method === 'saveAttachment') {
        window.saves.push(params);
        result = { status: 'saved', attachment: { revision: 'r' + window.saves.length, size: 1024 } };
      }
      event.source.postMessage({ type: 'host:response', protocol, requestId, ok: true, result }, '*');
    });
  }, dataUrl);
  await page.goto('http://notes.local/');
  const frame = page.frameLocator('iframe');
  const file = name => frame.getByText(name, { exact: true }).first();
  await file('sample.pdf').click();
  await frame.getByText('文档预览组件加载失败').waitFor();
  assert.ok(await file('broken.pdf').isVisible());
  breakImport = false;
  await frame.getByRole('button', { name: '重新加载知识库' }).click();
  await file('sample.pdf').click();
  const canvas = frame.locator('#pdf-page-1 canvas');
  await canvas.waitFor();
  await frame.getByTitle('页内搜索').click();
  await frame.getByLabel('搜索 PDF', { exact: true }).fill('Sample 3');
  await frame.getByText('第 3 / 3 页').waitFor();
  await frame.getByLabel('关闭 PDF 搜索').click();
  for (let i = 0; i < 2; i++) {
    await frame.getByTitle('顺时针旋转当前页 90°').click();
    const save = frame.locator('.doc-viewer-save:enabled');
    await save.waitFor();
    assert.equal(await page.evaluate(() => window.saves.length), i);
    await save.click();
    await frame.locator('.doc-viewer-dirty').waitFor({ state: 'hidden' });
    await frame.locator('#pdf-page-3 canvas').waitFor();
    assert.equal(await frame.locator('.doc-page-indicator').innerText(), '第 3 / 3 页');
  }
  const saves = await page.evaluate(() => window.saves);
  assert.deepEqual(saves.map(s => s.revision), ['r0', 'r1']);
  const edited = await PDFDocument.load(saves[1].dataBase64);
  assert.equal(edited.getPage(2).getRotation().angle, 180);
  await file('broken.pdf').click();
  await frame.getByText('重试预览').waitFor();
  await file('sample.pdf').click();
  await canvas.waitFor();
  await file('test.png').click();
  await frame.getByText('标注与编辑').click();
  await frame.locator('.is-image canvas[width="120"]').waitFor();
  await frame.getByTitle('顺时针旋转 90°', { exact: true }).click();
  await frame.locator('.doc-viewer-save:enabled').click();
  await frame.locator('.doc-viewer-dirty').waitFor({ state: 'hidden' });
  await frame.locator('.is-image canvas[width="80"]').waitFor();
  assert.equal(await page.evaluate(() => window.saves[2].path), 'test.png');
  assert.equal(await page.evaluate(() => window.saves[2].revision), 'r0');
  assert.deepEqual(errors, []);
  console.log('Attachment recovery, PDF search, consecutive saves and tab switching passed.');
} finally {
  await browser.close();
}
