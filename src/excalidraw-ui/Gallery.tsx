import { useEffect, useState, useRef } from 'react';
import { ArrowLeft, ArrowRight, LayoutGrid, List, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react';

type Item = {
  ref: string;
  title: string;
  updatedAt: number;
  opened: number;
  fromChat: boolean;
  favorite: boolean;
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
  }, [id]);
  if (!shapes.length) return <div className="sheet blank" />;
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
  invoke,
  open,
}: {
  position: GalleryPosition;
  invoke: Invoke;
  open: (method: string, params: object) => void;
}) {
  const [page, setPage] = useState<Page>();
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
  const [editing, edit] = useState<Item>();
  const [removing, remove] = useState<Item>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        invoke<Page>('list', {
          query,
          offset,
          recent: filter === '最近',
          favorites: filter === '收藏',
          chatOnly: filter === '来自聊天',
        })
          .then((data) => {
            if (active) {
              setPage(data);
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
  }, [refresh, query, offset, filter]);
  async function action(method: string, item: Item, patch = {}) {
    try {
      await invoke(method, { boardId: item.ref, ...patch });
      edit(undefined);
      remove(undefined);
      fail('');
      bump((n) => n + 1);
    } catch (e) {
      fail(String(e));
    }
  }
  const titleField = useRef<HTMLInputElement>(null);
  function confirmAction() {
    const title = titleField.current?.value.trim();
    if (editing && title) void action('renameBoard', editing, { title });
    if (removing) void action('deleteBoard', removing);
  }
  return (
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
          {['最近', '全部', '收藏', '来自聊天'].map((label) => (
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
        <label>
          <Search />
          <input
            type="search"
            value={query}
            placeholder="搜索画板"
            aria-label="搜索画板"
            onChange={(e) => {
              search(e.target.value);
              jump(0);
            }}
          />
        </label>
        <button
          title={rows ? '缩略图' : '列表'}
          aria-label={rows ? '缩略图' : '列表'}
          onClick={() => toggle(!rows)}
        >
          {rows ? <LayoutGrid /> : <List />}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!!page?.skipped && <p>有 {page.skipped} 组画板索引无法读取，原文件已保留。</p>}
      {page && !page.total && (
        <div className="g-empty">
          {(!query && filter === '最近') || (!query && filter === '全部') ? (
            <button onClick={() => open('createBoard', {})}>
              <Plus /> 从空白画板开始
            </button>
          ) : (
            <span>
              {query
                ? '没有匹配的画板'
                : filter === '收藏'
                  ? '点亮画板旁的星标即可收藏'
                  : '聊天中生成的图会保存在这里'}
            </span>
          )}
        </div>
      )}
      <section className={rows ? 'g-items rows' : 'g-items'}>
        {page?.items.map((item) => (
          <article key={item.ref}>
            <button className="g-open" onClick={() => open('selectBoard', { boardId: item.ref })}>
              {!rows && <Preview id={item.ref} invoke={invoke} />}
              <strong>{item.title}</strong>
              <small>
                {item.fromChat ? '聊天' : '本地'}
                {item.updatedAt ? ' · ' + new Date(item.updatedAt).toLocaleDateString('zh-CN') : ''}
              </small>
            </button>
            <aside>
              <button
                aria-pressed={item.favorite}
                title={item.favorite ? '取消收藏' : '收藏'}
                onClick={() => action('favorite', item, { value: !item.favorite })}
              >
                <Star fill={item.favorite ? 'currentColor' : 'none'} />
              </button>
              <button title="重命名" onClick={() => edit(item)}>
                <Pencil />
              </button>
              <button title="删除" onClick={() => remove(item)}>
                <Trash2 />
              </button>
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
      {(editing || removing) && (
        <div
          className="g-shade"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              edit(undefined);
              remove(undefined);
            }
          }}
        >
          <div role="dialog" aria-modal="true" aria-label={editing ? '重命名' : '删除画板'}>
            <button
              type="button"
              aria-label="取消"
              onClick={() => {
                edit(undefined);
                remove(undefined);
              }}
            >
              <X />
            </button>
            {editing ? (
              <input
                ref={titleField}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) confirmAction();
                }}
                required
                name="title"
                maxLength={120}
                aria-label="画板名称"
                defaultValue={editing.title}
              />
            ) : (
              <p>
                删除「{removing?.title}」和历史版本？{removing?.fromChat ? '原聊天中的画板也会移除，' : ''}
                此操作无法撤销。
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button type="button" className="create" onClick={confirmAction}>
              {editing ? '保存' : '确认删除'}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
