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
import { galleryPage, interiorOptions } from '../packages/ppt-studio/extension/gallery.mjs';
import { paginate, remainingPages, visualPlan, promptSheet, trainingTiming } from '../packages/ppt-studio/extension/design.mjs';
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
    qa: { passed: true, visual: { checked: true, passed: true }, deckRevision: trial.revision },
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

test('all palettes keep readable contrast and dark-tech preserves dark chrome', () => {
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
      const sec = compileSlide(
        { id: 'sec', prototype: 'section', slots: PROTOTYPE_META.section.defaultSlots },
        s,
      );
      for (const el of sec.elements.filter((e) => e.type === 'text')) {
        const min = el.options.fontSize >= 24 ? 3.0 : 4.5;
        assert.ok(
          contrast(el.options.color, sec.background.color) >= min,
          `${fam.id}/${p.id} ${el.options.objectName} low contrast`,
        );
      }
      const tbl = compileSlide(
        { id: 'tbl', prototype: 'table', slots: PROTOTYPE_META.table.defaultSlots },
        s,
      );
      const th = tbl.elements.find((e) => e.type === 'table').data[0][0].options;
      assert.ok(contrast(th.color, th.fill.color) >= 4.5, `${fam.id}/${p.id} table header low contrast`);
      if (fam.id === 'dark-tech') {
        assert.equal(sec.background.color, s.colors.bg);
        const ch = compileSlide(
          { id: 'ch', prototype: 'chart', slots: PROTOTYPE_META.chart.defaultSlots },
          s,
        );
        const chartOpt = ch.elements.find((e) => e.type === 'chart').options;
        assert.equal(chartOpt.catAxisLabelColor, s.colors.text);
        assert.equal(chartOpt.legendColor, s.colors.text);
      }
    }
  }
});

test('interior gallery examples fit the canvas in every palette and keep their text editable', () => {
  for (const family of STYLE_FAMILIES) {
    for (const palette of family.palettes) {
      const theme = buildDefaultStyle('Hiragino Sans GB', family.id, palette.id);
      for (const { value } of interiorOptions) {
        const entry = galleryPage(family.id, value);
        const page = compileSlide(entry, theme, 2, 6);
        const context = [family.id, palette.id, value].join(' / ');
        const texts = page.elements.filter((e) => e.type === 'text').map((e) => e.data);
        for (const m of entry.slots.metrics || []) {
          assert.ok(texts.includes(m.value) && texts.includes(m.label), context);
        }
        assert.ok(texts.length > 1, context);
        for (const { options: o } of page.elements) {
          assert.ok(
            o.x >= 0 && o.y >= 0 && o.w > 0 && o.h > 0 &&
              o.x + o.w <= page.width + 0.001 && o.y + o.h <= page.height + 0.001,
            context + ' / ' + o.objectName,
          );
        }
        if (family.id === 'sketch' && entry.prototype === 'process')
          assert.equal(page.artwork, 'sketch-journey');
      }
    }
  }
});

test('interior metrics honour emphasis, compare like units and retain old manual placements', () => {
  const entry = structuredClone(galleryPage('business', 'stats'));
  const theme = buildDefaultStyle('Arial', 'business');
  const draw = () => compileSlide(entry, theme);
  const number = (i) => draw().elements.find((e) => e.options.objectName === 'item-head-' + i).options;
  const bars = () => draw().elements.filter((e) => e.options.h === 0.09);
  assert.ok(number(2).fontSize > number(0).fontSize);
  assert.equal(bars().length, 3);
  entry.slots.metrics[0].value = '45 公里';
  assert.equal(bars().length, 0);
  entry.slots.metrics[0].highlight = true;
  assert.ok(number(0).fontSize > number(2).fontSize);
  entry.slots.variant = 'rows';
  assert.equal(draw().layout, 'stats-rows');
  delete entry.slots.variant;
  entry.slots.canvasEdits = { layout: 'stats-rows', items: { 'item-head-0': { x: 1, y: 2, w: 3, h: 1 } } };
  assert.equal(draw().layout, 'stats-rows');
  assert.equal(number(0).x, 1);
  assert.equal(number(0).y, 2);
});

