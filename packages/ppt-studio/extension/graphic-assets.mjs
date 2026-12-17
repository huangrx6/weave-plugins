import designs from './vendor/antv-shapes.mjs';

export const graphicKinds = {
  pyramid: ['层级金字塔', '层级 | 说明（从顶层到底层，3–5 层）'],
  funnel: ['筛选漏斗', '阶段 | 通过条件（逐步筛选，3–5 步，非定量）'],
  cycle: ['闭环', '环节 | 动作（3–5 步，末步回到起点）'],
  network: ['架构依赖图', '起点 | 终点（方向不可互换，同名节点自动合并）'],
};

// Coordinates relative to the object's own bounds. PowerPoint receives a
// closed DrawingML path, not SVG artwork or a bitmap with text baked in.
function polygon(ctx, name, path, fill) {
  const axes = [0, 1].map((k) => path.map((p) => p[k]));
  const [x, y] = axes.map((a) => Math.min(...a));
  const [w, h] = axes.map((a) => Math.max(...a) - Math.min(...a));
  ctx.shape(name, x, y, w, h, fill, 'custGeom');
  ctx.plan.elements.at(-1).options.points = [
    ...path.map(([a, b]) => ({ x: a - x, y: b - y })),
    { close: true },
  ];
}

function network(ctx, b, key, box) {
  const { plan, s, C, accent, text, blendHex, shape, onColor, fit } = ctx;
  const { x, y, w, h } = box;
  const geom = b.geometry;
  if (!geom || geom.key !== JSON.stringify(b.rows)) {
    plan.layoutError = '保存后计算架构连线';
    text(key + 'pending', plan.layoutError, x, y, w, h, 20);
    return;
  }
  const layouts = ['right', 'down']
    .map((direction) => {
      const graph = geom[direction];
      const sx = Math.min(w / graph.w, (h / graph.h) * 2.85),
        sy = Math.min(h / graph.h, sx * 1.85);
      const size = Math.min(
        ...graph.nodes.map((n) => fit(n.name, n.w * sx - 0.1, n.h * sy - 0.06, 23, 10, 2)),
      );
      return { direction, graph, sx, sy, size, quality: size + (3 * sy * graph.h) / h };
    })
    .sort((a, b) => b.quality - a.quality);
  const preferred = { columns: 'right', rows: 'down' }[s.variant];
  const { direction, graph, sx, sy, size } = layouts.find((l) => l.direction === preferred) || layouts[0];
  if (size < 14) {
    plan.layoutError = '架构节点空间不足，请精简节点名称、换方向或拆分子系统';
    return;
  }
  const offset = y + (h - graph.h * sy) / 2;
  const point = ([a, b]) => [x + (w - graph.w * sx) / 2 + a * sx, offset + b * sy];
  const wire = blendHex(C.bg, accent, 0.82);
  plan.networkDirection = direction;
  // A small break on the horizontal stroke distinguishes crossings from junctions.
  const vertical = graph.edges.flatMap((edge) =>
    edge.slice(1).flatMap((end, j) => {
      const [x1, y1] = point(edge[j]),
        [x2, y2] = point(end);
      return x1 === x2 ? [{ x: x1, top: Math.min(y1, y2), bottom: Math.max(y1, y2) }] : [];
    }),
  );
  graph.edges.forEach((edge, i) => {
    const pts = edge.map(point);
    for (let j = 1; j < pts.length; j++) {
      const [a, b] = pts[j - 1],
        [c, d] = pts[j];
      const dx = c - a,
        dy = d - b,
        len = Math.hypot(dx, dy);
      if (len < 0.0001) continue;
      const tip = j === pts.length - 1 ? Math.min(0.13, len * 0.75) : 0,
        ux = dx / len,
        uy = dy / len;
      const endX = c - tip * ux,
        endY = d - tip * uy;
      const keyPart = key + 'edge-' + i + '-' + j;
      if (dx) {
        const start = Math.min(a, endX),
          end = Math.max(a, endX);
        const breaks = vertical
          .filter((v) => b > v.top && b < v.bottom && v.x > start && v.x < end)
          .map((v) => v.x)
          .sort((p, q) => p - q);
        let last = start;
        for (const [k, stop] of [...breaks, end].entries()) {
          const right = stop === end ? stop : stop - 0.065;
          if (right > last) shape(keyPart + '-' + k + '-badge', last, b - 0.015, right - last, 0.03, wire);
          last = stop + 0.065;
        }
      } else shape(keyPart + '-badge', a - 0.015, Math.min(b, endY), 0.03, Math.abs(b - endY), wire);
      if (tip)
        polygon(
          ctx,
          key + 'arrow-' + i + '-badge',
          [
            [c, d],
            [endX + 0.6 * tip * uy, endY - 0.6 * tip * ux],
            [endX - 0.6 * tip * uy, endY + 0.6 * tip * ux],
          ],
          wire,
        );
    }
  });
  const targets = new Set(b.rows.map((r) => r[1]));
  const sources = new Set(b.rows.map((r) => r[0]));
  graph.nodes.forEach(({ name, x: a, y: b, w: width, h: height }, i) => {
    const [l, t] = point([a, b]);
    const fill = !targets.has(name) ? accent : !sources.has(name) ? C.text : blendHex(C.bg, accent, 0.12);
    text(key + 'service-' + i, name, l, t, width * sx, height * sy, size, {
      align: 'center',
      bold: true,
      background: fill,
      fill: { color: fill },
      color: onColor(fill),
      floor: 14,
    });
  });
}

