import { randomInt, randomUUID } from 'node:crypto';

const PALETTE = {
  red: ['#a23c3c', '#ffebeb'],
  neutral: ['#526174', '#edf2f7'],
  blue: ['#365d96', '#e5eefe'],
  teal: ['#23766e', '#e1f4ee'],
  purple: ['#6d53a3', '#eee7f9'],
  amber: ['#926217', '#fff1d7'],
};
const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const NODE_TYPES = new Set(['rectangle', 'ellipse', 'diamond']);

function roughElement(id, type, x, y, width, height, strokeColor) {
  return {
    id, type, x, y, width, height, strokeColor,
    backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 1.6, strokeStyle: 'solid', roughness: 1, opacity: 100,
    angle: 0, seed: randomInt(1, 2 ** 31), version: 1, versionNonce: randomInt(1, 2 ** 31),
    isDeleted: false, boundElements: [], groupIds: [], frameId: null, roundness: null,
    updated: Date.now(), locked: false,
  };
}

function textUnits(text) {
  return [...text].reduce((units, char) => units + (/^[\u0020-\u007e]$/.test(char) ? .58 : 1), 0);
}

function textElement(id, text, centerX, centerY, fontSize, containerId = null) {
  const lines = text.split('\n');
  const width = Math.max(...lines.map(line => textUnits(line))) * fontSize;
  const height = lines.length * fontSize * 1.25;
  return {
    ...roughElement(id, 'text', centerX - width / 2, centerY - height / 2, width, height, '#263243'),
    text, originalText: text, fontSize, fontFamily: 5, textAlign: 'center',
    verticalAlign: containerId ? 'middle' : 'top', containerId, autoResize: true, lineHeight: 1.25,
  };
}

function wrapLabel(label, width) {
  return label.split('\n').flatMap(line => {
    const chunks = [];
    let row = '';
    const words = line.match(/[\x21-\x7e]+|./gu) || [];
    for (const token of words.flatMap(word => textUnits(word) > width ? [...word] : [word])) {
      if (row && textUnits(row + token) > width) {
        chunks.push(row.trim());
        row = '';
      }
      row += token;
    }
    return [...chunks, row.trim()];
  }).join('\n');
}

function layeredPositions(nodes, edges, horizontal, offset) {
  const nodesById = new Map(nodes.map(node => [node.id, node]));
  const incoming = new Map(nodes.map(node => [node.id, 0]));
  const successors = new Map(nodes.map(node => [node.id, []]));
  for (const { from, to } of edges) {
    if (from === to || !nodesById.has(from) || !nodesById.has(to)) continue;
    incoming.set(to, incoming.get(to) + 1);
    successors.get(from).push(to);
  }
  const remaining = new Set(nodesById.keys());
  const width = Math.max(190, ...nodes.map(node => node.width)) + Math.max(124, ...edges.map(edge => Math.min(18, textUnits(edge.label ?? '')) * 14 + 44));
  const height = Math.max(70, ...nodes.map(node => node.height)) + 86;
  const positions = new Map();
  for (let layer = 0; remaining.size; layer += 1) {
    const ready = [...remaining].filter(id => incoming.get(id) === 0);
    // Break a cycle at its first declared node and keep its return edges.
    const rank = (ready.length ? ready : [[...remaining][0]]).slice(0, 4);
    rank.forEach((id, lane) => {
      remaining.delete(id);
      for (const next of successors.get(id)) incoming.set(next, incoming.get(next) - 1);
      const center = lane - (rank.length - 1) / 2;
      positions.set(id, horizontal
        ? [offset.x + layer * width, offset.y + center * height]
        : [offset.x + center * width, offset.y + layer * height]);
    });
  }
  return positions;
}

// Give each subtree a wedge proportional to its leaf count. Putting all nodes
// on one ring would draw grandchildren's connectors through the root.
function treePositions(nodes, edges, offset) {
  const children = new Map(nodes.map(n => [n.id, []]));
  const incoming = new Set();
  for (const { from, to } of edges) {
    if (!children.has(from) || !children.has(to) || incoming.has(to)) return null;
    children.get(from).push(to);
    incoming.add(to);
  }
  const roots = nodes.filter(n => !incoming.has(n.id));
  if (roots.length !== 1) return null;
  const weights = new Map();
  function weight(id) {
    const size = Math.max(1, children.get(id).reduce((sum, child) => sum + weight(child), 0));
    weights.set(id, size);
    return size;
  }
  const root = roots[0].id;
  const count = weight(root);
  if (weights.size !== nodes.length) return null;
  const gap = Math.max(210, ...nodes.map(n => Math.hypot(n.width, n.height) + 58));
  const step = count < 3 ? gap : Math.max(gap, gap / (2 * Math.sin(Math.PI / count)));
  const positions = new Map();
  function place(id, depth, start, span) {
    const a = start + span / 2;
    positions.set(id, [offset.x + depth * step * Math.cos(a), offset.y + depth * step * Math.sin(a)]);
    for (const child of children.get(id)) {
      const angle = span * weights.get(child) / weights.get(id);
      place(child, depth + 1, start, angle);
      start += angle;
    }
  }
  place(root, 0, -Math.PI, 2 * Math.PI);
  return positions;
}

