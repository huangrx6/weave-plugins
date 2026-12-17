import { quietPage } from './backdrop.mjs';
import { compose, componentErrors } from './composition.mjs';
import { header } from './enterprise.mjs';

const ordinal = (i) => String(i + 1).padStart(2, '0');

// Allocate the height left after typesetting rather than forcing all blocks
// to the same height. Try a smaller type scale before falling back to compose.
function readingColumn(ctx, blocks, x, y, w, h) {
  const { text, C, units, accent, plan, blendHex } = ctx;
  if (!blocks.every((b) => ['quote', 'checks', 'path', 'list', 'text', 'number'].includes(b.kind)))
    return false;
  const entries = blocks.flatMap((b, i) => {
    const id = 'block-' + i + '-';
    const head = b.title ? [{ id: id + 'heading', value: b.title, kind: 'heading' }] : [];
    return [
      ...head,
      ...(b.rows
        ? b.rows.map(([value, description], j) => ({
            id: id + 'row-' + j,
            value,
            description,
            j,
            kind: b.kind,
          }))
        : [{ id: id + 'text', value: b.text, kind: b.kind }]),
    ];
  });
  for (const scale of [1, 0.91, 0.82]) {
    const specs = entries.map((item) => {
      const { kind, value, description, j } = item;
      const size = Math.max(
        14,
        Math.round(({ heading: 16, quote: 27, text: 20, number: 46 }[kind] || 21) * scale),
      );
      const sub = Math.max(14, Math.round(18 * scale));
      const lead = j == null ? 0 : 0.58;
      const name = description
        ? Math.min(w * 0.34, Math.max(1.08, (units(value) * size) / 66 + 0.16))
        : w - lead;
      const indent = lead + name + 0.1;
      const height = (v, pt, width) => (Math.ceil((units(v) * pt * 1.1) / (72 * width)) * pt * 1.31) / 72;
      const bar = kind === 'text';
      const needed =
        Math.max(
          height(value, size, bar ? w - 0.4 : name),
          description ? height(description, sub, w - indent) : 0,
        ) + (bar ? 0.22 : 0.035);
      return { ...item, size, sub, lead, name, indent, needed, weight: kind === 'heading' ? 0.25 : 1 };
    });
    const room = h - specs.reduce((s, v) => s + v.needed, 0);
    if (room < 0) continue;
    const gap = room / specs.reduce((s, v) => s + v.weight, 0);
    ctx.shape('reading-column', x, y, w, h, C.bg);
    let top = y;
    for (const a of specs) {
      const { id, kind, value, size, sub, j, description, lead, indent, name, needed, weight } = a;
      const dy = needed + weight * gap;
      const bg = blendHex(C.bg, accent, 0.105);
      if (kind === 'text') {
        const height = Math.min(dy, needed + 0.26);
        ctx.shape(id + '-field', x, top + (dy - height) / 2, w, height, bg);
        text(id, value, x + 0.2, top + (dy - height) / 2, w - 0.4, height, size, {
          color: accent,
          background: bg,
          bold: true,
        });
      } else if (j != null) {
        text(id + '-index', ordinal(j), x, top, 0.45, dy, 17, {
          bold: true,
          color: accent,
          face: ctx.F.latin,
        });
        text(id + '-label', value, x + lead, top, name, dy, size, { bold: true });
        if (description)
          text(id + '-detail', description, x + indent, top, w - indent, dy, sub, { color: C.muted });
      } else {
        text(id, value, x, top, w, dy, size, {
          bold: true,
          color: kind === 'heading' || kind === 'number' ? accent : C.text,
        });
      }
      top += dy;
    }
    plan.regions = [{ x, y, w, h }];
    return true;
  }
  return false;
}

