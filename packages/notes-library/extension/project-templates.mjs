import { posix } from 'node:path';
import { NotesError } from './notes-store.mjs';

const MAX_PAGES = 30;
const markdown = /\.(?:md|markdown)$/i;
const key = file => file.normalize('NFC').toLowerCase();
const prefix = folder => folder ? folder + '/' : '';

// These are starting points for the editable plan, never required library paths.
export function builtinTemplates() {
  return [
    { id: 'light', name: '轻量项目', paths: ['目标与范围.md', '决策记录.md'] },
    { id: 'development', name: '软件研发', paths: ['目标与范围.md', '工程/代码导航.md', '工程/架构与边界.md', '工程/验证与交付.md', '决策记录.md'] },
    { id: 'blank', name: '仅建主页', paths: [] },
  ];
}

const interfaces = /(?:^|\/)(?:api|routes?|controllers?|graphql|openapi|swagger|proto)(?:[./_-]|$)|\.(?:proto|graphql)$/i;
const screens = /(?:^|\/)(?:pages?|views?|components?|screens?)(?:\/|$)|\.(?:svelte|vue|tsx|jsx)$/i;
const delivery = /(?:^|\/)(?:Dockerfile|compose\.ya?ml|\.github\/workflows\/|\.gitlab-ci\.yml|Jenkinsfile|deploy\/|helm\/)/i;
const entrypoints = /(?:^|\/)(?:main|index|app|server|cli|extension|__main__)\.[^.]+$/i;

export function suggestPaths(repos = []) {
  const files = repos.flatMap(repo => repo.entries ?? []);
  const stack = new Set(repos.flatMap(repo => repo.stack ?? []));
  if (repos.length <= 1 && !stack.size && !repos[0]?.commands?.length
    && files.every(file => /\.(?:md|markdown|rst)$/i.test(file))) return builtinTemplates()[0].paths;
  const paths = ['目标与范围.md', '工程/代码导航.md'];
  if (repos.length > 1) paths.push('工程/仓库协作.md');
  if (files.some(file => screens.test(file)) || ['React', 'Angular', 'Vue', 'Svelte', 'Next.js', 'Electron'].some(s => stack.has(s))) {
    paths.push('设计/界面与交互.md');
  }
  if (files.some(file => interfaces.test(file))) paths.push('工程/接口与契约.md');
  paths.push('工程/验证与交付.md');
  if (stack.has('Docker') || files.some(file => delivery.test(file))) paths.push('工程/部署与恢复.md');
  return paths;
}

