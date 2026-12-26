import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Trash2 } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import { useLibrary, type Change } from './bridge';
import { Detail } from './Detail';
import { Gallery } from './Gallery';
import { ImportDialog, type Draft } from './ImportDialog';
import { categorize, defaults, families, filterAssets, sections, type Asset, type Filters, type Preferences, type Scope, type Snapshot } from './model';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';
import './styles.css';

type Cursor = { id: string; index: number; order: Asset[] };
function App() {
  const { state,assets,change,error,reconnect } = useLibrary();
  if (error) return <div className="empty" role="alert">{error}<button onClick={reconnect}>重新连接</button></div>;
  if (!state || !assets) return <div className="empty" role="status">正在载入素材…</div>;
  return <Library state={state} assets={assets} change={change} />;
}

function Library({ state,assets,change }: { state: Snapshot; assets: Asset[]; change: Change }) {
  const [scope,setScope] = useState<Scope>({section:'all'});
  const [query,search] = useState('');
  const [filters,filter] = useState<Filters>({});
  const [draft,edit] = useState<Draft>();
  const [confirm,ask] = useState<'remove'|'clearRecent'>();
  const [message,setMessage] = useState('');
  const [dragging,drag] = useState(false);
  const [narrow,setNarrow] = useState(window.innerWidth < 760);
  const [drawer,setDrawer] = useState(false);
  const nav = useRef<HTMLDialogElement>(null);
  const prefs = { ...defaults, ...state.prefs };
  const byId = useMemo(() => new Map(assets.map(a => [a.id,a])),[assets]);
  const groups = useMemo(() => families(assets),[assets]);
  const types = useMemo(() => categorize(assets),[assets]);
  const favorites = new Set(state.favorites);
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
  const imported = assets.filter(a => a.local).reverse();
  const lookup = (ids:string[]) => ids.flatMap(id => byId.get(id) ?? []);
  const scoped = 'type' in scope ? (types.get(scope.type) ?? []).filter(a => !scope.topic || scope.topic === a.topic)
    : section === 'starred' ? lookup(state.favorites) : section === 'recent' ? lookup(state.recent)
    : section === 'imported' ? imported : assets;
  const title = 'type' in scope ? [scope.type,scope.topic].filter(Boolean).join(' / ') : sections[scope.section];
  const matches = filterAssets(scoped,query,filters,prefs.sort);
  const empty = query || Object.keys(filters).length || !section || section === 'all' ? 'search' : section;
  const fail = (error: Error) => setMessage(error.message);
  const update = (next: Partial<Preferences>) => { void change('preferences',{ ...prefs,...next }).catch(fail); };
  const toggle = (asset: Asset) => { void change('favorite',{ id:asset.id, active:!favorites.has(asset.id) }).catch(fail); };

  useEffect(() => {
    if (cursor && !selected) { setCursor(null); ask(undefined); edit(undefined); }
    if (selected) void change('visit',{id:selected.id}).catch(fail);
  },[selected?.id]);
  function navigate(next:Scope) {
    setScope(next);
    search('');
    filter({});
    setDrawer(false);
  }
  useEffect(() => {
    if ('type' in scope && !scoped.length) navigate({section:'all'});
  },[assets]);
  function add(files?:File[]) {
    edit({ files,...('type' in scope ? scope : {}) });
  }
  function done(text:string,added:boolean) {
    edit(undefined);
    setMessage(text);
    if (added && !draft?.parent) navigate({ section:'imported' });
  }
  const sidebar = <Sidebar types={types} scope={scope} counts={{
    all:assets.length,starred:favorites.size,recent:state.recent.length,imported:imported.length,
  }} navigate={navigate} collapse={() => narrow ? setDrawer(false) : update({collapsed:true})} />;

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
      onClick={event => { if (event.currentTarget === event.target) setDrawer(false); }}>{drawer && sidebar}</dialog>
      : !prefs.collapsed && sidebar}
    <main>
      <Toolbar items={scoped} title={title} total={matches.length} reveal={narrow ? () => setDrawer(true)
        : prefs.collapsed ? () => update({collapsed:false}) : undefined}
        prefs={prefs} update={update} query={query} search={search} filters={filters} filter={filter} add={() => add()} />
      <Gallery key={JSON.stringify([scope,query,filters,prefs.sort])} items={cursor?.order ?? matches}
        prefs={prefs} update={update} groups={groups} favorites={favorites} toggle={toggle}
        open={a => setCursor({id:a.id,index:matches.indexOf(a),order:matches})}
        empty={empty} reset={() => {
          if (empty === 'search') { search(''); filter({}); }
          else if (empty === 'imported') add();
          else navigate({section:'all'});
        }} clearRecent={section === 'recent' && scoped.length ? () => ask('clearRecent') : undefined} />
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
    {draft && <ImportDialog draft={draft} items={assets} change={change} close={() => edit(undefined)} done={done} />}
    {confirm && <Dialog danger title={confirm === 'remove' ? '移除素材' : '清空浏览记录'} icon={Trash2} onClose={() => ask(undefined)}>
      <div className="dialog-content"><p>{confirm === 'remove' ? '从素材库移除「'+selected?.name+'」的副本？原文件会保留。' : '清空所有最近浏览记录？收藏和原图会保留。'}</p></div>
      <DialogActions confirm={confirm === 'remove' ? '移除' : '清空'} onClose={() => ask(undefined)} onConfirm={() => {
        void change(confirm,{id:selected?.id}).then(() => {
          if (confirm === 'remove') setCursor(null);
          setMessage(confirm === 'remove' ? '已移除素材' : '已清空浏览记录');
        }).catch(fail);
        ask(undefined);
      }} />
    </Dialog>}
    {dragging && <div className="drop">松开以导入图片</div>}
    {message && !selected && <div className="toast" role="status">{message}</div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
