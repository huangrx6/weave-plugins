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
import { dispatchToAi, notifyHost, invoke } from '../bridge';
import {
  variants,
  paginate,
  report,
  pageNumber,
  saveSlides,
  titleOf,
  build,
  validateSlideEntry,
  remainingPages,
  type EditorDeck,
} from '../model';
import type { SlideEntry, PptSnapshot, PrototypeId } from '../types';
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
  const [peek, setPeek] = useState(false);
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
      if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'Escape') {
        if (playing) switchMode('single');
        else if (!draft) open('');
        setPeek(false);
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
      const checked = deck.qa?.deckRevision === deck.revision ? deck : await build(deck);
      if (!checked.qa?.passed) throw Error('试做页未通过检查，请打开检查交付查看问题');
      const res = await invoke<EditorDeck>('confirmGate', { deckId: deck.id, gate: 'trial', approved: true });
      if (remainingPages(res) > 0) requestPages(res, snapshot);
    } catch (e) {
      report(e);
    } finally {
      setSaving(false);
    }
  }
  const end = undo.current.at(-1);
  const parts = draft ? paginate(draft) : [];
  const errors = parts.flatMap((s: SlideEntry) => validateSlideEntry(s, index + 1));
  const preview = errors.length ? slide : parts[0] || active;
  const canvas = (s: SlideEntry, i: number, large = false, frame = false) => (
    <SlideCanvas
      previewFrames={frame || (large && !playing && (panel === '配图' || panel === '版式'))}
      slide={s}
      style={deck.style}
      pageNum={i + 1}
      totalPages={total}
      deckId={deck.id}
      showQaOverlay={large && !playing && !draft}
      qaIssues={deck.qa?.measure.issues.filter((o) => o.slide === i + 1 && o.severity === 'error')}
    />
  );
  if (!slide)
    return (
      <div className="empty">
        <h2>风格已锁定</h2>
        <p>{trial ? '先制作 4–6 页代表页，确认后再补全。' : '可按已确认的大纲开始排版。'}</p>
        <button className="primary" onClick={() => requestPages(deck, snapshot)}>
          <Sparkles />
          {trial ? '开始试做' : '制作全稿'}
        </button>
        <button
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
    );
  return (
    <div className={'studio ' + mode + (peek ? ' peek' : '')}>
      {trial && !playing && (
        <div className="trial row spread">
          <small>
            试做 · {total} / {deck.outline.length} 页
          </small>
          <button disabled={busy || !!draft || total < 4} onClick={approve}>
            <Check />
            {total < 4 ? '还需 ' + (4 - total) + ' 页' : '确认试做并继续'}
          </button>
        </div>
      )}
      {!trial && !playing && remainingPages(deck) > 0 && (
        <div className="trial row spread">
          <small>大纲剩余 {remainingPages(deck)} 页</small>
          <button onClick={() => requestPages(deck, snapshot)}>继续制作</button>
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
                {tools.map(([name, Icon]) => (
                  <button key={name} title={name} aria-pressed={panel === name} onClick={() => toggle(name)}>
                    <Icon />
                    <span>{name}</span>
                  </button>
                ))}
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
              <div className="row spread">
                <strong>
                  {pageNumber(index)}　{panel}
                </strong>
                <div className="row">
                  <button
                    aria-label={locked ? '解锁' : '锁定'}
                    disabled={busy || !!draft}
                    onClick={() => patch({ ...slide, slots: { ...slide.slots, locked: !locked } })}
                  >
                    {locked ? <Lock /> : <Unlock />}
                  </button>
                  <button aria-label="关闭" onClick={() => toggle(panel)}>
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
                  {panel === '文字' && <ContentEditor key={deck.revision} slide={active} change={edit} />}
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
                    <div className="variant-grid">
                      {Object.entries(variants(slide)).map(([key, name]) => {
                        const v = { ...slide, slots: { ...slide.slots, variant: key } };
                        return (
                          <button
                            key={key}
                            aria-pressed={(slide.slots.variant || 'auto') === key}
                            onClick={() => patch(v)}
                          >
                            {canvas(v, index, false, true)}
                            <span>{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {panel === '更多' && (
                    <>
                      <div className="row">
                        <button disabled={index === 0} onClick={() => move(index, index - 1)}>
                          <ChevronLeft />
                          前移
                        </button>
                        <button disabled={index === total - 1} onClick={() => move(index, index + 1)}>
                          后移
                          <ChevronRight />
                        </button>
                      </div>
                      <div className="row">
                        <button onClick={() => add()}>
                          <Copy />
                          复制页
                        </button>
                        <button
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
                            <button key={p.id} onClick={() => add(p.id)}>
                              <Plus />
                              {p.short}
                            </button>
                          ))}
                        </div>
                      </details>
                      <button onClick={() => switchMode('play')}>
                        <Maximize2 />
                        全屏预演
                      </button>
                    </>
                  )}
                  {!draft && (
                    <details>
                      <summary>让 AI 修改本页</summary>
                      <textarea
                        rows={3}
                        value={ask}
                        onChange={(e) => setAsk(e.target.value)}
                        placeholder="例如，只精简第二条要点"
                      />
                      <button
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
                              ask,
                          );
                          setAsk('');
                        }}
                      >
                        <Sparkles />
                        发送修改意见
                      </button>
                    </details>
                  )}
                </fieldset>
              )}
              {error && <small role="alert">{error}</small>}
              {draft && (
                <div className="savebar">
                  {!!errors.length && <small role="alert">{errors[0]}</small>}
                  <div className="row">
                    <button onClick={() => edit(null)}>取消</button>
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
          {pages.map((s, i) => (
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
              {canvas(i === index ? preview : s, i)}
              <span className="caption">
                {pageNumber(i)}
                <span>{snapshot.prototypeMeta[s.prototype]?.short}</span>
                {s.slots.locked && <Lock />}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