function checkPath(file, directory = false) {
  if (directory && file === '') return;
  if (typeof file !== 'string' || !file || file.length > 1200 || /[<>:"\\|?*\x00-\x1f]/.test(file)
    || (!directory && !markdown.test(file))) throw new NotesError('请填写库内相对路径，笔记使用 .md 或 .markdown 扩展名。');
  const parts = file.split('/');
  if (parts.length > 24 || parts.some(part => !part || part.length > 160 || part.trim() !== part
    || part.startsWith('.') || part.endsWith('.') || /^node_modules$/i.test(part)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new NotesError('请检查目录层级、隐藏目录、空格或保留名称。');
  }
}

function checkLayout(files) {
  const keys = new Set(files.map(key));
  for (const file of keys) {
    for (let parent = posix.dirname(file); parent !== '.'; parent = posix.dirname(parent)) {
      if (keys.has(parent)) throw new NotesError('同一路径不能既是笔记又是目录。');
    }
  }
}

export function normalizePaths(paths) {
  if (!Array.isArray(paths)) throw new NotesError('请提供专题路径列表。');
  const unique = new Map();
  for (const file of paths) {
    checkPath(file);
    if (!unique.has(key(file))) unique.set(key(file), file);
    if (unique.size > MAX_PAGES) throw new NotesError('每份模板最多包含 30 篇笔记，请精简或拆分模板。');
  }
  const files = [...unique.values()];
  checkLayout(files);
  return files;
}

// Read only entry metadata. Keep the selection order, including on large trees.
export function extractPaths(entries, folder = '', home = '', limit = MAX_PAGES) {
  checkPath(folder, true);
  if (home !== '') checkPath(home);
  const base = prefix(folder);
  const files = new Map();
  for (const { path, kind } of entries) {
    if (files.size >= Math.min(MAX_PAGES, limit)) break;
    if (kind !== 'markdown' || !path.startsWith(base) || key(path) === key(home)) continue;
    const relative = path.slice(base.length);
    try { checkPath(relative); } catch { continue; }
    if (!files.has(key(relative))) files.set(key(relative), relative);
  }
  return normalizePaths([...files.values()]);
}

const plain = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const label = text => plain(text).replace(/[\\`*_<>[\]~#|!]/g, '\\$&');
const code = value => {
  const text = plain(value);
  const fence = '`'.repeat(1 + Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length)));
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return fence + pad + text + pad + fence;
};
const titleOf = file => posix.basename(file).replace(markdown, '');

function link(from, to, title) {
  const relative = posix.relative(posix.dirname(from), to);
  const href = relative.replace(/[%#&\s()[\]`]/g, char => char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char));
  if (href.length > 1200) throw new NotesError('笔记间的相对链接过长，请缩短文件名或减少层级。');
  return '[' + label(title) + '](' + href + ')';
}

function repoSummary(repo) {
  const stack = (repo.stack ?? []).map(code).join('、');
  return code(repo.name) + (stack ? ' · ' + stack : '') + (repo.partial ? '（仅扫描部分文件）' : '');
}

function sources(repos, pattern) {
  return repos.flatMap(repo => {
    const files = (repo.entries ?? []).filter(file => !pattern || pattern.test(file)).slice(0, 8);
    return files.length ? ['### ' + code(repo.name) + '\n\n' + files.map(file => '- ' + code(file)).join('\n')] : [];
  });
}

function topic(file, goal, repos) {
  const title = titleOf(file);
  if (/验证|测试|验收/.test(title)) {
    const steps = repos.flatMap(repo => (repo.commands ?? []).map(command => '- ' + code(repo.name) + ' · ' + code(command)));
    return [
      steps.length ? '## 检测到的命令（未运行）\n\n' + steps.join('\n') : '尚未确认验证命令。先选一个可以独立复现的使用场景。',
      '## 验收依据',
      '在对应仓库核对脚本和前置条件后再执行。记录实际输入、预期结果、观察到的结果与适用版本，标明没有验证的部分。',
    ];
  }
  if (/目标|范围|需求/.test(title)) {
    return [goal || '待明确首个交付目标。', '## 首次交付', '谁会最先使用？哪一项结果能说明问题已经解决？哪些内容可以推迟到下一次交付？'];
  }
  if (/决策|取舍/.test(title)) return ['从一个影响交付的选择开始。有哪些备选方案？哪条证据改变了判断？', '## 确认后记录', '写下结论、适用范围和复查时机，附上对应讨论或代码变更的链接。'];
  let pattern;
  let question;
  if (/接口|契约/.test(title)) {
    pattern = interfaces;
    question = '从一个实际调用开始，核对调用方、输入、返回值、授权边界和失败时的处理。';
  } else if (/界面|交互/.test(title)) {
    pattern = screens;
    question = '选一条用户路径，记录入口、完成条件、空状态、失败恢复以及可复现的验收步骤。';
  } else if (/部署|恢复|运维/.test(title)) {
    pattern = delivery;
    question = '核对构建产物、目标环境、发布条件和回滚入口。配置值与凭据保留在受控环境中。';
  } else if (/仓库协作/.test(title)) {
    return [repos.length && '涉及 ' + repos.map(repo => code(repo.name)).join('、') + '。',
      '## 需要同步的改动', '从一个跨仓库改动开始，核对接口由谁提供、有哪些调用方、能否分开发布，以及如何联合验证。'];
  } else if (/架构/.test(title)) {
    pattern = entrypoints;
    question = '沿一条实际调用记录模块职责、接口边界和数据归属。哪些组件需要同时升级？';
  } else if (/代码导航/.test(title)) {
    question = '从一次真实操作定位入口、主要实现与验证文件，标注它们各自负责的行为。';
  } else {
    return ['## 待核对', '关于「' + label(title) + '」，哪些信息需要长期保留？记录关键结论、对应来源和适用条件。'];
  }
  const entries = sources(repos, pattern);
  return [entries.length && '## 相关文件\n\n' + entries.join('\n\n'), '## 下一步核对', question];
}

function document(parts) {
  return parts.filter(Boolean).join('\n\n') + '\n';
}

// Generate a deterministic proposal only. File selection, revisions, merges
// and approval belong to the caller. No timestamp churn on a second preview.
export function generatePages({ name, folder = '', home, goal, paths = [], report = '' }, repos = []) {
  checkPath(folder, true);
  checkPath(home);
  const base = prefix(folder);
  if (!home.startsWith(base)) throw new NotesError('项目主页应位于选定的项目目录中。');
  if (!plain(name)) throw new NotesError('请填写项目名称。');
  const files = normalizePaths(paths).map(file => base + file).filter(file => key(file) !== key(home));
  files.forEach(file => checkPath(file));
  if (report !== '') {
    checkPath(report);
    if (!report.startsWith(base)) throw new NotesError('仓库索引应位于项目目录中。');
    if ([home, ...files].some(file => key(file) === key(report))) throw new NotesError('请给自动索引选择独立的文件名。');
  }
  checkLayout(report ? [home, ...files, report] : [home, ...files]);
  const navigation = files.map(file => '- ' + link(home, file, file.slice(base.length).replace(markdown, '').replaceAll('/', ' / ')));
  if (report) navigation.push('- ' + link(home, report, '仓库索引'));
  const intro = label(goal);
  const text = document([
    '# ' + label(name),
    intro || '项目目标待确认。',
    navigation.length && '## 按主题查阅\n\n' + navigation.join('\n'),
    repos.length && '## 关联仓库\n\n' + repos.map(repo => '- ' + repoSummary(repo)).join('\n'),
    '## 下一步',
    repos.length ? '从一次实际操作核对实现入口与验收结果。以上信息来自本地文件扫描，尚未运行仓库命令。'
      : '明确首个可交付结果和验收方式，确认后在相关笔记中记录依据。',
  ]);
  return [{ path: home, text }, ...files.map(file => ({
    path: file,
    text: document(['# ' + label(titleOf(file)), link(file, home, name), ...topic(file, intro, repos)]),
  }))];
}
