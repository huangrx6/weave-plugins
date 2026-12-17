import { editorial } from './editorial.mjs';
import { compose } from './composition.mjs';
import { diagramKind, drawDiagram } from './diagrams.mjs';
import { enterprisePage, header } from './enterprise.mjs';
import { usesJourney } from './interiors.mjs';
// These families share the ordinary chart, table, image and manual layouts.
// Give them a common title and source area regardless of which layout runs.
export function applyTemplate(ctx) {
  if (editorial(ctx,brand,corporateFooter)) return true;
  const {
    plan,
    s,
    proto,
    family: { cover: id },
    previewFrames,
  } = ctx;
  if (proto === 'compose') {
    header(ctx, brand);
    compose(ctx);
    corporateFooter(ctx);
    return true;
  }
  // Explicit diagram data takes precedence over a previous slide's variant.
  // Preserve all labels even when switching to a different theme.
  const kind = diagramKind(proto, s);
  if (kind) {
    if (id === 'enterprise') header(ctx, brand);
    else ctx.title();
    drawDiagram(ctx, kind);
    if (id === 'enterprise') corporateFooter(ctx);
    else ctx.footer();
    return true;
  }
  if (!['enterprise', 'anime', 'sketch'].includes(id)) return false;
  const auto = !s.variant || s.variant === 'auto';
  const photo = plan.frames.some((f) => !f.disabled && (f.path || (previewFrames && !f.optional)));
  if (proto === 'cover') {
    if (
      (id === 'enterprise' || s.rows?.length) &&
      auto &&
      !photo &&
      s.canvasEdits?.layout !== 'cover-enterprise'
    ) {
      opening(ctx);
      return true;
    }
    // Preserve explicit image placement and give very long titles the entire slide.
    if (
      photo ||
      !auto ||
      String(s.title)
        .split('\n')
        .reduce((n, t) => n + Math.max(1, Math.ceil(ctx.units(t) / (id === 'enterprise' ? 11 : 10))), 0) > 2
    )
      return false;
    cover(ctx, id);
    return true;
  }
  if (id === 'sketch' && !photo) plan.artwork = 'sketch-paper';
  const defaultFooter = ctx.footer;
  ctx.footer = (x = ctx.M, w = ctx.L) => {
    if (id === 'enterprise') corporateFooter(ctx, x, w);
    else if (id === 'sketch' && !photo) defaultFooter(x + 1.4, w - 1.4);
    else defaultFooter(x, w);
  };
  ctx.title = () => heading(ctx, id);
  if (id === 'enterprise' && auto && !photo && enterprisePage(ctx, brand)) return true;
  if (['section', 'statement', 'quote', 'closing'].includes(proto)) {
    interlude(ctx, id);
    return true;
  }
  if (usesJourney(ctx)) return false;
  if (auto && (proto === 'points' || (proto === 'process' && id !== 'enterprise'))) {
    const items = s.items || s.steps || [];
    if (
      items.length > 4 ||
      items.some((it) => ctx.units(it.step || '') > 3 || ctx.units(it.detail || it.body || '') > 32)
    )
      return false;
    if (id === 'anime') panels(ctx, items);
    else if (proto === 'process' && items.length > 2) notebook(ctx, items);
    else rows(ctx, items, id);
    return true;
  }
  return false;
}

