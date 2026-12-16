import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDefaultStyle,
  PROTOTYPE_META,
  STYLE_FAMILIES,
  validateSlideEntry,
} from '../packages/ppt-studio/extension/presets.mjs';
import { compileSlide } from '../packages/ppt-studio/extension/layout.mjs';
import { remainingPages, visualPlan, promptSheet } from '../packages/ppt-studio/extension/design.mjs';
import { openPptStore } from '../packages/ppt-studio/extension/store.mjs';
import { runBuildAndQa } from '../packages/ppt-studio/extension/builder.mjs';

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-studio-design-'));
  const store = openPptStore(directory);
  t.after(() => {
    store.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return { directory, store };
}
const style = buildDefaultStyle();
const points = {
  id: 'p1',
  prototype: 'points',
  slots: { title: '本周进展', items: ['修复了导出失败', '完成灰度发布'] },
};
const split = { id: 'p2', prototype: 'split', slots: { title: '当前问题', body: '部分客户无法导出文件' } };
test('weak-model input keeps text and converts series aliases, blank and inconsistent pages fail', () => {
  const plan = compileSlide(points, style);
  assert.deepEqual(
    plan.elements
      .filter((e) => e.type === 'text' && e.options.objectName.startsWith('item-head'))
      .map((e) => e.data),
    points.slots.items,
  );
  const fallback = compileSlide(split, style);
  assert.ok(fallback.elements.some((e) => e.data === split.slots.body && e.options.w > 10));
  assert.doesNotMatch(JSON.stringify(fallback.elements), /图示区域|待替换/);
  for (const page of [
    { prototype: 'statement', slots: {} },
    { prototype: 'points', slots: { title: '周报', items: [{}] } },
    { prototype: 'cover', slots: { title: '图示区域' } },
    { prototype: 'table', slots: { title: '数据', headers: ['A', 'B'], rows: [[1]] } },
  ])
    assert.ok(validateSlideEntry(page, 1).length);
  const chart = {
    prototype: 'chart',
    slots: { title: '销售额', categories: ['甲', '乙'], series: [{ name: '销量', data: [2] }] },
  };
  assert.ok(validateSlideEntry(chart, 2).length);
  chart.slots.series[0].data.push(3);
  assert.deepEqual(validateSlideEntry(chart, 2), []);
  assert.deepEqual(
    compileSlide(chart, style).elements.find((e) => e.type === 'chart').data[0].values,
    [2, 3],
  );
});

test('composition, image geometry and bilingual prompts follow actual slots', () => {
  const slide = {
    ...split,
    visuals: [{ subject: '一罐冷萃', subjectEn: 'Iced coffee', image: 'assets/test.png' }],
  };
  const styles = ['warm-editorial', 'business', 'dark-tech'].map((f) => buildDefaultStyle('Arial', f));
  const plans = styles.map((s) => compileSlide(slide, s));
  assert.equal(new Set(plans.map((p) => p.frames[0].ratio)).size, 3);
  for (const plan of plans) {
    const frame = plan.frames[0],
      image = plan.elements.find((e) => e.type === 'image').options;
    for (const key of ['x', 'y', 'w', 'h']) assert.equal(frame.box[key], image[key]);
    assert.ok(frame.prompt.includes(frame.pixels) && frame.prompt.includes(frame.ratio));
    assert.match(frame.english, /Iced coffee/);
  }
  const pair = { ...split, slots: { ...split.slots, visuals: [{ subject: '办公区' }, { subject: '社区' }] } };
  const [a, b] = visualPlan(pair, style, 3);
  assert.ok(a.box.y + a.box.h < b.box.y);
  assert.match(promptSheet([points, pair], style), /P02-01.png[\s\S]+P02-02.png/);
  const metrics = { prototype: 'stats', slots: PROTOTYPE_META.stats.defaultSlots };
  const geometries = styles.map((s) =>
    compileSlide(metrics, s)
      .elements.filter((e) => e.options.objectName.startsWith('item-head'))
      .map((e) => [e.options.x, e.options.y, e.options.w]),
  );
  assert.equal(new Set(geometries.map((g) => JSON.stringify(g))).size, 3);
});

test('trial merge preserves reviewed content, revision and lock guards reject stale operations', (t) => {
  const { store } = fixture(t);
  const { id } = store.createDeck({ title: '测试' });
  const outline = Array.from({ length: 8 }, (_, i) => ({
    id: 'p' + (i + 1),
    title: '标题' + (i + 1),
    prototype: 'statement',
  }));
  const slide = (i) => ({
    id: 'p' + i,
    prototype: 'statement',
    slots: { title: '标题' + i, statement: '已确认的结论' + i },
  });
  store.setOutline(id, { outline, byAgent: true });
  assert.throws(() => store.confirmGate(id, { gate: 'style' }), /大纲/);
  store.confirmGate(id, { gate: 'outline' });
  store.confirmGate(id, { gate: 'style', style });
  const merge = (slides) => store.upsertSlides(id, { mode: 'merge', byAgent: true, slides });
  const trial = merge([slide(8), slide(3), slide(1), slide(4)]);
  assert.deepEqual(
    trial.slides.map((s) => s.id),
    ['p1', 'p3', 'p4', 'p8'],
  );
  assert.throws(() => store.confirmGate(id, { gate: 'trial' }), /检查/);
  const approved = store.saveBuildAndQa(id, {
    qa: { passed: true, deckRevision: trial.revision },
    buildMeta: {},
  });
  assert.equal(approved.revision, trial.revision);
  store.confirmGate(id, { gate: 'trial' });
  const full = merge([
    slide(2),
    slide(5),
    slide(6),
    slide(7),
    { ...slide(3), slots: { statement: '不应覆盖' } },
  ]);
  assert.deepEqual(
    full.slides.map((s) => s.id),
    outline.map((o) => o.id),
  );
  assert.equal(full.slides[2].slots.statement, '已确认的结论3');
  assert.equal(full.qa, null);
  assert.throws(() => store.saveBuildAndQa(id, { qa: approved.qa }), /构建期间/);
  assert.throws(
    () => store.upsertSlides(id, { expectedRevision: trial.revision, slides: [slide(1)] }),
    /更新/,
  );
  store.upsertSlides(id, { mode: 'patch', slides: [{ id: 'p1', slots: { locked: true } }] });
  assert.throws(() => store.upsertSlides(id, { mode: 'patch', byAgent: true, slides: [slide(1)] }), /锁定/);
  assert.throws(() => store.upsertSlides(id, { mode: 'reorder', order: Array(8).fill('p1') }), /重复/);
  const reversed = outline.map((o) => o.id).reverse();
  store.upsertSlides(id, { mode: 'reorder', order: reversed });
  assert.deepEqual(
    merge([slide(3)]).slides.map((s) => s.id),
    reversed,
  );
  const changed = store.confirmGate(id, { gate: 'style', style: buildDefaultStyle('Arial', 'dark-tech') });
  assert.equal(changed.pendingGate, 'trial');
  assert.equal(changed.slides.length, 8);
});

test('long lists paginate without losing items, and invalid edits are atomic', (t) => {
  const { store } = fixture(t),
    { id } = store.createDeck({ sample: true });
  const lines = Array.from({ length: 9 }, (_, i) => '项目 ' + i);
  const deck = store.upsertSlides(id, { slides: [{ ...points, slots: { title: '项目', items: lines } }] });
  assert.deepEqual(
    deck.slides.flatMap((s) => s.slots.items.map((item) => item.heading)),
    lines,
  );
  assert.equal(deck.slides.length, 3);
  assert.equal(remainingPages(deck), deck.outline.length - 1);
  assert.throws(() => store.upsertSlides(id, { slides: [null] }), /结构无效/);
  assert.throws(
    () =>
      store.upsertSlides(id, {
        mode: 'patch',
        slideIndex: 2,
        slides: [{ id: deck.slides[0].id, slots: { title: '错页' } }],
      }),
    /不匹配/,
  );
  assert.throws(
    () => store.upsertSlides(id, { mode: 'patch', slides: [{ slideIndex: 1, slots: { items: [] } }] }),
    /要点/,
  );
  assert.equal(store.getDeck(id).revision, deck.revision);
  const patched = store.upsertSlides(id, {
    mode: 'patch',
    slideIndex: 2,
    slides: [{ slots: { title: '续篇' } }],
  });
  assert.equal(patched.slides[1].slots.title, '续篇');
});

test('actual export retains weak-model text and a table with notes and source on page five', async (t) => {
  const { directory } = fixture(t);
  const table = {
    prototype: 'table',
    slots: {
      title: '试销',
      headers: ['门店', '销量'],
      rows: [['办公区', 36]],
      note: '试销 7 天',
      source: '台账',
    },
  };
  const result = await runBuildAndQa(
    { slides: [points, split, points, split, table], style, revision: 1 },
    directory,
    { renderVisual: false },
  );
  assert.ok(result.buildMeta.pptxBytes > 10000);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'render.json'))).length, 5);
  if (result.qa.structure.available) {
    assert.equal(result.qa.structure.passed, true, JSON.stringify(result.qa.structure));
    assert.match(result.qa.structure.rawText, /完成灰度发布/);
    assert.doesNotMatch(result.qa.structure.rawText, /图示区域/);
    assert.deepEqual(result.qa.structure.textWarnings, []);
  }
});

