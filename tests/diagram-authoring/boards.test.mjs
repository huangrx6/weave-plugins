import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { activate } from '../../packages/excalidraw/extension/extension.mjs';

const examples = new URL('../../packages/excalidraw/extension/skills/diagram-authoring/examples/', import.meta.url);

test('the plugin can draw, locate and read each example without a chat', async (t) => {
  const dataDirectory = mkdtempSync(path.join(tmpdir(), 'weave-diagrams-'));
  t.after(() => rmSync(dataDirectory, { recursive: true, force: true }));
  const { tools } = activate({ dataDirectory }).durableExtension;
  const run = async (name, args) => {
    const result = await tools.find(tool => tool.name === name).execute(args);
    return JSON.parse(result.output[0].text);
  };
  const types = tools.find(tool => tool.name === 'excalidraw_draw').parameters.properties.spec.properties.type.enum;
  for (const type of types) {
    await t.test(type, async () => {
      const spec = JSON.parse(readFileSync(new URL(type + '/source.diagram.json', examples), 'utf8'));
      const { boardRef, revision } = await run('excalidraw_draw', { spec });
      const found = await run('excalidraw_list', { query: `boardRef="${boardRef}"` });
      assert.equal(found.total, 1);
      assert.equal(found.boards[0].boardRef, boardRef);
      const board = await run('excalidraw_read', { boardRef });
      assert.equal(board.revision, revision);
      assert.ok(board.nodes.length);
    });
  }
});

test('Python remains available for advanced layout of all seven fixtures', async t => {
  const { generateDiagram } = await import('../../packages/excalidraw/extension/diagram-authoring.mjs');
  const { diagramTypes } = await import('../../packages/excalidraw/extension/layout-scene.mjs');
  for (const type of diagramTypes) await t.test(type, async () => {
    const spec = JSON.parse(readFileSync(new URL(type + '/source.diagram.json', examples), 'utf8'));
    const scene = await generateDiagram({ spec, engine: 'python' });
    assert.ok(scene.elements.length >= spec.nodes.length + spec.edges.length);
  });
});