test('each family renders all default pages without fake headers, duplicate folios or invalid geometry', () => {
  const covers = new Set();
  const metrics = new Set();
  for (const family of STYLE_FAMILIES) {
    for (const palette of family.palettes) {
      const theme = buildDefaultStyle('Hiragino Sans GB', family.id, palette.id);
      for (const [prototype, meta] of Object.entries(PROTOTYPE_META)) {
        const page = compileSlide({ prototype, slots: meta.defaultSlots }, theme, 3, 12);
        const text = page.elements.filter((e) => e.type === 'text');
        const context = family.id + ' / ' + prototype;
        assert.ok(text.length > 0, context);
        assert.ok(text.filter((e) => e.options.objectName === 'footer-page').length <= 1, context);
        assert.doesNotMatch(
          text.map((e) => e.data).join(' '),
          /SWISS SYSTEM|BRIEFING|JOURNAL|EDITION|FOLIO|CHAPTER|PROPOSAL/,
        );
        for (const { options: o } of page.elements) {
          assert.ok(
            o.x >= 0 &&
              o.y >= 0 &&
              o.w > 0 &&
              o.h > 0 &&
              o.x + o.w <= page.width + 0.001 &&
              o.y + o.h <= page.height + 0.001,
            context + ' / ' + o.objectName,
          );
          if (o.fontFace) assert.doesNotMatch(o.fontFace, /,/);
        }
        if (prototype === 'cover') covers.add(page.layout);
        if (prototype === 'stats') metrics.add(page.layout);
        if (prototype === 'chart')
          assert.equal(page.elements.find((e) => e.type === 'chart').options.dataLabelFormatCode, 'General');
      }
    }
  }
  assert.equal(covers.size, STYLE_FAMILIES.length);
  assert.ok(metrics.size >= 3);
});

test('style changes retain manual placement and notes, automatic pages follow the new design', (t) => {
  const { store } = fixture(t);
  const deck = store.createDeck({ sample: true });
  const before = store.upsertSlides(deck.id, {
    mode: 'patch',
    slides: [{ slideIndex: 3, slots: { variant: 'left' }, notes: '保留备注' }],
  });
  const after = store.confirmGate(deck.id, {
    gate: 'style',
    style: buildDefaultStyle('Hiragino Sans GB', 'dark-tech'),
  });
  assert.deepEqual(after.slides, before.slides);
  assert.equal(compileSlide(after.slides[2], after.style).frames[0].side, '左');
  assert.notEqual(
    compileSlide(before.slides[3], before.style).layout,
    compileSlide(after.slides[3], after.style).layout,
  );
});

test('unillustrated cover is complete, explicit art brief keeps its frame and real photos replace cover motifs', () => {
  const theme = buildDefaultStyle('Hiragino Sans GB', 'warm-editorial');
  const page = { prototype: 'cover', slots: { title: '昼野冷萃' } };
  const plain = compileSlide(page, theme);
  assert.ok(plain.frames[0].optional);
  assert.deepEqual(compileSlide(page, theme, 1, 1, true), plain);
  const brief = { ...page, visuals: [{ subject: '午间冷萃' }] };
  assert.equal(
    visualPlan({ ...page, slots: { ...page.slots, visuals: brief.visuals } }, theme)[0].optional,
    false,
  );
  assert.ok(compileSlide(brief, theme, 1, 1, true).elements.some((e) => e.type === 'image'));
  const photo = compileSlide({ ...page, visuals: [{ image: 'assets/can.png' }] }, theme);
  assert.equal(photo.elements.filter((e) => e.type === 'image').length, 1);
  assert.ok(!photo.elements.some((e) => e.options.objectName.startsWith('motif-')));
});

