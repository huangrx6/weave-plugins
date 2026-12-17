// Enterprise interiors use native PowerPoint objects. Each template shares
// the same grid in the gallery, the working canvas and the exported document.
import { drawDiagram } from './diagrams.mjs';
import { barLengths } from './interiors.mjs';

const index = (i) => String(i + 1).padStart(2, '0');
const start = 1.83,
  bottom = 6.43,
  span = bottom - start;
const gap = 0.32;

export function header(ctx, brand) {
  const { s, M, L, C, F, style, text, rule } = ctx;
  const w = L - (style.brand?.logo || style.brand?.name ? 2.54 : 0);
  const chapter = s.eyebrow && s.eyebrow !== s.title ? s.eyebrow : '';
  const title = s.title || (!chapter && ctx.proto === 'quote' ? s.author : '') || chapter;
  if (!title) {
    brand(ctx, true);
    return;
  }

  brand(ctx, true);
  if (chapter && chapter !== title) {
    text('eyebrow', chapter, M, 0.5, w, 0.4, 16, { color: ctx.accent, bold: true, lines: 1 });
    const mark = Math.min(w - 0.2, ctx.units(chapter) * 0.24 + 0.35);
    if (w - mark > 0.3) rule(M + mark, 0.7, w - mark, C.border, 0.015);
    text('slide-title', title, M, 1.06, L, 0.7, 36, { face: F.title, bold: true, lines: 1, floor: 36 });
  } else {
    text('slide-title', title, M, 0.59, w, 0.85, 36, { face: F.title, bold: true, lines: 1, floor: 36 });
    rule(M, 1.6, L, C.border, 0.018);
  }
}

function number(ctx, i, x, y, key = index(i)) {
  const { C, text, shape, onColor } = ctx;
  shape('marker-' + i + '-badge', x, y, 0.55, 0.55, C.primary, 'ellipse');
  text('index-' + i, key, x + 0.015, y, 0.52, 0.55, 16, {
    color: onColor(C.primary),
    background: C.primary,
    bold: true,
    align: 'center',
    lines: 1,
    floor: 10,
  });
}

// Fractions describe shares of the whole, not of the largest numerator.
// Keep a common denominator, reject dates, intervals and mixed representations.
function shares(items) {
  const pairs = items.map((m) =>
    String(m.value)
      .trim()
      .match(/^(\d+)\s*[/／]\s*(\d+)$/u),
  );
  const base = Number(pairs[0]?.[2]);
  if (
    !Number.isSafeInteger(base) ||
    base <= 0 ||
    pairs.some((p) => !p || Number(p[2]) !== base || Number(p[1]) > base)
  )
    return [];
  return pairs.map((p) => Number(p[1]) / base);
}

