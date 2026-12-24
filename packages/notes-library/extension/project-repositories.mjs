import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NotesError } from './notes-store.mjs';

// Inventory, never checkout or execute. Only small package manifests are read.
// File stamps stay in plugin storage so a source edit need not send code to an AI.
const MAX_VISITS = 12_000;
const MAX_FILES = 6_000;
const MAX_AGENTS = 512 * 1024;
const ignored = /^(?:node_modules|vendor|dist|build|out|target|release|coverage|generated|tmp|temp|__pycache__|venv|env|Pods|DerivedData|bin-debug|obj|bower_components|site-packages)$/i;
const sensitive = /(?:^|[._-])(?:secrets?|credentials?|tokens?|passwords?|passwd|private[-_]?key|auth|id_rsa|keystore|certificates?|env)(?:[._-]|$)|\.(?:key|crt|pfx|p12|pem|jks)$/i;
const unsafe = /[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const source = /\.(?:[cm]?[jt]sx?|jsx?|vue|svelte|astro|html?|css|scss|sass|less|pyi?|go|rs|swift|kt[s]?|java|scala|rb|php|dart|sh|ps1|lua|sql|proto|graphql|gql|xml|json[c5]?|toml|ya?ml|mdx?|markdown|rst|gradle|cs|csproj|sln|[ch](?:pp|xx|c)?|h[hm]|mm?|exs?|r|zig|tf|prisma|ipynb)$/i;
const manifests = /^(?:package\.json|go\.mod|Cargo\.toml|pyproject\.toml|requirements[^/]*\.txt|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|pubspec\.yaml|Package\.swift|CMakeLists\.txt|Makefile|Dockerfile|[^/]+\.csproj|tsconfig\.json)$/i;
const locks = /^(?:pnpm-lock\.yaml|yarn\.lock|package-lock\.json|bun\.lockb?|go\.sum|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock)$/;
const langs = new Map(Object.entries({
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', cjs: 'JavaScript', mjs: 'JavaScript',
  py: 'Python', go: 'Go', rs: 'Rust', swift: 'Swift', kt: 'Kotlin', java: 'Java',
  dart: 'Dart', php: 'PHP', rb: 'Ruby', cs: 'C#', cpp: 'C++', cc: 'C++', c: 'C',
  vue: 'Vue', svelte: 'Svelte',
}));
const hash = value => createHash('sha256').update(value).digest('hex');
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function permittedRoot(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) throw new NotesError('请先选择本地项目目录。');
  const root = path.resolve(value);
  const relative = path.relative(os.homedir(), root);
  if (root === path.parse(root).root || !relative || /^(?:\.pi|\.pi-studio|\.weave(?:-dev)?|\.ssh|\.gnupg|\.aws|\.config|\.codex)$/i.test(relative.split(path.sep)[0])) {
    throw new NotesError('请选择独立的项目目录。');
  }
  return root;
}

async function repository(value) {
  const root = permittedRoot(value);
  try {
    if ((await fs.lstat(root)).isDirectory()) return permittedRoot(await fs.realpath(root));
  } catch {}
  throw new NotesError('仓库目录不可用或指向符号链接，请重新选择。');
}

async function readSmall(file, budget) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > budget) throw new NotesError('仅可读取大小限制内的独立普通文件。');
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev || current.size !== info.size) {
      throw new NotesError('文件已经变化，请重新检查。');
    }
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new NotesError('文件正在写入，请稍后再试。');
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset)), info };
  } finally {
    await handle.close();
  }
}

function priority(relative) {
  const name = path.posix.basename(relative);
  if (manifests.test(name) || /^readme\.md$/i.test(relative)) return name === relative ? 0 : 1;
  if (/^(?:main|index|app|server|cli|extension|entry|__main__)\./i.test(name)) return 1;
  if (/^readme\.md$/i.test(name) || relative.startsWith('.github/workflows/') ||
    /(?:^|\/)(?:tests?|spec)\/|\.(?:test|spec)\./i.test(relative)) return 2;
  return locks.test(name) ? 4 : 3;
}

