import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { updateChangelog } from '../scripts/changelogs.mjs';

test('changelogs collect only this plugin’s changes between releases and preserve edited entries', t => {
  const root = mkdtempSync(join(tmpdir(), 'weave-changes-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgSign=false', ...args], { cwd: root });
  git('init', '-q');
  const commit = subject => {
    git('add', '.');
    git('commit', '-qm', subject);
  };
  const pkg = join(root, 'packages/task-board');
  const ui = join(root, 'src/task-board-ui');
  mkdirSync(pkg, { recursive: true });
  mkdirSync(ui, { recursive: true });
  const file = join(pkg, 'CHANGELOG.md');
  const read = () => readFileSync(file, 'utf8');
  const setVersion = version => writeFileSync(join(pkg, 'pi-studio.plugin.json'), JSON.stringify({ version }));
  const generate = () => updateChangelog(root, 'task-board');
  setVersion('1.0.0');
  writeFileSync(file, '# 任务看板\n\n## 1.0.0\n\n- 手写说明\n');
  commit('初版');
  writeFileSync(join(ui, 'app.ts'), 'export {};');
  commit('修复筛选');
  writeFileSync(join(root, 'README.md'), 'other');
  commit('无关更新');
  setVersion('1.0.1');
  commit('更新看板');
  setVersion('1.0.2');
  commit('改进 [今日] 视图');
  generate();
  const generated = read();
  assert.match(generated, /## 1\.0\.2.*改进.*## 1\.0\.1.*更新看板.*修复筛选.*## 1\.0\.0.*手写说明/s);
  assert.ok(generated.includes('\\[今日\\]'));
  assert.doesNotMatch(generated, /无关更新|初版/);
  generate();
  assert.equal(read(), generated);
  setVersion('1.0.3');
  assert.throws(generate, /尚未提交/);
  assert.equal(read(), generated);
});