function facts(ctx) {
  const { s, M, L, C, text, shape, rule, units } = ctx;
  const ms = s.metrics;
  const fractions = shares(ms);
  const ratios = fractions.length ? fractions : barLengths(ms);
  // Equal treatment for a pair. Unequal units never share a scale.
  const noteH = s.note ? (units(s.note) > 44 ? 0.93 : 0.69) : 0;
  const pitch = (span + gap - noteH) / ms.length;
  if (s.note) text('metric-note', s.note, M, bottom - noteH + 0.29, L, noteH - 0.27, 16, { color: C.muted });
  ms.forEach((m, i) => {
    const y = start + i * pitch;
    const ink = m.highlight || (!ms.some((v) => v.highlight) && i === ms.length - 1) ? C.primary : C.text;
    const pair = ms.length === 2;
    shape('field-' + i, M, y, L, pitch - gap, i % 2 ? C.surface : ctx.blendHex(C.surface, C.bg, 0.52));
    const offset = L * (units(m.label) > 6 && ms.every((v) => v.label === m.label) ? 0.32 : 0.245);
    text('item-label-' + i, m.label, M + 0.26, y + 0.12, offset - 0.54, pitch - 0.56, pair ? 27 : 21, {
      lines: units(m.label) <= 9 ? 1 : 2,
      bold: true,
    });
    const width = L - offset - 2.94;
    const height = pitch - gap;
    const center = y + height / 2;
    if (ratios.length) {
      const bw = ratios[i] * width;
      const h = pair ? 0.3 : 0.17;
      const by = center - (m.detail ? 0.35 : h / 2);
      // Divide a short cohort into countable units. The whole bar remains
      // exactly proportional; separators sit on integer boundaries.
      if (bw > 0) rule(M + offset, by, bw, ink, h);
      if (bw < width) rule(M + offset + bw, by, width - bw, C.border, h);
      const total = fractions.length ? Number(String(m.value).split(/[/／]/)[1]) : 0;
      if (pair && total >= 4 && total <= 32) {
        const unit = width / total;
        const gutter = Math.min(0.045, unit * 0.16);
        for (let j = 1; j < total; j++)
          shape(
            'unit-' + i + '-' + j + '-badge',
            M + offset + j * unit - gutter / 2,
            by - 0.01,
            gutter,
            h + 0.02,
            C.bg,
          );
      }
    }
    text(
      'item-detail-' + i,
      m.detail,
      M + offset,
      ratios.length ? center + 0.06 : y + 0.11,
      width,
      ratios.length ? height / 2 - 0.13 : height - 0.22,
      units(m.detail || '') > 19 ? 15 : 17,
      { color: C.muted },
    );
    text('item-head-' + i, m.value, M + L - 2.7, y + 0.1, 2.44, height - 0.2, pair ? 48 : 35, {
      align: 'right',
      bold: true,
      color: ink,
      lines: 1,
    });
  });
}

// Reserve a full reading measure for explanations. Short captions should not
// consume the same height as a multi-line condition, example or exception.
function readingRows(ctx, brand) {
  const { s, units, plan, M, L, accent, text, C } = ctx;
  const entries = s.items;
  if (!entries?.length || entries.length > 4 || entries.some(v=>!v.body || !v.heading)) return false;
  if (!s.note && s.canvasEdits?.layout !== 'points-reading' && !entries.some(v=>units(v.body)>28)) return false;
  const measure = (value, width, pt) => String(value).split('\n').reduce((sum,line)=>
    sum + Math.max(1,Math.ceil(units(line)*pt*1.1/(width*72)))*pt*1.33/72,0);
  const label = Math.min(L*.28,Math.max(1.92,...entries.map(v=>units(v.heading)*.32+.18)));
  const left = M + label + .42;
  const width = L - label - .42;
  const top = 2.08, end=s.note ? 5.77 : 6.37;
  for (const pt of [22,21,20,19,18,17]) {
    const heights = entries.map(v=>Math.max(measure(v.body,width,pt),measure(v.heading,label,pt+1)));
    const free=end-top-heights.reduce((n,h)=>n+h,0);
    if (free < (entries.length-1)*gap) continue;
    const between=Math.min(.56,free/Math.max(1,entries.length-1));
    let y=top+Math.min(.28,(free-between*(entries.length-1))/2);
    header(ctx,brand);
    plan.layout='points-reading';
    entries.forEach((v,i)=>{
      const h=heights[i];
      text('item-head-'+i,v.heading,M,y,label,h,pt+1,{bold:true,color:accent,valign:'top'});
      text('item-label-'+i,v.body,left,y,width,h,pt,{color:C.text,valign:'top'});
      y+=h+between;
    });
    text('note',s.note,M,6.1,L,.48,17,{bold:true,color:accent});
    ctx.footer();
    return true;
  }
  return false;
}

function points(ctx) {
  const { s, M, L, C, text, shape, rule } = ctx;
  const cols = s.items.length === 4 ? 2 : s.items.length;
  const w = (L - gap * (cols - 1)) / cols;
  const h = cols === s.items.length ? span : (span - gap) / 2;
  s.items.forEach((v, i) => {
    const x = M + (i % cols) * (w + gap),
      y = start + Math.floor(i / cols) * (h + gap);
    shape('panel-' + i, x, y, w, h, C.surface, 'rect', C.border, 0.75);
    number(ctx, i, x + 0.24, y + 0.25);
    const tall = h > 3;
    const left = tall ? 0.25 : 1.04;
    text(
      'item-head-' + i,
      v.heading,
      x + left,
      y + (tall ? 1.1 : 0.2),
      w - left - 0.24,
      tall ? 1.03 : 0.64,
      tall ? 26 : 21,
      { bold: true },
    );
    if (tall) rule(x + 0.25, y + 2.33, w - 0.5, C.border);
    text('item-label-' + i, v.body, x + 0.25, y + (tall ? 2.6 : 1), w - 0.5, tall ? 1.72 : 0.96, 18, {
      color: C.muted,
      valign: 'top',
    });
  });
}

