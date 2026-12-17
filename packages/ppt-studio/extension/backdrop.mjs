import { interpolate, formatHex, wcagContrast } from './vendor/culori.mjs';
import { allowsBackdrop } from './page-guide.mjs';

// Keep a protected copy column even against a black or white photograph.
export function finishBackdrop(ctx) {
  const { s, plan, C, proto, accent } = ctx;
  if (!allowsBackdrop(proto) || !s.backdrop || s.backdrop === 'auto') return;
  const base = plan.background.color;
  if (plan.background.photo) {
    const left = plan.background.photo.left;
    plan.background.stops = [
      [0, 100],
      [47, 98],
      [54, 92],
      [76, 8],
      [100, 0],
    ]
      .map(([at, opacity]) => ({ at: left ? 100 - at : at, opacity, color: base }))
      .sort((a, b) => a.at - b.at);
    return;
  }
  if (s.backdrop === 'solid') return;
  const mix = interpolate(['#' + base, '#' + accent], 'oklab');
  const colors = plan.elements
    .filter((e) => e.type === 'text')
    .map(({ options: o }) => ['#' + o.color, o.fontSize >= 18 ? 3 : 4.5]);
  // Never reduce a foreground below its existing contrast or the target minimum.
  let fraction = 0.36;
  while (
    fraction > 0.01 &&
    colors.some(
      ([ink, min]) => wcagContrast(ink, mix(fraction)) < Math.min(min, wcagContrast(ink, '#' + base)) - 0.001,
    )
  )
    fraction *= 0.75;
  plan.background.stops = [0, 34, 68, 100].map((at) => ({
    at,
    opacity: 100,
    color: formatHex(mix(fraction * (at / 100) ** 2))
      .slice(1)
      .toUpperCase(),
  }));
}
export function cssBackdrop(stops) {
  return stops
    ? 'linear-gradient(90deg, ' +
        stops
          .map(
            ({ at, color, opacity }) =>
              '#' +
              color +
              Math.round(opacity * 2.55)
                .toString(16)
                .padStart(2, '0') +
              ' ' +
              at +
              '%',
          )
          .join(', ') +
        ')'
    : undefined;
}

// Explicit quiet pages share one baseline rhythm, with all content editable.
export function quietPage(ctx, brand, footer) {
  const { s, proto, M, L, text, accent, C, plan, F } = ctx;
  if (!allowsBackdrop(proto) || !s.backdrop || s.backdrop === 'auto') return false;
  const cover = proto === 'cover',
    end = proto === 'closing',
    statement = proto === 'statement';
  const items = cover ? s.rows || [] : end ? s.nextSteps || [] : [];
  const decorated = !!(ctx.style.brand?.name || ctx.style.brand?.logo);
  if (decorated) brand(ctx);
  const eyebrow = statement ? s.title : proto === 'section' ? s.number : s.eyebrow;
  text('chapter', eyebrow, M + (decorated ? 6 : 0), 0.51, L - (decorated ? 6 : 0), 0.53, 16, {
    color: accent,
    bold: true,
    align: decorated ? 'right' : 'left',
  });
  const split = items.length > 0;
  const w = split ? L * 0.52 : L;
  const title = statement ? s.statement : s.title;
  const sub = statement ? s.supporting : s.subtitle;
  const y = sub ? 1.52 : 1.85;
  text('slide-title', title, M, y, w, 2.26, split ? 52 : 65, {
    bold: true,
    face: F.title,
    lines: 2,
    floor: 36,
  });
  if (!end && sub) ctx.shape('title-rule', M, y + 2.58, 0.86, 0.065, accent);
  text('subtitle', sub, M, y + (end ? 2.37 : 2.97), w, 1.18, 24, { color: C.text });
  text('meta', end ? s.contact : s.meta, M, 6.04, w, 0.51, 16, { color: C.muted });
  if (split) {
    const x = M + w + 0.44,
      span = L - w - 0.44;
    const pitch = Math.min(1.52, 4.7 / items.length);
    items.forEach((row, i) => {
      const top = (7.5 - items.length * pitch) / 2 + i * pitch;
      const lead = cover ? row[0] : String(i + 1).padStart(2, '0');
      const lw = cover ? span * 0.3 : 0.86;
      text('index-' + i, lead, x, top + 0.16, lw, pitch - 0.32, cover ? 18 : 28, {
        bold: true,
        color: accent,
      });
      text(
        'action-' + i,
        cover ? row[1] : row,
        x + lw + 0.32,
        top + 0.16,
        span - lw - 0.32,
        pitch - 0.32,
        22,
        { bold: true },
      );
    });
  }
  if (!cover) footer(ctx);
  plan.layout = proto + '-quiet' + (split ? '-actions' : '');
  return true;
}
