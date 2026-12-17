import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from '../packages/ppt-studio/extension/vendor/fflate.mjs';
import { activate } from '../packages/ppt-studio/extension/extension.mjs';
import { buildDefaultStyle, validateSlideEntry } from '../packages/ppt-studio/extension/presets.mjs';
import { prepareNetworks } from '../packages/ppt-studio/extension/network.mjs';
import { library, examplePage, applyRecipe } from '../packages/ppt-studio/extension/asset-library.mjs';
import { compileSlide, layoutChoices } from '../packages/ppt-studio/extension/layout.mjs';
import { scorePlan } from '../packages/ppt-studio/extension/score.mjs';
import { buildDeckPptx } from '../packages/ppt-studio/extension/builder.mjs';

const style = buildDefaultStyle('Hiragino Sans GB', 'enterprise');
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-design-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  return dir;
}
test('gallery examples compile, have unique ids and export as editable objects without a graphic service', async (t) => {
  assert.equal(new Set(library.map((a) => a.id)).size, library.length);
  const slides = library.map(examplePage);
  for (const theme of ['enterprise', 'dark-tech', 'warm-editorial']) {
    const spec = buildDefaultStyle('Arial', theme);
    for (const slide of slides) {
      assert.deepEqual(validateSlideEntry(slide, 1), []);
      const plan = compileSlide(slide, spec);
      assert.equal(plan.layoutError, undefined);
      assert.equal(plan.design.eligible, true, slide.slots.title + ' ' + plan.design.reasons);
    }
  }
  const { pptxPath } = await buildDeckPptx({ slides, style, title: '设计资产检查' }, temp(t));
  const files = unzipSync(fs.readFileSync(pptxPath));
  for (const [i, s] of slides.entries()) {
    const xml = strFromU8(files['ppt/slides/slide' + (i + 1) + '.xml']);
    assert.doesNotMatch(xml, /<p:pic>/);
    if (['cycle', 'pyramid', 'funnel', 'network'].includes(s.slots.blocks[0].kind)) {
      assert.match(xml, /<a:custGeom>/);
      for (const label of s.slots.blocks[0].rows.flat()) assert.ok(xml.includes(label), label);
    }
  }
});
test('ELK preserves shared nodes, edge order and callbacks, and invalidates stale routes after edits', async () => {
  const input = examplePage(library.find((a) => a.id === 'shared'));
  const rows = [
    ['门店', '网关'],
    ['手机', '网关'],
    ['网关', '订单'],
    ['订单', '消息'],
    ['消息', '手机'],
  ];
  input.slots.blocks[0].rows = rows;
  const [updated] = await prepareNetworks([input]);
  const { right, down } = updated.slots.blocks[0].geometry;
  assert.notDeepEqual(right.nodes, down.nodes);
  for (const g of [right, down]) {
    assert.equal(g.nodes.length, 5);
    assert.equal(g.edges.length, rows.length);
    for (const [i, points] of g.edges.entries()) {
      for (const [j, [x, y]] of [points[0], points.at(-1)].entries()) {
        const n = g.nodes.find((n) => n.name === rows[i][j]);
        assert.ok(x >= n.x - 0.001 && x <= n.x + n.w + 0.001 && y >= n.y - 0.001 && y <= n.y + n.h + 0.001);
      }
      assert.ok(points.slice(1).every(([x, y], k) => points[k][0] === x || points[k][1] === y));
    }
  }
  input.slots.blocks[0].rows = [['重复', '重复']];
  assert.ok(validateSlideEntry(input, 1).length);
  await assert.rejects(prepareNetworks([input]));
});
test('ranking responds to real typography and blocks collisions; explicit choices and content survive', () => {
  const asset = library.find((a) => a.id === 'review'),
    page = examplePage(asset);
  page.slots.blocks[0].text = '客户反映登录后看不到自己的历史账单';
  const applied = applyRecipe(page, asset);
  assert.equal(applied.slots.blocks[0].text, page.slots.blocks[0].text);
  const plan = compileSlide(applied, style);
  const damaged = structuredClone(plan);
  const text = damaged.elements.filter((e) => e.type === 'text');
  text[0].options.x = -3;
  assert.equal(scorePlan(page, damaged).eligible, false);
  text[0].options = { ...text[1].options };
  assert.equal(scorePlan(page, damaged).eligible, false);
  const small = structuredClone(plan);
  small.elements.find((e) => e.options.objectName === 'block-0-text').options.fontSize = 11;
  assert.ok(scorePlan(page, small).score < plan.design.score);
  const auto = { ...page, slots: { ...page.slots, variant: 'auto', rhythm: 'training' } };
  const best = compileSlide(auto, style);
  const choices = layoutChoices(auto, style, 0, 1);
  assert.ok(best.design.compared > 1);
  assert.equal(best.design.score, Math.max(...choices.map((c) => c[2].score)));
  assert.equal(plan.design.variant, 'columns');
  assert.deepEqual(best, compileSlide(auto, style));
});
test('model tool and UI share recipes; geometry is internal and cannot add sample facts', async (t) => {
  const ext = activate({ dataDirectory: temp(t) });
  t.after(() => ext.dispose());
  const conv = 'gallery-test';
  const call = async (name, args) =>
    JSON.parse(
      (
        await ext.durableExtension.tools
          .find((tool) => tool.name === name)
          .execute(args, { conversationId: conv })
      ).output[0].text,
    );
  const { designLibrary } = await call('ppt_get_state', { includeDesignLibrary: true });
  assert.equal(designLibrary.length, library.length);
  assert.ok(designLibrary.every((a) => !a.blocks));
  const { id } = await call('ppt_create_or_attach', { action: 'create', title: '集成测试' });
  const ctx = { durableSessionId: conv, signal: new AbortController().signal };
  await ext.dataSources['ppt-data'].invoke(ctx, 'confirmGate', { deckId: id, gate: 'style', approved: true });
  const rows = [
    ['渠道', '派单'],
    ['派单', '工单库'],
  ];
  await call('ppt_upsert_slides', {
    mode: 'replace',
    slides: [
      {
        prototype: 'compose',
        slots: { title: '派单路径', assetId: 'service', blocks: [{ kind: 'network', rows }] },
      },
    ],
  });
  const state = await call('ppt_get_state', { includeSlidesDetail: true });
  const block = state.activeDeck.slides[0].slots.blocks[0];
  assert.deepEqual(block.rows, rows);
  assert.ok(!block.geometry);
  const preview = await ext.dataSources['ppt-data'].invoke(ctx, 'previewNetwork', { rows });
  assert.equal(preview.down.edges.length, rows.length);
});
