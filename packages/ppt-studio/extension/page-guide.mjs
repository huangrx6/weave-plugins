// Editorial advice is separate from data validation and export checks.
// Only count audience-facing copy, never geometry, image briefs or notes.
import { profile, roles } from './rhythm.mjs';
const fields = new Set(
  'eyebrow meta takeaways title statement supporting subtitle quote author heading body bullets items steps step output when detail metrics label value columns points rows nodes blocks text nextSteps contact note headers categories series name values'.split(
    ' ',
  ),
);
function visible(value) {
  if (Array.isArray(value)) return value.flatMap(visible);
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([k, v]) => (fields.has(k) ? visible(v) : []));
  return typeof value === 'string' || typeof value === 'number' ? [String(value).trim()] : [];
}
const weight = (t) => Array.from(t).reduce((n, c) => n + (/\s/.test(c) ? 0 : /[ -~]/.test(c) ? 0.54 : 1), 0);
export const allowsBackdrop = (p) => ['cover', 'closing', 'statement', 'section'].includes(p);
export const allowsPhoto = (p) => ['cover', 'closing', 'statement'].includes(p);
export const allowsInset = (p) => ['compose', 'statement', 'closing', 'cover'].includes(p);

const formats = {
  cover: ['主题主视觉', '写清主题、受众和讲述范围。企业名和标志单独放，画面只表现业务主体。'],
  end: ['行动与联络', '先写要做什么，再给负责人、时间或入口。可呼应开场场景，别在结尾引入新论点。'],
  data: ['原生图表', '比较高低用条形图，连续变化用折线图。让单位、统计周期和来源留在图旁。'],
  table: ['原生表格', '逐项查数保留表头与单位。若只比较差距，改用条形图并突出差值。'],
  network: ['业务架构图', '真实依赖用有向连线，职责分层用架构图，组织归属用树图。'],
  process: ['步骤与交接', '按先后列动作和产出。跨角色传递标明交付物，有明确时间点再用时间线。'],
  decision: ['条件分支', '把每个条件和对应动作放在一起。保留例外和阈值。'],
  proof: ['原始截图', '用真实截图或原始记录，脱敏后聚焦操作区域。按钮名称、步骤和结果另排文字。'],
  object: ['局部配图', '保留关键部位的近景，旁边写辨认依据或动作。精确标识用实物原图。'],
  scene: ['场景图', '让人看清人物、动作和环境。正文交代观察依据和容易误判的例外。'],
  pause: ['一句重点', '突出问题或判断，背景只负责分隔章节。解释留到下一页或讲稿。'],
  compare: ['同口径对照', '对齐同一维度的差异，强调变化项。不要把标题和结论重复一遍。'],
  text: ['可编辑文字', '规则、术语、承诺和数字保留原文。先读结论，再看依据或例外。'],
  diagram: ['原生信息图', '让关系占主区，例外或解释放在近旁。标签和箭头保持可编辑。'],
};
export function needsOriginal(subject = '') {
  return /真实截图|系统截图|界面截图|操作截图|原始凭证|票据原件|实拍证据|screenshot/i.test(subject);
}
export function pageGuide(page, style = {}) {
  const s = page.slots || {},
    p = page.prototype;
  const { role, kinds, scene } = profile({ ...page, slots: s });
  const words = visible(s).filter(Boolean),
    all = words.join(' ');
  const cover = p === 'cover',
    end = p === 'closing',
    pause = ['section', 'statement', 'quote'].includes(p);
  const match = (...types) => types.some((t) => kinds.includes(t));
  const visuals = page.visuals || s.visuals || [];
  const original =
    needsOriginal(s.visualSubject) ||
    (Array.isArray(visuals) &&
      visuals.some((v) => v?.sourceOnly || needsOriginal(v?.subject) || needsOriginal(v?.subjectEn)));
  const source = original || /截图|凭证|票据样本|界面操作|点击.{0,8}(按钮|菜单)|实拍证据/.test(all);
  const network =
    match('layers', 'network', 'tree') ||
    s.items?.some?.((i) => i?.nodes?.length) ||
    /系统架构|调用关系|依赖关系|数据流向|服务拓扑/.test(all);
  function chooseMedium() {
    if (cover) return 'cover';
    if (end) return 'end';
    if (network) return 'network';
    if (p === 'table' || match('table')) return 'table';
    if (p === 'chart' || p === 'stats' || match('bars') || /同比|环比|变化趋势|占比|转化率/.test(all))
      return 'data';
    if (p === 'compare' || /前后对比|方案对比/.test(all)) return 'compare';
    if (match('decision') || /条件分支|根据.{1,8}判断/.test(all)) return 'decision';
    if (source) return 'proof';
    if (p === 'process' || match('timeline', 'handoff', 'path') || /交付流程|流转步骤|时间线/.test(all))
      return 'process';
    if (match('cycle', 'pyramid', 'hub', 'matrix', 'funnel')) return 'diagram';
    if (s.imageUse === 'inset' || /外观|零件|部位|手势|接头|局部|特写/.test(all)) return 'object';
    if (scene || /现场|情景|场景|动作示范|实物/.test(all)) return 'scene';
    return pause ? 'pause' : 'text';
  }
  const medium = chooseMedium();
  const [label, advice] = formats[medium];
  const issues = [];
  const main = s.statement || s.title || s.quote || '';
  const body = words.filter((v) => v !== main);
  const units = Math.ceil(words.reduce((n, w) => n + weight(w), 0));
  const compact = ['network', 'table', 'data', 'diagram', 'compare'].includes(medium);
  const budget =
    (cover || end || pause ? 68 : compact ? 215 : 144) * (scene ? (s.imageUse === 'inset' ? 0.78 : 0.62) : 1);
  const lanes = Array.isArray(s.blocks) ? s.blocks.filter(Boolean) : [];
  const laneLoad = lanes.map((b) => visible(b).reduce((n, w) => n + weight(w), 0));
  const overloaded =
    lanes.length > 1
      ? laneLoad.findIndex(
          (n, i) => n > budget * (lanes[i].primary ? 0.7 : Math.max(0.38, 1.1 / lanes.length)),
        )
      : -1;
  // A complete explanation can use the entire reading column. Its length
  // alone does not predict overflow. The final check uses rendered line boxes.
  const explanatory = p==='points' && !s.heading && !compact && s.items?.every?.(v=>v?.body);
  const heavy = !explanatory && (units > budget || body.some((w) => weight(w) > 62) || overloaded >= 0);
  if (overloaded >= 0)
    issues.push('第 ' + (overloaded + 1) + ' 个组件文字集中，试用通栏，保留原因、判断条件和例外。');
  const sparse =
    !cover &&
    !pause &&
    !end &&
    !compact &&
    !scene &&
    (!body.length || (!s.blocks?.length && body.length === 1 && weight(body[0]) < 5));
  if (heavy && !issues.length)
    issues.push(
      compact
        ? '核对数字、差异和来源能否读清。比较维度过多时分组展示。'
        : '先检查实际字号和断行。需要更多空间时先换版，独立议题可拆页。',
    );
  if (sparse) issues.push('缺少支撑内容。补充一个依据、例子或操作结果，若只需停顿可改为结论页。');
  if (!cover && !end && !pause && main && words.filter((v) => v === main).length > 1)
    issues.push('正文重复标题，建议替换成具体依据或示例。');
  if (cover) {
    if (!s.subtitle && !s.meta && !s.eyebrow) issues.push('补充受众或本次要解决的问题。');
    if (!style.brand?.name && !style.brand?.logo && !s.meta)
      issues.push('企业材料可在风格里填写已确认的组织名称或标志。');
  }
  if (
    end &&
    !s.nextSteps?.length &&
    !s.contact &&
    /^(谢谢|感谢|致谢|完毕|结束|Q\s*&\s*A|thank)/i.test(main) &&
    !s.subtitle
  )
    issues.push('收尾只有致谢。补上要做的事、决策问题或联系入口。');
  if (['data', 'table'].includes(medium) && !s.source)
    issues.push('请核实数字来源与口径，缺少依据时不要推算。');
  if (network && !match('layers', 'tree', 'network') && !s.items?.some?.((i) => i?.nodes?.length))
    issues.push('核实节点与连线后，可在组合页选用服务依赖图。');
  if (source && scene && !original && !s.image && !s.visuals?.some?.((v) => v?.image))
    issues.push('需要原始证据，请在配图中标记为仅用原图。');
  const quiet = compact || heavy || !allowsBackdrop(p);
  const background = quiet
    ? '保留干净底色，给文字和图形留出对比。'
    : scene
      ? '主图留出文字区，检查主体是否被遮挡。'
      : '可用浅渐变区分段落，品牌色用于强调。';
  return {
    role: roles[role],
    medium,
    label,
    advice,
    background,
    units,
    density: explanatory && units > budget ? '详述' : heavy ? '偏满' : sparse ? '偏空' : cover || pause || end ? '留白' : '适中',
    issues,
  };
}
export function contentSuggestions(slides, style) {
  return slides.flatMap((page, i) =>
    page.slots?.locked
      ? []
      : pageGuide(page, style).issues.map((message) => ({
          slide: i + 1,
          kind: 'content',
          panel: message.includes('原图') ? '配图' : '版式',
          message,
        })),
  );
}

// Drafts do not yet have blocks or a measured layout. Offer a medium, never
// infer missing evidence or text pressure from a short outline.
export function outlineGuide(item) {
  const { id, prototype, title, coreMessage, dataNote, visualSubject } = item;
  const { medium, label, advice } = pageGuide({
    prototype,
    slots: { title, body: coreMessage, note: dataNote, visualSubject },
  });
  return { id, medium, label, advice };
}
