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

  const family = style.familyId || '';
  const isSwissFamily = family === 'minimal' || family === 'bold-contrast';
  const titleFontWeight = isSwissFamily ? 300 : 600;
  const titleBold = !isSwissFamily;

  function addHeader(slide, titleText, meta = {}) {
    const full = grid.span(1, grid.cols);
    // Editorial / Swiss running top chrome (10pt tracked micro-label + hairline)
    const chromeLabel = isSwissFamily
      ? `SWISS SYSTEM · ${String(meta.pageNum || 1).padStart(2, '0')}`
      : family === 'dark-tech'
        ? `EDITION · ${String(meta.pageNum || 1).padStart(2, '0')}`
        : family === 'warm-editorial'
          ? `JOURNAL · ${String(meta.pageNum || 1).padStart(2, '0')}`
          : family === 'oriental-minimal'
            ? `FOLIO · ${String(meta.pageNum || 1).padStart(2, '0')}`
            : family === 'fresh-nature'
              ? `CHAPTER · ${String(meta.pageNum || 1).padStart(2, '0')}`
              : `BRIEFING · ${String(meta.pageNum || 1).padStart(2, '0')}`;
    if (meta.pageNum) {
      slide.addText(chromeLabel, {
        objectName: 'header-chrome-badge',
        isTextBox: true,
        x: full.x,
        y: 0.5,
        w: 5.5,
        h: 0.24,
        fontFace: F.body,
        fontSize: 10,
        bold: isSwissFamily,
        fontWeight: isSwissFamily ? 600 : 400,
        letterSpacing: '0.12em',
        color: C.muted,
        align: 'left',
        valign: 'middle',
        margin: 0,
      });
      slide.addText(`${String(meta.pageNum).padStart(2, '0')} / ${String(meta.totalPages || 1).padStart(2, '0')}`, {
        objectName: 'header-page-badge',
        isTextBox: true,
        x: full.x + full.w - 2.2,
        y: 0.5,
        w: 2.2,
        h: 0.24,
        fontFace: F.body,
        fontSize: 10,
        fontWeight: 500,
        letterSpacing: '0.08em',
        color: C.muted,
        align: 'right',
        valign: 'middle',
        margin: 0,
      });
    }
    const titleBox = { x: full.x, y: meta.pageNum ? 0.8 : grid.header.y, w: full.w, h: meta.pageNum ? 0.72 : grid.header.h };
    if (family === 'minimal' || family === 'bold-contrast') {
      // Swiss International: crisp 1px full-width top/bottom rules, ExtraLight title
      slide.addShape(pptx.ShapeType.roundRect, {
        objectName: 'header-top-badge',
        x: full.x,
        y: 0.78,
        w: full.w,
        h: 0.015,
        rectRadius: 0,
        fill: { color: C.border },
        line: { color: C.border, width: 0 },
      });
    } else if (family === 'oriental-minimal') {
      // Gallery Sand: subtle small square seal beside title
      slide.addShape(pptx.ShapeType.roundRect, {
        objectName: 'header-seal-badge',
        x: full.x,
        y: titleBox.y + 0.27,
        w: 0.16,
        h: 0.16,
        rectRadius: 0.02,
        fill: { color: C.accent },
        line: { color: C.accent, width: 0 },
      });
      titleBox.x = full.x + 0.3;
      titleBox.w = full.w - 0.3;
    } else {
      // Editorial Magazine (Ink Classic / Indigo Porcelain / Kraft Paper / Forest Ink): whisper-thin hairline
      slide.addShape(pptx.ShapeType.roundRect, {
        objectName: 'header-rule-badge',
        x: full.x,
        y: 1.54,
        w: full.w,
        h: 0.015,
        rectRadius: 0,
        fill: { color: C.border },
        line: { color: C.border, width: 0 },
      });
    }
    slide.addText(titleText || '', {
      objectName: 'slide-title',
      isTextBox: true,
      x: titleBox.x,
      y: titleBox.y,
      w: titleBox.w,
      h: titleBox.h,
      fontFace: F.title,
      fontSize: R.titleSize,
      bold: titleBold,
      fontWeight: titleFontWeight,
      letterSpacing: isSwissFamily ? '-0.03em' : '-0.02em',
      lineHeight: 1.12,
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
    if (slots.title) h.addHeader(slide, slots.title, meta);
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
    h.addHeader(slide, slots.title, meta);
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
    h.addHeader(slide, slots.title, meta);
    const family = meta.familyId || '';
    const colsData = Array.isArray(slots.columns) ? slots.columns : [];
    const cols = grid.equalColumns(Math.max(2, colsData.length), 0.38);
    const borderless = family === 'minimal' || family === 'warm-editorial' || family === 'oriental-minimal';
    const brutalist = family === 'bold-contrast';
    const bento = family === 'fresh-nature';
    cols.forEach((col, idx) => {
      const c = colsData[idx] || {};
      const card = { x: col.x, y: grid.body.y, w: col.w, h: grid.body.h };
      const isHi = Boolean(c.highlight);
      const invertHi = brutalist && isHi;
      if (borderless) {
        h.addCard(
          slide,
          { x: card.x, y: card.y, w: card.w, h: isHi ? 0.07 : 0.03 },
          {
            fill: isHi ? h.C.accent : h.C.border,
            lineColor: isHi ? h.C.accent : h.C.border,
            lineWidth: 0,
            radius: 0,
            name: `compare-rule-${idx + 1}-badge`,
          },
        );
      } else {
        h.addCard(slide, card, {
          fill: invertHi ? h.C.primary : h.C.surface,
          lineColor: invertHi ? h.C.primary : brutalist ? h.C.primary : isHi ? h.C.accent : h.C.border,
          lineWidth: brutalist ? 2 : isHi ? 1.5 : 1,
          radius: brutalist ? 0 : bento ? 0.22 : h.R.cardRadius,
          name: `compare-card-${idx + 1}`,
        });
      }
      const padX = borderless ? 0.04 : 0.32;
      if (c.tag) {
        slide.addText(c.tag, {
          objectName: `compare-tag-${idx + 1}`,
          isTextBox: true,
          x: card.x + padX,
          y: card.y + (borderless ? 0.2 : 0.24),
          w: card.w - padX * 2,
          h: 0.34,
          fontFace: h.F.body,
          fontSize: 14,
          bold: true,
          color: invertHi ? h.C.onPrimaryMuted : isHi ? h.C.accent : h.C.secondary,
          align: 'left',
          valign: 'middle',
          margin: 0,
        });
      }
      const headY = card.y + (c.tag ? (borderless ? 0.86 : 0.72) : 0.28);
      slide.addText(c.heading || '', {
        objectName: `compare-head-${idx + 1}`,
        isTextBox: true,
        x: card.x + padX,
        y: headY,
        w: card.w - padX * 2,
        h: 0.62,
        fontFace: h.F.title,
        fontSize: 22,
        bold: true,
        color: invertHi ? h.C.onPrimary : h.C.primary,
        align: 'left',
        valign: 'top',
        margin: 0,
      });
      const bodyY = headY + (borderless ? 0.94 : 0.8);
      h.addBullets(
        slide,
        c.points || [],
        {
          x: card.x + padX,
          y: bodyY,
          w: card.w - padX * 2,
          h: card.y + card.h - bodyY - 0.2,
        },
        { name: `compare-bullets-${idx + 1}`, color: invertHi ? h.C.onPrimary : h.C.text },
      );
    });
    h.addFooter(slide, slots.source, meta.pageNum, meta.totalPages);
    return slide;
  },

  process(h, grid, slots, meta) {
    const slide = h.newSlide(h.C.bg);
    h.addHeader(slide, slots.title, meta);
    const family = meta.familyId || '';
    const steps = Array.isArray(slots.steps) ? slots.steps : [];
    const n = Math.max(1, steps.length);
    const cols = grid.equalColumns(n, 0.36);

    // Swiss Grid: crisp horizontal hairline below step markers (zero overlap with badges)
    if (family === 'minimal') {
      const full = grid.span(1, grid.cols);
      h.addCard(
        slide,
        { x: full.x, y: grid.body.y + 0.68, w: full.w, h: 0.03 },
        { fill: h.C.border, lineColor: h.C.border, lineWidth: 0, radius: 0, name: 'process-track-badge' },
      );
    }

    cols.forEach((col, idx) => {
      const st = steps[idx] || {};
      const stepText = String(st.step || `0${idx + 1}`);
      const card = { x: col.x, y: grid.body.y + 0.08, w: col.w, h: grid.body.h - 0.16 };
      const badgeColor = idx === n - 1 ? h.C.accent : idx === 0 ? h.C.primary : h.C.secondary;
      const onBadge = onColor(badgeColor);

      if (family === 'minimal') {
        // Swiss Open Timeline: sharp square step badge + borderless column
        const tagW = Math.min(card.w * 0.55, Math.max(0.76, stepText.length * 0.22 + 0.36));
        h.addCard(
          slide,
          { x: card.x, y: grid.body.y + 0.14, w: tagW, h: 0.44 },
          { fill: badgeColor, lineColor: badgeColor, lineWidth: 0, radius: 0, name: `process-step-${idx + 1}-badge` },
        );
        slide.addText(stepText, {
          objectName: `process-num-${idx + 1}`,
          isTextBox: true,
          x: card.x,
          y: grid.body.y + 0.14,
          w: tagW,
          h: 0.44,
          fontFace: h.F.title,
          fontSize: 14,
          bold: true,
          color: onBadge,
          align: 'center',
          valign: 'middle',
          margin: 0,
        });
        slide.addText(st.heading || '', {
          objectName: `process-head-${idx + 1}`,
          isTextBox: true,
          x: card.x,
          y: grid.body.y + 0.92,
          w: card.w - 0.12,
          h: 0.72,
          fontFace: h.F.title,
          fontSize: n >= 5 ? 17 : 21,
          bold: true,
          color: h.C.primary,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        slide.addText(st.detail || '', {
          objectName: `process-detail-${idx + 1}`,
          isTextBox: true,
          x: card.x,
          y: grid.body.y + 1.96,
          w: card.w - 0.12,
          h: card.h - 2.0,
          fontFace: h.F.body,
          fontSize: 15,
          color: h.C.text,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        return;
      }

      if (family === 'warm-editorial' || family === 'oriental-minimal') {
        // Editorial / Oriental Zen: completely borderless columns with oversized numerals or vermilion seals
        if (idx > 0) {
          h.addCard(
            slide,
            { x: col.x - 0.19, y: card.y + 0.08, w: 0.02, h: card.h - 0.16 },
            { fill: h.C.border, lineColor: h.C.border, lineWidth: 0, radius: 0, name: `process-sep-${idx + 1}-badge` },
          );
        }
        if (family === 'oriental-minimal') {
          h.addCard(
            slide,
            { x: card.x, y: card.y + 0.12, w: 0.22, h: 0.22 },
            { fill: idx === 0 ? h.C.accent : h.C.primary, lineColor: h.C.accent, lineWidth: 0, radius: 0.02, name: `process-seal-${idx + 1}-badge` },
          );
          slide.addText(stepText, {
            objectName: `process-num-${idx + 1}`,
            isTextBox: true,
            x: card.x + 0.34,
            y: card.y + 0.04,
            w: card.w - 0.4,
            h: 0.38,
            fontFace: h.F.title,
            fontSize: 15,
            bold: true,
            color: idx === 0 ? h.C.accent : h.C.muted,
            align: 'left',
            valign: 'middle',
            margin: 0,
          });
        } else {
          slide.addText(stepText, {
            objectName: `process-num-${idx + 1}`,
            isTextBox: true,
            x: card.x,
            y: card.y,
            w: card.w - 0.12,
            h: 0.68,
            fontFace: h.F.title,
            fontSize: n >= 5 ? 24 : 32,
            bold: true,
            color: idx === 0 ? h.C.accent : h.C.primary,
            align: 'left',
            valign: 'middle',
            margin: 0,
          });
          h.addCard(
            slide,
            { x: card.x, y: card.y + 0.78, w: 0.6, h: 0.04 },
            { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0, name: `process-dash-${idx + 1}-badge` },
          );
        }
        slide.addText(st.heading || '', {
          objectName: `process-head-${idx + 1}`,
          isTextBox: true,
          x: card.x,
          y: card.y + 1.02,
          w: card.w - 0.12,
          h: 0.72,
          fontFace: h.F.title,
          fontSize: n >= 5 ? 17 : 21,
          bold: true,
          color: h.C.primary,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        slide.addText(st.detail || '', {
          objectName: `process-detail-${idx + 1}`,
          isTextBox: true,
          x: card.x,
          y: card.y + 2.08,
          w: card.w - 0.12,
          h: card.h - 2.16,
          fontFace: h.F.body,
          fontSize: 15,
          color: h.C.text,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        return;
      }

      if (family === 'business') {
        // Executive Top-Band Step Cards
        h.addCard(slide, card, { fill: h.C.surface, lineColor: h.C.border, lineWidth: 1, radius: 0.08, name: `process-card-${idx + 1}` });
        h.addCard(
          slide,
          { x: card.x, y: card.y, w: card.w, h: 0.62 },
          { fill: badgeColor, lineColor: badgeColor, lineWidth: 0, radius: 0.08, name: `process-band-${idx + 1}-badge` },
        );
        slide.addText(stepText, {
          objectName: `process-num-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.24,
          y: card.y + 0.06,
          w: card.w - 0.48,
          h: 0.5,
          fontFace: h.F.title,
          fontSize: 16,
          bold: true,
          color: onBadge,
          align: 'left',
          valign: 'middle',
          margin: 0,
        });
        slide.addText(st.heading || '', {
          objectName: `process-head-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.24,
          y: card.y + 0.94,
          w: card.w - 0.48,
          h: 0.72,
          fontFace: h.F.title,
          fontSize: n >= 5 ? 16 : 20,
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
          y: card.y + 1.82,
          w: card.w - 0.48,
          h: card.h - 2.04,
          fontFace: h.F.body,
          fontSize: 14,
          color: h.C.text,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        return;
      }

      if (family === 'bold-contrast') {
        // Neo-Brutalist Sharp Outlined Blocks (first step inverted solid!)
        const invert = idx === 0;
        h.addCard(slide, card, {
          fill: invert ? h.C.primary : h.C.bg,
          lineColor: h.C.primary,
          lineWidth: 2,
          radius: 0,
          name: `process-card-${idx + 1}`,
        });
        const tagW = Math.min(card.w - 0.48, Math.max(0.86, stepText.length * 0.22 + 0.42));
        h.addCard(
          slide,
          { x: card.x + 0.24, y: card.y + 0.26, w: tagW, h: 0.44 },
          { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0, name: `process-tag-${idx + 1}-badge` },
        );
        slide.addText(stepText, {
          objectName: `process-num-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.24,
          y: card.y + 0.26,
          w: tagW,
          h: 0.44,
          fontFace: h.F.title,
          fontSize: 14,
          bold: true,
          color: onColor(h.C.accent),
          align: 'center',
          valign: 'middle',
          margin: 0,
        });
        slide.addText(st.heading || '', {
          objectName: `process-head-${idx + 1}`,
          isTextBox: true,
          x: card.x + 0.24,
          y: card.y + 0.96,
          w: card.w - 0.48,
          h: 0.78,
          fontFace: h.F.title,
          fontSize: n >= 5 ? 17 : 21,
          bold: true,
          color: invert ? h.C.onPrimary : h.C.primary,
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
          h: card.h - 2.14,
          fontFace: h.F.body,
          fontSize: 15,
          color: invert ? h.C.onPrimaryMuted : h.C.text,
          align: 'left',
          valign: 'top',
          margin: 0,
        });
        return;
      }

      // Dark-tech (glowing stage tile) & Fresh-nature (plush rounded Bento pill card)
      const isDark = family === 'dark-tech';
      const isFresh = family === 'fresh-nature';
      h.addCard(slide, card, {
        fill: h.C.surface,
        lineColor: isDark && idx === 0 ? h.C.accent : h.C.border,
        lineWidth: isFresh ? 0 : 1,
        radius: isFresh ? 0.24 : h.R.cardRadius,
        name: `process-card-${idx + 1}`,
      });
      if (isDark) {
        h.addCard(
          slide,
          { x: card.x + 0.24, y: card.y + 0.22, w: Math.max(0.6, card.w - 0.48), h: 0.06 },
          { fill: idx === 0 ? h.C.accent : h.C.primary, lineColor: h.C.accent, lineWidth: 0, radius: 0.03, name: `process-glow-${idx + 1}-badge` },
        );
      }
      const pillW = Math.min(card.w - 0.48, Math.max(0.84, stepText.length * 0.22 + 0.4));
      h.addCard(
        slide,
        { x: card.x + 0.24, y: card.y + (isDark ? 0.44 : 0.28), w: pillW, h: 0.42 },
        { fill: badgeColor, lineColor: badgeColor, lineWidth: 0, radius: isFresh ? 0.21 : 0.08, name: `process-pill-${idx + 1}-badge` },
      );
      slide.addText(stepText, {
        objectName: `process-num-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.24,
        y: card.y + (isDark ? 0.44 : 0.28),
        w: pillW,
        h: 0.42,
        fontFace: h.F.title,
        fontSize: 14,
        bold: true,
        color: onBadge,
        align: 'center',
        valign: 'middle',
        margin: 0,
      });
      slide.addText(st.heading || '', {
        objectName: `process-head-${idx + 1}`,
        isTextBox: true,
        x: card.x + 0.24,
        y: card.y + (isDark ? 1.08 : 0.96),
        w: card.w - 0.48,
        h: 0.78,
        fontFace: h.F.title,
        fontSize: n >= 5 ? 16 : 20,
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
        y: card.y + (isDark ? 1.98 : 1.88),
        w: card.w - 0.48,
        h: card.h - (isDark ? 2.2 : 2.1),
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
    h.addHeader(slide, slots.title, meta);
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
  const isSwiss = family === 'minimal' || family === 'bold-contrast';
  const pics = frames.filter((f) => (f.path || meta.previewFrames) && !f.disabled);
  const slide = h.newSlide(h.C.bg);
  const ink = h.C.text;
  const accent = h.C.primary;

  const addRule = (box, color, name, radius = 0) =>
    h.addCard(slide, box, { fill: color, lineColor: color, lineWidth: 0, radius, name });

  // ── 1. MUSEUM-GRADE COVERS (both with & without photo, inspired by guizang-ppt-skill) ──
  if (cover) {
    const left = pics[0]?.side === '左';
    const hasPic = pics.length > 0;
    const tx = hasPic
      ? left
        ? pics[0].box.x + pics[0].box.w + 0.56
        : 0.72
      : 0.82;
    const tw = hasPic
      ? left
        ? grid.width - 0.72 - tx
        : pics[0].box.x - 0.56 - tx
      : 10.8;

    const put = (name, value, box, size, color, opts = {}) => {
      if (!value) return;
      slide.addText(String(value), {
        objectName: name,
        isTextBox: true,
        ...box,
        margin: 0,
        fontFace: opts.serif || opts.title ? h.F.title : h.F.body,
        fontSize: size,
        bold: opts.bold ?? false,
        fontWeight: opts.fontWeight ?? (opts.bold ? 600 : 400),
        letterSpacing: opts.letterSpacing,
        lineHeight: opts.lineHeight || 1.18,
        align: opts.align || 'left',
        valign: opts.valign || 'middle',
        color,
      });
    };

    const emitCoverChrome = (fgMuted, ruleColor, label) => {
      put('cover-chrome-l-badge', label, { x: 0.72, y: 0.52, w: 5.2, h: 0.24 }, 10, fgMuted, {
        fontWeight: isSwiss ? 600 : 400,
        letterSpacing: '0.12em',
      });
      put(
        'cover-chrome-r-badge',
        `01 / ${String(meta.totalPages || 1).padStart(2, '0')}`,
        { x: 10.4, y: 0.52, w: 2.2, h: 0.24 },
        10,
        fgMuted,
        { align: 'right', letterSpacing: '0.1em' },
      );
      if (ruleColor) {
        addRule({ x: 0.72, y: 0.84, w: 11.89, h: 0.015 }, ruleColor, 'cover-top-badge');
        addRule({ x: 0.72, y: 6.66, w: 11.89, h: 0.015 }, ruleColor, 'cover-bot-badge');
      }
    };

    const renderGalleryPhotos = (rounded = 0.14, shadow = true) => {
      for (const f of pics) {
        slide.addImage({
          objectName: 'photo-' + f.id,
          path: f.path,
          frameLabel: f.ratio,
          borderRadius: rounded,
          shadow,
          ...f.box,
        });
      }
    };

    // 1A. 墨水经典 (business) & 森林墨 (fresh-nature): Deep Ink/Forest Editorial Hero Cover
    if (family === 'business' || family === 'fresh-nature') {
      const darkBg = h.C.primary;
      const fg = h.C.onPrimary;
      const fgMuted = h.C.onPrimaryMuted;
      const glow = family === 'fresh-nature' ? 'rgba(134, 196, 161, 0.14)' : 'rgba(212, 180, 131, 0.13)';
      slide.background = {
        color: darkBg,
        gradient: `radial-gradient(ellipse 68% 65% at 78% 32%, ${glow}, transparent 72%), #${darkBg}`,
      };
      emitCoverChrome(fgMuted, blendHex(darkBg, fg, 0.16), s.eyebrow || (family === 'fresh-nature' ? 'FOREST INK · EDITION' : 'INK CLASSIC · EDITION'));
      put('cover-title', s.title, { x: tx, y: 1.85, w: tw, h: 2.3 }, Math.max(h.R.coverTitleSize, hasPic ? 46 : 56), fg, {
        title: true,
        bold: true,
        fontWeight: 600,
        letterSpacing: '-0.02em',
        lineHeight: 1.12,
      });
      put('cover-subtitle', s.subtitle, { x: tx, y: 4.5, w: tw, h: 1.05 }, 18, fgMuted, { lineHeight: 1.45 });
      put('cover-meta', s.meta, { x: tx, y: 6.08, w: tw, h: 0.44 }, 14, fgMuted, { letterSpacing: '0.03em' });
      renderGalleryPhotos(0.14, true);
      return slide;
    }

    // 1B. 靛蓝瓷 (dark-tech): Deep Porcelain Indigo + Subtle Translucent Bottom Quote Card
    if (family === 'dark-tech') {
      slide.background = {
        color: h.C.bg,
        gradient: `radial-gradient(ellipse 70% 60% at 80% 28%, rgba(107, 163, 229, 0.18), transparent 70%), #${h.C.bg}`,
      };
      emitCoverChrome(h.C.muted, h.C.border, s.eyebrow || 'INDIGO PORCELAIN · ISSUE');
      put('cover-title', s.title, { x: tx, y: 1.75, w: tw, h: 2.25 }, Math.max(h.R.coverTitleSize, hasPic ? 46 : 56), h.C.primary, {
        title: true,
        bold: true,
        fontWeight: 600,
        letterSpacing: '-0.02em',
        lineHeight: 1.12,
      });
      put('cover-subtitle', s.subtitle, { x: tx, y: 4.3, w: tw, h: 0.95 }, 18, h.C.secondary, { lineHeight: 1.45 });
      if (s.meta) {
        h.addCard(
          slide,
          { x: tx, y: 5.58, w: Math.min(tw, 6.2), h: 0.82 },
          { fill: h.C.surface, lineColor: h.C.border, lineWidth: 1, radius: 0.08, name: 'cover-meta-card' },
        );
        put('cover-meta', s.meta, { x: tx + 0.24, y: 5.66, w: Math.min(tw, 6.2) - 0.48, h: 0.66 }, 14, h.C.muted);
      }
      renderGalleryPhotos(0.12, true);
      return slide;
    }

    // 1C. 瑞士安全橙 / 克莱因蓝 (bold-contrast): Iconic Full-Bleed Anchor Color Flood Cover (guizang Style B!)
    if (family === 'bold-contrast') {
      const anchorBg = h.C.accent;
      const fg = onColor(anchorBg);
      const fgSub = fg === 'FFFFFF' ? blendHex(anchorBg, 'FFFFFF', 0.78) : blendHex(anchorBg, '0A0A0A', 0.72);
      const ruleCol = blendHex(anchorBg, fg, 0.25);
      slide.background = { color: anchorBg };
      emitCoverChrome(fgSub, ruleCol, s.eyebrow || 'SWISS INTERNATIONAL · EDITION');
      put('cover-title', s.title, { x: tx, y: 1.78, w: tw, h: 2.45 }, Math.max(h.R.coverTitleSize, hasPic ? 48 : 60), fg, {
        title: true,
        bold: false,
        fontWeight: 300,
        letterSpacing: '-0.035em',
        lineHeight: 1.06,
      });
      put('cover-subtitle', s.subtitle, { x: tx, y: 4.55, w: tw, h: 1.0 }, 19, fgSub, { fontWeight: 400, lineHeight: 1.45 });
      put('cover-meta', s.meta, { x: tx, y: 6.08, w: tw, h: 0.44 }, 14, fgSub, { fontWeight: 500 });
      renderGalleryPhotos(0, true);
      return slide;
    }

    // 1D. 瑞士克莱因 (minimal): Stark Warm-White Swiss Gallery + ExtraLight 300 Display + Single Anchor Line
    if (family === 'minimal') {
      slide.background = { color: h.C.bg };
      emitCoverChrome(h.C.muted, h.C.border, s.eyebrow || 'SWISS GRID · 01');
      if (hasPic && !left) {
        addRule({ x: pics[0].box.x - 0.3, y: 1.15, w: 0.025, h: 5.15 }, h.C.accent, 'cover-swiss-div-badge');
      } else if (!hasPic) {
        addRule({ x: 11.75, y: 1.15, w: 0.86, h: 5.15 }, h.C.accent, 'cover-swiss-pillar-badge');
      }
      put('cover-title', s.title, { x: tx, y: 1.8, w: tw, h: 2.35 }, Math.max(h.R.coverTitleSize, hasPic ? 48 : 58), h.C.primary, {
        title: true,
        bold: false,
        fontWeight: 300,
        letterSpacing: '-0.035em',
        lineHeight: 1.06,
      });
      put('cover-subtitle', s.subtitle, { x: tx, y: 4.5, w: tw, h: 1.0 }, 18, h.C.muted, { fontWeight: 400 });
      put('cover-meta', s.meta, { x: tx, y: 6.08, w: tw, h: 0.44 }, 14, h.C.accent, { fontWeight: 600 });
      renderGalleryPhotos(0, false);
      return slide;
    }

    // 1E. 牛皮纸 (warm-editorial): Tactile Kraft Parchment + Left Photo + Right Serif Magazine Column
    if (family === 'warm-editorial') {
      slide.background = {
        color: h.C.bg,
        gradient: `radial-gradient(ellipse 80% 70% at 25% 20%, rgba(255, 250, 240, 0.45), transparent 68%), #${h.C.bg}`,
      };
      emitCoverChrome(h.C.muted, h.C.border, s.eyebrow || 'KRAFT JOURNAL · VOL.01');
      if (!hasPic) {
        addRule({ x: 0.72, y: 4.42, w: 1.2, h: 0.03 }, h.C.accent, 'cover-kraft-rule-badge');
      }
      put('cover-title', s.title, { x: tx, y: 1.78, w: tw, h: 2.3 }, Math.max(h.R.coverTitleSize, hasPic ? 46 : 56), h.C.primary, {
        title: true,
        bold: true,
        fontWeight: 600,
        letterSpacing: '-0.02em',
        lineHeight: 1.14,
      });
      put('cover-subtitle', s.subtitle, { x: tx, y: 4.6, w: tw, h: 1.0 }, 18, h.C.secondary, { lineHeight: 1.48 });
      put('cover-meta', s.meta, { x: tx, y: 6.08, w: tw, h: 0.44 }, 14, h.C.muted);
      renderGalleryPhotos(0.06, true);
      return slide;
    }

    // 1F. 沙丘留白 (oriental-minimal): Gallery Dune Sand + Quiet Serif + Vermilion Seal
    slide.background = {
      color: h.C.bg,
      gradient: `radial-gradient(ellipse 75% 65% at 72% 28%, rgba(255, 255, 255, 0.5), transparent 70%), #${h.C.bg}`,
    };
    emitCoverChrome(h.C.muted, h.C.border, s.eyebrow || 'DUNE FOLIO · 01');
    addRule({ x: tx, y: 1.22, w: 0.28, h: 0.28 }, h.C.accent, 'cover-seal-badge', 0.03);
    put('cover-title', s.title, { x: tx, y: 1.85, w: tw, h: 2.25 }, Math.max(h.R.coverTitleSize, hasPic ? 46 : 54), h.C.primary, {
      title: true,
      bold: true,
      fontWeight: 600,
      letterSpacing: '-0.02em',
      lineHeight: 1.14,
    });
    put('cover-subtitle', s.subtitle, { x: tx, y: 4.5, w: tw, h: 1.0 }, 18, h.C.secondary, { lineHeight: 1.48 });
    put('cover-meta', s.meta, { x: tx, y: 6.08, w: tw, h: 0.44 }, 14, h.C.muted);
    renderGalleryPhotos(0.08, true);
    return slide;
  }

  // ── 2. SPLIT CONTENT PAGE (`split`) ──
  const left = pics[0]?.side === '左';
  const x = left ? pics[0].box.x + pics[0].box.w + 0.46 : grid.marginX;
  const w = pics.length ? (left ? grid.width - grid.marginX - x : pics[0].box.x - 0.46 - x) : grid.contentW;
  function text(name, value, y, height, size, bold = false, color = ink, opts = {}) {
    if (value)
      slide.addText(value, {
        objectName: name,
        isTextBox: true,
        x: opts.x ?? x,
        w: opts.w ?? w,
        y,
        h: height,
        margin: 0,
        fontFace: bold ? h.F.title : h.F.body,
        fontSize: size,
        bold: opts.bold ?? bold,
        fontWeight: opts.fontWeight ?? (bold ? 600 : 400),
        align: 'left',
        valign: opts.valign || 'middle',
        color,
      });
  }

  // No-photo Split: Balanced 2-Column Editorial Feature (Left 42% Headline + Summary, Right 54% Numbered Hairline Rows)
  if (!pics.length) {
    h.addHeader(slide, s.title, meta);
    const items = Array.isArray(s.bullets) && s.bullets.length ? s.bullets : s.body ? [s.body] : [];
    const hasHeading = Boolean(s.heading);
    if (items.length >= 2) {
      const leftCol = grid.span(1, 4);
      const rightCol = grid.span(5, 8);
      // Left summary column (only when heading or body exists alongside bullets; otherwise use clean full-width editorial rows)
      const listCol = hasHeading ? rightCol : grid.span(1, 12);
      if (hasHeading) {
        h.addCard(
          slide,
          { x: leftCol.x, y: grid.body.y, w: leftCol.w, h: grid.body.h },
          {
            fill: h.C.surface,
            lineColor: h.C.border,
            lineWidth: 1,
            radius: isSwiss ? 0 : 0.1,
            name: 'split-lead-card',
          },
        );
        text('split-heading', s.heading, grid.body.y + 0.36, 1.35, 22, true, h.C.primary, {
          x: leftCol.x + 0.32,
          w: leftCol.w - 0.64,
          valign: 'top',
          fontWeight: isSwiss ? 400 : 600,
        });
        if (s.body) {
          text('split-body', s.body, grid.body.y + 1.86, grid.body.h - 2.2, 15, false, h.C.muted, {
            x: leftCol.x + 0.32,
            w: leftCol.w - 0.64,
            valign: 'top',
          });
        }
      }
      const rowH = (grid.body.h + 0.34) / items.length;
      items.forEach((lineTxt, i) => {
        const ry = grid.body.y + i * rowH;
        const rh = rowH - 0.34;
        addRule({ x: listCol.x, y: ry, w: listCol.w, h: i === 0 && isSwiss ? 0.04 : 0.015 }, i === 0 ? h.C.accent : h.C.border, `split-rule-${i}-badge`);
        text(`split-idx-${i}-badge`, `0${i + 1}`, ry + 0.22, Math.max(0.45, rh - 0.22), 14, true, i === 0 ? h.C.accent : h.C.muted, {
          x: listCol.x,
          w: 0.56,
          valign: 'middle',
          fontWeight: 600,
        });
        text(`split-item-${i}`, String(lineTxt), ry + 0.22, Math.max(0.45, rh - 0.22), 17, false, ink, {
          x: listCol.x + 0.68,
          w: listCol.w - 0.68,
          valign: 'middle',
        });
      });
    } else {
      const full = grid.span(1, 12);
      if (s.heading) {
        text('split-heading', s.heading, grid.body.y, 0.72, 22, true, h.C.primary, { x: full.x, w: full.w });
      }
      const by = s.heading ? grid.body.y + 1.04 : grid.body.y;
      text('split-body', s.body || items[0] || '', by, grid.body.y + grid.body.h - by, 18, false, ink, {
        x: full.x,
        w: full.w,
        valign: 'top',
      });
    }
    h.addFooter(slide, s.source, meta.pageNum, meta.totalPages);
    return slide;
  }

  for (const f of pics)
    slide.addImage({
      objectName: 'photo-' + f.id,
      path: f.path,
      frameLabel: f.ratio,
      borderRadius: isSwiss ? 0 : 0.08,
      ...f.box,
    });
  const hero = editorial && !s.body && !s.bullets?.length;
  if (hero) {
    text('split-eyebrow', s.eyebrow, 0.7, 0.57, 18, true);
    text('slide-title', s.title, 2.02, 1.63, 52, true, accent, { fontWeight: isSwiss ? 300 : 600 });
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
  text('slide-title', s.title, 0.56, 1.45, 36, !isSwiss, accent, { fontWeight: isSwiss ? 300 : 600 });
  text('split-heading', s.heading, 2.35, 0.68, 21, true);
  const y = s.heading ? 3.38 : 2.38;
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
  return slide;
}

function listPage(h, grid, s, meta) {
  const slide = h.newSlide(h.C.bg);
  h.addHeader(slide, s.title, meta);
  const metrics = meta.proto === 'stats',
    list = metrics ? s.metrics : s.items;
  const region = grid.body;
  const family = meta.familyId || '';
  const isBusiness = family === 'business';
  const isSwissMin = family === 'minimal';
  const isDarkStage = family === 'dark-tech';
  const isEditorial = family === 'warm-editorial';
  const isSwissBold = family === 'bold-contrast';
  const isZen = family === 'oriental-minimal';
  const isForest = family === 'fresh-nature';
  const isSwiss = isSwissMin || isSwissBold;

  function text(name, value, x, y, w, height, fontSize, bold, color, opts = {}) {
    if (value !== undefined && value !== '')
      slide.addText(String(value), {
        objectName: name,
        x,
        y,
        w,
        h: height,
        fontFace: opts.serif ? h.F.title : bold ? h.F.title : h.F.body,
        fontSize,
        bold: opts.bold ?? bold,
        fontWeight: opts.fontWeight ?? (bold ? 600 : 400),
        letterSpacing: opts.letterSpacing,
        lineHeight: opts.lineHeight || 1.35,
        color,
        align: 'left',
        valign: opts.valign || 'middle',
        margin: 0,
        isTextBox: true,
      });
  }

  // Never create an ugly 2+1 orphan box for 3 items: 3 items render as 3 balanced columns!
  const effectiveVariant = meta.variant === 'grid' && list.length === 3 ? 'columns' : meta.variant;
  const focalIdx = isSwissBold ? list.length - 1 : 0;

  function line(item, i, x, y, w, height, lead = false) {
    const top = metrics ? item.value : item.heading,
      detail = metrics ? [item.label, item.detail].filter(Boolean).join(' · ') : item.body;
    const horizontal = !lead && (effectiveVariant === 'rows' || effectiveVariant === 'focus');
    const isAnchorCell = isSwissBold && i === focalIdx;
    const borderless = isSwissMin || isEditorial || isZen;
    const boxed = !borderless && (lead || isSwissBold || isBusiness || isDarkStage || isForest);

    const anchorFg = isAnchorCell ? onColor(h.C.accent) : h.C.primary;
    const anchorSub = isAnchorCell
      ? anchorFg === 'FFFFFF'
        ? blendHex(h.C.accent, 'FFFFFF', 0.85)
        : blendHex(h.C.accent, '0A0A0A', 0.8)
      : h.C.text;

    if (boxed) {
      h.addCard(
        slide,
        { x, y, w, h: height },
        {
          fill: isAnchorCell ? h.C.accent : isSwissBold ? h.C.bg : h.C.surface,
          lineColor: isAnchorCell ? h.C.accent : h.C.border,
          lineWidth: 1,
          radius: isSwissBold ? 0 : isForest ? 0.16 : isDarkStage ? 0.08 : 0.06,
          name: lead ? 'item-motif-lead-' + i : 'item-card-' + i,
        },
      );
      if (isSwissBold) {
        // Swiss Safety Orange cell: crisp small mono index top-left
        text('item-idx-' + i + '-badge', `0${i + 1}`, x + 0.28, y + 0.22, 0.65, 0.3, 12, true, isAnchorCell ? anchorSub : h.C.muted, {
          fontWeight: 600,
          letterSpacing: '0.08em',
        });
      } else if (isDarkStage) {
        // Indigo Porcelain: quiet refined index number (no loud cyan bar!)
        text('item-idx-' + i + '-badge', `0${i + 1}`, x + 0.28, y + 0.2, 0.65, 0.3, 12, true, i === 0 ? h.C.accent : h.C.muted, {
          fontWeight: 600,
          letterSpacing: '0.08em',
        });
      } else if (isForest) {
        h.addCard(
          slide,
          { x: x + 0.28, y: y + 0.22, w: 0.38, h: 0.08 },
          { fill: h.C.accent, lineColor: h.C.accent, lineWidth: 0, radius: 0.04, name: 'item-pill-' + i + '-badge' },
        );
      } else if (isBusiness) {
        text('item-idx-' + i + '-badge', `0${i + 1}`, x + 0.26, y + Math.max(0.16, (height - 0.34) / 2), 0.45, 0.34, 12, true, h.C.muted, {
          fontWeight: 600,
        });
      }
    } else if (isZen) {
      // Sand Folio: ultra-delicate hairline divider + quiet seal dot
      h.addCard(
        slide,
        { x, y, w, h: 0.015 },
        { fill: h.C.border, lineColor: h.C.border, lineWidth: 0, radius: 0, name: 'item-zen-rule-' + i + '-badge' },
      );
      h.addCard(
        slide,
        { x, y: y + Math.max(0.24, height * 0.44), w: 0.12, h: 0.12 },
        { fill: i === 0 ? h.C.accent : h.C.secondary, lineColor: h.C.accent, lineWidth: 0, radius: 0.02, name: 'item-zen-seal-' + i + '-badge' },
      );
    } else if (isSwissMin) {
      // Swiss Klein Grid: crisp 1px top hairline (first item in IKB blue, rest neutral grey) + small bold index
      h.addCard(
        slide,
        { x, y, w, h: i === 0 ? 0.04 : 0.015 },
        { fill: i === 0 ? h.C.accent : h.C.border, lineColor: h.C.border, lineWidth: 0, radius: 0, name: 'item-swiss-rule-' + i + '-badge' },
      );
      text('item-idx-' + i + '-badge', `0${i + 1}`, x, y + 0.18, 0.65, 0.3, 12, true, i === 0 ? h.C.accent : h.C.muted, {
        fontWeight: 600,
        letterSpacing: '0.08em',
      });
    } else {
      // Kraft Paper Editorial: vertical hairline between columns (like guizang Image 5 row 4!) + refined serif index
      if (i > 0 && effectiveVariant === 'columns') {
        h.addCard(
          slide,
          { x: x - 0.2, y: y + 0.08, w: 0.015, h: height - 0.16 },
          { fill: h.C.border, lineColor: h.C.border, lineWidth: 0, radius: 0, name: 'item-ed-vsep-' + i + '-badge' },
        );
      }
      text('item-idx-' + i + '-badge', `0${i + 1}`, x, y + 0.06, 0.72, 0.42, 13, true, h.C.accent, {
        fontWeight: 600,
        letterSpacing: '0.1em',
      });
    }

    const padX = isBusiness ? 0.78 : boxed ? 0.28 : isZen ? 0.28 : 0;
    const padTop = isSwissBold || isDarkStage ? 0.64 : isSwissMin ? 0.6 : isEditorial ? 0.6 : isForest ? 0.48 : boxed ? 0.18 : 0.12;
    const padBot = boxed ? 0.22 : 0.1;
    const innerX = x + padX;
    const innerY = y + padTop;
    const innerW = Math.max(0.6, w - padX - (boxed ? 0.28 : 0));
    const innerH = Math.max(0.5, height - padTop - padBot);
    const keyW = horizontal ? innerW * 0.34 : innerW;
    const headH = horizontal ? innerH : borderless ? Math.min(innerH * 0.32, 0.74) : Math.min(innerH * 0.4, 0.88);
    const headGap = horizontal ? 0.32 : borderless ? 0.32 : Math.min(0.24, Math.max(0.16, innerH * 0.1));

    const headColor = isAnchorCell
      ? anchorFg
      : isSwissMin
        ? h.C.primary
        : isDarkStage
          ? h.C.primary
          : isEditorial || isBusiness || isForest
            ? h.C.primary
            : i === 0
              ? h.C.accent
              : h.C.primary;

    text(
      'item-head-' + i,
      top,
      innerX,
      innerY,
      keyW,
      headH,
      metrics ? (lead ? 54 : horizontal ? 26 : effectiveVariant === 'grid' ? 38 : 42) : lead ? 28 : 22,
      !isSwiss,
      headColor,
      {
        serif: !isSwiss,
        fontWeight: isSwiss ? (metrics ? 300 : 500) : 600,
        valign: horizontal ? 'middle' : 'top',
      },
    );
    text(
      'item-desc-' + i,
      detail,
      horizontal ? innerX + keyW + headGap : innerX,
      horizontal ? innerY : innerY + headH + headGap,
      horizontal ? Math.max(0.6, innerW - keyW - headGap) : innerW,
      horizontal ? innerH : Math.max(0.4, innerH - headH - headGap),
      lead ? 17 : 15.5,
      false,
      isAnchorCell ? anchorSub : h.C.text,
      { valign: horizontal ? 'middle' : 'top', lineHeight: 1.48 },
    );
  }

  const focus = effectiveVariant === 'focus';
  const gridMode = effectiveVariant === 'grid' && list.length >= 4;
  const cols = grid.equalColumns(list.length, isSwissBold ? 0.3 : 0.4);
  const count = Math.max(1, list.length - (focus ? 1 : 0));
  const rh = (region.h + 0.34) / count;

  if (gridMode) {
    const gapX = isSwissBold ? 0.3 : 0.4;
    const gapY = isSwissBold ? 0.3 : 0.36;
    const cellW = (grid.contentW - gapX) / 2;
    const cellH = (region.h - gapY) / 2;
    list.forEach((item, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      line(item, i, grid.marginX + col * (cellW + gapX), region.y + row * (cellH + gapY), cellW, cellH);
    });
  } else {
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
      else if (effectiveVariant === 'columns') line(item, i, cols[i].x, region.y, cols[i].w, region.h);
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
  }
  h.addFooter(slide, s.source, meta.pageNum, meta.totalPages);
  return slide;
}

const FAMILY_LIST_VARIANT = {
  business: 'rows',
  minimal: 'grid',
  'dark-tech': 'focus',
  'warm-editorial': 'columns',
  'bold-contrast': 'grid',
  'oriental-minimal': 'rows',
  'fresh-nature': 'grid',
};

// Produce serializable native objects. Both the React view and PowerPoint adapter
// consume this exact geometry, including titles, charts and source annotations.
export function compileSlide(entry, rawStyle, pageNum = 1, totalPages = 1, previewFrames = false) {
  const style = normalizeStyle(rawStyle),
    theme = direction(style),
    grid = new Grid(style);
  const { prototype: proto, slots } = normalizeSlide(entry);
  const frames = visualPlan({ prototype: proto, slots }, style, pageNum - 1);
  const defaultVariant =
    FAMILY_LIST_VARIANT[style.familyId] || { stage: 'focus', editorial: 'columns', report: 'rows' }[theme];
  const variant = slots.variant && slots.variant !== 'auto' ? slots.variant : defaultVariant;
  if (['left', 'center'].includes(variant)) style.rules.titleAlign = variant;
  else style.rules.titleAlign = 'left';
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