test('illustrated templates use bundled art and respect manual layouts, user images and illustration styles', (t) => {
  const { store } = fixture(t);
  const { id } = store.createDeck({ sample: true });
  const page = { prototype: 'cover', slots: { title: '门店午高峰\n取餐流程培训' } };
  const layouts = new Set();
  for (const [family, pattern] of [
    ['enterprise', /企业技术/],
    ['anime', /赛璐璐/],
    ['sketch', /彩色铅笔/],
  ]) {
    const style = buildDefaultStyle('Hiragino Sans GB', family);
    const cover = compileSlide(page, style);
    assert.equal(cover.artwork, family === 'enterprise' ? undefined : family);
    assert.match(store.readAssetDataUrl(id, 'theme:' + family), /^data:image\/jpeg;base64,/);
    assert.match(cover.frames[0].prompt, pattern);
    assert.equal(compileSlide({ ...page, layout: { variant: 'plain' } }, style).artwork, undefined);
    const custom = compileSlide({ ...page, visuals: [{ image: 'assets/photo.jpg' }] }, style);
    assert.equal(custom.artwork, undefined);
    assert.ok(custom.elements.some((e) => e.type === 'image' && e.options.path === 'assets/photo.jpg'));
    const process = compileSlide({ prototype: 'process', slots: PROTOTYPE_META.process.defaultSlots }, style);
    layouts.add(process.layout);
    const manual = compileSlide({ ...points, layout: { variant: 'columns' } }, style);
    assert.equal(manual.layout, 'points-columns');
  }
  assert.equal(layouts.size, 3);
  assert.equal(store.readAssetDataUrl(id, 'theme:../store.mjs'), null);
});

test('enterprise brand metadata survives style confirmation and coexists with sources and pagination', (t) => {
  const { store } = fixture(t);
  const { id } = store.createDeck({ sample: true });
  const brand = { name: '运营组', footer: '内部资料', logo: 'assets/logo.png' };
  const deck = store.confirmGate(id, { gate: 'style', style: { familyId: 'enterprise', brand } });
  assert.deepEqual(deck.style.brand, brand);
  const cover = compileSlide(
    { prototype: 'cover', slots: { title: '智能语音服务平台\n基础技术蓝图与开工规范' } },
    deck.style,
    1,
    14,
  );
  assert.equal(cover.layout, 'cover-opening');
  assert.equal(cover.artwork, undefined);
  assert.ok(cover.elements.some((e) => e.data === brand.name));
  for (const variant of ['plain', 'left', 'right']) {
    const page = compileSlide(
      { prototype: 'cover', slots: { title: '入职指南', variant, image: 'assets/team.png' } },
      deck.style,
      1,
      14,
    );
    assert.equal(page.artwork, undefined);
    assert.ok(page.elements.some((e) => e.options.path === brand.logo));
    assert.equal(
      page.elements.some((e) => e.options.path === 'assets/team.png'),
      variant !== 'plain',
    );
    assert.ok(page.elements.every(({ options: o }) => o.x + o.w <= page.width + 0.001));
  }
  const page = compileSlide({ ...points, slots: { ...points.slots, source: '试点记录' } }, deck.style, 3, 14);
  assert.ok(page.elements.some((e) => e.options.path === brand.logo));
  assert.ok(page.elements.some((e) => e.data === '3  /  14'));
  assert.ok(page.elements.some((e) => /内部资料.*试点记录/.test(e.data)));
  const unsafe = compileSlide(points, { ...deck.style, brand: { logo: 'assets/../../test.jpg' } });
  assert.ok(!unsafe.elements.some((e) => e.type === 'image'));
});

test('illustrated slides export their art, editable content and native diagrams without layout errors', async (t) => {
  const { directory } = fixture(t);
  for (const family of ['enterprise', 'anime', 'sketch']) {
    const style = buildDefaultStyle('Hiragino Sans GB', family);
    const slides = Object.entries(PROTOTYPE_META).map(([prototype, m]) => ({
      prototype,
      slots: m.defaultSlots,
    }));
    const { qa, buildMeta } = await runBuildAndQa({ slides, style, revision: 1 }, directory, {
      renderVisual: false,
    });
    assert.ok(buildMeta.pptxBytes > (family === 'enterprise' ? 10000 : 150000), family);
    if (family === 'enterprise') assert.ok(!fs.readFileSync(path.join(directory,'render.json'),'utf8').includes('"artwork":"enterprise"'));
    if (qa.measure.available) assert.deepEqual(qa.measure.issues, [], family);
    if (qa.structure.available) {
      assert.equal(qa.structure.passed, true, family);
      assert.match(qa.structure.rawText, /午间取餐提速/);
    }
  }
});

