// Exercise the packaged CLI, then parse and render locally without a CDN.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { diagramTypes } from '../../packages/excalidraw/extension/layout-scene.mjs';

const skill = fileURLToPath(new URL('../../packages/excalidraw/extension/skills/diagram-authoring/', import.meta.url));
const example = type => JSON.parse(readFileSync(join(skill, 'examples', type, 'source.diagram.json'), 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const directory = mkdtempSync(join(tmpdir(), 'diagram-mermaid-'));
try {
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('mermaid/dist/mermaid.min.js') });
  await page.evaluate(() => mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' }));
  function emit(spec, ...options) {
    const path = join(directory, 'input.json');
    writeFileSync(path, JSON.stringify(spec));
    const result = spawnSync('python3', ['-B', 'scripts/emit_mermaid.py', path, '--stdout', ...options],
      { cwd: skill, encoding: 'utf8' });
    if (result.status !== 0) throw Error(result.stderr || result.error);
    return result.stdout;
  }
  async function render(source) {
    return page.evaluate(async text => {
      const { svg } = await mermaid.render('check', text);
      const el = new DOMParser().parseFromString(svg, 'text/html');
      if (el.querySelector('parsererror') || !el.querySelector('svg path, svg rect')) throw Error('Empty SVG');
      el.querySelectorAll('style').forEach(e => e.remove());
      return el.querySelector('svg').textContent.replaceAll('\u00a0', ' ');
    }, source);
  }
  for (const type of diagramTypes) {
    const spec = example(type);
    const source = emit(spec, ...(type === 'network' ? ['--network-as-flowchart'] : []));
    const text = await render(source);
    for (const { label } of spec.nodes) {
      assert.ok(text.replace(/\s/g, '').includes(label.replace(/\s/g, '')), type + ' lost ' + label + ' in ' + text.slice(0, 250));
    }
    if (type === 'network') {
      assert.throws(() => emit(spec), /network-as-flowchart/);
      assert.equal(source.match(/ -->\|/g).length, spec.edges.length);
      assert.ok(text.includes('阅读约定'));
    }
  }
  const mind = example('mindmap');
  mind.nodes[1].label = '版本 [A] "B" & #1';
  assert.ok((await render(emit(mind))).includes(mind.nodes[1].label));
  assert.throws(() => emit({ ...mind, edges: mind.edges.slice(1) }), /到达/);
  assert.throws(() => emit({ ...mind, edges: [...mind.edges, mind.edges[0]] }), /多个父节点/);
  assert.throws(() => emit({ ...mind, edges: [...mind.edges, { from: 'facts', to: 'root' }] }), /环/);
  mind.edges[0].label = '保留';
  assert.throws(() => emit(mind), /连线标签/);
  const state = example('state');
  state.nodes.push({ id: 's', kind: 'start', label: '开始' }, { id: 'e', kind: 'end', label: '结束' });
  state.edges.push({ from: 's', to: 'draft' }, { from: 'archived', to: 'e' },
    { from: 'review', to: 'review', label: '重新检查' });
  const source = emit(state);
  for (const script of ['validate_spec.py', 'check_semantics.py']) {
    const run = (...flags) => spawnSync('python3', ['-B', 'scripts/' + script, join(directory, 'input.json'), ...flags],
      { cwd: skill, encoding: 'utf8' });
    const checked = run('--mermaid');
    assert.equal(checked.status, 0, checked.stderr);
    assert.notEqual(run().status, 0, 'other Python backends still require ordinary states');
  }
  assert.match(source, /\[\*\] --> n/);
  assert.match(source, /n\w+ --> \[\*\]/);
  assert.match(source, /(n\w+) --> \1 : 重新检查/);
  assert.ok((await render(source)).includes('重新检查'));
  state.edges.push({ from: 'e', to: 'draft' });
  assert.throws(() => emit(state), /终止标记/);
} finally {
  await browser.close();
  rmSync(directory, { recursive: true, force: true });
}
