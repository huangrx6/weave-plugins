import { outlineGuide } from '../../../packages/ppt-studio/extension/page-guide.mjs';
import { Choice } from '../../shared/Choice';
import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FileText,
  GripVertical,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { dispatchToAi, invoke, notifyHost } from '../bridge';
import { canIllustrate, report } from '../model';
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
  onChanged,
  goSlides,
}: {
  deck: DeckRecord;
  snapshot: PptSnapshot;
  next: () => void;
  onChanged: (changed: boolean) => void;
  goSlides?: () => void;
}) {
  const [title, setTitle] = useState(deck.title);
  const [brief, setBrief] = useState(deck.brief);
  const [items, setItems] = useState(deck.outline);
  // -1 means "需求与材料" brief panel is selected; 0..n-1 selects an outline page.
  const [selected, setSelected] = useState<number>(deck.outline.length ? 0 : -1);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(-1);

  const isDirty =
    title !== deck.title ||
    JSON.stringify(brief) !== JSON.stringify(deck.brief) ||
    JSON.stringify(items) !== JSON.stringify(deck.outline);
  useEffect(() => {
    onChanged(isDirty);
    return () => onChanged(false);
  }, [isDirty, onChanged]);

  function resetChanges() {
    setTitle(deck.title);
    setBrief(deck.brief);
    setItems(deck.outline);
  }

  const activeIndex = items.length === 0 ? -1 : selected >= items.length ? items.length - 1 : selected;
  const activeItem = activeIndex >= 0 ? items[activeIndex] : null;
  const guidance = activeItem && outlineGuide(activeItem);

  function move(i: number, j: number) {
    if (j < 0 || j >= items.length || i < 0 || i === j) return;
    const copy = items.slice();
    copy.splice(j, 0, ...copy.splice(i, 1));
    setItems(copy);
    if (activeIndex === i) setSelected(j);
    else if (activeIndex > i && activeIndex <= j) setSelected(activeIndex - 1);
    else if (activeIndex < i && activeIndex >= j) setSelected(activeIndex + 1);
  }

  function edit(i: number, patch: Partial<OutlineItem>) {
    setItems(items.map((v, k) => (k === i ? { ...v, ...patch } : v)));
  }

  function addPage() {
    const nextItems: OutlineItem[] = [
      ...items,
      {
        id: 'p_' + crypto.randomUUID().slice(0, 8),
        prototype: items.length ? 'points' : 'cover',
        title: '',
        coreMessage: '',
        dataNote: '',
      },
    ];
    setItems(nextItems);
    setSelected(nextItems.length - 1);
  }

  function removePage(i: number) {
    const nextItems = items.filter((_, j) => j !== i);
    setItems(nextItems);
    if (!nextItems.length) setSelected(-1);
    else if (activeIndex >= nextItems.length) setSelected(nextItems.length - 1);
    else if (activeIndex > i) setSelected(activeIndex - 1);
  }

  async function submit(action: 'approve' | 'draft' | 'save' | 'sync') {
    if (!title.trim() || items.some((item) => !item.title.trim()))
      return notifyHost('请填写文稿和每页标题', 'warning');
    setBusy(true);
    try {
      const keepConfirmed = action === 'approve' || (deck.outlineConfirmed && (action === 'save' || action === 'sync'));
      const saved = await invoke<DeckRecord>('setOutline', {
        deckId: deck.id,
        title,
        brief,
        outline: items,
        confirmed: keepConfirmed,
      });
      if (action === 'approve') {
        await invoke('confirmGate', { deckId: deck.id, gate: 'outline' });
        next();
      } else if (action === 'sync') {
        notifyHost('大纲已更新，正在通知 AI 增量同步页面', 'success');
        dispatchToAi(
          snapshot.conversationId,
          '我已更新 ' +
            saved.code +
            ' 的大纲。请读取最新大纲与现有幻灯片，仅针对新增或修改的页面用 ppt_upsert_slides（merge/patch）增量同步，保留其余已确认页面。完成后运行 ppt_build_and_qa。',
        );
      } else if (action === 'draft')
        dispatchToAi(
          snapshot.conversationId,
          '请使用 ppt-studio 读取文稿 ' +
            saved.code +
            ' 的需求与材料，梳理逐页结论和证据。用 ppt_set_outline 提交大纲后等我确认。',
        );
      else notifyHost(deck.outlineConfirmed ? '大纲修改已保存' : '已保存草稿', 'success');
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="outline-shell">
      <div className="outline-workspace">
        {/* Left rail: Brief entry + compact scannable page list */}
        <aside className="outline-rail" aria-label="大纲目录">
          <div className="outline-rail-head">
            <div className="outline-rail-title">
              <b>大纲目录</b>
              <span className="outline-count">{items.length} 页</span>
            </div>
            <button className="secondary icon-btn" title="添加一页" aria-label="添加一页" onClick={addPage}>
              <Plus />
            </button>
          </div>

          <button
            type="button"
            className={`outline-brief-tab${activeIndex === -1 ? ' is-selected' : ''}`}
            onClick={() => setSelected(-1)}
          >
            <FileText />
            <div className="outline-brief-tab-copy">
              <b>需求与材料</b>
              <small>{brief.audience || brief.purpose || '文稿背景、受众与素材'}</small>
            </div>
          </button>

          <div className="outline-rail-divider" />

          <div className="outline-rail-list">
            {items.length === 0 ? (
              <div className="outline-rail-empty">
                <small>还没有页面，可在右侧填简报后让 AI 生成，或点上方 + 手动添加。</small>
              </div>
            ) : (
              items.map((o, i) => {
                const protoLabel = snapshot.prototypeMeta[o.prototype]?.short || snapshot.prototypeMeta[o.prototype]?.label || o.prototype;
                const isSelected = activeIndex === i;
                return (
                  <div
                    key={o.id}
                    className={`outline-row${isSelected ? ' is-selected' : ''}${drag === i ? ' is-dragging' : ''}`}
                    draggable
                    onDragStart={() => setDrag(i)}
                    onDragEnd={() => setDrag(-1)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => move(drag, i)}
                    onClick={() => setSelected(i)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(i);
                      }
                    }}
                  >
                    <span className="outline-row-grip" aria-hidden="true">
                      <GripVertical />
                    </span>
                    <span className="outline-row-num">{String(i + 1).padStart(2, '0')}</span>
                    <div className="outline-row-copy">
                      <div className="outline-row-top">
                        <span className="outline-row-title">{o.title.trim() || '未命名页面'}</span>
                        <span className="outline-row-proto">{protoLabel}</span>
                      </div>
                      {o.coreMessage.trim() && (
                        <small className="outline-row-sub">{o.coreMessage}</small>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right detail pane: Brief editor OR selected page editor */}
        <div className="outline-detail">
          <div className="outline-detail-inner">
            {activeIndex === -1 || !activeItem ? (
              <>
                <div className="page-head">
                  <div className="page-head-copy">
                    <h1>需求与材料</h1>
                    <p>明确受众、目标与原始素材，让 AI 生成结构更精准的逐页大纲。</p>
                  </div>
                  <div className="page-head-actions">
                    <button className="accent-btn" disabled={busy} onClick={() => submit('draft')}>
                      <Sparkles />
                      <span>{items.length ? '让 AI 重新规划' : '让 AI 梳理大纲'}</span>
                    </button>
                  </div>
                </div>
                <div className="section-card">
                  <div className="section-card-body is-flat">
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
                            {k === 'materialsSummary' ? <textarea rows={5} {...props} /> : <input {...props} />}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="page-head">
                  <div className="page-head-copy">
                    <div className="outline-detail-kicker">
                      <span className="page-index">第 {String(activeIndex + 1).padStart(2, '0')} 页 / 共 {items.length} 页</span>
                      <div className="outline-detail-nav">
                        <button
                          className="secondary icon-btn"
                          title="上一页"
                          aria-label="上一页"
                          disabled={activeIndex <= 0}
                          onClick={() => setSelected(activeIndex - 1)}
                        >
                          <ChevronLeft />
                        </button>
                        <button
                          className="secondary icon-btn"
                          title="下一页"
                          aria-label="下一页"
                          disabled={activeIndex >= items.length - 1}
                          onClick={() => setSelected(activeIndex + 1)}
                        >
                          <ChevronRight />
                        </button>
                      </div>
                    </div>
                    <h1>{activeItem.title.trim() || '未命名页面'}</h1>
                  </div>
                  <div className="page-head-actions">
                    <button
                      className="secondary icon-btn"
                      title="上移此页"
                      aria-label="上移此页"
                      disabled={activeIndex === 0}
                      onClick={() => move(activeIndex, activeIndex - 1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="secondary icon-btn"
                      title="下移此页"
                      aria-label="下移此页"
                      disabled={activeIndex === items.length - 1}
                      onClick={() => move(activeIndex, activeIndex + 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="secondary icon-btn danger"
                      title="删除此页"
                      aria-label="删除此页"
                      onClick={() => removePage(activeIndex)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>

                <div className="section-card">
                  <div className="section-card-body is-flat">
                    <div className="form-grid">
                      <label className="wide">
                        <span>页面标题</span>
                        <input
                          value={activeItem.title}
                          placeholder="本页主标题，建议直接表达核心观点"
                          onChange={(e) => edit(activeIndex, { title: e.target.value })}
                        />
                      </label>
                      <label className="wide">
                        <span>页面原型</span>
                        <Choice label="页面类型" value={activeItem.prototype}
                          options={Object.values(snapshot.prototypeMeta).map(p => ({
                            value: p.id, label: p.label, detail: p.description,
                          }))}
                          onChange={value => edit(activeIndex, { prototype: value as OutlineItem['prototype'] })}
                        />
                      </label>
                      <label className="wide">
                        <span>核心结论</span>
                        <textarea
                          rows={3}
                          value={activeItem.coreMessage}
                          placeholder="这一页要说清的核心判断或结论"
                          onChange={(e) => edit(activeIndex, { coreMessage: e.target.value })}
                        />
                      </label>
                      <label className="wide">
                        <span>依据与信息图</span>
                        <textarea
                          rows={5}
                          value={activeItem.dataNote}
                          placeholder="支撑数据、分块要点或图表类型"
                          onChange={(e) => edit(activeIndex, { dataNote: e.target.value })}
                        />
                      </label>
                      <label className="wide">
                        <span>需保留的原文 · 可选</span>
                        <textarea rows={2} placeholder="每行一条，如「未经复核不得发货」"
                          value={activeItem.keyFacts?.join('\n') || ''}
                          onChange={e=>edit(activeIndex,{keyFacts:e.target.value.split('\n')})}/>
                        <small>请从材料中摘录完整条件。导出时会核对页面文字，讲稿不计入。</small>
                      </label>
                      {guidance && <small className="wide outline-advice"><strong>{guidance.label}</strong>　{guidance.advice}</small>}
                      {canIllustrate(activeItem) && (
                        <label className="wide">
                          <span>配图场景 · 可选</span>
                          <textarea rows={3} value={activeItem.visualSubject || ''}
                            placeholder="写下主体和动作，新生成的页面会沿用这条配图提示"
                            onChange={(e) => edit(activeIndex, { visualSubject: e.target.value })}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Fixed bottom action bar — adapts cleanly to unconfirmed vs confirmed/revisit states */}
      <footer className="outline-footer">
        <div className="row">
          <button className="accent-btn" disabled={busy} onClick={() => submit('draft')}>
            <Sparkles />
            <span>{items.length ? '让 AI 重新规划' : '让 AI 梳理大纲'}</span>
          </button>
          <small className="actionbar-meta">
            {deck.outlineConfirmed
              ? isDirty
                ? '大纲有未保存的修改（保存不会重置已锁定风格）'
                : `✓ 大纲已确认 · 共 ${items.length} 页`
              : items.length
                ? `共 ${items.length} 页大纲 · 可拖拽左侧条目调序`
                : '至少规划 1 页后可确认并进入风格选择'}
          </small>
        </div>
        <div className="row">
          {!deck.outlineConfirmed ? (
            <>
              <button className="secondary" disabled={busy} onClick={() => submit('save')}>
                保存草稿
              </button>
              <button className="primary" disabled={!items.length || busy} onClick={() => submit('approve')}>
                确认大纲，选择风格
              </button>
            </>
          ) : isDirty ? (
            <>
              <button className="secondary" disabled={busy} onClick={resetChanges}>
                还原
              </button>
              <button className="secondary" disabled={!items.length || busy} onClick={() => submit('save')}>
                仅保存大纲
              </button>
              {deck.slides.length > 0 && (
                <button className="primary" disabled={!items.length || busy} onClick={() => submit('sync')}>
                  <Sparkles />
                  保存并同步到幻灯片
                </button>
              )}
            </>
          ) : deck.styleLocked && goSlides ? (
            <button className="secondary" onClick={goSlides}>
              返回幻灯片
            </button>
          ) : (
            <button className="primary" onClick={next}>
              前往选择风格
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}