async function describe(root, paths, partial) {
  const stack = new Set(), commands = new Set();
  for (const file of paths) {
    const language = langs.get(path.posix.extname(file).slice(1));
    if (language) stack.add(language);
    const base = path.posix.basename(file);
    if (base === 'Dockerfile') stack.add('Docker');
    if (base === 'go.mod') stack.add('Go');
    if (base === 'Cargo.toml') stack.add('Rust');
    if (base === 'pom.xml') stack.add('Maven');
    if (base === 'Package.swift') stack.add('Swift');
    if (base === 'composer.json') stack.add('PHP');
    if (base === 'Gemfile') stack.add('Ruby');
    if (base === 'pubspec.yaml') stack.add('Dart');
    if (base === 'tsconfig.json') stack.add('TypeScript');
    if (base.endsWith('.csproj')) stack.add('C#');
    if (/^build\.gradle(?:\.kts)?$/.test(base)) stack.add('Gradle');
    if (base === 'pyproject.toml' || /^requirements.*\.txt$/.test(base)) stack.add('Python');
  }
  const packages = paths.filter(p => path.posix.basename(p) === 'package.json')
    .sort((a, b) => a.split('/').length - b.split('/').length || order(a, b));
  if (packages.length) stack.add('Node.js');
  for (const file of packages.slice(0, 24)) {
    const absolute = path.join(root, file);
    try {
      if (await fs.realpath(path.dirname(absolute)) !== path.dirname(absolute)) { partial = true; continue; }
      const pkg = JSON.parse((await readSmall(absolute, 256 * 1024)).text.replace(/^\uFEFF/, ''));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const [key, name] of Object.entries({
        react: 'React', vue: 'Vue', svelte: 'Svelte', '@angular/core': 'Angular', next: 'Next.js',
        electron: 'Electron', vite: 'Vite', typescript: 'TypeScript', 'react-native': 'React Native',
      })) if (Object.hasOwn(deps, key)) stack.add(name);
      if (file !== 'package.json') continue;
      const declared = typeof pkg.packageManager === 'string' && /^(pnpm|bun|yarn|npm)@/.exec(pkg.packageManager)?.[1];
      const tool = declared || (paths.includes('pnpm-lock.yaml') ? 'pnpm' : paths.includes('yarn.lock') ? 'yarn'
        : paths.includes('bun.lock') || paths.includes('bun.lockb') ? 'bun' : 'npm');
      stack.add(tool);
      for (const script of ['lint', 'typecheck', 'test', 'check', 'build', 'dev', 'start']) {
        if (typeof pkg.scripts?.[script] === 'string' && pkg.scripts[script].trim()) commands.add(tool + ' run ' + script);
      }
    } catch { partial = true; }
  }
  if (paths.includes('go.mod')) commands.add('go test ./...');
  if (paths.includes('Cargo.toml')) commands.add('cargo test');
  if (paths.includes('pom.xml')) commands.add('mvn test');
  if (paths.includes('Package.swift')) commands.add('swift test');
  if (paths.includes('pyproject.toml') && paths.some(p => /^(tests?\/)?(?:test_.*|.*_test)\.py$/.test(p))) commands.add('python -m pytest');
  return { stack: [...stack].sort(), commands: [...commands], partial: partial || packages.length > 24 };
}

export async function inspectRepository(value) {
  const root = await repository(value);
  const files = {};
  const queue = [''];
  let partial = false, visits = 0, count = 0;
  for (const folder of queue) {
    const directory = path.join(root, folder);
    const children = [];
    try {
      if (await fs.realpath(directory) !== directory) { partial = true; continue; }
      for await (const child of await fs.opendir(directory)) {
        if (++visits > MAX_VISITS) { partial = true; break; }
        if ((child.name.startsWith('.') && child.name !== '.github') || unsafe.test(child.name) ||
          sensitive.test(child.name) || ignored.test(child.name) || child.isSymbolicLink()) continue;
        children.push(child);
      }
    } catch {
      if (!folder) throw new NotesError('无法读取项目目录，请检查访问权限。');
      partial = true;
      continue;
    }
    const candidates = [];
    for (const child of children.sort((a, b) => order(a.name, b.name))) {
      const relative = folder ? folder + '/' + child.name : child.name;
      if (relative.length > 650) { partial = true; continue; }
      if (child.isDirectory()) {
        if (relative.split('/').length < 16) queue.push(relative);
        else partial = true;
      } else if (child.isFile() && relative.toLowerCase() !== 'agents.md' &&
        (manifests.test(child.name) || locks.test(child.name) || source.test(child.name))) {
        if (++count > MAX_FILES) { partial = true; break; }
        candidates.push(relative);
      }
    }
    for (let i = 0; i < candidates.length; i += 32) {
      await Promise.all(candidates.slice(i, i + 32).map(async relative => {
        try {
          const stat = await fs.lstat(path.join(root, relative), { bigint: true });
          if (stat.isFile() && stat.nlink === 1n) {
            files[relative] = hash([stat.size, stat.mtimeNs, stat.ctimeNs].join('/')).slice(0, 24);
          }
        } catch { partial = true; }
      }));
    }
    if (visits > MAX_VISITS || count > MAX_FILES) break;
  }
  const paths = Object.keys(files).sort();
  const revision = hash(JSON.stringify(paths.map(file => [file, files[file]])));
  const summary = await describe(root, paths, partial);
  const entries = paths.sort((a, b) => priority(a) - priority(b) || a.split('/').length - b.split('/').length || order(a, b)).slice(0, 24);
  return { name: path.basename(root), ...summary, entries, revision, files };
}

