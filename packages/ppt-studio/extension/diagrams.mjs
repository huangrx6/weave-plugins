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
  if (proto === 'quote' && Array.isArray(s.items) && s.items.length) return 'annotations';
  if (proto === 'process' && Array.isArray(s.steps)) {
    if (
      s.steps.length >= 2 &&
      s.steps.length <= 5 &&
      s.steps.every((v) => v?.when && v.step) &&
      new Set(s.steps.map((v) => v.step)).size <= 3
    )
      return 'relay';
    if (s.steps.some((v) => v?.output || v?.when)) return 'handoff';
  }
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
  s.steps.forEach(({ heading, step, detail, output, when }, i) => {
    const x = M + (i % cols) * (width + gap),
      y = top + Math.floor(i / cols) * (h + 0.18);
    const fill = blendHex(C.primary, C.text, 0.42 * (1 - i / n));
    const title = step && /^\d+[.、]?$/.test(step) ? step + '  ' + heading : heading;
    const owner = [title === heading ? step : '', when].filter(Boolean).join('  ');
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

// Anchor a marginal comment to an exact substring of the quotation, in reading order.
// Leave the actual quote in one text box so it can be copied verbatim.
function annotations(ctx, span) {
  const { s, M, L, C, text, shape, units, rule, blendHex } = ctx;
  const quote = String(s.quote || '');
  const annotations = s.items;
  const n = annotations.length;
  const scale = Math.max(1, units(quote));
  const size = ctx.fit(quote, L - 0.32, 0.88, 34, 14, 1);
  const per = Math.min((L - 0.32) / scale, size / 72);
  const origin = M + (L - scale * per) / 2;
  text('speaker', [s.author, s.role].filter(Boolean).join('   /   '), M, top, L, 0.39, 16, {
    align: 'center',
    color: C.muted,
  });
  text('quote', quote, M, top + 0.43, L, 0.9, size, { ...center, lines: 1 });
  const width = L / n;
  let cursor = 0;
  annotations.forEach(({ heading, body }, i) => {
    const k = quote.indexOf(heading, cursor);
    const x = M + width * i;
    const anchor = x + width / 2;
    const ink = i % 2 ? C.text : ctx.accent;
    if (k >= 0) {
      const start = origin + units(quote.slice(0, k)) * per;
      const w = units(heading) * per;
      const mid = start + w / 2;
      cursor = k + heading.length;
      const y = top + 1.32;
      rule(start, y, w, ink, 0.055);
      const turn = y + 0.21 + i * 0.09;
      shape('lead-' + i + '-badge', mid - 0.01, y + 0.05, 0.02, turn - y - 0.04, ink);
      if (Math.abs(mid - anchor) > 0.01) rule(Math.min(mid, anchor), turn, Math.abs(mid - anchor), ink, 0.02);
      shape('tail-' + i + '-badge', anchor - 0.01, turn, 0.02, top + 2.05 - turn, ink);
      shape('pin-' + i + '-badge', anchor - 0.065, top + 1.99, 0.13, 0.13, ink, 'ellipse');
    }
    text('phrase-' + i, heading, x + 0.1, top + 2.18, width - 0.2, 0.54, 21, { ...center, color: ink });
    text('comment-' + i, body, x + 0.2, top + 2.89, width - 0.4, span - 2.93, 19, {
      align: 'center',
      valign: 'top',
    });
    if (i) shape('division-' + i + '-badge', x, top + 2.34, 0.015, span - 2.59, blendHex(C.bg, C.text, 0.18));
  });
}

// Equal spacing denotes sequence, not elapsed time. A path changes lane only
// at a transfer of responsibility, never to imply invented intermediate events.
function relay(ctx, span) {
  const { s, M, L, C, text, shape, rule, blendHex } = ctx;
  const owners = [...new Set(s.steps.map((v) => v.step))];
  const gutter = 1.51;
  const pitch = (L - gutter) / s.steps.length;
  const x0 = M + gutter;
  const y0 = top + 0.85;
  const lane = owners.length === 3 ? 0.46 : 0.62;
  const base = y0 + lane * (owners.length - 1) + 0.37;
  const yAt = (v) => y0 + owners.indexOf(v.step) * lane;
  owners.forEach((v, i) => {
    const y = y0 + lane * i;
    text('owner-' + i, v, M, y - 0.24, gutter - 0.08, 0.48, 18, { bold: true });
    rule(x0, y, L - gutter, blendHex(C.text, C.bg, 0.82), 0.017);
  });
  s.steps.forEach((v, i) => {
    const x = x0 + i * pitch;
    const mid = x + pitch / 2;
    const y = yAt(v);
    const next = s.steps[i + 1];
    if (next) {
      const to = yAt(next);
      rule(mid + 0.14, y - 0.024, pitch / 2 - 0.14, C.primary, 0.048);
      if (y !== to)
        shape(
          'transfer-' + i + '-badge',
          x + pitch - 0.024,
          Math.min(y, to) + 0.024,
          0.048,
          Math.abs(to - y) - 0.048,
          C.primary,
        );
      rule(x + pitch, to - 0.024, pitch / 2 - 0.14, C.primary, 0.048);
    }
    shape('stop-' + i + '-badge', mid - 0.14, y - 0.14, 0.28, 0.28, C.bg, 'ellipse', C.primary, 2);
    shape('center-' + i + '-badge', mid - 0.057, y - 0.057, 0.114, 0.114, C.primary, 'ellipse');
    text('when-' + i, v.when, x + 0.05, top, pitch - 0.1, 0.49, 19, { ...center, color: ctx.accent });
    text('step-head-' + i, v.heading, x + 0.07, base, pitch - 0.14, 0.57, 21, center);
    const detailWidth = pitch - 0.28;
    // Avoid a stray last character when a one-point reduction fits one line.
    const natural = (ctx.units(v.detail || '') * 1.06) / 72;
    const balanced = natural * 17 > detailWidth && natural * 16 <= detailWidth ? 16 : 17;
    text(
      'step-detail-' + i,
      v.detail,
      x + 0.14,
      base + 0.68,
      detailWidth,
      top + span - base - 1.33,
      balanced,
      { align: 'center', valign: 'top' },
    );
    text('step-output-' + i, v.output, x + 0.06, top + span - 0.57, pitch - 0.12, 0.56, 16, {
      ...center,
      color: ctx.accent,
      fill: { color: blendHex(C.bg, C.primary, 0.08) },
    });
  });
}

export function drawDiagram(ctx, kind) {
  const { M, L, C, s, plan, text, shape } = ctx;
  plan.layout = 'diagram-' + kind;
  shape('diagram', M, top, L, height, C.bg);
  const span = height - (String(s.note || '').trim() ? 0.72 : 0);
  const draw = { layers, branches, handoff, annotations, relay }[kind];
  draw(ctx, span);
  if (span < height) {
    shape('note-band-badge', M, top + span + 0.12, L, 0.6, C.surface);
    text('diagram-note', s.note, M + 0.15, top + span + 0.15, L - 0.3, 0.54, 16, {
      bold: true,
      color: ctx.accent,
    });
  }
}
