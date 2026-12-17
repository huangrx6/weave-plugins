import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, strFromU8 } from '../packages/ppt-studio/extension/vendor/fflate.mjs';
import { pageGuide, contentSuggestions, outlineGuide } from '../packages/ppt-studio/extension/page-guide.mjs';
import { buildDefaultStyle, validateSlideEntry } from '../packages/ppt-studio/extension/presets.mjs';
import { visualPlan, promptSheet } from '../packages/ppt-studio/extension/design.mjs';
import { compileSlide } from '../packages/ppt-studio/extension/layout.mjs';
import { buildDeckPptx } from '../packages/ppt-studio/extension/builder.mjs';

const style = buildDefaultStyle('Arial', 'enterprise');
const page = (prototype, slots) => ({ id: prototype, prototype, slots });
test('differentiate exact rules, real evidence, quantitative comparisons and dependencies', () => {
  const medium = (title, blocks = []) => pageGuide(page('compose', { title, blocks })).medium;
  assert.equal(outlineGuide({ prototype: 'compose', coreMessage: '多个系统间的依赖关系' }).medium, 'network');
  assert.equal(outlineGuide({ prototype: 'points', dataNote: '年度同比' }).medium, 'data');
  assert.equal(medium('使用期限为三天'), 'text');
  assert.equal(medium('系统调用关系'), 'network');
  assert.equal(medium('点击确认按钮'), 'proof');
  assert.equal(medium('查看接头部位'), 'object');
  assert.equal(medium('观察接待现场'), 'scene');
  assert.equal(medium('分级处理', [{ kind: 'decision' }]), 'decision');
  assert.equal(medium('订单处理', [{ kind: 'network' }]), 'network');
  assert.equal(medium('筛选条件', [{ kind: 'funnel' }]), 'diagram');
  assert.equal(medium('同比', [{ kind: 'bars' }]), 'data');
  assert.ok(pageGuide(page('stats', { title: '各地销量' })).issues.some((s) => s.includes('来源')));
});
test('distinguish purposeful pauses, missing support and pressure in one region without counting metadata', () => {
  const sparse = page('points', { title: '检查顺序', items: [{ heading: '检查顺序' }] });
  assert.equal(pageGuide(sparse).density, '偏空');
  const text = '核对流程'.repeat(50);
  const s = page('compose', {
    title: '核对',
    blocks: [{ kind: 'checks', rows: [['核对', '证据']], geometry: { text } }],
  });
  assert.equal(pageGuide({ ...s, notes: text }).units, pageGuide(s).units);
  assert.equal(pageGuide(s).density, '适中');
  assert.equal(pageGuide(page('section', { title: '观察' })).density, '留白');
  s.slots.blocks.push({ kind: 'text', text });
  assert.equal(pageGuide(s).density, '偏满');
  assert.match(pageGuide(s).issues[0], /第 2 个组件/);
  s.slots.locked = true;
  assert.deepEqual(contentSuggestions([s], style), []);
  assert.match(pageGuide(page('closing', { title: '谢谢' })).issues[0], /收尾/);
});
test('only request originals for evidence and preserve the image brief when swapping layouts', () => {
  const s = page('compose', {
    title: '核对界面',
    blocks: [{ kind: 'text', text: '确认当前版本' }],
    imageUse: 'inset',
    visuals: [{ subject: '系统截图' }],
  });
  assert.deepEqual(validateSlideEntry(s, 1), []);
  const [f] = visualPlan(s, style);
  assert.equal(f.ratio, '1:1');
  assert.equal(f.sourceOnly, true);
  assert.match(f.prompt, /仅用原图/);
  assert.doesNotMatch(promptSheet([s], style), /镜头与光影/);
  assert.match(f.english, /original only/);
  assert.equal(
    compileSlide(s, style, 1, 1, true).elements.some((e) => e.type === 'image'),
    true,
  );
  assert.equal(
    compileSlide(s, style).elements.some((e) => e.type === 'image'),
    false,
  );
  s.slots.variant = 'plain';
  assert.equal(promptSheet([s], style), '');
});
test('photo backgrounds protect editable text, reject incompatible modes and fall back without missing artwork', () => {
  const s = page('cover', { title: '现场交接', backdrop: 'photo', visuals: [{ subject: '交接文件夹' }] });
  assert.deepEqual(validateSlideEntry(s, 1), []);
  assert.equal(visualPlan(s, style)[0].ratio, '16:9');
  assert.match(visualPlan(s, style)[0].prompt, /55%/);
  assert.equal(compileSlide(s, style).background.photo, undefined);
  assert.equal(compileSlide(s, style, 1, 1, true).background.stops[0].opacity, 100);
  s.slots.variant = 'left';
  assert.equal(compileSlide(s, style, 1, 1, true).background.stops.at(-1).opacity, 100);
  s.slots.visuals[0].sourceOnly = true;
  assert.ok(validateSlideEntry(s, 1).length);
  assert.ok(
    validateSlideEntry(
      page('chart', {
        backdrop: 'gradient',
        title: '同比',
        categories: ['甲'],
        series: [{ name: '个数', values: [2] }],
      }),
      1,
    ).length,
  );
});
test('export native gradient, cropped background, editable actions, notes and unaffected solid slide', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.copyFileSync(
    'packages/ppt-studio/extension/themes/enterprise.jpg',
    path.join(dir, 'assets', 'photo.jpg'),
  );
  const slides = [
    page('cover', { title: '试运营', image: 'assets/photo.jpg', backdrop: 'photo' }),
    page('closing', { title: '接下来做什么', nextSteps: ['确认计划', '现场试行'], backdrop: 'gradient' }),
    page('section', { title: '实操', number: '01', backdrop: 'solid' }),
  ];
  slides[1].notes = '带教说明';
  const { pptxPath } = await buildDeckPptx({ slides, style }, dir);
  const files = unzipSync(fs.readFileSync(pptxPath));
  const xml = (i) => strFromU8(files['ppt/slides/slide' + i + '.xml']);
  assert.equal(compileSlide(slides[0], style).design.eligible, true);
  assert.match(xml(1), /<p:pic>[\s\S]*<a:srcRect /);
  assert.match(xml(1), /<a:alpha val="0"/);
  assert.match(xml(2), /<p:bgPr><a:gradFill>/);
  assert.match(xml(2), /<a:t>现场试行/);
  assert.match(strFromU8(files['ppt/notesSlides/notesSlide2.xml']), /带教说明/);
  assert.doesNotMatch(xml(3), /<a:gradFill>/);
});
