import boardArt from '../../packages/excalidraw/assets/artwork.webp';
import { Dialog, DialogActions } from '../shared/Dialog';
import { SearchField } from '../shared/SearchField';
import { useEffect, useState, useRef } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Ellipsis,
  LayoutGrid,
  List,
  Sparkles,
  MessageSquarePlus,
  Monitor,
  Pencil,
  PenLine,
  Plus,
  Trash2,
} from 'lucide-react';

type Item = {
  ref: string;
  title: string;
  updatedAt: number;
  opened: number;
  ai: boolean;
  reference: string;
};
type Page = { items: Item[]; total: number; skipped: number };
type Shape = {
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  points?: number[][];
  text?: string;
};
type Invoke = <T>(method: string, params: unknown) => Promise<T>;

function modifiedAt(timestamp: number) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const time = date.toTimeString().slice(0, 5);
  if (date.toDateString() === today.toDateString()) return '今天 ' + time;
  if (date.toDateString() === yesterday.toDateString()) return '昨天 ' + time;
  if (date.getFullYear() !== today.getFullYear()) return date.toLocaleDateString('zh-CN');
  return date.getMonth() + 1 + '月' + date.getDate() + '日 ' + time;
}

function Preview({ id, invoke }: { id: string; invoke: Invoke }) {
  const [shapes, set] = useState<Shape[]>([]);
  useEffect(() => {
    let live = true;
    invoke<Shape[]>('preview', { boardId: id })
      .then((data) => {
        if (live) set(data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, invoke]);
  if (!shapes.length)
    return (
      <span className="sheet blank" aria-hidden>
        <PenLine />
      </span>
    );
  const x = Math.min(...shapes.map((s) => s.x)),
    y = Math.min(...shapes.map((s) => s.y));
  const w = Math.max(...shapes.map((s) => s.x + s.w)) - x,
    h = Math.max(...shapes.map((s) => s.y + s.h)) - y;
  const pad = Math.max(10, Math.max(w, h) * 0.09);
  return (
    <svg aria-hidden className="sheet" viewBox={[x - pad, y - pad, w + 2 * pad, h + 2 * pad].join(' ')}>
      {shapes.map((s, i) => {
        const props = {
          stroke: s.stroke || '#404757',
          fill: s.fill || 'none',
          strokeWidth: Math.max(1, w / 320),
        };
        if (s.type === 'text')
          return (
            <text
              key={i}
              x={s.x}
              y={s.y + s.h * 0.76}
              fill={props.stroke}
              fontSize={Math.min(s.h * 0.78, 32)}
            >
              {s.text}
            </text>
          );
        if (s.points)
          return (
            <polyline
              key={i}
              {...props}
              fill="none"
              points={s.points.map(([a, b]) => [a + s.x, b + s.y].join(',')).join(' ')}
            />
          );
        if (s.type === 'ellipse')
          return (
            <ellipse key={i} {...props} cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx={s.w / 2} ry={s.h / 2} />
          );
        return <rect key={i} {...props} x={s.x} y={s.y} width={s.w} height={s.h} rx={4} />;
      })}
    </svg>
  );
}

export type GalleryPosition = {
  query: string;
  filter: string;
  offset: number;
  rows: boolean;
  scroll: number;
};

export function Gallery({
  position,
  revision,
  invoke,
  open,
  share,
}: {
  position: GalleryPosition;
  revision: number;
  share: (id: string, action: 'copy' | 'temporary') => void;
  invoke: Invoke;
  open: (method: string, params: object) => void;
}) {
  const [page, setPage] = useState<Page & { emptyLibrary: boolean }>();
  const [query, search] = useState(position.query);
  const [filter, choose] = useState(position.filter);
  const [offset, jump] = useState(position.offset);
  const [rows, toggle] = useState(position.rows);
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    Object.assign(position, { query, filter, offset, rows });
  }, [query, filter, offset, rows]);
  useEffect(() => {
    if (page && container.current) container.current.scrollTop = position.scroll;
  }, [page]);
  const [refresh, bump] = useState(0);
  const [error, fail] = useState('');
  const [dialog, setDialog] = useState<{ item: Item; kind: 'rename' | 'delete' }>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const deleting = dialog?.kind === 'delete';
  const unchanged = !title.trim() || title.trim() === dialog?.item.title;
  function closeDialog() {
    setDialog(undefined);
    setDialogError('');
  }
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        invoke<Page>('list', {
          query,
          offset,
          recent: filter === '最近',
          aiOnly: filter === 'AI 绘制',
        })
          .then((data) => {
            if (active) {
              fail('');
              setPage({ ...data, emptyLibrary: !data.total && !data.skipped && !query && filter !== 'AI 绘制' });
              if (offset && offset >= data.total) jump(0);
            }
          })
          .catch((e) => {
            if (active) fail(e.message);
          }),
      query ? 130 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refresh, revision, query, offset, filter]);
  async function confirmAction() {
    if (!dialog || busy || (!deleting && unchanged)) return;
    const boardId = dialog.item.ref;
    setBusy(true);
    try {
      if (deleting) await invoke('deleteBoard', { boardId });
      else await invoke('renameBoard', { boardId, title: title.trim() });
      closeDialog();
      fail('');
      bump((n) => n + 1);
    } catch (e) {
      setDialogError(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!page && !error) return <main className="gallery" aria-busy="true" aria-label="正在读取画板" />;
  if (page?.emptyLibrary && !error) {
    return (
      <main className="gallery g-first">
        <section aria-labelledby="first-board">
          <img src={boardArt} alt="" />
          <h1 id="first-board">创建第一张画板</h1>
          <p>在画板上自由绘图，或在对话中让 AI 帮你画。<br />画板会自动保存在这里。</p>
          <button className="create" onClick={() => open('createBoard', {})}>
            <Plus /> 新建画板
          </button>
        </section>
      </main>
    );
  }
  return (
    <>
      <main
        ref={container}
        className="gallery"
        onScroll={(e) => {
          position.scroll = e.currentTarget.scrollTop;
        }}
      >
        <header>
          <h1>我的画板</h1>
          <button className="create" onClick={() => open('createBoard', {})}>
            <Plus />
            新建画板
          </button>
        </header>
        <div className="g-tools">
          <nav>
            {['最近', '全部', 'AI 绘制'].map((label) => (
              <button
                key={label}
                aria-pressed={filter === label}
                onClick={() => {
                  choose(label);
                  jump(0);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <SearchField
            label="搜索画板"
            placeholder="搜索名称或画板 ID"
            value={query}
            onChange={(value) => {
              search(value);
              jump(0);
            }}
          />
          <div className="g-view" role="group" aria-label="显示方式">
            <button title="缩略图" aria-label="缩略图" aria-pressed={!rows} onClick={() => toggle(false)}>
              <LayoutGrid />
            </button>
            <button title="列表" aria-label="列表" aria-pressed={rows} onClick={() => toggle(true)}>
              <List />
            </button>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {!!page?.skipped && <p>有 {page.skipped} 组画板索引无法读取，原文件已保留。</p>}
        {page && !page.total && !error && (
          <div className="g-empty">
            <span>{query ? '没有匹配的画板' : filter === 'AI 绘制' ? '还没有 AI 绘制的画板' : '暂时无法显示画板'}</span>
            {(query || filter === 'AI 绘制') && (
              <button onClick={() => { search(''); choose('全部'); jump(0); }}>查看全部画板</button>
            )}
          </div>
        )}
        <section className={rows ? 'g-items rows' : 'g-items'}>
          {rows && !!page?.total && (
            <div className="g-columns" aria-hidden>
              <span>画板名称</span>
              <span>来源</span>
              <span>修改时间</span>
            </div>
          )}
          {page?.items.map((item) => (
            <article key={item.ref} aria-label={item.title}>
              <button
                className="g-open"
                title="拖到线程输入框引用画板"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'copy';
                  event.dataTransfer.setData('text/plain', item.reference);
                }}
                onClick={() => open('selectBoard', { boardId: item.ref })}
              >
                <Preview key={item.updatedAt} id={item.ref} invoke={invoke} />
                <span className="g-name">
                  <strong title={item.title}>{item.title}</strong>
                  {rows && <code title={item.reference}>{item.ref.slice(0, 8)}</code>}
                </span>
                <span className="g-source">
                  {item.ai ? <Sparkles /> : <Monitor />}
                  {item.ai ? 'AI 绘制' : '本地'}
                </span>
                <time title={item.updatedAt ? new Date(item.updatedAt).toLocaleString('zh-CN') : undefined}>
                  {modifiedAt(item.updatedAt)}
                </time>
              </button>
              <aside>
                <button
                  aria-label="复制画板 ID"
                  title={'复制 ' + item.reference}
                  onClick={() => share(item.ref, 'copy')}
                >
                  <Copy />
                </button>
                <Menu.Root modal={false}>
                  <Menu.Trigger title="更多" aria-label="更多">
                    <Ellipsis />
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content className="g-menu" align="end" sideOffset={4} collisionPadding={8}>
                      <Menu.Item onSelect={() => share(item.ref, 'temporary')}>
                        <MessageSquarePlus />
                        新建临时对话
                      </Menu.Item>
                      <Menu.Separator />
                      <Menu.Item
                        onSelect={() => {
                          setTitle(item.title);
                          setDialog({ item, kind: 'rename' });
                        }}
                      >
                        <Pencil />
                        重命名
                      </Menu.Item>
                      <Menu.Item className="danger" onSelect={() => setDialog({ item, kind: 'delete' })}>
                        <Trash2 />
                        删除
                      </Menu.Item>
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
              </aside>
            </article>
          ))}
        </section>
        {page && page.total > 24 && (
          <footer>
            <button
              disabled={!offset}
              onClick={() => ((position.scroll = 0), jump(offset - 24))}
              aria-label="上一页"
            >
              <ArrowLeft />
            </button>
            {offset + 1}–{Math.min(offset + 24, page.total)} / {page.total}
            <button
              disabled={offset + 24 >= page.total}
              onClick={() => ((position.scroll = 0), jump(offset + 24))}
              aria-label="下一页"
            >
              <ArrowRight />
            </button>
          </footer>
        )}
      </main>
      {dialog && (
        <Dialog
          title={deleting ? '删除画板？' : '重命名画板'}
          icon={deleting ? Trash2 : Pencil}
          danger={deleting}
          busy={busy}
          onClose={closeDialog}
        >
          <div className="dialog-content">
            {deleting ? (
              <p>
                将永久删除<strong>「{dialog.item.title}」</strong>及其历史版本。
                <br />
                此操作无法撤销。
              </p>
            ) : (
              <label className="dialog-field">
                <span>
                  画板名称<small aria-hidden>{title.length} / 120</small>
                </span>
                <input
                  aria-label="画板名称"
                  maxLength={120}
                  value={title}
                  disabled={busy}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setDialogError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229)
                      void confirmAction();
                  }}
                />
              </label>
            )}
            {dialogError && <p role="alert">{dialogError}</p>}
          </div>
          <DialogActions
            busy={busy}
            disabled={!deleting && unchanged}
            confirm={deleting ? '永久删除' : '保存'}
            onClose={closeDialog}
            onConfirm={confirmAction}
          />
        </Dialog>
      )}
    </>
  );
}
