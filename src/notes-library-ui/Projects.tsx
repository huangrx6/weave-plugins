import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  BookOpen, ChevronRight, FileText, Folder, FolderGit2, LibraryBig, Link2, Plus, RefreshCw, Search,
  Settings, Settings2, Sparkles, Unlink,
} from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import { label, message, type Library, type Search as Result, type Tree } from './bridge';
import { api, changes, inside, markdown, modes, relative, type Catalog, type Project } from './projectTypes';
import { ProjectSetup, type RepoStart } from './ProjectSetup';
import { ProjectStart, ProjectOutline, ProjectFolders } from './ProjectStart';
import { ProjectQuestion } from './ProjectQuestion';
import { ProjectChanges } from './ProjectChanges';
import './projects.css';

export function LibraryFooter({ library, projects, change, settings }: {
  library: string; projects: boolean; change: () => void; settings: () => void;
}) {
  const settingsId = useId();
  const title = '知识库设置 · ' + library;
  return <footer className="library-footer">
    <label htmlFor={settingsId} title={title}><LibraryBig /><span>{library}</span></label>
    <nav className="library-actions" aria-label="知识库导航">
      <button type="button" aria-pressed={!projects} onClick={() => { if (projects) change(); }}><BookOpen />笔记</button>
      <button type="button" aria-pressed={projects} onClick={() => { if (!projects) change(); }}><FolderGit2 />项目</button>
      <button type="button" id={settingsId} aria-label="知识库设置" aria-haspopup="dialog" title={title} onClick={settings}>
        <Settings />设置
      </button>
    </nav>
  </footer>;
}

type Props = {
  footer: React.ReactNode;
  library: Library; fromTree: boolean; tree: Tree; folder: string; projectId: string; width: number;
  select: (id: string) => void; close: () => void; open: (path: string) => void; refresh: () => void;
};
type Editor = 'new' | 'bind' | 'edit';
const empty: Catalog = { projects: [], presets: [], templates: [] };
function SourceTree({ files, reveal, prefix = '' }: { files: string[]; reveal: (file: string) => void; prefix?: string }) {
  const children = new Map<string, string[]>();
  const leaves = [];
  for (const file of files) {
    const name = file.slice(prefix.length);
    const slash = name.indexOf('/');
    if (slash === -1) { leaves.push(file); continue; }
    const group = name.slice(0, slash);
    if (!children.has(group)) children.set(group, []);
    children.get(group)!.push(file);
  }
  return <div className="ps-sources">
    {[...children].map(([group, entries]) => <details key={group}>
      <summary><Folder />{group} <small>{entries.length}</small></summary>
      <SourceTree files={entries} prefix={prefix + group + '/'} reveal={reveal} />
    </details>)}
    {leaves.map(file => <button key={file} title={file} onClick={() => reveal(file)}><FileText />{file.slice(prefix.length)}</button>)}
  </div>;
}

const tabs = ['概览', '资料', '维护'] as const;

