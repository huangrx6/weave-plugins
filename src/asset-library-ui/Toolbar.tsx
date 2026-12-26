import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow, Check, Grid2X2, LayoutDashboard, List, PanelLeftOpen, Plus, SlidersHorizontal, X,
} from 'lucide-react';
import { SearchField } from '../shared/SearchField';
import { IconButton } from './Picture';
import { choices, keys, labels, sorts, views, type Asset, type Filters, type Preferences } from './model';

const glyphs = { gallery: LayoutDashboard, grid: Grid2X2, list: List };
export function Toolbar({ items, title, total, reveal, prefs, update, query, search, filters, filter, add }: {
  items: Asset[]; title: string; total: number; reveal?: () => void;
  prefs: Preferences; update: (p: Partial<Preferences>) => void;
  query: string; search: (s: string) => void;
  filters: Filters; filter: (next: Filters) => void; add: () => void;
}) {
  const [popup,setPopup] = useState<'filters' | 'sort'>();
  const anchor = useRef<HTMLDivElement>(null);
  const count = keys(filters).length;
  useEffect(() => {
    function outside(event: Event) {
      if (!anchor.current?.contains(event.target as Node)) setPopup(undefined);
    }
    function keyboard(event: KeyboardEvent) {
      if (event.key === 'Escape' && popup) {
        anchor.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setPopup(undefined);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.toolbar input')?.select();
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
    <header className="toolbar">
      {reveal && <IconButton label="展开侧栏" onClick={reveal}><PanelLeftOpen /></IconButton>}
      <div className="title"><h1 title={title}>{title}</h1><small>{total}</small></div>
      <div className="searchbox">
        <SearchField label="搜索素材" value={query} onChange={search} />
        {!query && <kbd>{/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>}
      </div>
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
          {keys(labels).map(key => <div className="facet" key={key}><span>{labels[key]}</span>
            <div>{choices(items,key).map(value => <button key={value} aria-pressed={filters[key] === value} onClick={() => {
              const next = { ...filters };
              if (next[key] === value) delete next[key]; else next[key] = value;
              filter(next);
            }}>{value}</button>)}</div></div>)}
          <button className="primary" onClick={() => setPopup(undefined)}>查看 {total} 份素材</button>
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
      <button className="primary import" aria-label="导入图片" onClick={add}><Plus /><span>导入</span></button>
    </header>
    {!!count && <div className="chips">{keys(filters).map(key =>
      <button key={key} onClick={() => { const next = {...filters}; delete next[key]; filter(next); }}>
        {labels[key]} · {filters[key]}<X />
      </button>)}</div>}
  </>;
}
