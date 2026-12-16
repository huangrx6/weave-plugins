import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  LayoutGrid,
  PanelBottom,
  Play,
  Plus,
  MessageSquarePlus,
  Trash2,
  RefreshCw,
  X,
} from 'lucide-react';
import { usePptBridge, dispatchToAi, invoke, notifyHost, retryBridge, openTemporaryChat } from './bridge';
import { report, type EditorDeck } from './model';
import type { PptSnapshot, StudioTab, DeckRecord } from './types';
import { OutlineView } from './components/OutlineView';
import { StyleView } from './components/StyleView';
import { SlidesView, type Mode } from './components/SlidesView';
import { QaView } from './components/QaView';
const stages = ['大纲', '风格', '试做', '全稿', '交付'];
function current(d: DeckRecord) {
  return !d.outlineConfirmed
    ? 0
    : !d.styleLocked
      ? 1
      : d.outline.length > 6 && !d.trialConfirmed
        ? 2
        : d.stage === 'ready'
          ? 4
          : 3;
}
const views: StudioTab[] = ['outline', 'style', 'slides', 'slides', 'qa'];
async function create(sample = false) {
  try {
    await invoke('createDeck', { sample });
  } catch (e) {
    report(e);
  }
}
export function PptStudioApp() {
  const { snapshot, error, loading } = usePptBridge();
  if (!snapshot || error)
    return (
      <div className="empty">
        {error || (loading ? '正在打开 PPT 工坊…' : '等待文稿数据…')}
        <button onClick={retryBridge}>
          <RefreshCw />
          重新连接
        </button>
      </div>
    );
  const d = snapshot.activeDeck;
  if (!d) return <Welcome conversationId={snapshot.conversationId} />;
  return <Studio key={d.id} snapshot={snapshot} deck={d as EditorDeck} />;
}

