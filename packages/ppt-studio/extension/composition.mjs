import { graphicKinds, drawGraphic } from './graphic-assets.mjs';
import { businessGraphic, branchGraphic } from './business-graphics.mjs';
// One portable contract for the tool, the side panel and the slide compiler.
// Rows carry the data, never presentation coordinates.
export const blocks = {
  ...graphicKinds,
  quote: ['引语', '原话'],
  text: ['结论', '正文'],
  number: ['主数字', '数字及单位'],
  list: ['要点', '短标题 | 说明'],
  checks: ['核对清单', '核对项 | 通过标准'],
  path: ['步骤', '动作 | 产出'],
  timeline: ['时间线', '时间 | 负责人 | 交付或动作'],
  layers: ['架构层', '层名 | 节点 | 节点 …'],
  bars: ['数量对比', '阶段 | 数值（同单位数字、百分比或同分母分数）'],
  tree: ['分组树图', '分组 | 子项（同组自动合并，title 为根节点）'],
  hub: ['中心辐射图', '维度 | 说明（2–4 行，title 为中心主题）'],
  decision: ['判断分支', '条件 | 处理动作（2–3 行，title 为判断问题）'],
  handoff: ['交接图', '发起方 | 交付物 | 接收方（1–4 行）'],
  table: ['表格', '首行表头，以下各行列数相同'],
};
export const prose = (kind) => ['quote', 'text', 'number'].includes(kind);
export const blockSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 6,
  description:
    'compose 必填，按阅读顺序选组件，插件自动分区。各组件 ' +
    Object.entries(blocks)
      .map(([kind, [, hint]]) => kind + ' ' + (prose(kind) ? 'text ' : 'rows 每行 ') + hint)
      .join('；'),
  items: {
    type: 'object',
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: Object.keys(blocks) },
      title: { type: 'string', description: '组件小标题，数字组件用它说明口径' },
      text: { type: 'string' },
      rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
      primary: { type: 'boolean', description: '本页信息重心，优先占用空间' },
      wide: { type: 'boolean', description: '优先通栏，空间不足时改为分栏' },
    },
  },
};

// Mixed-script metrics need room for Office's additional Latin/CJK spacing.
function metricWidth(value, units) {
  const mixed = /[0-9]/.test(value) && /[\u3400-\u9fff]/u.test(value);
  return units(value) * (mixed ? 1.24 : 1.12);
}

export function quantities(rows) {
  const pairs = rows.map((r) =>
    String(r[1])
      .trim()
      .match(/^(\d+(?:\.\d+)?)\s*(%|％|[/／]\s*\d+)?$/),
  );
  if (pairs.some((p) => !p)) return null;
  const bases = pairs.map((p) => (!p[2] ? null : p[2].length === 1 ? 100 : Number(p[2].slice(1))));
  const counts = pairs.map((p) => Number(p[1]));
  const isCount = pairs[0][2]?.length > 1;
  if (
    pairs.some(
      (p, i) =>
        bases[i] !== bases[0] ||
        p[2]?.length > 1 !== isCount ||
        !Number.isFinite(counts[i]) ||
        (isCount && !Number.isSafeInteger(counts[i])),
    )
  )
    return null;
  const base = bases[0] ?? Math.max(1, ...counts);
  if (!Number.isFinite(base) || base <= 0 || counts.some((v) => v > base)) return null;
  return { ratios: counts.map((v) => v / base), ticks: isCount && base >= 4 && base <= 32 ? base : 0 };
}