function flow(ctx) {
  const { s, M, L, C, text, shape, onColor, blendHex } = ctx;
  // A fifth phase should finish the same left-to-right sequence.
  const single =
    s.steps.length === 5 && s.steps.every((v) => ctx.units(v.heading) <= 9 && ctx.units(v.step || '') <= 5);
  const cols = single ? 5 : s.steps.length > 4 ? 3 : s.steps.length;
  const w = (L + gap) / cols - gap;
  const compact = s.steps.length > cols;
  const h = compact ? (span - gap) / 2 : span;
  s.steps.forEach((v, i) => {
    const x = M + (i % cols) * (w + gap),
      y = start + Math.floor(i / cols) * (h + gap);
    const band = compact ? 0.58 : single ? 0.76 : 0.94;
    const fill = blendHex(C.primary, C.text, 0.36 * (1 - i / (s.steps.length - 1)));
    shape('arrow-' + i + '-badge', x, y, w, band, fill, 'chevron');
    text(
      'step-index-' + i,
      v.step || index(i),
      x + 0.32,
      y + 0.04,
      w - 0.64,
      band - 0.08,
      compact ? 18 : 23,
      { bold: true, align: 'center', background: fill, color: onColor(fill), lines: 1 },
    );
    shape('phase-' + i, x, y + band + 0.26, w, h - band - 0.26, C.surface);
    text(
      'step-head-' + i,
      v.heading,
      x + 0.18,
      y + band + (compact ? 0.31 : single ? 0.4 : 0.53),
      w - 0.36,
      compact ? 0.43 : single ? 0.85 : 1.02,
      compact ? 18 : single ? 20 : 23,
      { bold: true, lines: compact ? 1 : 2, align: compact ? 'left' : 'center' },
    );
    text(
      'step-detail-' + i,
      v.detail,
      x + 0.18,
      y + band + (compact ? 0.79 : single ? 1.44 : 1.78),
      w - 0.36,
      compact ? 0.68 : single ? 2.12 : 1.53,
      compact ? 15 : single ? 16 : 18,
      { color: C.muted, valign: 'top' },
    );
  });
}

function compare(ctx) {
  const { s, L, M, C, text, shape, onColor } = ctx;
  const w = (L - gap) / 2;
  s.columns.forEach((col, i) => {
    const x = M + i * (w + gap);
    const bg = col.highlight ? C.primary : C.text;
    shape('option-' + i + '-badge', x, start, w, 1.04, bg);
    const common = { color: onColor(bg), background: bg, align: 'center' };
    text('tag-' + i, col.tag, x + 0.19, start + 0.05, w - 0.38, 0.35, 15, common);
    text(
      'compare-head-' + i,
      col.heading,
      x + 0.19,
      start + (col.tag ? 0.42 : 0.12),
      w - 0.38,
      col.tag ? 0.53 : 0.8,
      22,
      { ...common, bold: true },
    );
    const dy = (span - 1.04) / col.points.length;
    col.points.forEach((line, j) => {
      const y = start + 1.04 + j * dy + 0.11;
      shape(
        'pair-' + i + '-' + j + '-badge',
        x,
        y,
        w,
        dy - 0.11,
        col.highlight ? C.surface : ctx.blendHex(C.surface, C.bg, 0.42),
      );
      text('compare-body-' + i + '-' + j, line, x + 0.23, y + 0.1, w - 0.46, dy - 0.31, 19);
    });
  });
}