test('manual canvas edits reach the PowerPoint build and survive a subsequent AI patch in history', async (t) => {
  const { directory, store } = fixture(t);
  const { id } = store.createDeck({ title: '画布编辑' });
  store.setOutline(id, {
    outline: [{ id: points.id, prototype: points.prototype, title: points.slots.title }],
  });
  store.confirmGate(id, { gate: 'outline' });
  store.confirmGate(id, { gate: 'style', style });
  const plan = compileSlide(points, style);
  const target = plan.elements.find((e) => e.type === 'text' && e.data === points.slots.title);
  const item = { from: target.data, text: '手动修改的标题', x: 1, y: 0.7, w: 6, h: 0.6 };
  const canvasEdits = { layout: plan.layout, items: { [target.options.objectName]: item } };
  const entry = { ...points, slots: { ...points.slots, canvasEdits } };
  const deck = store.upsertSlides(id, { slides: [entry] });
  const edited = compileSlide(deck.slides[0], style).elements.find(
    (e) => e.options.objectName === target.options.objectName,
  );
  assert.equal(edited.data, item.text);
  assert.equal(edited.options.x, item.x);
  assert.equal(store.hasPrevious(id), false);
  const built = await runBuildAndQa({ slides: deck.slides, style, revision: deck.revision }, directory, {
    renderVisual: false,
  });
  assert.ok(built.buildMeta.pptxBytes > 10000);
  if (built.qa.structure.available) assert.match(built.qa.structure.rawText, /手动修改的标题/);
  const updated = store.upsertSlides(id, {
    mode: 'patch',
    byAgent: true,
    slides: [{ id: 'p1', slots: { title: '重新生成的标题' } }],
  });
  assert.deepEqual(store.previousSlides(id), deck.slides);
  assert.ok(compileSlide(updated.slides[0], style).elements.some((e) => e.data === '重新生成的标题'));
});

test('enterprise training keeps equal scales, editable tables, chapter headings and native flow arrows', async (t) => {
  const { directory } = fixture(t);
  const theme = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
  theme.brand = { name: '学习小组', footer: '实操课' };
  const eyebrow = '现场练习';
  const stats = {
    prototype: 'stats',
    slots: { eyebrow, title: '交接前后', metrics: [
      { value: '8 单', label: '之前', detail: '共 20 单' },
      { value: '3 单', label: '之后', detail: '共 20 单' },
    ] },
  };
  const table = {
    prototype: 'table',
    slots: { eyebrow, title: '验收记录', headers: ['字段', '内容'],
      rows: [['负责人', '运营组与门店负责人共同签收'], ['验收', '逐项核对交付清单后确认']] },
  };
  const flow = { prototype: 'process', slots: { eyebrow, title: '交接顺序',
    steps: Array.from({ length: 6 }, (_, i) => ({ heading: '阶段' + i, detail: '确认收到清单' })) } };
  const bars = (entry) => compileSlide(entry, theme).elements.filter(e => e.options.h === 0.3);
  const [full, part] = bars(stats);
  assert.ok(Math.abs(part.options.w / full.options.w - 3 / 8) < 1e-9);
  const mixed = structuredClone(stats);
  mixed.slots.metrics[1].value = '15%';
  assert.equal(bars(mixed).length, 0);
  const widths = compileSlide(table, theme).elements.find(e => e.type === 'table').options.colW;
  assert.ok(widths[1] > widths[0]);
  assert.equal(compileSlide(flow, theme).elements.filter(e => e.kind === 'chevron').length, 6);
  const { qa } = await runBuildAndQa({ slides: [stats, table, flow], style: theme, revision: 1 },
    directory, { renderVisual: false });
  if (qa.measure.available) assert.deepEqual(qa.measure.issues, []);
  if (qa.structure.available) assert.ok(qa.structure.rawText.includes(eyebrow));
});

