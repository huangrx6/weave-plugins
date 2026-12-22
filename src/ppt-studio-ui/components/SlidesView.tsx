import slideArt from '../../../packages/ppt-studio/assets/artwork.webp';
import { useEffect, useRef, useState } from 'react';
import {
  Type,
  PanelsTopLeft,
  Image,
  NotebookPen,
  Undo2,
  Lock,
  Unlock,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Plus,
  Copy,
  X,
  Sparkles,
  Check,
  Maximize2,
  Ellipsis,
} from 'lucide-react';
import { CopyReview } from './CopyReview';
import { PageGuide } from './PageGuide';
import { rhythms, planRhythm } from '../../../packages/ppt-studio/extension/rhythm.mjs';
import { dispatchToAi, invoke, sendPromptToChat } from '../bridge';
import {
  layoutChoices,
  paginate,
  report,
  pageNumber,
  saveSlides,
  titleOf,
  build,
  validateSlideEntry,
  remainingPages,
  visualPlan,
  type EditorDeck,
} from '../model';
import type { SlideEntry, PptSnapshot, PrototypeId } from '../types';
import { DesignLibrary } from './DesignLibrary';
import { ContentEditor } from './ContentEditor';
import { SlideCanvas } from './SlideCanvas';
import { VisualEditor } from './VisualEditor';
import { requestPages } from './StyleView';
export type Mode = 'single' | 'overview' | 'play';
const tools = [
  ['文字', Type],
  ['版式', PanelsTopLeft],
  ['配图', Image],
  ['备注', NotebookPen],
  ['更多', Ellipsis],
] as const;
type Props = {
  deck: EditorDeck;
  snapshot: PptSnapshot;
  index: number;
  select: (n: number) => void;
  mode: Mode;
  switchMode: (v: Mode) => void;
  panel: string;
  open: (p: string) => void;
  dirty: (v: boolean) => void;
};
export function SlidesView({ deck, snapshot, index, select, mode, switchMode, panel, open, dirty }: Props) {
  const [draft, setDraft] = useState<SlideEntry | null>(null),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    [ask, setAsk] = useState('');
  const undo = useRef<{ slides: SlideEntry[]; rev: number; index: number }[]>([]);
  const [drag, setDrag] = useState(-1),
    rail = useRef<HTMLDivElement>(null);
  const pages = deck.slides,
    slide = pages[index],
    active = draft || slide,
    total = pages.length,
    trial = deck.outline.length > 6 && !deck.trialConfirmed;
  const playing = mode === 'play',
    board = mode === 'overview';
  const busy = saving || snapshot.building,
    locked = slide?.slots.locked;
  const revision = useRef(deck.revision);
  const [previous, compare] = useState<SlideEntry[]>();
  const [target, setTarget] = useState('');
  const original = previous?.find((old) => old.id === slide?.id);
  const [peek, setPeek] = useState(false);

  // Per-slide visual & QA readiness so the user sees pending work without clicking into each slide.
  const slideVisualInfo = pages.map((s, i) => {
    const plan = visualPlan(s, deck.style, i);
    const activeSlots = plan.filter((p) => !p.disabled);
    const missing = activeSlots.filter((p) => !p.path && !p.optional).length;
    const filled = activeSlots.filter((p) => Boolean(p.path)).length;
    return { supported: plan.length > 0, missing, filled };
  });
  const missingVisualIndices = slideVisualInfo
    .map((info, i) => (info.missing > 0 ? i : -1))
    .filter((i) => i >= 0);
  const currentVisual = slideVisualInfo[index] || { supported: false, missing: 0, filled: 0 };
  const qaIssueSlides = new Set(
    deck.qa?.deckRevision === deck.revision
      ? [...deck.qa.measure.issues, ...(deck.qa.visual.issues || [])].map((issue) => Math.max(0, issue.slide - 1))
      : [],
  );
  function jumpToNextMissingVisual() {
    if (!missingVisualIndices.length) return;
    const nextIdx = missingVisualIndices.find((i) => i > index) ?? missingVisualIndices[0];
    if (draft) {
      setError('请先应用或取消当前修改');
      return;
    }
    select(nextIdx);
    switchMode('single');
    open('配图');
  }
  useEffect(() => {
    const el = rail.current?.querySelector<HTMLElement>('[aria-current=true]');
    if (el && !board) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index, board, total]);
  function edit(d: SlideEntry | null) {
    if (!draft) revision.current = deck.revision;
    setDraft(d);
    dirty(!!d);
    setError('');
  }
  function jump(i: number) {
    if (draft) {
      setError('请先应用或取消当前修改');
      return;
    }
    select(i);
    switchMode('single');
    open('');
    setError('');
    setAsk('');
    setTarget('');
    compare(undefined);
  }
  function toggle(k: string) {
    if (draft) {
      setError('请先应用或取消当前修改');
      return;
    }
    setError('');
    open(panel === k ? '' : k);
  }
  useEffect(() => {
    function down(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable],[role=menu],dialog')) return;
      if (e.key === 'Escape') {
        if (playing) switchMode('single');
        else if (!draft) open('');
        setPeek(false);
        compare(undefined);
      }
      if (e.code === 'Space' && !playing && !board && !(e.target as HTMLElement)?.closest('button')) {
        e.preventDefault();
        setPeek(true);
      }
      if (playing && ['ArrowRight', 'ArrowLeft'].includes(e.key))
        select((index + (e.key === 'ArrowRight' ? 1 : total - 1)) % total);
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setPeek(false);
    };
    const clear = () => setPeek(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, [playing, board, index, total, draft]);
  async function save(next: SlideEntry[], to = index, restore = false) {
    if (busy) return false;
    if (draft && revision.current !== deck.revision) {
      setError('其他编辑已更新此页。请保留需要的文字并取消本次修改后重试。');
      return false;
    }
    setSaving(true);
    try {
      const res = await saveSlides(deck, next);
      if (restore) {
        undo.current.pop();
        const prev = undo.current.at(-1);
        if (prev) prev.rev = res.revision;
      } else {
        if (undo.current.at(-1)?.rev !== deck.revision) undo.current = [];
        undo.current.push({ slides: pages, index, rev: res.revision });
        if (undo.current.length > 25) undo.current.shift();
      }
      edit(null);
      select(Math.min(to, next.length - 1));
      return true;
    } catch (e) {
      report(e);
      setError(e instanceof Error ? e.message : '保存失败');
      return false;
    } finally {
      setSaving(false);
    }
  }
  function patch(d: SlideEntry) {
    return save(pages.map((s, i) => (i === index ? d : s)));
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= total || to === from || draft || pages[from].slots.locked) return;
    const next = pages.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    void save(next, to);
  }
  function add(proto?: PrototypeId) {
    const next = pages.slice(),
      id = 's_' + crypto.randomUUID().slice(0, 8);
    const entry = proto
      ? { id, prototype: proto, slots: structuredClone(snapshot.prototypeMeta[proto].defaultSlots) }
      : { ...slide, id, slots: { ...slide.slots, locked: false } };
    next.splice(index + 1, 0, entry);
    void save(next, index + 1);
  }
  async function approve() {
    setSaving(true);
    try {
      const checked = deck.qa?.deckRevision === deck.revision && deck.qa?.visual?.checked ? deck : await build(deck);
      if (!checked.qa?.passed && !(!checked.qa?.visual.available && checked.qa?.preflightPassed)) throw Error('试做页未通过检查，请打开检查交付查看问题');
      const res = await invoke<EditorDeck>('confirmGate', { deckId: deck.id, gate: 'trial', approved: true });
      if (remainingPages(res) > 0) requestPages(res, snapshot);
    } catch (e) {
      report(e);
    } finally {
      setSaving(false);
    }
  }
  const end = undo.current.at(-1);
  const choices = panel === '版式' && slide ? layoutChoices(slide, deck.style, index, total) : [];
  const selectedVariant = choices.some(([key]) => key === slide?.slots.variant) ? slide.slots.variant : 'auto';
  const assessment = choices.find(([key])=>key===selectedVariant)?.[2];
  const parts = draft ? paginate(draft) : [];
  const errors = parts.flatMap((s: SlideEntry) => validateSlideEntry(s, index + 1));
  const preview = errors.length ? slide : parts[0] || active;
  const canvas = (s: SlideEntry, i: number, large = false, frame = false) => (
    <SlideCanvas
      previewFrames={frame || (large && !playing && (panel === '配图' || panel === '版式'))}
      directEdit={
        large && !playing && !draft && !busy && !locked && !previous
          ? {
              apply: (next) => void patch(next),
              suggest: (name) => {
                setTarget(name);
                setAsk('');
                open('局部修改');
              },
            }
          : undefined
      }
      slide={s}
      style={deck.style}
      pageNum={i + 1}
      totalPages={total}
      deckId={deck.id}
      showQaOverlay={large && !playing && !draft}
      qaIssues={[...(deck.qa?.measure.issues || []), ...(deck.qa?.visual.issues || [])].filter((o) => o.slide === i + 1 && o.severity === 'error')}
    />
  );
  if (!slide)
    return (
      <div className="empty">
        <div className="empty-card">
          <img className="empty-card-art" src={slideArt} alt="" draggable={false} />
          <h2>风格已锁定，准备开始排版</h2>
          <p>
            {trial
              ? '长文稿建议先试做 4–6 页核心代表页，确认满意后再一键补全。'
              : '已准备好按确认的大纲与锁定风格开始生成幻灯片。'}
          </p>
          <div className="row empty-card-actions">
            <button className="primary" onClick={() => requestPages(deck, snapshot)}>
              <Sparkles />
              {trial ? '开始试做 4–6 页' : '开始制作全稿'}
            </button>
            <button
              className="secondary"
              onClick={() => {
                const o = deck.outline[0];
                const first: SlideEntry = {
                  id: o?.id || 'first',
                  prototype: 'cover',
                  slots: {
                    title: o?.title || deck.title,
                    subtitle: o?.coreMessage || deck.brief.coreMessage || '',
                    meta: deck.author,
                  },
                };
                void save([first], 0);
              }}
            >
              从封面手动开始
            </button>
          </div>
        </div>
      </div>
    );
  const showTopStrip = !playing && (trial || remainingPages(deck) > 0 || missingVisualIndices.length > 0);
  return (
    <div className={'studio ' + mode + (peek ? ' peek' : '')}>
      {error && !panel && <small role="alert">{error}</small>}
      {previous && (
        <div className="compare-veil">
          <section role="dialog" aria-label="版本对比" className="compare-pane">
            <div className="row spread">
              <h2>第 {index + 1} 页 · 版本对比</h2>
              <button onClick={() => compare(undefined)} aria-label="关闭对比">
                <X />
              </button>
            </div>
            <div className="compare-pair">
              <div>
                <p>上次 AI 修改前</p>
                {original ? canvas(original, index) : '此页为新增页面'}
              </div>
              <div>
                <p>当前版本</p>
                {canvas(slide, index)}
              </div>
            </div>
            <div className="row spread">
              <div className="row">
                <button disabled={!index} onClick={() => select(index - 1)}>
                  上一页
                </button>
                <button disabled={index + 1 >= total} onClick={() => select(index + 1)}>
                  下一页
                </button>
              </div>
              <div className="row">
                <button
                  disabled={!original || locked || busy}
                  onClick={async () => {
                    if (original && (await patch(original))) compare(undefined);
                  }}
                >
                  恢复此页
                </button>
                <button className="primary" onClick={() => compare(undefined)}>
                  保留当前版本
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {showTopStrip && (
        <div className="trial row spread">
          <div className="row trial-status">
            {trial && (
              <span className="trial-pill">
                试做 · {total} / {deck.outline.length} 页
              </span>
            )}
            {!trial && remainingPages(deck) > 0 && (
              <span className="trial-pill">大纲剩余 {remainingPages(deck)} 页</span>
            )}
            {missingVisualIndices.length > 0 && (
              <span className="trial-pill is-warn">
                {missingVisualIndices.length} 页待配图（第 {missingVisualIndices.map((i) => i + 1).join('、')}{' '}
                页）
              </span>
            )}
          </div>
          <div className="row">
            {missingVisualIndices.length > 0 && (
              <button className="secondary" disabled={busy || !!draft} onClick={jumpToNextMissingVisual}>
                <Image />
                去补配图
              </button>
            )}
            {trial && (
              <button className="primary" disabled={busy || !!draft || total < 4} onClick={approve}>
                <Check />
                {total < 4 ? '还需 ' + (4 - total) + ' 页' : '确认试做并继续'}
              </button>
            )}
            {!trial && remainingPages(deck) > 0 && (
              <button className="primary" onClick={() => requestPages(deck, snapshot)}>
                <Sparkles />
                继续制作余下页面
              </button>
            )}
          </div>
        </div>
      )}
      {board ? (
        <div className="row spread board-label">
          <b>全部页面 · {total}</b>
          <small>拖动排序，点击编辑</small>
        </div>
      ) : (
        <div className={'workspace ' + (panel && !playing ? 'editing' : '')}>
          <div className="canvas-zone">
            <div className="stage" onDoubleClick={() => !playing && toggle('文字')}>
              {canvas(preview, index, true)}
            </div>
            {playing ? (
              <div className="row playbar">
                <button aria-label="上一页" onClick={() => select((index + total - 1) % total)}>
                  <ChevronLeft />
                </button>
                <span>
                  {index + 1} / {total}
                </span>
                <button aria-label="下一页" onClick={() => select((index + 1) % total)}>
                  <ChevronRight />
                </button>
                <button onClick={() => switchMode('single')}>退出预演</button>
              </div>
            ) : (
              <div className="tools">
                {tools.map(([name, Icon]) => {
                  const isVisual = name === '配图';
                  const isNote = name === '备注';
                  const hasNotes = Boolean(slide?.notes?.trim());
                  return (
                    <button
                      key={name}
                      title={name}
                      aria-pressed={panel === name}
                      onClick={() => toggle(name)}
                    >
                      <Icon />
                      <span>{name}</span>
                      {isVisual && currentVisual.missing > 0 && (
                        <span className="tool-badge is-warn">待补 {currentVisual.missing}</span>
                      )}
                      {isVisual && currentVisual.missing === 0 && currentVisual.filled > 0 && (
                        <span className="tool-dot is-ok" aria-label="已配图" />
                      )}
                      {isNote && hasNotes && <span className="tool-dot is-accent" aria-label="有备注" />}
                    </button>
                  );
                })}
                {snapshot.hasPrevious && (
                  <button
                    disabled={busy || !!draft}
                    onClick={async () => {
                      try {
                        compare(await invoke<SlideEntry[]>('previousSlides', { deckId: deck.id }));
                      } catch (e) {
                        report(e);
                      }
                    }}
                  >
                    对比
                  </button>
                )}
                {slide.slots.canvasEdits && (
                  <button
                    disabled={busy || !!draft || locked}
                    onClick={() => {
                      const slots = { ...slide.slots };
                      delete slots.canvasEdits;
                      void patch({ ...slide, slots });
                    }}
                  >
                    重置布局
                  </button>
                )}
                <i />
                <button
                  title="撤销"
                  disabled={busy || (!draft && (!end || end.rev !== deck.revision))}
                  onClick={() => (draft ? edit(null) : end && save(end.slides, end.index, true))}
                >
                  <Undo2 />
                  <span>撤销</span>
                </button>
              </div>
            )}
          </div>
          {!!panel && !playing && (
            <aside className="inspector" key={slide.id + panel}>
              <div className="row spread inspector-head">
                <strong>
                  <span className="page-index">{pageNumber(index)}</span>
                  <span>{panel}</span>
                </strong>
                <div className="row">
                  <button
                    className="icon-btn"
                    title={locked ? '解锁此页' : '锁定此页'}
                    aria-label={locked ? '解锁' : '锁定'}
                    disabled={busy || !!draft}
                    onClick={() => patch({ ...slide, slots: { ...slide.slots, locked: !locked } })}
                  >
                    {locked ? <Lock /> : <Unlock />}
                  </button>
                  <button
                    className="icon-btn"
                    title="关闭面板"
                    aria-label="关闭"
                    onClick={() => toggle(panel)}
                  >
                    <X />
                  </button>
                </div>
              </div>
              {locked && <p>此页已锁定，解锁后可修改。</p>}
              {panel === '配图' ? (
                <VisualEditor
                  deck={deck}
                  index={index}
                  save={save}
                  go={(i) => {
                    select(i);
                    open('配图');
                  }}
                />
              ) : (
                <fieldset disabled={locked || busy}>
                  {panel === '文字' && <>
                    <CopyReview deck={deck} index={index} slide={active}/>
                    <ContentEditor key={deck.revision} slide={active} change={edit} />
                  </>}
                  {panel === '备注' && (
                    <label>
                      演讲者备注
                      <textarea
                        rows={7}
                        value={active.notes || ''}
                        onChange={(e) => edit({ ...active, notes: e.target.value })}
                      />
                    </label>
                  )}
                  {panel === '版式' && (
                    <>
                    <PageGuide slide={slide} style={deck.style} patch={patch} open={open}/>
                    <span className="inspector-section-label">整稿节奏 · 保留锁定和手动排版页</span>
                    <div className="row" style={{flexWrap:'wrap'}}>
                      {Object.entries(rhythms).map(([id,label])=>
                        <button key={id} className="secondary" style={(slide.slots.rhythm || 'classic') === id ? {boxShadow:'inset 0 0 0 1px currentColor'} : undefined} aria-pressed={(slide.slots.rhythm || 'classic') === id}
                          onClick={() => save(planRhythm(pages,id))}>{label}</button>)}
                    </div>
                    <span className="inspector-section-label">本页布局</span>
                    <div className="variant-grid">
                      {choices.map(([key, name, report]) => {
                        const v = { ...slide, slots: { ...slide.slots, variant: key } };
                        return (
                          <button
                            key={key}
                            className="ranked-choice"
                            aria-pressed={selectedVariant === key}
                            onClick={() => patch(v)}
                          >
                            {canvas(v, index, false, true)}
                            <span>{name}{report ? ' · ' + (report.eligible ? report.score+' 分':'需调整'):''}</span>
                          </button>
                        );
                      })}
                    </div>
                    {assessment && (
                      <details className="design-score">
                        <summary>排版评分 · 仅比较同一份正文</summary>
                        可读性 {assessment.components.readable}/35　主次 {assessment.components.focus}/25　
                        空间 {assessment.components.space}/25　节奏 {assessment.components.rhythm}/15
                        {assessment.reasons.map((reason:string)=><div key={reason}>{reason}</div>)}
                      </details>
                    )}
                    <DesignLibrary key={slide.id} slide={slide} style={deck.style}
                      apply={patch}
                      add={(sample)=>{
                        const copy=pages.slice();
                        copy.splice(index+1,0,{...sample,id:'s_'+crypto.randomUUID().slice(0,8)});
                        void save(copy,index+1);
                      }}
                    />
                    </>
                  )}
                  {panel === '更多' && (
                    <>
                      <div className="row">
                        <button
                          className="secondary"
                          disabled={index === 0}
                          onClick={() => move(index, index - 1)}
                        >
                          <ChevronLeft />
                          前移
                        </button>
                        <button
                          className="secondary"
                          disabled={index === total - 1}
                          onClick={() => move(index, index + 1)}
                        >
                          后移
                          <ChevronRight />
                        </button>
                      </div>
                      <div className="row">
                        <button className="secondary" onClick={() => add()}>
                          <Copy />
                          复制页
                        </button>
                        <button
                          className="secondary danger"
                          disabled={total <= 1}
                          onClick={() => save(pages.filter((_, i) => i !== index))}
                        >
                          <Trash2 />
                          删除页
                        </button>
                      </div>
                      <details>
                        <summary>添加页面</summary>
                        <div className="row">
                          {Object.values(snapshot.prototypeMeta).map((p) => (
                            <button className="secondary" key={p.id} onClick={() => add(p.id)}>
                              <Plus />
                              {p.short}
                            </button>
                          ))}
                        </div>
                      </details>
                      <button className="secondary" onClick={() => sendPromptToChat(
                        `$[plugin:studio.ppt-studio|PPT 工坊] 引用文稿 ${deck.code} 第 ${index + 1} 页（id ${slide.id}）`, false,
                      )}>引用本页</button>
                      <button className="secondary" onClick={() => switchMode('play')}>
                        <Maximize2 />
                        全屏预演
                      </button>
                    </>
                  )}
                  {!draft && (
                    <details open={panel === '局部修改' || undefined}>
                      <summary>{panel === '局部修改' ? '让 AI 修改选中元素' : '让 AI 修改本页'}</summary>
                      {panel === '局部修改' && (
                        <div className="ai-target">
                          <p>{target}</p>
                          {['精简文字', '突出重点', '调整排版'].map((text) => (
                            <button key={text} onClick={() => setAsk(text)}>
                              {text}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="accordion-body">
                        <textarea aria-label={`第 ${index + 1} 页${panel === '局部修改' ? '选中元素 ' + target : ''}的 AI 修改指令`}
                          rows={3}
                          value={ask}
                          onChange={(e) => setAsk(e.target.value)}
                          placeholder="例如：只精简第二条要点，或把结论改得更有冲击力"
                        />
                        <button
                          className="accent-btn"
                          disabled={!ask.trim()}
                          onClick={() => {
                            dispatchToAi(
                              snapshot.conversationId,
                              '请用 ppt-studio 读取 ' +
                                deck.code +
                                ' 的第 ' +
                                (index + 1) +
                                ' 页（id ' +
                                slide.id +
                                '）详情，只 patch 此页并复检。' +
                                (panel === '局部修改'
                                  ? '只修改元素 ' + target + '，保留其余内容不变。'
                                  : '') +
                                ask,
                            );
                            setAsk('');
                          }}
                        >
                          <Sparkles />
                          {snapshot.conversationId ? '发送修改意见' : '在临时对话中修改'}
                        </button>
                      </div>
                    </details>
                  )}
                </fieldset>
              )}
              {error && <small role="alert">{error}</small>}
              {draft && (
                <div className="savebar">
                  {!!errors.length && <small role="alert">{errors[0]}</small>}
                  <div className="row">
                    <button className="secondary" onClick={() => edit(null)}>
                      取消
                    </button>
                    <button
                      className="primary"
                      disabled={busy || !!errors.length}
                      onClick={() => patch(active)}
                    >
                      {parts.length > 1 ? '拆为 ' + parts.length + ' 页并应用' : '应用修改'}
                    </button>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
      {!playing && (
        <div className="film" ref={rail}>
          {pages.map((s, i) => {
            const vInfo = slideVisualInfo[i];
            const hasIssue = qaIssueSlides.has(i);
            return (
              <button
                key={s.id}
                className="thumb"
                aria-current={i === index}
                title={titleOf(s)}
                draggable={!s.slots.locked && !draft}
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => move(drag, i)}
                onDragEnd={() => setDrag(-1)}
                onClick={() => jump(i)}
              >
                <div className="thumb-frame">
                  {canvas(i === index ? preview : s, i)}
                  {(vInfo?.missing > 0 || hasIssue) && (
                    <span className={`thumb-badge ${hasIssue ? 'is-err' : 'is-warn'}`}>
                      {hasIssue ? '质检' : '待配图'}
                    </span>
                  )}
                </div>
                <span className="caption">
                  {pageNumber(i)}
                  <span>{snapshot.prototypeMeta[s.prototype]?.short}</span>
                  {s.slots.locked && <Lock />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
