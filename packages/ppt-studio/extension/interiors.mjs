// Automatic interior compositions. Coordinates are in slide inches. All reading
// content is kept in text boxes, even on top of illustrated paper and photos.
const ordinal = (i) => String(i + 1).padStart(2, '0');

function heading(ctx, x, width, align = 'left', size = 42) {
  const { text, s, F } = ctx;
  text('slide-title', s.title, x, 0.55, width, 1.29, size, {
    face: F.title,
    bold: true,
    align,
    floor: 36,
    valign: 'top',
  });
}

function plate(ctx, left) {
  const w = 5;
  ctx.plan.elements.push({
    type: 'image',
    options: {
      objectName: 'photo-study',
      path: ctx.style.familyId === 'warm-editorial' ? 'theme:editorial-study' : 'theme:forest-study',
      x: left ? 0 : ctx.W - w,
      y: 0,
      w,
      h: ctx.H,
    },
  });
  const x = left ? w + 0.62 : ctx.M;
  return { x, width: ctx.W - w - ctx.M - 0.62 };
}

// Only compare quantities with a shared unit, never infer a ratio from text,
// unrelated percentages, a negative result or an interval.
export function barLengths(items) {
  const parts = items.map((m) =>
    String(m.value)
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*([\p{L}%％]*)$/u),
  );
  if (!parts[0]?.[2] || parts.some((p) => !p || p[2] !== parts[0][2])) return [];
  const values = parts.map((p) => Number(p[1]));
  const max = Math.max(...values);
  return max > 0 && Number.isFinite(max) ? values.map((v) => v / max) : [];
}

function metrics(ctx) {
  const { s, C, F, units, text } = ctx;
  const items = s.metrics;
  const marked = items.findIndex((it) => it.highlight === true);
  const delta = items.findIndex((it) => /降幅|增幅|变化率|减少比例|节省比例|提升幅度/.test(it.label));
  const main = marked >= 0 ? marked : delta >= 0 ? delta : 0;
  const rest = items.map((_, i) => i).filter((i) => i !== main);
  function value(i, x, y, w, h, size, color = C.text, align = 'left', face) {
    const data = items[i].value;
    const mixed = /[^\x00-\xff]/.test(data);
    const cap = Math.floor((w * (mixed ? 56 : 65)) / Math.max(1, units(data)));
    text('item-head-' + i, data, x, y, w, h, Math.min(size, cap), {
      face: face || (mixed ? F.body : F.latin),
      bold: true,
      color,
      align,
      lines: 1,
      floor: 18,
    });
  }
  function label(i, x, y, w, h = 0.46, align = 'left', size = 19) {
    text('item-label-' + i, items[i].label, x, y, w, h, size, { bold: true, align });
  }
  function detail(i, x, y, w, h = 0.67, align = 'left') {
    text('item-detail-' + i, items[i].detail, x, y, w, h, 16, { color: C.muted, align });
  }
  return { items, main, rest, value, label, detail };
}

function financial(ctx, m) {
  const { M, L, C, title, footer, rule, shape } = ctx;
  const { main, rest, items, value, label, detail } = m;
  title();
  const heroWidth = L * (ctx.style.familyId === 'business' ? 0.47 : 0.41);
  const x = M + heroWidth + 0.61,
    w = M + L - x;
  const ratios = rest.length === 2 ? barLengths(rest.map((i) => items[i])) : [];
  const business = ctx.style.familyId === 'business';
  if (business) {
    rule(M, 1.92, L, C.text, 0.035);
    shape('divider-badge', x - 0.31, 2.16, 0.012, 3.96, C.border);
  } else {
    shape('focus-panel', M, 2, heroWidth, 4.27, C.surface);
  }
  const pad = business ? 0 : 0.32;
  const hx = M + pad,
    hw = heroWidth - 2 * pad;
  label(main, hx, 2.44, hw);
  value(main, hx, 3.22, hw, 1.46, 86, business ? C.text : C.primary);
  detail(main, hx, 5.03, hw, 0.83);
  const step = 4.42 / rest.length;
  rest.forEach((i, k) => {
    const y = 2.05 + k * step;
    const h = Math.min(1, step * 0.48);
    const color = business ? (k ? C.text : C.muted) : k ? C.primary : C.secondary;
    label(i, x, y, w * 0.42, h);
    value(i, x + w * 0.42 + 0.32, y, w * 0.58 - 0.32, h, 38, color, 'right');
    if (ratios.length) {
      const length = ratios[k] * w;
      if (length > 0) rule(x, y + h + 0.08, length, color, 0.09);
      if (length < w) rule(x + length, y + h + 0.08, w - length, C.border, 0.09);
    } else rule(x, y + h + 0.08, w);
    detail(i, x, y + h + 0.32, w, step - h - 0.64);
  });
  footer();
}

