import { Choice } from '../../shared/Choice';
import { Plus, Trash2 } from 'lucide-react';
import type { SlideEntry } from '../types';
const fields = {
  cover: 'eyebrow title subtitle meta',
  section: 'number title subtitle',
  statement: 'title statement supporting source',
  points: 'eyebrow title heading items note source',
  split: 'title heading bullets body source',
  stats: 'eyebrow title metrics note source',
  chart: 'title chartType stacked categories series takeawayTitle takeaways source',
  compare: 'title columns source',
  process: 'eyebrow title steps note source',
  table: 'title headers rows note source',
  quote: 'eyebrow title quote author role items note source',
  closing: 'title subtitle nextSteps contact',
};
const labels: Record<string, string> = {
  title: '标题',
  eyebrow: '眉标',
  subtitle: '副标题',
  meta: '署名 / 日期',
  number: '章节编号',
  statement: '结论',
  supporting: '依据',
  source: '来源',
  items: '要点',
  nodes: '本层节点（分层架构图）',
  output: '交付结果',
  when: '时间节点',
  heading: '小标题',
  body: '正文',
  bullets: '分行要点',
  metrics: '指标',
  value: '数值',
  label: '指标名',
  detail: '补充说明',
  chartType: '图表类型',
  stacked: '堆叠',
  categories: '分类',
  series: '数据系列',
  name: '名称',
  values: '数值',
  takeawayTitle: '旁注标题',
  takeaways: '关键发现',
  columns: '对比列',
  points: '分行要点',
  highlight: '强调本列',
  tag: '标签',
  steps: '步骤',
  step: '负责人或序号',
  headers: '表头',
  rows: '数据行',
  note: '注释',
  quote: '引言',
  author: '作者',
  role: '身份',
  nextSteps: '下一步',
  contact: '联系方式',
};
const groups: Record<string, string[]> = {
  items: ['heading', 'nodes', 'body'],
  metrics: ['value', 'label', 'detail'],
  columns: ['tag', 'heading', 'points', 'highlight'],
  steps: ['when', 'step', 'heading', 'detail', 'output'],
  series: ['name', 'values'],
};
const multi = [
  'nodes',
  'points',
  'bullets',
  'nextSteps',
  'takeaways',
  'headers',
  'categories',
  'values',
  'rows',
];
export function ContentEditor({ slide, change }: { slide: SlideEntry; change: (v: SlideEntry) => void }) {
  function field(k: string, value: any, update: (v: any) => void, nested = false): React.ReactNode {
    const name =
      k === 'heading' && slide.prototype === 'points' && !nested
        ? '分支图中心（不填则按要点或分层排版）'
        : labels[k] || k;
    if (groups[k]) {
      const list = value || [];
      return (
        <div key={k} className="group">
          <div className="row spread group-head">
            <b>{name}</b>
            <button className="secondary" onClick={() => update([...list, {}])}>
              <Plus />
              添加
            </button>
          </div>
          {list.map((item: any, i: number) => (
            <div className="group-item" key={i}>
              <div className="row spread group-item-head">
                <span className="group-item-badge">
                  {name} {i + 1}
                </span>
                <button
                  className="icon-btn danger"
                  title="移除"
                  aria-label="移除"
                  onClick={() => update(list.filter((_: unknown, j: number) => j !== i))}
                >
                  <Trash2 />
                </button>
              </div>
              {groups[k]
                .filter((prop) => slide.prototype !== 'quote' || prop !== 'nodes')
                .map((prop) =>
                  field(
                    prop,
                    item?.[prop],
                    (v) => update(list.map((a: any, j: number) => (j === i ? { ...a, [prop]: v } : a))),
                    true,
                  ),
                )}
            </div>
          ))}
        </div>
      );
    }
    if (k === 'chartType')
      return (
        <label key={k}>
          {name}
          <Choice
            label="图表类型"
            value={String(value || 'col')}
            options={Object.entries({
              col: '柱形',
              bar: '条形',
              line: '折线',
              pie: '饼图',
              doughnut: '环形',
            }).map(([value, label]) => ({ value, label }))}
            onChange={update}
          />
        </label>
      );
    if (['highlight', 'stacked'].includes(k))
      return (
        <label className="row" key={k}>
          <input type="checkbox" checked={!!value} onChange={(e) => update(e.target.checked)} />
          {name}
        </label>
      );
    if (multi.includes(k))
      return <ArrayEditor key={k} field={k} label={name} value={value} change={update} />;
    return (
      <label key={k}>
        {name}
        <textarea
          rows={['body', 'statement', 'supporting', 'quote'].includes(k) ? 3 : 1}
          value={value ?? ''}
          onChange={(e) => update(e.target.value)}
        />
      </label>
    );
  }
  return (
    <>
      {fields[slide.prototype]
        .split(' ')
        .map((k) =>
          field(k, slide.slots[k], (value) => change({ ...slide, slots: { ...slide.slots, [k]: value } })),
        )}
    </>
  );
}
function ArrayEditor({
  field,
  label,
  value,
  change,
}: {
  field: string;
  label: string;
  value: any;
  change: (v: any) => void;
}) {
  const table = field === 'rows',
    comma = ['headers', 'categories', 'values'].includes(field);
  const text = (value || []).map((v: any) => (table ? v.join(' | ') : v)).join(comma ? '，' : '\n');
  function edit(s: string) {
    const parseComma = (str: string) => str.split(/[,，\t]/).map((t) => t.trim());
    const parseRow = (str: string) =>
      /[|\t]/.test(str) ? str.split(/[|\t]/).map((t) => t.trim()) : parseComma(str);
    const values = !s ? [] : comma ? parseComma(s) : s.split('\n');
    change(
      field === 'values'
        ? values.map((v) => (v !== '' && Number.isFinite(Number(v)) ? Number(v) : v))
        : table
          ? values.map(parseRow)
          : values,
    );
  }
  return (
    <label>
      {label} · {comma ? '逗号分隔' : table ? '每行一条，列用 | 分隔' : '每行一条'}
      <textarea rows={table ? 5 : 3} value={text} onChange={(e) => edit(e.target.value)} />
    </label>
  );
}
