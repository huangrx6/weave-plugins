import assert from 'node:assert/strict';
import { activate } from '../../packages/task-board/extension/extension.mjs';
import { withPanel } from './plugin-host.mjs';

await withPanel('task-board', 'board-data', activate, async host => {
  const { panel, data, calls } = host;
  const plannedStartAt = '2026-10-11T12:33:45.023Z';
  const { id } = data.invoke({}, 'createTask', { title: '任务原名', plannedStartAt });
  const detail = () => data.invoke({}, 'getTaskDetail', { id });
  const other = fields => data.invoke({}, 'updateTask', { id, revision: detail().task.revision, fields });
  const dialog = panel.locator('dialog');
  const save = panel.locator('#tb-ed-save');
  const title = panel.locator('#tb-ed-title');
  const open = async () => {
    await panel.locator('.tb-card-title').first().click();
    await panel.locator('.tb-activity-item').first().waitFor();
  };
  await host.start();
  await open();
  await panel.locator('#tb-ed-status').click();
  await panel.getByRole('option', { name: '受阻', exact: true }).waitFor();
  await panel.getByRole('option', { name: '进行中' }).click();
  await panel.locator('#tb-ed-note').fill('交付前检查');
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(detail().task.actualStartAt, detail().task.updatedAt);
  assert.equal(detail().task.latestNote, '交付前检查');
  assert.equal(detail().task.plannedStartAt, plannedStartAt);
  assert.deepEqual(calls.find(c => c.method === 'updateTask').params.fields, { status: 'in_progress', note: '交付前检查' });

  await host.refresh();
  await open();
  await title.fill('本地标题');
  other({ details: '远端描述' });
  await panel.locator('#tb-ed-note').fill('进展二');
  await panel.locator('#tb-ed-note-submit').click();
  await panel.getByText('进展二', { exact: true }).waitFor();
  assert.equal(await title.inputValue(), '本地标题');
  assert.equal(await panel.locator('#tb-ed-details').inputValue(), '远端描述');
  other({ title: '其他窗口标题' });
  await save.click();
  await panel.locator('#tb-ed-latest').waitFor();
  assert.equal(await save.isDisabled(), true);
  assert.match(await panel.locator('.tb-conflict-values').innerText(), /其他窗口标题/);
  assert.equal(await title.inputValue(), '本地标题');
  await panel.locator('#tb-ed-latest').click();
  assert.equal(await title.inputValue(), '其他窗口标题');
  await title.fill('我确认的标题');
  other({ title: '新冲突' });
  await save.click();
  await panel.locator('#tb-ed-mine').click();
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(detail().task.title, '我确认的标题');
  assert.equal(detail().task.details, '远端描述');

  // The host can publish a snapshot before acknowledging a pending create.
  const wait = Promise.withResolvers();
  host.invoke = async (method, args) => {
    const result = data.invoke({}, method, args);
    if (method === 'createTask') { await host.refresh(); await wait.promise; }
    return result;
  };
  const quick = panel.locator('[data-quick="todo"] input');
  await quick.fill('只创建一次');
  await quick.press('Enter');
  await panel.getByText('只创建一次', { exact: true }).waitFor();
  assert.equal(await quick.isDisabled(), true);
  wait.resolve();
  await panel.locator('[data-quick="todo"] input:enabled').waitFor();
  assert.equal(await quick.inputValue(), '');
  assert.equal(calls.filter(c => c.method === 'createTask').length, 1);

  // The bulk project field is rendered only while multi-select is active.
  await panel.getByRole('button', { name: '多选', exact: true }).click();
  await panel.getByRole('checkbox', { name: '选择 只创建一次' }).check();
  await panel.locator('#bulk-field').click();
  await panel.getByRole('option', { name: /新建项目/ }).click();
  const apply = panel.locator('[data-bulk]');
  assert.equal(await apply.isDisabled(), true);
  await panel.locator('#bulk-new').fill('测试项目');
  await apply.click();
  await panel.locator('[data-bulk]').waitFor({ state: 'hidden' });
  assert.equal(calls.find(call => call.method === 'batchUpdate').params.value, '测试项目');

  const addDone = title => data.invoke({}, 'createTask', { title, status: 'done' });
  const a = addDone('归档目标'), b = addDone('其他项目');
  await host.refresh();
  await panel.locator('#tb-board-search').fill('归档目标');
  const archived = Promise.withResolvers();
  host.invoke = (method, args) => {
    const result = data.invoke({}, method, args);
    if (method === 'archiveDone') archived.resolve(result);
    return result;
  };
  await panel.getByRole('button', { name: '归档本列全部 1 项' }).click();
  assert.equal((await archived.promise).archivedCount, 1);
  assert.ok(data.invoke({}, 'getTaskDetail', { id: a.id }).task.archivedAt);
  assert.equal(data.invoke({}, 'getTaskDetail', { id: b.id }).task.archivedAt, null);
});

