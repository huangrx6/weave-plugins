import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, FolderOpen, Plus, Sparkles, X } from 'lucide-react';
import { askAboutProject, message, type Tree } from './bridge';
import { join, lines, markdown, modes, proposal, relative, type Call, type Catalog, type Preview, type Project, type Repository, type Template } from './projectTypes';

export type RepoStart = { repo: Repository; paths: string[] };

type Props = {
  seed?: RepoStart;
  useFolder: boolean; onContents: (files: string[]) => void;
  call: Call; tree: Tree; start: string; existing?: Project; catalog: Catalog; bind: boolean;
  cancel: () => void; done: (project: Project) => void; templates: (items: Template[]) => void;
};

function preferredHome(files: string[]) {
  return files.find(file => !file.includes('/') && /(?:主页|首页|索引|readme|index|home)\.(?:md|markdown)$/i.test(file))
    ?? files.find(file => !file.includes('/')) ?? files[0] ?? '主页.md';
}

export function ProjectSetup({ call, tree, start, seed, existing, catalog, cancel, done, templates, bind, useFolder, onContents }: Props) {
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
  useEffect(() => {
    onContents([location, home, ...lines(value).filter(file => !excluded.includes(join(location, file))).slice(0, 30),
      ...(mode === 'auto' ? [report] : [])]);
  }, [onContents, location, home, value, mode, report, excluded]);
  const view = useRef<HTMLDivElement>(null);
  const directory = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = directory.current;
    if (input && input !== document.activeElement) input.scrollLeft = input.scrollWidth;
  }, [location, preview]);
  const choices = [...catalog.presets, ...catalog.templates];
  const files = markdown(tree.entries, location);
  const enabled = bind && !existing ? files.includes(home) : true;
  const ids = { id: existing?.id, version: existing?.version };
  useEffect(() => { view.current?.scrollTo(0, 0); }, [preview]);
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
      const paths = lines(value).filter(file => !excluded.includes(join(location, file)));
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
      setCustom(result.name); editLines(result.paths.join('\n')); setNotice('已填入专题清单，可以继续编辑。');
    });
  }
  const folderList = <datalist id="project-folders">{tree.entries.filter(item => item.kind === 'folder').map(item =>
    <option key={item.path} value={item.path} />)}</datalist>;
  return <div className="ps-body ps-setup">
    <div className="ps-scroller" ref={view}>
      <div className="ps-wrap">
        <button className="ps-action" onClick={cancel} disabled={busy}><ArrowLeft />返回项目</button>
        <h1>{preview ? '确认改动' : existing ? '项目设置' : bind ? '关联已有目录' : '新建项目'}</h1>
        {preview ? <>
          <p>{excluded.length ? '重新预览会同步调整主页链接，确认后再写入。' : '已有笔记保留原文。展开查看内容，取消勾选可跳过专题。'}</p>
          {preview.rows.map((row, index) => <div key={row.path + index} className="ps-file">
            {index > 0 && row.action === '新建' && lines(value).some(file => join(location, file) === row.path)
              && <input type="checkbox" disabled={busy} aria-label={'纳入 ' + row.path} checked={!excluded.includes(row.path)}
                onChange={e => setExcluded(e.target.checked ? excluded.filter(path => path !== row.path) : [...excluded, row.path])} />}
            <details className="ps-preview" open={!!row.text && (index === 0 || row.path.endsWith('/AGENTS.md'))}>
              <summary><span>{row.path}</span><small>{row.action}</small></summary>
              {row.text ? <pre>{row.text}</pre> : <p>仅建立关联，不改动文件。</p>}
            </details>
          </div>)}
        </> : <fieldset disabled={busy}>
          {bind && <p>选择已有的主页。关联后，原目录和笔记保持不变。</p>}
          {existing && <p>更换位置会保留原目录和文件。</p>}
          <label>项目名称<input value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="给项目取个名称" /></label>
          <label>项目目标<textarea rows={2} maxLength={800} value={goal} onChange={e => setGoal(e.target.value)} placeholder="选填，简述项目要解决的问题" /></label>
          {folderList}
          <div className="ps-row"><span>本地仓库</span><div className="ps-repos">
            {repos.map((repo, index) => <div key={repo.id} className="ps-line">
              <div><strong>{repo.name}</strong><small>{repo.stack.join(' · ') || '未识别技术栈'}{repo.partial && ' · 部分扫描'}</small></div>
              <label className="ps-check"><input type="checkbox" checked={agents.includes(repo.id)}
                onChange={e => setAgents(e.target.checked ? [...agents, repo.id] : agents.filter(id => id !== repo.id))} />AGENTS.md</label>
              <button aria-label={'移除仓库 ' + repo.name} onClick={() => {
                const list = repos.filter((_, i) => i !== index);
                setAgents(agents.filter(id => id !== repo.id)); setRepos(list);
                if (template === 'auto') void run(() => suggest(list));
              }}><X /></button>
            </div>)}
            <button className="secondary" onClick={addRepo} disabled={repos.length >= 12}><Plus />{repos.length ? '再关联仓库' : '选择仓库'}</button>
            {repos.length > 0 && <small>勾选后可预览 AGENTS.md，写入前会单独确认。</small>}
          </div></div>
          <h2>知识目录</h2>
          <label>库内目录
            <input ref={directory} title={location} onBlur={e => { e.target.scrollLeft = e.target.scrollWidth; }}
              list="project-folders" value={location} placeholder="留空使用知识库根目录" onChange={e => {
              const next = e.target.value; setAutomatic(false); setFolder(next);
              if (bind && !existing) {
                setHome(preferredHome(markdown(tree.entries, next)));
                if (name === folder.split('/').at(-1) || !name) setName(next.split('/').at(-1) || '');
              }
            }} />
          </label>
          <label>项目主页
            <input aria-label="主页（相对目录）" title={home} value={home} list="project-pages" onChange={e => setHome(e.target.value)} />
            <datalist id="project-pages">{files.map(path => <option key={path} value={path} />)}</datalist>
          </label>
          {!enabled && <small>请选择目录内已有的 Markdown 笔记作为主页。没有主页时，可用「新建项目」补建。</small>}
          <div className="ps-row">
            <label htmlFor="ps-template">专题模板</label>
            <div className="ps-line">
              <select id="ps-template" value={template} onChange={e => changeTemplate(e.target.value)}>
                <option value="auto">按仓库推荐</option>
                {choices.map(item => <option key={item.id} value={item.id}>{item.id === 'blank' && (bind || existing) ? '沿用原有目录' : item.name}</option>)}
                <option value="custom">自定义</option>
              </select>
              <button className="secondary" aria-expanded={editingPaths} onClick={() => setEditingPaths(!editingPaths)}>
                {editingPaths ? '收起清单' : '编辑清单'} · {lines(value).length}
              </button>
            </div>
          </div>
          {editingPaths && <label>专题清单
            <textarea className="ps-paths" value={value} rows={Math.max(3, Math.min(lines(value).length + 1, 8))}
              placeholder="每行一个 .md 相对路径，可包含子目录" onChange={e => editLines(e.target.value)} />
          </label>}
          <details className="ps-extra">
            <summary>提取、保存与分享模板</summary>
            <div className="ps-line"><input list="project-folders" aria-label="提取模板的目录" placeholder="留空提取根目录" value={source} onChange={e => setSource(e.target.value)} />
              <button className="secondary" onClick={() => void run(async () => {
                const pages = await call<string[]>('projectExtract', { folder: source, home: join(source, home) });
                if (!pages.length) throw new Error('没有可提取的其他 Markdown 笔记。');
                editLines(pages.join('\n')); setNotice('已提取路径，请检查专题清单。');
              })}><FolderOpen />提取结构</button></div>
            <small>仅取前 30 个 Markdown 路径，排除同名主页，不复制正文。</small>
            <div className="ps-line"><input value={custom} aria-label="模板名称" placeholder="模板名称" onChange={e => setCustom(e.target.value)} />
              <button className="secondary" disabled={!custom.trim()} onClick={() => void run(async () => {
                const list = await call<Template[]>('projectTemplate', { name: custom, paths: lines(value) });
                templates(list); setTemplate(list.at(-1)!.id); setCustom(''); setNotice('已保存到当前知识库。');
              })}>保存模板</button>
            </div>
            <div className="ps-actions">
              <button className="ps-action" onClick={() => askAboutProject(proposal(goal, repos), '设计项目模板')}><Sparkles />让 AI 设计</button>
              <button className="ps-action" onClick={() => void run(async () => {
                const text = JSON.stringify({ name: custom || choices.find(item => item.id === template)?.name || name || '项目模板', paths: lines(value) }, null, 2);
                await call('writeClipboard', { text }); setNotice('已复制模板 JSON。');
              })}>复制 JSON</button>
              {catalog.templates.some(item => item.id === template) && <button className="ps-action" onClick={() => void run(async () => {
                templates(await call('projectTemplate', { id: template })); setTemplate('custom'); setNotice('模板已移除，当前清单保留。');
              })}>删除此模板</button>}
            </div>
            <div className="ps-line"><textarea aria-label="模板 JSON" rows={2} placeholder="粘贴包含 name、paths 的模板 JSON" value={json} onChange={e => setJson(e.target.value)} />
              <button className="secondary" onClick={loadJson} disabled={!json}>导入清单</button></div>
            {notice && <small role="status">{notice}</small>}
          </details>
          <h2>知识维护</h2>
          <label>维护方式<select value={mode} onChange={e => setMode(e.target.value as Project['mode'])}>
            {Object.entries(modes).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select></label>
          {mode === 'auto' && <label>索引路径<input value={report} onChange={e => setReport(e.target.value)} /></label>}
          <small>{mode === 'manual' ? '点击「立即检查」时扫描。' : mode === 'auto' ?
            '知识库打开时约每 5 分钟更新索引，有手动修改或草稿时暂停。' : '知识库打开时约每 5 分钟检查一次，只提醒，不修改笔记。'}</small>
        </fieldset>}
        <footer className="ps-submit">
          {error && <span role="alert">{error}</span>}
          <button className="secondary" disabled={busy} onClick={preview ? () => { setPreview(undefined); setExcluded([]); setError(''); } : cancel}>{preview ? '返回调整' : '取消'}</button>
          {preview && excluded.length > 0 ? <button className="primary" onClick={propose} disabled={busy}>重新预览</button> :
            preview ? <button className="primary" disabled={busy} onClick={() => void run(async () => {
            try { done(await call<Project>('projectApply', { token: preview.token })); }
            catch (e) { setPreview(undefined); throw e; }
          })}><Check />{busy ? '正在处理…' : '确认应用'}</button> :
            <button className="primary" onClick={propose} disabled={busy || !name.trim() || !enabled || !home.trim()}>{busy ? '正在处理…' : '预览改动'}</button>}
        </footer>
      </div>
    </div>
  </div>;
}