export function diffRepository(previous, next) {
  const before = previous?.files ?? {}, after = next.files;
  // A truncated inventory cannot prove a removal.
  const keys = new Set([...Object.keys(after), ...(next.partial ? [] : Object.keys(before))]);
  return [...keys].filter(key => before[key] !== after[key]).sort();
}

export async function revealSource(value, relative, show) {
  const root = await repository(value);
  const { entries } = await inspectRepository(root);
  if (!entries.includes(relative)) throw new NotesError('只能定位当前项目检查列出的入口文件。');
  try {
    const target = path.join(root, relative);
    const info = await fs.lstat(target);
    if (!info.isFile() || info.nlink !== 1 || await fs.realpath(target) !== target) {
      throw new NotesError('文件已经变化。');
    }
    await show(target);
  } catch {
    throw new NotesError('无法定位此入口，请重新检查项目目录。');
  }
}

// Mark only the generated paragraph. Check its content before changing it so a
// local edit inside the markers is as safe as one outside them.
const START = '<!-- weave:project ';
const END = '<!-- /weave:project -->';
const editedWarning = 'AGENTS.md 中的知识库段落有手动修改或标记不完整，已保留原文，请手动合并建议。';
const busyRoots = new Set();

async function currentAgents(root) {
  const directory = await fs.lstat(root).catch(() => null);
  if (!directory?.isDirectory() || await fs.realpath(root).catch(() => null) !== root) {
    throw new NotesError('仓库目录已变化，请重新选择。');
  }
  const { dev, ino } = directory;
  let before = null, mode = 0o644;
  try {
    const { text, info } = await readSmall(path.join(root, 'AGENTS.md'), MAX_AGENTS);
    if (text.includes('\0')) throw new NotesError('AGENTS.md 不是有效文本文件。');
    before = text;
    mode = info.mode & 0o777;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw new NotesError('请检查 AGENTS.md 是否为可读的 UTF-8 普通文件，不能使用链接或超过 512 KB。');
  }
  return { before, mode, version: hash(JSON.stringify([root, dev, ino, mode, before])) };
}

