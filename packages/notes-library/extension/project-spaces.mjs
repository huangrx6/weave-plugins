import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { NotesError } from './notes-store.mjs';
import { builtinTemplates, generatePages, normalizePaths, suggestPaths, extractPaths } from './project-templates.mjs';
import { inspectRepository, diffRepository, planAgents, writeAgents, revealSource } from './project-repositories.mjs';
import { auditPages, impactCollector } from './project-health.mjs';

const fail = message => { throw new NotesError(message); };
const join = (folder, file) => folder ? folder + '/' + file : file;
const key = file => file.normalize('NFC').toLowerCase();
const required = (text, max) => typeof text === 'string' && text.trim() && text.length <= max && !/[\x00-\x1f]/.test(text)
  ? text.trim() : fail('请检查名称或路径的长度和格式。');
const find = (list, id) => list.find(item => item.id === id) ?? fail('关联信息已失效，请刷新后重试。');
const publicRepo = ({ id, scan: { name, stack, commands, entries, partial } }) => ({ id, name, stack, commands, entries, partial });
const projectInfo = ({ id, name, goal, folder, home, mode, report, repos, version, status }) =>
  ({ id, name, goal, folder, home, mode, report, repos: repos.map(publicRepo), version, status });

const PAGE_SIZE = 80;
function changePage(files, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= files.length) fail('变更范围无效，请重新检查。');
  const end = offset + PAGE_SIZE;
  return { files: files.slice(offset, end), count: files.length, nextOffset: end < files.length ? end : null };
}

function changesFor(project, { checked, repo, offset }) {
  if (!project.status || project.status.checked !== checked) fail('检查结果已变化，请重新检查。');
  find(project.status.changes, repo);
  const { baseline, scan } = find(project.repos, repo);
  return changePage(diffRepository(baseline, scan), offset);
}