function editorial(ctx, m) {
  const { rule, C, footer } = ctx;
  const left = ctx.style.familyId === 'warm-editorial';
  const { x, width: w } = plate(ctx, left);
  heading(ctx, x, w);
  const { items, value, label, detail } = m;
  const pitch = 4.68 / items.length;
  items.forEach((_, i) => {
    const y = 1.94 + i * pitch;
    rule(x, y - 0.06, w, i ? C.border : C.primary, i ? 0.014 : 0.032);
    const side = w * 0.46;
    const vx = left ? x : x + w - side,
      lx = left ? x + side + 0.32 : x;
    value(i, vx, y, side, pitch - 0.3, 54, left ? ctx.accent : C.primary, left ? 'left' : 'right');
    label(i, lx, y, w - side - 0.32, 0.42);
    detail(i, lx, y + 0.73, w - side - 0.32, pitch - 1.04);
  });
  footer(x, w);
}

// The palette is normalized per page. Adapt ink on saturated (e.g. blue)
// poster stock without changing the document or the user's custom palette.
function posterPaper({ C, plan, contrastRatio }) {
  plan.background.color = C.accent;
  if (contrastRatio(C.text, C.accent) < 4.5)
    C.text = contrastRatio('FFFFFF', C.accent) > 4.5 ? 'FFFFFF' : '000000';
  C.muted = C.text;
}

function stage(ctx, m) {
  const { M, L, C, footer, rule, plan } = ctx;
  const { main, rest, value, label, detail } = m;
  const night = ctx.style.familyId === 'dark-tech';
  const w = night ? L * 0.565 : L;
  if (night) plan.artwork = 'night-study';
  else posterPaper(ctx);
  heading(ctx, M, w);
  const primary = night ? C.accent : C.text;
  if (!night) rule(M, 1.92, L, C.text, 0.074);
  const hero = w * (night ? 0.55 : 0.62);
  value(main, M, 2.11, hero, 1.96, night ? 100 : 133, primary);
  label(main, M + hero + 0.33, 2.36, w - hero - 0.33, 0.58);
  detail(main, M + hero + 0.33, 3.26, w - hero - 0.33, 0.86);
  const step = (w + 0.43) / rest.length;
  rest.forEach((i, k) => {
    const x = M + k * step,
      bw = step - 0.43;
    rule(x, 4.44, bw, night ? C.border : C.text, 0.024);
    value(i, x, 4.73, bw * 0.52, 0.79, 38, C.text);
    label(i, x + bw * 0.52 + 0.3, 4.73, bw * 0.48 - 0.3, 0.79, 'right', 17);
    detail(i, x, 5.86, bw, 0.59);
  });
  footer(M, w);
}

