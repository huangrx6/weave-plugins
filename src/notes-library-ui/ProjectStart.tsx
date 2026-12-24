import { useMemo, useState } from 'react';
import { BookOpen, ChevronRight, FileCode2, FileText, Folder, FolderGit2, FolderOpen, Link2, Plus, Search } from 'lucide-react';
import type { Tree } from './bridge';
import projectArt from './project-start.svg';

export function ProjectStart({ create, bind, repository, busy }: {
  create: () => void; bind: () => void; repository: () => void; busy: boolean;
}) {
  return <div className="library-start ps-start">
    <img src={projectArt} alt="" draggable={false} />
    <h2>项目空间</h2>
    <div className="library-start-actions">
      <button className="secondary" disabled={busy} onClick={create}>新建项目<Plus /></button>
      <button className="secondary" disabled={busy} onClick={bind}>关联已有目录<Link2 /></button>
      <button className="secondary" disabled={busy} onClick={repository}>{busy ? '正在读取仓库…' : '从本地仓库创建'}<FolderGit2 /></button>
    </div>
  </div>;
}

// Only offer folders that already contain a possible project homepage.
// Use the current tree snapshot, without reading files or assuming a PARA layout.
export function ProjectFolders({ tree, bind, busy }: {
  tree: Tree; bind: (path: string) => void; busy: boolean;
}) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(new Set<string>());
  const [limit, setLimit] = useState(60);
  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of tree.entries) {
      if (entry.kind !== 'markdown') continue;
      let path = entry.parent;
      while (path) {
        counts.set(path, (counts.get(path) ?? 0) + 1);
        path = path.substring(0, path.lastIndexOf('/'));
      }
    }
    const items = tree.entries.filter(entry => entry.kind === 'folder' && counts.has(entry.path));
    const parents = new Set(items.map(item => item.parent));
    return items.map(item => ({ ...item, count: counts.get(item.path), nested: parents.has(item.path) }));
  }, [tree]);
  const term = query.trim().toLowerCase();
  const visible = folders.filter(item => {
    if (term) return item.path.toLowerCase().includes(term);
    let path = item.parent;
    while (path) {
      if (!expanded.has(path)) return false;
      path = path.substring(0, path.lastIndexOf('/'));
    }
    return true;
  });
  return <div className="ps-folders" data-empty={!folders.length}>
    {folders.length > 0 && <>
      <div className="ps-find"><label><Search /><input placeholder="搜索目录" aria-label="搜索可关联目录" type="search"
        value={query} onChange={e => { setQuery(e.target.value); setLimit(60); }} /></label></div>
      <div className="ps-folders-heading">可关联目录</div>
      <nav aria-label="可关联目录">
        {visible.slice(0, limit).map(({ path, name, parent, count, nested }) => {
          const open = expanded.has(path);
          return <div className="ps-folder" key={path} style={{ paddingInlineStart: term ? 0 : Math.min(4, path.split('/').length - 1) * 13 }}>
            {!term && nested && <button aria-label={(open ? '折叠 ' : '展开 ') + path} aria-expanded={open} onClick={() => {
              const next = new Set(expanded);
              if (open) next.delete(path); else next.add(path);
              setExpanded(next);
            }}><ChevronRight /></button>}
            <button title={path} aria-label={'关联 ' + path} onClick={() => bind(path)} disabled={busy}>
              {open && !term ? <FolderOpen /> : <Folder />}
              <span>{name}{term && parent && <small>{parent}</small>}</span>
              <small>{count}{tree.partial && '+'}</small>
            </button>
          </div>;
        })}
        {!visible.length && <p>没有匹配的目录</p>}
        {visible.length > limit && <button className="ps-link" onClick={() => setLimit(limit + 60)}>显示更多</button>}
      </nav>
    </>}
  </div>;
}

export function ProjectOutline({ contents, library, rules }: { contents: string[]; library: string; rules: string[] }) {
  const [location = '', ...files] = contents;
  const [collapsed, setCollapsed] = useState(new Set<string>());
  // Keep siblings together even when the template interleaves several folders.
  type Node = { name: string; path: string; children?: Map<string, Node> };
  const root = new Map<string, Node>();
  for (const file of files) {
    if (!file) continue;
    let parent = root;
    let path = '';
    for (const name of file.split('/')) {
      path = path ? path + '/' + name : name;
      if (path === file) {
        parent.set(name, { name, path });
      } else {
        const children = parent.get(name)?.children ?? new Map<string, Node>();
        parent.set(name, { name, path, children });
        parent = children;
      }
    }
  }
  function render(nodes: Map<string, Node>, depth = 0): React.ReactNode {
    return [...nodes.values()].map(({ name, path, children }) => {
      const expanded = !collapsed.has(path);
      const Icon = path === files[0] ? BookOpen : FileText;
      const style = { '--tree-depth': depth + 1 } as React.CSSProperties;
      if (!children) return <div key={path} className="ps-path pane-row tree-row" style={style} title={path}>
        <Icon className="tree-icon" aria-hidden /><span>{name.replace(/\.(md|markdown)$/i, '')}</span>
      </div>;
      return <div key={path}>
        <button type="button" className="ps-path pane-row tree-row" style={style} title={path} data-folder
          aria-expanded={expanded} onClick={() => {
            const next = new Set(collapsed);
            if (expanded) next.add(path); else next.delete(path);
            setCollapsed(next);
          }}>
          <i className="tree-caret" aria-hidden><ChevronRight /></i>
          {expanded ? <FolderOpen className="tree-icon" aria-hidden /> : <Folder className="tree-icon" aria-hidden />}
          <span>{name}</span>
        </button>
        {expanded && render(children, depth + 1)}
      </div>;
    });
  }
  return <section className="ps-outline" aria-label="目录预览">
    <div className="tree-tools"><span className="tree-heading">目录预览</span><span className="tree-summary">{new Set(files.filter(Boolean)).size} 篇</span></div>
    <div className="ps-outline-list">
      <div className="ps-path pane-row" title={location || library}><FolderOpen aria-hidden /><strong>{location.split('/').at(-1) || library}</strong></div>
      {render(root)}
      {!!rules.length && <>
        <div className="ps-folders-heading">仓库规则</div>
        {rules.map((name, i) => <div className="ps-path pane-row" key={i} title={name + '/AGENTS.md'}>
          <FileCode2 aria-hidden /><span>{name}/AGENTS.md</span>
        </div>)}
      </>}
    </div>
  </section>;
}