test('lecture timing separates missing notes, partial trials and full-deck overruns', () => {
  const deck = { outline: [{}, {}], brief: { durationOrPages: '20 分钟，含练习' },
    slides: [{ notes: '用时 900 秒\n演示操作' }] };
  assert.equal(trainingTiming(deck).differenceSeconds, null);
  deck.slides.push({ notes: '现场练习' });
  assert.deepEqual(trainingTiming(deck).missingPages, [2]);
  deck.slides[1].notes = '用时 390 秒\n含讲解 90 秒';
  assert.equal(trainingTiming(deck).differenceSeconds, 90);
  deck.slides[1].notes = '用时 300 秒';
  assert.equal(trainingTiming(deck).differenceSeconds, 0);
});

test('enterprise uses a single row for five short stages and a whole denominator for count fractions', () => {
  const theme = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
  const flow = compileSlide({
    prototype: 'process',
    slots: { title: '订单处理', steps: ['接单', '核对', '备货', '出库', '签收'] },
  }, theme);
  const arrows = flow.elements.filter(e => e.kind === 'chevron');
  assert.equal(arrows.length, 5);
  assert.equal(new Set(arrows.map(a => a.options.y)).size, 1);
  const bars = (a,b) => compileSlide({
    prototype: 'stats', slots: { title: '抽样', metrics: [
      { value: a, label: '一组' }, { value: b, label: '二组' },
    ] },
  }, theme).elements.filter(e => e.options.h === 0.3).map(e => e.options.w);
  const [filled, blank] = bars('8 / 20', '3 / 20');
  assert.ok(Math.abs(filled / (filled + blank) - 0.4) < 1e-9);
  assert.deepEqual(bars('1/0', '2/0'), []);
  assert.deepEqual(bars('12/16', '12/17'), []);
  assert.deepEqual(bars('1/3', '4/3'), []);
});

test('enterprise diagrams retain labels, notes and responsibilities as native text', async (t) => {
  const { directory } = fixture(t);
  const style = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
  const layers = structuredClone(galleryPage('enterprise', 'layers'));
  layers.slots.items.push({heading:'复盘',nodes:['组内讨论','跨组分享']},
    {heading:'跟进',nodes:['路线调整','排班优化']});
  assert.equal(paginate(layers).length, 1);
  assert.deepEqual(validateSlideEntry(layers, 1), []);
  const invalid = structuredClone(layers);
  invalid.slots.items[0].nodes = [''];
  assert.match(validateSlideEntry(invalid, 1).join(' '), /nodes/);
  const branches = {prototype:'points',slots:{title:'核对预约信息',heading:'预约单',
    items:[{heading:'时间',body:'确认出发时段'},{heading:'地点',body:'核实集合地点'}]}};
  const flow = {prototype:'process',slots:{title:'交接安排',steps:[
    {heading:'排班',step:'协调员',detail:'核对人数',output:'带队名单'},
    {heading:'签到',step:'领队',detail:'到场清点',output:'签到记录'}],note:'换班后同步名单'}};
  const stats = {prototype:'stats',slots:{title:'比较',note:'同一时段，两个服务台',
    metrics:[{label:'上午',value:'2/10'},{label:'下午',value:'5/10'}]}};
  for (const [entry,keys] of [[layers,['node-0-0','layer-5','diagram-note']],
    [branches,['hub','item-label-1']],[flow,['step-head-0','step-index-0','step-output-0','diagram-note']],
    [stats,['metric-note']]]) {
    const plan = compileSlide(entry,style);
    for(const key of keys) assert.ok(plan.elements.some(e=>e.type==='text' && e.options.objectName===key),key);
  }
  const {qa} = await runBuildAndQa({slides:[layers,branches,flow,stats],style,revision:1},
    directory,{renderVisual:false});
  if (qa.measure.available) assert.deepEqual(qa.measure.issues, []);
  if (qa.structure.available) for (const label of ['现场登记','签到记录','换班后同步名单','同一时段'])
    assert.ok(qa.structure.rawText.includes(label),label);
});