export function componentErrors(s) {
  if (!Array.isArray(s.blocks) || s.blocks.length < 1 || s.blocks.length > 6)
    return ['请用 slots.blocks 写 1–6 个组件'];
  const errors = [];
  const str = (v) => typeof v === 'string' && v.trim();
  s.blocks.forEach((b, i) => {
    const fail = (m) => errors.push('组件 ' + (i + 1) + ' ' + m);
    if (!b || typeof b.kind !== 'string' || !Object.hasOwn(blocks, b.kind))
      return fail('缺少有效 kind，可用 ' + Object.keys(blocks).join('、'));
    const { kind, rows, text, title } = b;
    if (title != null && typeof title !== 'string') fail('title 应为文字');
    if (prose(kind)) {
      if (!str(text) || rows?.length) fail(kind + ' 用 text 写' + blocks[kind][1] + '，不用 rows');
      return;
    }
    if (central(b) && !str(title)) return fail(kind + ' 需要用 title 写中心主题或判断问题');
    const max = { pyramid: 5, cycle: 5, funnel: 5, network: 16, hub: 4, decision: 3, handoff: 4 }[kind] || 6;
    const min = ['pyramid', 'cycle', 'funnel'].includes(kind)
      ? 3
      : ['tree', 'hub', 'decision', 'bars', 'path', 'table'].includes(kind)
        ? 2
        : 1;
    if (!Array.isArray(rows) || rows.length < min || rows.length > max || text)
      return fail(kind + ' 需要 ' + min + '–' + max + ' 行 rows，不用 text');
    const [lo, hi] = {
      network: [2, 2],
      cycle: [2, 2],
      pyramid: [2, 2],
      funnel: [2, 2],
      tree: [2, 2],
      hub: [2, 2],
      decision: [2, 2],
      handoff: [3, 3],
      layers: [2, 6],
      table: [2, 5],
      bars: [2, 2],
      timeline: [2, 3],
    }[kind] || [1, 2];
    if (
      rows.some(
        (r) =>
          !Array.isArray(r) ||
          r.length < lo ||
          r.length > hi ||
          !r.every(str) ||
          (kind === 'table' && r.length !== rows[0].length),
      )
    )
      return fail(kind + ' 每行填写 ' + blocks[kind][1]);
    if (
      kind === 'network' &&
      (new Set(rows.flat()).size > 12 ||
        rows.some(([a, b]) => a === b || a.length > 14 || b.length > 14) ||
        new Set(rows.map((r) => JSON.stringify(r))).size !== rows.length)
    )
      fail('依赖图最多 12 个节点、名称限 14 字、不可自连或重复');
    if (kind === 'bars' && !quantities(rows)) fail('bars 请统一为非负数、百分比或同分母的计数分数');
  });
  return errors;
}

const central = (b) => ['cycle', 'tree', 'hub', 'decision'].includes(b.kind);
const headingHeight = (b) => (b.title && !central(b) ? head : 0);
const gap = 0.34;
const head = 0.48;
const depth = 0.31;
const sum = (a) => a.reduce((x, y) => x + y, 0);
function demand(b, units) {
  const { kind, rows = [], title, text } = b,
    n = rows.length;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const [minW, minH, aspect] = {
    pyramid: [7.7, Math.max(3.1, n * 0.73), 2.4],
    funnel: [7.7, Math.max(3.1, n * 0.73), 2.4],
    cycle: [7.9, Math.max(3.55, n * 0.77), 2.4],
    network: [6.2, 2.25, 2.45],
    tree: [7, n * 0.67, 2.6],
    hub: [7.1, Math.ceil(n / 2) * 1.33 + 0.32, 2.6],
    decision: [4.75, n * 1.05, 1.8],
    handoff: [5.3, n * 0.86, 3.8],
    quote: [2.9, 0.86, 2],
    text: [2.4, 0.64, 2.35],
    number: [2.1, 0.88, 1.45],
    list: [3.08, n * 0.45, 1.7],
    checks: [3.2, n * 0.46, 1.45],
    timeline: [4.45, n * 0.57, 2.5],
    path: [Math.min(3.6, n * 1.36), 1.13, 4.8],
    layers: [Math.max(4.3, cols * 1.3), n * 0.55, 3.1],
    bars: [4.05, n * 0.65, 3.1],
    table: [Math.max(3.5, cols * 1.5), n * 0.45, 2.6],
  }[kind];
  const area = rows.length ? sum(rows.map((r) => sum(r.map(units)))) : units(text) * 2.1;
  return {
    w: minW,
    h: minH + headingHeight(b),
    aspect,
    weight: (minW * minH + area * 0.072 + (title?.length ? 1 : 0)) * (b.primary ? 1.55 : 1),
  };
}