export function drawGraphic(ctx, b, key, box) {
  if (b.kind === 'network') return network(ctx, b, key, box);
  const { x, y, w, h } = box;
  const { C, text, accent, blendHex, onColor } = ctx;
  const cycle = b.kind === 'cycle',
    n = b.rows.length,
    step = h / n;
  const shapes = designs[cycle ? 'circular' : b.kind].profiles[n];
  const mirror = ctx.s.variant === 'left';
  const dx = Math.min(w * 0.45, h * (cycle ? 1 : 1.32));
  const ax = mirror ? x + w - dx : x;
  const left = mirror ? x : x + dx + 0.4;
  const room = w - dx - 0.4;
  const diameter = Math.min(dx, h);
  const hues = [
    accent,
    blendHex(accent, C.secondary, 0.6),
    C.secondary,
    blendHex(C.secondary, C.text, 0.6),
    C.text,
  ];
  const colors = b.rows.map((_, i) => hues[Math.round((i * 4) / (n - 1))]);
  shapes.forEach((path, i) => {
    const points = path.map(([a, b]) =>
      cycle
        ? [ax + dx / 2 + (a - 0.5) * diameter, y + h / 2 + (b - 0.5) * diameter]
        : [ax + a * dx, y + b * h],
    );
    polygon(ctx, key + 'segment-' + i + '-badge', points, colors[i]);
    const [cx, cy] = [0, 1].map(
      (k) => (Math.max(...points.map((p) => p[k])) + Math.min(...points.map((p) => p[k]))) / 2,
    );
    const angle = (Math.PI * 2 * (i + 0.5)) / n - 0.045;
    const mx = cycle ? ax + dx / 2 + Math.sin(angle) * diameter * 0.416 : cx;
    const my = cycle ? y + h / 2 - Math.cos(angle) * diameter * 0.416 : cy;
    const d = Math.min(0.49, cycle ? diameter * 0.127 : step * 0.48);
    text(key + 'index-' + i, String(i + 1), mx - d / 2, my - d / 2, d, d, 21, {
      align: 'center',
      bold: true,
      color: onColor(colors[i]),
      background: colors[i],
    });
  });
  if (cycle && b.title)
    text(key + 'core', b.title, ax + (dx - diameter * 0.5) / 2, y + h / 2 - 0.52, diameter * 0.5, 1.04, 25, {
      align: 'center',
      bold: true,
      lines: 2,
    });
  const labelWidth = Math.min(room * 0.4, Math.max(1.32, ...b.rows.map((r) => ctx.units(r[0]) * 0.3 + 0.12)));
  b.rows.forEach(([heading, detail], i) => {
    const top = y + i * step;
    const tone = colors[i];
    text(key + 'order-' + i, String(i + 1).padStart(2, '0'), left, top, 0.48, step, 18, {
      face: ctx.F.latin,
      color: tone,
      bold: true,
    });
    text(key + 'name-' + i, heading, left + 0.59, top, labelWidth, step, 22, { bold: true });
    text(key + 'detail-' + i, detail, left + 0.76 + labelWidth, top, room - 0.76 - labelWidth, step, 18, {
      color: C.muted,
    });
  });
}
