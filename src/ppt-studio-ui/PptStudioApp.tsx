import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Command,
  LayoutGrid,
  PanelBottom,
  Play,
  Plus,
  MessageSquarePlus,
  Trash2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { usePptBridge, dispatchToAi, invoke, notifyHost, retryBridge, openTemporaryChat } from './bridge';
import { report, type EditorDeck } from './model';
import type { PptSnapshot, StudioTab, DeckRecord } from './types';
import { DeckLibrary } from './components/DeckLibrary';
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
  if (!d && snapshot.decks.length) return <DeckLibrary snapshot={snapshot} />;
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
      <div className="welcome-card" aria-busy={creating}>
        <div className="welcome-slides" aria-hidden="true">
          <div className="welcome-cover" />
        </div>
        <div className="welcome-copy">
          <h1>PPT 工坊</h1>
          <p>与 AI 协作规划结构、锁定独立构图风格，实时预览并导出可编辑 PowerPoint。</p>
        </div>
        <div className="welcome-steps" aria-hidden="true">
          <span><b>01</b> 规划大纲</span>
          <i>→</i>
          <span><b>02</b> 锁定风格</span>
          <i>→</i>
          <span><b>03</b> 排版与交付</span>
        </div>
        <div className="welcome-cta-row">
          <button className="primary" disabled={creating} onClick={() => start()}>
            <Plus aria-hidden="true" />
            新建演示文稿
          </button>
          <button
            className="accent-btn"
            disabled={creating}
            onClick={() =>
              dispatchToAi(
                conversationId,
                '请用 ppt-studio 帮我规划一份演示文稿，先了解材料与受众，确认大纲后再制作。',
              )
            }
          >
            <Sparkles aria-hidden="true" />
            从对话开始
          </button>
        </div>
        <button className="welcome-sample-btn" disabled={creating} onClick={() => start(true)}>
          浏览示例文稿
        </button>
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
  const [pageChanged, setPageChanged] = useState(false);
  function home() {
    if (draft || pageChanged || (menu === 'decks' && name !== deck.title)) {
      setMenu('leave');
      return;
    }
    invoke('showHome').catch(report);
  }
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
    ['返回文稿首页', home],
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
        <button className="line" onClick={home}><ArrowLeft />返回文稿首页</button>
        <div className="popover-quick-actions">
          <button
            className="secondary"
            onClick={() => {
              dismiss();
              create();
            }}
          >
            <Plus />
            新建文稿
          </button>
          <button
            className="secondary"
            onClick={() => {
              dismiss();
              create(true);
            }}
          >
            <Sparkles />
            示例文稿
          </button>
        </div>
        <div className="popover-rename">
          <input aria-label="文稿名称" placeholder="输入文稿名称" value={name} onChange={(e) => rename(e.target.value)} />
          <button
            className="secondary"
            disabled={!name.trim() || name.trim() === deck.title}
            onClick={() =>
              invoke('renameDeck', { deckId: deck.id, title: name, author: deck.author })
                .then(dismiss)
                .catch(report)
            }
          >
            改名
          </button>
        </div>
        <div className="popover-divider" />
        <div className="popover-list">
          {snapshot.decks.map((d) => (
            <button
              className={`line${d.id === deck.id ? ' is-current' : ''}`}
              key={d.id}
              onClick={() => invoke('selectDeck', { deckId: d.id }).then(dismiss).catch(report)}
            >
              <span className="line-check">{d.id === deck.id ? <Check /> : null}</span>
              <span className="line-title">{d.title}</span>
              <small>{d.slideCount} 页</small>
            </button>
          ))}
        </div>
        <div className="popover-divider" />
        <div className="popover-foot">
          <button
            className="line"
            onClick={() => {
              openTemporaryChat('请用 ppt-studio 挂载 ' + deck.code + ' 并读取当前进度，继续协作。');
              dismiss();
            }}
          >
            <MessageSquarePlus />
            <span>在临时对话继续</span>
          </button>
          <button className="line danger" onClick={() => setMenu('delete')}>
            <Trash2 />
            <span>删除当前稿</span>
          </button>
        </div>
      </>
    ) : menu === 'leave' ? (
      <>
        <div className="popover-confirm">
          <b>还有未保存的修改</b>
          <small>返回首页会放弃这些修改，已保存的内容会保留。</small>
        </div>
        <div className="row popover-confirm-actions">
          <button className="secondary" onClick={dismiss}>继续编辑</button>
          <button className="secondary danger" onClick={() => invoke('showHome').catch(report)}>放弃修改并返回</button>
        </div>
      </>
    ) : menu === 'delete' ? (
      <>
        <div className="popover-confirm">
          <b>删除「{deck.title}」及其本地素材？</b>
          <small>删除后无法恢复，已导出的文件不受影响。</small>
        </div>
        <div className="row popover-confirm-actions">
          <button className="secondary" onClick={dismiss}>取消</button>
          <button
            className="secondary danger"
            onClick={() => invoke('deleteDeck', { deckId: deck.id }).then(dismiss).catch(report)}
          >
            永久删除
          </button>
        </div>
      </>
    ) : menu === 'commands' ? (
      <>
        <input autoFocus placeholder="搜索快捷指令…" value={query} onChange={(e) => search(e.target.value)} />
        <div className="popover-list">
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
        </div>
      </>
    ) : (
      <>
        <div className="row spread popover-subhead">
          <b>制作进度</b>
          <small>{deck.slides.length} 页</small>
        </div>
        <div className="popover-list">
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
              <span className="stage-num">0{i + 1}</span>
              <span>{t}</span>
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
        </div>
      </>
    );
  const navItems: Array<{ key: StudioTab; num: string; label: string; disabled: boolean; done: boolean }> = [
    { key: 'outline', num: '1', label: '大纲', disabled: false, done: deck.outlineConfirmed },
    { key: 'style', num: '2', label: '风格', disabled: !deck.outlineConfirmed, done: deck.styleLocked },
    { key: 'slides', num: '3', label: '幻灯片', disabled: !canEdit, done: deck.stage === 'ready' },
    { key: 'qa', num: '4', label: '交付', disabled: !deck.slides.length, done: Boolean(deck.qa?.passed && deck.qa.deckRevision === deck.revision) },
  ];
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
            <button className="back-home" title="返回文稿首页" aria-label="返回文稿首页" onClick={home}>
              <ArrowLeft /><span>首页</span>
            </button>
            <button className="docname" title={deck.title} aria-expanded={menu === 'decks'} onClick={() => showMenu('decks')}>
              <span>{deck.title}</span>
              <ChevronDown className="doc-chevron" />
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
          <nav className="stepper" aria-label="制作阶段">
            {navItems.map((item) => (
              <button
                key={item.key}
                aria-pressed={tab === item.key}
                disabled={item.disabled}
                className={item.done && tab !== item.key ? 'is-done' : undefined}
                onClick={() => visit(item.key)}
              >
                <span className="stepper-num">{item.done ? <Check /> : item.num}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          {tab !== 'style' && <div className="head-actions">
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
                <button className="secondary icon-btn" title="全屏预演" aria-label="预演" onClick={() => visit('slides', 'play')}>
                  <Play />
                </button>
                <button className="primary" onClick={() => visit('qa')}>
                  {snapshot.building ? '检查中' : '检查交付'}
                  <ArrowUpRight />
                </button>
              </>
            )}
            {!deck.slides.length && (
              <button className="secondary" onClick={() => showMenu('commands')}>
                <Command />
                <span>指令</span>
                <kbd>⌘K</kbd>
              </button>
            )}
          </div>}
        </header>
      )}
      {menu && (
        <div className="popover">
          <div className="row spread popover-head">
            <span className="code-pill">{deck.code}</span>
            <button className="icon-btn" aria-label="关闭菜单" onClick={dismiss}>
              <X />
            </button>
          </div>
          {menuContent}
        </div>
      )}
      {tab === 'outline' ? (
        <OutlineView
          key={deck.revision}
          deck={deck}
          snapshot={snapshot}
          next={() => visit('style')}
          onChanged={setPageChanged}
          goSlides={canEdit ? () => visit('slides') : undefined}
        />
      ) : tab === 'style' ? (
        <StyleView onChanged={setPageChanged} key={deck.revision} deck={deck} snapshot={snapshot} next={() => visit('slides')} />
      ) : tab === 'qa' ? (
        <QaView
          deck={deck}
          snapshot={snapshot}
          go={(i, p = '') => {
            select(i);
            visit('slides', 'single', p);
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
