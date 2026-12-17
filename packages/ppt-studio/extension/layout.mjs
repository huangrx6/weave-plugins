import {scorePlan} from './score.mjs';
import { balance } from './typography.mjs';
import { composeInterior } from './interiors.mjs';
import { finishBackdrop } from './backdrop.mjs';
import { applyTemplate, corporateCover } from './templates.mjs';
import { normalizeStyle } from './presets.mjs';
import { direction, visualPlan, normalizeSlide, variants } from './design.mjs';
function relLuminance(hex) {
  const n = parseInt(hex, 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const la = relLuminance(hexA);
  const lb = relLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function blendHex(hexA, hexB, ratio) {
  const a = parseInt(hexA, 16);
  const b = parseInt(hexB, 16);
  const mix = (shift) =>
    Math.round(((a >> shift) & 255) * (1 - ratio) + ((b >> shift) & 255) * ratio)
      .toString(16)
      .padStart(2, '0');
  return `${mix(16)}${mix(8)}${mix(0)}`.toUpperCase();
}

function onColor(bgHex, light = 'FFFFFF', dark = '111827') {
  return contrastRatio(light, bgHex) >= contrastRatio(dark, bgHex) ? light : dark;
}

function pickHighContrastAccent(bgHex, accentHex, fallbackHex) {
  if (contrastRatio(accentHex, bgHex) >= 3.2) return accentHex;
  const target = relLuminance(bgHex) < 0.25 ? 'FFFFFF' : '0F172A';
  for (const ratio of [0.4, 0.58, 0.74]) {
    const tinted = blendHex(accentHex, target, ratio);
    if (contrastRatio(tinted, bgHex) >= 4.5) return tinted;
  }
  return fallbackHex;
}

// All dimensions are inches and type sizes are points. Every renderer consumes
// the same ordered list of editable PowerPoint objects.
const families = {
  enterprise: { cover: 'enterprise', stats: 'columns', points: 'rows', process: 'timeline', margin: 0.65 },
  anime: { cover: 'anime', stats: 'focus', points: 'columns', process: 'timeline', margin: 0.73 },
  sketch: { cover: 'sketch', stats: 'rows', points: 'rows', process: 'ledger', margin: 0.85 },
  business: { cover: 'ink', stats: 'rows', points: 'columns', process: 'ledger', margin: 0.76 },
  minimal: { cover: 'matrix', stats: 'columns', points: 'rows', process: 'timeline', margin: 0.66 },
  'dark-tech': { cover: 'orbit', stats: 'focus', points: 'columns', process: 'timeline', margin: 0.8 },
  'fresh-nature': { cover: 'leaf', stats: 'columns', points: 'focus', process: 'timeline', margin: 0.88 },
  'warm-editorial': { cover: 'sun', stats: 'columns', points: 'rows', process: 'ledger', margin: 0.78 },
  'bold-contrast': { cover: 'poster', stats: 'focus', points: 'grid', process: 'ledger', margin: 0.65 },
  'oriental-minimal': { cover: 'seal', stats: 'rows', points: 'rows', process: 'ledger', margin: 1.04 },
};

const ordinal = (n) => String(n).padStart(2, '0');
const units = (line) =>
  Array.from(String(line)).reduce(
    (n, ch) =>
      n + (/[^\x00-\xff]/.test(ch) ? 1 : /[A-Z%+@]/.test(ch) ? 0.75 : /[ .,il]/.test(ch) ? 0.32 : 0.59),
    0,
  );
function fit(value, w, h, size, min, rows = Infinity) {
  const widths = String(value).split('\n').map(units);
  for (let pt = Math.floor(size); pt > min; pt--) {
    const count = widths.reduce(
      (sum, line) => sum + Math.max(1, Math.ceil((line * pt * 1.045) / (72 * w))),
      0,
    );
    if (count <= rows && count * pt * 1.24 <= 72 * h) return pt;
  }
  return min;
}

function pageContext(entry, style, pageNum, totalPages, previewFrames) {
  const { prototype: proto, slots: s } = normalizeSlide(entry);
  const family = families[style.familyId] || families.business;
  const C = style.colors,
    F = style.fonts,
    R = style.rules;
  const { width: W, height: H } = style.size,
    M = Math.max(family.margin, Math.min(1.1, style.grid.marginX)),
    L = W - 2 * M;
  const frames = visualPlan({ prototype: proto, slots: s }, style, pageNum - 1);
  const plan = {
    width: W,
    height: H,
    theme: direction(style),
    frames,
    artwork: /** @type {string | undefined} */ (undefined),
    background: /** @type {{ color: string, photo?: {path:string, left:boolean}, stops?: Array<{at:number,color:string,opacity:number}> }} */ ({ color: C.bg }),
    elements: [],
    layout: proto,
  };
  const align = ['center', 'left'].includes(s.variant) ? s.variant : R.titleAlign;
  const body = R.bodySize;
  const accent = pickHighContrastAccent(
    C.bg,
    ['enterprise', 'anime'].includes(style.familyId) ? C.primary : C.accent,
    C.text,
  );
  function text(name, value, x, y, w, h, size, opts = {}) {
    if (value == null || !String(value).trim()) return;
    const data = String(value).trim();
    const { floor = 14, lines, face = F.body, background = plan.background.color, ...rest } = opts;
    const usableHeight = h - (data.split('\n').length * (rest.paraSpaceAfter || 0)) / 72;
    const fontSize = fit(data, w, usableHeight, size, floor, lines);
    if (rest.color && fontSize < 24 && contrastRatio(background, rest.color) < 4.5) {
      rest.color =
        contrastRatio(C.text, background) >= 4.5 ? C.text : onColor(background);
    }
    plan.elements.push({
      type: 'text',
      data,
      options: {
        objectName: name,
        isTextBox: true,
        x,
        y,
        w,
        h,
        fontFace: face,
        fontSize,
        color: C.text,
        margin: 0,
        paraSpaceAfter: 0,
        paraSpaceBefore: 0,
        align: 'left',
        valign: 'middle',
        ...rest,
      },
    });
  }
  function shape(name, x, y, w, h, color, kind = 'rect', stroke = color, weight = 0, rotate = 0) {
    plan.elements.push({
      type: 'shape',
      kind,
      options: {
        objectName: name,
        x,
        y,
        w,
        h,
        rotate,
        fill: { color },
        line: { color: stroke, width: weight },
      },
    });
  }
  // Keep linework separate from content. No visible text is baked into artwork.
  function rule(x, y, w, color = C.border, thickness = 0.013) {
    shape('rule-' + plan.elements.length + '-badge', x, y, w, thickness, color);
  }
  function title(value = s.title) {
    text('slide-title', value, M, 0.54, L, 1.34, Math.max(R.titleSize, 40), {
      face: F.title,
      bold: true,
      align,
      floor: 36,
      valign: 'top',
    });
  }
  function footer(x = M, w = L, ink = C.muted) {
    const source = s.source ? String(s.source).replace(/^来源[：:]\s*/, '') : '';
    text('footer-source', source ? '来源  ' + source : '', x, 6.71, w - 1.02, 0.4, 11, {
      floor: 10,
      color: ink,
    });
    if (totalPages > 1)
      text('footer-page', ordinal(pageNum), x + w - 0.76, 6.71, 0.76, 0.4, 12, {
        floor: 10,
        align: 'right',
        color: ink,
        face: F.latin,
      });
  }
  return {
    plan,
    style,
    pageNum,
    totalPages,
    units,
    contrastRatio,
    onColor,
    blendHex,
    fit,
    s,
    C,
    F,
    R,
    W,
    H,
    M,
    L,
    family,
    align,
    proto,
    previewFrames,
    accent,
    body,
    text,
    shape,
    rule,
    title,
    footer,
  };
}

// Artwork only occupies an unused image slot on a text-only cover. Simple
// primitives remain editable and require neither a model nor an image service.
function coverArt(ctx, x, y, d) {
  const { family, C, shape, plan } = ctx;
  const circle = (i, l, t, size, fill, stroke = fill, weight = 0) =>
    shape('motif-disc-' + i, x + l * d, y + t * d, size * d, size * d, fill, 'ellipse', stroke, weight);
  switch (family.cover) {
    case 'sun': {
      circle(0, 0, 0, 1, C.accent);
      for (let i = 0; i < 6; i++) {
        const t = 0.61 + 0.056 * i;
        const a = Math.sqrt(0.25 - (t - 0.5) ** 2);
        shape(
          'motif-horizon-' + i + '-badge',
          x + (0.5 - a) * d,
          y + t * d,
          2 * a * d,
          (0.006 + i * 0.002) * d,
          C.bg,
        );
      }
      break;
    }
    case 'matrix':
      for (let i = 0; i < 16; i++) {
        const col = i % 4,
          row = Math.floor(i / 4),
          size = 0.064 + (3 - Math.abs(col + row - 3)) * 0.043;
        circle(i, (col + 0.5) / 4 - size / 2, (row + 0.5) / 4 - size / 2, size, C.accent);
      }
      break;
    case 'orbit':
      for (let i = 0; i <= 10; i++)
        circle(
          i,
          0.067 * i,
          0.04 * i,
          1 - 0.079 * i,
          plan.background.color,
          blendHex(C.accent, C.bg, i * 0.05),
          1.15,
        );
      break;
    case 'leaf':
      for (let i = 0; i < 5; i++) {
        const l = [0.23, 0.32, 0.375, 0.32, 0.24][i];
        const fill = blendHex(C.bg, C.primary, i * 0.105);
        for (const side of [-1, 1]) {
          const cx = 0.5 + side * (l / 2 + 0.018);
          shape(
            'motif-leaf-' + i + '-' + side + '-badge',
            x + (cx - l / 2) * d,
            y + (0.046 + 0.193 * i) * d,
            d * l,
            d * 0.108,
            fill,
            'ellipse',
            fill,
            0,
            side > 0 ? 332 : 28,
          );
        }
      }
      break;
  }
}

function picture(ctx) {
  const { plan, s, C, F, R, W, M, L, family, text, rule, shape, body, proto, previewFrames, footer, accent } =
    ctx;
  const cover = proto === 'cover',
    kind = family.cover;
  const shown = plan.frames.filter((f) => !f.disabled && (f.path || (previewFrames && !f.optional)));
  const photo = shown[0],
    left = photo?.side === '左';
  const inverse = cover && ['ink', 'poster', 'leaf'].includes(kind);
  const bg = inverse ? (kind === 'poster' ? C.accent : C.primary) : C.bg;
  plan.background.color = bg;
  const ink = inverse ? onColor(bg, 'FFFFFF', '101010') : C.text;
  const muted = inverse ? blendHex(ink, bg, 0.18) : C.muted;
  let x = M,
    w = L;
  if (photo) {
    x = left ? photo.box.x + photo.box.w + 0.58 : M;
    w = (left ? W - M : photo.box.x - 0.58) - x;
    shown.forEach((f) =>
      plan.elements.push({
        type: 'image',
        options: {
          ...f.box,
          objectName: 'photo-' + f.id,
          path: f.path || '',
          frameLabel: f.ratio + ' · ' + f.pixels,
        },
      }),
    );
  }
  plan.layout = proto + '-' + (photo ? (left ? 'image-left' : 'image-right') : cover ? kind : 'text');
  if (cover && kind === 'enterprise') return corporateCover(ctx, x, w);
  if (!cover && !photo) {
    ctx.title();
    const copy = [s.body, ...(s.bullets || [])].filter(Boolean);
    if (s.heading && copy.length) {
      text('split-heading', s.heading, M, 2.03, L * 0.4, 3.82, 38, {
        face: F.title,
        color: accent,
        bold: true,
      });
      x = M + L * 0.46;
      w = L * 0.54;
    } else if (s.heading) copy.push(s.heading);
    const step = Math.min(1.26, 4.6 / Math.max(1, copy.length));
    copy.forEach((line, i) => {
      const y = 1.92 + (4.6 - step * copy.length) / 2 + step * i;
      if (copy.length > 1) rule(x, y - 0.08, w);
      text('split-line-' + i, line, x, y, w, step - 0.3, copy.length === 1 ? 28 : body + 2);
    });
    footer();
    return;
  }
  if (!cover) {
    text('eyebrow', s.eyebrow, x, 0.58, w, 0.45, 15, { bold: true, color: accent });
    const lines = [s.body, ...(s.bullets || [])].filter(Boolean);
    text('slide-title', s.title, x, lines.length ? 1.07 : 1.53, w, 1.8, 53, {
      face: F.title,
      bold: true,
      floor: 36,
      valign: 'bottom',
    });
    text('split-heading', s.heading, x, lines.length ? 3 : 3.55, w, 0.72, body + 5, { bold: !!lines.length });
    if (lines.length)
      text('split-copy', lines.join('\n'), x, s.heading ? 4.03 : 3.2, w, s.heading ? 2.45 : 3.2, body, {
        valign: 'top',
      });
    footer(x, w);
    return;
  }
  const art = !photo && ['sun', 'orbit', 'leaf', 'matrix'].includes(kind) && units(s.title) <= 16;
  if (art) {
    const d = kind === 'matrix' ? 4.65 : 4.95;
    coverArt(ctx, W - M - d, (7.5 - d) / 2, d);
    w = L - d - 0.48;
  }
  const centered = !photo && kind === 'seal',
    pos = centered ? 'center' : 'left';
  if (!photo && kind === 'ink') rule(M, 1.23, L, muted, 0.018);
  if (!photo && kind === 'poster') rule(M, 5.87, L, ink, 0.092);
  if (centered) shape('motif-seal', W / 2 - 0.105, 1.08, 0.21, 0.21, C.accent);
  const size = { ink: 92, poster: 119, sun: 97, matrix: 90, orbit: 84, leaf: 85, seal: 72 }[kind];
  const baseline = kind === 'ink' && !photo ? 4.68 : kind === 'poster' && !photo ? 3.98 : 3.86;
  const oneLine = units(s.title) * 52 < w * 70;
  text('cover-eyebrow', s.eyebrow, x, 0.59, w, 0.43, 15, { color: muted, align: pos, bold: true });
  text('cover-title', s.title, x, baseline - 2.51, w, 2.51, Math.max(R.coverTitleSize, size || 64), {
    face: F.title,
    bold: kind !== 'seal',
    floor: 36,
    color: ink,
    align: pos,
    valign: 'bottom',
    lines: oneLine ? 1 : 2,
  });
  text('cover-subtitle', s.subtitle, x, baseline + 0.23, w, 1.04, 24, {
    color: muted,
    align: pos,
    valign: 'top',
  });
  text('cover-meta', s.meta, x, 6.35, w, 0.53, 15, { color: muted, align: pos });
}

function statement(ctx) {
  const { s, plan, M, L, C, F, text, rule, align, body, accent, family, footer, proto } = ctx;
  const quote = proto === 'quote';
  const main = quote ? s.quote : s.statement;
  const support = quote ? [s.author, s.role].filter(Boolean).join('   /   ') : s.supporting;
  const split =
    !quote &&
    support &&
    align !== 'center' &&
    ['matrix', 'poster'].includes(family.cover) &&
    units(main) <= 19;
  const center =
    align === 'center' || (s.variant !== 'left' && ['orbit', 'seal', 'leaf'].includes(family.cover));
  const pos = center ? 'center' : 'left';
  plan.layout = split
    ? 'split-statement'
    : quote
      ? 'quotation'
      : center
        ? 'centered-statement'
        : 'display-statement';
  const heading = s.title !== main ? s.title : '';
  text('eyebrow', heading, M, 0.68, L, 0.6, 18, { color: accent, align: pos, bold: true });
  if (split) {
    const w = L * 0.57;
    text('statement-title', main, M, 1.7, w, 4.3, 69, {
      face: F.title,
      bold: true,
      floor: 36,
      lines: units(main) < 12 ? 1 : 2,
    });
    rule(M + w + 0.58, 2.86, L - w - 0.58, accent, 0.045);
    text('statement-supporting', support, M + w + 0.58, 3.28, L - w - 0.58, 2.65, 23, { valign: 'top' });
  } else {
    const size = quote ? 48 : units(main) <= 10 ? 75 : 54;
    text('statement-title', main, M, 1.55, L, support ? 3.1 : 4.15, size, {
      face: F.title,
      align: pos,
      bold: !quote,
      floor: 36,
      lines: units(main) <= 15 ? 1 : 2,
    });
    text('statement-supporting', support, M, 4.97, L, 1.1, body + 4, {
      align: pos,
      color: C.muted,
      valign: 'top',
    });
  }
  footer();
}

// Size like quantities together. A long value should never look less important
// solely because the adjacent number happened to have fewer digits.
function list(ctx) {
  const { s, plan, C, F, M, L, body, family, proto, accent, title, footer, text, rule } = ctx;
  const stats = proto === 'stats';
  const items = (stats ? s.metrics : s.items) || [],
    n = items.length;
  const head = (it) => (stats ? it.value : it.heading);
  const label = (it) => (stats ? it.label : it.body);
  const hasDetails = stats && items.some((it) => it.detail);
  let mode = s.variant && s.variant !== 'auto' ? s.variant : family[proto];
  if (n === 1) mode = 'columns';
  if (mode === 'grid' && n <= 2) mode = 'columns';
  if (mode === 'focus' && n === 4 && hasDetails) mode = 'grid';
  if ((!s.variant || s.variant === 'auto') && n === 4 && items.some((it) => units(label(it) || '') > 20))
    mode = 'grid';
  plan.layout = proto + '-' + mode;
  title();
  const face = stats ? F.latin : F.title;
  const emphasis = stats ? accent : C.text;
  const num = (i, x, y, w, h, size, color = C.text, extra = {}) =>
    text('item-head-' + i, head(items[i]), x, y, w, h, size, {
      face: stats && /[^\x00-\xff]/.test(head(items[i])) ? F.body : face,
      color,
      bold: true,
      ...extra,
    });
  const detail = (i, x, y, w, h, extra = {}) =>
    text('item-label-' + i, label(items[i]), x, y, w, h, body + 1, { ...extra });
  const note = (i, x, y, w, h, extra = {}) =>
    text('item-detail-' + i, items[i].detail, x, y, w, h, body - 1, { color: C.muted, ...extra });
  const sameSize = (w, h, max) =>
    Math.min(
      ...items.map((it) =>
        fit(
          head(it),
          stats && /[^\x00-\xff]/.test(head(it)) ? w * 0.83 : w,
          h,
          max,
          stats ? 23 : 17,
          stats ? 1 : 2,
        ),
      ),
    );
  if (mode === 'rows') {
    const step = Math.min(1.9, 4.72 / n),
      y0 = 1.93 + (4.72 - n * step) / 2;
    const width = L * (stats ? 0.31 : 0.35),
      size = sameSize(width, step - 0.33, stats ? 54 : 26);
    for (let i = 0; i < n; i++) {
      const y = y0 + step * i;
      rule(M, y - 0.105, L, i ? C.border : C.text);
      num(i, M, y, width, step - 0.33, size, emphasis);
      detail(i, M + width + 0.35, y, hasDetails ? L * 0.26 : L - width - 0.35, step - 0.33);
      note(i, M + L * 0.64, y, L * 0.36, step - 0.33);
    }
  } else if (mode === 'focus') {
    const w = L * 0.45,
      rx = M + w + 0.65,
      rw = L - w - 0.65;
    num(0, M, 2.02, w, 2.15, stats ? 107 : 42, emphasis, { valign: 'bottom', lines: stats ? 1 : 2 });
    detail(0, M, 4.48, w, hasDetails ? 0.8 : 1.67, { valign: 'top' });
    note(0, M, 5.58, w, 0.84);
    const step = 4.5 / (n - 1);
    for (let i = 1; i < n; i++) {
      const y = 2.04 + (i - 1) * step;
      rule(rx, y - 0.14, rw);
      num(i, rx, y, rw * 0.4, step - 0.31, stats ? 46 : 24, C.text, { lines: stats ? 1 : 2 });
      detail(i, rx + rw * 0.4 + 0.31, y, rw * 0.6 - 0.31, hasDetails ? 0.8 : step - 0.31);
      note(i, rx + rw * 0.4 + 0.31, y + 1.1, rw * 0.6 - 0.31, 0.8);
    }
  } else if (mode === 'grid') {
    const w = (L - 0.56) / 2,
      size = sameSize(w, 1, stats ? 57 : 28);
    for (let i = 0; i < n; i++) {
      const x = M + (w + 0.56) * (i % 2),
        y = 1.91 + Math.floor(i / 2) * 2.37;
      rule(x, y - 0.06, w);
      num(i, x, y, w, 1, size, emphasis);
      if (hasDetails) {
        detail(i, x, y + 1.31, w * 0.42, 0.74);
        note(i, x + w * 0.42 + 0.31, y + 1.31, w * 0.58 - 0.31, 0.74);
      } else detail(i, x, y + 1.31, w, 0.74);
    }
  } else {
    const gap = 0.47,
      w = (L - gap * (n - 1)) / n;
    const center = family.cover === 'leaf' || n === 1;
    const pos = center ? 'center' : 'left',
      opts = { align: pos };
    const height = stats ? (hasDetails ? 1.82 : 2.35) : 1.35;
    const size = sameSize(w, height, stats ? (n === 1 ? 126 : n === 2 ? 114 : 96) : 34);
    const y = stats ? 2.03 : 2.38;
    for (let i = 0; i < n; i++) {
      const x = M + i * (w + gap);
      if (!stats || family.cover === 'matrix') rule(x, 1.97, w, i ? C.border : accent, 0.022);
      num(i, x, y, w, height, size, emphasis, { ...opts, valign: 'bottom' });
      detail(i, x, y + height + 0.32, w, hasDetails ? 0.82 : stats ? 1.48 : 2.3, { ...opts, valign: 'top' });
      note(i, x, y + height + 1.44, w, 1.05, { ...opts, valign: 'top' });
    }
  }
  footer();
}

function processPage(ctx) {
  const { s, plan, C, F, M, L, family, accent, body, text, rule, title, footer } = ctx;
  title();
  const steps = s.steps || [],
    n = steps.length;
  const ledger = family.process === 'ledger' || n > 4 || steps.some((it) => units(it.detail || '') > 32);
  plan.layout = ledger ? 'numbered-rows' : 'timeline';
  const wide = steps.some((it) => units(it.step || '') > 3);
  const stepWidth = wide ? 1.6 : 1.03;
  const step = Math.min(1.95, 4.74 / n);
  const w = (L - 0.38 * (n - 1)) / n;
  steps.forEach((it, i) => {
    const id = it.step || ordinal(i + 1);
    if (ledger) {
      const y = 1.94 + (4.74 - n * step) / 2 + step * i,
        h = step - 0.31;
      const headW = L * 0.285;
      const detailX = M + stepWidth + headW + 0.68;
      rule(M, y - 0.13, L, i ? C.border : C.text);
      text('step-num-' + i, id, M, y, stepWidth, h, 37, { face: F.latin, color: accent, lines: 1 });
      text('step-head-' + i, it.heading, M + stepWidth + 0.33, y, headW, h, 25, {
        bold: true,
        face: F.title,
      });
      text('step-detail-' + i, it.detail, detailX, y, M + L - detailX, h, body, { color: C.muted });
    } else {
      const x = M + i * (w + 0.38);
      text('step-num-' + i, id, x, 1.88, w, 1.27, 63, { face: F.latin, color: accent, bold: true, lines: 1 });
      rule(x, 3.43, w, i ? C.border : accent, 0.024);
      text('step-head-' + i, it.heading, x, 3.77, w, 0.72, 25, { bold: true, face: F.title });
      text('step-detail-' + i, it.detail, x, 4.8, w, 1.55, body, { color: C.muted, valign: 'top' });
    }
  });
  footer();
}

function compare(ctx) {
  const { s, C, F, M, L, body, accent, title, footer, text, rule } = ctx;
  title();
  const cols = s.columns || [],
    w = (L - 0.58 * (cols.length - 1)) / cols.length;
  cols.forEach((col, i) => {
    const x = M + i * (w + 0.58);
    const color = col.highlight ? accent : C.text;
    rule(x, 1.95, w, col.highlight ? C.accent : C.border, col.highlight ? 0.055 : 0.018);
    text('tag-' + i, col.tag, x, 2.22, w, 0.43, 15, { color, bold: !!col.highlight });
    text('compare-head-' + i, col.heading, x, 2.98, w, 0.82, 28, { face: F.title, bold: true, color });
    text('compare-body-' + i, (col.points || []).join('\n'), x, 4.14, w, 2.35, body + 1, {
      valign: 'top',
      paraSpaceAfter: col.points?.length > 4 ? 1 : 6,
    });
  });
  footer();
}

function divider(ctx) {
  const { s, plan, proto, C, F, M, L, family, accent, text, rule, align, body } = ctx;
  const section = proto === 'section';
  const night = relLuminance(C.bg) < 0.2;
  const poster = family.cover === 'poster';
  const bg = night ? C.bg : poster ? C.accent : C.primary;
  const ink = night ? C.text : onColor(bg, 'FFFFFF', '101010');
  const muted = blendHex(ink, bg, 0.21);
  plan.background.color = bg;
  const centered =
    align === 'center' || (s.variant !== 'left' && ['seal', 'leaf', 'orbit'].includes(family.cover));
  const pos = centered ? 'center' : 'left';
  const actions = !section && s.nextSteps?.length;
  const sideNumber = section && !centered && s.number;
  const x = sideNumber ? M + L * 0.29 : M;
  const w = actions ? L * 0.51 : M + L - x;
  if (section) {
    text(
      'section-number',
      s.number,
      M,
      sideNumber ? 1.82 : 0.77,
      sideNumber ? L * 0.255 : L,
      sideNumber ? 2.26 : 1.18,
      sideNumber ? 112 : 54,
      { face: F.latin, color: night ? accent : muted, align: pos },
    );
  }
  text(proto + '-title', s.title, x, section ? 2.01 : 1.58, w, section ? 2.13 : 2.56, section ? 58 : 89, {
    face: F.title,
    bold: true,
    color: ink,
    align: actions ? 'left' : pos,
    floor: 36,
    valign: 'bottom',
  });
  text(proto + '-subtitle', s.subtitle, x, 4.49, w, 1.37, body + 6, {
    color: muted,
    align: actions ? 'left' : pos,
    valign: 'top',
  });
  if (actions) {
    const rx = M + L * 0.57,
      rw = L * 0.43;
    rule(rx, 1.96, rw, muted);
    text(
      'next-steps',
      s.nextSteps.map((step, i) => ordinal(i + 1) + '    ' + step).join('\n'),
      rx,
      2.49,
      rw,
      3.62,
      body + 1,
      { color: ink, paraSpaceAfter: 10, valign: 'top' },
    );
  }
  if (!section)
    text('footer-contact', s.contact, M, 6.44, L, 0.43, 14, { align: actions ? 'left' : pos, color: muted });
}

function chart(ctx) {
  const { s, plan, C, F, M, L, body, title, footer, text, rule, accent } = ctx;
  title();
  const hasNotes = !!s.takeaways?.length;
  const chartType = ['bar', 'col', undefined].includes(s.chartType) ? 'bar' : s.chartType;
  const data = (s.series || []).map((series, i) => ({
    name: series.name || String(i + 1),
    labels: s.categories,
    values: series.values,
  }));
  const stacked = !!s.stacked;
  const w = hasNotes ? L * 0.63 : L;
  const base = contrastRatio(C.primary, C.accent) > 2.3 ? C.primary : blendHex(C.text, C.bg, 0.48);
  const options = {
    x: M,
    y: 1.98,
    w,
    h: 4.4,
    objectName: 'chart',
    chartColors: [accent, accent === C.primary ? C.accent : base, C.secondary, C.muted],
    showLegend: data.length > 1 || ['pie', 'doughnut'].includes(chartType),
    legendPos: 'b',
    legendColor: C.text,
    legendFontFace: F.body,
    legendFontSize: 12,
    showValue: true,
    dataLabelPosition: stacked ? 'ctr' : chartType === 'bar' ? 'outEnd' : 't',
    dataLabelFontFace: F.body,
    dataLabelFontSize: 11,
    dataLabelColor: stacked ? onColor(accent) : C.text,
    dataLabelFormatCode: 'General',
    catAxisLabelFontFace: F.body,
    catAxisLabelFontSize: 12,
    catAxisLabelColor: C.text,
    valAxisLabelFontFace: F.body,
    valAxisLabelFontSize: 12,
    valAxisLabelColor: C.muted,
    valGridLine: { color: C.border, size: 0.65 },
    catAxisLineShow: true,
    catAxisLineColor: C.border,
    valAxisLineShow: false,
  };
  if (chartType === 'bar') {
    options.barDir = s.chartType === 'bar' ? 'bar' : 'col';
    options.barGrouping = stacked ? 'stacked' : 'clustered';
  }
  plan.elements.push({ type: 'chart', kind: chartType, data, options });
  if (hasNotes) {
    const x = M + w + 0.53,
      rw = L - w - 0.53;
    rule(x, 2.03, rw, accent, 0.035);
    text('chart-notes-head', s.takeawayTitle, x, 2.23, rw, 0.64, 22, { bold: true });
    text(
      'chart-notes',
      s.takeaways.join('\n'),
      x,
      s.takeawayTitle ? 3.21 : 2.36,
      rw,
      s.takeawayTitle ? 3.22 : 4.08,
      body,
      { valign: 'top', paraSpaceAfter: 5 },
    );
  }
  footer();
}

function table(ctx) {
  const { s, plan, C, F, M, L, body, title, footer, text } = ctx;
  title();
  const rows = [s.headers || [], ...(s.rows || [])];
  const header = relLuminance(C.bg) < 0.2 ? C.surface : C.primary;
  const height = Math.min(s.note ? 3.76 : 4.48, rows.length * 1.04);
  const rowH = height / rows.length;
  const width = L / Math.max(1, rows[0].length);
  const size = Math.min(
    body,
    ...rows.flatMap((row) => row.map((v) => fit(v, width - 0.24, rowH - 0.06, body, 14))),
  );
  const data = rows.map((row, i) =>
    row.map((v) => ({
      text: String(v),
      options: {
        bold: !i,
        fontFace: F.body,
        fontSize: size,
        color: i ? C.text : onColor(header),
        fill: { color: i ? (i % 2 ? C.bg : C.surface) : header },
        align: 'left',
        valign: 'middle',
      },
    })),
  );
  plan.elements.push({
    type: 'table',
    data,
    options: {
      objectName: 'table',
      x: M,
      y: 1.99,
      w: L,
      h: height,
      rowH,
      autoPage: false,
      border: { type: 'solid', color: C.border, pt: 0.5 },
      margin: [0.02, 0.11, 0.02, 0.11],
    },
  });
  text('table-note', s.note, M, 2.31 + height, L, 0.44, 14, { color: C.muted });
  footer();
}

const layouts = {
  cover: picture,
  split: picture,
  section: divider,
  statement,
  quote: statement,
  points: list,
  stats: list,
  process: processPage,
  compare,
  closing: divider,
  chart,
  table,
};
function compileOne(entry, rawStyle, pageNum = 1, totalPages = 1, previewFrames = false) {
  const ctx = pageContext(entry, normalizeStyle(rawStyle), pageNum, totalPages, previewFrames);
  if (!applyTemplate(ctx) && !composeInterior(ctx)) layouts[ctx.proto](ctx);
  finishBackdrop(ctx);
  const edits = entry.slots?.canvasEdits;
  if (edits?.items && edits.layout === ctx.plan.layout) {
    for (const element of ctx.plan.elements) {
      const box = element.options;
      const change = edits.items[box.objectName];
      if (!change || typeof change !== 'object') continue;
      if (element.type === 'text' && typeof change.text === 'string' && change.from === element.data) {
        element.data = change.text.slice(0, 2000);
      }
      const { x, y, w, h } = change;
      if ([x,y,w,h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
          x+w <= 1280/96 + 0.001 && y+h <= 7.501) Object.assign(box, { x, y, w, h });
    }
  }
  for (const el of ctx.plan.elements) {
    if (el.type !== 'text') continue;
    const balanced = balance(el.data, el.options, units);
    if (!balanced) continue;
    el.options.fontSize = balanced.pt;
    if (balanced.text !== el.data) el.displayText = balanced.text;
  }
  return ctx.plan;
}

// Each comparison runs the same compiler as export, including balanced text.
function evaluated(page,style,index,total,preview,variant){
  const test={...page,layout:undefined,slots:{...normalizeSlide(page).slots,variant}};
  const plan=compileOne(test,style,index+1,total,preview);
  const report=scorePlan(test,plan,variant);
  const signature=JSON.stringify([plan.layout,plan.regions,plan.elements.filter(e=>e.type==='text').map(e=>[e.options.x,e.options.y,e.options.w,e.options.h])]);
  return {plan,report,signature};
}
function candidatesFor(page,style,index,total,preview,includePlain){
 const keys=Object.keys(variants(page));
 const rows=[];
 for(const key of keys){
   if(!includePlain && key==='plain')continue;
   const next=evaluated(page,style,index,total,preview,key);
   if(!includePlain && rows.some(r=>r.signature===next.signature))continue;
   rows.push(next);
 }
 return rows.sort((a,b)=>b.report.score-a.report.score);
}
export function compileSlide(entry,style,pageNum=1,total=1,preview=false){
 const slots=normalizeSlide(entry).slots;
 const auto=entry.prototype==='compose' && (!slots.variant||slots.variant==='auto') &&
   !slots.locked && !slots.canvasEdits && (slots.rhythm || slots.blocks?.some(b=>b?.kind==='network'||b?.primary));
 if(!auto){
   const plan=compileOne(entry,style,pageNum,total,preview);
   plan.design=scorePlan(entry,plan,slots.variant||'auto');
   return plan;
 }
 const rows=candidatesFor(entry,style,pageNum-1,total,preview,false);

 const best=rows[0];
 best.plan.design={...best.report,compared:rows.length};
 return best.plan;
}
export function layoutChoices(slide,style,index,total){
 const names=variants(slide);
 if(slide.prototype!=='compose')return Object.entries(names);
 const rows=candidatesFor(slide,style,index,total,true,true);
 const selected=slide.slots.variant||'auto';
 const compiled=compileSlide({...slide,slots:{...slide.slots,variant:'auto'}},style,index+1,total,true);
 const best=compiled.design.variant;
 const recommended=rows.find(r=>r.report.variant===best);
 const seen=new Set();
 const choices=[];
 for(const {report,signature} of rows){
  const k=report.variant;
  if(k==='auto' && k!==best)continue;
  if(!report.eligible && k!==best && k!==selected)continue;
  if(signature===recommended?.signature && k!==best)continue;
  if(seen.has(signature))continue;
  seen.add(signature);
  choices.push([k===best?'auto':k,k===best?'按内容排版':names[k],report]);
 }
 return choices;
}