function brand(ctx, right = false, M = ctx.M, L = ctx.L) {
  const { style, C, plan, text } = ctx;
  const { logo, name } = style.brand || {};
  if (logo) {
    plan.elements.push({
      type: 'image',
      options: { objectName: 'brand-logo', path: logo, x: right ? M + L - 1.7 : M, y: 0.51, w: 1.7, h: 0.53 },
    });
  }
  if (!right || !logo) {
    const x = right ? M + L - 2.26 : M + (logo ? 2.02 : 0);
    text(
      'brand-label',
      name,
      x,
      0.51,
      right ? 2.26 : Math.min(5.8, L - (logo ? 2.02 : 0)),
      0.53,
      right ? 15 : 19,
      {
        bold: true,
        align: right ? 'right' : 'left',
        color: C.primary,
        floor: 11,
      },
    );
  }
}
function corporateFooter(ctx, x = ctx.M, w = ctx.L) {
  const { style, s, C, pageNum, totalPages, text } = ctx;
  const source = s.source ? '来源  ' + String(s.source).replace(/^来源[：:]\s*/, '') : '';
  text(
    'footer-source',
    [style.brand?.footer, source].filter(Boolean).join('     /     '),
    x,
    6.71,
    w - 1.42,
    0.4,
    11,
    { color: C.muted, floor: 10 },
  );
  if (totalPages > 1)
    text('footer-page', pageNum + '  /  ' + totalPages, x + w - 1.1, 6.71, 1.1, 0.4, 12, {
      color: C.muted,
      align: 'right',
      floor: 10,
    });
}
// Opening spread. The right rail is part of the story (dates, decisions or
// handoffs supplied by the author). No logo, slogan or sample data is invented.
function opening(ctx) {
  const { M, L, s, plan, C, text, shape, rule, blendHex, F, units, fit } = ctx;
  const bg = blendHex('071626', C.primary, 0.11);
  const highlight = '79E5C0';
  const rows = Array.isArray(s.rows) ? s.rows.filter((r) => Array.isArray(r) && r.length).slice(0, 4) : [];
  const width = rows.length ? L * 0.575 : L;
  plan.background.color = bg;
  plan.layout = 'cover-opening';
  const logo = ctx.style.brand?.logo;
  if (logo) brand(ctx, true, M, L);
  const banner = [ctx.style.brand?.name, s.eyebrow].filter(Boolean).join('    /    ');
  text('cover-eyebrow', banner, M, 0.55, L - (logo ? 3.1 : 0), 0.44, 17, { color: highlight, bold: true });
  rule(M, 1.22, L, '456077', 0.015);
  const short = units(s.title) <= 9 && !String(s.title).includes('\n');
  const size = fit(s.title, width, 2.53, rows.length ? 63 : 76, 36, short ? 1 : 2);
  text('cover-title', s.title, M, 1.63, width, 2.53, size, {
    bold: true,
    face: F.title,
    color: 'FFFFFF',
    valign: 'bottom',
    floor: 36,
  });
  const single=fit(s.subtitle||'',width-.12,1.14,23,14,1);
  text('cover-subtitle', s.subtitle, M, 4.51, width, 1.14, single>=18?single:23, { color: 'D5E3F0', valign: 'top' });
  const x = M + width + 0.6,
    w = L - width - 0.6,
    pitch = 4.39 / Math.max(rows.length,1);
  if (rows.length) shape('schedule', x - 0.14, 1.49, w + 0.14, 4.51, bg);
  rows.forEach(([a, b], i) => {
    const y = 1.54 + i * pitch;
    const mid = y + pitch / 2;
    const r = 0.095;
    if (i < rows.length - 1)
      shape('route-' + i + '-badge', x - 0.015, mid + r, 0.03, pitch - r * 2, '437B80');
    shape('stop-' + i + '-badge', x - r, mid - r, r * 2, r * 2, highlight, 'ellipse');
    const sx = x + 0.36;
    const ink = i === 0 ? highlight : 'FFFFFF';
    text('milestone-' + i, a, sx, y + 0.04, w - 0.37, pitch * 0.53, 31, {
      bold: true,
      color: ink,
      lines: 1,
      valign: 'bottom',
    });
    text('event-' + i, b, sx, y + pitch * 0.56 + 0.04, w - 0.37, pitch * 0.4 - 0.04, 17, {
      color: 'C3D4E6',
      valign: 'top',
    });
  });
  rule(M + 1.23, 6.1, L - 1.23, '456077', 0.015);
  rule(M, 6.1, 1.23, highlight, 0.015);
  text('cover-meta', s.meta, M, 6.39, L, 0.45, 15, { color: 'C3D4E6' });
  const source = [ctx.style.brand?.footer, s.source].filter(Boolean).join('    /    ');
  text('footer-source', source, M, 6.88, L, 0.23, 11, { color: 'C3D4E6', floor: 10 });
}

