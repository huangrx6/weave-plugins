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

const interfaces = /(?:^|\/)(?:api|routes?|controllers?|graphql|openapi|swagger|proto)(?:[./_-]|$)|Controller\.(?:java|kt|cs)$|\.(?:proto|graphql)$/i;
const screens = /(?:^|\/)(?:pages?|views?|components?|screens?)(?:\/|$)|\.(?:svelte|vue|tsx|jsx)$/i;
const delivery = /(?:^|\/)(?:Dockerfile|compose\.ya?ml|\.github\/workflows\/|\.gitlab-ci\.yml|Jenkinsfile|deploy\/|helm\/)/i;
const entrypoints = /(?:^|\/)(?:main|index|app|server|cli|extension|__main__|[^/]+Application)\.[^.]+$/i;
const storage = /(?:^|\/)(?:migrations?|liquibase|flyway)\/|\.(?:sql|prisma)$/i;
const checks = /(?:^|\/)(?:tests?|spec)\/|\.(?:test|spec)\.|(?:^|\/)test_.*\.py$|_test\.go$/i;
const configuration = /(?:^|\/)(?:README\.md|package\.json|pom\.xml|go\.mod|Cargo\.toml|pyproject\.toml|Makefile|build\.gradle(?:\.kts)?|tsconfig\.json)$/i;

// The 24 shortcuts shown by the repository browser may all be build files.
// Reuse the bounded inventory for recommendations without reading more files.
function inventory(repo) {
  return repo.files ? Object.keys(repo.files) : [...(repo.entries ?? [])];
}

function byDepth(repo) {
  const levels = [];
  for (const file of inventory(repo).sort()) {
    const depth = file.split('/').length;
    (levels[depth] ??= []).push(file);
  }
  return levels.flat();
}

export function suggestPaths(repos = []) {
  const files = repos.flatMap(inventory);
  const stack = new Set(repos.flatMap(repo => repo.stack ?? []));
  if (repos.length <= 1 && !stack.size && !repos[0]?.commands?.length
    && files.every(file => /\.(?:md|markdown|rst)$/i.test(file))) return builtinTemplates()[0].paths;
  const paths = ['目标与范围.md', '工程/代码导航.md', '工程/架构与边界.md'];
  if (repos.length > 1) paths.push('工程/仓库协作.md');
  if (files.some(file => screens.test(file)) || ['React', 'Angular', 'Vue', 'Svelte', 'Next.js', 'Electron'].some(s => stack.has(s))) {
    paths.push('设计/界面与交互.md');
  }
  if (files.some(file => interfaces.test(file))) paths.push('工程/接口与契约.md');
  if (files.some(file => storage.test(file))) paths.push('工程/数据与迁移.md');
  paths.push('工程/验证与交付.md');
  if (stack.has('Docker') || files.some(file => delivery.test(file))) paths.push('工程/部署与恢复.md');
  paths.push('决策记录.md');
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

function sources(repos, pattern, limit = 5) {
  return repos.flatMap(repo => {
    const files = repo.paths.filter(file => pattern.test(file)).slice(0, limit);
    const prefix = repos.length > 1 ? repo.name + '/' : '';
    return files.map(file => '- ' + code(prefix + file));
  });
}

function fileSection(repos, title, pattern, limit) {
  const files = sources(repos, pattern, limit);
  return files.length && '## ' + title + '\n\n' + files.join('\n');
}

function topic(file, goal, repos) {
  const title = titleOf(file);
  if (/验证|测试|验收/.test(title)) {
    const steps = repos.flatMap(repo => (repo.commands ?? []).map(command => '- ' + code(repo.name) + ' · ' + code(command)));
    return [
      steps.length ? '## 检测到的命令（未运行）\n\n' + steps.join('\n') : '尚未确认验证命令。先选一个可以独立复现的使用场景。',
      fileSection(repos, '测试文件', checks),
      '## 验收与回归',
      '1. 核对命令用途、工作目录、环境和依赖，区分启动服务、构建与自动化测试。\n2. 用同一输入复现变更前的行为，再核对预期结果、实际结果和异常分支。\n3. 记录版本、复验步骤及未覆盖的场景。修复缺陷后补上回归用例。',
      '## 性能优化',
      '注明负载、样本量和测量方式。在相同环境比较优化前后的耗时或资源用量，记录收益和代价。未实测时保留为待验证项。',
    ];
  }
  if (/目标|范围|需求/.test(title)) {
    return [goal || '待明确首个交付目标。', '## 交付范围', '明确使用者、触发场景、需要完成的操作，以及本次明确不支持的情况。',
      '## 验收条件', '用可复现的输入、操作和可观察的结果描述完成条件。需求调整时同步修订边界、示例和相关验收用例。'];
  }
  if (/决策|取舍/.test(title)) return ['记录会影响后续开发或交付的决定。每项用日期和决策标题单独成节。',
    '## 记录要点', '- 背景与约束，包括促成调整的需求或实测数据。\n- 采用的方案、放弃的选项、代价和适用边界。\n- 实现与验证依据、受影响的专题和复查条件。',
    '## 变更与替代', '决定被替代时保留当时的依据，标明失效范围，并在新旧记录间互相链接。'];
  if (/代码导航/.test(title)) {
    return [
      fileSection(repos, '应用与命令入口', entrypoints) ||
        fileSection(repos, '源码文件示例', /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|swift|kt|java|rb|php|dart|cs|c|cpp)$/i, 3),
      fileSection(repos, '构建配置与说明', configuration),
      fileSection(repos, '测试入口', checks, 3),
      '## 按功能定位', '按用户操作串起入口、主要实现和测试文件，注明各自的职责。移动模块时同步修正本页及引用这些路径的专题。',
    ];
  }
  let pattern;
  let question;
  let update;
  if (/接口|契约/.test(title)) {
    pattern = interfaces;
    question = '按调用方和提供方记录请求与响应示例、必填字段、权限、错误码及重试条件。';
    update = '字段增删或语义变化时，注明兼容范围、调用方升级顺序和契约测试。废弃旧接口时链接替代入口。';
  } else if (/数据|迁移/.test(title)) {
    pattern = storage;
    question = '核对读写入口、核心实体、字段约束、默认值和数据归属。以实际生效的定义为准。';
    update = '记录迁移前置条件、执行顺序、存量数据兼容方式与校验方法。注明可回退的边界和恢复步骤。';
  } else if (/界面|交互/.test(title)) {
    pattern = screens;
    question = '按入口、用户操作和可见结果记录一条完整路径，覆盖空状态、加载、失败重试和取消。';
    update = '入口或交互调整后同步更新操作指引、截图和验收用例。复查窄屏、键盘焦点及返回后能否保留输入。';
  } else if (/部署|恢复|运维/.test(title)) {
    pattern = delivery;
    question = '核对构建产物、目标环境、配置项名称、发布顺序和健康检查。配置值与凭据保留在受控环境中。';
    update = '发布方式变化后复查失败判据、回滚入口、数据兼容和恢复后的验收步骤，注明哪些步骤实际演练过。';
  } else if (/仓库协作/.test(title)) {
    return [repos.length && '涉及 ' + repos.map(repo => code(repo.name)).join('、') + '。',
      '## 需要同步的改动', '从一个跨仓库改动开始，核对接口由谁提供、有哪些调用方、能否分开发布，以及如何联合验证。'];
  } else if (/架构/.test(title)) {
    pattern = entrypoints;
    question = '沿一条实际调用记录模块职责、依赖方向、接口边界和数据归属。标注哪些组件可以独立替换或发布。';
    update = '重构或引入新依赖时，记录调整原因、受影响的调用方和迁移顺序，链接相关决策和回归测试。';
  } else {
    return ['## 待核对', '关于「' + label(title) + '」，哪些信息需要长期保留？记录关键结论、对应来源和适用条件。'];
  }
  return [fileSection(repos, '相关文件', pattern), '## 核对要点', question, '## 变更时同步', update];
}