// This is a local, deterministic index, separate from human-maintained pages.
function repositoryIndex(project) {
  const code = value => '`' + value.replace(/[`\r\n]/g, ' ') + '`';
  return ['# 仓库索引', '', '由知识库按文件扫描结果维护。命令未经执行。手动改动此页后会暂停更新。', '',
    ...project.repos.flatMap(({ scan }) => [
      '## ' + code(scan.name), '', scan.stack.map(code).join(' · '), '',
      ...scan.entries.map(file => '- ' + code(file)), '',
      ...scan.commands.map(command => '- ' + code(command)), '',
      ...(scan.partial ? ['仅扫描到部分文件。', ''] : []),
    ])].join('\n');
}

async function ensureParents(store, library, file) {
  let parent = '';
  for (const name of file.split('/').slice(0, -1)) {
    const next = join(parent, name);
    const kind = await store.projectEntry(next, library);
    if (kind === 'file') fail('笔记上级路径已被文件占用。');
    if (!kind) await store.create({ library, parent, name, kind: 'folder' });
    parent = next;
  }
}

// Check before showing the preview, before creating any pages, and again at
// save time. A draft can appear even when the file revision is unchanged.
async function checkIndex(store, library, project) {
  const file = project.report;
  if (await store.readDraft({ path: file, library })) fail('索引有未保存草稿。');
  if (!project.reportRevision) {
    if (await store.projectEntry(file, library)) fail('索引位置已有内容，请另选路径。');
    return null;
  }
  const previous = await store.read(file, library);
  if (previous.revision !== project.reportRevision) fail('索引已被手动修改，请另选路径。');
  return previous;
}

async function saveIndex(store, library, project) {
  const file = project.report;
  const previous = await checkIndex(store, library, project);
  const text = repositoryIndex(project);
  if (previous?.text === text) return false;
  const saved = await store.save({ library, path: file, text, revision: project.reportRevision ?? null });
  if (saved.status !== 'saved') fail('仓库索引有其他修改，已暂停自动更新。');
  project.reportRevision = saved.note.revision;
  return true;
}

export function projectSpaces(store, directory, native, announce) {
  const choices = new Map(), previews = new Map(), reviews = new Map();
  let queue = Promise.resolve();
  const serial = operation => {
    const task = queue.then(operation);
    queue = task.catch(() => {});
    return task;
  };
  const current = library => {
    if (!library || store.state().library?.id !== library) fail('知识库已切换，请重新打开项目。');
    return path.join(directory, 'projects-' + library + '.json');
  };
  function remember(cache, value, max = 10) {
    if (cache.size >= max) cache.delete(cache.keys().next().value);
    const id = randomUUID();
    cache.set(id, { ...value, expires: Date.now() + 30 * 60_000 });
    return id;
  }
  const recall = (cache, id, library) => {
    const item = cache.get(id);
    if (!item || item.library !== library || item.expires < Date.now()) fail('选择或预览已过期，请重新选择。');
    return item;
  };
  async function load(library) {
    const file = current(library);
    try {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      if (data.schema !== 1 || !Array.isArray(data.projects) || !Array.isArray(data.templates)) fail('项目配置版本不受支持。');
      return data;
    } catch (error) {
      if (error.code === 'ENOENT') return { schema: 1, projects: [], templates: [] };
      fail('项目配置无法读取，已保留原文件。');
    }
  }
  async function persist(library, data) {
    const file = current(library);
    const temp = file + '.' + randomUUID();
    await fs.mkdir(directory, { recursive: true });
    try {
      await fs.writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
      current(library);
      await fs.rename(temp, file);
    } finally { await fs.rm(temp, { force: true }); }
  }
  function selectedRepos(library, old, ids) {
    if (!Array.isArray(ids) || ids.length > 12) fail('一个项目最多关联 12 个仓库。');
    const repos = ids.map(id => old?.repos.find(repo => repo.id === id) ?? recall(choices, id, library).repo);
    if (new Set(repos.map(repo => repo.root)).size !== repos.length) fail('同一个仓库只需关联一次。');
    return repos;
  }
  function existing(data, params) {
    if (!params.id) return;
    const project = find(data.projects, params.id);
    if (project.version !== params.version) fail('项目已在其他窗口更新，请刷新后再试。');
    return project;
  }
  function available(data, project) {
    if (data.projects.some(other => other.id !== project.id && key(other.folder) === key(project.folder))) {
      fail('这个目录已关联项目，请打开该项目修改关联。');
    }
  }
  async function preview(data, params) {
    const { library, mode = 'remind', folder = '', paths = [], agents = [] } = params;
    const old = existing(data, params);
    const repos = selectedRepos(library, old, params.repos);
    if (!['manual', 'remind', 'auto'].includes(mode) || !Array.isArray(agents)) fail('请选择维护方式。');
    if (typeof folder !== 'string' || typeof params.goal !== 'string' || params.goal.length > 800) fail('请检查项目目录和目标。');
    const project = {
      id: old?.id ?? randomUUID(), name: required(params.name, 100), goal: params.goal.trim(), folder,
      home: join(folder, required(params.home, 1200)), mode, version: randomUUID(),
      report: mode === 'auto' ? join(folder, required(params.report, 1200)) : '',
      repos: await Promise.all(repos.map(async repo => ({
        id: repo.id, root: repo.root, scan: await inspectRepository(repo.root),
        baseline: repo.baseline ?? repo.scan,
      }))),
    };
    const pages = generatePages({ ...project, paths }, project.repos.map(repo => repo.scan));
    // Pausing maintenance keeps the *last generated* revision, never the
    // current file contents. Only a later explicit auto preview can resume it.
    if (mode !== 'auto' && old?.folder === folder && old.report) project.report = old.report;
    if (old?.report === project.report && old.reportRevision) project.reportRevision = old.reportRevision;
    available(data, project);
    const rows = [], writes = [], plans = [], kept = [];
    for (const { path: file, text } of pages) {
      const kind = await store.projectEntry(file, library);
      if (kind === 'folder') fail('笔记位置已被文件夹占用。');
      if (file === project.home && params.bind && !kind) fail('请选择现有的项目主页。');
      if (!kind && await store.readDraft({ path: file, library })) fail('存在同名草稿，请先处理。');
      if (!kind) writes.push({ path: file, text });
      else kept.push(file);
      rows.push({ kind: file === project.home ? 'home' : 'topic', path: file, action: kind ? '保留原文' : '新建', text: kind ? '' : text });
    }
    if (mode === 'auto') {
      if (!repos.length) fail('自动维护仓库索引需要先关联仓库。');
      await checkIndex(store, library, project);
      rows.push({ kind: 'index', path: project.report, action: '自动维护', text: repositoryIndex(project) });
    }
    for (const repo of project.repos) {
      if (!agents.includes(repo.id)) continue;
      const plan = await planAgents(repo.root, project, repo.scan);
      const changed = plan.after !== plan.before;
      rows.push({ kind: 'agents', path: repo.scan.name + '/AGENTS.md', action: changed ? (plan.before === null ? '新建' : '仅更新托管段') : '保留原文',
        text: plan.preview, warning: plan.warning });
      if (changed) plans.push({ root: repo.root, plan });
    }
    return { token: remember(previews, { library, project, previous: old?.version, plans, writes, kept }, 4), rows };
  }
  async function apply(data, library, token, signal) {
    const { project, previous, plans, writes, kept } = recall(previews, token, library);
    previews.delete(token);
    if (previous) existing(data, { id: project.id, version: previous });
    available(data, project);
    if (plans.length && !await native().reviewProjects(plans.map(item => item.root))) fail('已取消，未写入任何文件。');
    signal?.throwIfAborted();
    current(library);
    for (const file of kept) {
      if (await store.projectEntry(file, library) !== 'file') fail('待关联的笔记已移动，请重新预览。');
    }
    for (const { path: file } of writes) {
      if (await store.projectEntry(file, library) || await store.readDraft({ path: file, library })) fail('文件或草稿已变化，请重新预览。');
    }
    for (const { root, plan } of plans) {
      const now = await planAgents(root, project, project.repos.find(repo => repo.root === root).scan);
      if (now.revision !== plan.revision) fail('AGENTS.md 已变化，请重新预览。');
    }
    if (project.mode === 'auto') await checkIndex(store, library, project);
    let written = 0;
    try {
      // Publish the homepage after its targets exist. Retry keeps existing pages.
      for (const { path: file, text } of [...writes].reverse()) {
        await ensureParents(store, library, file);
        if ((await store.save({ library, path: file, text, revision: null })).status !== 'saved') fail('新文件已存在，请重新预览。');
        written++;
      }
      if (project.mode === 'auto') {
        await ensureParents(store, library, project.report);
        if (await saveIndex(store, library, project)) written++;
      }
      for (const { root, plan } of plans) {
        current(library);
        await writeAgents(root, plan);
        written++;
      }
      data.projects = [project, ...data.projects.filter(other => other.id !== project.id)];
      await persist(library, data);
    } catch (error) {
      if (written) fail('已写入 ' + written + ' 个文件，后续操作中断。请检查后重新预览，已有笔记会保留。');
      throw error;
    } finally { announce(); }
    return projectInfo(project);
  }

  async function check(data, library, project, background = false) {
    const changes = [];
    const checked = Math.max(Date.now(), (project.status?.checked ?? 0) + 1);
    const status = { partial: false, checked, changes: [], total: 0, warnings: [] };
    for (const repo of project.repos) {
      const inventory = { id: repo.id, name: repo.scan.name, scan: repo.scan, files: [] };
      changes.push(inventory);
      try {
        const next = await inspectRepository(repo.root);
        const changed = diffRepository(repo.baseline, next);
        status.partial ||= next.partial || repo.baseline.partial;
        status.total += changed.length;
        inventory.scan = next;
        inventory.files = changed;
        if (changed.length) {
          status.changes.push({ id: repo.id, name: next.name, ...changePage(changed) });
        }
        repo.scan = next;
      } catch {
        status.partial = true;
        status.warnings.push(repo.scan.name + ' 不可用，请重新关联。');
      }
    }
    const { collect, impacts } = impactCollector(changes, project.report);
    const audit = await auditPages(store, library, project, await store.tree(library), collect);
    status.issues = audit.issues;
    status.partial ||= audit.partial;
    status.impacts = impacts;
    if (project.mode === 'auto' && !status.warnings.length) {
      try { if (await saveIndex(store, library, project)) announce(); }
      catch { status.warnings.push('自动索引已暂停。请核对草稿和文件改动，或更换索引路径。'); }
    }
    project.status = status;
    await persist(library, data);
    if (background) return;
    // Acknowledgement is limited to the exact snapshot shown, even if a
    // background scan runs while the user is reviewing the changes.
    const pending = new Map(status.changes.filter(change => change.nextOffset != null).map(change => [change.id, change.nextOffset]));
    const token = remember(reviews, { library, id: project.id, version: project.version, checked: status.checked, pending });
    return { project: projectInfo(project), token };
  }

  async function dispatch(context, method, params) {
    const { library, id } = params;
    const data = await load(library);
    switch (method) {
      case 'projectList':
        return { projects: data.projects.map(projectInfo), presets: builtinTemplates(), templates: data.templates };
      case 'projectImport': {
        if (typeof params.json !== 'string' || params.json.length > 100_000) fail('请粘贴完整的模板 JSON，最多 10 万字符。');
        const text = params.json.trim();
        const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(text);
        let result;
        try { result = JSON.parse(fenced?.[1] ?? text); }
        catch { fail('请粘贴完整的 JSON 对象，可保留代码围栏。'); }
        if (!Array.isArray(result?.paths) || result.paths.length > 30) fail('需要模板名称 name 和最多 30 条笔记路径 paths。');
        return { name: required(result.name, 60), paths: normalizePaths(result.paths) };
      }
      case 'projectTemplate': {
        if (id) {
          find(data.templates, id);
          data.templates = data.templates.filter(template => template.id !== id);
        } else {
          const name = required(params.name, 60);
          if (data.templates.some(item => item.name === name)) fail('已有同名模板。');
          data.templates.push({ id: randomUUID(), name, paths: normalizePaths(params.paths) });
        }
        await persist(library, data);
        return data.templates;
      }
      case 'projectExtract': {
        if (typeof params.folder !== 'string' || (params.folder && await store.projectEntry(params.folder, library) !== 'folder')) {
          fail('请选择已有目录。');
        }
        const tree = await store.tree(library);
        const source = data.projects.find(item => key(item.folder) === key(params.folder));
        const entries = source?.report ? tree.entries.filter(entry => key(entry.path) !== key(source.report)) : tree.entries;
        return extractPaths(entries, params.folder, source?.home ?? params.home);
      }
      case 'projectSuggest':
        return suggestPaths(selectedRepos(library, existing(data, params), params.repos).map(repo => repo.scan));
      case 'projectPreview': return preview(data, params);
      case 'projectApply': return apply(data, library, params.token, context.signal);
      case 'projectCheck': return check(data, library, find(data.projects, id));
      case 'projectChanges': {
        const item = recall(reviews, params.token, library);
        const project = existing(data, item);
        const page = changesFor(project, { ...params, checked: item.checked });
        // A retry can read a previous page, but cannot skip an unseen page.
        if (item.pending.get(params.repo) === params.offset) {
          if (page.nextOffset === null) item.pending.delete(params.repo);
          else item.pending.set(params.repo, page.nextOffset);
        }
        return page;
      }
      case 'projectReview': {
        const item = recall(reviews, params.token, library);
        const project = existing(data, item);
        if (project.status?.checked !== item.checked || project.status.warnings.length
          || project.repos.some(repo => repo.scan.partial)) fail('检查结果已变化或不完整，请重新检查。');
        if (item.pending.size) fail('还有未展示的变更，请先查看剩余文件。');
        for (const repo of project.repos) repo.baseline = repo.scan;
        project.status.impacts = [];
        reviews.delete(params.token);
        project.status.changes = [];
        project.status.total = 0;
        project.version = randomUUID();
        await persist(library, data);
        return projectInfo(project);
      }
      case 'projectForget': {
        const project = existing(data, params);
        if (!project) fail('请先选择项目。');
        data.projects = data.projects.filter(other => other.id !== project.id);
        await persist(library, data);
        return true;
      }
      case 'projectReveal': {
        const repo = find(find(data.projects, id).repos, params.repo);
        if (!repo.scan.entries.includes(params.file)) fail('请选择已识别的仓库文件。');
        await revealSource(repo.root, params.file, file => native().showItemInFolder(file));
        return true;
      }
      default: fail('没有这个项目操作。');
    }
  }

  let running = false, choosing = false;
  return {
    async invoke(context, method, params) {
      if (method !== 'projectChoose') return serial(() => dispatch(context, method, params));
      if (choosing) return null;
      choosing = true;
      try {
        const { library } = params;
        current(library);
        const root = await native().chooseDirectory('选择关联的项目目录', context.cwd || undefined);
        if (!root) return null;
        const repo = { root, scan: await inspectRepository(root) };
        current(library);
        repo.id = remember(choices, { library, repo }, 48);
        return publicRepo(repo);
      } finally { choosing = false; }
    },
    async catalog(id, page) {
      const library = store.state().library?.id;
      const { projects } = await load(library);
      if (page?.repo !== undefined) return changesFor(find(projects, id), page);
      if (id) return projectInfo(find(projects, id));
      return projects.map(({ id, name, home, folder }) => ({ id, name, home, folder }));
    },
    async moved(library, moves) {
      if (!moves.length) return;
      await serial(async () => {
        const data = await load(library);
        const map = file => {
          const move = moves.find(({ source }) => file === source || file.startsWith(source + '/'));
          return move ? move.destination + file.slice(move.source.length) : file;
        };
        let changed = false;
        for (const project of data.projects) {
          const folder = map(project.folder), home = map(project.home), report = map(project.report);
          if (folder === project.folder && home === project.home && report === project.report) continue;
          Object.assign(project, { folder, home, report, status: undefined, version: randomUUID() });
          if (report && folder && !report.startsWith(folder + '/')) project.mode = 'manual';
          changed = true;
        }
        if (changed) await persist(library, data);
      });
    },
    async tick() {
      const library = store.state().library?.id;
      if (!library || running) return;
      running = true;
      try {
        const { projects } = await load(library);
        for (const { id, mode, status } of projects) {
          if (mode === 'manual' || Date.now() - (status?.checked || 0) < 290_000) continue;
          await serial(async () => {
            const data = await load(library);
            const target = data.projects.find(item => item.id === id);
            if (target && target.mode !== 'manual') await check(data, library, target, true);
          });
        }
      } finally { running = false; }
    },
    clear() { choices.clear(); previews.clear(); reviews.clear(); },
  };
}