function illustrated(ctx, frames, brand, footer) {
  const { proto, C, s, W, plan, text, accent, blendHex, onColor, units, style } = ctx;
  const first = frames[0],
    left = first.side === '左';
  const full = s.backdrop==='photo';
  const x = full ? (left ? W*.52 : .56) : left ? first.box.x + first.box.w + 0.5 : 0.56,
    w = full ? W*.48-.56 : (left ? W - 0.56 : first.box.x - 0.5) - x;
  const cover = proto === 'cover',
    closing = proto === 'closing',
    statement = proto === 'statement';
  const dark = (!s.backdrop || s.backdrop==="auto") && (cover || (closing && s.rhythm === 'story')) && s.rhythm !== 'brief';
  if (dark) plan.background.color = s.rhythm === 'story' ? C.text : accent;
  const ink = dark ? onColor(plan.background.color) : C.text;
  const quiet = dark ? blendHex(ink, plan.background.color, 0.14) : C.muted;
  const emph = dark ? ink : accent;
  const branded = !!(style.brand?.logo || style.brand?.name);
  if (full) plan.background.photo={path:first.path,left};
  else for (const f of frames)
    plan.elements.push({
      type: 'image',
      options: {
        ...f.box,
        objectName: 'photo-' + f.id,
        path: f.path || '',
        frameLabel: f.ratio + ' · ' + f.pixels,
      },
    });
  if (branded) brand(dark ? {...ctx,C:{...C,primary:ink}} : ctx, true, x, w);
  text('chapter', s.eyebrow, x, 0.51, w - (branded ? 2.42 : 0), 0.47, 16, {
    color: emph,
    bold: true,
    lines: 1,
  });
  if (cover) {
    const rows = s.rows || [];
    const by = rows.length ? 4.16 : 4.78;
    if (!full) ctx.shape('cover-column', x, 1.18, w, 5.8, plan.background.color);
    text('cover-title', s.title, x, 1.22, w, by - 2.28, 68, {
      bold: true,
      color: ink,
      lines: 2,
      face: ctx.F.title,
    });
    text('cover-subtitle', s.subtitle, x, by - 1.03, w, 0.92, 23, { color: quiet });
    const step = 2.12 / Math.max(rows.length, 1);
    const width = Math.min(0.44 * w, Math.max(1.3, ...rows.map((r) => units(r[0]) * 0.27 + 0.09)));
    rows.forEach(([time, action], i) => {
      text('time-' + i, time, x, by + i * step, width, step, 19, { bold: true, color: ink });
      text('action-' + i, action, x + width + 0.15, by + i * step, w - width - 0.15, step, 18, {
        color: quiet,
      });
    });
    text('meta', s.meta, x, 6.48, w, 0.47, 15, { color: quiet });
  } else if (statement || closing) {
    const steps = s.nextSteps || [];
    if (!full) ctx.shape('actions', x, 1.18, w, 5.45, plan.background.color);
    const bottom = steps.length ? Math.max(3.65, 4.48 - 0.2 * steps.length) : 5.45;
    if (statement) {
      text('context', s.title, x, 1.28, w, 0.59, 20, { bold: true, color: emph });
      text('slide-title', s.statement, x, 2.04, w, 3.32, 48, { bold: true, color: ink });
    } else {
      text('slide-title', s.title, x, 1.22, w, bottom - 2.26, 45, {
        bold: true,
        color: ink,
        lines: 2,
        floor: 36,
      });
      text('subtitle', s.subtitle, x, bottom - 1.04, w, 0.98, 22, { color: emph });
    }
    const contact = s.contact || s.supporting;
    const step = ((contact ? 5.8 : 6.55) - bottom) / Math.max(1, steps.length);
    steps.forEach((v, i) => {
      text('step-' + i, ordinal(i), x, bottom + i * step, 0.5, step, 18, { color: emph, bold: true });
      text('action-' + i, v, x + 0.62, bottom + i * step, w - 0.62, step, 19, { color: ink });
    });
    text('contact', contact, x, 5.84, w, 0.72, 16, { color: quiet });
    footer({ ...ctx, C: { ...C, muted: quiet } }, x, w);
  } else {
    const head = units(s.title) * 1.09 > w * 2 ? 1.32 : 0.75;
    text('slide-title', s.title, x, 1.05, w, head, 36, { bold: true, lines: 2, floor: 36 });
    const y = 1.25 + head,
      end = s.note ? 6.05 : 6.55;
    const errors = componentErrors(s);
    if (errors.length || !readingColumn(ctx, s.blocks, x, y, w, end - y))
      compose({ ...ctx, M: x, L: w }, { x, y, w, h: end - y });
    else text('compose-note', s.note, x, 6.1, w, 0.48, 16, { color: accent });
    footer({ ...ctx, C: { ...C, muted: quiet } }, x, w);
  }
  plan.layout =
    proto + '-scene-' + (left ? 'left' : 'right') + '-' + (s.blocks || []).map((b) => b.kind).join('-');
}

