// This is a wording review, independent of visual QA. Never reward or reject
// a slide based on word count. An exact match is not a factual endorsement.
const normalize = (v) =>
  String(v ?? '')
    .normalize('NFKC')
    .replace(/\s+/gu, '');
const phrase = (v) => normalize(v).replace(/[，。！？、,.!?;；:：]+$/gu, '');
const bodyKeys = new Set(
  'title subtitle statement supporting body quote items heading detail bullets blocks text rows nodes steps step output when metrics value label series values categories columns points nextSteps contact headers note takeaways'.split(
    ' ',
  ),
);

function strings(value) {
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, v]) => (bodyKeys.has(key) ? strings(v) : []));
  return typeof value === 'string' || typeof value === 'number' ? [String(value)] : [];
}

// Use real text runs after manual edits when the deck has been compiled.
// Match within one object, never across unrelated column or chart boundaries.
function runs(slide, plan) {
  if (!plan) return strings(slide.slots);
  return plan.elements
    .flatMap((e) => {
      if (e.type === 'text' && !/^(footer-|brand-)/.test(e.options.objectName))
        return [e.displayText ?? e.data];
      if (e.type === 'table') return e.data.flatMap((row) => row.map((cell) => cell?.text ?? cell));
      if (e.type === 'chart')
        return e.data.flatMap((col) => [col.name, ...(col.labels || []), ...(col.values || [])]);
      return [];
    })
    .filter((v) => typeof v === 'number' || typeof v === 'string')
    .map(String);
}

// Deliberately conservative. "5 天" must not be found in "15 天" or "0.5 天".
function contains(text, fragment) {
  const needle = normalize(fragment),
    hay = normalize(text);
  if (!needle) return false;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    const before = hay.slice(0, i),
      after = hay.slice(i + needle.length);
    if (/^\d/.test(needle) && /\d[.,]?$/.test(before)) continue;
    if (/\d$/.test(needle) && /^[.,]?\d/.test(after)) continue;
    if (/^[a-z]/i.test(needle) && /[a-z]/i.test(before)) continue;
    if (/[a-z]$/i.test(needle) && /^[a-z]/i.test(after)) continue;
    return true;
  }
  return false;
}

const slogan =
  /^(?:全面|持续|不断|深入|切实|进一步|积极|有效|显著|大幅)*(?:提升|加强|提高|完善|优化|强化|推进|推动|深化|促进|确保|实现|落实|夯实)(?:工作|整体|业务|团队|服务|运营|管理|执行|交付|客户|沟通|核心|协作|协同|流程|机制|体系|效率|效能|质量|体验|水平|能力|意识|责任|价值|目标|保障|力度|建设|闭环|发展|满意度|高质量|落地|创新|转型|与|和|的)+$/u;
const stub =
  /^(?:提质增效|降本增效|协同赋能|形成闭环|持续优化|高效协同|全面提升|精准发力|加强协作|做好落实|赋能业务|加强管理|优化流程|明确责任|及时处理|持续改进)$/u;
const generic = (v) => slogan.test(v) || stub.test(v);
function wording(slide) {
  const { prototype: p, slots: s = {} } = slide;
  const issues = [];
  if (['cover', 'section', 'quote', 'closing'].includes(p) || s.roleInDeck === 'question') return issues;
  const title = phrase(s.statement || s.title);
  const rows = Array.isArray(s.items) ? s.items : [];
  const narrative =
    !rows.some((r) => r?.nodes?.length) &&
    (['points', 'split', 'statement', 'process'].includes(p) ||
      (p === 'compose' &&
        Array.isArray(s.blocks) &&
        s.blocks.every((b) => ['text', 'list', 'checks'].includes(b?.kind))));
  if (!narrative) return issues;
  const { title: _, statement: __, ...body } = s;
  const parts = strings(body).map(phrase).filter(Boolean);
  const repeated = parts.find((line, i) => line.length >= 6 && parts.indexOf(line) < i);
  if (repeated)
    issues.push(
      '正文重复了「' +
        repeated.slice(0, 30) +
        (repeated.length > 30 ? '…' : '') +
        '」。合并重复表述，核对材料里还有哪些条件或结果。',
    );
  if (rows.some((r) => r?.body && phrase(r.body) === phrase(r.heading)))
    issues.push('有一项说明只重复了小标题。补充具体做法或判断依据。');
  const sentences = rows.map((r) => phrase(r?.body)).filter(Boolean);
  const distinct = (sentences.length ? sentences : parts).filter((v) => v !== title);
  if ((generic(title) || distinct.some(generic)) && distinct.every(generic)) {
    issues.push('这一页只有目标。请从材料中找出谁在什么情况下做什么，以及怎样判断做到了。');
  } else if (
    p === 'points' &&
    rows.length > 1 &&
    rows.every((r) => !r?.body) &&
    rows.every((r) => !/[0-9，。；]|如果|当.+时|不得|必须|完成后/.test(r?.heading || '')) &&
    s.roleInDeck !== 'practice'
  ) {
    issues.push('这里只列了小标题。若用于讲解，补充每项的原因、例子或验收条件。目录和自查清单可以保留。');
  }
  if (
    /(?:显著|大幅|明显|同比|环比).*(?:改善|提升|提高|下降|增加|增长|降低|减少)/.test(title) &&
    ![title, ...parts].some((v) => /[0-9]|相比|对照|原来|此前|试点前/.test(v))
  ) {
    issues.push('标题给出了变化判断。核对比较对象、统计时段和依据，材料不足时收窄结论。');
  }
  return issues;
}

// A paginated outline item may keep a fact on a continuation slide.
/**
 * @returns {Array<{slide:number,checked:number,missing:string[],issues:string[]}>}
 */
export function reviewCopy(slides, outline = [], plans) {
  const texts = new Map();
  const textAt = (i) => {
    if (!texts.has(i)) texts.set(i, runs(slides[i], plans?.[i]));
    return texts.get(i);
  };
  const byId = new Map(outline.map((item) => [item.id, item]));
  const groups = new Map();
  const roots = slides.map((s, i) => {
    const id = byId.has(s.id) ? s.id : s.id?.replace(/__part_\d+$/, '');
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(i);
    return id;
  });
  return slides.map((slide, i) => {
    const item = byId.get(roots[i]);
    const group = groups.get(roots[i]);
    const facts =
      group[0] === i && Array.isArray(item?.keyFacts)
        ? [...new Set(item.keyFacts.filter((t) => typeof t === 'string' && t.trim()))]
        : [];
    const missing = facts.filter(
      (fact) => !group.some((k) => textAt(k).some((line) => contains(line, fact))),
    );
    const issues = missing.map((fact) =>
      group.some((k) => contains(slides[k].notes, fact))
        ? '「' + fact + '」只出现在讲稿里。请把大纲要求保留的原文放回页面。'
        : '未找到大纲原文「' + fact + '」。请核对是否遗漏、改写或放到了其他页。',
    );
    issues.push(...wording(slide));
    return { slide: i + 1, checked: facts.length, missing, issues };
  });
}