function radialPositions(nodes, central, offset) {
  const ring = nodes.slice(central ? 1 : 0);
  const clearance = Math.max(240, ...nodes.map(n => Math.hypot(n.width, n.height) + 64));
  const radius = ring.length < 2 ? clearance : Math.max(clearance, clearance / (2 * Math.sin(Math.PI / ring.length)));
  const positions = new Map(ring.map(({ id }, index) => {
    const angle = -Math.PI / 2 + index * 2 * Math.PI / ring.length;
    return [id, [offset.x + radius * Math.cos(angle), offset.y + radius * Math.sin(angle)]];
  }));
  if (central) positions.set(nodes[0].id, [offset.x, offset.y]);
  return positions;
}

function shapeCenter(shape) {
  return [shape.x + shape.width / 2, shape.y + shape.height / 2];
}

function edgeEndpoint(shape, toward) {
  const [x, y] = shapeCenter(shape);
  const dx = toward[0] - x;
  const dy = toward[1] - y;
  const wx = dx / (shape.width / 2 + 7);
  const hy = dy / (shape.height / 2 + 7);
  const divisor = shape.type === 'ellipse' ? Math.hypot(wx, hy)
    : shape.type === 'diamond' ? Math.abs(wx) + Math.abs(hy)
    : Math.max(Math.abs(wx), Math.abs(hy));
  return divisor ? [x + dx / divisor, y + dy / divisor] : [x, y];
}

function arrowGroup(edge, start, end, lane) {
  const id = `edge-${randomUUID()}`;
  const [sx, sy] = shapeCenter(start);
  const [ex, ey] = shapeCenter(end);
  const length = Math.hypot(ex - sx, ey - sy) || 1;
  const bend = [(sx + ex) / 2 + lane * (sy - ey) / length, (sy + ey) / 2 + lane * (ex - sx) / length];
  const from = edgeEndpoint(start, lane ? bend : [ex, ey]);
  const to = edgeEndpoint(end, lane ? bend : [sx, sy]);
  const route = start === end
    ? [
      [sx + start.width / 2 + 7, sy], [sx + start.width / 2 + 48 + Math.abs(lane), sy],
      [sx + start.width / 2 + 48 + Math.abs(lane), start.y - 42 - Math.abs(lane)],
      [sx, start.y - 42 - Math.abs(lane)], [sx, start.y - 7],
    ]
    : lane ? [from, bend, to] : [from, to];
  const [x, y] = route[0];
  const points = route.map(([nx, ny]) => [nx - x, ny - y]);
  const [xs, ys] = [points.map(p => p[0]), points.map(p => p[1])];
  const arrow = {
    ...roughElement(id, 'arrow', x, y, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), '#526174'),
    points, startArrowhead: null, endArrowhead: edge.directed === false ? null : 'arrow',
    startBinding: { elementId: start.id, focus: 0, gap: 7 },
    endBinding: { elementId: end.id, focus: 0, gap: 7 },
    strokeStyle: edge.dashed ? 'dashed' : 'solid',
  };
  const label = edge.label?.trim();
  if (!label) return [arrow];
  const [lx, ly] = start === end ? route[2] : lane ? bend : [(x + to[0]) / 2, (y + to[1]) / 2];
  const text = textElement(`${id}:label`, wrapLabel(label, 18), lx, ly - 6, 14, id);
  arrow.boundElements = [{ type: 'text', id: text.id }];
  return [arrow, text];
}

