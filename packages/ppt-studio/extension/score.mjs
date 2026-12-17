// This is an explainable comparison of feasible plans for the same content.
// Scores are not user approval or an aesthetic judgement. Never waive export QA.
import { profile } from './rhythm.mjs';
const limit = (value, max) => Math.max(0, Math.min(max, Math.round(value)));
function words(value) {
  return [...String(value)].reduce(
    (n, ch) => n + (/[^\x00-\xff]/.test(ch) ? 1 : /\s/.test(ch) ? 0.3 : 0.6),
    0,
  );
}
function contrast(a, b) {
  function lum(hex) {
    const n = parseInt(hex, 16);
    return [16, 8, 0].reduce((sum, shift, k) => {
      const v = ((n >> shift) & 255) / 255;
      return sum + [0.2126, 0.7152, 0.0722][k] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function scorePlan(page, plan, variant = 'auto') {
  const { primary, density, role, scene } = profile(page);
  const { width, height, elements, regions = [] } = plan;
  const reasons = [],
    faults = [];
  if (plan.layoutError) faults.push(plan.layoutError);
  const boxes = [],
    ink = regions.map(() => 0);
  let fontDebt = 0,
    bodyCount = 0,
    weighted = 0,
    centerX = 0,
    centerY = 0;
  let copy = 0,
    breaks = 0,
    badContrast = 0,
    small = 0,
    unused = 0;
  for (const { type, options: o, data, displayText } of elements) {
    if (
      ![o.x, o.y, o.w, o.h].every(Number.isFinite) ||
      o.x < -0.01 ||
      o.y < -0.01 ||
      o.w < 0 ||
      o.h < 0 ||
      o.x + o.w > width + 0.01 ||
      o.y + o.h > height + 0.01
    )
      faults.push('元素越界 ' + o.objectName);
    if (type === 'shape') continue;
    if (type !== 'text') {
      boxes.push(o);
      continue;
    }
    const name = o.objectName;
    if (name.startsWith('footer-')) continue;
    const size = o.fontSize;
    const lines = String(displayText || data).split('\n');
    const lineCount = lines.reduce(
      (n, line) => n + Math.max(1, Math.ceil((words(line) * size) / (72 * o.w + 0.01) - 0.02)),
      0,
    );
    const used = (lineCount * size * 1.21) / 72;
    if (lines.length > 1 && words(lines.at(-1)) < 1.8) breaks++;
    if (used > o.h + 0.06) breaks++;
    const idx = Number(name.match(/^block-(\d+)-/)?.[1]);
    if (Number.isInteger(idx) && regions[idx])
      ink[idx] += Math.min(o.h, used) * Math.min(o.w, (words(data) * size) / 72);
    if (o.fill?.color && o.color && contrast(o.fill.color, o.color) < (size >= 18 ? 3 : 4.5)) badContrast++;
    if (Number.isInteger(idx) && !/index|order|heading/.test(name)) {
      fontDebt += Math.max(0, 21 - size);
      const weight = Math.min(o.w, (words(data) * size) / 72) * Math.min(o.h, used);
      weighted += weight;
      centerX += (o.x + o.w / 2) * weight;
      centerY += (o.y + o.h / 2) * weight;
      bodyCount++;
    }
    if (size < 16 && !/index|order|badge|page|source|eyebrow/.test(name)) small++;
    copy++;
    if (name.endsWith('-text') && o.h > 1.5) unused += Math.max(0, o.h - used - 1.1);
    boxes.push(o);
  }
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (w > 0.04 && h > 0.04) faults.push('内容框相交 ' + a.objectName + ' / ' + b.objectName);
    }
  const typePenalty = Math.min(10, (1.5 * fontDebt) / Math.max(1, bodyCount));
  const readable = limit(
    35 - typePenalty - 6 * breaks - 7 * badContrast - (15 * small) / Math.max(1, copy),
    35,
  );
  if (breaks) reasons.push('存在短尾行或行高压力');
  if (badContrast) reasons.push('填色标签对比不足');
  if (small || typePenalty >= 4) reasons.push('有偏小的正文');
  const areas = regions.map((r) => r.w * r.h);
  const fraction = areas[primary] / (areas.reduce((n, a) => n + a, 0) || 1);
  const focusGap =
    areas.length > 1 && Number.isFinite(fraction)
      ? Math.max(0, Math.min(0.62, 1 / areas.length + 0.12) - fraction)
      : 0;
  const focus = limit(
    25 - focusGap * 44 - (page.slots.blocks?.filter((b) => b.primary).length > 1 ? 8 : 0),
    25,
  );
  if (focus < 22) reasons.push('重点组件可获得更多空间');
  const loads = areas.map((area, i) => ink[i] / area);
  const imbalance = loads.length > 1 ? Math.max(0, Math.max(...loads) - Math.min(...loads) - 0.18) : 0;
  const whitespace = ['open', 'close', 'question'].includes(role)
    ? 0
    : Math.min(12, unused * (density === 'dense' ? 4 : 2));
  const offCenter =
    weighted && !scene
      ? Math.max(0, Math.abs(centerX / weighted / width - 0.5) - 0.085) +
        Math.max(0, Math.abs(centerY / weighted / height - 0.56) - 0.075)
      : 0;
  const routing = page.slots.blocks?.find((b) => b.kind === 'network')?.geometry?.[plan.networkDirection];
  const bends = routing
    ? routing.edges.reduce((sum, pts) => sum + Math.max(0, pts.length - 2), 0) / routing.edges.length
    : 0;
  const nodeStrain = routing
    ? Math.max(0, Math.abs(Math.log(routing.w / routing.h / (plan.width / 5))) - 0.5)
    : 0;
  const travel =
    1.45 * nodeStrain + bends + (routing ? Math.max(0, Math.log(routing.w / routing.h / 4)) * 2 : 0);
  const space = limit(
    25 - imbalance * 30 - whitespace - Math.min(6, offCenter * 34) - Math.min(6, travel * 1.8),
    25,
  );
  if (travel > 1) reasons.push('部分依赖路径绕行，可比较另一方向');
  if (space < 22 && !routing) reasons.push('正文区有可重新分配的留白');
  const flow = page.slots.flow;
  const mismatch = flow && variant !== 'auto' && flow !== variant;
  const omitted =
    scene &&
    plan.frames?.some((f) => f.path) &&
    !plan.background?.photo?.path &&
    !elements.some((e) => e.options.objectName.startsWith('photo-'));
  if (omitted && variant !== 'plain') faults.push('已导入配图未显示');
  const rhythm = 15 - (mismatch ? 4 : 0);
  if (mismatch) reasons.push('与整稿推荐的阅读方向不同');
  const components = { readable, focus, space, rhythm };
  return {
    score: faults.length ? 0 : readable + focus + space + rhythm,
    components,
    reasons: [...new Set([...faults, ...reasons])],
    eligible: !faults.length,
    variant,
  };
}
