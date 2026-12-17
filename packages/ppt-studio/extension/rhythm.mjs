// Role, density and shape are independent of theme or slide number.
export const rhythms = { brief: '汇报', training: '培训', story: '叙事', classic: '原版' };
export const roles = {
  open: '开场',
  question: '提问',
  explain: '讲解',
  evidence: '证据',
  practice: '练习',
  decision: '决策',
  close: '收束',
};

export function profile(page) {
  const { prototype: p, slots: s } = page;
  const list = Array.isArray(s.blocks) ? s.blocks.filter(Boolean) : [];
  const kinds = list.map((b) => b.kind);
  const scene = !!(
    s.variant !== 'plain' &&
    (page.visuals?.length || s.image || s.visuals?.length || s.visualSubject || s.imagePrompt)
  );
  const role = Object.hasOwn(roles, s.roleInDeck)
    ? s.roleInDeck
    : {
        cover: 'open',
        section: 'open',
        closing: 'close',
        quote: 'question',
        stats: 'evidence',
        chart: 'evidence',
        table: 'evidence',
        compare: 'evidence',
      }[p] ||
      (kinds.includes('quote') && kinds.includes('checks')
        ? 'practice'
        : kinds.includes('decision')
          ? 'decision'
          : kinds.some((k) => ['bars', 'table', 'number'].includes(k))
            ? 'evidence'
            : kinds.includes('quote')
              ? 'question'
              : 'explain');
  const primary = list.findIndex((b) => b.primary);
  const counts = list.map((b) => (Array.isArray(b.rows) ? b.rows.length : 1));
  const load =
    counts.reduce((a, b) => a + b, 0) ||
    s.items?.length ||
    s.rows?.length ||
    s.steps?.length ||
    s.metrics?.length ||
    1;
  const density =
    load >= 6 || ['chart', 'table'].includes(p) || kinds.includes('table')
      ? 'dense'
      : load <= 2 && !kinds.includes('layers')
        ? 'light'
        : 'normal';
  const signature = scene ? 'scene' : p === 'compose' ? kinds.join('+') : p;
  return { role, density, primary, scene, signature, kinds };
}

// Score alternative reading orders across adjacent pages. Keep comparable
// data in the same arrangement. Page order, words and explicit variants stay put.
function options(page, profile, mode) {
  const { slots: s } = page;
  const { role, scene, kinds, primary } = profile;
  if (s.locked || s.canvasEdits?.items) return [[s.flow, 0]];
  if (scene)
    return s.imageSide || ['left', 'right'].includes(s.variant)
      ? [[s.imageSide || s.variant, 0]]
      : mode === 'brief'
        ? [['right', 0]]
        : mode === 'story'
          ? [
              ['left', 0],
              ['right', 1],
            ]
          : [
              ['right', 0],
              ['left', 1],
            ];
  if (kinds.length < 2 || (s.variant && s.variant !== 'auto')) return [[undefined, 0]];
  const longCopy = s.blocks.some((b) => (b?.text?.length || 0) > 24);
  const sequence = kinds.some((k) => ['path', 'handoff', 'timeline', 'quote'].includes(k));
  const vertical = longCopy || ((role === 'practice' || sequence) && mode !== 'brief');
  const result = [
    ['columns', vertical ? 4 : 0],
    ['rows', vertical ? 0 : mode === 'brief' ? 4 : 1],
  ];
  if (primary >= 0 && !s.blocks.some((b) => b?.wide))
    result.push(['focus', role === 'question' || mode === 'story' ? -1 : 2]);
  return result;
}

export function planRhythm(slides, mode) {
  if (!Object.hasOwn(rhythms, mode)) throw Error('未知节奏');
  const profiles = slides.map(profile);
  let states = [{ cost: 0, flow: undefined, photo: undefined, prev: null }];
  slides.forEach((page, i) => {
    const info = profiles[i],
      prior = profiles[i - 1];
    const next = new Map();
    const choices = mode === 'classic' ? [[undefined, 0]] : options(page, info, mode);
    for (const [flow, cost] of choices)
      for (const prev of states) {
        const photo = info.scene ? flow : prev.photo;
        const repeat = flow && flow === prev.flow;
        const comparable = info.role === 'evidence' && prior?.signature === info.signature;
        const transition =
          info.scene && !prev.photo
            ? flow === choices[0][0]
              ? 0
              : 1
            : info.scene
              ? prev.photo === flow
                ? 3
                : 0
              : comparable
                ? repeat
                  ? 0
                  : 3
                : repeat
                  ? mode === 'story'
                    ? 4
                    : 2
                  : 0;
        const total = prev.cost + cost + transition;
        const key = flow + '-' + photo;
        if (!next.has(key) || next.get(key).cost > total) next.set(key, { flow, photo, cost: total, prev });
      }
    states = [...next.values()];
  });
  let chosen = states.sort((a, b) => a.cost - b.cost)[0];
  const output = slides.slice();
  for (let i = slides.length - 1; i >= 0; i--) {
    const page = slides[i],
      slots = { ...page.slots };
    if (!slots.locked && !slots.canvasEdits?.items) {
      delete slots.rhythm;
      delete slots.flow;
      if (mode !== 'classic') {
        slots.rhythm = mode;
        if (chosen.flow) slots.flow = chosen.flow;
      }
      output[i] = { ...page, slots };
    }
    chosen = chosen.prev;
  }
  return output;
}

// Advisory only. A visual choice never blocks a technically valid export.
export function reviewDesign(slides) {
  const profiles = slides.map(profile),
    suggestions = [];
  profiles.forEach(({ role, density, signature, scene, primary, kinds }, i) => {
    const s = slides[i].slots;
    if (s.locked) return;
    const add = (kind, message, panel = '版式') => suggestions.push({ slide: i + 1, kind, message, panel });
    if (kinds.length >= 3 && primary < 0)
      add('focus', '多个组件同等突出。选出本页最重要的图或结论。', '文字');
    if (kinds.length > 1 && s.blocks.filter((b) => b?.primary).length > 1)
      add('focus', '多个组件标为重点，建议只保留一个。', '文字');
    if (
      scene &&
      !s.image &&
      !s.visuals?.[0]?.image &&
      !s.imagePrompt &&
      !s.visualSubject &&
      (!s.visuals?.[0]?.subject || s.visuals[0].subject === s.title) &&
      !s.visuals?.[0]?.scene
    )
      add('brief', '配图还只有标题。补充可见的主体、动作和环境。', '配图');
    const series = profiles.slice(i - 2, i + 1);
    if (i >= 2 && !scene && role !== 'evidence' && series.every((p) => p.signature === signature))
      add('repeat', '连续页面结构相同。若讲解任务已变，试试换一个阅读方向。');
    else if (
      i >= 2 &&
      role !== 'evidence' &&
      density === 'dense' &&
      series.every((p) => p.density === 'dense')
    )
      add('density', '连续几页信息密集。用小标题分段，突出结论并保留必要的解释。', '文字');
  });
  return suggestions;
}
