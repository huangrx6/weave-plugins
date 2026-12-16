import { sanitizeHex6, normalizeStyle } from './presets.mjs';
import { direction, visualPlan, normalizeSlide } from './design.mjs';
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

class Grid {
  constructor(style) {
    const g = style.grid || {};
    this.width = style.size?.width || 13.333;
    this.height = style.size?.height || 7.5;
    this.cols = g.columns || 12;
    this.marginX = g.marginX ?? 0.6;
    this.marginTop = g.marginTop ?? 0.5;
    this.gutter = g.gutter ?? 0.3;
    this.contentW = this.width - this.marginX * 2;
    this.colW = (this.contentW - this.gutter * (this.cols - 1)) / this.cols;
    this.header = g.header || { y: 0.5, h: 1.0 };
    this.body = g.body || { y: 1.8, h: 4.8 };
    this.footer = g.footer || { y: 6.8, h: 0.3 };
  }

  span(startCol, spanCols) {
    const x = this.marginX + (startCol - 1) * (this.colW + this.gutter);
    const w = spanCols * this.colW + (spanCols - 1) * this.gutter;
    return { x: Number(x.toFixed(4)), w: Number(w.toFixed(4)) };
  }

  equalColumns(n, gap = this.gutter) {
    const w = (this.contentW - gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({
      x: Number((this.marginX + i * (w + gap)).toFixed(4)),
      w: Number(w.toFixed(4)),
    }));
  }
}

function createHelpers(pptx, style, grid) {
  const C = {
    bg: sanitizeHex6(style.colors.bg, 'FFFFFF'),
    surface: sanitizeHex6(style.colors.surface, 'F4F6F9'),
    border: sanitizeHex6(style.colors.border, 'DCE3EC'),
    text: sanitizeHex6(style.colors.text, '1F2937'),
    muted: sanitizeHex6(style.colors.muted, '64748B'),
    primary: sanitizeHex6(style.colors.primary, '1B365D'),
    secondary: sanitizeHex6(style.colors.secondary, '3B6EA5'),
    accent: sanitizeHex6(style.colors.accent, 'D97706'),
  };
  C.isDarkBg = relLuminance(C.bg) < 0.2;
  C.onPrimary = onColor(C.primary);
  const candidateMuted = C.onPrimary === 'FFFFFF' ? 'E2E8F0' : '475569';
  C.onPrimaryMuted = contrastRatio(candidateMuted, C.primary) >= 4.5 ? candidateMuted : C.onPrimary;
  C.sectionBg = C.isDarkBg ? C.bg : C.primary;
  C.sectionTitle = C.isDarkBg ? C.text : C.onPrimary;
  C.sectionMuted = C.isDarkBg ? C.muted : C.onPrimaryMuted;
  C.sectionAccent = C.isDarkBg ? C.primary : pickHighContrastAccent(C.primary, C.accent, C.onPrimary);
  C.tableHeadBg = C.isDarkBg ? C.surface : C.primary;
  C.tableHeadText = C.isDarkBg ? C.primary : C.onPrimary;

  const F = {
    title: style.fonts?.title || style.fonts?.zh || 'PingFang SC',
    body: style.fonts?.body || style.fonts?.zh || 'PingFang SC',
  };

  const R = {
    titleAlign: style.rules?.titleAlign || 'left',
    titleSize: Math.max(36, style.rules?.titleSize || 36),
    coverTitleSize: Math.max(44, style.rules?.coverTitleSize || 44),
    bodySize: Math.max(14, style.rules?.bodySize || 15),
    captionSize: Math.max(10, style.rules?.captionSize || 11),
    cardRadius: style.rules?.cardRadius ?? 0.12,
  };

  function newSlide(bgHex = C.bg) {
    const slide = pptx.addSlide();
    slide.background = { color: bgHex };
    return slide;
  }

  function addHeader(slide, titleText) {
    const full = grid.span(1, grid.cols);
    slide.addText(titleText || '', {
      objectName: 'slide-title',
      isTextBox: true,
      x: full.x,
      y: grid.header.y,
      w: full.w,
      h: grid.header.h,
      fontFace: F.title,
      fontSize: R.titleSize,
      bold: true,
      color: C.primary,
      align: R.titleAlign,
      valign: 'middle',
      margin: 0,
    });
  }

  function addFooter(slide, source, pageNum, totalPages, opts = {}) {
    const ink = opts.color || C.muted;
    const left = grid.span(1, 9);
    const right = grid.span(10, 3);
    if (source) {
      slide.addText(`来源：${source}`, {
        objectName: 'footer-source',
        isTextBox: true,
        x: left.x,
        y: grid.footer.y,
        w: left.w,
        h: grid.footer.h,
        fontFace: F.body,
        fontSize: R.captionSize,
        color: ink,
        align: 'left',
        valign: 'middle',
        margin: 0,
      });
    }
    slide.addText(`${pageNum} / ${totalPages}`, {
      objectName: 'footer-page',
      isTextBox: true,
      x: right.x,
      y: grid.footer.y,
      w: right.w,
      h: grid.footer.h,
      fontFace: F.body,
      fontSize: R.captionSize,
      color: ink,
      align: 'right',
      valign: 'middle',
      margin: 0,
    });
  }

  function addCard(
    slide,
    box,
    { fill = C.surface, lineColor = C.border, lineWidth = 1, radius = R.cardRadius, name = 'card' } = {},
  ) {
    slide.addShape(pptx.ShapeType.roundRect, {
      objectName: name,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      rectRadius: radius,
      fill: { color: fill },
      line: { color: lineColor, width: lineWidth },
    });
  }

  function addIconBadge(
    slide,
    x,
    y,
    size,
    iconSpec,
    badgeFill = C.primary,
    iconColor = null,
    labelText = '',
  ) {
    const fg = iconColor || onColor(badgeFill, 'FFFFFF', '0F172A');
    slide.addShape(pptx.ShapeType.ellipse, {
      objectName: 'motif-badge',
      x,
      y,
      w: size,
      h: size,
      fill: { color: badgeFill },
      line: { color: badgeFill, width: 0 },
    });
    const pngPath = iconSpec ? `icon:${iconSpec}::${fg}` : null;
    if (pngPath) {
      const pad = size * 0.22;
      slide.addImage({
        path: pngPath,
        fallback: labelText,
        objectName: 'motif-icon',
        x: x + pad,
        y: y + pad,
        w: size - pad * 2,
        h: size - pad * 2,
      });
      return;
    }
    if (labelText) {
      slide.addText(String(labelText), {
        objectName: 'badge-label',
        isTextBox: true,
        x,
        y,
        w: size,
        h: size,
        fontFace: F.title,
        fontSize: Math.max(12, Math.round(size * 26)),
        bold: true,
        color: fg,
        align: 'center',
        valign: 'middle',
        margin: 0,
      });
    }
  }

  function addBullets(slide, items, box, { fontSize = R.bodySize, color = C.text, name = 'bullets' } = {}) {
    const list = Array.isArray(items) ? items : [];
    const runs = list.map((line) => ({
      text: String(line),
      options: {
        bullet: true,
        fontFace: F.body,
        fontSize,
        color,
        paraSpaceAfter: 10,
        breakLine: true,
      },
    }));
    if (runs.length === 0) return;
    slide.addText(runs, {
      fontFace: F.body,
      fontSize,
      color,
      objectName: name,
      isTextBox: true,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      align: 'left',
      valign: 'top',
      margin: 0,
    });
  }

  return { C, F, R, newSlide, addHeader, addFooter, addCard, addIconBadge, addBullets };
}

