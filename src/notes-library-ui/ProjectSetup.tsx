import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Copy, FileCode2, FileInput, FolderGit2, FolderOpen, ListTree, MoreHorizontal, Plus, Save, Sparkles, Trash2, X } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import { MoreMenu, type MenuGroups } from './Menus';
import { IconButton } from './Toolbar';
import { ProjectPath } from './ProjectPath';
import { Choice } from '../shared/Choice';
import { ProjectOutline } from './ProjectStart';
import { ProjectPreview } from './ProjectPreview';
import { askAboutProject, message, type Tree } from './bridge';
import { join, lines, markdown, modes, proposal, relative, type Call, type Catalog, type Preview, type Project, type Repository, type Template } from './projectTypes';

export type RepoStart = { repo: Repository; paths: string[] };

type Props = {
  seed?: RepoStart;
  useFolder: boolean; library: string;
  call: Call; tree: Tree; start: string; existing?: Project; catalog: Catalog; bind: boolean;
  cancel: () => void; done: (project: Project) => void; templates: (items: Template[]) => void;
};

function preferredHome(files: string[]) {
  return files.find(file => !file.includes('/') && /(?:主页|首页|索引|readme|index|home)\.(?:md|markdown)$/i.test(file))
    ?? files.find(file => !file.includes('/')) ?? files[0] ?? '主页.md';
}