function annotated(ctx, m) {
  const { C, M, L, F, plan, shape, title, footer, rule } = ctx;
  const { items, label, value, detail } = m;
  const id = ctx.style.familyId;
  const paper = id === 'sketch',
    ink = id === 'oriental-minimal',
    comic = id === 'anime';
  if (ink) {
    plan.artwork = 'ink-study';
    heading(ctx, M, L, 'center');
    rule(ctx.W / 2 - 0.29, 1.87, 0.58, C.accent, 0.025);
  } else title();
  if (comic) plan.artwork = 'anime-scene';
  const gap = paper ? 0.48 : 0.37,
    step = (L + gap) / items.length,
    w = step - gap;
  items.forEach((_, i) => {
    const x = M + step * i;
    if (paper) {
      const d = Math.min(w, 2.66);
      const cx = x + (w - d) / 2;
      shape(
        'annotation-' + i,
        cx,
        2.04,
        d,
        d * 0.87,
        i % 2 ? C.bg : C.surface,
        'ellipse',
        C.primary,
        1.7,
        i % 2 ? 5 : -5,
      );
      value(i, cx + 0.13, 2.04 + d * 0.23, d - 0.26, d * 0.41, 41, C.text, 'center', F.title);
      label(i, x, 4.81, w, 0.44, 'center', 21);
      detail(i, x, 5.58, w, 0.72, 'center');
    } else if (comic || ink) {
      if (i) shape('column-' + i + '-badge', x - gap / 2, 2.28, 0.018, 2.16, comic ? C.primary : C.border);
      label(i, x, comic ? 1.93 : 1.98, w, 0.5, 'center');
      value(
        i,
        x,
        comic ? 2.73 : 2.8,
        w,
        1.03,
        62,
        comic ? C.primary : C.text,
        'center',
        ink ? F.title : F.latin,
      );
      detail(i, x, 4.14, w, 0.75, 'center');
    } else {
      // Swiss grid: broad colour blocks anchor short labels, notes stay outside.
      shape('field-' + i, x, 1.91, w, 3.42, C.surface, 'rect', C.border, 0.6);
      rule(x + 0.22, 2.17, w - 0.44, i ? C.border : C.primary, 0.055);
      label(i, x + 0.21, 2.44, w - 0.42);
      value(i, x + 0.21, 3.36, w - 0.42, 1.57, 62, C.primary);
      detail(i, x, 5.72, w, 0.79);
    }
  });
  if (comic || ink) skyFooter(ctx);
  else footer();
}

export function usesJourney(ctx) {
  const { s, proto, style, units } = ctx;
  return (
    proto === 'process' &&
    style.familyId === 'sketch' &&
    (!s.variant || s.variant === 'auto') &&
    (!s.canvasEdits?.layout || s.canvasEdits.layout === 'process-study-sketch') &&
    s.steps?.length === 3 &&
    s.steps.every((t) => !t.step && units(t.heading) <= 8 && units(t.detail || '') <= 20)
  );
}
function journey(ctx) {
  const { plan, text, s, L, M, F, footer } = ctx;
  plan.artwork = 'sketch-journey';
  heading(ctx, M, L, 'center', 47);
  s.steps.forEach((it, i) => {
    const x = M + (i * (L + 0.43)) / 3,
      w = (L - 0.86) / 3;
    text('step-head-' + i, it.heading, x, 4.72, w, 0.59, 28, { face: F.title, bold: true, align: 'center' });
    text('step-detail-' + i, it.detail, x, 5.63, w, 0.84, 17, { align: 'center', valign: 'top' });
  });
  footer();
}

// Align matched dimensions across two alternatives. Unpaired lists use the
// standard comparison so proximity never suggests an invented relationship.
function paired(ctx) {
  const { s, M, L, C, F, text, rule, shape, title, footer } = ctx;
  title();
  const w = (L - 0.46) / 2;
  s.columns.forEach((col, i) => {
    const x = M + i * (w + 0.46);
    if (col.highlight) shape('selected-' + i, x, 1.89, w, 4.55, C.surface);
    const pad = 0.26;
    text('tag-' + i, col.tag, x + pad, 2.04, w - 2 * pad, 0.37, 16, { color: C.muted });
    text('compare-head-' + i, col.heading, x + pad, 2.73, w - 2 * pad, 0.61, 29, {
      bold: true,
      color: col.highlight ? ctx.accent : C.text,
      face: F.title,
    });
    const dy = 2.73 / col.points.length;
    col.points.forEach((line, j) => {
      const y = 3.69 + j * dy;
      rule(
        x + pad,
        y - 0.15,
        w - 2 * pad,
        j ? C.border : col.highlight ? ctx.accent : C.text,
        j ? 0.012 : 0.024,
      );
      text('compare-body-' + i + '-' + j, line, x + pad, y, w - 2 * pad, dy - 0.31, 18);
    });
  });
  footer();
}

