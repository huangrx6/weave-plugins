import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planRhythm, reviewDesign, profile } from '../packages/ppt-studio/extension/rhythm.mjs';
import { buildDefaultStyle, validateSlideEntry } from '../packages/ppt-studio/extension/presets.mjs';
import { compileSlide, layoutChoices } from '../packages/ppt-studio/extension/layout.mjs';
import { visualPlan, promptSheet } from '../packages/ppt-studio/extension/design.mjs';
const style = buildDefaultStyle('Arial', 'enterprise');
const scene = {
  prototype: 'compose',
  slots: {
    title: '改写练习',
    blocks: [
      { kind: 'quote', text: '周五要用' },
      {
        kind: 'checks',
        rows: [
          ['截止', '哪天几点交表'],
          ['验收', '谁负责核对'],
        ],
      },
    ],
  },
};
const art = { subject: '交班现场', focus: '交接维修单的双手', camera: '俯拍', lighting: '清晨侧光' };
const illustrated = { ...scene, visuals: [art] };

test('scene briefs survive editor, preview, missing image, import, and switching to plain', () => {
  assert.deepEqual(visualPlan(scene, style), []);
  const [frame] = visualPlan(illustrated, style, 4);
  assert.equal(frame.file, 'P05-01.png');
  for (const term of ['4:5', '1728 × 2160', '交接维修单', '俯拍', '清晨侧光'])
    assert.ok(frame.prompt.includes(term));
  const images = (p) => p.elements.filter((e) => e.type === 'image');
  assert.equal(images(compileSlide(illustrated, style)).length, 0);
  assert.equal(images(compileSlide(illustrated, style, 1, 1, true)).length, 1);
  for (const page of [
    scene,
    { prototype: 'statement', slots: { statement: '交付前先核对' } },
    { prototype: 'closing', slots: { title: '收尾', nextSteps: ['核对时间'] } },
  ]) {
    const filled = { ...page, slots: { ...page.slots, visuals: [{ ...art, image: 'assets/a.png' }] } };
    assert.deepEqual(validateSlideEntry(filled, 1), []);
    const plan = compileSlide(filled, style);
    assert.equal(images(plan)[0].options.path, 'assets/a.png');
    assert.ok(
      plan.elements.filter((e) => e.type === 'text').every((e) => e.options.x + e.options.w <= frame.box.x),
    );
    const plain = { ...filled, slots: { ...filled.slots, variant: 'plain' } };
    assert.equal(promptSheet([plain], style), '');
    assert.equal(images(compileSlide(plain, style)).length, 0);
  }
});
test('rhythms preserve edits and vary direction without randomizing content', () => {
  const locked = { ...scene, slots: { ...scene.slots, locked: true } };
  const edited = { ...scene, slots: { ...scene.slots, canvasEdits: { items: {} } } };
  const withArt = { ...scene, slots: { ...scene.slots, visuals: [art] } };
  const input = [locked, edited, withArt, withArt, scene];
  const planned = planRhythm(input, 'training');
  assert.equal(planned[0], locked);
  assert.equal(planned[1], edited);
  assert.deepEqual(
    planned.slice(2).map((s) => s.slots.flow),
    ['right', 'left', 'rows'],
  );
  assert.deepEqual(planRhythm(planned, 'training'), planned);
  assert.deepEqual(planRhythm(planned, 'classic'), input);
  assert.equal(planRhythm(input, 'brief')[4].slots.flow, 'columns');
  const signatures = layoutChoices(scene, style, 0, 1).map(([variant]) =>
    JSON.stringify(compileSlide({ ...scene, slots: { ...scene.slots, variant } }, style).regions),
  );
  assert.ok(signatures.length > 1);
  assert.equal(new Set(signatures).size, signatures.length);
});
test('grouped hierarchy keeps labels editable and merges only repeated parent nodes', () => {
  const tree = {
    kind: 'tree',
    title: '业务平台',
    rows: [
      ['前端', '网页'],
      ['前端', '手机'],
      ['后台', '鉴权'],
      ['后台', '通知'],
    ],
  };
  const slide = { prototype: 'compose', slots: { title: '能力范围', blocks: [tree] } };
  assert.deepEqual(validateSlideEntry(slide, 1), []);
  const plan = compileSlide(slide, style);
  assert.ok(!plan.layoutError);
  const labels = plan.elements.filter((e) => e.type === 'text').map((e) => e.data);
  for (const t of [tree.title, ...tree.rows.flat()]) assert.equal(labels.filter((v) => v === t).length, 1);
  assert.ok(
    validateSlideEntry({ ...slide, slots: { ...slide.slots, blocks: [{ ...tree, title: '' }] } }, 1).length >
      0,
  );
});
test('only same-base valid counts become editable dot matrices', () => {
  const run = (value) =>
    compileSlide(
      {
        prototype: 'stats',
        slots: {
          title: '复核台账',
          rhythm: 'training',
          metrics: [
            { label: '先', value: '8/20' },
            { label: '后', value },
          ],
        },
      },
      style,
    );
  const dot = run('3/20');
  assert.equal(dot.elements.filter((e) => e.kind === 'ellipse').length, 40);
  for (const invalid of ['3/30', '21/20', '3%']) assert.notEqual(run(invalid).layout, 'stats-matrix');
});