function stripe({ rule, C }, x, y, w) {
  rule(x, y, w * 0.42, C.accent, 0.022);
  rule(x + w * 0.42, y, w * 0.58, C.secondary, 0.022);
}
// User-supplied artwork and plain covers still use the corporate lockup.
export function corporateCover(ctx, x, width) {
  cover(ctx, 'enterprise', x, width);
}
function cover(ctx, id, M = ctx.M, available = undefined) {
  const { plan, s, C, F, text, shape, rule, units } = ctx;
  if (!available) {
    plan.artwork = id;
    plan.layout = 'cover-' + id;
  }
  const business = id === 'enterprise',
    sketch = id === 'sketch';
  const w = available || (business ? 6.99 : sketch ? 6.34 : 6.74) - M;
  const size = business ? 41 : sketch ? 57 : 65;
  const lines = units(s.title) * size * 1.045 > w * 72 || String(s.title).includes('\n') ? 2 : 1;
  const h = business ? (lines === 2 ? 1.49 : 0.83) : lines === 2 ? 2.28 : 1.22;
  const baseline = business ? 4.1 : 3.94;
  if (business) {
    brand(ctx, false, M, w);
    stripe(ctx, M, baseline + 0.1, 4.82);
    corporateFooter(ctx, M, available || ctx.L);
  } else if (sketch)
    shape('underline-badge', M, baseline + 0.09, 3.2, 0.067, C.accent, 'rect', C.accent, 0, -2);
  else {
    rule(M, baseline + 0.09, 1.42, C.accent, 0.085);
    rule(M + 1.53, baseline + 0.09, 0.43, C.primary, 0.085);
  }
  text('cover-eyebrow', s.eyebrow, M, baseline - h - 0.42, w, 0.37, 15, {
    bold: true,
    color: C.primary,
    floor: 11,
  });
  text('cover-title', s.title, M, baseline - h, w, h, size, {
    bold: true,
    face: F.title,
    floor: 36,
    lines,
    valign: 'bottom',
  });
  const short = !String(s.subtitle).includes('\n') && units(s.subtitle || '') < 16;
  text('cover-subtitle', s.subtitle, M, baseline + 0.36, w, short ? 0.45 : 0.92, business ? 18 : 22, {
    color: C.muted,
    valign: 'top',
  });
  text('cover-meta', s.meta, M, baseline + (short ? 1.13 : 1.6), w, 0.56, 15, {
    color: C.muted,
    valign: 'top',
  });
}
function heading(ctx, id) {
  const { M, L, s, C, F, text, shape, rule, align, style, units } = ctx;
  const enterprise = id === 'enterprise',
    sketch = id === 'sketch';
  const marked = enterprise && (style.brand?.logo || style.brand?.name);
  const offset = id === 'anime' ? 0.58 : 0;
  const width = L - offset - (marked ? 2.6 : 0);
  const long = units(s.title) * 42 * 1.045 > width * 72 || String(s.title).includes('\n');
  if (enterprise) {
    brand(ctx, true);
    stripe(ctx, M, 1.67, 1.48);
    rule(M + 1.48, 1.67, L - 1.48, C.border);
  } else if (sketch) {
    shape('marker-badge', M, 1.51, 2.82, 0.09, C.surface, 'rect', C.surface, 0, -1.5);
    shape('pencil-badge', M + 0.13, 1.58, 2.12, 0.027, C.accent, 'rect', C.accent, 0, -1);
  } else {
    for (let i = 0; i < 2; i++)
      shape(
        'slant-' + i + '-badge',
        M + 0.18 * i,
        0.68,
        0.105,
        0.62,
        i ? C.accent : C.primary,
        'rect',
        C.text,
        0,
        18,
      );
  }
  text('slide-title', s.title, M + offset, long ? 0.5 : 0.55, width, long ? 1.15 : 0.91, sketch ? 44 : 39, {
    align,
    bold: true,
    face: F.title,
    floor: 36,
  });
}
function rows(ctx, items, id) {
  const { M, L, plan, proto, C, F, text, rule, shape, body } = ctx;
  const sketch = id === 'sketch';
  ctx.title();
  plan.layout = proto + (sketch ? '-notes' : '-register');
  const pitch = Math.min(1.92, 4.64 / items.length),
    h = pitch - 0.32;
  items.forEach((it, i) => {
    const y = 1.93 + (4.64 - pitch * items.length) / 2 + i * pitch;
    const key = it.step || String(i + 1).padStart(sketch ? 1 : 2, '0');
    if (sketch) {
      shape(
        'circle-' + i + '-badge',
        M,
        y + h / 2 - 0.29,
        0.61,
        0.58,
        C.surface,
        'ellipse',
        C.primary,
        1.6,
        6 * i - 5,
      );
      rule(M + 0.92, y + h + 0.12, L - 0.92, C.border);
    } else if (i) rule(M, y - 0.16, L);
    text(
      'item-num-' + i,
      key,
      M,
      sketch ? y + h / 2 - 0.27 : y,
      sketch ? 0.61 : 0.81,
      sketch ? 0.54 : h,
      sketch ? 24 : 29,
      {
        align: sketch ? 'center' : 'left',
        face: sketch ? F.title : F.latin,
        color: sketch ? C.text : C.primary,
        bold: true,
      },
    );
    text('item-head-' + i, it.heading, M + 1.15, y, L * 0.26, h, sketch ? 28 : 23, {
      bold: true,
      face: F.title,
      color: sketch ? C.primary : C.text,
    });
    const inset = L * 0.26 + 1.48;
    text('item-body-' + i, it.body || it.detail, M + inset, y, L - inset, h, body, { color: C.muted });
  });
  ctx.footer();
}
function notebook(ctx, items) {
  const { M, L, F, C, text, shape, body, plan } = ctx;
  ctx.title();
  plan.layout = 'process-notebook';
  const w = (L - 0.6) / 2;
  items.forEach((item, i) => {
    const x = M + (i % 2) * (w + 0.6),
      y = 2 + Math.floor(i / 2) * 2.36;
    shape(
      'stroke-' + i + '-badge',
      x,
      y + 0.83,
      w * 0.51,
      0.065,
      C.surface,
      'rect',
      C.surface,
      0,
      i % 2 ? -1.8 : 1.2,
    );
    text('step-' + i, item.step || String(i + 1).padStart(2, '0'), x, y, 0.83, 0.71, 29, {
      face: F.title,
      color: C.accent,
      bold: true,
    });
    text('step-head-' + i, item.heading, x + 1.16, y, w - 1.16, 0.71, 29, {
      face: F.title,
      color: C.primary,
      bold: true,
    });
    text('step-detail-' + i, item.detail, x, y + 1.03, w, 0.91, body, { valign: 'top' });
  });
  ctx.footer();
}
function panels(ctx, items) {
  const { M, L, plan, C, F, text, body, shape } = ctx;
  ctx.title();
  plan.layout = ctx.proto + '-panels';
  const gap = 0.34,
    w = (L - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const x = M + i * (w + gap),
      y = 2.02;
    shape('panel-' + i, x, y, w, 4.14, i % 2 ? C.surface : 'FFFFFF', 'rect', C.text, 2.1);
    text('panel-step-' + i, it.step || String(i + 1).padStart(2, '0'), x + 0.2, y + 0.13, w - 0.4, 1, 55, {
      face: F.latin,
      bold: true,
      italic: true,
      color: C.primary,
    });
    text('panel-head-' + i, it.heading, x + 0.2, y + 1.49, w - 0.4, 0.77, 26, { bold: true, face: F.title });
    text('panel-copy-' + i, it.body || it.detail, x + 0.2, y + 2.58, w - 0.4, 1.41, body, { valign: 'top' });
  });
  ctx.footer();
}