export function planDiagram(args, previous) {
  const nodes = (args.nodes || []).map(node => {
    const label = node.label.trim();
    if (!label || !ID.test(node.id) || node.id.length > 100) throw new Error('A node needs a short ID and a label.');
    if (node.marker) return { ...node, text: '', width: 32, height: 32 };
    const text = wrapLabel(label, node.shape === 'diamond' ? 12 : 19);
    const measuredWidth = Math.max(...text.split('\n').map(textUnits)) * 17;
    const width = node.shape === 'diamond'
      ? Math.max(184, (measuredWidth + 40) * 1.65)
      : Math.max(140, measuredWidth + 48);
    return { ...node, text, width, height: Math.max(64, text.split('\n').length * 22 + 32) };
  });
  const previousShapes = previous.filter(element => !element.isDeleted && NODE_TYPES.has(element.type));
  const shapes = new Map(previousShapes.map(element => [element.id, element]));
  const ids = new Set(previous.map(element => element.id));
  const edges = args.edges || [];
  const offset = {
    x: 60,
    y: 70 + Math.max(0, ...previousShapes.map(shape => shape.y + shape.height + 45)),
  };
  const layout = args.layout || 'flow';
  const horizontal = args.direction ? args.direction === 'LR' : layout === 'architecture';
  const spacing = layout === 'sequence' ? Math.max(320, ...nodes.map(n => n.width + 84)) : 0;
  const tree = nodes.length && layout === 'mindmap' ? treePositions(nodes, edges, offset) : null;
  if (args.requireTree && !tree) throw new Error('思维导图必须是一棵有唯一根节点的树');
  const positions = layout === 'sequence' ? new Map(nodes.map((n, i) => [n.id, [i * spacing, 0]]))
    : nodes.length && layout === 'mindmap' ? tree ?? radialPositions(nodes, true, offset)
    : nodes.length && layout === 'network'
    ? radialPositions(nodes, false, offset)
    : layeredPositions(nodes, edges, horizontal, offset);
  const groups = [];
  for (const node of nodes) {
    const { id, text, width, height } = node;
    const labelId = `${id}:label`;
    if (ids.has(id) || ids.has(labelId)) throw new Error(`Node ID already exists: ${id}`);
    ids.add(id);
    ids.add(labelId);
    const [px, py] = positions.get(id);
    const x = node.x ?? px - width / 2;
    const y = node.y ?? py - height / 2;
    const type = node.shape || 'rectangle';
    const [stroke, fill] = PALETTE[node.color] || PALETTE.neutral;
    const shape = {
      ...roughElement(id, type, x, y, width, height, stroke),
      backgroundColor: fill, roundness: type === 'rectangle' ? { type: 3 } : null,
      boundElements: [{ type: 'text', id: labelId }],
    };
    shapes.set(id, shape);
    if (node.marker) {
      shape.boundElements = [];
      shape.backgroundColor = stroke;
      const marker = [shape];
      if (node.marker === 'end') marker.push({
        ...roughElement(id + ':ring', 'ellipse', x - 6, y - 6, width + 12, height + 12, stroke),
      });
      marker.push(textElement(labelId, node.label, x + width / 2, y + height + 23, 14));
      for (const element of marker) element.groupIds = [id + ':marker'];
      groups.push(marker);
      continue;
    }
    if (node.square) shape.roundness = null;
    if (node.muted) shape.opacity = 60;
    groups.push([shape, textElement(labelId, text, x + width / 2, y + height / 2, 17, id)]);
  }
  if (layout === 'sequence') return [...groups, ...sequenceMessages(shapes, edges)];
  const routeKey = ({ from, to }) => [from, to].sort().join('\0');
  const parallels = new Map();
  for (const edge of edges) {
    const key = routeKey(edge);
    const pair = parallels.get(key) || [];
    pair.push(edge);
    parallels.set(key, pair);
  }
  for (const edge of edges) {
    const start = shapes.get(edge.from);
    const end = shapes.get(edge.to);
    if (!start || !end) throw new Error(`Connection endpoints must exist: ${edge.from} → ${edge.to}`);
    const pair = parallels.get(routeKey(edge));
    const index = pair.indexOf(edge);
    const lane = start === end ? index * 27
      : (index - (pair.length - 1) / 2) * 54 * (edge.from < edge.to ? 1 : -1);
    const arrow = arrowGroup(edge, start, end, lane);
    for (const target of new Set([start, end])) {
      if (!previousShapes.includes(target)) target.boundElements.push({ type: 'arrow', id: arrow[0].id });
    }
    groups.push(arrow);
  }
  if (!groups.length) throw new Error('Provide at least one node or connection to draw.');
  return groups;
}