function feature(ctx) {
  const { M, L, C, F, s, text, rule, shape, footer, proto } = ctx;
  const id = ctx.style.familyId;
  const portrait = ['warm-editorial', 'fresh-nature'].includes(id);
  const night = id === 'dark-tech';
  const ink = id === 'oriental-minimal';
  let x = M,
    w = L;
  if (portrait) ({ x, width: w } = plate(ctx, id === 'fresh-nature'));
  if (night) {
    ctx.plan.artwork = 'night-study';
    w = L * 0.61;
  }
  if (ink) ctx.plan.artwork = 'ink-study';
  const quote = proto === 'quote';
  const message = quote ? s.quote : s.statement;
  const caption = quote ? [s.author, s.role].filter(Boolean).join('    /    ') : s.supporting;
  const align = ink ? 'center' : 'left';
  if (s.title !== message)
    text('eyebrow', s.title, x, 0.71, w, 0.53, 17, { bold: true, color: ctx.accent, align });
  if (!portrait && !night && !ink) shape('bar-badge', x, 1.57, 1.42, 0.13, C.accent);
  text(
    'statement-title',
    message,
    x,
    ink ? 1.35 : 1.92,
    w,
    ink ? 2.07 : 2.56,
    quote ? 43 : night ? 57 : portrait ? 52 : 75,
    { face: F.title, bold: !quote, floor: 36, align },
  );
  const baseline = ink ? 3.63 : 4.79;
  if (!night) rule(ink ? x + w / 2 - 0.32 : x, baseline, ink ? 0.64 : 1.12, ctx.accent, 0.035);
  text('statement-supporting', caption, x, baseline + 0.24, w, 1.14, 20, {
    color: C.muted,
    align,
    valign: 'top',
  });
  if (ink) skyFooter(ctx);
  else footer(x, w);
}

function skyFooter({ s, M, L, C, text, totalPages, pageNum }) {
  text('footer-source', s.source ? '来源  ' + s.source : '', M + 0.92, 5.21, L - 1.84, 0.36, 11, {
    color: C.muted,
    align: 'center',
    floor: 10,
  });
  if (totalPages > 1)
    text('footer-page', ordinal(pageNum - 1), M + L - 0.6, 5.21, 0.6, 0.36, 12, {
      align: 'right',
      color: C.text,
      floor: 10,
    });
}

function sequence(ctx) {
  const { s, C, L, M, text, rule, shape, F, title, footer } = ctx;
  title();
  const step = (L + 0.4) / s.steps.length,
    w = step - 0.4;
  s.steps.forEach((it, i) => {
    const x = M + i * step;
    const color = i ? C.secondary : C.primary;
    text('step-num-' + i, it.step || ordinal(i), x, 2.03, w, 0.83, 42, { bold: true, face: F.latin, color });
    shape('node-' + i + '-badge', x, 3.19, 0.21, 0.21, color, 'ellipse');
    rule(x + 0.21, 3.28, (i === s.steps.length - 1 ? w : step) - 0.21, color, 0.026);
    text('step-head-' + i, it.heading, x, 3.82, w, 0.78, 26, { face: F.title, bold: true });
    text('step-detail-' + i, it.detail, x, 4.92, w, 1.47, 18, { color: C.muted, valign: 'top' });
  });
  footer();
}

