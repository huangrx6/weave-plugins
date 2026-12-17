// Components of a diagram share one coordinate system and remain individually
// editable. A layer is a grouping, not necessarily a dependency or a sequence.
const top = 1.92,
  height = 4.6;
const center = { align: 'center', bold: true };
const gap = 0.12;

export function pointLimit(slots) {
  return diagramKind('points', slots) === 'layers' ? 6 : 4;
}

export function diagramKind(proto, s) {
  if (proto === 'points' && Array.isArray(s.items) && s.items.length) {
    if (s.items.some((it) => Array.isArray(it?.nodes) && it.nodes.length)) return 'layers';
    if (s.heading) return 'branches';
  }
  if (proto === 'process' && Array.isArray(s.steps) && s.steps.some((v) => v?.output)) return 'handoff';
}

function label(ctx, key, value, x, y, w, h, fill, pt) {
  ctx.text(key, value, x, y, w, h, ctx.fit(value, w - 0.16, h - 0.09, pt, 14), {
    ...center,
    fill: { color: fill },
    background: fill,
    color: ctx.onColor(fill),
  });
}

function layers(ctx, span) {
  const { M, L, s, C, units, blendHex, text, shape } = ctx;
  const rows = s.items;
  const left = Math.min(2.36, Math.max(1.52, ...rows.map((v) => units(v.heading) * 0.26 + 0.32)));
  const right = rows.some((v) => v.body)
    ? Math.min(L * 0.33, Math.max(L * 0.22, ...rows.map((v) => units(v.body || '') * 0.135)))
    : 0;
  // Only the rows that need a second line borrow height from shorter rows.
  const weights = rows.map(({ nodes = [], body }) =>
    nodes.some((v) => String(v).includes('｜')) || units(body || '') > 14 ? 1.36 : 1,
  );
  const free = span - gap * (rows.length - 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  let y = top;
  rows.forEach(({ heading, nodes = [], body }, i) => {
    const rowHeight = (free * weights[i]) / sum;
    const tone = blendHex(C.primary, C.text, 0.34 * (1 - i / rows.length));
    label(ctx, 'layer-' + i, heading, M, y, left, rowHeight, tone, 19);
    // Give long labels extra room while retaining a readable minimum in each lane.
    const demand = nodes.map((v) => Math.max(4, Math.min(12, Math.max(...String(v).split('｜').map(units)))));
    const total = demand.reduce((a, b) => a + b, 0);
    const width = L - left - gap - (body && nodes.length ? right + gap : 0);
    let x = M + left + gap;
    nodes.forEach((v, j) => {
      const w = (width - (nodes.length - 1) * gap) * (0.56 / nodes.length + (0.44 * demand[j]) / total);
      const fill = blendHex(C.bg, C.primary, i % 2 ? 0.092 : 0.045);
      const caption = String(v).replace('｜', '\n');
      text(
        'node-' + i + '-' + j,
        caption,
        x,
        y,
        w,
        rowHeight,
        ctx.fit(caption, w - 0.16, rowHeight - 0.08, nodes.length > 3 ? 16 : 19, 14),
        {
          ...center,
          color: ctx.accent,
          background: fill,
          fill: { color: fill },
          line: { color: blendHex(C.bg, C.primary, 0.3), width: 0.65 },
        },
      );
      x += w + gap;
    });
    if (body) {
      const w = M + L - x;
      shape('detail-' + i + '-badge', x, y, w, rowHeight, C.surface);
      text('item-label-' + i, body, x + 0.13, y + 0.035, w - 0.26, rowHeight - 0.07, 17);
    }
    y += rowHeight + gap;
  });
}

// A shared subject connects to parallel branches. No implied ordering.
export function branches(ctx, span = height) {
  const { M, L, C, s, shape, text, rule } = ctx;
  const rows = ctx.proto === 'points' ? s.items : s.bullets.map((body) => ({ body }));
  const root = Math.min(L * 0.34, Math.max(L * 0.2, ctx.units(s.heading) * 0.2 + 0.26));
  const trunk = M + root + 0.38,
    x = trunk + 0.39;
  const pitch = span / rows.length;
  const mid = top + span / 2;
  const ink = ctx.blendHex(C.primary, C.bg, 0.32);
  rule(M + root, mid - 0.013, trunk - M - root, ink, 0.026);
  if (rows.length > 1) shape('trunk-badge', trunk - 0.013, top + pitch / 2, 0.026, span - pitch, ink);
  const h = Math.min(span, Math.max(1.48, ctx.units(s.heading) * 0.104));
  label(ctx, 'hub', s.heading, M, mid - h / 2, root, h, C.primary, 25);
  rows.forEach(({ heading, body }, i) => {
    const y = top + pitch * i,
      cy = y + pitch / 2;
    rule(trunk, cy - 0.013, x - trunk, ink, 0.026);
    shape('link-' + i + '-badge', x - 0.062, cy - 0.062, 0.124, 0.124, C.primary, 'ellipse');
    const w = M + L - x - 0.24;
    if (i) rule(x + 0.22, y, w);
    const hasBoth = body && heading;
    const cap = hasBoth ? Math.min(0.59, pitch * 0.42) : pitch - 0.12;
    text(
      'item-head-' + i,
      heading || body,
      x + 0.23,
      y + (hasBoth ? 0.04 : 0.06),
      w,
      cap,
      heading ? 21 : 20,
      { bold: !!heading, color: heading ? ctx.accent : C.text },
    );
    if (hasBoth) text('item-label-' + i, body, x + 0.23, y + cap + 0.045, w, pitch - cap - 0.09, 18);
  });
}

export function handoff(ctx, span = height) {
  const { M, L, C, s, text, shape, onColor, blendHex } = ctx;
  const n = s.steps.length;
  const cols = n > 5 ? 3 : n;
  const compact = n > cols;
  const width = (L + gap) / cols - gap;
  const h = compact ? (span - 0.18) / 2 : span;
  const outputs = s.steps.some((v) => v.output);
  const head = compact ? 0.56 : 0.82;
  const foot = outputs ? (compact ? 0.52 : 0.82) : 0;
  s.steps.forEach(({ heading, step, detail, output }, i) => {
    const x = M + (i % cols) * (width + gap),
      y = top + Math.floor(i / cols) * (h + 0.18);
    const fill = blendHex(C.primary, C.text, 0.42 * (1 - i / n));
    const title = step && /^\d+[.、]?$/.test(step) ? step + '  ' + heading : heading;
    const owner = title === heading ? step : '';
    shape('arrow-' + i + '-badge', x, y, width, head, fill, 'chevron');
    text(
      'step-head-' + i,
      title,
      x + head * 0.28,
      y + 0.035,
      width - head * 0.56,
      head - 0.07,
      cols > 4 ? 18 : 21,
      { ...center, background: fill, color: onColor(fill) },
    );
    const a = y + head + 0.09,
      b = y + h - foot - (foot ? 0.09 : 0);
    shape('phase-' + i + '-badge', x, a, width, b - a, blendHex(C.bg, C.primary, 0.055));
    const block = owner && detail ? (b - a) * 0.34 : 0;
    if (owner)
      text(
        'step-index-' + i,
        owner,
        x + 0.09,
        a + 0.03,
        width - 0.18,
        (block || b - a) - 0.06,
        compact ? 15 : 20,
        { ...center, color: ctx.accent },
      );
    if (detail)
      text(
        'step-detail-' + i,
        detail,
        x + 0.12,
        a + block + 0.035,
        width - 0.24,
        b - a - block - 0.07,
        compact ? 15 : 18,
        { align: 'center' },
      );
    if (output) {
      const dy = y + h - foot;
      shape('result-' + i + '-badge', x, dy, width, foot, blendHex(C.bg, C.primary, 0.14));
      text('step-output-' + i, output, x + 0.08, dy + 0.04, width - 0.16, foot - 0.08, 17, {
        ...center,
        color: ctx.accent,
      });
    }
  });
}

export function drawDiagram(ctx, kind) {
  const { M, L, C, s, plan, text, shape } = ctx;
  plan.layout = 'diagram-' + kind;
  shape('diagram', M, top, L, height, C.bg);
  const span = height - (String(s.note || '').trim() ? 0.72 : 0);
  const draw = { layers, branches, handoff }[kind];
  draw(ctx, span);
  if (span < height) {
    shape('note-band-badge', M, top + span + 0.12, L, 0.6, C.surface);
    text('diagram-note', s.note, M + 0.15, top + span + 0.15, L - 0.3, 0.54, 16, {
      bold: true,
      color: ctx.accent,
    });
  }
}