function inline(value) {
  // The resulting file can be committed. Do not copy absolute machine paths
  // or project-supplied Markdown / HTML into the instructions.
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!text || unsafe.test(text.replaceAll(':', '')) || /(^|[\s'"(（=：])(?:\/|~\/)|\/(?:Users|home|private|var|tmp)\/|https?:\/\/|(?:token|password|secret|api[-_]?key)\s*[:=]/i.test(text)) return '';
  return text.replace(/[\x60<>]/g, '').slice(0, 800);
}

function reference(relative) {
  if (typeof relative !== 'string' || relative.split('/').some(item => !item || item === '.' || item === '..') ||
      unsafe.test(relative) || /[\x60<>]/.test(relative) || relative.startsWith('~/')) return '';
  return '\x60' + relative + '\x60';
}

function managedText({ name, home, goal, report }, inspection) {
  const entry = reference(home);
  if (!entry) throw new NotesError('请为项目选择有效的库内相对主页路径。');
  const title = inline(name);
  const purpose = inline(goal);
  // Keep the rules useful in large workspaces where the first few dozen
  // results can all be manifests. The detailed inventory belongs in notes.
  const paths = [];
  const seen = new Set();
  for (const file of inspection.entries) {
    const name = path.posix.basename(file);
    const ref = reference(file);
    if (!ref || seen.has(name) || file.length > 120) continue;
    seen.add(name);
    paths.push(ref);
    if (paths.length === 3) break;
  }
  const index = reference(report);
  const commands = inspection.commands.map(inline).filter(Boolean).map(command => '\x60' + command + '\x60');
  return [
    '## 项目知识库',
    '',
    (title ? '「' + title + '」的' : '') + '项目主页为 ' + entry + '，路径相对于已绑定的知识库。',
    purpose ? '' : null,
    purpose ? '**项目目标**　' + purpose : null,
    '',
    '### 每次变更都要核对文档',
    '',
    '新增功能、需求调整、缺陷修复、性能优化、重构、迁移或下线时，**必须在同一次任务中同步相关文档**。',
    '',
    '1. **查找资料**　先读仓库约定和项目主页。可用时通过 `notes_library_projects` 匹配主页，在项目目录内按模块名、旧名称与源码路径检索专题，同时核对 README 和使用示例。',
    '2. **更新已有文档**　验证改动后修订受影响的段落、示例和验收步骤。保留人工备注和有效历史，标明已废弃的做法。',
    '3. **新增专题文档**　已有文档无法覆盖独立的新模块、流程或决策时，按原目录规范新建一篇。在主页或上级索引补上相对链接，新文档链接回主页。',
    '4. **修正引用**　重命名、迁移或删除功能时，同步修正目录、引用和旧入口，说明替代方案。回读改动并检查双向链接。',
    '',
    '### 按影响范围同步',
    '',
    '- **功能与交互**　更新使用流程、边界状态和验收条件。修复缺陷时补充复现条件与回归用例。',
    '- **性能优化**　记录瓶颈、测试环境、同口径的前后指标和取舍。没有实测数据时标注待验证。',
    '- **架构与依赖**　更新代码导航、模块职责和决策依据。接口或数据变化要核对调用方、示例、兼容性和迁移步骤。',
    '- **配置与发布**　更新环境要求、验证命令、部署与回滚步骤。跨仓库变更还要核对联调和发布顺序。',
    '',
    '### 交付前检查',
    '',
    '- 文档写明变化原因、当前行为、适用范围、源码相对路径和可复验步骤。区分已验证结果和未执行的检查，勿写入凭据、本机绝对路径或临时输出。',
    index ? '- ' + index + ' 是自动生成的仓库索引，请在独立专题中维护说明，勿手工改写索引。' : null,
    '- 按现有权限和确认流程保存，交付时列出更新和新增的文档路径。若无需改文档，说明核对范围和理由。',
    '- 无法访问或写入知识库时，列出待同步的目标路径、具体改动和阻塞原因，勿另建一份知识库或声称已同步。',
    '',
    '### 仓库线索',
    '',
    inspection.stack.length && '- 扫描识别到 ' + inspection.stack.join('、') + '。',
    paths.length && '- 从仓库根目录查阅 ' + paths.join('、') + '。',
    commands.length ? '- 候选命令（未执行）为 ' + commands.join('、') + '。先核对用途与依赖。'
      : '- 请先核对项目文档和配置，确认可用的构建、检查和测试方法。',
    inspection.partial && '- 本次仅检查了部分文件，遗漏的模块以仓库现状为准。',
  ].filter(line => typeof line === 'string').join('\n');
}

function mergeAgents(before, body) {
  const eol = before?.includes('\r\n') ? '\r\n' : '\n';
  const block = [START + hash(body) + ' -->', body, END].join('\n').replaceAll('\n', eol);
  if (!before) return { after: '# 开发约定' + eol + eol + block + eol };
  if (!before.includes('<!-- weave:project') && !before.includes('<!-- /weave:project')) {
    const gap = before.endsWith(eol + eol) ? '' : before.endsWith(eol) ? eol : eol + eol;
    return { after: before + gap + block + eol };
  }
  const match = /^<!-- weave:project ([a-f0-9]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- \/weave:project -->(?=\r?$)/m.exec(before);
  if (!match || before.split('<!-- weave:project').length !== 2 || before.split('<!-- /weave:project').length !== 2 ||
    hash(match[2].replaceAll('\r\n', '\n')) !== match[1]) return { after: before, warning: editedWarning };
  return { after: before.slice(0, match.index) + block + before.slice(match.index + match[0].length) };
}

export async function planAgents(value, project, inspection) {
  const root = await repository(value);
  const { before, version } = await currentAgents(root);
  const preview = managedText(project, inspection);
  const merged = mergeAgents(before, preview);
  if (Buffer.byteLength(merged.after) > MAX_AGENTS) throw new NotesError('合并后的 AGENTS.md 超过 512 KB，请先手动精简。');
  return { before, ...merged, preview, revision: hash(version + merged.after) };
}

export async function writeAgents(value, { before, after, revision }) {
  const root = await repository(value);
  if (busyRoots.has(root)) throw new NotesError('项目规则正在更新，请稍后重新预览。');
  busyRoots.add(root);
  const target = path.join(root, 'AGENTS.md');
  const temporary = path.join(root, '.weave-agents-' + randomUUID() + '.tmp');
  let created = false;
  async function verify() {
    const current = await currentAgents(root);
    if (typeof after !== 'string' || current.before !== before || hash(current.version + after) !== revision) {
      throw new NotesError('AGENTS.md 或预览内容已变化，请重新预览后再写入。');
    }
    return current.mode;
  }
  try {
    const mode = await verify();
    if (before === after) return;
    const handle = await fs.open(temporary, 'wx', mode);
    created = true;
    try {
      await handle.writeFile(after, 'utf8');
      await handle.sync();
    } finally { await handle.close(); }
    await verify();
    // link() never replaces a newly created file. For an existing file the
    // same-directory rename keeps a complete copy visible throughout.
    if (before === null) await fs.link(temporary, target);
    else await fs.rename(temporary, target);
  } catch (error) {
    if (error instanceof NotesError) throw error;
    throw new NotesError('无法安全更新 AGENTS.md，请检查文件权限并重新预览。');
  } finally {
    if (created) await fs.unlink(temporary).catch(() => {});
    busyRoots.delete(root);
  }
}
