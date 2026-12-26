// Run browser checks with playwright-core on NODE_PATH and a local CHROMIUM_PATH.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function withPanel(name, source, activate, check) {
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const dataDirectory = mkdtempSync(join(tmpdir(), 'weave-panel-'));
  const ui = new URL('../../packages/' + name + '/extension/ui/', import.meta.url);
  let ext;
  try {
    ext = await activate({ dataDirectory });
    const data = ext.dataSources[source];
    // Leave space below the sandbox for pointer input near the bottom of a long panel.
    const page = await browser.newPage({ viewport: { width: 1280, height: 910 } });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://plugin.local') return route.abort();
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html',
        body: '<iframe width="1200" height="680" sandbox="allow-scripts allow-downloads" src="/index.html"></iframe>',
      });
      const asset = new URL(url.pathname.slice(1), ui);
      assert.ok(asset.href.startsWith(ui.href));
      return route.fulfill({ path: fileURLToPath(asset), headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    const calls = [];
    let params = {};
    const host = {
      page, calls, data,
      panel: page.frameLocator('iframe'),
      async refresh() {
        const snapshot = await data.read({ viewParams: params });
        await page.evaluate(payload => window.send({ type: 'host:snapshot', data: payload }), snapshot.viewData);
      },
      invoke: (method, args) => data.invoke({}, method, args),
      start: () => page.goto('https://plugin.local/'),
    };
    await page.exposeFunction('bridge', async msg => {
      if (msg.type === 'view:query' || msg.type === 'view:ready') {
        params = msg.params || {};
        await host.refresh();
      } else if (msg.type === 'view:invoke') {
        calls.push(msg);
        try {
          return { ok: true, result: await host.invoke(msg.method, msg.params) };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      }
    });
    await page.addInitScript(() => {
      if (window.parent !== window) return;
      window.send = msg => document.querySelector('iframe').contentWindow.postMessage({
        protocol: 'pi-studio:ext-view:v1', invocable: true, ...msg,
      }, '*');
      window.addEventListener('message', async ({ data }) => {
        if (data?.type === 'view:ready') window.send({ type: 'host:context', theme: 'dark' });
        const reply = await window.bridge(data);
        if (reply) window.send({ type: 'host:response', requestId: data.requestId, ...reply });
      });
    });
    try { await check(host); } catch (e) { if (errors.length) console.error(errors); throw e; }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    ext?.cleanup?.();
    rmSync(dataDirectory, { recursive: true, force: true });
  }
}