// Messages stay on the lifelines, independent of the participants' label boxes.
function sequenceMessages(shapes, edges) {
  const top = Math.max(...Array.from(shapes.values(), s => s.y + s.height));
  let y = top;
  const messages = edges.map((edge, index) => {
    const id = 'message-' + index;
    const [x] = shapeCenter(shapes.get(edge.from));
    const [end] = shapeCenter(shapes.get(edge.to));
    const loop = x === end;
    const label = wrapLabel(edge.label ?? '', 19);
    y += 40 + label.split('\n').length * 18;
    const arrow = {
      ...roughElement(id, 'arrow', x, y, loop ? 80 : Math.abs(end - x), loop ? 32 : 0, '#526174'),
      points: loop ? [[0, 0], [80, 0], [80, 32], [0, 32]] : [[0, 0], [end - x, 0]],
      startArrowhead: null, endArrowhead: 'arrow', strokeStyle: edge.dashed ? 'dashed' : 'solid',
    };
    const message = [arrow];
    if (label) {
      const text = textElement(id + ':label', label, loop ? x + 40 : (x + end) / 2, y - 9 - label.split('\n').length * 9, 14);
      message.push(text);
      text.groupIds = arrow.groupIds = [id + ':group'];
    }
    if (loop) y += 32;
    return message;
  });
  const lines = Array.from(shapes.values(), shape => {
    const [x] = shapeCenter(shape);
    const start = shape.y + shape.height;
    const height = y + 48 - start;
    return [{
      ...roughElement(shape.id + ':life', 'line', x, start, 0, height, '#94a3b8'),
      points: [[0, 0], [0, height]], strokeStyle: 'dashed', strokeWidth: 1,
    }];
  });
  return [...lines, ...messages];
}

function bounds(elements) {
  const left = Math.min(...elements.map(e => e.x));
  const top = Math.min(...elements.map(e => e.y));
  const right = Math.max(...elements.map(e => e.x + e.width));
  const bottom = Math.max(...elements.map(e => e.y + e.height));
  return { left, top, right, bottom };
}

export function renderLayoutScene(scene) {
  const nodes = scene.nodes.map((node, index) => ({
    id: 'node-' + index, label: [node.label, node.detail].filter(Boolean).join('\n'),
    marker: ['start', 'end'].includes(node.kind) ? node.kind : undefined,
    shape: ['start', 'end'].includes(node.kind) ? 'ellipse' : node.shape === 'diamond' ? 'diamond'
      : node.shape === 'ellipse' || (!node.shape && node.kind === 'client') ? 'ellipse' : 'rectangle',
    square: node.shape === 'rect', muted: node.emphasis === 'muted',
    color: node.emphasis === 'primary' ? 'blue' : node.emphasis === 'critical' ? 'red'
      : node.kind === 'data' ? 'teal' : node.kind === 'async' ? 'purple' : 'neutral',
  }));
  const ids = new Map(scene.nodes.map((node, i) => [node.id, nodes[i].id]));
  const edges = scene.edges.map(edge => ({
    from: ids.get(edge.from), to: ids.get(edge.to), label: edge.label,
    dashed: ['async', 'optional'].includes(edge.kind), directed: scene.type !== 'mindmap',
  }));
  const parts = planDiagram({ nodes, edges, direction: scene.constraints.direction, layout: scene.type, requireTree: scene.type === 'mindmap' }, []);
  const decorations = [];
  scene.groups.forEach((group, index) => {
    const members = parts.slice(0, nodes.length).filter((_, i) => scene.nodes[i].group === group.id);
    if (!members.length) return;
    const id = 'group-' + index;
    const { left, top, right, bottom } = bounds(members.flat());
    const caption = textElement(id + ':label', wrapLabel(group.label, Math.max(8, (right - left) / 14)), (left + right) / 2, top - 28, 14);
    const area = roughElement(id, 'rectangle', left - 20, caption.y - 12, right - left + 40, bottom - caption.y + 32, '#b6c7de');
    area.backgroundColor = '#f5f8fc';
    area.roundness = { type: 3 };
    for (const element of [...members.flat(), area, caption]) element.groupIds.push(id + ':members');
    decorations.push(area, caption);
  });
  const elements = [...decorations, ...parts.flat()];
  const { left, top, right, bottom } = bounds(elements);
  if (scene.title) {
    const title = textElement('diagram-title', wrapLabel(scene.title, Math.max(16, (right - left) / 22)), (left + right) / 2, 0, 22);
    title.y = top - title.height - 54;
    elements.unshift(title);
  }
  let y = bottom + 64;
  scene.cards.forEach((card, index) => {
    const label = [card.title, ...card.items.map(item => '• ' + item)].join('\n');
    const note = textElement('card-' + index, wrapLabel(label, Math.max(20, (right - left) / 15)), 0, 0, 15);
    Object.assign(note, { x: left, y, textAlign: 'left', strokeColor: '#526174' });
    y += note.height + 32;
    elements.push(note);
  });
  for (const element of elements) element.roughness = 0;
  return { elements, files: {}, appState: { viewBackgroundColor: '#ffffff' } };
}