test('annotated quotations use exact phrases and the timeline changes lanes only at handoffs', async (t) => {
  const { directory } = fixture(t);
  const style = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
  const quote = {prototype:'quote', slots:{title:'确定截止时间',quote:'明天提交月报',
    items:[{heading:'明天',body:'最迟几点？'},{heading:'月报',body:'哪一个月？'}]}};
  const reversed = structuredClone(quote);
  reversed.slots.items.reverse();
  assert.match(validateSlideEntry(reversed, 1).join(' '),/逐字/);
  const timeline = {prototype:'process', slots:{title:'流转',steps:['甲','乙','乙'].map((step,i)=>
    ({step,when:(i+8)+' 时',heading:'环节'+i,detail:'逐项核对',output:'记录'+i}))}};
  const plan = compileSlide(timeline, style);
  assert.equal(plan.layout,'diagram-relay');
  assert.equal(plan.elements.filter(e=>e.options.objectName.startsWith('transfer-')).length,1);
  const stats = {prototype:'stats',slots:{title:'记录',metrics:[{label:'上周',value:'2/10'},{label:'本周',value:'5/10'}]}};
  assert.equal(compileSlide(stats,style).elements.filter(e=>e.options.objectName.startsWith('unit-')).length,18);
  const {qa} = await runBuildAndQa({slides:[quote,timeline,stats],style,revision:1},directory,{renderVisual:false});
  if(qa.measure.available) assert.deepEqual(qa.measure.issues,[]);
});

test('free composition uses the actual content to pack editable components without losing order', async (t) => {
  const { directory } = fixture(t);
  const style = buildDefaultStyle('Hiragino Sans GB','enterprise');
  const make=(...blocks)=>({prototype:'compose',slots:{title:'周末导览',blocks}});
  const timeline={kind:'timeline',title:'安排',primary:true,rows:[['上午','领队','集合'],['中午','游客','用餐']]};
  const quote={kind:'quote',text:'我想走河岸这条路'};
  const checks={kind:'checks',rows:[['确认出发时间'],['带好地图']]};
  const table={kind:'table',rows:[['项目','负责人'],['导览','领队'],['摄影','组员']]};
  const example=galleryPage('enterprise','compose');
  const pages=[example,make(timeline,quote,checks),make(table,{kind:'list',rows:[['集合','车站出发'],['返程','原路返回']]}),
    make({kind:'layers',wide:true,rows:[['集合','车站','码头'],['分组','一组','二组','三组']]},
      {kind:'text',text:'到达码头后集合'},checks)];
  for(const page of pages) {
    assert.deepEqual(validateSlideEntry(page,1),[]);
    const plan=compileSlide(page,style);
    assert.equal(plan.layoutError,undefined);
    assert.equal(plan.regions.length,page.slots.blocks.length);
    assert.deepEqual(plan.regions,compileSlide(page,style).regions);
    for(const [i,r] of plan.regions.entries()) {
      if(page.slots.blocks[i].wide) assert.ok(r.w>11);
      for(const q of plan.regions.slice(i+1))
        assert.ok(q.x>=r.x+r.w-.001 || q.y>=r.y+r.h-.001);
      const children=plan.elements.filter(e=>e.options.objectName.startsWith('block-'+i+'-')&&e.type!=='shape');
      assert.ok(children.length);
      for (const {options:o} of children){
        assert.ok(o.x>=r.x-.001 && o.y>=r.y-.001 && o.x+o.w<=r.x+r.w+.001 && o.y+o.h<=r.y+r.h+.001);
      }
    }
  }
  assert.ok(compileSlide(pages[2],style).elements.some(e=>e.type==='table'));
  const cover={prototype:'cover',slots:{title:'河岸导览',rows:[['09:00','车站出发'],['10:00','码头集合']]}};
  const plan=compileSlide(cover,style);
  assert.equal(plan.artwork,undefined);
  assert.ok(plan.elements.some(e=>e.type==='text' && e.data==='09:00'));
  const {qa}=await runBuildAndQa({slides:[cover,...pages],style,revision:1},directory,{renderVisual:false});
  if(qa.measure.available)assert.deepEqual(qa.measure.issues,[]);
  if(qa.structure.available)assert.ok(qa.structure.rawText.includes('带好地图'));
});

test('composition rejects mixed scales, malformed rows and impossible geometry explicitly',()=>{
  const entry=b=>({prototype:'compose',slots:{title:'示例',blocks:[b]}});
  for(const b of [{kind:'bars',rows:[['甲','8/20'],['乙','2/5']]},{kind:'bars',rows:[['甲','40%'],['乙','3']]},
    {kind:'table',rows:[['甲','乙'],['丙']]},{kind:'quote',rows:[['少了引语']]},{kind:'invalid'}])
    assert.match(validateSlideEntry(entry(b),1).join(' '),/组件 1/);
  const crowded=entry({kind:'text',text:'内容过多'.repeat(300)});
  assert.match(compileSlide(crowded,buildDefaultStyle('Hiragino Sans GB','enterprise')).layoutError,/组件 1/);
});

