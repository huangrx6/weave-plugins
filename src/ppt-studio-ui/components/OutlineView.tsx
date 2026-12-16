import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2, Sparkles } from 'lucide-react';
import { dispatchToAi, invoke, notifyHost } from '../bridge';
import { report } from '../model';
import type { DeckRecord, PptSnapshot, OutlineItem, DeckBrief } from '../types';
const labels: Record<keyof DeckBrief, { label: string; placeholder: string }> = {
  purpose: { label: '汇报目的', placeholder: '例如：季度经营复盘 / 客户方案汇报 / 产品发布' },
  audience: { label: '听众', placeholder: '例如：管理层 / 研发团队 / 外部客户' },
  occasion: { label: '场合', placeholder: '例如：现场演讲（少字）/ 邮件阅读版' },
  durationOrPages: { label: '时长 / 页数', placeholder: '例如：12 页 / 15 分钟' },
  coreMessage: { label: '核心结论', placeholder: '听众离场后最应记住的一句话' },
  materialsSummary: { label: '原始材料、来源与配图要求', placeholder: '粘贴原始文档、数据要点、参考风格或配图说明…' },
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
  const [briefOpen, setBriefOpen] = useState(!deck.outline.length);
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
  function addPage() {
    setItems([
      ...items,
      {
        id: 'p_' + crypto.randomUUID().slice(0, 8),
        prototype: items.length ? 'points' : 'cover',
        title: '',
        coreMessage: '',
        dataNote: '',
      },
    ]);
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
        <div className="page-head">
          <div className="page-head-copy">
            <h1>{items.length ? '逐页大纲' : '准备一份演示文稿'}</h1>
            <p>{items.length ? '先对齐每页核心结论与原型结构，确认后再锁定设计风格。' : '填写需求简报，或直接在对话中发素材让 AI 梳理逐页大纲。'}</p>
          </div>
          <div className="page-head-actions">
            <button className="accent-btn" disabled={busy} onClick={() => submit('draft')}>
              <Sparkles />
              <span>{items.length ? '让 AI 重新规划' : '让 AI 梳理大纲'}</span>
            </button>
            <button className="secondary" onClick={addPage}>
              <Plus />
              <span>添加一页</span>
            </button>
          </div>
        </div>

        <section className="section-card">
          <button
            type="button"
            className="section-card-head"
            aria-expanded={briefOpen}
            onClick={() => setBriefOpen((open) => !open)}
          >
            {briefOpen ? <ChevronDown /> : <ChevronRight />}
            <span className="section-card-title">需求与材料</span>
            <small>{brief.audience || brief.purpose || '补充受众、目标与原始素材'}</small>
          </button>
          {briefOpen && (
            <div className="section-card-body">
              <div className="form-grid">
                <label className="wide">
                  <span>文稿名称</span>
                  <input value={title} placeholder="输入演示文稿标题" onChange={(e) => setTitle(e.target.value)} />
                </label>
                {Object.entries(labels).map(([key, meta]) => {
                  const k = key as keyof DeckBrief;
                  const props = {
                    value: brief[k] || '',
                    placeholder: meta.placeholder,
                    onChange: (e: any) => setBrief({ ...brief, [key]: e.target.value }),
                  };
                  return (
                    <label key={key} className={k === 'materialsSummary' || k === 'coreMessage' ? 'wide' : ''}>
                      <span>{meta.label}</span>
                      {k === 'materialsSummary' ? <textarea rows={4} {...props} /> : <input {...props} />}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {!items.length ? (
          <div className="outline-empty">
            <div className="outline-empty-copy">
              <b>还没有逐页大纲</b>
              <p>填完简报点击「让 AI 梳理大纲」，或手动添加页面后再进入风格选择。</p>
            </div>
            <div className="row">
              <button className="accent-btn" disabled={busy} onClick={() => submit('draft')}>
                <Sparkles />
                让 AI 梳理大纲
              </button>
              <button className="secondary" onClick={addPage}>
                <Plus />
                手动添加一页
              </button>
            </div>
          </div>
        ) : (
          <div className="outline-list">
            {items.map((o, i) => (
              <div
                className="paper outline-card"
                draggable
                onDragStart={() => setDrag(i)}
                onDragEnd={() => setDrag(-1)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => move(drag, i)}
                key={o.id}
              >
                <div className="row outline-card-head">
                  <span className="page-index">{String(i + 1).padStart(2, '0')}</span>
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
                  <div className="outline-card-tools">
                    <button className="icon-btn" title="上移" disabled={!i} onClick={() => move(i, i - 1)}>
                      <ArrowUp />
                    </button>
                    <button className="icon-btn" title="下移" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                      <ArrowDown />
                    </button>
                    <button className="icon-btn danger" title="删除" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </button>
                  </div>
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
          </div>
        )}

        <div className="actionbar spread">
          <small className="actionbar-meta">
            {items.length ? `已规划 ${items.length} 页大纲` : '至少规划 1 页后可确认并进入风格选择'}
          </small>
          <div className="row">
            <button className="secondary" disabled={busy} onClick={() => submit('save')}>
              保存草稿
            </button>
            <button className="primary" disabled={!items.length || busy} onClick={() => submit('approve')}>
              确认大纲，选择风格
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