// All order-preserving slicing trees up to six leaves. Discard impossible
// subtrees immediately. Prefer full-width requests before trying narrower partitions.
function candidates(blockList, units, frame, preference) {
  const cache = new Map();
  function trees(lo, hi) {
    const id = lo + '-' + hi;
    if (cache.has(id)) return cache.get(id);
    if (hi - lo === 1) {
      const size = demand(blockList[lo], units);
      if (preference === 'focus' && blockList[lo].primary) size.weight *= 1.7;
      return [{ index: lo, ...size }];
    }
    const options = [];
    for (let k = lo + 1; k < hi; k++)
      for (const a of trees(lo, k))
        for (const b of trees(k, hi)) {
          for (const side of [true, false]) {
            const w = side ? a.w + b.w + gap : Math.max(a.w, b.w);
            const h = side ? Math.max(a.h, b.h) : a.h + b.h + gap;
            if (w <= frame.w + 0.001 && h <= frame.h + 0.001)
              options.push({ a, b, w, h, side, weight: a.weight + b.weight });
          }
        }
    cache.set(id, options);
    return options;
  }
  function lay(t, box, rects) {
    if (!t.a) {
      const { w, h } = box;
      rects[t.index] = box;
      const b = blockList[t.index];
      const body = h - headingHeight(b);
      const penalty = Math.abs(Math.log(w / body / t.aspect));
      const room = (w * body) / t.weight;
      const cost = blockCost(b, w, body, units);
      return penalty * 0.8 + 1.4 / room + cost;
    }
    const axis = t.side ? 'w' : 'h',
      offset = t.side ? 'x' : 'y';
    const free = box[axis] - gap;
    const target = (free * t.a.weight) / t.weight;
    const share = Math.max(t.a[axis], Math.min(free - t.b[axis], target));
    return (
      lay(t.a, { ...box, [axis]: share }, rects) +
      lay(t.b, { ...box, [axis]: free - share, [offset]: box[offset] + share + gap }, rects)
    );
  }
  const ranked = [];
  for (const tree of trees(0, blockList.length)) {
    if (tree.w > frame.w || tree.h > frame.h) continue;
    const rects = [];
    let cost = lay(tree, frame, rects);
    if (['columns', 'rows'].includes(preference) && tree.a && (preference === 'columns') !== tree.side)
      cost += 12;
    // Avoid a long narrow paragraph and another column full of white space.
    rects.forEach(({ w, h }, i) => {
      const b = blockList[i];
      if (prose(b.kind) && b.kind !== 'number') {
        const lines = Math.ceil((units(b.text) * (b.kind === 'quote' ? 0.4 : 0.32)) / w);
        cost += Math.max(0, lines - 2) * 1.25 + Math.max(0, h - lines * 0.64 - headingHeight(b) - 0.9);
      }
    });
    const relaxed = rects.filter((r, i) => blockList[i].wide && r.w < frame.w - 0.001).length;
    ranked.push({ rects, cost, relaxed });
  }
  return ranked.sort((a, b) => a.relaxed - b.relaxed || a.cost - b.cost);
}

function verticalPath(rows, w, units) {
  const cell = w / rows.length;
  return rows.some(
    ([label, body]) =>
      cell < Math.max(1.15, units(label) * 0.285 + 0.14, body ? units(body) * 0.116 + 0.18 : 0),
  );
}

function blockCost({ rows = [], kind, text }, w, h, units) {
  const n = rows.length;
  const wrap = (t, width, height) => {
    const lines = Math.ceil((units(t) * 0.225) / Math.max(0.1, width));
    return Math.max(0, lines * depth - height) * 90;
  };
  if (!n) return wrap(text, w - 0.26, h);
  if (kind === 'bars') return 0;
  const pitch = h / n;
  if (kind === 'path' && verticalPath(rows, w, units))
    return pitch < 0.68 ? 100 : sum(rows.map((r) => wrap(r.join(' '), w - 0.55, pitch)));
  if (kind === 'path') return sum(rows.map((r) => wrap(r.join(' '), w / n - 0.14, h - 0.36)));
  return sum(
    rows.map((r) => {
      if (kind === 'timeline') return wrap(r.slice(1).join(' '), w * 0.66, pitch);
      if (kind === 'checks' || kind === 'list') return wrap(r.join(' '), w - 0.55, pitch);
      return Math.max(...r.map((v) => wrap(v, w / r.length - 0.12, pitch)));
    }),
  );
}