function interlude(ctx, id) {
  const { plan, proto, C, F, M, L, s, text, shape, rule, body } = ctx;
  const anime = id === 'anime',
    enterprise = id === 'enterprise';
  const closing = proto === 'closing',
    section = proto === 'section',
    quote = proto === 'quote';
  const actions = closing && s.nextSteps?.length;
  const label = section ? s.number : closing ? '' : s.title;
  const main = quote ? s.quote : proto === 'statement' ? s.statement : s.title;
  const detail = quote ? [s.author, s.role].filter(Boolean).join('    /    ') : s.supporting || s.subtitle;
  const align =
    s.variant === 'left' || actions ? 'left' : s.variant === 'center' || anime ? 'center' : 'left';
  plan.layout = proto + '-' + id;
  if (anime) plan.artwork = 'anime-scene';
  if (enterprise) brand(ctx, true);
  const inset = section && !anime && align === 'left' ? 2.51 : 0;
  const w = actions ? L * 0.49 : L - inset;
  if (inset) {
    text('section-number', label, M, 2.26, 2.06, 1.75, 92, {
      face: enterprise ? F.latin : F.title,
      bold: true,
      color: C.primary,
    });
  } else {
    text('eyebrow', label === main ? '' : label, M, anime ? 0.65 : 1.13, L, 0.78, section ? 44 : 21, {
      align,
      bold: true,
      color: C.primary,
      face: F.title,
    });
  }
  const x = M + inset;
  const y = anime ? 1.5 : 2.04;
  text(proto + '-title', main, x, y, w, 2.03, quote ? 44 : enterprise ? 49 : 57, {
    bold: !quote,
    face: F.title,
    floor: 36,
    align,
  });
  if (enterprise) stripe(ctx, x, y + 2.16, Math.min(w, 4.85));
  if (id === 'sketch') shape('marker-badge', x, y + 2.15, 3.1, 0.08, C.accent, 'rect', C.accent, 0, -2);
  text(proto + '-subtitle', detail, x, y + 2.41, w, 1.11, body + 4, { valign: 'top', align, color: C.muted });
  if (actions) {
    const rx = M + L * 0.55;
    rule(rx, y + 0.14, L * 0.45, C.primary, 0.035);
    text(
      'next-steps',
      s.nextSteps.map((step, i) => String(i + 1).padStart(2, '0') + '    ' + step).join('\n'),
      rx,
      y + 0.54,
      L * 0.45,
      3.05,
      body + 1,
      { valign: 'top', paraSpaceAfter: 11 },
    );
  }
  if (closing && !anime) text('footer-contact', s.contact, M, 6.04, L, 0.36, 14, { align, color: C.muted });
  if (anime) {
    text(
      'footer-source',
      [closing ? s.contact : '', s.source ? '来源  ' + s.source : ''].filter(Boolean).join('   /   '),
      M,
      5.13,
      L,
      0.42,
      12,
      { floor: 10, align: 'center', color: C.muted },
    );
  } else ctx.footer();
}