export function Projects({ library, footer, tree, folder, fromTree, projectId, select, width, close, open, refresh }: Props) {
  const call = useMemo(() => api(library.id), [library.id]);
  const [catalog, setCatalog] = useState<Catalog>(empty);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const [confirm, setConfirm] = useState<'unlink' | 'review'>();
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<typeof tabs[number]>('概览');
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Result>();
  const [ask, setAsk] = useState<{ id: string; question: string; paths: string[] }>();
  const [snapshot, setSnapshot] = useState<{ id: string; checked: number; token: string }>();
  const [more, setMore] = useState(60);
  const { projects } = catalog;
  const project = projects.find(item => item.id === projectId) ?? projects[0];
  const status = project?.status;
  const token = snapshot && snapshot.id === project?.id && snapshot.checked === status?.checked ? snapshot.token : '';
  const pages = useMemo(() => project ? tree.entries.filter(item => item.kind !== 'folder' && inside(item.path, project.folder)) : [], [tree, project]);
  const first = useRef(true);
  const initialTree = useRef(tree);
  const [target, setTarget] = useState<string>();
  const [seed, setSeed] = useState<RepoStart>();
  const [contents, setContents] = useState<string[]>([]);

  function update(changed: Project) {
    setCatalog(previous => ({ ...previous, projects: previous.projects.map(item => item.id === changed.id ? changed : item) }));
  }
  function activate(id: string) {
    select(id); setEditor(undefined); setTerm(''); setResults(undefined); setError(''); setMore(60);
    setTab('概览'); setSnapshot(undefined); setAsk(undefined); setFilter('');
  }
  async function run(action: () => Promise<void>) {
    setError(''); setBusy(true);
    try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  function check() {
    void run(async () => {
      const result = await call<{ project: Project; token: string }>('projectCheck', { id: project.id });
      update(result.project); setSnapshot({ id: project.id, checked: result.project.status!.checked, token: result.token });
    });
  }
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await call<Catalog>('projectList');
        if (!active) return;
        setCatalog(next); setLoaded(true);
        if (first.current && fromTree) {
          const linked = next.projects.find(item => item.folder === folder);
          if (linked) select(linked.id);
          else {
            setTarget(folder);
            setEditor(markdown(initialTree.current.entries, folder).length ? 'bind' : 'new');
          }
        } else if (first.current && !projectId) {
          const matching = next.projects.filter(item => item.folder === folder || inside(folder, item.folder))
            .sort((a, b) => b.folder.length - a.folder.length);
          if (matching.length) select(matching[0].id);
        }
        first.current = false;
      } catch (e) { if (active) setError(message(e)); }
    };
    void load();
    const timer = window.setInterval(() => void load(), 300_000);
    return () => { active = false; clearInterval(timer); };
  }, [call, folder, projectId, select, fromTree]);
  useEffect(() => {
    if (!term.trim() || !project || tab !== '资料') { setResults(undefined); return; }
    let active = true;
    setResults(undefined);
    const timer = window.setTimeout(() => {
      void call<Result>('search', { query: term.trim(), folder: project.folder }).then(result => {
        if (active) setResults(result);
      }).catch(e => { if (active) setError(message(e)); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [call, project, term, tab]);

  function askQuestion(paths: string[] = [], question = '') {
    setAsk({ id: project.id, paths, question });
  }
  function fromRepo() {
    void run(async () => {
      const repo = await call<RepoStart['repo'] | null>('projectChoose');
      if (!repo) return;
      const paths = await call<string[]>('projectSuggest', { repos: [repo.id] });
      setSeed({ repo, paths });
      setEditor('new');
    });
  }
  const docs = term.trim() && tab === '资料' ? results?.matches ?? [] : pages;
  const visible = tab === '概览' ? docs.filter(item => item.path !== project?.home).slice(0, 6) : docs.slice(0, more);
  const active = projects.filter(item => (item.name + ' ' + item.folder).toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const fileList = <div className="ps-docs">
    {visible.map(item => <div className="ps-document" key={item.path}>
      <button onClick={() => open(item.path)}><FileText />
        <span>{label(item.name)}<small>{relative(item.path, project.folder)}</small>
          {'excerpt' in item && typeof item.excerpt === 'string' && item.excerpt && <small className="ps-excerpt">{item.excerpt}</small>}
        </span><ChevronRight /></button>
      {tab === '资料' && (item.kind === 'markdown' || item.kind === 'html') &&
        <button aria-label={'引用 ' + item.path + ' 提问'} title="引用这篇笔记提问" onClick={() => askQuestion([item.path])}><Sparkles /></button>}
    </div>)}
    {tab === '资料' && <>
      {!docs.length && <p>{term.trim() && !results ? '正在搜索…' : '没有匹配的资料'}</p>}
      {docs.length > more ? <button onClick={() => setMore(more + 60)}>显示更多</button> :
        results?.nextOffset != null && <button disabled={busy} onClick={() => void run(async () => {
          const next = await call<Result>('search', { folder: project.folder, query: term.trim(), offset: results.nextOffset });
          setResults(current => current === results ? { ...next, incomplete: results.incomplete || next.incomplete,
            matches: [...results.matches, ...next.matches] } : current);
          setMore(count => count + next.matches.length);
        })}>继续检索</button>}
      {(results?.incomplete || tree.partial) && <small>目录或搜索结果不完整。</small>}
    </>}
  </div>;

  return <main className="ps-shell" style={{ '--tree-width': width + 'px' } as React.CSSProperties}>
    <aside className="ps-nav">
      {!editor && loaded && projects.length > 0 && <>
        <div className="ps-find">
          <label><Search /><input aria-label="筛选项目" placeholder="查找项目" value={filter} onChange={e => setFilter(e.target.value)} /></label>
          <button className="icon-button" title="新建项目" aria-label="新建项目" onClick={() => setEditor('new')}><Plus /></button>
        </div>
        <div className="ps-projects">{active.map(item => <button key={item.id} disabled={busy} aria-pressed={item.id === project.id}
          onClick={() => activate(item.id)}><Folder /><span>{item.name}</span>{changes(item) > 0 && <small>{changes(item)}</small>}</button>)}
          {!active.length && <small>没有匹配的项目</small>}
        </div>
        <button className="ps-link" onClick={() => setEditor('bind')}><Link2 />关联已有目录</button>
      </>}
      {editor && <ProjectOutline contents={contents} library={library.name} />}
      {!editor && loaded && !projects.length && <ProjectFolders tree={tree} busy={busy}
        bind={path => { setTarget(path); setEditor('bind'); }} />}
    </aside>
    {footer}
    {editor ? <ProjectSetup key={editor} call={call} tree={tree} start={target ?? folder} useFolder={target !== undefined} seed={seed} onContents={setContents} bind={editor === 'bind'} existing={editor === 'edit' ? project : undefined}
      catalog={catalog} cancel={() => { setTarget(undefined); setSeed(undefined); setEditor(undefined); }} templates={templates => setCatalog(previous => ({ ...previous, templates }))}
      done={next => {
        setCatalog(previous => ({ ...previous, projects: [next, ...previous.projects.filter(item => item.id !== next.id)] }));
        setTarget(undefined); setSeed(undefined); activate(next.id); refresh();
      }} /> : <div className="ps-body">
      {error && <div role="alert" className="error-strip">{error}<button onClick={() => setError('')}>关闭</button></div>}
      {!loaded ? <div className="ps-empty">{!error ? '正在打开项目…' : <button className="secondary" onClick={close}>返回笔记</button>}</div> : !project ?
        <ProjectStart create={() => setEditor('new')} bind={() => setEditor('bind')} repository={fromRepo} busy={busy} /> :
        <div className="ps-scroller" key={project.id}>
          <div className="ps-wrap">
            <div className="ps-line"><small>{library.name}{project.folder && ' / ' + project.folder}</small>
              <button className="ps-action" onClick={() => setEditor('edit')} disabled={busy}><Settings2 />项目设置</button></div>
            <h1>{project.name}</h1>
            {project.goal && <p className="ps-goal">{project.goal}</p>}
            <div className="ps-actions">
              <button className="primary" onClick={() => open(project.home)}><BookOpen />打开主页</button>
              <button className="secondary" onClick={() => askQuestion()}><Sparkles />项目问答</button>
            </div>
            <nav className="ps-tabs" aria-label="项目内容">{tabs.map(item => <button key={item} aria-pressed={tab === item}
              onClick={() => { setTab(item); if (item === '维护' && !busy && !token) check(); }}>{item}
              {item === '维护' && changes(project) > 0 && <small>{changes(project)}</small>}</button>)}</nav>
            {tab === '概览' && <>
              {project.repos.length > 0 && <section>
                <h2>关联仓库</h2>
                {project.repos.map(repo => <details key={repo.id} className="ps-repository">
                  <summary><FolderGit2 />{repo.name}<small>{repo.stack.join(' · ')}{repo.partial && ' · 部分扫描'}</small></summary>
                  {repo.entries.length ? <><small>源码与配置 · 点击在本机定位</small>
                    <SourceTree files={repo.entries} reveal={file => void run(async () => {
                      await call('projectReveal', { id: project.id, repo: repo.id, file });
                    })} /></> : <small>暂未检测到源码入口</small>}
                  {repo.commands.length > 0 && <><small>可用命令 · 未执行</small><pre>{repo.commands.join('\n')}</pre></>}
                </details>)}
              </section>}
              <section>
                <div className="ps-line"><h2>项目资料</h2><button className="ps-action" onClick={() => setTab('资料')}>查看全部 {pages.length}<ChevronRight /></button></div>
                {visible.length ? fileList : <p>目前仅有项目主页，可在项目设置中补充专题。</p>}
              </section>
            </>}
            {tab === '资料' && <section>
              <label className="ps-query"><Search /><input placeholder="搜索项目内的标题和正文" maxLength={160} value={term} onChange={e => { setTerm(e.target.value); setMore(60); }} /></label>
              {fileList}
            </section>}
            {tab === '维护' && <section>
              <div className="ps-line"><div><strong>{modes[project.mode]}</strong>
                <small>{status ? '上次检查 ' + new Date(status.checked).toLocaleString('zh-CN', { hour12: false }) : '尚未检查'}</small></div>
                <button className="secondary" disabled={busy} onClick={check}><RefreshCw />{busy ? '正在检查…' : '立即检查'}</button></div>
              {project.report && <button className="ps-action" onClick={() => open(project.report)}>查看仓库索引<ChevronRight /></button>}
              {status && <>
                {status.warnings.map((warning, i) => <p className="dialog-error" key={i}>{warning}</p>)}
                {status.partial && <p>本次只检查了部分文件，未扫描的内容仍需核对。</p>}
                {!changes(project) && <p>已检查的范围内没有发现变更或失效链接。</p>}
                {status.issues.map(({ path, reason }, i) => <button key={i} className="ps-issue" disabled={!pages.some(item => item.path === path)}
                  onClick={() => open(path)}>{path}<small>{reason}</small></button>)}
                {status.total > 0 && <>
                  <h2>仓库有 {status.total} 个文件变化</h2>
                  <p>根据文件大小和时间记录识别。先核对受影响的资料，再确认已处理。</p>
                  {!!status.impacts?.length && <div className="ps-impacts">
                    <strong>提到变更文件的笔记 · {status.impacts.length}</strong>
                    <small>按路径匹配，每篇列举最多 3 处。请核实内容是否需要更新。</small>
                    {status.impacts.map(item => <button key={item.path} className="ps-issue" onClick={() => open(item.path)}>
                      {relative(item.path, project.folder)}
                      <small>{item.sources.map(ref => project.repos.find(repo => repo.id === ref.id)?.name + '/' + ref.file).join(' · ')}</small>
                    </button>)}
                  </div>}
                  <button className="ps-action" onClick={() => askQuestion(status.impacts?.slice(0, 8).map(item => item.path),
                    '请结合最近一次检查的变化，定位可能过时的笔记，列出依据和需核实之处，先给出修改建议。')}>
                    <Sparkles />分析影响
                  </button>
                  <ProjectChanges key={token || status.checked} project={project} token={token} call={call} busy={busy}
                    run={run} review={() => setConfirm('review')} />
                </>}
              </>}
              <div className="ps-unlink"><button className="ps-action" disabled={busy} onClick={() => setConfirm('unlink')}><Unlink />解除关联</button></div>
            </section>}
          </div>
        </div>}
    </div>}
    {confirm && <Dialog title={confirm === 'unlink' ? '解除项目关联' : '确认已核对'} icon={confirm === 'unlink' ? Unlink : RefreshCw}
      busy={busy} onClose={() => setConfirm(undefined)}>
      <div className="dialog-content">{confirm === 'unlink' ? '清除该项目在本库的关联和检查记录，保留所有笔记、仓库和 AGENTS.md。' :
        '以这次检查的全部仓库文件为新基准。失效链接仍会保留，笔记内容不会改变。'}</div>
      <DialogActions confirm="确认" busy={busy} onClose={() => setConfirm(undefined)} onConfirm={() => void run(async () => {
        setConfirm(undefined);
        if (confirm === 'unlink') {
          await call('projectForget', { id: project.id, version: project.version });
          setCatalog(previous => ({ ...previous, projects: previous.projects.filter(item => item.id !== project.id) })); activate('');
        } else { update(await call<Project>('projectReview', { token })); setSnapshot(undefined); }
      })} />
    </Dialog>}
    {ask && project?.id === ask.id && <ProjectQuestion project={project} projects={projects} tree={tree}
      initial={ask} close={() => setAsk(undefined)} />}
  </main>;
}