export function compose(ctx, area = undefined) {
  const { s, M, L, plan, text, units } = ctx;
  const list = s.blocks;
  const frame = area || { x: M, y: 1.94, w: L, h: s.note ? 3.88 : 4.65 };
  const errors = componentErrors(s);
  const preference = ['columns', 'rows', 'focus'].includes(s.variant)
    ? s.variant
    : s.flow || (s.rhythm && list.some((b) => b.kind === 'handoff') ? 'rows' : undefined);
  const choices = errors.length ? [] : candidates(list, units, frame, preference);
  const cursor = plan.elements.length;
  for (const { rects } of choices) {
    plan.elements.length = cursor;
    if (
      list.some(
        (b, i) =>
          b.kind === 'path' &&
          verticalPath(b.rows, rects[i].w, units) &&
          (rects[i].h - headingHeight(b)) / b.rows.length < 0.68,
      )
    )
      continue;
    delete plan.layoutError;
    renderCandidate(ctx, list, frame, rects);
    if (plan.layoutError) continue;
    const overflow = plan.elements.slice(cursor).find((e) => {
      const { objectName, fontSize, w } = e.options;
      const index = objectName.match(/^block-(\d+)-text$/)?.[1];
      if (list[index]?.kind === 'number' && metricWidth(e.data, units) * fontSize > 72 * w) return true;
      return !fits(e, units);
    });
    if (!overflow) {
      delete plan.layoutError;
      return;
    }
    const index = Number(overflow.options.objectName.match(/^block-(\d+)-/)?.[1]);
    plan.layoutError = Number.isInteger(index)
      ? '组件 ' + (index + 1) + ' ' + list[index].kind + ' 文字过长，请精简该项或减少组件'
      : '页底说明过长，请精简 note';
  }
  plan.elements.length = cursor;
  delete plan.regions;
  plan.layout = 'compose';
  plan.layoutError =
    errors[0] ||
    plan.layoutError ||
    '组件 ' + list.map((b, i) => i + 1 + ' ' + b.kind).join('、') + ' 空间不足，请精简行数或拆分内容';
  text('layout-warning', plan.layoutError, M, 2, L, 3, 21);
}

// Try the next feasible partition when even the minimum font won't fit.
function fits({ type, options: o, data }, units) {
  function enough(t, w, h, size) {
    const lines = String(t)
      .split('\n')
      .reduce((n, line) => n + Math.max(1, Math.ceil((units(line) * size * 1.045) / (72 * w))), 0);
    return w > 0 && h > 0 && lines * size * 1.24 <= h * 72 + 0.01;
  }
  if (type === 'text') return enough(data, o.w, o.h, o.fontSize);
  if (type === 'table')
    return data.every((row) =>
      row.every(({ text, options }, i) => enough(text, o.colW[i] - 0.16, o.rowH - 0.04, options.fontSize)),
    );
  return true;
}

function renderCandidate(ctx, list, frame, rects) {
  const { s, M, L, C, plan, text, shape, rule } = ctx;
  plan.layout = 'compose-' + list.map((b) => b.kind + (b.wide ? 'W' : '') + (b.primary ? 'P' : '')).join('-');
  plan.regions = rects;
  // A single canvas contains the internal divisions, not a card per component.
  shape('composition', M, frame.y, L, frame.h, C.bg);
  list.forEach((b, i) => {
    const box = rects[i],
      prefix = 'block-' + i + '-';
    const { x, y, w, h } = box;
    if (x > M + 0.01) shape(prefix + 'separator-badge', x - gap / 2, y, 0.012, h, C.border);
    if (y > frame.y + 0.01) rule(x, y - gap / 2, w, C.border);
    if (headingHeight(b))
      text(prefix + 'heading', b.title, x, y, w, 0.4, 17, { bold: true, color: ctx.accent, lines: 1 });
    const dy = headingHeight(b);
    renderBlock(ctx, b, prefix, { x, y: y + dy, w, h: h - dy });
  });
  if (s.note) text('compose-note', s.note, M, 6.12, L, 0.47, 17, { color: ctx.accent, bold: true });
}