const designs = {
  business: financial,
  enterprise: financial,
  'warm-editorial': editorial,
  'fresh-nature': editorial,
  'dark-tech': stage,
  'bold-contrast': stage,
  sketch: annotated,
  anime: annotated,
  'oriental-minimal': annotated,
  minimal: annotated,
};
export function composeInterior(ctx) {
  const {
    proto,
    plan,
    s,
    style: { familyId: id },
    units,
  } = ctx;
  if (!Object.hasOwn(designs, id) || (s.variant && s.variant !== 'auto')) return false;
  if (units(s.title || '') > 32 || (id === 'enterprise' && units(s.title || '') > 26)) return false;
  const list = proto === 'points' ? s.items : s.steps;
  // Preserve previous object identities and coordinates when opening old files.
  const layout = proto + '-study-' + id;
  if (s.canvasEdits?.layout && s.canvasEdits.layout !== layout) return false;
  const illustrated = ['fresh-nature', 'warm-editorial', 'dark-tech', 'oriental-minimal'];
  if (
    proto === 'stats' &&
    s.metrics?.length >= 2 &&
    s.metrics.length <= 3 &&
    units(s.title) <= (illustrated.includes(id) ? 21 : 30) &&
    s.metrics.every((it) => units(it.value) <= 6.5 && units(it.label) <= 10 && units(it.detail || '') <= 16)
  ) {
    designs[id](ctx, metrics(ctx));
  } else if (
    proto === 'compare' &&
    s.columns?.length === 2 &&
    s.columns[0].points?.length === s.columns[1].points?.length &&
    s.columns.every(
      (c) => c.points?.length >= 2 && c.points.length <= 3 && c.points.every((t) => units(t) <= 16),
    )
  ) {
    if (['minimal', 'warm-editorial', 'bold-contrast'].includes(id)) bands(ctx);
    else if (
      ['anime', 'oriental-minimal'].includes(id) &&
      s.columns.every((c) => c.points.every((t) => units(t) <= 15))
    )
      landscapePair(ctx);
    else paired(ctx);
  } else if (
    ['statement', 'quote'].includes(proto) &&
    illustrated.includes(id) &&
    units(s.statement || s.quote) <= (id === 'oriental-minimal' ? 36 : 23) &&
    units(s.supporting || '') <= 44
  ) {
    feature(ctx);
  } else if (
    (proto === 'points' || proto === 'process') &&
    ['warm-editorial', 'fresh-nature', 'bold-contrast', 'dark-tech', 'business'].includes(id) &&
    units(s.title) <= 16 &&
    list?.length >= 2 &&
    list.length <= 3 &&
    list.every(
      (it) => units(it.heading) <= 10 && units(it.step || '') <= 2 && units(it.detail || it.body || '') <= 24,
    )
  ) {
    readingList(ctx, list);
  } else if (usesJourney(ctx)) {
    journey(ctx);
  } else if (
    proto === 'process' &&
    ['business', 'minimal', 'enterprise'].includes(id) &&
    s.steps?.length >= 2 &&
    s.steps.length <= 4 &&
    s.steps.every((t) => units(t.step || '') <= 3 && units(t.heading) <= 9 && units(t.detail || '') <= 28)
  ) {
    sequence(ctx);
  } else return false;
  plan.layout = layout;
  return true;
}

// Two horizontal bands allow readers to scan each option from left to right.
function bands(ctx) {
  const {
    s,
    C,
    F,
    M,
    L,
    title,
    text,
    shape,
    rule,
    footer,
    style: { familyId: id },
  } = ctx;
  title();
  s.columns.forEach((col, i) => {
    const y = 1.98 + i * 2.36;
    const lead = L * 0.29,
      step = (L - lead - 0.24) / col.points.length;
    if (col.highlight)
      shape(
        'option-' + i,
        M,
        y,
        L,
        2.01,
        id === 'bold-contrast' && ctx.contrastRatio(C.text, C.accent) >= 4.5 ? C.accent : C.surface,
      );
    else rule(M, y, L, C.text, 0.025);
    text('tag-' + i, col.tag, M + 0.22, y + 0.25, lead - 0.44, 0.35, 16, { color: C.text });
    text('compare-head-' + i, col.heading, M + 0.22, y + 0.95, lead - 0.44, 0.69, 26, {
      bold: true,
      face: F.title,
    });
    col.points.forEach((line, j) => {
      const x = M + lead + j * step;
      shape('tick-' + i + '-' + j + '-badge', x, y + 0.46, 0.014, 1.1, C.border);
      text('compare-body-' + i + '-' + j, line, x + 0.18, y + 0.28, step - 0.36, 1.43, 19);
    });
  });
  footer();
}

