import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronRight, ChevronsDownUp, Folder, Images, PanelLeft, Star } from 'lucide-react';
import { IconButton, Picture } from './Picture';
import { keys, sections, tint, type Branch, type Category, type Scope } from './model';

const icons = { all: Images, starred: Star };
export const categoryKey = (s:Category) => JSON.stringify([s.type,s.style,s.purpose]);

export function Sidebar({ types, counts, scope, navigate, byPurpose, switchGrouping, expanded, setExpanded, children, close }: {
  types: Map<string,Branch>; counts: Record<keyof typeof sections, number>;
  scope: Scope; navigate: (s: Scope) => void; expanded:Set<string>; setExpanded:(next:Set<string>) => void;
  byPurpose:boolean; switchGrouping:(value:boolean) => void;
  children?:ReactNode; close?:() => void;
}) {
  function toggle(key:string,open:boolean,button:HTMLButtonElement) {
    const next = new Set(expanded);
    if (open) next.add(key); else next.delete(key);
    setExpanded(next);
    if (open) requestAnimationFrame(() => {
      // Reveal the first child even when the parent is the bottom visible row.
      button.closest('.category')?.nextElementSibling?.querySelector('.scope')?.scrollIntoView({block:'nearest'});
    });
  }
  function keyboard(event:KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLButtonElement;
    if (!target.matches('.scope') || !event.key.startsWith('Arrow')) return;
    const row = target.parentElement!;
    const arrow = row.querySelector<HTMLButtonElement>('.chevron');
    const open = arrow?.getAttribute('aria-expanded') === 'true';
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.scope'));
    event.preventDefault();
    if (event.key === 'ArrowRight') {
      if (open) row.nextElementSibling?.querySelector<HTMLButtonElement>('.scope')?.focus();
      else arrow?.click();
    } else if (event.key === 'ArrowLeft') {
      if (open) arrow?.click();
      else row.closest('.topics')?.previousElementSibling?.querySelector<HTMLButtonElement>('.scope')?.focus();
    } else items[items.indexOf(target)+(event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  }

  function tree(branches:Map<string,Branch>,parent?:Category):ReactNode {
    const rows = Array.from(branches);
    if (parent) rows.sort((a,b) => b[1].items.length-a[1].items.length || a[0].localeCompare(b[0],'zh-CN'));
    return rows.map(([label,branch]) => {
      const field = byPurpose ? (parent?.purpose ? 'style' : 'purpose') : (parent?.style ? 'purpose' : 'style');
      const child:Category = parent ? {...parent,[field]:label} : {type:label};
      const key = categoryKey(child);
      const open = expanded.has(key);
      const selected = 'type' in scope && categoryKey(scope) === key;
      const contains = 'type' in scope && child.type === scope.type && (!child.style || child.style === scope.style) &&
        (!child.purpose || child.purpose === scope.purpose);
      const hasChildren = !!branch.children.size;
      const covers = !parent && !branch.items[0].local ? branch.items.slice(0,2).reverse() : [];
      return <div key={key}>
        <div className="category" data-selected={selected} data-contains={contains && !open && hasChildren}>
          {hasChildren && <button className="chevron" aria-label={(open ? '收起' : '展开')+label} aria-expanded={open}
            onClick={event => toggle(key,!open,event.currentTarget)}><ChevronRight /></button>}
          <button className="scope" aria-current={selected} onClick={event => {
            if (hasChildren) toggle(key,!selected || !open,event.currentTarget);
            navigate(child);
          }}>
            {!parent && (covers.length ? <span className="stack">{covers.map(a =>
              <span data-tint={tint(a)} key={a.id}><Picture asset={a} /></span>)}</span> : <Folder />)}
            <span title={label}>{label}</span><small>{branch.items.length}</small>
          </button>
        </div>
        {hasChildren && open && <div className="topics">{tree(branch.children,child)}</div>}
      </div>;
    });
  }

  return <nav className="sidebar" aria-label="素材导航">
    {children}
    {close && <div className="drawer-heading">素材导航<IconButton className="pane-toggle" label="收起侧栏" active onClick={close}><PanelLeft aria-hidden /></IconButton></div>}
    {keys(sections).map(key => {
      const Glyph = icons[key];
      return <button key={key} className="scope" aria-current={'section' in scope && scope.section === key}
        onClick={() => navigate({ section: key })}>
        <Glyph /><span>{sections[key]}</span><small>{counts[key]}</small>
      </button>;
    })}
    <div className="subhead">
      <div className="group-by" role="group" aria-label="分类方式">
        <button aria-pressed={!byPurpose} onClick={() => byPurpose && switchGrouping(false)}>按风格</button>
        <button aria-pressed={byPurpose} onClick={() => !byPurpose && switchGrouping(true)}>按用途</button>
      </div>
      <IconButton label="全部收起" disabled={!expanded.size} onClick={() => setExpanded(new Set())}><ChevronsDownUp /></IconButton>
    </div>
    <div className="categories" onKeyDown={keyboard}>
      {tree(types)}
      {!types.size && <div className="nothing">没有匹配的分类</div>}
    </div>
  </nav>;
}