function renderBlock(ctx, b, key, { x, y, w, h }) {
  const { C, text, shape, rule, blendHex, units, onColor, fit } = ctx;
  const { kind, rows = [], primary } = b;
  const tone = ctx.accent,
    soft = blendHex(C.bg, C.primary, 0.09);
  if (Object.hasOwn(graphicKinds, kind)) return drawGraphic(ctx, b, key, { x, y, w, h });
  const write = (id, v, ...args) => text(key + id, v, ...args);
  const n = rows.length,
    dy = h / n;
  if (kind === 'tree' || (central(b) && ctx.s.rhythm && w >= 7 && h >= n * 0.86))
    return branchGraphic(ctx, b, key, { x, y, w, h });
  if (central(b) || kind === 'handoff') return businessGraphic(ctx, b, key, { x, y, w, h });
  if (prose(kind)) {
    if (kind === 'quote') shape(key + 'quote-badge', x, y, 0.063, h, tone);
    const inset = kind === 'quote' ? 0.24 : 0;
    const size = kind === 'number' ? 76 : kind === 'quote' ? 32 : primary ? 31 : 23;
    // Keep a time, percentage or count together, even in a tall narrow column.
    const displaySize = kind === 'number' ? Math.min(size, (w * 72) / metricWidth(b.text, units)) : size;
    write('text', b.text, x + inset, y, w - inset, h, displaySize, {
      bold: kind !== 'text' || primary === true,
      color: kind === 'number' ? tone : C.text,
    });
    return;
  }
  if (kind === 'table') {
    const cols = rows[0].length;
    const needs = rows[0].map((_, j) => Math.max(4, ...rows.map((r) => units(r[j]))));
    const colW = needs.map((v) => w * (0.4 / cols + (0.6 * v) / sum(needs)));
    const fontSize = Math.min(
      19,
      ...rows.flatMap((r) => r.map((v, j) => fit(v, colW[j] - 0.2, dy - 0.07, 19, 14))),
    );
    const data = rows.map((r, i) =>
      r.map((v, j) => ({
        text: v,
        options: {
          fontFace: ctx.F.body,
          fontSize,
          bold: !i || !j,
          align: 'left',
          valign: 'middle',
          color: !i ? onColor(C.text) : !j ? tone : C.text,
          fill: { color: !i ? C.text : i % 2 ? soft : C.bg },
        },
      })),
    );
    ctx.plan.elements.push({
      type: 'table',
      data,
      options: {
        objectName: key + 'table',
        x,
        y,
        w,
        h,
        rowH: dy,
        colW,
        autoPage: false,
        border: { type: 'solid', color: C.bg, pt: 0.65 },
        margin: [0.02, 0.08, 0.02, 0.08],
      },
    });
    return;
  }
  const bars = kind === 'bars' ? quantities(rows) : null;
  rows.forEach(([a, ...rest], i) => {
    const top = y + dy * i,
      mid = top + dy / 2;
    const left = key + i + '-';
    const dot = (cx, cy, r, color) =>
      shape(left + 'dot-badge', cx - r, cy - r, r * 2, r * 2, color, 'ellipse');
    if (kind === 'path' && verticalPath(rows, w, units)) {
      const cx = x + 0.18,
        cy = top + Math.min(0.27, dy / 2);
      if (i < n - 1) shape(left + 'track-badge', cx - 0.015, cy + 0.15, 0.03, dy - 0.3, C.border);
      dot(cx, cy, 0.13, tone);
      const cap = rest[0] ? Math.min(dy * 0.45, 0.52) : dy;
      write('action-' + i, a, x + 0.52, top, w - 0.52, cap, 20, { bold: true, lines: 1 });
      if (rest[0])
        write('out-' + i, rest[0], x + 0.52, top + cap, w - 0.52, dy - cap - 0.04, 17, {
          color: C.muted,
          valign: 'top',
        });
    } else if (kind === 'path') {
      const cell = w / n,
        xx = x + i * cell,
        cx = xx + cell / 2;
      const bar = y + 0.14;
      if (i < n - 1) rule(cx + 0.105, bar - 0.014, cell - 0.21, C.border, 0.028);
      dot(cx, bar, 0.09, tone);
      const cap = rest.length ? (h - 0.38) * 0.47 : h - 0.38;
      write('action-' + i, a, xx + 0.04, y + 0.37, cell - 0.08, cap, 22, { bold: true, align: 'center' });
      write('out-' + i, rest[0], xx + 0.04, y + 0.38 + cap, cell - 0.08, h - 0.38 - cap, 17, {
        color: C.muted,
        align: 'center',
      });
    } else if (kind === 'layers') {
      const label = Math.min(w * 0.31, Math.max(1.15, ...rows.map((r) => units(r[0]) * 0.24 + 0.24)));
      const cell = (w - label) / rest.length;
      const ink = blendHex(C.text, C.primary, i / n);
      write('layer-' + i, a, x, top, label - 0.07, dy - 0.07, 18, {
        bold: true,
        color: onColor(ink),
        background: ink,
        fill: { color: ink },
        align: 'center',
      });
      rest.forEach((v, j) =>
        write('node-' + i + '-' + j, v, x + label + j * cell, top, cell - 0.05, dy - 0.07, 18, {
          bold: true,
          align: 'center',
          fill: { color: soft },
        }),
      );
    } else if (bars) {
      const label = w * 0.31,
        value = w * 0.19,
        bw = w - label - value - 0.18;
      write('label-' + i, a, x, top, label - 0.09, dy, 18, { bold: true });
      write('value-' + i, rest[0], x + w - value, top, value, dy, 26, {
        bold: true,
        color: tone,
        align: 'right',
      });
      const barH = Math.min(0.42, dy * 0.45),
        bx = x + label,
        by = mid - barH / 2;
      const cells = bars.ticks || 1;
      if (cells > 1) {
        const width = bw / cells;
        for (let j = 0; j < cells; j++)
          shape(
            left + 'tick-' + j + '-badge',
            bx + j * width,
            by,
            width * 0.7,
            barH,
            j < Math.round(bars.ratios[i] * cells) ? tone : C.border,
          );
      } else {
        const used = bw * bars.ratios[i];
        if (used) rule(bx, by, used, tone, barH);
        if (bw > used) rule(bx + used, by, bw - used, C.border, barH);
      }
    } else {
      const timed = kind === 'timeline';
      const width = timed ? Math.min(2.35, w * 0.32) : 0;
      const line = x + width + 0.12;
      if (timed) {
        write('when-' + i, a, x, top, width - 0.08, dy, 19, { bold: true, color: tone });
        if (i < n - 1) shape(left + 'link-badge', line - 0.013, mid + 0.095, 0.026, dy - 0.19, C.border);
        dot(line, mid, 0.08, tone);
      } else if (kind === 'checks') {
        const cy = rest[0] && dy >= 0.87 && w - 0.38 < 5.7 ? top + 0.02 + dy * 0.215 : mid;
        shape(left + 'check-badge', x + 0.02, cy - 0.086, 0.172, 0.172, C.bg, 'rect', tone, 1.35);
      } else {
        if (i) rule(x, top, w, C.border);
      }
      const inset = timed || kind === 'checks' ? width + 0.38 : 0;
      const primaryText = timed ? rest[0] : a;
      const detail = timed ? rest[1] : rest[0];
      const stack = detail && dy >= 0.87 && w - inset < 5.7;
      const cap = stack ? dy * 0.43 : dy - 0.045;
      const leftW =
        stack || !detail
          ? w - inset
          : Math.min(
              (w - inset) * 0.46,
              Math.max(1, ...rows.map((r) => units(r[timed ? 1 : 0]) * 0.27 + 0.21)),
            );
      write('label-' + i, primaryText, x + inset, top + 0.02, leftW, cap, 21, { bold: true });
      if (detail)
        write(
          'body-' + i,
          detail,
          x + inset + (stack ? 0 : leftW + 0.14),
          top + 0.02 + (stack ? cap : 0),
          stack ? w - inset : w - inset - leftW - 0.14,
          dy - 0.045 - (stack ? cap : 0),
          18,
          { color: C.muted },
        );
    }
  });
}