function landscapePair(ctx) {
  const {
    s,
    M,
    L,
    C,
    F,
    text,
    plan,
    shape,
    style: { familyId: id },
  } = ctx;
  const anime = id === 'anime';
  plan.artwork = anime ? 'anime-scene' : 'ink-study';
  heading(ctx, M, L, 'center');
  shape('spine-badge', ctx.W / 2, 1.79, 0.018, 2.84, anime ? C.primary : C.border);
  const side = (L - 0.52) / 2;
  s.columns.forEach((col, i) => {
    const x = M + i * (side + 0.52);
    text('tag-' + i, col.tag, x, 1.85, side, 0.34, 16, { align: 'center', color: C.muted });
    text('compare-head-' + i, col.heading, x, 2.52, side, 0.67, 34, {
      face: F.title,
      bold: true,
      align: 'center',
      color: col.highlight ? ctx.accent : C.text,
    });
    text('compare-body-' + i, col.points.join('\n'), x, 3.51, side, 1.37, 18, {
      align: 'center',
      paraSpaceAfter: 6,
      valign: 'top',
    });
  });
  skyFooter(ctx);
}

function readingList(ctx, items) {
  const {
    s,
    plan,
    C,
    F,
    text,
    rule,
    L,
    M,
    footer,
    style: { familyId: id },
    proto,
  } = ctx;
  const photo = id === 'fresh-nature' || id === 'warm-editorial';
  const night = id === 'dark-tech';
  const poster = id === 'bold-contrast';
  const numbered = proto === 'process';
  let x = M,
    width = L;
  if (photo) ({ x, width } = plate(ctx, id === 'warm-editorial'));
  if (night) {
    plan.artwork = 'night-study';
    width = L * 0.59;
  }
  if (poster) posterPaper(ctx);
  const rail = !photo && !night;
  if (rail) {
    const side = L * 0.365;
    rule(M, 0.73, side, C.text, 0.062);
    text('slide-title', s.title, M, 1.26, side, 4.98, poster ? 61 : ctx.units(s.title) <= 8 ? 36 : 48, {
      face: F.title,
      bold: true,
      floor: 36,
      valign: 'top',
    });
    width = L - side - 0.61;
    x = M + side + 0.61;
  } else heading(ctx, x, width);
  const y0 = rail ? 0.7 : 1.99;
  const dy = (6.53 - y0) / items.length;
  items.forEach((it, i) => {
    const y = y0 + i * dy;
    const label = numbered ? it.step || ordinal(i) : ordinal(i);
    const body = numbered ? it.detail : it.body;
    const pad = 0.99;
    rule(x, y, width, i && !poster ? C.border : C.text, i ? 0.014 : 0.03);
    text('index-' + i, label, x, y + 0.18, 0.68, dy - 0.32, 22, {
      face: F.latin,
      bold: true,
      color: poster ? C.text : ctx.accent,
    });
    const hw = body ? width * 0.34 : width - pad;
    text('item-head-' + i, it.heading, x + pad, y + 0.18, hw, dy - 0.32, 25, { face: F.title, bold: true });
    if (body)
      text('item-label-' + i, body, x + pad + hw + 0.32, y + 0.18, width - pad - hw - 0.32, dy - 0.32, 17, {
        color: poster ? C.text : C.muted,
      });
  });
  footer(rail ? M : x, rail ? L : width);
}
