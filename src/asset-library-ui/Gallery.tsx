import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, Minus, Plus, ScanSearch, Star, Upload, Clock3 } from 'lucide-react';
import { Favorite, IconButton, Picture } from './Picture';
import { bytes, dims, tint, type Asset, type Preferences } from './model';
import { gap, mosaic, pageLayout } from './layout';

export function Gallery({ items, prefs, update, groups, favorites, toggle, open, empty, reset, clearRecent }: {
  items: Asset[]; prefs: Preferences; update: (p: Partial<Preferences>) => void; groups: Map<string,Asset[]>;
  favorites: Set<string>; toggle: (asset:Asset) => void; open: (asset:Asset) => void;
  empty: 'search' | 'recent' | 'starred' | 'imported'; reset: () => void; clearRecent?: () => void;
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
  const { w,h } = size;
  const { count, intro, cols, rows } = pageLayout(w,h,prefs,items[0]?.id === 'bg-anime' && items[9]?.id === 'paper-pop-hero');
  const pages = Math.max(1,Math.ceil(items.length/count));
  const page = Math.min(pages-1,Math.floor(anchor/count));
  const start = page*count;
  const visible = items.slice(start,start+count);
  const list = prefs.view === 'list';
  const positions = w && h && prefs.view === 'gallery' ? mosaic(visible,w,h,count,intro && !page) : [];
  const [Glyph,title] = ({
    search: [ScanSearch,'没有匹配的素材'], recent: [Clock3,'还没有浏览记录'],
    starred: [Star,'还没有收藏素材'], imported: [Upload,'还没有导入图片'],
  } as const)[empty];
  function turn(next: number) {
    setAnchor(Math.max(0,Math.min(next,pages-1))*count);
    ref.current?.scrollTo(0,0);
  }
  return <>
    <div ref={ref} className={'pictures '+prefs.view} style={prefs.view === 'grid' ? {
      gridTemplateColumns:'repeat('+cols+',minmax(0,1fr))', gridTemplateRows:'repeat('+rows+',minmax(0,1fr))', gap,
    } : undefined} onKeyDown={event => {
      if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        turn(page+(event.key === 'PageDown' ? 1 : -1));
        requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('.pick')?.focus());
      }
    }}>
      {!items.length ? <div className="empty"><Glyph /><strong>{title}</strong><button onClick={reset}>
        {empty === 'search' ? '清除搜索和筛选' : empty === 'imported' ? '导入图片' : '浏览全部素材'}
      </button></div> : <>
        {list && <div className="legend row"><span>名称</span><span>子类</span><span>格式</span><span>尺寸</span><span>大小</span></div>}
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
      {clearRecent && <button onClick={clearRecent}>清空记录</button>}
      <div className="pager">
        <span>{items.length ? start+1 : 0}–{start+visible.length} / {items.length}</span>
        <IconButton label="上一页" disabled={!page} onClick={() => turn(page-1)}><ChevronLeft /></IconButton>
        <select aria-label="选择页码" value={page} onChange={event => turn(+event.target.value)}>
          {Array.from({length:pages},(_,i) => <option key={i} value={i}>{i+1} / {pages}</option>)}
        </select>
        <IconButton label="下一页" disabled={page+1 === pages} onClick={() => turn(page+1)}><ChevronRight /></IconButton>
      </div>
    </footer>
  </>;
}