function Welcome({ conversationId }: Pick<PptSnapshot, 'conversationId'>) {
  const [creating, setCreating] = useState(false);

  async function start(sample = false) {
    if (creating) return;
    setCreating(true);
    try {
      await create(sample);
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="welcome" aria-label="PPT 工坊">
      <div className="welcome-actions" aria-busy={creating}>
        <div className="welcome-slides" aria-hidden="true">
          <div className="welcome-cover" />
        </div>
        <button className="primary" disabled={creating} onClick={() => start()}>
          <Plus aria-hidden="true" />
          新建演示文稿
        </button>
        <div className="welcome-links">
          <button
            disabled={creating}
            onClick={() =>
              dispatchToAi(
                conversationId,
                '请用 ppt-studio 帮我规划一份演示文稿，先了解材料与受众，确认大纲后再制作。',
              )
            }
          >
            从对话开始
          </button>
          <button disabled={creating} onClick={() => start(true)}>
            浏览示例文稿
          </button>
        </div>
      </div>
    </main>
  );
}

function Studio({ deck, snapshot }: { deck: EditorDeck; snapshot: PptSnapshot }) {
  const phase = current(deck);
  const [tab, go] = useState<StudioTab>(views[phase]),
    [mode, switchMode] = useState<Mode>('single'),
    [index, select] = useState(0),
    [menu, setMenu] = useState(''),
    [panel, open] = useState(''),
    [draft, dirty] = useState(false);
  const [name, rename] = useState(deck.title),
    [query, search] = useState('');
  const last = useRef(0),
    playing = tab === 'slides' && mode === 'play',
    active = Math.max(0, Math.min(index, deck.slides.length - 1));
  const step = tab === 'qa' ? 4 : tab === 'slides' ? (phase === 2 ? 2 : 3) : tab === 'style' ? 1 : 0;
  function dismiss() {
    setMenu('');
    search('');
  }
  function visit(next: StudioTab, m: Mode = 'single', p = '') {
    if (draft) {
      notifyHost('请先应用或取消当前修改', 'warning');
      return;
    }
    dismiss();
    go(next);
    switchMode(m);
    open(p);
  }
  useEffect(() => {
    const h = snapshot.uiHint;
    if (!h || h.deckId !== deck.id || h.ts <= last.current) return;
    last.current = h.ts;
    if (draft || playing) return;
    visit(h.tab);
    if (h.slideIndex) select(h.slideIndex - 1);
  }, [snapshot.uiHint?.ts, deck.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMenu('commands');
      }
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const canEdit = !!deck.styleLocked && deck.outlineConfirmed;
  const commands: [string, () => void][] = [
    ['查看大纲', () => visit('outline')],
    ['新建文稿', () => create()],
    ['检查交付', () => visit('qa')],
  ];
  if (deck.outlineConfirmed) commands.push(['选择风格', () => visit('style')]);
  if (canEdit) {
    commands.push(['整稿总览', () => visit('slides', 'overview')]);
    for (const s of ['文字', '版式', '配图', '备注', '更多'])
      commands.push([s, () => visit('slides', 'single', s)]);
  }
  function showMenu(id: string) {
    if (draft) return notifyHost('请先应用或取消当前修改', 'warning');
    setMenu(menu === id ? '' : id);
  }
  const menuContent =
    menu === 'decks' ? (
      <>
        <div className="row">
          <button
            onClick={() => {
              dismiss();
              create();
            }}
          >
            <Plus />
            新建
          </button>
          <button
            onClick={() => {
              dismiss();
              create(true);
            }}
          >
            示例
          </button>
          <button onClick={() => setMenu('commands')}>指令 ⌘ K</button>
        </div>
        <div className="row">
          <input aria-label="文稿名称" value={name} onChange={(e) => rename(e.target.value)} />
          <button
            disabled={!name.trim()}
            onClick={() =>
              invoke('renameDeck', { deckId: deck.id, title: name, author: deck.author })
                .then(dismiss)
                .catch(report)
            }
          >
            改名
          </button>
        </div>
        {snapshot.decks.map((d) => (
          <button
            className="line"
            key={d.id}
            onClick={() => invoke('selectDeck', { deckId: d.id }).then(dismiss).catch(report)}
          >
            {d.id === deck.id && <Check />}
            {d.title} · {d.slideCount} 页
          </button>
        ))}
        <button
          onClick={() => {
            openTemporaryChat('请用 ppt-studio 挂载 ' + deck.code + ' 并读取当前进度，继续协作。');
            dismiss();
          }}
        >
          <MessageSquarePlus />
          在临时对话继续
        </button>
        <button onClick={() => setMenu('delete')}>
          <Trash2 />
          删除当前稿
        </button>
      </>
    ) : menu === 'delete' ? (
      <>
        <b>删除「{deck.title}」及其本地素材？</b>
        <div className="row">
          <button onClick={dismiss}>取消</button>
          <button
            className="danger"
            onClick={() => invoke('deleteDeck', { deckId: deck.id }).then(dismiss).catch(report)}
          >
            永久删除
          </button>
        </div>
      </>
    ) : menu === 'commands' ? (
      <>
        <input autoFocus placeholder="查找指令" value={query} onChange={(e) => search(e.target.value)} />
        {commands
          .filter((c) => c[0].includes(query))
          .map(([label, fn]) => (
            <button
              className="line"
              disabled={draft}
              key={label}
              onClick={() => {
                dismiss();
                fn();
              }}
            >
              {label}
            </button>
          ))}
      </>
    ) : (
      <>
        <div className="row spread">
          <b>制作进度</b>
          <small>{deck.slides.length} 页</small>
        </div>
        {stages.map((t, i) => (
          <button
            className="line"
            aria-pressed={i === step}
            key={t}
            disabled={
              (i === 1 && !deck.outlineConfirmed) ||
              (i === 2 && (!canEdit || deck.outline.length <= 6)) ||
              (i === 3 && (!canEdit || phase === 2)) ||
              (i === 4 && !deck.slides.length)
            }
            onClick={() => visit(views[i])}
          >
            0{i + 1}　{t}　
            <small>
              {i === 2 && deck.outline.length <= 6
                ? '短稿免试做'
                : i === phase
                  ? '当前阶段'
                  : i < phase
                    ? '已确认'
                    : ''}
            </small>
          </button>
        ))}
      </>
    );
  return (
    <main
      className={'shell ' + (playing ? 'show' : '')}
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('.header,.popover')) dismiss();
      }}
    >
      {!playing && (
        <header className="header">
          <div className="doc">
            <button className="docname" title={deck.title} onClick={() => showMenu('decks')}>
              <b className="logo">P</b>
              <span>{deck.title}</span>
            </button>
            <button className="phase" aria-label="制作进度" onClick={() => showMenu('phase')}>
              <span className="progress">
                {stages.map((s, i) => (
                  <i key={s} className={i <= phase ? 'lit' : ''} />
                ))}
              </span>
              {stages[step]}
              <ChevronDown />
            </button>
          </div>
          <div className="head-actions">
            {deck.slides.length > 0 && (
              <>
                <div className="modes">
                  <button
                    aria-pressed={tab === 'slides' && mode === 'single'}
                    onClick={() => visit('slides')}
                  >
                    <PanelBottom />
                    单页
                  </button>
                  <button
                    aria-pressed={tab === 'slides' && mode === 'overview'}
                    onClick={() => visit('slides', 'overview')}
                  >
                    <LayoutGrid />
                    总览
                  </button>
                </div>
                <button aria-label="预演" onClick={() => visit('slides', 'play')}>
                  <Play />
                </button>
                <button className="primary" onClick={() => visit('qa')}>
                  {snapshot.building ? '检查中' : '检查交付'}
                  <ArrowUpRight />
                </button>
              </>
            )}
            {!deck.slides.length && <button onClick={() => showMenu('commands')}>指令</button>}
          </div>
        </header>
      )}
      {menu && (
        <div className="popover">
          <div className="row spread">
            <small>{deck.code}</small>
            <button aria-label="关闭菜单" onClick={dismiss}>
              <X />
            </button>
          </div>
          {menuContent}
        </div>
      )}
      {tab === 'outline' ? (
        <OutlineView key={deck.revision} deck={deck} snapshot={snapshot} next={() => visit('style')} />
      ) : tab === 'style' ? (
        <StyleView key={deck.revision} deck={deck} snapshot={snapshot} next={() => visit('slides')} />
      ) : tab === 'qa' ? (
        <QaView
          deck={deck}
          snapshot={snapshot}
          go={(i) => {
            select(i);
            visit('slides');
          }}
        />
      ) : (
        <SlidesView
          deck={deck}
          snapshot={snapshot}
          index={active}
          select={select}
          mode={mode}
          switchMode={switchMode}
          panel={panel}
          open={open}
          dirty={dirty}
        />
      )}
    </main>
  );
}
