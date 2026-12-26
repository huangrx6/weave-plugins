import { useState } from 'react';
import { ChevronDown, ChevronRight, Clock3, Images, Layers, PanelLeftClose, Search, Star, Upload } from 'lucide-react';
import { SearchField } from '../shared/SearchField';
import { IconButton, Picture } from './Picture';
import { keys, sections, tint, unique, type Asset, type Scope } from './model';

const icons = { all: Images, starred: Star, recent: Clock3, imported: Upload };
export function Sidebar({ types, counts, scope, navigate, collapse }: {
  types: Map<string,Asset[]>; counts: Record<keyof typeof sections, number>;
  scope: Scope; navigate: (s: Scope) => void; collapse: () => void;
}) {
  const [expanded,setExpanded] = useState('type' in scope ? scope.type : '');
  const [search,showSearch] = useState(false);
  const [query,setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const groups = Array.from(types).filter(([type,assets]) => type.toLowerCase().includes(term) ||
    assets.some(a => a.topic.toLowerCase().includes(term)));

  return <nav className="sidebar" aria-label="素材导航">
    <div className="brand"><Layers /><strong>素材库</strong>
      <IconButton label="收起侧栏" onClick={collapse}><PanelLeftClose /></IconButton>
    </div>
    {keys(sections).map(key => {
      const Glyph = icons[key];
      return <button key={key} className="scope" aria-current={'section' in scope && scope.section === key}
        onClick={() => navigate({ section: key })}>
        <Glyph /><span>{sections[key]}</span><small>{counts[key]}</small>
      </button>;
    })}
    <div className="subhead"><span>素材分类</span>
      <IconButton label="搜索分类" active={search} onClick={() => { showSearch(!search); setQuery(''); }}><Search /></IconButton>
    </div>
    {search && <SearchField label="搜索分类或子类" autoFocus value={query} onChange={setQuery} />}
    <div className="categories">
      {groups.map(([type,items]) => {
        const selected = 'type' in scope && scope.type === type;
        const open = !!term || expanded === type;
        const topics = unique(items.map(a => a.topic)).filter(t => type.toLowerCase().includes(term) || t.toLowerCase().includes(term));
        return <div key={type}>
          <div className="category" data-selected={selected && !scope.topic}>
            <button className="scope" aria-current={selected && !scope.topic} onClick={() => {
              setExpanded(type); navigate({ type });
            }}>
              <span className="stack">{items.slice(0,2).reverse().map(a =>
                <span data-tint={tint(a)} key={a.id}><Picture asset={a} /></span>)}</span>
              <span title={type}>{type}</span><small>{items.length}</small>
            </button>
            <button className="chevron" aria-label={(open ? '收起' : '展开')+type+'子类'} aria-expanded={open}
              onClick={() => { setQuery(''); setExpanded(open ? '' : type); }}>
              {open ? <ChevronDown /> : <ChevronRight />}
            </button>
          </div>
          {open && <div className="topics">{topics.map(topic =>
            <button key={topic} className="scope" aria-current={selected && scope.topic === topic}
              onClick={() => navigate({ type, topic })}>
              <span title={topic}>{topic}</span><small>{items.filter(a => a.topic === topic).length}</small>
            </button>)}</div>}
        </div>;
      })}
      {!groups.length && <div className="nothing">没有匹配的分类</div>}
    </div>
  </nav>;
}
