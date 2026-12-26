import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownWideNarrow, Check, Grid2X2, LayoutDashboard, List, PanelLeft, Plus, SlidersHorizontal, X,
} from 'lucide-react';
import { IconButton } from './Picture';
import { useLibraryToolbar } from '../shared/use-library-toolbar';
import { choices, keys, labels, sorts, views, type Asset, type Filters, type Preferences } from './model';

const glyphs = { gallery: LayoutDashboard, grid: Grid2X2, list: List };
export function Toolbar({ items, title, total, pending, toggleSidebar, prefs, update, searchbox, filters, filter, add }: {
  items: Asset[]; title: string; total: number; pending:number; toggleSidebar: () => void;
  prefs: Preferences; update: (p: Partial<Preferences>) => void;
  searchbox: ReactNode;
  filters: Filters; filter: (next: Filters) => void; add: () => void;
}) {
  const [popup,setPopup] = useState<'filters' | 'sort'>();
  const [more,setMore] = useState<string>();
  const anchor = useRef<HTMLDivElement>(null);
  const count = keys(filters).length;
  const hosted = useLibraryToolbar({
    kind: 'assets', sidebar: !searchbox, mode: prefs.view, title, count: total, filters: count, pending,
  }, action => {
    if (action === 'filters' || action === 'sort') {
      setPopup(open => open === action ? undefined : action);
      return;
    }
    setPopup(undefined);
    if (action === 'sidebar') toggleSidebar();
    if (action === 'import') add();
    if (action === 'gallery' || action === 'grid' || action === 'list') update({ view: action });
  });
  useEffect(() => {
    if (hosted && popup) anchor.current?.querySelector<HTMLButtonElement>('.popover button:enabled')?.focus();
  }, [hosted,popup]);
  const facets = useMemo(() => popup === 'filters' ? keys(labels).map(key => ({key,values:choices(items,key)})) : [],
    [items,popup]);
  useEffect(() => {
    function outside(event: Event) {
      if (!anchor.current?.contains(event.target as Node)) setPopup(undefined);
    }
    function keyboard(event: KeyboardEvent) {
      if (event.key === 'Escape' && popup) {
        anchor.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setPopup(undefined);
      }
      const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
      const slash = event.key === '/' && !(event.target instanceof HTMLInputElement);
      if ((shortcut || slash) && !event.isComposing && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.searchbox input')?.select();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',keyboard);
    };
  },[popup]);
  return <>
    <header className="toolbar" data-hosted={hosted}>
      <IconButton className="pane-toggle" label={searchbox ? '展开侧栏' : '收起侧栏'} active={!searchbox} onClick={toggleSidebar}>
        <PanelLeft aria-hidden />
      </IconButton>
      <div className="title"><h1 title={title}>{title}</h1><small aria-live="polite">{total}</small></div>
      {searchbox}
      <div className="options" ref={anchor}>
        <button className="filter" aria-label="筛选" aria-expanded={popup === 'filters'} data-on={count > 0}
          onClick={() => setPopup(popup === 'filters' ? undefined : 'filters')}>
          <SlidersHorizontal /><span>筛选</span>{count > 0 && <b>{count}</b>}
        </button>
        <button className="icon" title={sorts[prefs.sort]} aria-label="排序" aria-expanded={popup === 'sort'}
          onClick={() => setPopup(popup === 'sort' ? undefined : 'sort')}><ArrowDownWideNarrow /></button>
        {popup === 'filters' && <section className="popover filters" aria-label="筛选条件">
          <header><strong>筛选素材</strong>
            <button disabled={!count} onClick={() => filter({})}>重置</button>
            <IconButton label="关闭筛选" onClick={() => setPopup(undefined)}><X /></IconButton>
          </header>
          {facets.map(({key,values}) => {
            const selected = filters[key];
            const options = selected && !values.slice(0,5).includes(selected) ? [selected,...values.filter(v => v !== selected)] : values;
            return <div className="facet" key={key}><span>{labels[key]}</span>
            <div>{(options.length <= 6 || more === key ? options : options.slice(0,5)).map(value => <button key={value} aria-pressed={filters[key] === value} onClick={() => {
              const next = { ...filters };
              if (next[key] === value) delete next[key]; else next[key] = value;
              filter(next);
            }}>{value}</button>)}
              {options.length > 6 && <button className="more" aria-expanded={more === key}
                onClick={() => setMore(more === key ? undefined : key)}>
                {more === key ? '收起' : '更多 ('+(options.length-5)+')'}
              </button>}
            </div></div>;
          })}
          <footer><button className="primary" onClick={() => setPopup(undefined)}>查看 {total} 份素材</button></footer>
        </section>}
        {popup === 'sort' && <div className="popover sorts" aria-label="排序方式">
          {keys(sorts).map(sort => <button key={sort} aria-pressed={prefs.sort === sort}
            onClick={() => { update({ sort }); setPopup(undefined); }}>{sorts[sort]}{prefs.sort === sort && <Check />}</button>)}
        </div>}
      </div>
      <div className="switch" role="group" aria-label="显示方式">
        {keys(views).map(view => {
          const Glyph = glyphs[view];
          return <IconButton key={view} label={views[view]} active={prefs.view === view} onClick={() => update({ view })}><Glyph /></IconButton>;
        })}
      </div>
      <button className="primary import" aria-label="导入图片" onClick={add}
        title={pending ? pending+' 张待处理' : '导入图片'}><Plus /><span>导入</span>{pending > 0 && <b>{pending}</b>}</button>
    </header>
    {!!count && <div className="chips">{keys(filters).map(key =>
      <button key={key} onClick={() => { const next = {...filters}; delete next[key]; filter(next); }}>
        {labels[key]} · {filters[key]}<X />
      </button>)}</div>}
  </>;
}
