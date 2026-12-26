import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Trash2 } from 'lucide-react';
import { SearchField } from '../shared/SearchField';
import { PaneToggle } from '../shared/PaneToggle';
import { Dialog, DialogActions } from '../shared/Dialog';
import { useLibrary, type Change } from './bridge';
import { Detail } from './Detail';
import { Gallery } from './Gallery';
import { ImportDialog, type Draft } from './ImportDialog';
import { categorize, defaults, families, filterAssets, scopeTitle, within, type Asset, type Filters, type Preferences, type Scope, type Snapshot } from './model';
import { categoryKey, Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';
import './styles.css';

type Cursor = { id: string; index: number; order: Asset[] };
function App() {
  const { state,assets,indexing,change,error,reconnect } = useLibrary();
  if (error) return <div className="empty" role="alert">{error}<button onClick={reconnect}>重新连接</button></div>;
  if (!state || !assets) return <div className="starting" role="status" aria-label="正在载入素材">{Array.from({length:24},(_,i) =>
    <div key={i} className="loading" />)}</div>;
  return <Library state={state} assets={assets} indexing={indexing} change={change} />;
}

function Library({ state,assets,indexing,change }: { state: Snapshot; assets: Asset[]; indexing:boolean; change: Change }) {
  const [scope,setScope] = useState<Scope>({section:'all'});
  const [byPurpose,groupByPurpose] = useState(false);
  const [expanded,setExpanded] = useState(new Set<string>());
  const [query,setQuery] = useState('');
  const [beforeSearch,remember] = useState<Scope>();
  const term = useDeferredValue(query.trim());
  const [filters,filter] = useState<Filters>({});
  const [draft,edit] = useState<Draft>();
  const [confirm,ask] = useState<'remove'>();
  const [message,setMessage] = useState('');
  const [dragging,drag] = useState(false);
  const [narrow,setNarrow] = useState(window.innerWidth < 760);
  const [drawer,setDrawer] = useState(false);
  const nav = useRef<HTMLDialogElement>(null);
  const prefs = { ...defaults, ...state.prefs };
  const byId = useMemo(() => new Map(assets.map(a => [a.id,a])),[assets]);
  const groups = useMemo(() => families(assets),[assets]);
  const results = useMemo(() => filterAssets(assets,term,{},'default'),[assets,term]);
  const types = useMemo(() => categorize(results,byPurpose),[results,byPurpose]);
  const favorites = useMemo(() => new Set(state.favorites),[state.favorites]);
  const starred = useMemo(() => filterAssets(state.favorites.flatMap(id => byId.get(id) ?? []),term,{},'default'),
    [state.favorites,byId,term]);
  const [cursor,setCursor] = useState<Cursor | null>(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get('weave-item');
    return id && byId.has(id) ? {id,index:assets.findIndex(a => a.id === id),order:assets} : null;
  });
  const selected = cursor && byId.get(cursor.id);
  useEffect(() => {
    const resize = () => { setNarrow(window.innerWidth < 760); if (window.innerWidth >= 760) setDrawer(false); };
    window.addEventListener('resize',resize);
    return () => window.removeEventListener('resize',resize);
  },[]);
  useLayoutEffect(() => {
    if (drawer && narrow) nav.current?.showModal(); else nav.current?.close();
  },[drawer,narrow]);
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(''),3200);
    return () => clearTimeout(timeout);
  },[message]);
  const section = 'section' in scope ? scope.section : null;
  const scoped = useMemo(() => 'type' in scope ? within(types,scope,byPurpose) : section === 'starred' ? starred : results,
    [scope,types,section,starred,results,byPurpose]);
  const title = term && section === 'all' ? '搜索结果' : scopeTitle(scope,byPurpose);
  const matches = useMemo(() => filterAssets(scoped,'',filters,prefs.sort),[scoped,filters,prefs.sort]);
  const empty = !term && section === 'starred' && !Object.keys(filters).length ? 'starred' : 'search';
  const fail = (error: Error) => setMessage(error.message);
  const update = (next: Partial<Preferences>) => { void change('preferences',{ ...prefs,...next }).catch(fail); };
  const toggle = (asset: Asset) => { void change('favorite',{ id:asset.id, active:!favorites.has(asset.id) }).catch(fail); };

  useEffect(() => {
    if (cursor && !selected) { setCursor(null); ask(undefined); edit(undefined); }
    if (selected) void change('visit',{id:selected.id}).catch(fail);
  },[selected?.id]);
  function navigate(next:Scope) {
    setScope(next);
    remember(undefined);
    filter({});
    setDrawer(false);
  }
  function search(text:string) {
    if (text.trim() && !query.trim()) {
      remember(scope);
      setScope({section:'all'});
    } else if (!text.trim() && beforeSearch) {
      setScope(beforeSearch);
      remember(undefined);
    }
    setQuery(text);
  }
  useEffect(() => {
    if (!term && 'type' in scope && !scoped.length) navigate({section:'all'});
  },[assets,term]);
  function add(files?:File[]) {
    edit({ files,...('type' in scope ? scope : {}) });
  }
  function done(text:string,added:boolean,source='本地导入') {
    edit(undefined);
    setMessage(text);
    if (added && !draft?.parent) {
      setQuery('');
      navigate({section:'all'});
      filter({source});
    }
  }
  const searchbox = <div className="searchbox" onKeyDown={event => {
    if (event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    if (event.key === 'ArrowDown' || event.key === 'Enter') {
      event.preventDefault();
      const pick = document.querySelector<HTMLButtonElement>('.pictures .pick');
      if (event.key === 'Enter' && term === query.trim()) pick?.click();
      else pick?.focus();
    }
  }}>
    <SearchField label="搜索素材" placeholder="搜索全部素材" value={query} onChange={search} />
    {!query && <kbd>{/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>}
  </div>;
  const sidebar = <Sidebar types={types} scope={scope} counts={{all:results.length,starred:starred.length}}
    byPurpose={byPurpose} switchGrouping={value => {
      groupByPurpose(value);
      remember(undefined);
      if ('type' in scope) {
        setScope({type:scope.type});
        setExpanded(new Set([categoryKey({type:scope.type})]));
      } else setExpanded(new Set());
    }}
    navigate={navigate} expanded={expanded} setExpanded={setExpanded}>
    {!narrow && searchbox}
  </Sidebar>;

  return <div className="library"
    onDragOver={event => {
      event.preventDefault();
      if (!draft && !cursor && !confirm && event.dataTransfer.types.includes('Files')) drag(true);
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) drag(false); }}
    onDrop={event => {
      event.preventDefault(); drag(false);
      if (!draft && !cursor && !confirm && event.dataTransfer.files.length) add(Array.from(event.dataTransfer.files));
    }}>
    {narrow ? <dialog className="drawer" ref={nav} aria-label="素材分类" onClose={() => setDrawer(false)}
      onClick={event => { if (event.currentTarget === event.target) setDrawer(false); }}>
      {drawer && <>{sidebar}<PaneToggle expanded onToggle={() => setDrawer(false)} /></>}
    </dialog>
      : !prefs.collapsed && sidebar}
    <PaneToggle expanded={narrow ? drawer : !prefs.collapsed}
      onToggle={() => narrow ? setDrawer(true) : update({collapsed:!prefs.collapsed})} />
    <main>
      <Toolbar pending={state.pending.length} items={scoped} title={title} total={matches.length}
        searchbox={narrow || prefs.collapsed ? searchbox : null}
        prefs={prefs} update={update} filters={filters} filter={filter} add={() => add()} />
      <Gallery searching={!!term} context={JSON.stringify([scope,term,filters,prefs.sort])} items={cursor?.order ?? matches}
        prefs={prefs} update={update} groups={groups} favorites={favorites} toggle={toggle}
        open={a => setCursor({id:a.id,index:matches.indexOf(a),order:matches})}
        empty={empty} reset={() => {
          if (empty === 'search') { search(''); filter({}); }
          else navigate({section:'all'});
        }} />
    </main>
    {cursor && selected && <Detail asset={selected} group={groups.get(selected.id) ?? []}
      saved={favorites.has(selected.id)} toggle={() => toggle(selected)} close={() => setCursor(null)}
      index={cursor.index} length={cursor.order.length} select={a => setCursor({...cursor,id:a.id})}
      move={step => {
        const index = cursor.index+step;
        const next = cursor.order[index];
        if (next && byId.has(next.id)) setCursor({...cursor,id:next.id,index});
      }}
      paper={prefs.paper} setPaper={paper => update({paper})}
      edit={edit} remove={() => ask('remove')} status={message} />}
    {draft && <ImportDialog pending={state.pending} draft={draft} items={assets} change={change} close={() => edit(undefined)} done={done} />}
    {confirm && <Dialog danger title="移除素材" icon={Trash2} onClose={() => ask(undefined)}>
      <div className="dialog-content"><p>从素材库移除「{selected?.name}」的副本？原文件会保留。</p></div>
      <DialogActions confirm="移除" onClose={() => ask(undefined)} onConfirm={() => {
        void change(confirm,{id:selected?.id}).then(() => {
          setCursor(null);
          setMessage('已移除素材');
        }).catch(fail);
        ask(undefined);
      }} />
    </Dialog>}
    {indexing && <div className="toast" role="status">正在载入更多素材…</div>}
    {dragging && <div className="drop">松开以导入图片</div>}
    {message && !selected && <div className="toast" role="status">{message}</div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