// Only equal-base counts can share a dot matrix. No inferred percentages.
function counts(ctx) {
  const { s, text, shape, C, accent, M, L, blendHex } = ctx;
  const base = Number(String(s.metrics[0].value).split('/')[1]);
  const target = Math.sqrt(base * 1.5);
  const cols = Array.from({ length: base }, (_, i) => i + 1).sort(
      (a, b) => Math.abs(a - target) + (base % a ? 1.2 : 0) - Math.abs(b - target) - (base % b ? 1.2 : 0),
    )[0],
    rows = Math.ceil(base / cols),
    pitch = Math.min(0.58, 2.88 / cols, 2.32 / rows);
  const w = (L - 0.45) / 2;
  s.metrics.forEach(({ label, value, detail, highlight }, i) => {
    const x = M + i * (w + 0.45),
      tone = highlight ? accent : C.text;
    shape('matrix-' + i, x, 1.99, w, 3.71, C.bg);
    text('label-' + i, label, x, 2.06, w, 0.55, 23, { bold: true, color: tone });
    text('value-' + i, value, x, 2.81, w - cols * pitch - 0.15, 2.18, 66, {
      bold: true,
      color: tone,
      face: ctx.F.latin,
      lines: 1,
    });
    const n = Number(String(value).split('/')[0]);
    for (let j = 0; j < base; j++) {
      const dx = (j % cols) * pitch,
        dy = Math.floor(j / cols) * pitch;
      shape(
        'count-' + i + '-' + j,
        x + w - cols * pitch + dx,
        3.9 - (rows * pitch) / 2 + dy,
        pitch * 0.8,
        pitch * 0.8,
        j < n ? tone : blendHex(C.bg, tone, 0.14),
        'ellipse',
      );
    }
    text('detail-' + i, detail, x, 5.08, w, 0.54, 18, { color: C.muted });
  });
  text('note', s.note, M, 6.05, L, 0.51, 16, { color: C.muted });
}
function matches(ctx) {
  const { s, text, shape, C, accent, M, L, blendHex, onColor } = ctx;
  const cols = s.columns,
    n = cols[0].points.length,
    pitch = (s.note ? 3.18 : 3.78) / n;
  const w = (L - 0.79) / 2;
  cols.forEach(({ heading, points }, i) => {
    const x = M + i * (w + 0.79),
      bg = i ? accent : blendHex(C.bg, accent, 0.075),
      color = i ? onColor(bg) : C.text;
    shape('compare-field-' + i, x, 1.98, w, 0.78 + n * pitch, bg);
    text('compare-title-' + i, heading, x + 0.3, 2.05, w - 0.6, 0.62, 20, {
      bold: true,
      color,
      background: bg,
    });
    points.forEach((p, k) => {
      const y = 2.76 + k * pitch;
      text('compare-' + i + '-' + k, p, x + 0.3, y, w - 0.6, pitch, 21, { bold: !!i, color, background: bg });
      if (!i)
        shape('change-' + k + '-badge', M + w + 0.24, y + pitch / 2 - 0.15, 0.3, 0.3, accent, 'chevron');
    });
  });
  text('note', s.note, M, 6.03, L, 0.5, 17, { color: C.muted });
}

