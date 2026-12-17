import { tree, hierarchy } from './vendor/d3-tree.mjs';
// Native, editable shapes and text. Structural connectors stay behind labels.
export function businessGraphic(ctx, block, prefix, { x, y, w, h }) {
  const { shape, text, rule, accent, C, onColor, blendHex, units } = ctx;
  const { kind, rows, title } = block;
  const n = rows.length;
  const soft = blendHex(C.bg, accent, 0.12);
  const edge = blendHex(C.bg, accent, 0.48);
  const link = (id, x, y, w, h) => shape(prefix + id + '-badge', x, y, w, h, edge);
  const dot = (id, cx, cy, r = 0.064) =>
    shape(prefix + id + '-badge', cx - r, cy - r, r * 2, r * 2, accent, 'ellipse');
  const label = (id, v, x, y, w, h, size, opts = {}) =>
    text(prefix + id, v, x, y, w, h, size, { bold: true, align: 'center', ...opts });
  const filled = (fill) => ({ fill: { color: fill }, background: fill, color: onColor(fill) });
  if (kind === 'handoff') {
    // Each exchange has its own direction, even when two roles swap sides.
    const pitch = h / n,
      side = Math.min(
        w * 0.3,
        Math.max(w * 0.2, ...rows.flatMap((r) => [r[0], r[2]].map((v) => units(v) * 0.255 + 0.18))),
      );
    rows.forEach(([from, artifact, to], i) => {
      const cy = y + pitch * (i + 0.5),
        bh = Math.min(0.82, pitch - 0.13),
        left = x + side + 0.16;
      label('from-' + i, from, x, cy - bh / 2, side, bh, 20, filled(C.text));
      label('to-' + i, to, x + w - side, cy - bh / 2, side, bh, 20, { fill: { color: soft }, color: accent });
      const span = w - 2 * side - 0.32;
      label('artifact-' + i, artifact, left, cy - bh / 2, span, bh - 0.2, 18, { bold: false });
      rule(left, cy + bh / 2 - 0.06, span - 0.23, edge, 0.025);
      shape(
        prefix + 'arrow-' + i + '-badge',
        left + span - 0.22,
        cy + bh / 2 - 0.15,
        0.22,
        0.2,
        accent,
        'chevron',
      );
    });
    return;
  }
  if (kind === 'decision') {
    const root = w * 0.25,
      spine = x + root + 0.28,
      xx = spine + 0.28;
    const pitch = h / n,
      mid = y + h / 2,
      side = x + w - xx;
    link('stem', x + root, mid - 0.015, n === 3 ? 0.21 : 0.26, 0.03);
    link('fork', spine - 0.015, y + pitch / 2, 0.03, h - pitch);
    const bh = Math.min(1.25, h * 0.75);
    label('question', title, x, mid - bh / 2, root, bh, 21, filled(C.text));
    rows.forEach(([condition, result], i) => {
      const cy = y + pitch * (i + 0.5);
      link('arm-' + i, spine, cy - 0.015, 0.24, 0.03);
      dot('joint-' + i, spine, cy);
      const line = Math.min(0.55, pitch * 0.43);
      label('condition-' + i, condition, xx, cy - line, side, line, 20, { color: accent, align: 'left' });
      label('outcome-' + i, result, xx, cy, side, Math.min(0.82, pitch * 0.5 - 0.025), 18, {
        bold: false,
        align: 'left',
        valign: 'top',
      });
    });
    return;
  }
  // A topic with independent dimensions. Balance the two sides around a central disc.
  const cx = x + w / 2,
    cy = y + h / 2,
    d = Math.min(w * 0.225, h * 0.74, 2.25),
    inset = d / 2 + Math.min(0.84, w * 0.065);
  const span = w / 2 - inset,
    rootW = d * 0.82;
  for (const sign of [-1, 1]) {
    const group = rows.slice(sign < 0 ? 0 : Math.ceil(n / 2), sign < 0 ? Math.ceil(n / 2) : n);
    const step = h / group.length,
      xx = sign < 0 ? x : cx + inset,
      track = cx + sign * (inset - 0.18);
    const rim = cx + (sign * d) / 2;
    const trim = group.length === 1 ? 0.07 : 0.016;
    link(
      'axis' + sign,
      Math.min(rim, track) + (sign < 0 ? trim : 0),
      cy - 0.013,
      Math.abs(track - rim) - trim,
      0.026,
    );
    if (group.length > 1) link('rail' + sign, track - 0.013, y + step / 2, 0.026, h - step);
    group.forEach(([name, detail], i) => {
      const center = y + (i + 0.5) * step,
        key = (sign < 0 ? 'left-' : 'right-') + i;
      dot(key, track, center);
      const align = sign < 0 ? 'right' : 'left',
        cap = Math.min(0.55, step * 0.4);
      label(key + '-label', name, xx, center - cap, span, cap, 21, { align, color: accent });
      label(key + '-detail', detail, xx, center, span, Math.min(0.9, step * 0.5 - 0.025), 17, {
        align,
        bold: false,
        valign: 'top',
      });
    });
  }
  shape(prefix + 'core-badge', cx - d / 2, cy - d / 2, d, d, C.text, 'ellipse');
  label('core', title, cx - rootW / 2, cy - d * 0.31, rootW, d * 0.62, 22, {
    color: onColor(C.text),
    background: C.text,
  });
}