test('review keeps comparable evidence stable, flags weak emphasis and ignores image quotas', () => {
  const facts = {
    prototype: 'compose',
    slots: {
      title: '区域成本',
      blocks: [
        {
          kind: 'bars',
          rows: [
            ['一月', '3'],
            ['二月', '4'],
          ],
          primary: true,
        },
        { kind: 'text', text: '物流成本增加' },
      ],
    },
  };
  const slides = [facts, facts, facts, facts];
  assert.deepEqual(reviewDesign(slides), []);
  assert.equal(new Set(planRhythm(slides, 'story').map((s) => s.slots.flow)).size, 1);
  assert.equal(profile(scene).role, 'practice');
  const intro = { prototype: 'cover', slots: { title: '成本回顾' } };
  assert.equal(promptSheet([intro, ...slides], style), '');
  const allImages = Array(15).fill(illustrated);
  assert.equal(promptSheet(allImages, style).match(/^## /gm).length, 15);
  const overloaded = {
    prototype: 'compose',
    slots: { title: '盘点', blocks: [...scene.slots.blocks, { kind: 'text', text: '先看日期' }] },
  };
  assert.ok(reviewDesign([overloaded]).some((a) => a.kind === 'focus'));
  assert.ok(reviewDesign([scene, scene, scene]).some((a) => a.kind === 'repeat' && a.slide === 3));
});
test('multiple business cases use distinct layouts while preserving editable facts', () => {
  const cases = [
    [
      { kind: 'quote', text: '机器停止进料', primary: true },
      {
        kind: 'list',
        rows: [
          ['设备', '产线编号'],
          ['位置', '具体工位'],
        ],
      },
    ],
    [
      {
        kind: 'bars',
        rows: [
          ['门店', '5'],
          ['线上', '9'],
        ],
        primary: true,
      },
      { kind: 'text', text: '线上订单较多' },
    ],
    [
      { kind: 'handoff', rows: [['运维', '发布单', '值班员']], primary: true },
      { kind: 'checks', rows: [['检查备份'], ['确认版本']] },
    ],
    [
      {
        kind: 'tree',
        title: '接入渠道',
        rows: [
          ['热线', '电话'],
          ['网点', '柜台'],
          ['线上', '网页'],
        ],
      },
    ],
    [
      {
        kind: 'decision',
        title: '可以发货吗',
        rows: [
          ['已付款', '交给仓库'],
          ['缺货', '通知买家'],
        ],
      },
    ],
  ];
  for (const blocks of cases) {
    const page = { prototype: 'compose', slots: { title: '业务示例', blocks } };
    const options = layoutChoices(page, style, 0, 1);
    assert.ok(options.length > 1, blocks[0].kind);
    for (const [variant] of options) {
      const plan = compileSlide({ ...page, slots: { ...page.slots, variant } }, style);
      assert.ok(!plan.layoutError, plan.layoutError);
      const labels = plan.elements
        .filter((e) => e.type === 'text')
        .map((e) => e.data)
        .join('');
      for (const fact of blocks.flatMap((b) => (b.text ? [b.text] : b.rows.flat())))
        assert.ok(labels.includes(fact), fact);
      for (const { options: o } of plan.elements) {
        assert.ok(o.x >= 0 && o.y >= 0 && o.x + o.w < 13.34 && o.y + o.h <= 7.501, o.objectName);
      }
    }
  }
});