function worksheet(ctx) {
  const { s, M, L, C, text, shape, rule, proto } = ctx;
  const closing = proto === 'closing';
  const lines = closing ? s.nextSteps : [s.body, ...(s.bullets || [])].filter(Boolean);
  const intro = closing ? s.subtitle : s.heading;
  const top = intro ? start + 1.34 : start;
  if (intro) {
    shape('task-band', M, start, L, 1.09, C.surface);
    shape('task-accent-badge', M, start, 0.09, 1.09, C.primary);
    text(closing ? 'subtitle' : 'split-heading', intro, M + 0.32, start + 0.07, L - 0.64, 0.95, 25, {
      bold: true,
      color: C.primary,
      lines: 2,
    });
  }
  const end = closing && s.contact ? bottom - 0.56 : bottom;
  const cols = lines.length > 4 && lines.every((l) => ctx.units(l) <= 28) ? 2 : 1;
  const w = (L + gap) / cols - gap;
  const pitch = (end - top) / Math.ceil(lines.length / cols);
  lines.forEach((v, i) => {
    const y = top + Math.floor(i / cols) * pitch,
      x = M + (i % cols) * (w + gap);
    if (i >= cols) rule(x, y, w);
    const height = Math.min(pitch - 0.3, 0.78);
    text('index-' + i, index(i), x + 0.04, y + (pitch - height) / 2, 0.57, height, 18, {
      color: ctx.accent,
      bold: true,
    });
    text(
      (closing ? 'action-' : 'split-line-') + i,
      v,
      x + 0.94,
      y + (pitch - height) / 2,
      w - 0.97,
      height,
      lines.length > 4 ? 18 : 21,
    );
  });
  if (closing) text('footer-contact', s.contact, M, bottom - 0.42, L, 0.39, 15, { color: C.primary });
}

function statement(ctx) {
  const { s, M, L, C, text, shape, rule, proto } = ctx;
  const quote = proto === 'quote';
  const line = quote ? s.quote : s.statement;
  const sub = quote
    ? [s.eyebrow || s.title ? s.author : '', s.role].filter(Boolean).join('   /   ')
    : s.supporting;
  shape('quote-field', M, start + 0.25, L, span - 0.64, C.surface);
  rule(M + 0.53, start + 0.81, 1.13, C.primary, 0.075);
  text(quote ? 'quote' : 'statement', line, M + 0.53, start + 1.14, L - 1.06, 1.67, 35, { bold: true });
  text('attribution', sub, M + 0.53, start + 3.02, L - 1.06, 0.79, 18, { color: C.muted });
}

function table(ctx) {
  const { s, L, M, C, F, plan, units, fit, onColor, text, shape } = ctx;
  const rows = [s.headers, ...s.rows];
  // Reserve a readable minimum for labels, then distribute by text demand.
  const demand = s.headers.map((_, i) => Math.max(4, ...rows.map((row) => Math.min(38, units(row[i])))));
  const base = Math.min(1.12, (L / s.headers.length) * 0.6);
  const total = demand.reduce((a, b) => a + b);
  const colW = demand.map((d) => base + ((L - base * demand.length) * d) / total);
  const height = Math.min(span - (s.note?.length ? 0.78 : 0), rows.length * 1.12);
  const rowH = height / rows.length;
  const size = Math.min(
    20,
    ...rows.flatMap((r) => r.map((v, j) => fit(v, colW[j] - 0.26, rowH - 0.06, 19, 13))),
  );
  const data = rows.map((row, i) =>
    row.map((v, j) => ({
      text: String(v),
      options: {
        fontFace: F.body,
        bold: !i || !j,
        fontSize: size,
        valign: 'middle',
        align: 'left',
        color: !i ? onColor(C.primary) : j ? C.text : ctx.accent,
        fill: { color: !i ? C.primary : !j ? C.surface : i % 2 ? C.bg : ctx.blendHex(C.bg, C.surface, 0.4) },
      },
    })),
  );
  plan.elements.push({
    type: 'table',
    data,
    options: {
      objectName: 'table',
      x: M,
      y: start,
      w: L,
      h: height,
      colW,
      rowH,
      autoPage: false,
      border: { type: 'solid', color: C.border, pt: 0.6 },
      margin: [0.02, 0.11, 0.02, 0.11],
    },
  });
  if (s.note) {
    const y = start + height + 0.27;
    shape('table-note-badge', M, y, L, 0.59, C.surface);
    text('table-note', s.note, M + 0.18, y + 0.035, L - 0.36, 0.52, 16, { bold: true, color: C.primary });
  }
}