test('a full-width preference yields to side-by-side packing before asking for less content',()=>{
  const style=buildDefaultStyle('Hiragino Sans GB','enterprise');
  const blocks=[
    {kind:'table',primary:true,title:'采购记录',rows:[['项目','说明'],...Array.from({length:5},(_,i)=>['条目'+i,'到货后核对数量'])]},
    {kind:'checks',title:'验收',wide:true,rows:[['数量','核对件数'],['外观','检查破损'],['签收','确认日期']]},
  ];
  const plan=compileSlide({prototype:'compose',slots:{title:'验收流程',blocks}},style);
  assert.equal(plan.layoutError,undefined);
  assert.ok(plan.regions[1].x>plan.regions[0].x);
  assert.equal(plan.elements.find(e=>e.type==='table').data.length,6);
  assert.ok(plan.elements.some(e=>e.data==='确认日期'));
  assert.equal(blocks[1].wide,true);
});

test('a narrow metric keeps a time on one line alongside its checklist', () => {
  const style = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
  const blocks = [
    { kind: 'number', title: '截止时间', text: '17:00' },
    { kind: 'checks', primary: true, title: '逐项核对', rows: Array(4).fill(['门店名单', '对照本月记录确认范围与数量']) },
  ];
  const plan = compileSlide({ prototype: 'compose', slots: { title: '验收', blocks } }, style);
  const metric = plan.elements.find(e => e.data === '17:00').options;
  assert.ok(metric.fontSize * 5 * 0.59 * 1.12 <= metric.w * 72);
  assert.ok(metric.fontSize >= 24);
});

test('business diagrams have explicit semantics, editable labels and constrained row counts', () => {
  const diagrams = [
    { kind:'hub', title:'报修单', rows:[['设备','资产编号'],['故障','异常状态'],['位置','房间号']] },
    { kind:'decision', title:'是否通过', rows:[['通过','归档'],['未通过','复核']] },
    { kind:'handoff', rows:[['员工','报修单','前台'],['前台','工单','工程师']] },
  ];
  const make = blocks => ({prototype:'compose',slots:{title:'报修',blocks}});
  for (const diagram of diagrams) {
    const entry = make([diagram]);
    assert.deepEqual(validateSlideEntry(entry,1),[]);
    const plan = compileSlide(entry,style);
    assert.ok(!plan.layoutError);
    for (const value of diagram.rows.flat())
      assert.ok(plan.elements.some(e=>e.type==='text' && e.data===value));
    assert.ok(validateSlideEntry(make([{...diagram,rows:[['残缺']]}]),1).length);
  }
  assert.ok(validateSlideEntry(make([{...diagrams[0],title:''}]),1).length);
  assert.ok(!compileSlide(make(diagrams.slice(1)),style).layoutError);
});

test('compact paths avoid broken action labels and balanced quotes retain original data', () => {
  const quote = '帮我把 6 月直营店的销售排个名，排名靠后的我要挑出来，周五开会要用';
  const checks = {kind:'checks',primary:true,rows:Array(4).fill(['门店名单','十二家直营店均已计入，不含加盟店'])};
  const path = {kind:'path',title:'验收',rows:[['收到链接','打开共享目录的文件'],['逐项对照','按清单核对口径'],['给出结论','写明差异']]};
  const layout = blocks => compileSlide({prototype:'compose',slots:{title:'核对',blocks}},style);
  const actions=layout([checks,path]).elements.filter(e=>e.options.objectName.includes('-action-'));
  assert.equal(actions.length,3);
  for (const el of actions) assert.ok(el.options.w*72 >= el.options.fontSize*4);
  const q=layout([{kind:'quote',text:quote},checks,path]).elements.find(e=>e.data===quote);
  assert.ok(q);
  assert.equal((q.displayText||q.data).replace(/\s/g,''),quote.replace(/\s/g,''));
  assert.ok(!(q.displayText||q.data).split('\n').some(v=>v.length===1));
});

