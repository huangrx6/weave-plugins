import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extMod = await import(pathToFileURL(path.join(ROOT, 'packages/task-board/extension/extension.mjs')).href);

function toolMap(ext) {
  return new Map(ext.durableExtension.tools.map((t) => [t.name, t]));
}

function parseResult(res) {
  assert.ok(Array.isArray(res?.output) && res.output[0]?.type === 'text');
  return JSON.parse(res.output[0].text);
}

function createHarness(startIso = '2026-12-09T02:00:00.000Z') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-task-board-tools-'));
  let tick = Date.parse(startIso);
  const ext = extMod.activate({
    dataDirectory: tmpDir,
    now: () => {
      const d = new Date(tick);
      tick += 1000;
      return d;
    },
  });
  return {
    tmpDir,
    ext,
    tools: toolMap(ext),
    cleanup() {
      ext.cleanup();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('task_board_get single id snapshot matches legacy output verbatim', async () => {
  const h = createHarness('2026-12-09T02:00:00.000Z');
  try {
    const created = parseResult(await h.tools.get('task_board_create').execute({
      title: 'Snapshot Task',
      details: 'A'.repeat(2500),
      status: 'in_progress',
      actualStartAt: null, // Explicitly unknown in the legacy snapshot.
      priority: 'high',
      type: 'feature',
      projects: ['Alpha'],
      note: 'Initial progress note',
    }));
    const id = created.task.id;

    const rawRes = await h.tools.get('task_board_get').execute({ id });
    const parsed = parseResult(rawRes);

    // Exact top-level keys: only task and activities (zero extra keys on legacy single-id call)
    assert.deepEqual(Object.keys(parsed), ['task', 'activities']);
    assert.equal(parsed.task.id, id);
    assert.equal(parsed.task.details.length, 2500);
    assert.equal(parsed.activities.length, 2);

    // Build expected legacy JSON verbatim using known fields and verify byte-for-byte match
    const expectedLegacy = JSON.stringify({
      task: {
        id,
        title: 'Snapshot Task',
        details: 'A'.repeat(2500),
        status: 'in_progress',
        priority: 'high',
        type: 'feature',
        revision: 1,
        archivedAt: null,
        createdAt: '2026-12-09T02:00:00.000Z',
        updatedAt: '2026-12-09T02:00:00.000Z',
        plannedStartAt: null,
        plannedEndAt: null,
        actualStartAt: null,
        actualEndAt: null,
        activityCount: 2,
        latestNote: 'Initial progress note',
        projects: ['Alpha'],
      },
      activities: parsed.activities.map((a) => ({
        id: a.id,
        taskId: id,
        kind: a.kind,
        fromStatus: a.fromStatus,
        toStatus: a.toStatus,
        body: a.body,
        createdAt: '2026-12-09T02:00:00.000Z',
      })),
    });
    assert.equal(rawRes.output[0].text, expectedLegacy);
  } finally {
    h.cleanup();
  }
});

test('task_board_list omits details by default and truncates details at 399 / 400 / 401 chars', async () => {
  const h = createHarness();
  try {
    await h.tools.get('task_board_create').execute({
      tasks: [
        { title: 'Empty', details: '' },
        { title: 'Len399', details: '中'.repeat(399), note: '短进展' },
        { title: 'Len400', details: '中'.repeat(400), note: '注'.repeat(150) },
        { title: 'Len401', details: '中'.repeat(401), note: '注'.repeat(151) },
      ],
    });

    // Default list: no details field, exposes hasDetails / activityCount / truncated latestNote
    const defaultList = parseResult(await h.tools.get('task_board_list').execute({}));
    assert.equal(defaultList.tasks.length, 4);
    assert.equal(defaultList.limitApplied, 20);
    assert.equal(defaultList.limitClamped, undefined);
    for (const item of defaultList.tasks) {
      assert.equal(Object.hasOwn(item, 'details'), false);
      assert.equal(typeof item.hasDetails, 'boolean');
      assert.equal(typeof item.activityCount, 'number');
    }
    const byTitleDefault = new Map(defaultList.tasks.map((t) => [t.title, t]));
    assert.equal(byTitleDefault.get('Empty').hasDetails, false);
    assert.equal(byTitleDefault.get('Len399').hasDetails, true);
    assert.equal(byTitleDefault.get('Len400').latestNote.length, 150);
    assert.equal(byTitleDefault.get('Len400').latestNoteTruncated, undefined);
    assert.equal(byTitleDefault.get('Len401').latestNote.length, 150);
    assert.equal(byTitleDefault.get('Len401').latestNoteTruncated, true);

    // includeDetails: true boundary checks at 399 / 400 / 401
    const withDetails = parseResult(await h.tools.get('task_board_list').execute({ includeDetails: true }));
    const byTitle = new Map(withDetails.tasks.map((t) => [t.title, t]));

    assert.equal(byTitle.get('Len399').details.length, 399);
    assert.equal(byTitle.get('Len399').detailsTruncated, undefined);

    assert.equal(byTitle.get('Len400').details.length, 400);
    assert.equal(byTitle.get('Len400').detailsTruncated, undefined);

    assert.equal(byTitle.get('Len401').details.length, 400);
    assert.equal(byTitle.get('Len401').detailsTruncated, true);
    assert.ok(withDetails.hint && withDetails.hint.includes('task_board_get'));
  } finally {
    h.cleanup();
  }
});

test('task_board_list limit validation (0, 51), includeNotes caps, and combined details+notes cap (20)', async () => {
  const h = createHarness();
  try {
    // Create 55 tasks
    for (let batch = 0; batch < 3; batch += 1) {
      const size = batch < 2 ? 20 : 15;
      await h.tools.get('task_board_create').execute({
        tasks: Array.from({ length: size }, (_, i) => ({
          title: `Task ${batch * 20 + i + 1}`,
          details: 'd'.repeat(20),
        })),
      });
    }

    // Add 5 notes (one over 150 chars) to the newest task
    const firstPage = parseResult(await h.tools.get('task_board_list').execute({ limit: 1 }));
    const targetId = firstPage.tasks[0].id;
    for (let i = 1; i <= 5; i += 1) {
      await h.tools.get('task_board_add_note').execute({
        taskId: targetId,
        body: i === 5 ? 'N'.repeat(160) : `Note ${i}`,
      });
    }

    // limit = 0 must reject
    await assert.rejects(
      () => h.tools.get('task_board_list').execute({ limit: 0 }),
      /limit/,
    );

    // limit = 51 clamps to 50 and reports limitApplied + limitClamped + hint
    const clamped50 = parseResult(await h.tools.get('task_board_list').execute({ limit: 51 }));
    assert.equal(clamped50.limitApplied, 50);
    assert.equal(clamped50.limitClamped, true);
    assert.equal(clamped50.tasks.length, 50);
    assert.equal(clamped50.hasMore, true);
    assert.equal(clamped50.nextOffset, 50);
    assert.ok(clamped50.hint && clamped50.hint.includes('50'));

    // includeNotes caps at 3 notes per task and 150 chars per note
    const withNotes = parseResult(await h.tools.get('task_board_list').execute({
      limit: 5,
      includeNotes: true,
    }));
    const enriched = withNotes.tasks.find((t) => t.id === targetId);
    assert.equal(enriched.notes.length, 3);
    assert.equal(enriched.hasMoreNotes, true);
    assert.equal(enriched.notes[0].body.length, 150);
    assert.equal(enriched.notes[0].truncated, true);

    // includeDetails + includeNotes clamps limit from 30 -> 20
    const bothClamped = parseResult(await h.tools.get('task_board_list').execute({
      limit: 30,
      includeDetails: true,
      includeNotes: true,
    }));
    assert.equal(bothClamped.limitApplied, 20);
    assert.equal(bothClamped.limitClamped, true);
    assert.equal(bothClamped.tasks.length, 20);
    assert.ok(bothClamped.hint && bothClamped.hint.includes('20'));
  } finally {
    h.cleanup();
  }
});

test('task_board_list enforces total output budget and preserves lossless pagination', async () => {
  const h = createHarness();
  try {
    // 50 tasks each with 400-char details and 150-char latestNote (~900 chars JSON each => ~45k > 24k budget)
    for (let batch = 0; batch < 2; batch += 1) {
      await h.tools.get('task_board_create').execute({
        tasks: Array.from({ length: 25 }, (_, i) => ({
          title: `Budget Task ${batch * 25 + i + 1}`,
          details: 'B'.repeat(400),
          note: 'P'.repeat(150),
          projects: ['ProjectAlpha', 'ProjectBeta'],
        })),
      });
    }

    const page1 = parseResult(await h.tools.get('task_board_list').execute({
      limit: 50,
      includeDetails: true,
    }));
    assert.equal(page1.budgetTruncated, true);
    assert.equal(page1.hasMore, true);
    assert.ok(page1.tasks.length > 0 && page1.tasks.length < 50);
    assert.equal(page1.nextOffset, page1.tasks.length);
    assert.ok(page1.hint && page1.hint.includes(`offset=${page1.nextOffset}`));

    // Paginate to completion and confirm all 50 unique tasks are retrieved
    const seenIds = new Set(page1.tasks.map((t) => t.id));
    let offset = page1.nextOffset;
    while (offset !== null) {
      const next = parseResult(await h.tools.get('task_board_list').execute({
        limit: 50,
        offset,
        includeDetails: true,
      }));
      for (const task of next.tasks) seenIds.add(task.id);
      offset = next.nextOffset;
    }
    assert.equal(seenIds.size, 50);
  } finally {
    h.cleanup();
  }
});

test('task_board_get batch ids edge cases, details/activity truncation, activityLimit (0, 100, 101), and budget', async () => {
  const h = createHarness();
  try {
    const missingUuid = '00000000-0000-4000-8000-000000000099';
    const createdBatch = parseResult(await h.tools.get('task_board_create').execute({
      tasks: Array.from({ length: 25 }, (_, i) => ({
        title: `Batch ${i + 1}`,
        details: i === 0 ? 'D'.repeat(2500) : 'E'.repeat(1900),
      })),
    }));
    const allIds = createdBatch.tasks.map((t) => t.id);
    const id0 = allIds[0];
    const id1 = allIds[1];

    // Add 105 notes to id0 (newest note has 250 chars) so we can test 0, 20, 100, 101
    for (let i = 1; i <= 105; i += 1) {
      await h.tools.get('task_board_add_note').execute({
        taskId: id0,
        body: i === 105 ? 'X'.repeat(250) : `Log entry ${i}`,
      });
    }

    // Empty ids rejects
    await assert.rejects(() => h.tools.get('task_board_get').execute({ ids: [] }), /ids/);

    // > 25 ids rejects
    await assert.rejects(
      () => h.tools.get('task_board_get').execute({ ids: [...allIds, missingUuid] }),
      /25/,
    );

    // Neither id nor ids rejects
    await assert.rejects(() => h.tools.get('task_board_get').execute({}), /id/);

    // Both id and ids rejects
    await assert.rejects(
      () => h.tools.get('task_board_get').execute({ id: id0, ids: [id1] }),
      /不能同时/,
    );

    // Duplicate IDs + missing ID + batch truncation (details 2000 chars, default 20 activities, body 200 chars)
    const batchRes = parseResult(await h.tools.get('task_board_get').execute({
      ids: [id0, id1, id0, missingUuid],
    }));
    assert.deepEqual(batchRes.missingIds, [missingUuid]);
    assert.equal(batchRes.items.length, 2);
    assert.equal(batchRes.items[0].task.id, id0);
    assert.equal(batchRes.items[1].task.id, id1);
    assert.equal(batchRes.activityLimitApplied, 20);
    assert.equal(batchRes.activityLimitClamped, undefined);
    assert.equal(batchRes.items[0].task.details.length, 2000);
    assert.equal(batchRes.items[0].detailsTruncated, true);
    assert.equal(batchRes.items[1].task.details.length, 1900);
    assert.equal(batchRes.items[1].detailsTruncated, undefined);
    assert.equal(batchRes.items[0].activities.length, 20);
    assert.equal(batchRes.items[0].hasMoreActivities, true);
    assert.equal(batchRes.items[0].activities[0].body.length, 200);
    assert.equal(batchRes.items[0].activities[0].bodyTruncated, true);
    assert.ok(batchRes.hint && batchRes.hint.includes('task_board_get({ id })'));

    // activityLimit = 0 in batch mode
    const limit0 = parseResult(await h.tools.get('task_board_get').execute({
      ids: [id0],
      activityLimit: 0,
    }));
    assert.equal(limit0.activityLimitApplied, 0);
    assert.equal(limit0.items[0].activities.length, 0);
    assert.equal(limit0.items[0].hasMoreActivities, true);

    // activityLimit = 100 in batch mode (not clamped)
    const limit100 = parseResult(await h.tools.get('task_board_get').execute({
      ids: [id0],
      activityLimit: 100,
    }));
    assert.equal(limit100.activityLimitApplied, 100);
    assert.equal(limit100.activityLimitClamped, undefined);
    assert.equal(limit100.items[0].activities.length, 100);
    assert.equal(limit100.items[0].hasMoreActivities, true);

    // activityLimit = 101 in batch mode clamps to 100 and reports it
    const limit101 = parseResult(await h.tools.get('task_board_get').execute({
      ids: [id0],
      activityLimit: 101,
    }));
    assert.equal(limit101.activityLimitApplied, 100);
    assert.equal(limit101.activityLimitClamped, true);
    assert.equal(limit101.items[0].activities.length, 100);
    assert.ok(limit101.hint && limit101.hint.includes('100'));

    // activityLimit = 0, 100, 101 on single id mode
    const single0 = parseResult(await h.tools.get('task_board_get').execute({ id: id0, activityLimit: 0 }));
    assert.equal(single0.activities.length, 0);
    assert.equal(single0.hasMoreActivities, true);
    assert.equal(single0.activityLimitApplied, 0);

    const single100 = parseResult(await h.tools.get('task_board_get').execute({ id: id0, activityLimit: 100 }));
    assert.equal(single100.activities.length, 100);
    assert.equal(single100.hasMoreActivities, true);
    assert.equal(single100.activityLimitApplied, 100);
    assert.equal(single100.activityLimitClamped, undefined);

    const single101 = parseResult(await h.tools.get('task_board_get').execute({ id: id0, activityLimit: 101 }));
    assert.equal(single101.activities.length, 100);
    assert.equal(single101.activityLimitApplied, 100);
    assert.equal(single101.activityLimitClamped, true);
    assert.ok(single101.hint && single101.hint.includes('100'));

    // Output budget check: 25 tasks with ~1900-char details (~55k > 40k budget) triggers remainingIds
    const budgetBatch = parseResult(await h.tools.get('task_board_get').execute({
      ids: allIds,
      activityLimit: 0,
    }));
    assert.equal(budgetBatch.budgetTruncated, true);
    assert.equal(budgetBatch.hasMore, true);
    assert.ok(budgetBatch.remainingIds.length > 0);
    assert.equal(budgetBatch.items.length + budgetBatch.remainingIds.length, 25);
    assert.ok(budgetBatch.hint && budgetBatch.hint.includes('remainingIds'));

    const restBatch = parseResult(await h.tools.get('task_board_get').execute({
      ids: budgetBatch.remainingIds,
      activityLimit: 0,
    }));
    assert.equal(restBatch.hasMore, false);
    assert.equal(budgetBatch.items.length + restBatch.items.length, 25);
  } finally {
    h.cleanup();
  }
});

test('task_board_summary reports plannedTotal, plannedTruncated, hasMore, and hint when planned > 12', async () => {
  const h = createHarness('2026-12-09T02:00:00.000Z');
  try {
    // First test <= 12 planned tasks
    await h.tools.get('task_board_create').execute({
      tasks: Array.from({ length: 5 }, (_, i) => ({
        title: `Small Plan ${i + 1}`,
        status: 'todo',
      })),
    });
    const smallSummary = parseResult(await h.tools.get('task_board_summary').execute({
      from: '2026-12-09',
      to: '2026-12-09',
    }));
    assert.equal(smallSummary.stats.plannedCount, 5);
    assert.equal(smallSummary.stats.plannedTotal, 5);
    assert.equal(smallSummary.stats.plannedTruncated, false);
    assert.equal(smallSummary.hasMore, false);
    assert.equal(smallSummary.hint, undefined);

    // Add 10 more todo/in_progress tasks => 15 total (> 12)
    await h.tools.get('task_board_create').execute({
      tasks: Array.from({ length: 10 }, (_, i) => ({
        title: `Extra Plan ${i + 1}`,
        status: i % 2 === 0 ? 'in_progress' : 'todo',
        details: i === 0 ? 'S'.repeat(500) : '',
      })),
    });
    const largeSummary = parseResult(await h.tools.get('task_board_summary').execute({
      from: '2026-12-09',
      to: '2026-12-09',
    }));
    assert.equal(largeSummary.planned.length, 12);
    assert.equal(largeSummary.stats.plannedCount, 12);
    assert.equal(largeSummary.stats.plannedTotal, 15);
    assert.equal(largeSummary.stats.plannedTruncated, true);
    assert.equal(largeSummary.hasMore, true);
    assert.ok(largeSummary.hint && largeSummary.hint.includes('15'));
    assert.ok(largeSummary.hint.includes('task_board_list'));

    // Also verify details truncation inside summary (400-char cap)
    const longItem = largeSummary.planned.find((t) => t.title === 'Extra Plan 1');
    assert.ok(longItem);
    assert.equal(longItem.details.length, 400);
    assert.equal(longItem.detailsTruncated, true);
  } finally {
    h.cleanup();
  }
});

test('summary counts a blocked task with progress once per section and project', async (t) => {
  const h = createHarness();
  t.after(h.cleanup);
  await h.tools.get('task_board_create').execute({
    title: '排查阻塞', status: 'blocked', note: '排查中', projects: ['Alpha', 'constructor'],
  });
  const { stats } = parseResult(await h.tools.get('task_board_summary').execute({ from: 'today', to: 'today' }));
  for (const project of ['Alpha', 'constructor']) {
    assert.deepEqual(stats.byProject[project], { completed: 0, progressed: 1, blocked: 1 });
  }
});

test('direct creation in active and completed columns records the transition time', t => {
  const h = createHarness();
  t.after(h.cleanup);
  const source = h.ext.dataSources['board-data'];
  for (const [status, field] of [['in_progress', 'actualStartAt'], ['done', 'actualEndAt']]) {
    const task = source.invoke({}, 'createTask', { title: '直接添加', status });
    assert.equal(task[field], task.createdAt);
    const backdated = source.invoke({}, 'createTask', { title: '补录', status, [field]: '2026-12-02T00:00:30.000Z' });
    assert.equal(backdated[field], '2026-12-02T00:00:30.000Z');
  }
});

test('historical reports cover direct creation in done or blocked without inventing actual dates', t => {
  const h = createHarness('2026-12-09T12:05:00.000Z');
  t.after(h.cleanup);
  const source = h.ext.dataSources['board-data'];
  const run = (method, args) => source.invoke({}, method, args);
  const legacy = run('createTask', { title: '旧版已完成', status: 'done', actualEndAt: null });
  const reopened = run('createTask', { title: '当天重新打开', status: 'done', actualEndAt: null });
  run('reopenTask', { id: reopened.id, revision: reopened.revision });
  const blocked = run('createTask', { title: '直接受阻', status: 'blocked' });
  run('createTask', { title: '补录上月', status: 'done', actualEndAt: '2026-11-01T12:00:00.000Z' });
  const day = new Date(legacy.createdAt);
  const from = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const report = run('summarizePeriod', { from, to: from });
  assert.deepEqual(report.completed.map(t => t.id), [legacy.id]);
  assert.equal(report.completed[0].actualEndAt, null);
  assert.ok(report.progressed.some(t => t.id === blocked.id));
  assert.ok(report.blocked.some(t => t.id === blocked.id));
});

test('archive from a filtered column includes unloaded matches only and rejects a stale set atomically', t => {
  const h = createHarness();
  t.after(h.cleanup);
  const source = h.ext.dataSources['board-data'];
  const run = (method, args) => source.invoke({}, method, args);
  const create = (title, project = 'A') => run('createTask', { title, projects: [project], status: 'done' });
  const a = create('验收接口'), b = create('验收页面'), other = create('验收接口', 'B'), unrelated = create('测试');
  const filter = { project: 'A', search: '验收', perColumn: true, columnLimits: { done: 1 } };
  const current = () => source.read({ viewParams: filter }).viewData.columns.done;
  const initial = current();
  assert.equal(initial.total, 2);
  assert.equal(initial.tasks.length, 1);
  assert.ok(initial.archiveRevision);
  run('updateTask', { id: b.id, revision: b.revision, fields: { details: '已核对' } });
  assert.throws(() => run('archiveDone', { filter, revision: initial.archiveRevision }), /变化/);
  assert.equal(current().total, 2);
  assert.throws(() => run('archiveDone', {}), /变化/);
  const { archivedIds } = run('archiveDone', { filter, revision: current().archiveRevision });
  assert.deepEqual(new Set(archivedIds), new Set([a.id, b.id]));
  for (const task of [other, unrelated]) assert.equal(run('getTaskDetail', { id: task.id }).task.archivedAt, null);
  assert.equal(current().total, 0);
});

test('shared status labels match control center and tool schemas', t => {
  const h = createHarness();
  t.after(h.cleanup);
  const source = h.ext.dataSources['board-data'];
  const labels = { todo: '待办', in_progress: '进行中', blocked: '受阻', done: '已完成' };
  for (const status of Object.keys(labels)) source.invoke({}, 'createTask', { title: status, status });
  const { items } = source.read({ viewParams: { surface: 'control-center' } }).viewData;
  assert.deepEqual(Object.fromEntries(items.map(item => [item.title, item.detail])), labels);
  for (const tool of ['task_board_list', 'task_board_create', 'task_board_update']) {
    const schema = h.tools.get(tool).parameters.properties.status;
    assert.deepEqual(schema.enum, Object.keys(labels));
    for (const [key, label] of Object.entries(labels)) assert.ok(schema.description.includes(key + '（' + label + '）'));
  }
});

test('conversation proposals stay outside tasks until the panel accepts them exactly once', async t => {
  const h = createHarness();
  t.after(() => h.cleanup());
  const create = async args => parseResult(await h.tools.get('task_board_create').execute(args));
  const board = h.ext.dataSources['board-data'];
  const snapshot = () => board.read({ viewParams: {} }).viewData;
  const resolve = (id, action) => board.invoke({}, 'resolveDraft', { id, action });
  const a = { title: '核对交付', projects: ['订单', '接口'], priority: 'high', plannedEndAt: '2026-12-10T10:00:00Z' };
  const b = { title: '整理会议纪要' };
  assert.deepEqual(await create({ draft: true, tasks: [a, b, a] }), { createdCount: 0, proposedCount: 2, skippedCount: 1 });
  assert.equal(snapshot().total, 0);
  assert.equal(parseResult(await h.tools.get('task_board_list').execute({})).tasks.length, 0);
  const [draftA, draftB] = snapshot().drafts;
  const other = extMod.activate({ dataDirectory: h.tmpDir });
  t.after(() => other.cleanup());
  assert.deepEqual(other.dataSources['board-data'].read({ viewParams: {} }).viewData.drafts, [draftA, draftB]);
  const task = resolve(draftA.id, 'accept');
  assert.equal(task.status, 'todo');
  assert.equal(task.priority, 'high');
  assert.equal(task.plannedEndAt, '2026-12-10T10:00:00.000Z');
  assert.throws(() => other.dataSources['board-data'].invoke({}, 'resolveDraft', { id: draftA.id, action: 'accept' }), /已处理/);
  assert.equal((await create({ draft: true, ...a })).skippedCount, 1);
  await create(b);
  assert.throws(() => resolve(draftB.id, 'accept'), /同名任务/);
  assert.equal(snapshot().drafts.length, 1);
  assert.equal(resolve(draftB.id, 'dismiss'), null);
  assert.equal(snapshot().drafts.length, 0);
  assert.equal(snapshot().total, 2);
  await assert.rejects(create({ draft: true, tasks: [{ title: '暂存' }, { title: '错误', status: 'done' }] }), /待办/);
  assert.equal(snapshot().drafts.length, 0);
});

test('automatic follow-ups require opt-in, only read the final answer, and never commit tasks', async t => {
  const h = createHarness();
  t.after(() => h.cleanup());
  const data = h.ext.dataSources['board-data'];
  const hook = h.ext.durableExtension.hooks[0];
  const after = hook.handlers.afterRun;
  const run = { reason: 'answer', answer: 81 };
  const entry = { model: [
    { role: 'user', content: [{ type: 'text', text: '- [ ] 用户消息' }] },
    { role: 'assistant', content: [
      { type: 'thinking', text: '- [ ] 私有思考' },
      { type: 'text', text: [
        '- 普通段落', '- [ ] 复核预算', '- [x] 完成的任务',
        '### 下一步', '1. **发布公告**', '2. 复核预算', '- [X] 确认结束',
        '~~~txt', '- [ ] 样例', '~~~', '> - [ ] 引用', '    - [ ] 代码',
        '### 其他', '- 普通列表', '- [ ] 已在看板',
      ].join('\n') },
    ] },
  ] };
  let reads = 0;
  const api = { entry: async id => { reads++; assert.equal(id, 81); return entry; } };
  await after(run, api, {});
  assert.equal(reads, 0);
  data.invoke({}, 'createTask', { title: '已在看板', projects: ['项目'] });
  data.invoke({}, 'setAutoSuggestions', { enabled: true });
  await after({ reason: 'terminate' }, api, {});
  assert.equal(reads, 0);
  assert.equal(await after(run, api, {}), undefined);
  await after(run, api, {});
  assert.equal(reads, 2);
  const snapshot = data.read({}).viewData;
  assert.equal(snapshot.total, 1);
  assert.deepEqual(snapshot.drafts.map(d => d.title), ['复核预算', '发布公告']);
  assert.ok(snapshot.drafts.every(d => !d.details && !d.plannedEndAt));
  const pending = Promise.withResolvers();
  const running = after(run, { entry: () => pending.promise }, {});
  data.invoke({}, 'setAutoSuggestions', { enabled: false });
  pending.resolve({ model: [{ role: 'assistant', content: [{ type: 'text', text: '- [ ] 关闭后' }] }] });
  await running;
  assert.equal(data.read({}).viewData.drafts.length, 2);
});