test('all 21 palettes keep readable contrast and dark-tech preserves dark chrome', () => {
  const relLum = (hex) => {
    const n = parseInt(hex, 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const la = relLum(a),
      lb = relLum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  for (const fam of STYLE_FAMILIES) {
    for (const p of fam.palettes) {
      const s = buildDefaultStyle('PingFang SC', fam.id, p.id);
      const sec = compileSlide({ id: 'sec', prototype: 'section', slots: PROTOTYPE_META.section.defaultSlots }, s);
      for (const el of sec.elements.filter((e) => e.type === 'text')) {
        const min = el.options.fontSize >= 24 ? 3.0 : 4.5;
        assert.ok(
          contrast(el.options.color, sec.background.color) >= min,
          `${fam.id}/${p.id} ${el.options.objectName} low contrast`,
        );
      }
      const tbl = compileSlide({ id: 'tbl', prototype: 'table', slots: PROTOTYPE_META.table.defaultSlots }, s);
      const th = tbl.elements.find((e) => e.type === 'table').data[0][0].options;
      assert.ok(contrast(th.color, th.fill.color) >= 4.5, `${fam.id}/${p.id} table header low contrast`);
      if (fam.id === 'dark-tech') {
        assert.equal(sec.background.color, s.colors.bg);
        const ch = compileSlide({ id: 'ch', prototype: 'chart', slots: PROTOTYPE_META.chart.defaultSlots }, s);
        const chartOpt = ch.elements.find((e) => e.type === 'chart').options;
        assert.equal(chartOpt.catAxisLabelColor, s.colors.text);
        assert.equal(chartOpt.legendColor, s.colors.text);
      }
    }
  }
});
