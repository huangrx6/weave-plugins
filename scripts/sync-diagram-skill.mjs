import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = fileURLToPath(new URL('../packages/excalidraw/extension/skills/diagram-authoring', import.meta.url));
const lock = new URL('./diagram-authoring.lock.json', import.meta.url);
const patch = readFileSync(new URL('./diagram-authoring.patch', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function digest(directory) {
  const entries = [];
  function walk(prefix) {
    for (const item of readdirSync(join(directory, prefix), { withFileTypes: true })) {
      const path = prefix + item.name;
      if (item.isDirectory()) walk(path + '/');
      else if (item.isFile()) entries.push(path + '\0' + hash(readFileSync(join(directory, path))));
      else throw new Error('技能目录存在非普通文件 ' + path);
    }
  }
  walk('');
  return hash(entries.sort().join('\n'));
}

// Read only committed blobs. Local changes, Python caches, tests and historical
// benchmark outputs from the source checkout must never enter the plugin.
function generate(repo, ref, destination) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 32 * 1024 * 1024 });
  const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').toString().trim();
  const prefix = 'skills/diagram-authoring/';
  const records = git('ls-tree', '-rz', commit, '--', 'LICENSE', prefix).toString().split('\0').filter(Boolean);
  const files = [];
  for (const row of records) {
    const [metadata, name] = row.split('\t');
    const relative = name === 'LICENSE' ? name : name.slice(prefix.length);
    if (/^(benchmarks|evals)\//.test(relative)) continue;
    const [mode, type, oid] = metadata.split(' ');
    if (type !== 'blob' || !['100644', '100755'].includes(mode) || /[\\:\t\r\n]/.test(relative)
        || relative.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('无效上游文件 ' + name);
    }
    files.push({ relative, mode, oid });
  }
  for (const required of ['LICENSE', 'SKILL.md', 'scripts/emit_excalidraw.py']) {
    if (!files.some(f => f.relative === required)) throw new Error('上游缺少 ' + required);
  }
  const blobs = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], {
    input: files.map(f => f.oid + '\n').join(''), maxBuffer: 32 * 1024 * 1024,
  });
  let offset = 0;
  for (const { relative, mode, oid } of files) {
    const end = blobs.indexOf(10, offset);
    const [id, type, length] = blobs.toString('utf8', offset, end).split(' ');
    if (id !== oid || type !== 'blob' || !/^\d+$/.test(length)) throw new Error('上游文件读取失败 ' + relative);
    const file = join(destination, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, blobs.subarray(end + 1, end + 1 + Number(length)), { flag: 'wx', mode: parseInt(mode, 8) & 0o777 });
    offset = end + 2 + Number(length);
  }
  execFileSync('git', ['apply', '--whitespace=error', '-'], { cwd: destination, input: patch });
  return { commit, patch: hash(patch), tree: digest(destination) };
}

const [action = '--check', repo = '../weave-skills', ref] = process.argv.slice(2);
const pinned = JSON.parse(readFileSync(lock, 'utf8'));
const current = digest(target);
if (action === '--check') {
  if (pinned.patch !== hash(patch) || pinned.tree !== current) throw new Error('画图技能与锁定版本不一致，请检查本地补丁并重新生成');
} else if (action === '--verify' || action === '--update') {
  const dir = mkdtempSync(join(tmpdir(), 'weave-diagram-'));
  try {
    const built = generate(resolve(repo), ref ?? pinned.commit, dir);
    if (action === '--verify') {
      if (JSON.stringify(built) !== JSON.stringify(pinned) || current !== built.tree) throw new Error('生成结果与锁定版本不一致');
    } else {
      if (current !== pinned.tree && current !== built.tree) throw new Error('存在尚未纳入补丁的技能改动，已停止同步');
      if (built.tree !== current) {
        const backup = target + '.previous';
        renameSync(target, backup);
        try { renameSync(dir, target); }
        catch (error) { renameSync(backup, target); throw error; }
        rmSync(backup, { recursive: true });
      }
      writeFileSync(lock, JSON.stringify(built, null, 2) + '\n');
    }
    console.log('Generated diagram-authoring at', built.commit);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
} else throw new Error('用法：node scripts/sync-diagram-skill.mjs --check | --verify [仓库] | --update [仓库] [提交]');