// D3 computes a tidy, ordered tree. Group labels, terminals and connectors are
// independent Office objects. Repeated group keys merge only for explicit trees.
export function branchGraphic(ctx, b, key, box) {
  const { x, y, w, h } = box,
    { C, accent, shape, text, blendHex, onColor, units } = ctx;
  const groups = [];
  for (const [name, value] of b.rows) {
    let group = b.kind === 'tree' && groups.find((g) => g.name === name);
    if (!group) {
      group = { name, children: [] };
      groups.push(group);
    }
    group.children.push({ name: value });
  }
  const root = tree()
    .size([h, w])
    .separation((a, b) => (a.parent === b.parent ? 1 : 1.24))(hierarchy({ name: b.title, children: groups }));
  if (
    b.kind === 'tree' &&
    groups.length > 1 &&
    groups.length <= 4 &&
    groups.length === b.rows.length &&
    h >= 3.8 &&
    w >= 9 &&
    ctx.s.variant !== 'rows' &&
    (ctx.s.variant === 'columns' || ctx.s.rhythm !== 'brief')
  ) {
    // A shallow taxonomy is easier to read from the top down.
    const rw = Math.max(3, Math.min(w * 0.72, units(b.title) * 0.45 + 0.7)),
      mid = x + w / 2;
    const band = h * 0.23,
      join = y + band + h * 0.1,
      ty = join + h * 0.1;
    const centers = root.children.map((n) => x + (w * n.x) / h);
    const ink = blendHex(C.bg, accent, 0.5);
    shape(key + 'stem-badge', mid - 0.015, y + band, 0.03, h * 0.1, ink);
    shape(key + 'bar-badge', centers[0], join, centers.at(-1) - centers[0], 0.03, ink);
    text(key + 'root', b.title, mid - rw / 2, y, rw, band, 28, {
      fill: { color: accent },
      color: onColor(accent),
      background: accent,
      bold: true,
      align: 'center',
    });
    const width = Math.min(w / groups.length - 0.18, 2 * (centers[0] - x) - 0.08);
    groups.forEach((g, i) => {
      const cx = centers[i],
        xx = cx - width / 2;
      shape(key + 'arm-' + i + '-badge', cx - 0.015, join + 0.03, 0.03, h * 0.1 - 0.03, ink);
      shape(key + 'join-' + i + '-badge', cx - 0.075, ty - 0.09, 0.15, 0.15, accent, 'ellipse');
      text(key + 'group-' + i, g.name, xx, ty + 0.12, width, h * 0.24, 33, {
        bold: true,
        color: accent,
        align: 'center',
      });
      text(key + 'item-' + i, g.children[0].name, xx, ty + 0.12 + h * 0.24, width, h * 0.29, 22, {
        align: 'center',
        valign: 'top',
      });
    });
    return;
  }
  const centers = root.leaves().map(n => n.x);
  const pitch = Math.min(2*centers[0], 2*(h-centers.at(-1)), ...centers.slice(1).map((v,i) => v-centers[i])),
    rowH = Math.min(1.34, pitch * 0.85);
  const split = b.kind === 'decision',
    gap = Math.max(0.38, w * 0.059);
  const width0 = Math.max(0.19 * w, Math.min(0.27 * w, units(b.title) * 0.31 + 0.45));
  const width1 = Math.max(
    0.18 * w,
    Math.min(w * (split ? 0.325 : 0.26), Math.max(...groups.map((g) => units(g.name))) * 0.31 + 0.34),
  );
  const widths = [width0, width1, w - width0 - width1 - 2 * gap];
  const lefts = [x, x + width0 + gap, x + width0 + width1 + gap * 2];
  const shade = blendHex(C.bg, accent, 0.11),
    wire = blendHex(C.bg, accent, 0.54);
  const connect = (id, x, y, w, h) => shape(key + id + '-badge', x, y, w, h, wire);
  root.descendants().forEach((node, i) => {
    const level = node.depth,
      left = lefts[level],
      width = widths[level],
      cy = y + node.x;
    const bh = level ? rowH : Math.min(2.05, h * 0.8);
    const bg = level === 0 ? accent : level === 1 ? shade : C.bg;
    const color = level === 0 ? onColor(bg) : level === 1 ? accent : C.text;
    const inset = level === 2 ? 0.09 : 0;
    text(
      key + 'node-' + i,
      node.data.name,
      left + inset,
      cy - bh / 2,
      width - inset,
      bh,
      level === 0 ? 29 : level === 1 ? 23 : 21,
      {
        align: level === 2 ? 'left' : 'center',
        bold: level !== 2,
        color,
        background: bg,
        ...(level < 2 ? { fill: { color: bg } } : {}),
      },
    );
    if (!node.children) return;
    const mid = left + width + gap / 2,
      first = node.children[0].x,
      last = node.children.at(-1).x;
    connect('lead-' + i, left + width, cy - 0.016, gap / 2, 0.032);
    if (last > first) connect('stem-' + i, mid - 0.016, y + first, 0.032, last - first);
    node.children.forEach((child, j) => {
      connect('arm-' + i + '-' + j, mid, y + child.x - 0.016, gap / 2, 0.032);
      if (level === 1)
        shape(
          key + 'point-' + i + '-' + j + '-badge',
          mid - 0.065,
          y + child.x - 0.065,
          0.13,
          0.13,
          accent,
          'ellipse',
        );
    });
  });
}
