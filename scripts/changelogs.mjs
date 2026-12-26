import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const plugins = ['task-board', 'notes-library', 'asset-library', 'excalidraw', 'keep-awake'];

// Keep reviewed entries intact. Stop at the first recorded release so a shallow
// checkout cannot silently replace existing notes with a partial history.
export function updateChangelog(root, plugin) {
  const dir = 'packages/' + plugin;
  const manifest = dir + '/pi-studio.plugin.json';
  const path = join(root, dir, 'CHANGELOG.md');
  const current = JSON.parse(readFileSync(join(root, manifest), 'utf8')).version;
  const existing = readFileSync(path, 'utf8');
  const first = /^## (\S+)/m.exec(existing);
  if (!first) throw new Error(`Missing release heading in ${path}`);
  if (first[1] === current) return;

  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (JSON.parse(git('show', 'HEAD:' + manifest)).version !== current) {
    throw new Error(`${plugin} ${current} 尚未提交。请先写入 CHANGELOG.md，或提交版本更新后再生成记录。`);
  }
  // Use version bumps as boundaries. Include work committed *before* the
  // bump and look through merges for the original, plugin-specific subjects.
  const history = git('log', '--first-parent', '--format=%H', '-G', '"version"[[:space:]]*:', '--', manifest);
  const releases = [];
  for (const hash of history.split('\n')) {
    const { version } = JSON.parse(git('show', hash + ':' + manifest));
    if (releases.at(-1)?.version === version) releases.pop();
    releases.push({ version, hash });
    if (version === first[1]) break;
  }
  if (releases.at(-1)?.version !== first[1] || releases[0].version !== current) {
    throw new Error(`Cannot reconstruct ${plugin} ${first[1]} → ${current}. Check out full history or add release notes.`);
  }
  const sections = releases.slice(0, -1).map(({ version, hash }, i) => {
    const range = releases[i + 1].hash + '..' + (i === 0 ? 'HEAD' : hash);
    const changes = git('log', '--no-merges', '--format=%H%x00%s', range, '--',
      dir, 'src/' + plugin + '-ui', ':(exclude)' + dir + '/CHANGELOG.md',
      ':(exclude)' + dir + '/extension/integrity.json');
    const lines = (changes || git('show', '-s', '--format=%H%x00%s', hash)).split('\n').map(line => {
      const [commit, subject] = line.split('\0');
      return `- ${subject.replace(/[\\`*_<>[\]]/g, '\\$&')} (${commit.slice(0, 8)})`;
    });
    return `## ${version}\n\n${lines.join('\n')}\n\n`;
  });
  writeFileSync(path, existing.slice(0, first.index) + sections.join('') + existing.slice(first.index));
}

export function updateChangelogs(root) {
  for (const name of plugins) updateChangelog(root, name);
}