function document(parts) {
  return parts.filter(Boolean).join('\n\n') + '\n';
}

const guides = new Map([
  ['目标与范围', '使用场景、交付范围与验收条件'],
  ['代码导航', '应用入口、构建配置与测试位置'],
  ['架构与边界', '模块职责、依赖方向与数据归属'],
  ['仓库协作', '上下游关系与联合发布顺序'],
  ['界面与交互', '操作路径、异常状态与恢复方式'],
  ['接口与契约', '调用示例、兼容性与升级顺序'],
  ['数据与迁移', '字段约束、存量数据与迁移验证'],
  ['验证与交付', '回归步骤、实测结果与性能对比'],
  ['部署与恢复', '发布条件、健康检查与回滚'],
  ['决策记录', '方案取舍、依据与复查条件'],
]);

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
  const navigation = files.map(file => {
    const title = file.slice(base.length).replace(markdown, '').replaceAll('/', ' / ');
    const guide = guides.get(titleOf(file));
    return '- ' + link(home, file, title) + (guide ? '　' + guide : '');
  });
  if (report) navigation.push('- ' + link(home, report, '仓库索引'));
  const intro = label(goal);
  const text = document([
    '# ' + label(name),
    intro || '项目目标待确认。',
    navigation.length && '## 按主题查阅\n\n' + navigation.join('\n'),
    repos.length && '## 关联仓库\n\n' + repos.map(repo => '- ' + repoSummary(repo)).join('\n'),
    repos.length && '仓库信息来自本地文件扫描，尚未运行仓库命令。',
    '## 维护约定',
    '需求调整、功能增删、修复或优化后，按影响范围更新相关专题和验证方法。独立主题缺少文档时新增一篇，在本页补上链接，并从新文档链接回来。迁移或下线时修正旧引用。',
  ]);
  const evidence = repos.map(repo => ({ ...repo, paths: byDepth(repo) }));
  return [{ path: home, text }, ...files.map(file => ({
    path: file,
    text: document(['# ' + label(titleOf(file)), link(file, home, name), ...topic(file, intro, evidence)]),
  }))];
}