await withPanel('task-board', 'board-data', async ctx => {
  const ext = activate(ctx);
  const create = ext.durableExtension.tools.find(t => t.name === 'task_board_create');
  await create.execute({ draft: true, tasks: [
    { title: '跟进订单', details: '<b>仅文本</b>' }, { title: '整理记录' },
  ] });
  return ext;
}, async ({ panel, data, start }) => {
  await start();
  await panel.locator('#tb-ai-summary-btn').click();
  await panel.getByRole('menuitem', { name: '自动提取待办 · 已关闭' }).click();
  assert.equal(data.read({}).viewData.autoSuggestions, false);
  await panel.getByRole('button', { name: '开启自动提取' }).click();
  await panel.locator('.tb-suggestion-dialog').waitFor({ state: 'detached' });
  assert.equal(data.read({}).viewData.autoSuggestions, true);
  await panel.getByText('待确认的任务建议 · 2').click();
  await panel.getByText('<b>仅文本</b>').waitFor();
  await panel.getByRole('button', { name: '采纳' }).first().click();
  await panel.locator('.tb-card-title').filter({ hasText: '跟进订单' }).waitFor();
  await panel.getByRole('button', { name: '忽略' }).click();
  await panel.locator('#tb-drafts').waitFor({ state: 'hidden' });
  assert.equal(data.read({ viewParams: {} }).viewData.total, 1);
});

await withPanel('task-board', 'board-data', ctx => activate(ctx, { notify: (_rows, failed) => failed() }), async host => {
  const { panel, data } = host;
  const task = data.invoke({}, 'createTask', { title: '跟进登录', plannedEndAt: '2020-01-01T12:00:00Z' });
  await host.start();
  await panel.locator('.tb-card-title').first().click();
  await panel.locator('#tb-ed-recurrence').click();
  await panel.getByRole('option', { name: '每周' }).click();
  await panel.locator('#tb-ed-reminder').click();
  await panel.getByRole('option', { name: '提前 15 分钟' }).click();
  await panel.locator('#tb-ed-save').click();
  await panel.locator('dialog').waitFor({ state: 'hidden' });
  const current = data.invoke({}, 'getTaskDetail', { id: task.id }).task;
  assert.equal(current.recurrence, 'weekly');
  assert.equal(current.reminder, '15m');
  for (let n = 0; n < 40 && !data.read({}).viewData.alerts.length; n++) await new Promise(resolve => setTimeout(resolve, 25));
  await host.refresh();
  await panel.getByText('每周重复').waitFor();
  await panel.getByRole('button', { name: '知道了' }).click();
  await panel.locator('#tb-alerts').waitFor({ state: 'hidden' });
  data.invoke({}, 'updateTask', { id: current.id, revision: current.revision, fields: { status: 'done' } });
  await host.refresh();
  await panel.locator('.tb-column[data-status="done"] .tb-card-title').first().click();
  await panel.getByText('已生成下一期，请在下一期调整重复设置。').waitFor();
});
