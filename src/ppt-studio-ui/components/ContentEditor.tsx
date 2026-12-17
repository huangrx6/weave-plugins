import { Choice } from '../../shared/Choice';
import { blocks, prose } from '../../../packages/ppt-studio/extension/composition.mjs';
import { Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import type { SlideEntry } from '../types';
const fields = {
  cover: 'eyebrow title subtitle rows meta',
  compose: 'eyebrow title blocks note source',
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
    if (k === 'blocks') return <BlockEditor key={k} value={value || []} update={update} />;
    if (k === 'rows' && slide.prototype === 'cover')
      return (
        <ArrayEditor
          key={k}
          field="rows"
          label="企业封面 · 时间 | 动作"
          value={value}
          change={update}
          strict
        />
      );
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
  strict = false,
  field,
  label,
  value,
  change,
}: {
  strict?: boolean;
  field: string;
  label: string;
  value: any;
  change: (v: any) => void;
}) {
  const table = field === 'rows',
    comma = ['headers', 'categories', 'values'].includes(field);
  const text = (value || [])
    .map((v: any) => (table ? v.join(strict ? '|' : ' | ') : v))
    .join(comma ? '，' : '\n');
  function edit(s: string) {
    const parseComma = (str: string) => str.split(/[,，\t]/).map((t) => t.trim());
    const parseRow = (str: string) =>
      strict || /[|\t]/.test(str) ? str.split(/[|\t]/).map((t) => (strict ? t : t.trim())) : parseComma(str);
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

type Component = {
  kind: string;
  title?: string;
  text?: string;
  rows?: string[][];
  primary?: boolean;
  wide?: boolean;
};
function BlockEditor({ value, update }: { value: Component[]; update: (v: Component[]) => void }) {
  const catalog: Record<string, string[]> = blocks;
  function move(i: number, delta: number) {
    const next = value.slice();
    next.splice(i + delta, 0, ...next.splice(i, 1));
    update(next);
  }
  return (
    <div className="group">
      <div className="row spread group-head">
        <b>视觉组件</b>
        <button
          className="secondary"
          disabled={value.length >= 6}
          onClick={() => update([...value, { kind: 'text', text: '' }])}
        >
          <Plus />
          添加
        </button>
      </div>
      {value.map((item, i) => {
        const edit = (patch: Partial<Component>) =>
          update(value.map((v, j) => (i === j ? { ...v, ...patch } : v)));
        return (
          <div className="group-item" key={i}>
            <div className="row spread group-item-head">
              <span className="group-item-badge">{i + 1}</span>
              <div className="row">
                <button className="icon-btn" aria-label="上移组件" disabled={!i} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </button>
                <button
                  className="icon-btn"
                  aria-label="下移组件"
                  disabled={i === value.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  className="icon-btn danger"
                  aria-label="移除组件"
                  disabled={value.length === 1}
                  onClick={() => update(value.filter((_, j) => i !== j))}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <Choice
              label="组件类型"
              value={item.kind}
              options={Object.entries(catalog).map(([value, [label]]) => ({ value, label }))}
              onChange={(kind) => {
                if (prose(kind) === prose(item.kind)) return edit({ kind });
                if (prose(kind))
                  edit({ kind, text: item.rows?.map((r) => r.join(' ')).join('\n'), rows: undefined });
                else edit({ kind, rows: item.text?.split('\n').map((v) => [v]) || [], text: undefined });
              }}
            />
            <label>
              小标题
              <textarea rows={1} value={item.title || ''} onChange={(e) => edit({ title: e.target.value })} />
            </label>
            {prose(item.kind) ? (
              <label>
                {catalog[item.kind]?.[1]}
                <textarea rows={2} value={item.text || ''} onChange={(e) => edit({ text: e.target.value })} />
              </label>
            ) : (
              <ArrayEditor
                field="rows"
                label={catalog[item.kind]?.[1] || '内容'}
                value={item.rows}
                change={(rows) => edit({ rows })}
                strict
              />
            )}
            <div className="row">
              <label className="row">
                <input
                  type="checkbox"
                  checked={!!item.primary}
                  onChange={(e) => edit({ primary: e.target.checked })}
                />
                重点
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={!!item.wide}
                  onChange={(e) => edit({ wide: e.target.checked })}
                />
                优先通栏
              </label>
            </div>
          </div>
        );
      })}
    </div>
  );
}