const PROTOTYPES = {
  cover: picturePage,
  section(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.sectionBg);
    const numCol = grid.span(1, 3);
    const txtCol = grid.span(4, 9);
    if (h.C.isDarkBg) {
      h.addCard(
        slide,
        { x: grid.marginX, y: 1.9, w: 0.9, h: 0.08 },
        { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0.04, name: 'section-rule' },
      );
    }
    slide.addText(String(slots.number || '01'), {
      objectName: 'section-number',
      isTextBox: true,
      x: numCol.x,
      y: 2.3,
      w: numCol.w,
      h: 1.6,
      fontFace: h.F.title,
      fontSize: 72,
      bold: true,
      color: h.C.sectionAccent,
      align: 'left',
      valign: 'middle',
      margin: 0,
    });
    slide.addText(slots.title || '章节标题', {
      objectName: 'section-title',
      isTextBox: true,
      x: txtCol.x,
      y: 2.3,
      w: txtCol.w,
      h: 1.5,
      fontFace: h.F.title,
      fontSize: 42,
      bold: true,
      color: h.C.sectionTitle,
      align: 'left',
      valign: 'middle',
      margin: 0,
    });
    if (slots.subtitle) {
      slide.addText(slots.subtitle, {
        objectName: 'section-subtitle',
        isTextBox: true,
        x: txtCol.x,
        y: 4.1,
        w: txtCol.w,
        h: 1.0,
        fontFace: h.F.body,
        fontSize: 18,
        color: h.C.sectionMuted,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
    }
    h.addFooter(slide, '', meta.pageNum, meta.totalPages, { color: h.C.sectionMuted });
    return slide;
  },

  statement(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    if (slots.title) h.addHeader(slide, slots.title);
    const box = grid.span(1, 12);
    const card = { x: box.x, y: grid.body.y + 0.2, w: box.w, h: grid.body.h - 0.5 };
    if (meta.theme === 'report')
      h.addCard(slide, card, { fill: h.C.surface, lineColor: h.C.border, name: 'statement-card' });
    else {
      const barW = 0.85;
      const barX = h.R.titleAlign === 'center' ? card.x + (card.w - barW) / 2 : card.x + 0.6;
      h.addCard(
        slide,
        { x: barX, y: card.y + 0.28, w: barW, h: 0.07 },
        { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0.03, name: 'statement-rule' },
      );
    }
    slide.addText(slots.statement || '', {
      objectName: slots.title ? 'statement-main' : 'statement-title',
      isTextBox: true,
      x: card.x + 0.6,
      y: card.y + 0.6,
      w: card.w - 1.2,
      h: 2.2,
      fontFace: h.F.title,
      fontSize: meta.theme === 'stage' ? 54 : meta.theme === 'editorial' ? 46 : 36,
      bold: true,
      color: h.C.primary,
      align: h.R.titleAlign,
      valign: 'middle',
      margin: 0,
    });
    if (slots.supporting) {
      slide.addText(slots.supporting, {
        objectName: 'statement-supporting',
        isTextBox: true,
        x: card.x + 0.8,
        y: card.y + 3.15,
        w: card.w - 1.6,
        h: 1.0,
        fontFace: h.F.body,
        fontSize: 17,
        color: h.C.muted,
        align: 'center',
        valign: 'top',
        margin: 0,
      });
    }
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  points(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const items = Array.isArray(slots.items) ? slots.items : [];
    const n = Math.max(1, items.length);
    const cols = grid.equalColumns(n, 0.35);
    cols.forEach((col, idx) => {
      const it = items[idx] || {};
      const card = { x: col.x, y: grid.body.y, w: col.w, h: grid.body.h };
      h.addCard(slide, card, { name: `point-card-${idx + 1}` });
      const badgeColor = idx === 0 ? h.C.primary : idx === n - 1 ? h.C.accent : h.C.secondary;
      h.addIconBadge(slide, card.x + 0.3, card.y + 0.32, 0.56, it.icon, badgeColor, null, `0${idx + 1}`);
      slide.addText(it.heading || '', {
        objectName: `point-head-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.3,
        y: card.y + 1.12,
        w: card.w - 0.6,
        h: 0.72,
        fontFace: h.F.title,
        fontSize: 20,
        bold: true,
        color: h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      slide.addText(it.body || '', {
        objectName: `point-body-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.3,
        y: card.y + 1.98,
        w: card.w - 0.6,
        h: card.h - 2.28,
        fontFace: h.F.body,
        fontSize: h.R.bodySize,
        color: h.C.text,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
    });
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  split: picturePage,
  stats(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const metrics = Array.isArray(slots.metrics) ? slots.metrics : [];
    const n = Math.max(1, metrics.length);
    const cols = grid.equalColumns(n, 0.35);
    cols.forEach((col, idx) => {
      const m = metrics[idx] || {};
      const card = { x: col.x, y: grid.body.y + 0.15, w: col.w, h: grid.body.h - 0.3 };
      h.addCard(slide, card, { name: `stat-card-${idx + 1}` });
      if (m.icon) {
        h.addIconBadge(slide, card.x + 0.3, card.y + 0.3, 0.5, m.icon, h.C.secondary, null);
      }
      slide.addText(String(m.value ?? ''), {
        objectName: `stat-value-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.3,
        y: card.y + 1.05,
        w: card.w - 0.6,
        h: 1.1,
        fontFace: h.F.title,
        fontSize: n >= 4 ? 38 : 46,
        bold: true,
        color: idx === 0 ? h.C.accent : h.C.primary,
        align: 'left',
        valign: 'middle',
        margin: 0,
      });
      slide.addText(m.label || '', {
        objectName: `stat-label-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.3,
        y: card.y + 2.3,
        w: card.w - 0.6,
        h: 0.65,
        fontFace: h.F.title,
        fontSize: 18,
        bold: true,
        color: h.C.text,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      if (m.detail) {
        slide.addText(m.detail, {
          objectName: `stat-detail-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.3,
          y: card.y + 3.05,
          w: card.w - 0.6,
          h: card.h - 3.3,
          fontFace: h.F.body,
          fontSize: 14,
          color: h.C.muted,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
      }
    });
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  chart(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const hasNotes = Array.isArray(slots.takeaways) && slots.takeaways.length > 0;
    const chartCol = hasNotes ? grid.span(1, 8) : grid.span(1, 12);
    const typeMap = {
      bar: meta.pptx.ChartType.bar,
      col: meta.pptx.ChartType.bar,
      line: meta.pptx.ChartType.line,
      pie: meta.pptx.ChartType.pie,
      doughnut: meta.pptx.ChartType.doughnut,
    };
    const chartType = typeMap[slots.chartType || 'col'] || meta.pptx.ChartType.bar;
    const chartData = (slots.series || []).map((s) => ({
      name: s.name || 'Series',
      labels: slots.categories || [],
      values: s.values || [],
    }));
    const isStacked = Boolean(slots.stacked);
    const opts = {
      x: chartCol.x,
      y: grid.body.y,
      w: chartCol.w,
      h: grid.body.h,
      chartColors: [h.C.primary, h.C.secondary, h.C.accent, h.C.muted],
      showLegend: chartData.length > 1 || slots.chartType === 'pie' || slots.chartType === 'doughnut',
      legendPos: 'b',
      legendColor: h.C.text,
      showValue: true,
      dataLabelPosition: isStacked ? 'ctr' : chartType === meta.pptx.ChartType.bar ? 'outEnd' : 't',
      dataLabelFontFace: h.F.body,
      dataLabelFontSize: 11,
      dataLabelColor: isStacked ? onColor(h.C.primary) : h.C.text,
      catAxisLabelFontFace: h.F.body,
      catAxisLabelFontSize: 12,
      catAxisLabelColor: h.C.text,
      valAxisLabelFontFace: h.F.body,
      valAxisLabelFontSize: 12,
      valAxisLabelColor: h.C.muted,
      valGridLine: { color: h.C.border, size: 1 },
      catAxisLineShow: true,
      catAxisLineColor: h.C.border,
      valAxisLineShow: false,
    };
    if (chartType === meta.pptx.ChartType.bar) {
      opts.barDir = slots.chartType === 'bar' ? 'bar' : 'col';
      if (isStacked) opts.barGrouping = 'stacked';
    }
    slide.addChart(chartType, chartData, opts);
    if (hasNotes) {
      const noteCol = grid.span(9, 4);
      const card = { x: noteCol.x, y: grid.body.y, w: noteCol.w, h: grid.body.h };
      h.addCard(slide, card, { name: 'chart-notes-card' });
      slide.addText(slots.takeawayTitle || '关键洞察', {
        objectName: 'chart-notes-head',
        isTextBox: true,
        x: card.x + 0.3,
        y: card.y + 0.3,
        w: card.w - 0.6,
        h: 0.55,
        fontFace: h.F.title,
        fontSize: 19,
        bold: true,
        color: h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      h.addBullets(
        slide,
        slots.takeaways,
        {
          x: card.x + 0.3,
          y: card.y + 1.0,
          w: card.w - 0.6,
          h: card.h - 1.3,
        },
        { name: 'chart-notes-bullets' },
      );
    }
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  compare(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const colsData = Array.isArray(slots.columns) ? slots.columns : [];
    const cols = grid.equalColumns(Math.max(2, colsData.length), 0.35);
    cols.forEach((col, idx) => {
      const c = colsData[idx] || {};
      const card = { x: col.x, y: grid.body.y, w: col.w, h: grid.body.h };
      const isHi = Boolean(c.highlight);
      h.addCard(slide, card, {
        fill: h.C.surface,
        lineColor: isHi ? h.C.accent : h.C.border,
        name: `compare-card-${idx + 1}`,
      });
      if (c.tag) {
        slide.addText(c.tag, {
          objectName: `compare-tag-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.32,
          y: card.y + 0.28,
          w: card.w - 0.64,
          h: 0.36,
          fontFace: h.F.body,
          fontSize: 12,
          bold: true,
          color: isHi ? h.C.accent : h.C.secondary,
          align: 'left',
          valign: 'middle',
          margin: 0,
        });
      }
      slide.addText(c.heading || '', {
        objectName: `compare-head-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.32,
        y: card.y + (c.tag ? 0.7 : 0.32),
        w: card.w - 0.64,
        h: 0.65,
        fontFace: h.F.title,
        fontSize: 22,
        bold: true,
        color: h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      const bodyY = card.y + (c.tag ? 1.5 : 1.15);
      h.addBullets(
        slide,
        c.points || [],
        {
          x: card.x + 0.32,
          y: bodyY,
          w: card.w - 0.64,
          h: card.y + card.h - bodyY - 0.3,
        },
        { name: `compare-bullets-${idx + 1}` },
      );
    });
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  process(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const steps = Array.isArray(slots.steps) ? slots.steps : [];
    const n = Math.max(1, steps.length);
    const cols = grid.equalColumns(n, 0.32);
    cols.forEach((col, idx) => {
      const st = steps[idx] || {};
      const card = { x: col.x, y: grid.body.y + 0.15, w: col.w, h: grid.body.h - 0.3 };
      h.addCard(slide, card, { name: `process-card-${idx + 1}` });
      const badgeColor = idx === n - 1 ? h.C.accent : idx === 0 ? h.C.primary : h.C.secondary;
      h.addIconBadge(
        slide,
        card.x + 0.24,
        card.y + 0.28,
        0.52,
        st.icon,
        badgeColor,
        null,
        st.step || `0${idx + 1}`,
      );
      slide.addText(st.heading || '', {
        objectName: `process-head-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.24,
        y: card.y + 1.0,
        w: card.w - 0.48,
        h: 0.8,
        fontFace: h.F.title,
        fontSize: n >= 5 ? 16 : 19,
        bold: true,
        color: h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      slide.addText(st.detail || '', {
        objectName: `process-detail-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.24,
        y: card.y + 1.9,
        w: card.w - 0.48,
        h: card.h - 2.15,
        fontFace: h.F.body,
        fontSize: 14,
        color: h.C.text,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
    });
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  table(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title);
    const headers = Array.isArray(slots.headers) ? slots.headers : [];
    const rows = Array.isArray(slots.rows) ? slots.rows : [];
    const full = grid.span(1, grid.cols);
    const tableRows = [];
    if (headers.length) {
      tableRows.push(
        headers.map((text) => ({
          text: String(text),
          options: {
            bold: true,
            fontFace: h.F.title,
            fontSize: 14,
            color: h.C.tableHeadText,
            fill: { color: h.C.tableHeadBg },
            align: 'left',
            valign: 'middle',
          },
        })),
      );
    }
    rows.forEach((row, rIdx) => {
      const fillHex = rIdx % 2 === 1 ? h.C.surface : h.C.bg;
      tableRows.push(
        (Array.isArray(row) ? row : []).map((cell) => ({
          text: String(cell),
          options: {
            fontFace: h.F.body,
            fontSize: 14,
            color: h.C.text,
            fill: { color: fillHex },
            align: 'left',
            valign: 'middle',
          },
        })),
      );
    });
    const tableH = slots.note ? grid.body.h - 0.8 : grid.body.h;
    if (tableRows.length) {
      slide.addTable(tableRows, {
        x: full.x,
        y: grid.body.y,
        w: full.w,
        h: Math.min(tableH, tableRows.length * 0.55),
        border: { type: 'solid', color: h.C.border, pt: 1 },
        margin: [0.06, 0.1, 0.06, 0.1],
      });
    }
    if (slots.note) {
      slide.addText(slots.note, {
        objectName: 'table-note',
        isTextBox: true,
        x: full.x,
        y: grid.body.y + tableH + 0.3,
        w: full.w,
        h: 0.45,
        fontFace: h.F.body,
        fontSize: 14,
        color: h.C.muted,
        align: 'left',
        valign: 'middle',
        margin: 0,
      });
    }
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  quote(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    const col = grid.span(2, 10);
    slide.addText(`“${slots.quote || ''}”`, {
      objectName: 'quote-title',
      isTextBox: true,
      x: col.x,
      y: 1.6,
      w: col.w,
      h: 3.1,
      fontFace: h.F.title,
      fontSize: meta.theme === 'stage' ? 54 : meta.theme === 'editorial' ? 46 : 36,
      bold: true,
      color: h.C.primary,
      align: h.R.titleAlign,
      valign: 'middle',
      margin: 0,
    });
    const byline = [slots.author, slots.role].filter(Boolean).join(' · ');
    if (byline) {
      slide.addText(`— ${byline}`, {
        objectName: 'quote-author',
        isTextBox: true,
        x: col.x,
        y: 5.05,
        w: col.w,
        h: 0.6,
        fontFace: h.F.body,
        fontSize: 18,
        color: h.C.muted,
        align: 'center',
        valign: 'top',
        margin: 0,
      });
    }
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  closing(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.sectionBg);
    const left = grid.span(1, slots.nextSteps?.length ? 7 : 12);
    const right = grid.span(8, 5);
    if (h.C.isDarkBg) {
      h.addCard(
        slide,
        { x: left.x, y: 1.25, w: 0.9, h: 0.08 },
        { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0.04, name: 'closing-rule' },
      );
    }
    slide.addText(slots.title || '谢谢聆听', {
      objectName: 'closing-title',
      isTextBox: true,
      x: left.x,
      y: 1.6,
      w: left.w,
      h: 1.4,
      fontFace: h.F.title,
      fontSize: 44,
      bold: true,
      color: h.C.sectionTitle,
      align: 'left',
      valign: 'middle',
      margin: 0,
    });
    if (slots.subtitle) {
      slide.addText(slots.subtitle, {
        objectName: 'closing-subtitle',
        isTextBox: true,
        x: left.x,
        y: 3.25,
        w: left.w,
        h: 1.0,
        fontFace: h.F.body,
        fontSize: 18,
        color: h.C.sectionMuted,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
    }
    if (slots.contact) {
      slide.addText(slots.contact, {
        objectName: 'closing-contact',
        isTextBox: true,
        x: left.x,
        y: 5.4,
        w: left.w,
        h: 0.7,
        fontFace: h.F.body,
        fontSize: 15,
        color: h.C.sectionMuted,
        align: 'left',
        valign: 'middle',
        margin: 0,
      });
    }
    if (Array.isArray(slots.nextSteps) && slots.nextSteps.length) {
      const card = { x: right.x, y: 1.6, w: right.w, h: 4.5 };
      h.addCard(slide, card, {
        fill: h.C.isDarkBg ? h.C.surface : h.C.bg,
        lineColor: h.C.border,
        name: 'closing-next-card',
      });
      slide.addText('下一步行动', {
        objectName: 'closing-next-head',
        isTextBox: true,
        x: card.x + 0.35,
        y: card.y + 0.35,
        w: card.w - 0.7,
        h: 0.55,
        fontFace: h.F.title,
        fontSize: 20,
        bold: true,
        color: h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      h.addBullets(
        slide,
        slots.nextSteps,
        {
          x: card.x + 0.35,
          y: card.y + 1.1,
          w: card.w - 0.7,
          h: card.h - 1.4,
        },
        { name: 'closing-next-bullets' },
      );
    }
    if (!slots.nextSteps?.length) {
      for (const el of slide.elements)
        if (el.type === 'text') {
          el.options.align = slots.variant === 'left' ? 'left' : 'center';
          if (el.options.objectName === 'closing-title' && slots.title.length <= 12)
            el.options.fontSize = Math.max(el.options.fontSize, 48);
        }
    }
    h.addFooter(slide, '', meta.pageNum, meta.totalPages, { color: h.C.sectionMuted });
    return slide;
  },
};

function picturePage(h, grid, s, meta) {
  const { theme, frames } = meta;
  const family = meta.familyId || '';
  const cover = meta.proto === 'cover',
    stage = theme === 'stage',
    editorial = theme === 'editorial';
  const pics = frames.filter((f) => (f.path || meta.previewFrames) && !f.disabled);
  const bg = editorial ? h.C.surface : h.C.bg;
  const slide = h.newSlide(bg),
    ink = h.C.text,
    accent = h.C.primary;

  // Distinct architectural cover compositions when no photo is imported
  if (cover && !pics.length) {
    const addBar = (box, color, name, radius = 0) =>
      h.addCard(slide, box, { fill: color, lineColor: color, lineWidth: 0, radius, name });
    const put = (name, value, box, size, bold = false, color = ink, align = 'left') => {
      if (!value) return;
      slide.addText(String(value), {
        objectName: name,
        isTextBox: true,
        ...box,
        margin: 0,
        fontFace: bold ? h.F.title : h.F.body,
        fontSize: size,
        bold,
        align,
        valign: 'middle',
        color,
      });
    };

    if (family === 'business') {
      // Executive Pro: deep primary left architectural panel + crisp right typography
      addBar({ x: 0.55, y: 0.55, w: 3.9, h: 6.4 }, h.C.primary, 'cover-motif-panel', 0.1);
      addBar({ x: 0.9, y: 1.25, w: 0.65, h: 0.08 }, h.C.accent, 'cover-motif-rule', 0.04);
      put('cover-eyebrow', s.eyebrow, { x: 0.9, y: 1.65, w: 3.2, h: 0.72 }, 15, true, h.C.onPrimary);
      put('cover-meta', s.meta, { x: 0.9, y: 5.65, w: 3.2, h: 0.9 }, 14, false, h.C.onPrimaryMuted);
      put('cover-title', s.title, { x: 5.05, y: 1.65, w: 7.55, h: 2.2 }, Math.max(h.R.coverTitleSize, 46), true, h.C.primary);
      addBar({ x: 5.05, y: 4.18, w: 1.4, h: 0.06 }, h.C.accent, 'cover-motif-div', 0.03);
      put('cover-subtitle', s.subtitle, { x: 5.05, y: 4.58, w: 7.4, h: 1.2 }, 19, false, ink);
      return slide;
    }

    if (family === 'bold-contrast') {
      // Bold Signal: vivid split accent block on left + massive high-contrast right title
      const onAccent = onColor(h.C.accent);
      addBar({ x: 0.55, y: 0.55, w: 4.15, h: 6.4 }, h.C.accent, 'cover-motif-signal', 0.06);
      put('cover-eyebrow', s.eyebrow || '01', { x: 0.9, y: 1.15, w: 3.45, h: 0.75 }, 16, true, onAccent);
      addBar({ x: 0.9, y: 2.22, w: 1.1, h: 0.07 }, onAccent, 'cover-motif-bar');
      put('cover-meta', s.meta, { x: 0.9, y: 5.65, w: 3.45, h: 0.9 }, 14, false, onAccent);
      put('cover-title', s.title, { x: 5.3, y: 1.7, w: 7.35, h: 2.35 }, Math.max(h.R.coverTitleSize, 52), true, h.C.primary);
      put('cover-subtitle', s.subtitle, { x: 5.3, y: 4.45, w: 7.2, h: 1.2 }, 20, false, ink);
      return slide;
    }

    if (family === 'minimal') {
      // Swiss Modern: top/bottom structural hairlines + right solid accent pillar
      addBar({ x: 0.72, y: 0.72, w: 10.8, h: 0.03 }, h.C.border, 'cover-motif-top');
      addBar({ x: 0.72, y: 6.72, w: 10.8, h: 0.03 }, h.C.border, 'cover-motif-bot');
      addBar({ x: 11.95, y: 0.72, w: 0.66, h: 6.03 }, h.C.accent, 'cover-motif-pillar');
      put('cover-eyebrow', s.eyebrow, { x: 0.72, y: 1.1, w: 10.6, h: 0.5 }, 14, true, h.C.accent);
      put('cover-title', s.title, { x: 0.72, y: 1.98, w: 10.6, h: 2.2 }, Math.max(h.R.coverTitleSize, 52), true, h.C.primary);
      put('cover-subtitle', s.subtitle, { x: 0.72, y: 4.52, w: 10.2, h: 1.0 }, 19, false, ink);
      put('cover-meta', s.meta, { x: 0.72, y: 5.88, w: 10.2, h: 0.48 }, 14, false, h.C.muted);
      return slide;
    }

    if (family === 'oriental-minimal') {
      // Zen Minimal: generous xuan-paper whitespace + vermilion seal stamp motif on top-right
      addBar({ x: 11.85, y: 0.82, w: 0.54, h: 0.54 }, h.C.accent, 'cover-motif-seal', 0.04);
      addBar({ x: 0.88, y: 4.35, w: 1.15, h: 0.035 }, h.C.accent, 'cover-motif-zen');
      put('cover-eyebrow', s.eyebrow, { x: 0.88, y: 1.0, w: 9.8, h: 0.5 }, 14, true, h.C.muted);
      put('cover-title', s.title, { x: 0.88, y: 1.9, w: 10.4, h: 2.1 }, Math.max(h.R.coverTitleSize, 50), true, h.C.primary);
      put('cover-subtitle', s.subtitle, { x: 0.88, y: 4.72, w: 9.6, h: 1.0 }, 18, false, ink);
      put('cover-meta', s.meta, { x: 0.88, y: 6.1, w: 9.6, h: 0.48 }, 14, false, h.C.muted);
      return slide;
    }

    if (family === 'warm-editorial' || family === 'fresh-nature') {
      // Editorial Magazine / Organic: masthead rule + asymmetric right geometric architectural block
      addBar({ x: 0.75, y: 0.78, w: 11.83, h: 0.03 }, h.C.border, 'cover-motif-head');
      h.addCard(
        slide,
        { x: 9.05, y: 1.25, w: 3.53, h: 5.5 },
        { fill: h.C.bg, lineColor: h.C.border, lineWidth: 1, radius: family === 'fresh-nature' ? 0.2 : 0.04, name: 'cover-motif-frame' },
      );
      addBar({ x: 9.45, y: 1.7, w: 2.73, h: 2.35 }, h.C.primary, 'cover-motif-block1', family === 'fresh-nature' ? 0.14 : 0.02);
      addBar({ x: 9.45, y: 4.42, w: 1.65, h: 1.85 }, h.C.accent, 'cover-motif-block2', family === 'fresh-nature' ? 0.14 : 0.02);
      put('cover-eyebrow', s.eyebrow, { x: 0.75, y: 1.18, w: 7.8, h: 0.5 }, 14, true, h.C.accent);
      put('cover-title', s.title, { x: 0.75, y: 2.1, w: 7.8, h: 2.2 }, Math.max(h.R.coverTitleSize, 48), true, h.C.primary);
      put('cover-subtitle', s.subtitle, { x: 0.75, y: 4.65, w: 7.6, h: 1.05 }, 19, false, ink);
      put('cover-meta', s.meta, { x: 0.75, y: 6.1, w: 7.6, h: 0.48 }, 14, false, h.C.muted);
      return slide;
    }

    if (stage) {
      // Dark Keynote: monumental centered stage + luminous accent bar
      addBar({ x: 6.16, y: 1.38, w: 1.0, h: 0.07 }, h.C.accent, 'cover-motif-glow', 0.035);
      addBar({ x: 0.65, y: 0.65, w: 0.45, h: 0.03 }, h.C.border, 'cover-motif-tl');
      addBar({ x: 12.23, y: 6.82, w: 0.45, h: 0.03 }, h.C.border, 'cover-motif-br');
      put('cover-eyebrow', s.eyebrow, { x: 1.4, y: 1.78, w: 10.53, h: 0.5 }, 15, true, h.C.accent, 'center');
      put('cover-title', s.title, { x: 1.1, y: 2.6, w: 11.13, h: 1.85 }, Math.max(h.R.coverTitleSize, 58), true, h.C.primary, 'center');
      put('cover-subtitle', s.subtitle, { x: 1.8, y: 4.8, w: 9.73, h: 0.95 }, 20, false, ink, 'center');
      put('cover-meta', s.meta, { x: 2.0, y: 6.15, w: 9.33, h: 0.48 }, 14, false, h.C.muted, 'center');
      return slide;
    }
  }

  const left = pics[0]?.side === '左';
  const x = left ? pics[0].box.x + pics[0].box.w + 0.46 : grid.marginX;
  const w = pics.length ? (left ? grid.width - grid.marginX - x : pics[0].box.x - 0.46 - x) : grid.contentW;
  const align = stage && !pics.length ? 'center' : 'left';
  function text(name, value, y, height, size, bold = false, color = ink) {
    if (value)
      slide.addText(value, {
        objectName: name,
        isTextBox: true,
        x,
        w,
        y,
        h: height,
        margin: 0,
        fontFace: bold ? h.F.title : h.F.body,
        fontSize: size,
        bold,
        align,
        valign: 'middle',
        color,
      });
  }
  for (const f of pics)
    slide.addImage({ objectName: 'photo-' + f.id, path: f.path, frameLabel: f.ratio, ...f.box });
  if (cover) {
    text('cover-eyebrow', s.eyebrow, editorial ? 0.8 : 1.05, 0.48, 15, true, accent);
    text(
      'cover-title',
      s.title,
      editorial ? 2.15 : 1.88,
      2.05,
      Math.max(h.R.coverTitleSize, stage ? 60 : editorial ? 50 : 44),
      true,
      accent,
    );
    text('cover-subtitle', s.subtitle, 4.55, 0.98, 19);
    text('cover-meta', s.meta, 6.15, 0.48, 14);
  } else {
    const hero = editorial && !s.body && !s.bullets?.length;
    if (hero) {
      text('split-eyebrow', s.eyebrow, 0.7, 0.57, 18, true);
      text('slide-title', s.title, 2.02, 1.63, 56, true, accent);
      text('split-heading', s.heading, 4.02, 1.12, 22);
      text(
        'footer-source',
        [s.source, meta.pageNum + ' / ' + meta.totalPages].filter(Boolean).join('    ·    '),
        6.76,
        0.34,
        11,
      );
      return slide;
    }
    text('slide-title', s.title, 0.56, 1.55, stage ? 42 : 36, true, accent);
    text('split-heading', s.heading, 2.45, 0.68, 21, true);
    const y = s.heading ? 3.48 : 2.5;
    if (s.bullets?.length)
      h.addBullets(
        slide,
        s.body ? [s.body, ...s.bullets] : s.bullets,
        { x, w, y, h: 6.4 - y },
        { name: 'split-bullets', color: ink },
      );
    else text('split-body', s.body, y, 6.4 - y, Math.max(h.R.bodySize, 18));
    text(
      'footer-source',
      [s.source, meta.pageNum + ' / ' + meta.totalPages].filter(Boolean).join('    ·    '),
      6.76,
      0.34,
      11,
    );
  }
  return slide;
}

function listPage(h, grid, s, meta) {
  const slide = h.newSlide(h.C.bg);
  h.addHeader(slide, s.title);
  const metrics = meta.proto === 'stats',
    list = metrics ? s.metrics : s.items;
  const region = grid.body;
  function text(name, value, x, y, w, height, fontSize, bold, color) {
    if (value !== undefined && value !== '')
      slide.addText(String(value), {
        objectName: name,
        x,
        y,
        w,
        h: height,
        fontFace: bold ? h.F.title : h.F.body,
        fontSize,
        bold,
        color,
        align: 'left',
        valign: 'middle',
        margin: 0,
        isTextBox: true,
      });
  }
  function line(item, i, x, y, w, height, lead = false) {
    const top = metrics ? item.value : item.heading,
      detail = metrics ? [item.label, item.detail].filter(Boolean).join(' · ') : item.body;
    const horizontal = !lead && (meta.variant === 'rows' || meta.variant === 'focus');
    const family = meta.familyId || '';
    const isSignalLead = family === 'bold-contrast' && i === 0;
    const isBusiness = family === 'business';
    const isDarkStage = family === 'dark-tech';
    const isSwiss = family === 'minimal';
    const boxed =
      lead ||
      isSignalLead ||
      isBusiness ||
      isDarkStage ||
      isSwiss ||
      meta.variant === 'rows' ||
      meta.variant === 'focus' ||
      family === 'fresh-nature';
    if (boxed) {
      h.addCard(
        slide,
        { x, y, w, h: height },
        {
          fill: isSignalLead ? h.C.primary : h.C.surface,
          lineColor: isSignalLead ? h.C.primary : lead || isDarkStage ? h.C.accent : h.C.border,
          lineWidth: lead ? 1.5 : 1,
          radius: isSwiss || family === 'oriental-minimal' ? 0 : family === 'fresh-nature' ? 0.16 : h.R.cardRadius,
          name: 'item-card-' + i,
        },
      );
      if (isBusiness || isDarkStage) {
        h.addCard(
          slide,
          { x: x + 0.18, y: y + 0.12, w: isDarkStage ? 0.52 : Math.max(0.5, w - 0.36), h: 0.05 },
          { fill: i === 0 ? h.C.accent : h.C.primary, lineColor: i === 0 ? h.C.accent : h.C.primary, lineWidth: 0, radius: 0.025, name: 'item-motif-bar-' + i },
        );
      }
    } else {
      const ruleColor = i === 0 ? h.C.accent : h.C.border;
      h.addCard(
        slide,
        { x, y, w: family === 'oriental-minimal' && i === 0 ? 0.16 : w, h: family === 'oriental-minimal' && i === 0 ? 0.16 : 0.04 },
        { fill: ruleColor, lineColor: ruleColor, lineWidth: 0, radius: 0.02, name: 'item-rule-' + i },
      );
    }
    const padX = boxed ? 0.24 : 0;
    const padY = boxed ? (isBusiness || isDarkStage ? 0.26 : 0.14) : 0.24;
    const innerX = x + padX;
    const innerY = y + padY;
    const innerW = Math.max(0.6, w - padX * 2);
    const innerH = Math.max(0.5, height - (boxed ? padY + 0.14 : padY));
    const keyW = horizontal ? innerW * 0.35 : innerW;
    const headH = horizontal ? innerH : innerH * 0.48;
    text(
      'item-head-' + i,
      top,
      innerX,
      innerY,
      keyW,
      headH,
      metrics ? (lead ? 54 : horizontal ? 24 : 40) : lead ? 30 : 20,
      true,
      isSignalLead ? h.C.onPrimary : i ? h.C.primary : h.C.accent,
    );
    text(
      'item-desc-' + i,
      detail,
      horizontal ? innerX + keyW + 0.28 : innerX,
      horizontal ? innerY : innerY + headH + 0.16,
      horizontal ? Math.max(0.6, innerW - keyW - 0.28) : innerW,
      horizontal ? innerH : Math.max(0.4, innerH - headH - 0.16),
      lead ? 18 : 15,
      false,
      isSignalLead ? h.C.onPrimaryMuted : h.C.text,
    );
  }
  const focus = meta.variant === 'focus',
    cols = grid.equalColumns(list.length, 0.4);
  const count = Math.max(1, list.length - (focus ? 1 : 0)),
    rh = (region.h + 0.34) / count;
  list.forEach((item, i) => {
    if (focus && i === 0)
      line(
        item,
        i,
        grid.marginX,
        region.y,
        list.length > 1 ? grid.contentW * 0.43 : grid.contentW,
        region.h,
        true,
      );
    else if (meta.variant === 'columns') line(item, i, cols[i].x, region.y, cols[i].w, region.h);
    else
      line(
        item,
        i,
        grid.marginX + (focus ? grid.contentW * 0.48 : 0),
        region.y + rh * (i - (focus ? 1 : 0)),
        grid.contentW * (focus ? 0.52 : 1),
        rh - 0.34,
      );
  });
  h.addFooter(slide, s.source, meta.pageNum, meta.totalPages);
  return slide;
}

// Produce serializable native objects. Both the React view and PowerPoint adapter
// consume this exact geometry, including titles, charts and source annotations.
export function compileSlide(entry, rawStyle, pageNum = 1, totalPages = 1, previewFrames = false) {
  const style = normalizeStyle(rawStyle),
    theme = direction(style),
    grid = new Grid(style);
  const { prototype: proto, slots } = normalizeSlide(entry);
  const frames = visualPlan({ prototype: proto, slots }, style, pageNum - 1);
  const variant =
    slots.variant && slots.variant !== 'auto'
      ? slots.variant
      : { stage: 'focus', editorial: 'columns', report: 'rows' }[theme];
  if (['left', 'center'].includes(variant)) style.rules.titleAlign = variant;
  else if (theme === 'stage') style.rules.titleAlign = 'center';
  const elements = [];
  const plan = {
    width: grid.width,
    height: grid.height,
    theme,
    frames,
    background: { color: style.colors.bg },
    elements,
    addText(data, options) {
      if (
        ['center', 'left'].includes(slots.variant) &&
        ['section-title', 'closing-title', 'quote-title', 'statement-main', 'statement-title'].includes(
          options.objectName,
        )
      )
        options.align = slots.variant;
      if (options.objectName === 'statement-supporting' || options.objectName === 'quote-author')
        options.align = style.rules.titleAlign;
      if (typeof data === 'string' && data && options.fontSize) {
        // Conservative CJK/Latin estimate. Keep a legible floor; QA checks the actual file.
        const units = Array.from(data).reduce((a, c) => a + (/[^\x00-\xff]/.test(c) ? 1 : 0.56), 0);
        const min = options.objectName?.endsWith('title') ? 36 : 14;
        while (
          options.fontSize > min &&
          Math.ceil((units * options.fontSize) / (options.w * 72)) * options.fontSize * 1.2 > options.h * 72
        )
          options.fontSize--;
      }
      elements.push({ type: 'text', data, options });
    },
    addShape(kind, options) {
      elements.push({ type: 'shape', kind, options });
    },
    addImage(options) {
      elements.push({ type: 'image', options });
    },
    addChart(kind, data, options) {
      elements.push({ type: 'chart', kind, data, options });
    },
    addTable(data, options) {
      elements.push({ type: 'table', data, options });
    },
  };
  const pptx = {
    addSlide: () => plan,
    ShapeType: { roundRect: 'roundRect', ellipse: 'ellipse' },
    ChartType: { bar: 'bar', line: 'line', pie: 'pie', doughnut: 'doughnut' },
  };
  const helpers = createHelpers(pptx, style, grid);
  const list = ['stats', 'points'].includes(proto);
  const render =
    list && ((slots.variant && slots.variant !== 'auto') || style.familyId) ? listPage : PROTOTYPES[proto];
  render(helpers, grid, slots, {
    pptx,
    proto,
    theme,
    familyId: style.familyId,
    variant,
    frames,
    pageNum,
    totalPages,
    previewFrames,
  });
  const { background } = plan;
  return { width: grid.width, height: grid.height, theme, frames, background, elements };
}
