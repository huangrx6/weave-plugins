// JSON only. Consumers can use the same semantic graph without importing Node,
// Excalidraw, the Python emitter or any of the plugin's persistence code.
export const diagramTypes = ['architecture', 'dependency', 'flow', 'state', 'sequence', 'network', 'mindmap'];
const idPattern = /^[a-zA-Z0-9_.:-]{1,100}$/;
const kinds = ['client', 'service', 'data', 'async', 'security', 'external', 'plain'];
const text = (value, limit = 240) => typeof value === 'string' && value.trim() && value.length <= limit;
const only = (obj, fields) => obj && typeof obj === 'object' && Object.keys(obj).every(key => fields.includes(key));

// Preserve richer specifications for the full emitter. Never silently drop a
// requested port, library icon, custom palette or showcase quality check.
export function supportsNativeLayout({ spec, colors, library, preset, quality }) {
  if (colors || library !== undefined || (preset && preset !== 'fit') || quality === 'showcase') return false;
  return only(spec, ['type', 'title', 'direction', 'nodes', 'edges', 'groups', 'cards', 'style', 'visual', 'intent'])
    && (!spec.visual || spec.visual === 'editorial')
    && only(spec.style ?? {}, ['fill', 'line', 'edges', 'corners'])
    && [undefined, 'solid'].includes(spec.style?.fill)
    && [undefined, 'straight'].includes(spec.style?.line)
    && [undefined, 'rounded'].includes(spec.style?.edges)
    && [undefined, 'round'].includes(spec.style?.corners)
    && Array.isArray(spec.nodes) && spec.nodes.every(node =>
      only(node, ['id', 'kind', 'label', 'shape', 'detail', 'group', 'emphasis'])
      && [undefined, 'rect', 'round', 'ellipse', 'diamond'].includes(node.shape) && idPattern.test(node.id))
    && Array.isArray(spec.edges) && spec.edges.every(edge => only(edge, ['id', 'from', 'to', 'label', 'kind']))
    && Array.isArray(spec.groups ?? []) && (spec.groups ?? []).every(group => only(group, ['id', 'label']))
    && Array.isArray(spec.cards ?? []) && (spec.cards ?? []).every(card => only(card, ['title', 'items']));
}

export function createLayoutScene(spec) {
  const { type, title = '', groups = [], cards = [], nodes, edges } = spec;
  const direction = spec.direction ?? (['architecture', 'state', 'mindmap', 'sequence'].includes(type) ? 'LR' : 'TB');
  if (!diagramTypes.includes(type) || !['LR', 'TB'].includes(direction)
      || !Array.isArray(nodes) || !nodes.length || nodes.length > 200 || !Array.isArray(edges) || edges.length > 400
      || !Array.isArray(groups) || groups.length > nodes.length || !Array.isArray(cards) || cards.length > 20
      || typeof title !== 'string' || title.length > 120) throw new Error('图形类型、方向或规模无效');
  const regions = new Set();
  for (const group of groups) {
    if (!text(group.id, 100) || !text(group.label, 100) || regions.has(group.id)) throw new Error('分组名称或标识无效');
    regions.add(group.id);
  }
  for (const card of cards) {
    if (!text(card.title) || !Array.isArray(card.items) || card.items.length > 32 || !card.items.every(item => text(item, 500))) {
      throw new Error('说明卡内容无效');
    }
  }
  const byId = new Map();
  for (const node of nodes) {
    if (typeof node.id !== 'string' || !idPattern.test(node.id) || byId.has(node.id) || !text(node.label)
        || (node.detail !== undefined && !text(node.detail, 500)) || (node.group !== undefined && !regions.has(node.group))
        || ![undefined, 'normal', 'primary', 'critical', 'muted'].includes(node.emphasis)
        || !(kinds.includes(node.kind) || (type === 'state' && ['start', 'end'].includes(node.kind)))) {
      throw new Error('节点标识、名称、类型或分组无效');
    }
    byId.set(node.id, node);
  }
  const edgeIds = new Set();
  for (const edge of edges) {
    const start = byId.get(edge.from), end = byId.get(edge.to);
    if (!start || !end || (edge.id !== undefined && (!text(edge.id, 100) || edgeIds.has(edge.id)))
        || (edge.label !== undefined && !text(edge.label)) || ![undefined, 'sync', 'data', 'async', 'optional'].includes(edge.kind)) {
      throw new Error('连线端点、标识、标签或类型无效');
    }
    edgeIds.add(edge.id);
    if (start.kind === 'end' || end.kind === 'start') throw new Error('初始状态只能发出连线，终止状态只能接收连线');
    if (start === end && !['sequence', 'state'].includes(type)) throw new Error('只有状态图和时序图支持自环');
  }
  return { version: 1, type, title, nodes, edges, groups, cards, constraints: { direction } };
}

// Only the optional desktop export has these tighter limits. Keep larger
// boards editable, and reject a bad export before starting a save or playback.
export function createDesktopLayoutScene(spec) {
  const scene = createLayoutScene(spec);
  const { type, nodes, edges, groups, cards } = scene;
  if (nodes.length > 18 || edges.length > 32 || groups.length > 6
      || new TextEncoder().encode(JSON.stringify(scene)).length > 24 * 1024) {
    throw new Error('场景超出桌面图解限制，请拆分后重试');
  }
  if (type === 'sequence' && (nodes.length > 10 || edges.length > 30)) {
    throw new Error('桌面时序图最多支持 10 个参与者和 30 条消息');
  }
  function check(value, limit, field) {
    if (Array.from(value).length > limit) throw new Error(`桌面图解中${field}最多支持 ${limit} 个字符`);
  }
  const groupLabels = new Map(groups.map(g => [g.id, g.label]));
  for (const group of groups) check(group.label, 36, '分组名称');
  for (const node of nodes) {
    const marker = node.kind === 'start' || node.kind === 'end';
    check(node.label, marker ? 34 : 36, marker ? '起止标记名称' : '节点名称');
    // The desktop renders the participant's group and detail in one field.
    const group = type === 'sequence' && groupLabels.get(node.group);
    check([group, node.detail].filter(Boolean).join(' · '), 64, group ? '参与者分组和详情合计' : '节点详情');
  }
  const loops = new Set();
  for (const edge of edges) {
    if (edge.label) check(edge.label, 26, '连线标签');
    if (type === 'state' && edge.from === edge.to) {
      if (loops.has(edge.from)) throw new Error('桌面状态图每个节点最多支持一条自环');
      loops.add(edge.from);
    }
  }
  check(cards.flatMap(c => [c.title, ...c.items]).join(' · '), 78, '说明卡合计');
  return scene;
}
