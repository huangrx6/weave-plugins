import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openPptStore } from '../packages/ppt-studio/extension/store.mjs';
import { reviewCopy } from '../packages/ppt-studio/extension/copy-review.mjs';
import { compileSlide } from '../packages/ppt-studio/extension/layout.mjs';
import { buildDefaultStyle } from '../packages/ppt-studio/extension/presets.mjs';
import { buildDeckPptx } from '../packages/ppt-studio/extension/builder.mjs';

const style = buildDefaultStyle('Arial', 'enterprise');
const slide = (title, ...items) => ({
  id: 'job',
  prototype: 'points',
  slots: { title, items: items.map(([heading, body]) => ({ heading, body })) },
});
const facts = [{ id: 'job', keyFacts: ['5 分钟', '未经复核不得放行'] }];
const complete = slide(
  '异常批次需要复核',
  [
    '发现差额',
    '拣货员核对实物数量和批次。账面与实物不符时，请在 5 分钟内通知仓库主管，提交含库位和批次号的清点记录。',
  ],
  ['复查', '当班主管与另一名拣货员共同复点，登记复核结果。未经复核不得放行。'],
  ['交班', '在交接单上注明仍未解决的批次。'],
);
function temp(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-writing-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('copy review catches slogan-only, unsupported and repeated prose but does not require padding', () => {
  const issue = (page) => reviewCopy([page])[0].issues.join(' ');
  assert.match(issue(slide('提高效率', ['沟通', '加强沟通'], ['操作', '优化流程'])), /只有目标/);
  assert.match(issue(slide('效率显著提升', ['原因', '调整了排班顺序'])), /比较对象/);
  assert.match(
    issue(slide('出库要求', ['审批', '请按规定完成核对'], ['发货', '请按规定完成核对'])),
    /正文重复/,
  );
  assert.equal(issue(slide('先核对批号', ['例外', '换货时核对新旧两张单。'])), '');
  assert.equal(issue(complete), '');
  assert.equal(issue({ prototype: 'section', slots: { title: '优化流程' } }), '');
});
test('keep literal requirements through outline storage, reject metadata, mismatched units or substring numbers', (t) => {
  const store = openPptStore(temp(t));
  try {
    const { id } = store.createDeck({ title: '复查' });
    store.setOutline(id, { outline: [{ ...facts[0], prototype: 'points', title: '复查' }], byAgent: true });
    const { outline } = store.getDeck(id);
    assert.deepEqual(outline[0].keyFacts, facts[0].keyFacts);
    const s = slide('入库', ['准备', '15 分钟或 0.5 分钟，最长 5 小时']);
    s.notes = '未经复核不得放行';
    s.slots.visuals = [{ subject: '5 分钟' }];
    s.slots.geometry = { text: '5 分钟' };
    const [bad] = reviewCopy([s], outline);
    assert.deepEqual(bad.missing, facts[0].keyFacts);
    assert.match(bad.issues.join(' '), /只出现在讲稿/);
    const follow = { ...complete, id: 'job__part_2' };
    const [first, second] = reviewCopy([s, follow], outline);
    assert.equal(first.checked, 2);
    assert.deepEqual(first.missing, []);
    assert.equal(second.checked, 0);
  } finally {
    store.close();
  }
});
test('rendered review uses edited text and does not let layout eligibility hide missing facts', async (t) => {
  const plan = compileSlide(complete, style);
  assert.equal(plan.layout, 'points-reading');
  const paragraphs = plan.elements.filter((e) => e.options.objectName.startsWith('item-label-'));
  assert.equal(paragraphs.length, 3);
  assert.ok(paragraphs[0].options.h > paragraphs[2].options.h);
  assert.ok(paragraphs.every((e) => e.options.fontSize >= 17));
  const edited = structuredClone(complete);
  edited.slots.canvasEdits = {
    layout: plan.layout,
    items: { 'item-label-1': { from: paragraphs[1].data, text: '复查后登记。' } },
  };
  const result = await buildDeckPptx({ slides: [edited], style, outline: facts }, temp(t));
  assert.equal(result.design[0].eligible, true);
  assert.deepEqual(result.copyReview[0].missing, ['未经复核不得放行']);
});
test('facts do not jump between unrelated pages or adjacent cells', () => {
  const s = slide('交接', ['结果', '未经复核'], ['不得放行', '见原单']);
  const other = { ...complete, id: 'other' };
  assert.deepEqual(reviewCopy([s, other], facts)[0].missing, facts[0].keyFacts);
});
