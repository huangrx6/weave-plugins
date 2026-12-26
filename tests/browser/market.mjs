import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', route => route.abort());
  await page.goto(new URL('../../site/index.html', import.meta.url).href);
  for (const name of ['task-board', 'notes-library', 'asset-library', 'excalidraw', 'keep-awake']) {
    const tab = page.locator('.tk-tab').filter({ has: page.locator('[data-open-plugin="studio.' + name + '"]') });
    await tab.locator('.tk-tab-head').click();
    await tab.locator('.plugin-access summary').click();
    await tab.locator('.plugin-access dd').first().waitFor();
    await tab.locator('[data-open-plugin]').click();
    const drawer = page.locator('#detailDrawer');
    const access = drawer.locator('.plugin-access');
    assert.equal(await access.locator('dd').count(), 3);
    assert.match(await access.innerText(), /agent\.tools/);
    if (name === 'keep-awake') assert.match(await access.innerText(), /管理员/);
    assert.ok(await drawer.locator('a[download]').getAttribute('href'));
    await drawer.locator('#closeDrawerBtn').click();
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