export function editorial(ctx, brand, footer) {
  const { plan, s, proto, previewFrames } = ctx;
  const frames = plan.frames.filter((f) => !f.disabled && (f.path || (previewFrames && !f.optional)));
  if (
    frames.length &&
    (['compose', 'closing', 'statement'].includes(proto) ||
      (proto === 'cover' && (s.rows?.length || s.rhythm || s.imageUse==='inset' || (s.backdrop&&s.backdrop!=='auto'))))
  ) {
    illustrated(ctx, frames, brand, footer);
    return true;
  }
  if (quietPage(ctx,brand,footer)) return true;
  const automatic = !s.variant || s.variant === 'auto';
  const explicitColumns = proto === 'compose' && s.variant === 'columns';
  if (!explicitColumns && (!s.rhythm || s.rhythm === 'brief' || !automatic)) return false;
  if (
    proto === 'compose' &&
    s.blocks?.length === 1 &&
    s.blocks[0].kind === 'decision' &&
    !componentErrors(s).length &&
    (explicitColumns || s.rhythm === 'training')
  )
    return decisionSpread(ctx, s.blocks[0], footer);
  const values = s.metrics?.map((m) => String(m.value)) || [];
  const matrix =
    s.rhythm === 'training' &&
    proto === 'stats' &&
    values.length === 2 &&
    values.every(
      (v) =>
        /^\d+\/\d+$/.test(v) &&
        +v.split('/')[0] <= +v.split('/')[1] &&
        +v.split('/')[1] > 0 &&
        +v.split('/')[1] <= 60 &&
        v.split('/')[1] === values[0].split('/')[1],
    );
  const paired =
    proto === 'compare' &&
    s.columns?.length === 2 &&
    s.columns.every(
      (c) =>
        !c.tag && c.points?.length && c.points.length <= 4 && c.points.length === s.columns[0].points.length,
    ) &&
    s.columns[1].highlight &&
    !s.columns[0].highlight;
  if (!matrix && !paired) return false;
  header(ctx, brand);
  if (matrix) counts(ctx);
  else matches(ctx);
  footer(ctx);
  plan.layout = matrix ? 'stats-matrix' : 'compare-pairs';
  return true;
}

// A standalone decision is a pause for the audience. Keep each condition above
// its own response, and preserve the original order even when results repeat.
function decisionSpread(ctx, block, footer) {
  const { plan, text, shape, C, s, M, L, accent, onColor, blendHex, units } = ctx;
  const { title, rows } = block;
  if (
    !title ||
    !rows ||
    rows.length < 2 ||
    rows.length > 3 ||
    rows.some((row) => row.length !== 2 || units(row[0]) > 15 || units(row[1]) > 22) ||
    units(title) > 12 ||
    units(s.title) > 22 ||
    s.note ||
    ctx.style.brand?.logo ||
    ctx.style.brand?.name
  )
    return false;
  const field = ctx.contrastRatio(C.text, C.bg) > 5 ? C.text : accent;
  const ink = onColor(field),
    tint = blendHex(ink, accent, 0.32);
  plan.background.color = field;
  plan.layout = 'compose-decision-columns';
  text('eyebrow', s.eyebrow, M, 0.53, L, 0.41, 16, { bold: true, color: tint });
  text('slide-title', s.title, M, 1.02, L, 0.82, 39, { bold: true, color: ink, lines: 1, floor: 36 });
  text('block-0-question', title, M, 2.13, L, 0.59, 22, { bold: true, color: tint });
  const step = (L + 0.34) / rows.length;
  rows.forEach(([condition, response], i) => {
    const x = M + i * step,
      w = step - 0.34;
    const key = 'block-0-route-' + i + '-';
    const fill = blendHex(field, ink, 0.085);
    shape(key + 'field', x, 3.08, w, 3.34, fill);
    text(key + 'index', ordinal(i), x + 0.26, 3.28, w - 0.52, 0.55, 25, {
      bold: true,
      color: tint,
      background: fill,
      face: ctx.F.latin,
    });
    text(key + 'condition', condition, x + 0.26, 3.93, w - 0.52, 1, 25, {
      bold: true,
      color: ink,
      background: fill,
    });
    text(key + 'response', response, x + 0.26, 5.01, w - 0.52, 1.12, 19, { color: tint, background: fill });
  });
  footer({ ...ctx, C: { ...C, muted: tint } });
  return true;
}