export function enterprisePage(ctx, brand) {
  const { s, plan, proto, units } = ctx;
  const layout = proto + '-enterprise-v2';
  if (
    s.canvasEdits?.layout &&
    s.canvasEdits.layout !== layout &&
    s.canvasEdits.layout !== 'points-reading' &&
    !String(s.canvasEdits.layout).startsWith('diagram-')
  )
    return false;
  if (proto === 'quote' && !s.title && !s.eyebrow && units(s.author || '') > 16) return false;
  if (
    units(s.title || '') > (s.eyebrow ? 22 : ctx.style.brand?.logo || ctx.style.brand?.name ? 16 : 21) ||
    units(s.eyebrow || '') > 19
  )
    return false;
  if (!s.canvasEdits?.layout || String(s.canvasEdits.layout).startsWith('diagram-')) {
    const branch =
      proto === 'split' &&
      s.heading &&
      !s.body &&
      s.bullets?.length >= 2 &&
      s.bullets.length <= 4 &&
      units(s.heading) <= 30 &&
      s.bullets.every((v) => units(v) <= 44);
    const stages =
      proto === 'process' &&
      s.steps?.length >= 2 &&
      s.steps.length <= 5 &&
      s.steps.every((v) => units(v.heading) <= 7 && units(v.detail || '') <= 36 && units(v.step || '') <= 8);
    if (branch || stages) {
      header(ctx, brand);
      drawDiagram(ctx, branch ? 'branches' : 'handoff');
      ctx.footer();
      return true;
    }
  }
  if (proto==='points' && (!s.canvasEdits?.layout || s.canvasEdits.layout==='points-reading') && readingRows(ctx,brand)) return true;
  let render;
  if (
    proto === 'stats' &&
    s.metrics?.length >= 2 &&
    s.metrics.length <= 3 &&
    s.metrics.every((m) => units(m.value) <= 6.5 && units(m.label) <= 12 && units(m.detail || '') <= 25)
  ) {
    if (s.metrics.length === 2 || barLengths(s.metrics).length) render = facts;
    else {
      ctx.title = () => header(ctx, brand);
      return false;
    }
  }
  if (
    proto === 'points' &&
    s.items?.length >= 2 &&
    s.items.length <= 4 &&
    s.items.every((v) => units(v.heading) <= 14 && units(v.body || '') <= 44)
  )
    render = points;
  if (
    proto === 'process' &&
    s.steps?.length >= 2 &&
    s.steps.length <= 6 &&
    s.steps.every((v) => units(v.heading) <= 14 && units(v.detail || '') <= 36 && units(v.step || '') <= 8)
  )
    render = flow;
  if (
    proto === 'compare' &&
    s.columns?.length === 2 &&
    s.columns.every(
      (c) =>
        c.points?.length >= 2 &&
        c.points.length <= 4 &&
        c.points.every((v) => units(v) <= 32) &&
        units(c.heading) <= 17 &&
        units(c.tag || '') <= 19,
    )
  )
    render = compare;
  if (
    proto === 'split' &&
    (s.bullets?.length || s.body) &&
    units(s.heading || '') <= 48 &&
    units(s.body || '') <= 48 &&
    (s.bullets || []).length <= 6 &&
    (s.bullets || []).every((v) => units(v) <= 44)
  )
    render = worksheet;
  if (
    proto === 'closing' &&
    s.nextSteps?.length > 0 &&
    s.nextSteps.length <= 5 &&
    units(s.subtitle || '') <= 48
  )
    render = worksheet;
  if (
    ['quote', 'statement'].includes(proto) &&
    units(s.statement || s.quote) <= 54 &&
    units(s.supporting || '') <= 56
  )
    render = statement;
  if (proto === 'table' && s.headers?.length && s.rows?.length && units(s.note || '') <= 44) render = table;
  if (!render) {
    if (proto === 'chart') ctx.title = () => header(ctx, brand);
    return false;
  }
  plan.layout = layout;
  header(ctx, brand);
  render(ctx);
  ctx.footer();
  return true;
}
