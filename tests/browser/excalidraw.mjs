import assert from 'node:assert/strict';
import { activate } from '../../packages/excalidraw/extension/extension.mjs';
import { withPanel } from './plugin-host.mjs';

await withPanel('excalidraw', 'scene', activate, async host => {
  const { panel, data, calls } = host;
  const { boardId } = data.invoke({}, 'createBoard', { title: '保存测试' });
  let rejectNext = true;
  host.invoke = (method, params) => {
    if (method === 'save' && rejectNext) {
      rejectNext = false;
      throw new Error('暂时无法写入');
    }
    return data.invoke({}, method, params);
  };
  const assets = [];
  host.page.on('request', req => {
    if (['font', 'script'].includes(req.resourceType())) assets.push(req.resourceType());
  });
  await host.start();
  await panel.locator('.g-open').waitFor();
  assert.deepEqual(assets, ['script'], 'gallery only needs the entry script and no fonts');
  await panel.locator('.g-open').click();
  await panel.getByLabel('画板外观', { exact: true }).click();
  assert.ok(assets.filter(type => type === 'script').length > 1);
  await panel.getByLabel('暖白', { exact: true }).click();
  await panel.getByText('重试保存').click();
  await panel.getByLabel('返回画板列表').click();
  await panel.locator('.g-open').waitFor();
  const saves = calls.filter(c => c.method === 'save');
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[0].params, saves[1].params);
  const board = data.invoke({}, 'selectBoard', { boardId });
  assert.equal(board.revision, 1);
  assert.equal(board.scene.appState.viewBackgroundColor, '#fff7e6');
});
