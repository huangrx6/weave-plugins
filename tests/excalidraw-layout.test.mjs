import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateDiagram, appendDiagram } from '../packages/excalidraw/extension/diagram-authoring.mjs';
import { normalizeCanvasScene } from '../packages/excalidraw/extension/scene.mjs';
import { createDesktopLayoutScene, createLayoutScene, diagramTypes, supportsNativeLayout } from '../packages/excalidraw/extension/layout-scene.mjs';

const example = type => JSON.parse(readFileSync(new URL(
  '../packages/excalidraw/extension/skills/diagram-authoring/examples/' + type + '/source.diagram.json', import.meta.url)));

for (const type of diagramTypes) test('offline layout preserves content and references for ' + type, async () => {
  const spec = example(type);
  assert.equal(supportsNativeLayout({ spec }), true);
  const graph = createLayoutScene(spec);
  assert.deepEqual(JSON.parse(JSON.stringify(graph)), graph);
  assert.equal(graph.version, 1);
  const scene = normalizeCanvasScene(await generateDiagram({ spec, engine: 'javascript' }));
  const { elements } = scene;
  const labels = elements.filter(e => e.type === 'text').map(e => e.text).join('').replace(/\s/g, '');
  for (const item of [...spec.nodes, ...spec.edges, ...graph.groups]) {
    if (item.label) assert.ok(labels.includes(item.label.replace(/\s/g, '')), item.label);
  }
  const arrows = elements.filter(e => e.type === 'arrow');
  assert.equal(arrows.length, spec.edges.length);
  if (type === 'sequence') {
    assert.equal(elements.filter(e => e.type === 'line').length, spec.nodes.length);
    assert.ok(arrows.every((e, i) => !i || e.y > arrows[i - 1].y));
    assert.equal(arrows[1].points.length, 4);
  }
  const doubled = normalizeCanvasScene(appendDiagram(scene, scene));
  assert.equal(doubled.elements.length, 2 * elements.length);
  const ids = new Set(doubled.elements.map(e => e.id));
  for (const e of doubled.elements) {
    for (const ref of [e.startBinding?.elementId, e.endBinding?.elementId, e.containerId, ...(e.boundElements ?? []).map(b => b.id)]) {
      if (ref) assert.ok(ids.has(ref), ref);
    }
  }
});

test('state markers have legal directions and a loop has two distinct anchors', async () => {
  const spec = example('state');
  spec.nodes.unshift({ id: 'start', kind: 'start', label: '开始' });
  spec.nodes.push({ id: 'end', kind: 'end', label: '结束' });
  spec.edges.push({ from: 'start', to: 'draft' }, { from: 'review', to: 'review', label: '补充材料' }, { from: 'archived', to: 'end' });
  const { elements } = normalizeCanvasScene(await generateDiagram({ spec }));
  assert.equal(elements.filter(e => e.type === 'ellipse').length, 3);
  const loop = elements.find(e => e.type === 'arrow' && e.startBinding.elementId === e.endBinding.elementId);
  assert.equal(loop.points.length, 5);
  assert.notDeepEqual(loop.points[0], loop.points.at(-1));
  spec.edges.push({ from: 'end', to: 'start' });
  await assert.rejects(generateDiagram({ spec }), /终止/);
});

test('unsupported options are never silently discarded by JS layout', async () => {
  const spec = example('architecture');
  for (const opts of [{ quality: 'showcase' }, { preset: 'slide-16x9' }, { library: {} }, { colors: {} }]) {
    assert.equal(supportsNativeLayout({ spec, ...opts }), false);
  }
  spec.nodes[0].icon = 'custom';
  await assert.rejects(generateDiagram({ spec, engine: 'javascript' }), /高级选项/);
});

test('mindmap grandchildren sit outside the parent ring, cyclic input fails before saving', async () => {
  const spec = example('mindmap');
  const { elements } = await generateDiagram({ spec });
  const center = id => {
    const node = elements.find(e => e.id === 'node-' + spec.nodes.findIndex(n => n.id === id));
    return [node.x + node.width / 2, node.y + node.height / 2];
  };
  const [x, y] = center('root');
  const radius = id => Math.hypot(center(id)[0] - x, center(id)[1] - y);
  assert.ok(radius('direction') > radius('structure'));
  spec.edges.push({ from: 'direction', to: 'root' });
  await assert.rejects(generateDiagram({ spec }), /根节点/);
});

test('desktop export checks combined fields, markers and sequence limits independently of board limits', () => {
  const sequence = example('sequence');
  const participant = sequence.nodes.find(node => node.group);
  participant.detail = '细'.repeat(64);
  assert.throws(() => createDesktopLayoutScene(sequence), /分组和详情/);
  delete participant.detail;
  sequence.edges = Array(31).fill({ from: participant.id, to: participant.id });
  assert.throws(() => createDesktopLayoutScene(sequence), /30 条消息/);
  sequence.edges.pop();
  assert.equal(createDesktopLayoutScene(sequence).edges.length, 30);
  while (sequence.nodes.length < 11) sequence.nodes.push({ id: 'extra' + sequence.nodes.length, kind: 'plain', label: '参与者' });
  assert.throws(() => createDesktopLayoutScene(sequence), /10 个参与者/);
  const state = example('state');
  const loop = { from: 'review', to: 'review' };
  state.edges.push(loop, loop);
  assert.throws(() => createDesktopLayoutScene(state), /一条自环/);
  state.edges.pop();
  state.nodes.push({ id: 'start', kind: 'start', label: '起'.repeat(35) });
  assert.throws(() => createDesktopLayoutScene(state), /起止标记/);
  state.nodes.at(-1).label = '开始';
  state.nodes[0].label = '🟢'.repeat(36);
  assert.equal(createDesktopLayoutScene(state).nodes[0].label, state.nodes[0].label);
  state.cards = [{ title: '说明', items: ['项'.repeat(74)] }];
  assert.throws(() => createDesktopLayoutScene(state), /说明卡/);
});

test('draw exports only the requested semantic layout, without binding to a chat', async t => {
  const { activate } = await import('../packages/excalidraw/extension/extension.mjs');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dataDirectory = mkdtempSync(join(tmpdir(), 'layout-export-'));
  const ext = await activate({ dataDirectory });
  t.after(() => { ext.cleanup?.(); rmSync(dataDirectory, { recursive: true, force: true }); });
  const draw = ext.durableExtension.tools.find(t => t.name === 'excalidraw_draw');
  for (const type of diagramTypes) {
    const spec = example(type);
    const reply = await draw.execute({ spec, includeLayoutScene: true }, {}, {});
    assert.deepEqual(JSON.parse(reply.output[0].text).layoutScene, createLayoutScene(spec));
  }
  const other = await draw.execute({ spec: example('flow') }, {}, {});
  assert.equal('layoutScene' in JSON.parse(other.output[0].text), false);
  const { boardRef, revision } = JSON.parse(other.output[0].text);
  const spec = example('flow');
  spec.edges[0].label = '字'.repeat(27);
  const edit = { spec, boardRef, revision, mode: 'replace' };
  await assert.rejects(draw.execute({ ...edit, includeLayoutScene: true }, {}, {}), /连线标签/);
  const saved = await draw.execute(edit, {}, {});
  assert.equal(JSON.parse(saved.output[0].text).revision, revision + 1);
  await assert.rejects(draw.execute({ includeLayoutScene: true }, {}, {}), /spec/);
});
