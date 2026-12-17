// Keep the large ELK worker out of Weave's panel bundle. Only normalized routes
// are saved alongside the editable rows. They are recomputed on export.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let instance;
const memo = new Map();
async function route(rows, direction) {
  if (!instance) {
    const ELK = require('./vendor/elk.cjs');
    instance = new ELK();
  }
  const names = [...new Set(rows.flatMap((row) => row.slice(0, 2)))];
  const id = (name) => 'n' + names.indexOf(name);
  const graph = {
    id: 'g',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '34',
      'elk.layered.spacing.nodeNodeBetweenLayers': '64',
      'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
      'elk.layered.mergeEdges': 'false',
      'elk.spacing.edgeNode': '17',
      'elk.spacing.edgeEdge': '15',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '18',
      'elk.padding': '[top=4,left=4,bottom=4,right=4]',
    },
    children: names.map((name) => ({
      id: id(name),
      width: Math.max(134, [...name].length * 22 + 30),
      height: 68,
    })),
    edges: rows.map(([a, b], i) => ({ id: 'e' + i, sources: [id(a)], targets: [id(b)] })),
  };
  const result = await instance.layout(graph);
  const nodes = names.map((name, i) => {
    const { x, y, width: w, height: h } = result.children.find((n) => n.id === 'n' + i);
    return { name, x, y, w, h };
  });
  const edges = rows.map((_, i) => {
    const route = result.edges.find((e) => e.id === 'e' + i)?.sections;
    if (route?.length !== 1) throw Error('未能完整连接架构图第 ' + (i + 1) + ' 条关系');
    const s = route[0];
    return [s.startPoint, ...(s.bendPoints || []), s.endPoint].map(({ x, y }) => [x, y]);
  });
  return { nodes, edges, w: result.width, h: result.height };
}
export async function prepareNetworks(slides) {
  if (!Array.isArray(slides)) return slides;
  const out = [];
  for (const page of slides) {
    const blocks = page?.slots?.blocks;
    if (!Array.isArray(blocks) || !blocks.some((b) => b?.kind === 'network')) {
      out.push(page);
      continue;
    }
    const next = [];
    for (const block of blocks) {
      if (block?.kind !== 'network') {
        next.push(block);
        continue;
      }
      const { rows } = block;
      if (
        !Array.isArray(rows) ||
        rows.length < 1 ||
        rows.length > 16 ||
        rows.some(
          (r) =>
            !Array.isArray(r) ||
            r.length !== 2 ||
            r.some((n) => typeof n !== 'string' || !n.trim() || n.length > 14) ||
            r[0] === r[1],
        ) ||
        new Set(rows.flat()).size > 12
      )
        throw Error('架构图用 1–16 行 [起点, 终点]，最多 12 个节点，名称限 14 字，不可自连');
      const key = JSON.stringify(rows);
      if (!memo.has(key)) {
        const right = await route(rows, 'RIGHT'),
          down = await route(rows, 'DOWN');
        if (memo.size >= 48) memo.delete(memo.keys().next().value);
        memo.set(key, { key, right, down });
      }
      next.push({ ...block, geometry: memo.get(key) });
    }
    out.push({ ...page, slots: { ...page.slots, blocks: next } });
  }
  return out;
}