export function ProjectSetup({ call, tree, start, seed, existing, catalog, cancel, done, templates, bind, useFolder, library }: Props) {
  const initial = existing?.folder ?? start;
  const [name, setName] = useState(existing?.name ?? seed?.repo.name ?? (bind || useFolder ? initial.split('/').at(-1) : '') ?? '');
  const [goal, setGoal] = useState(existing?.goal ?? '');
  const [folder, setFolder] = useState(initial);
  const [automatic, setAutomatic] = useState(!bind && !existing && !useFolder);
  const location = automatic && name.trim() ? join(start, name.trim()) : folder;
  const [home, setHome] = useState(existing ? relative(existing.home, initial) : bind ? preferredHome(markdown(tree.entries, initial)) : '主页.md');
  const [repos, setRepos] = useState(existing?.repos ?? (seed ? [seed.repo] : []));
  const [agents, setAgents] = useState<string[]>([]);
  const [mode, setMode] = useState<Project['mode']>(existing?.mode ?? 'remind');
  const [report, setReport] = useState(existing?.report ? relative(existing.report, initial) : '仓库索引.md');
  const [template, setTemplate] = useState(bind || existing ? 'blank' : 'auto');
  const [value, setValue] = useState(bind || existing ? '' : (seed?.paths ?? catalog.presets[0].paths).join('\n'));
  const [editingPaths, setEditingPaths] = useState(false);
  const [custom, setCustom] = useState('');
  const [json, setJson] = useState('');
  const [source, setSource] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const topics = lines(value);
  const contents = [location, home, ...topics.slice(0, 30), ...(mode === 'auto' ? [report] : [])];
  const [tool, setTool] = useState('');
  const feedback = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (error) feedback.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  const folders = useMemo(() => ['', ...tree.entries.filter(item => item.kind === 'folder').map(item => item.path)], [tree]);
  const choices = [...catalog.presets, ...catalog.templates];
  const files = useMemo(() => markdown(tree.entries, location), [tree, location]);
  const enabled = bind && !existing ? files.includes(home) : true;
  const ids = { id: existing?.id, version: existing?.version };
  async function run(operation: () => Promise<void>) {
    setError(''); setNotice(''); setBusy(true);
    try { await operation(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  async function suggest(list: Repository[]) {
    const paths = await call<string[]>('projectSuggest', { ...ids, repos: list.map(repo => repo.id) });
    setValue(paths.join('\n'));
  }
  function changeTemplate(id: string) {
    setTemplate(id); setEditingPaths(id === 'custom');
    if (id === 'auto') void run(() => suggest(repos));
    else if (id !== 'custom') setValue(choices.find(item => item.id === id)?.paths.join('\n') || '');
  }
  function propose() {
    void run(async () => {
      const skipped = new Set(excluded.map(path => path.normalize('NFC').toLowerCase()));
      const paths = lines(value).filter(file => !skipped.has(join(location, file).normalize('NFC').toLowerCase()));
      setPreview(await call<Preview>('projectPreview', { ...ids, name, goal, folder: location, home, bind,
        mode, report, paths, agents, repos: repos.map(repo => repo.id) }));
      if (excluded.length) { editLines(paths.join('\n')); setExcluded([]); }
    });
  }
  function addRepo() {
    void run(async () => {
      const repo = await call<Repository | null>('projectChoose');
      if (!repo) return;
      const list = [...repos, repo];
      if (!name.trim()) setName(repo.name);
      if (template === 'auto') await suggest(list);
      setRepos(list);
    });
  }
  function editLines(text: string) { setEditingPaths(true); setTemplate('custom'); setValue(text); }
  function loadJson() {
    void run(async () => {
      const result = await call<Pick<Template, 'name' | 'paths'>>('projectImport', { json });
      setTool(''); setCustom(result.name); editLines(result.paths.join('\n')); setNotice('已填入专题清单，可以继续编辑。');
    });
  }
  function changeFolder(next: string) {
    setAutomatic(false); setFolder(next);
    if (bind && !existing) {
      setHome(preferredHome(markdown(tree.entries, next)));
      if (name === folder.split('/').at(-1) || !name) setName(next.split('/').at(-1) || '');
    }
  }
  const menu: MenuGroups = [
    [{ id: 'extract', label: '从目录提取', icon: FolderOpen }, { id: 'save', label: '保存为模板', icon: Save },
      { id: 'design', label: '让 AI 设计', icon: Sparkles }],
    [{ id: 'import', label: '导入 JSON', icon: FileInput }, { id: 'copy', label: '复制 JSON', icon: Copy }],
  ];
  if (catalog.templates.some(item => item.id === template)) menu.push([{ id: 'delete', label: '删除此模板', icon: Trash2, danger: true }]);
  function onMenu(action: string) {
    setError(''); setNotice('');
    if (action === 'design') askAboutProject(proposal(goal, repos), '设计项目模板');
    else if (action === 'copy') void run(async () => {
      const text = JSON.stringify({ name: custom || choices.find(item => item.id === template)?.name || name || '项目模板', paths: topics }, null, 2);
      await call('writeClipboard', { text }); setNotice('已复制模板 JSON。');
    });
    else setTool(action);
  }
  if (preview) return <ProjectPreview key={preview.token} rows={preview.rows} folder={location}
    busy={busy} error={error} excluded={excluded} onExclude={setExcluded} refresh={propose}
    back={() => { setPreview(undefined); setExcluded([]); setError(''); }}
    apply={() => void run(async () => {
      try { done(await call<Project>('projectApply', { token: preview.token })); }
      catch (e) { setPreview(undefined); throw e; }
    })} />;

  const options = [
    { value: 'auto', label: '按仓库推荐', detail: '根据技术栈、目录和配置匹配专题' },
    ...choices.map(item => ({ value: item.id, label: item.id === 'blank' && (bind || existing) ? '沿用原有目录' : item.name,
      detail: item.paths.length ? item.paths.length + ' 篇 · ' + item.paths.slice(0, 3).map(p => p.split('/').at(-1)?.replace(/\.md$/i, '')).join('、') : '不创建专题笔记' })),
    { value: 'custom', label: '自定义', detail: '自行编辑专题名称和路径' },
  ];
  const maintenance = [
    { value: 'manual', label: modes.manual, detail: '点击「立即检查」时扫描' },
    { value: 'remind', label: modes.remind, detail: '打开知识库时约每 5 分钟检查一次，仅提醒变更' },
    { value: 'auto', label: modes.auto, detail: '约每 5 分钟更新专用索引，有手动修改或草稿时暂停' },
  ];
  const portal = document.querySelector<HTMLElement>('.knowledge-app');
  return <>
    <aside className="ps-nav">
      <ProjectOutline contents={contents} library={library} rules={repos.filter(repo => agents.includes(repo.id)).map(repo => repo.name)} />
    </aside>
    <div className="ps-body ps-setup notes-content">
      <header className="notes-toolbar ps-submit">
        <FolderGit2 aria-hidden />
        <h1>{existing ? '项目设置' : bind ? '关联已有目录' : '新建项目'}</h1>
        <button className="ps-action" disabled={busy} onClick={cancel}>取消</button>
        <button className="primary" onClick={propose} disabled={busy || !name.trim() || !enabled || !home.trim() || (mode === 'auto' && (!repos.length || !report.trim()))}>
          {busy ? '正在处理…' : '预览改动'}<ArrowRight aria-hidden />
        </button>
      </header>
      <div className="ps-scroller note-reading">
        <div className="ps-wrap">
          <fieldset disabled={busy}>
            <div className="ps-title">
              <input name="name" autoComplete="off" aria-label="项目名称" value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="项目名称" />
              <textarea rows={1} name="goal" aria-label="项目目标" autoComplete="off" maxLength={800} value={goal} onChange={e => setGoal(e.target.value)} placeholder="添加项目目标或简短描述…" />
            </div>
            {bind && <p>选择已有的主页。关联后，原目录和笔记保持不变。</p>}
            {existing && <p>更换位置会保留原目录和文件。</p>}
            <div className="ps-repos">
              <div className="ps-line ps-section">
                <h2>本地仓库</h2>
                {!!repos.length && <button className="ps-action" onClick={addRepo} disabled={repos.length >= 12}><Plus aria-hidden />再关联仓库</button>}
              </div>
              {!repos.length && <button className="ps-choose-repo" onClick={addRepo} aria-label="选择仓库">
                <FolderGit2 aria-hidden /><span>选择仓库<small>从本地项目推荐专题和开发约定</small></span><Plus aria-hidden />
              </button>}
              {repos.map((repo, index) => <div key={repo.id} className="ps-repo">
                <FolderGit2 aria-hidden />
                <div className="ps-repo-info">
                  <div><strong>{repo.name}</strong>{repo.partial && <small>部分扫描</small>}</div>
                  <small>{repo.stack.join(' · ') || '未识别技术栈'}</small>
                </div>
                <label className="ps-rule" title="将项目入口与文档维护规则写入仓库，应用时单独确认">
                  AGENTS.md
                  <input type="checkbox" aria-label={'AGENTS.md · ' + repo.name} checked={agents.includes(repo.id)}
                    onChange={e => setAgents(e.target.checked ? [...agents, repo.id] : agents.filter(id => id !== repo.id))} />
                </label>
                <IconButton label={'移除仓库 ' + repo.name} onClick={() => {
                  const list = repos.filter((_, i) => i !== index);
                  setAgents(agents.filter(id => id !== repo.id)); setRepos(list);
                  if (template === 'auto') void run(() => suggest(list));
                }}><X aria-hidden /></IconButton>
              </div>)}
              {!!repos.length && <small><FileCode2 aria-hidden />AGENTS.md 包含项目入口和文档维护规则，写入前会单独确认。</small>}
            </div>
            <div className="ps-section"><h2>知识目录</h2></div>
            <div className="ps-pair">
              <ProjectPath label="库内目录" field="folder" paths={folders} value={location} change={changeFolder} />
              <ProjectPath label="项目主页" field="home" paths={files} value={home} change={setHome} />
            </div>
            {!enabled && <small role="alert">请选择目录内已有的 Markdown 笔记作为主页。没有主页时，可用「新建项目」补建。</small>}
            <div className="ps-template">
              <span>专题模板</span>
              <div className="ps-line">
                <Choice label="专题模板" options={options} value={template} onChange={changeTemplate} disabled={busy} portal={portal} />
                <button className="secondary" aria-expanded={editingPaths} onClick={() => setEditingPaths(!editingPaths)}>
                  <ListTree aria-hidden />{editingPaths ? '收起清单' : '编辑清单'}<span>{topics.length}</span>
                </button>
                <MoreMenu groups={menu} onSelect={onMenu}>
                  <IconButton label="更多模板操作" disabled={busy}><MoreHorizontal aria-hidden /></IconButton>
                </MoreMenu>
              </div>
            </div>
            {editingPaths && <label className="ps-topic-editor">专题清单
              <textarea className="ps-paths" name="topics" autoComplete="off" spellCheck={false} value={value} rows={Math.max(3, Math.min(topics.length + 1, 8))}
                placeholder="每行一个相对路径，例如 工程/接口.md…" onChange={e => editLines(e.target.value)} />
            </label>}
            {tool === 'extract' && <>
              <div className="ps-line">
                <ProjectPath label="提取模板的目录" field="source" value={source} paths={folders} change={setSource} />
                <button className="secondary" onClick={() => void run(async () => {
                  const pages = await call<string[]>('projectExtract', { folder: source, home: join(source, home) });
                  if (!pages.length) throw new Error('没有可提取的其他 Markdown 笔记。');
                  editLines(pages.join('\n')); setTool(''); setNotice('已提取路径，请检查专题清单。');
                })}>提取结构</button>
              </div>
              <small>仅取前 30 个 Markdown 路径，排除同名主页，不复制正文。</small>
            </>}
            {tool === 'save' && <div className="ps-line">
              <input value={custom} name="template" autoComplete="off" aria-label="模板名称" placeholder="模板名称…" onChange={e => setCustom(e.target.value)} />
              <button className="secondary" disabled={!custom.trim()} onClick={() => void run(async () => {
                const list = await call<Template[]>('projectTemplate', { name: custom, paths: topics });
                templates(list); setTemplate(list.at(-1)!.id); setTool(''); setCustom(''); setNotice('已保存到当前知识库。');
              })}>保存模板</button>
            </div>}
            {tool === 'import' && <div className="ps-line">
              <textarea aria-label="模板 JSON" name="json" autoComplete="off" spellCheck={false} rows={3} placeholder="粘贴包含 name、paths 的模板 JSON…" value={json} onChange={e => setJson(e.target.value)} />
              <button className="secondary" onClick={loadJson} disabled={!json}>导入清单</button>
            </div>}
            {['extract', 'save', 'import'].includes(tool) && <button className="ps-action ps-dismiss" onClick={() => setTool('')}>收起</button>}
            {notice && <small role="status">{notice}</small>}
            <div className="ps-section"><h2>知识维护</h2></div>
            <div className="ps-maintain">
              <Choice label="维护方式" options={maintenance} value={mode} onChange={next => setMode(next as Project['mode'])} disabled={busy} portal={portal} />
              <small aria-live="polite">{mode === 'auto' && !repos.length ? '请先选择本地仓库。' : maintenance.find(option => option.value === mode)?.detail + '。'}</small>
            </div>
            {mode === 'auto' && <label>索引路径<input name="report" autoComplete="off" spellCheck={false} value={report} onChange={e => setReport(e.target.value)} /></label>}
            {error && <span ref={feedback} role="alert">{error}</span>}
          </fieldset>
        </div>
      </div>
    </div>
    {tool === 'delete' && <Dialog icon={Trash2} title="删除此模板" danger busy={busy} onClose={() => setTool('')}>
      <div className="dialog-content">删除「{choices.find(item => item.id === template)?.name}」后，保留当前专题清单。</div>
      <DialogActions confirm="删除" busy={busy} onClose={() => setTool('')} onConfirm={() => void run(async () => {
        setTool(''); templates(await call('projectTemplate', { id: template })); setTemplate('custom'); setNotice('模板已移除，当前清单保留。');
      })} />
    </Dialog>}
  </>;
}
