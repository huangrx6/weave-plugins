import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Sparkles } from 'lucide-react';
import { dispatchToAi, invoke, notifyHost } from '../bridge';
import { report } from '../model';
import type { DeckRecord, PptSnapshot, OutlineItem, DeckBrief } from '../types';
const labels: Record<keyof DeckBrief, string> = {
  purpose: '汇报目的',
  audience: '听众',
  occasion: '场合',
  durationOrPages: '时长 / 页数',
  coreMessage: '想让听众记住什么？',
  materialsSummary: '原始材料、来源与配图要求',
};
export function OutlineView({
  deck,
  snapshot,
  next,
}: {
  deck: DeckRecord;
  snapshot: PptSnapshot;
  next: () => void;
}) {
  const [title, setTitle] = useState(deck.title),
    [brief, setBrief] = useState(deck.brief),
    [items, setItems] = useState(deck.outline);
  const [busy, setBusy] = useState(false),
    [drag, setDrag] = useState(-1);
  function move(i: number, j: number) {
    if (j < 0 || j >= items.length || i < 0) return;
    const copy = items.slice();
    copy.splice(j, 0, ...copy.splice(i, 1));
    setItems(copy);
  }
  function edit(i: number, patch: Partial<OutlineItem>) {
    setItems(items.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  }
  async function submit(action: 'approve' | 'draft' | 'save') {
    if (!title.trim() || items.some((item) => !item.title.trim()))
      return notifyHost('请填写文稿和每页标题', 'warning');
    setBusy(true);
    try {
      const saved = await invoke<DeckRecord>('setOutline', {
        deckId: deck.id,
        title,
        brief,
        outline: items,
        confirmed: action === 'approve',
      });
      if (action === 'approve') {
        await invoke('confirmGate', { deckId: deck.id, gate: 'outline' });
        next();
      } else if (action === 'draft')
        dispatchToAi(
          snapshot.conversationId,
          '请使用 ppt-studio 读取文稿 ' +
            saved.code +
            ' 的需求与材料，梳理逐页结论和证据。用 ppt_set_outline 提交大纲后等我确认。',
        );
      else notifyHost('已保存草稿', 'success');
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="scroll">
      <div className="flow">
        <h1>{items.length ? '逐页大纲' : '准备一份演示文稿'}</h1>
        <details open={!items.length}>
          <summary>需求与材料</summary>
          <div className="form-grid">
            <label className="wide">
              文稿名称
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            {Object.entries(labels).map(([key, label]) => {
              const k = key as keyof DeckBrief;
              const props = {
                value: brief[k] || '',
                onChange: (e: any) => setBrief({ ...brief, [key]: e.target.value }),
              };
              return (
                <label key={key} className={k === 'materialsSummary' || k === 'coreMessage' ? 'wide' : ''}>
                  {label}
                  {k === 'materialsSummary' ? <textarea rows={5} {...props} /> : <input {...props} />}
                </label>
              );
            })}
          </div>
        </details>
        <div className="row">
          <button disabled={busy} onClick={() => submit('draft')}>
            <Sparkles /> {items.length ? '重新规划' : '让 AI 梳理大纲'}
          </button>
          <button
            onClick={() =>
              setItems([
                ...items,
                {
                  id: 'p_' + crypto.randomUUID().slice(0, 8),
                  prototype: items.length ? 'points' : 'cover',
                  title: '',
                  coreMessage: '',
                  dataNote: '',
                },
              ])
            }
          >
            <Plus />
            添加一页
          </button>
        </div>
        {items.map((o, i) => (
          <div
            className="paper"
            draggable
            onDragStart={() => setDrag(i)}
            onDragEnd={() => setDrag(-1)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => move(drag, i)}
            key={o.id}
          >
            <div className="row">
              <b>{i + 1}</b>
              <select
                aria-label="页面类型"
                value={o.prototype}
                onChange={(e) => edit(i, { prototype: e.target.value as OutlineItem['prototype'] })}
              >
                {Object.values(snapshot.prototypeMeta).map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button title="上移" disabled={!i} onClick={() => move(i, i - 1)}>
                <ArrowUp />
              </button>
              <button title="下移" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDown />
              </button>
              <button title="删除" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                <Trash2 />
              </button>
            </div>
            {(['title', 'coreMessage', 'dataNote'] as const).map((k, j) => (
              <input
                key={k}
                placeholder={['本页标题', '核心结论', '依据或配图安排'][j]}
                value={o[k]}
                onChange={(e) => edit(i, { [k]: e.target.value })}
              />
            ))}
          </div>
        ))}
        <div className="actionbar">
          <button disabled={busy} onClick={() => submit('save')}>
            保存草稿
          </button>
          <button className="primary" disabled={!items.length || busy} onClick={() => submit('approve')}>
            确认大纲，选择风格
          </button>
        </div>
      </div>
    </section>
  );
}