test('visual inspection rejects an orphan, a broken time and a short label in actual PDF word positions', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const script = `
import sys,xml.etree.ElementTree as ET
sys.path.insert(0, 'packages/ppt-studio/extension/scripts')
from check_lines import inspect
def check(name, lines, original=None):
    page=ET.Element('page')
    for i,v in enumerate(lines):
        ET.SubElement(page,'word',xMin="12",xMax="55",yMin=str(20*i+2),yMax=str(20*i+18)).text=v
    plan={'elements':[{'type':'text','data':original or ''.join(lines),'options':dict(objectName=name,x=0,y=0,w=2,h=1)}]}
    return inspect([plan],[page])
assert check('block-0-action-1',['逐项对','照'])['issues'][0]['type']=='label-wrap'
assert check('block-1-text',['周五开会要','用'])['issues'][0]['type']=='orphan'
assert check('block-0-text',['17:','00'])['issues'][0]['type']=='token-wrap'
assert check('block-0-text',['两个月','有差异'])['passed']
assert check('block-0-text',['Check','input'],'Check input')['passed']
assert not check('block-0-text',['缺'],'缺失文字')['passed']
`;
  const result = spawnSync('python3', ['-B','-c',script], {encoding:'utf8'});
  if(result.error?.code==='ENOENT')return t.skip('requires python3');
  assert.equal(result.status,0,result.stderr);
});

test('three-way decisions keep connectors clear of the middle dot and mixed units on one line', async (t) => {
  const {directory} = fixture(t);
  const blocks = [
    {kind:'decision',title:'现场自查',primary:true,rows:[['缺范围','写进交付单'],['缺时间','写明交付和验收时间'],['缺确认人','写明验收人']]},
    {kind:'number',text:'30 秒',title:'自检时长'},
  ];
  const page={prototype:'compose',slots:{title:'提交前核对',blocks}};
  const theme=buildDefaultStyle('Hiragino Sans GB','enterprise');
  const plan=compileSlide(page,theme);
  const get=name=>plan.elements.find(e=>e.options.objectName==='block-0-'+name+'-badge').options;
  const stem=get('stem'),joint=get('joint-1');
  assert.ok(stem.x+stem.w<=joint.x);
  const box=plan.elements.find(e=>e.data==='30 秒').options;
  assert.ok(box.fontSize * 2.5 * 1.24 <= box.w*72);
  const {qa}=await runBuildAndQa({slides:[page],style:theme,revision:1},directory);
  if (qa.measure.available) assert.equal(qa.measure.errorCount,0, JSON.stringify(qa.measure.issues));
  if (qa.visual.available) assert.equal(qa.visual.passed,true,JSON.stringify(qa.visual.issues));
});

test('scene prompts follow outline ids across merge, without overriding explicit briefs', (t) => {
  const {store,directory} = fixture(t);
  const {id} = store.createDeck({title:'项目复盘'});
  const outline = ['工厂换班', '售后走访', '数据复核'].map((title, i) => ({
    id: 'p'+i, prototype:'statement', title, visualSubject: title+'现场'
  }));
  store.setOutline(id,{outline,byAgent:true});
  store.confirmGate(id,{gate:'outline'});
  store.confirmGate(id,{gate:'style',style});
  const page = (i,slots={}) => ({id:'p'+i,prototype:'statement',slots:{title:outline[i].title,statement:'核对信息',...slots}});
  const merge = slides => store.upsertSlides(id,{mode:'merge',byAgent:true,slides});
  merge([page(1)]);
  const deck=merge([page(0,{visuals:[{subject:'检查设备'}]}),page(2,{variant:'plain'})]);
  assert.equal(deck.slides[1].slots.visuals[0].subject,'售后走访现场');
  const sheet=fs.readFileSync(path.join(directory,'decks',id,'images.md'),'utf8');
  assert.match(sheet,/P01-01.png[\s\S]*检查设备[\s\S]*P02-01.png[\s\S]*售后走访现场/);
  assert.doesNotMatch(sheet,/P03-01.png|工厂换班现场/);
});
