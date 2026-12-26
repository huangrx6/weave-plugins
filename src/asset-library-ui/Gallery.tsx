import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, Minus, Plus, ScanSearch, Star } from 'lucide-react';
import { Favorite, IconButton, Picture } from './Picture';
import { bytes, dims, tint, type Asset, type Preferences } from './model';
import { gap, mosaic, pageLayout } from './layout';

export function Gallery({ items, prefs, update, groups, favorites, toggle, open, empty, reset, context, searching }: {
  items: Asset[]; prefs: Preferences; update: (p: Partial<Preferences>) => void; groups: Map<string,Asset[]>;
  favorites: Set<string>; toggle: (asset:Asset) => void; open: (asset:Asset) => void;
  empty: 'search' | 'starred'; reset: () => void; context:string; searching:boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size,setSize] = useState({ w:0, h:0 });
  const [anchor,setAnchor] = useState(0);
  useLayoutEffect(() => {
    const viewport = ref.current!;
    setSize({ w:viewport.clientWidth, h:viewport.clientHeight });
    const observer = new ResizeObserver(([{ contentRect }]) => setSize({ w: contentRect.width, h: contentRect.height }));
    observer.observe(viewport);
    return () => observer.disconnect();
  },[]);
  useLayoutEffect(() => {
    setAnchor(0);
    ref.current?.scrollTo(0,0);
  },[context]);
  const { w,h } = size;
  const { count, intro, cols, rows } = pageLayout(w,h,prefs,items[0]?.id === 'bg-anime' && items[9]?.id === 'paper-pop-hero');
  const pages = Math.max(1,Math.ceil(items.length/count));
  const options = useMemo(() => Array.from({length:pages},(_,i) =>
    <option key={i} value={i}>{i+1} / {pages}</option>),[pages]);
  const page = Math.min(pages-1,Math.floor(anchor/count));
  const start = page*count;
  const visible = useMemo(() => items.slice(start,start+count),[items,start,count]);
  const list = prefs.view === 'list';
  const positions = useMemo(() => w && h && prefs.view === 'gallery' ? mosaic(visible,w,h,count,intro && !page) : [],
    [visible,w,h,prefs.view,count,intro,page]);
  const [Glyph,title] = ({
    search: [ScanSearch,'没有匹配的素材'],
    starred: [Star,'还没有收藏素材'],
  } as const)[empty];
  function turn(next: number) {
    setAnchor(Math.max(0,Math.min(next,pages-1))*count);
    ref.current?.scrollTo(0,0);
  }
  return <>
    <div ref={ref} className={'pictures '+prefs.view} data-searching={searching} style={prefs.view === 'grid' ? {
      gridTemplateColumns:'repeat('+cols+',minmax(0,1fr))', gridTemplateRows:'repeat('+rows+',minmax(0,1fr))', gap,
    } : undefined} onKeyDown={event => {
      if (event.key.startsWith('Arrow') && (event.target as Element).matches('.pick')) {
        event.preventDefault();
        const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('.pick'));
        const current = event.target as HTMLButtonElement;
        const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        let next = buttons[buttons.indexOf(current) + step];
        if (!list && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          const box = current.getBoundingClientRect();
          const x = box.left + box.width/2;
          let best = Infinity;
          for (const button of buttons) {
            const other = button.getBoundingClientRect();
            const gap = step > 0 ? other.top - box.bottom : box.top - other.bottom;
            if (gap < 0) continue;
            const distance = gap + Math.max(0,other.left-x,x-other.right);
            if (distance < best) { best = distance; next = button; }
          }
        }
        next?.focus();
      }
      if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        turn(page+(event.key === 'PageDown' ? 1 : -1));
        requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('.pick')?.focus());
      }
    }}>
      {!items.length ? <div className="empty"><Glyph /><strong>{title}</strong><button onClick={reset}>
        {empty === 'search' ? '清除搜索和筛选' : '浏览全部素材'}
      </button></div> : <>
        {list && <div className="legend row"><span>名称</span><span>系列</span><span>格式</span><span>尺寸</span><span>大小</span></div>}
        {w > 0 && visible.map((asset,i) => {
          const variants = groups.get(asset.id)?.length ?? 1;
          return <article key={asset.id} className="tile" style={positions[i]}>
            <button className={'pick'+(list ? ' row' : '')} aria-label={asset.name+' · '+asset.format}
              title={asset.name+' · '+dims(asset)} onClick={() => open(asset)}>
              <span className="art" data-tint={tint(asset)} data-asset={asset.id}><Picture asset={asset} /></span>
              <span className="caption"><strong>{asset.name}</strong>{!list && <small>{asset.format}</small>}</span>
              {list && <><span>{asset.topic}</span><span>{asset.format}</span><span>{dims(asset)}</span><span>{bytes(asset)}</span></>}
              {!list && variants > 1 && <span className="variants"><Layers />{variants}</span>}
            </button>
            <Favorite active={favorites.has(asset.id)} toggle={() => toggle(asset)} />
          </article>;
        })}
      </>}
    </div>
    <footer className="bar">
      {list ? <span>列表</span> : <div className="zoom">
        <IconButton label="缩小缩略图" disabled={prefs.zoom === 1} onClick={() => update({zoom:prefs.zoom-1})}><Minus /></IconButton>
        <input aria-label="缩略图大小" type="range" min="1" max="4" step="1" value={prefs.zoom} onChange={e => update({zoom:+e.target.value})} />
        <IconButton label="放大缩略图" disabled={prefs.zoom === 4} onClick={() => update({zoom:prefs.zoom+1})}><Plus /></IconButton>
      </div>}
      <div className="pager">
        <span>{items.length ? start+1 : 0}–{start+visible.length} / {items.length}</span>
        <IconButton label="上一页" disabled={!page} onClick={() => turn(page-1)}><ChevronLeft /></IconButton>
        <select aria-label="选择页码" value={page} onChange={event => turn(+event.target.value)}>
          {options}
        </select>
        <IconButton label="下一页" disabled={page+1 === pages} onClick={() => turn(page+1)}><ChevronRight /></IconButton>
      </div>
    </footer>
  </>;
}
