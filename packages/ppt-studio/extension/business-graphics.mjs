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
