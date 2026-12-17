import { allowsBackdrop, allowsPhoto, allowsInset, needsOriginal } from './page-guide.mjs';
import { roles } from './rhythm.mjs';
import { componentErrors } from './composition.mjs';
import { diagramKind, pointLimit } from './diagrams.mjs';
// Only plain data here. This module runs in both the sandbox view and the extension.
export const DIRECTIONS = {
  enterprise: 'enterprise',
  anime: 'anime',
  sketch: 'sketch',
  business: 'report',
  minimal: 'editorial',
  'warm-editorial': 'editorial',
  'fresh-nature': 'editorial',
  'oriental-minimal': 'editorial',
  'dark-tech': 'stage',
  'bold-contrast': 'stage',
};
export const DESIGNS = {
  enterprise: {
    name: '企业蓝图',
    summary: '分层架构 · 交接流程 · 指标对照',
    photo: '浅灰白背景，企业技术手册风格，左上大面积柔光，真实材质与自然悬浮阴影，玻璃反光克制',
    en: 'Clean technical illustration, near-white background, soft upper-left light, realistic surfaces and contact shadows, controlled glass reflections.',
  },
  anime: {
    name: '晴空动漫',
    summary: '晴空场景 · 连续分镜',
    camera: '略低视角，中景，人物和动作轮廓清楚',
    cameraEn: 'Medium shot from slightly below, clear silhouettes and actions.',
    photo: '日系二维动画原画，靛蓝线稿，赛璐璐分层阴影，夏日天空漫射光，右后方暖色轮廓光，延续角色服饰和发型',
    en: '2D anime key art, indigo contours, cel shadows, diffuse summer skylight, warm rim light at rear right. Keep wardrobe and hair consistent.',
  },
  sketch: {
    name: '手绘笔记',
    summary: '彩铅速写 · 重点圈注',
    camera: '平视或微俯视，留出纸张边缘，轮廓完整',
    cameraEn: 'Slight overhead view, clear outlines, blank paper edges.',
    photo: '暖白纸上手绘，深色针管笔轮廓，彩色铅笔排线，保留纸纹和笔触，左上柔光，少量蓝色阴影',
    en: 'Ink contours and colored pencil hatching on warm ivory stock, visible grain, soft upper-left light, sparse blue pencil shadows.',
  },
  report: {
    name: '经营分析',
    summary: '结论标题 · 横向对照 · 数据来源',
    photo: '写实纪实摄影，中性白平衡，正面柔光，环境细节清晰，控制玻璃反射',
    en: 'Documentary photography, neutral white balance, soft frontal lighting, clear context, controlled reflections.',
  },
  editorial: {
    name: '品牌画册',
    summary: '不对称分栏 · 大幅摄影 · 留白',
    photo: '杂志静物摄影，左上方 45° 大窗侧逆光，右侧白板弱补光，柔和接触阴影，材质细节自然',
    en: 'Editorial photography, 45-degree window light from upper left, soft bounce fill at right, natural textures and contact shadows.',
  },
  stage: {
    name: '新品发布',
    summary: '大字聚焦 · 强对比 · 重点数字',
    photo: '商业棚拍，大面积柔光，右后方窄轮廓光，精细材质，避免过曝，背景低细节',
    en: 'Commercial studio lighting, large softbox, narrow rear rim light, detailed materials, controlled highlights, clean backdrop.',
  },
};
export function direction(style) {
  return DIRECTIONS[style?.familyId] || 'report';
}

export const canIllustrate = (s) => ['cover', 'split', 'compose', 'closing', 'statement'].includes(s.prototype);
const requested = (s) => !!(s.image || s.visuals?.length || s.visualSubject || s.imagePrompt);
export function variants(slide) {
  const s = normalizeSlide(slide).slots;
  if (slide.prototype === 'compose') return {
    auto: '按内容排版',
    ...(s.blocks?.length > 1 ? { columns: '优先分栏', rows: '优先上下' } : {}),
    ...(s.blocks?.length > 1 && s.blocks.some(b=>b?.primary) ? {focus:'主图优先'} : {}),
    ...(s.blocks?.length===1 && ['decision','tree'].includes(s.blocks[0]?.kind) ? {columns:'并列展开',rows:'沿分支阅读'} : {}),
    ...(s.blocks?.length===1 && s.blocks[0]?.kind==='network' ? {columns:'横向依赖',rows:'纵向依赖'} : {}),
    ...(s.blocks?.length===1 && !requested(s) && ['cycle','funnel','pyramid'].includes(s.blocks[0]?.kind) ? {left:'左注右图',right:'左图右注'} : {}),
    ...(requested(s) || s.variant==='plain' ? {left:'图左文右',right:'图右文左',plain:'无图排版'} : {}),
  };
  if (['closing','statement'].includes(slide.prototype) && (requested(s) || s.variant==='plain'))
    return {auto:'跟随节奏', left:'图左文右', right:'图右文左',plain:'无图排版'};
  if(diagramKind(slide.prototype,slide.slots || {})) return { auto: '按业务关系排版' };
  if (['cover','split'].includes(slide.prototype))
    return { auto: '跟随主题', left: '图左文右', right: '图右文左', square: '方形插图', plain: '无图排版' };
  if (['points', 'stats'].includes(slide.prototype))
    return { auto: '跟随主题', grid: '四宫网格', columns: '横向分栏', rows: '纵向对照', focus: '突出首项' };
  return { auto: '跟随主题', left: '左对齐', center: '居中标题' };
}
// Layout coordinates are inches, fonts are points. The design grid is 96 px/in.
export function visualPlan(slide, style, index = 0) {
  if (!canIllustrate(slide)) return [];
  const s = normalizeSlide(slide).slots,
    mode = s.variant || 'auto',
    theme = direction(style),
    family = style?.familyId || '';
  const isCover = slide.prototype === 'cover';
  if (!isCover && slide.prototype !== 'split' && !requested(s)) return [];
  const left =
    mode === 'left' ||
    (['auto','rows','columns'].includes(mode)
      ? (s.imageSide || s.flow)
        ? (s.imageSide || s.flow) === 'left'
        : (isCover && family === 'warm-editorial') || (theme === 'editorial' && slide.prototype === 'split')
      : false);
  const side = left ? '左' : '右';
  /** @type {Record<string,any>[]} */
  const visuals = Array.isArray(s.visuals) && s.visuals.length ? s.visuals : [{}];
  const inset = theme === 'report' || mode === 'square' || visuals.length > 1;
  let frameW = mode === 'square' ? 480 : inset ? 512 : theme === 'stage' ? 640 : 576;
  let frameH = mode === 'square' ? 480 : inset ? 384 : 720;
  let offset = inset ? 64 : 0;
  if (isCover && mode === 'auto' && visuals.length === 1) {
    if (family === 'warm-editorial') {
      frameW = 456;
      frameH = 540;
      offset = 72;
    } else if (family === 'oriental-minimal') {
      frameW = 420;
      frameH = 420;
      offset = 78;
    } else if (family === 'minimal') {
      frameW = 468;
      frameH = 468;
      offset = 66;
    } else if (family === 'fresh-nature') {
      frameW = 456;
      frameH = 480;
      offset = 72;
    } else if (family === 'bold-contrast') {
      frameW = 444;
      frameH = 480;
      offset = 72;
    } else if (family === 'dark-tech') {
      frameW = 432;
      frameH = 468;
      offset = 78;
    } else if (family === 'business') {
      frameW = 432;
      frameH = 468;
      offset = 78;
    }
  }
  // A portrait edge leaves a full-height column for the slide's own editable copy.
  if (visuals.length === 1 && mode !== 'square' && (['compose','closing','statement'].includes(slide.prototype) || (isCover && (s.rows?.length || s.rhythm)))) {
    frameW = 576; frameH = 720; offset = 0;
  }
  const wide = s.backdrop === 'photo' && allowsPhoto(slide.prototype) && visuals.length===1;
  const small = s.imageUse === 'inset' && allowsInset(slide.prototype) && visuals.length===1;
  if(wide) { frameW=1280; frameH=720; offset=0; }
  else if(small) { frameW=336; frameH=336; offset=60; }
  const gutter = 32,
    h = (frameH - (visuals.length - 1) * gutter) / visuals.length;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  return visuals.map((v, i) => {
    const box = {
      x: (left ? offset : 1280 - offset - frameW) / 96,
      y: ((720 - frameH) / 2 + i * (h + gutter)) / 96,
      w: frameW / 96,
      h: h / 96,
    };
    const id = v.id || 'image-' + (i + 1),
      path = v.image || (!i ? s.image : null);
    const ratio = frameW / gcd(frameW, h) + ':' + h / gcd(frameW, h);
    const pixels = frameW * 3 + ' × ' + h * 3 + ' px',
      file = 'P' + String(index + 1).padStart(2, '0') + '-' + String(i + 1).padStart(2, '0') + '.png';
    const subject = v.subject || s.visualSubject || s.title || s.statement,
      detail = [v.focus, v.scene, v.details, !i ? s.imagePrompt : ''].filter(Boolean).join('。');
    const colors = ['primary', 'secondary', 'accent'].map((k) => '#' + style.colors[k]).join(' / ');
    const focus = wide ? (left ? 23 : 77) : v.focusX ?? 50;
    const sourceOnly=!!v.sourceOnly||needsOriginal(subject)||needsOriginal(v.subjectEn);
    const prompt = [
      '为「' + (s.title || s.statement || subject) + '」制作独立配图，' + side + '侧图框，' + ratio + '，建议 ' + pixels + '。',
      '主体与环境：' + subject + '。' + detail,
      wide ? '横幅背景，主体中心横向 '+focus+'%，只占画面宽度约三分之一。'+(left?'右':'左')+'侧 55% 为低细节文字留白，不排字。' :
      small ? '局部特写，主体中心横向 '+focus+'%，单一识别点占画面 70%，轮廓清楚，背景简洁。' :
      '构图：主体中心横向 ' +
        focus +
        '%，纵向 50%，占画面约 65%，边缘保留 10% 裁切空间。靠' +
        (left ? '右' : '左') +
        '侧文字区的边缘保持干净。' +
        (frameW > h ? '横向展开环境层次。' : '竖向突出主体，顶部和底部完整。'),
      '镜头与光影：' +
        (v.camera || DESIGNS[theme].camera || '等效 50 mm，平视，焦点落在主体，背景轻微虚化') +
        '。' +
        DESIGNS[theme].photo +
        '。' +
        (v.lighting || ''),
      '色彩与连续性：参考 ' +
        colors +
        '，同组图片保持相同材质、人物和环境。只生成画面，无文字、标志、水印、边框或幻灯片排版，不虚构数据。',
    ].join('\n');
    const english = [
      'Standalone image, ' +
        ratio +
        ', ' +
        pixels +
        '. ' +
        (v.subjectEn || subject) +
        '. ' +
        (v.detailsEn || detail),
      wide ? 'Wide background. Subject centered at '+focus+'% from left in one third of the frame. Keep the '+(left?'right':'left')+' 55% clear for copy.' :
      small ? 'Close-up of a single detail at '+focus+'% across, filling 70% of a clean square frame.' :
      'Frame on the ' +
        (left ? 'left' : 'right') +
        '. Subject at ' +
        focus +
        '% across and 50% down, filling 65% of frame. Keep a 10% safe margin and the ' +
        (left ? 'right' : 'left') +
        ' edge clean.',
      (v.cameraEn ||
        v.camera ||
        DESIGNS[theme].cameraEn ||
        '50 mm lens at eye level, sharp subject, soft background.') +
        ' ' +
        DESIGNS[theme].en +
        ' ' +
        (v.lightingEn || v.lighting || ''),
      'Palette ' +
        colors +
        '. Match materials and setting throughout the series. No text, branding, watermark, borders, fabricated data or slide layout.',
    ].join('\n');
    const optional = mode === 'auto' && !path && !s.visuals?.length && !s.imagePrompt && !s.visualSubject;
    return {
      id,
      box,
      side,
      ratio,
      pixels,
      file,
      sourceOnly,
      prompt: sourceOnly ? '仅用原图。请提供经授权、已脱敏的真实素材，保留必要上下文。'+subject+'。'+detail+'。'+ratio+'，建议 '+pixels+'。' : prompt,
      english: sourceOnly ? 'Use an authorized, redacted original only. Preserve context. '+(v.subjectEn||subject)+'. '+(v.detailsEn||detail)+'. '+ratio+', '+pixels+'.' : english,
      path,
      disabled: mode === 'plain',
      optional,
      focus,
    };
  });
}
export function promptSheet(slides, style, english = false) {
  return slides
    .flatMap((s, i) =>
      visualPlan(s, style, i)
        .filter((p) => !p.disabled && !p.optional)
        .map((p) => '## ' + p.file + ' · ' + (s.slots.title || s.slots.statement) + '\n\n' + (english ? p.english : p.prompt)),
    )
    .join('\n\n');
}

// Canonicalize inexpensive model output once, without inventing copy or values.
export function normalizeSlide(input) {
  const s = { ...input.slots };
  if (input.layout?.variant) s.variant = input.layout.variant;
  if (input.layout?.imagePosition) s.imageSide = input.layout.imagePosition;
  if (input.visuals) s.visuals = input.visuals;
  for (const k of ['items', 'steps']) {
    if (Array.isArray(s[k])) s[k] = s[k].map((it) => (typeof it === 'string' ? { heading: it } : it));
  }
  if (Array.isArray(s.series))
    s.series = s.series.map((it) => (it?.data && !it.values ? { ...it, values: it.data } : it));
  return { ...input, slots: s };
}
export function contentErrors(entry, page) {
  const s = entry.slots || {},
    p = entry.prototype,
    errors = [];
  const fail = (msg) => errors.push('第 ' + page + ' 页（' + p + '）' + msg);
  const filled = (x) => (typeof x === 'string' || typeof x === 'number') && String(x).trim().length > 0;
  const list = (a) => Array.isArray(a) && a.length > 0 && a.every(filled);
  if (!['quote', 'statement'].includes(p) && !filled(s.title)) fail('缺少标题 title');
  if(p==='compose')componentErrors(s).forEach(fail);
  if(s.blocks && p!=='compose')fail('使用 blocks 时请将 prototype 改为 compose');
  if(p==='cover'&&s.rows!=null&&(!Array.isArray(s.rows)||s.rows.length>4||s.rows.some(r=>!list(r)||r.length!==2)))fail('封面 rows 最多 4 行，每行填写时间和动作两列');
  if (p === 'quote' && !filled(s.quote)) fail('缺少 quote 引文');
  if(p==='quote' && s.items?.length) {
    if(String(s.quote||'').length>40||String(s.quote||'').includes('\n'))fail('有批注的引文请控制在一行、40 字内，长引文请拆页');
    let cursor=0;
    if(!Array.isArray(s.items)||s.items.length>4)fail('原话批注请给 1–4 个 items');
    else for(const item of s.items){
      const at=String(s.quote||'').indexOf(item?.heading,cursor);
      if(!filled(item?.body)||!filled(item?.heading)||at<0){fail('批注 heading 须按顺序逐字摘录原话，body 写对应说明');break;}
      cursor=at+String(item.heading).length;
    }
  }
  if (p === 'statement' && !filled(s.statement)) fail('缺少 statement 核心结论');
  if (p === 'split' && !list(s.bullets) && !filled(s.body) && !filled(s.heading))
    fail('缺少正文 body 或 bullets');
  if (diagramKind(p,s)==='layers' && filled(s.heading)) fail('架构图的层名写在 items[].heading，请去掉分支图中心 slots.heading');
  for (const k of ['bullets', 'takeaways', 'nextSteps'])
    if (s[k] != null && (!Array.isArray(s[k]) || !s[k].every(filled))) fail(k + ' 必须是文本数组');
  for (const [kind, key, fields] of [
    ['points', 'items', ['heading']],
    ['stats', 'metrics', ['value', 'label']],
    ['process', 'steps', ['heading']],
    ['compare', 'columns', ['heading']],
  ]) {
    if (p === kind && Array.isArray(s[key]))
      s[key].forEach((it, i) => {
        if (!fields.every((k) => filled(it?.[k]))) fail(key + '[' + i + '] 需要 ' + fields.join('、'));
        if (kind === 'points' && it?.nodes != null &&
          (!Array.isArray(it.nodes) || it.nodes.length > 5 || it.nodes.some(v=>typeof v!=='string'||!v.trim())))
          fail('每层 nodes 需要 0–5 个非空文本');
        if (kind === 'compare' && !list(it?.points)) fail('每列需要 points 文本数组');
      });
  }
  if (
    p === 'table' &&
    (!list(s.headers) ||
      !Array.isArray(s.rows) ||
      !s.rows.length ||
      s.rows.some((r) => !Array.isArray(r) || r.length !== s.headers.length || !r.some(filled)))
  )
    fail('表头、数据不能为空，每行须与表头等长');
  if (p === 'chart') {
    if (
      !list(s.categories) ||
      !Array.isArray(s.series) ||
      s.series.some(
        (it) =>
          !Array.isArray(it?.values) ||
          it.values.length !== s.categories.length ||
          !it.values.every(Number.isFinite),
      )
    )
      fail('series[].values 必须为与 categories 等长的数值数组');
    if (s.chartType && !['bar', 'col', 'pie', 'line', 'doughnut'].includes(s.chartType)) fail('图表类型无效');
  }
  if (s.image != null && typeof s.image !== 'string') fail('图片必须是素材路径');
  if (Array.isArray(s.visuals) && s.visuals.some((v) => v?.image != null && typeof v.image !== 'string'))
    fail('配图必须是素材路径');
  if (
    s.visuals != null &&
    (!canIllustrate(entry) ||
      !Array.isArray(s.visuals) ||
      s.visuals.length > 2 ||
      s.visuals.some(
        (v) =>
          !v ||
          typeof v !== 'object' ||
          (v.focusX != null && (!Number.isFinite(v.focusX) || v.focusX < 0 || v.focusX > 100)),
      ))
  )
    fail('封面、图文、组合、结论和结尾页可用配图，单页支持上下两个图框，焦点须在 0–100 之间');
  if(s.backdrop!=null && (!['auto','solid','gradient','photo'].includes(s.backdrop) ||
    (s.backdrop!=='auto'&&!allowsBackdrop(entry.prototype)))) fail('封面、章节、结论和结尾页支持纯色或渐变背景');
  if(s.backdrop==='photo' && (!allowsPhoto(entry.prototype)||s.visuals?.length>1||s.visuals?.[0]?.sourceOnly||needsOriginal(s.visuals?.[0]?.subject||s.visualSubject||s.title)||needsOriginal(s.visuals?.[0]?.subjectEn)||s.imageUse==='inset'||!requested(s))) fail('背景图需要封面、结论或结尾页的一张场景图，请填写主体，原始证据请独立放置');
  if(s.imageUse!=null && !(s.imageUse==='auto'||(s.imageUse==='inset' && allowsInset(entry.prototype) && !(s.visuals?.length>1)))) fail('局部小图适用于单图组合、封面、结论和结尾页');
  if(Array.isArray(s.visuals)&&s.visuals.some(v=>v?.sourceOnly!=null&&typeof v.sourceOnly!=='boolean'))fail('sourceOnly 需要布尔值');
  if (s.roleInDeck && !Object.hasOwn(roles,s.roleInDeck)) fail('页面任务可选 ' + Object.keys(roles).join('、'));
  if (s.rhythm && !['brief','training','story'].includes(s.rhythm)) fail('节奏可选 brief、training、story');
  if (s.variant && !Object.hasOwn(variants(entry), s.variant))
    fail('可选版式 ' + Object.keys(variants(entry)).join('、'));
  if (
    Object.entries(s).some(
      ([k, v]) =>
        !['imagePrompt', 'visualNote', 'visuals'].includes(k) &&
        typeof v === 'string' &&
        /^(图示区域|待补充|演示文稿主标题|占位文字|TODO|TBD)$/i.test(v.trim()),
    )
  )
    fail('含未替换的占位文字');
  return errors;
}

// Split long lists at item boundaries before validation, never truncate the tail.
const limits = {
  points: ['items', 4],
  stats: ['metrics', 4],
  table: ['rows', 8],
  process: ['steps', 6],
  split: ['bullets', 6],
};
export function paginate(entry) {
  if (!Object.hasOwn(limits, entry.prototype)) return [entry];
  const [field, max] = limits[entry.prototype];
  const limit = entry.prototype === 'points' ? pointLimit(entry.slots) : max;
  const items = entry.slots[field];
  if (!Array.isArray(items) || items.length <= limit) return [entry];
  return Array.from({ length: Math.ceil(items.length / limit) }, (_, i) => ({
    ...entry,
    id: i ? entry.id.slice(0, 52) + '__part_' + i : entry.id,
    slots: {
      ...entry.slots,
      title: i ? entry.slots.title + '（续 ' + (i + 1) + '）' : entry.slots.title,
      [field]: items.slice(i * limit, (i + 1) * limit),
    },
  }));
}

// Continuation pages keep their source id as a prefix. They must not count
// towards unfinished outline items, even if there are enough physical pages.
export function remainingPages({ slides, outline }) {
  const ids = new Set(slides.map((s) => s.id));
  const originals = slides.filter(
    (s) => !ids.has(s.id.replace(/__part_\d+$/, '')) || !/__part_\d+$/.test(s.id),
  );
  return Math.max(0, outline.length - originals.length);
}

// Budget the visible speaking notes, not a second, potentially stale copy of the time.
export function trainingTiming({ slides = [], outline = [], brief = {} }) {
  const target = String(brief?.durationOrPages || '').match(/(?:^|[^\d.~-])(\d+(?:\.\d+)?)\s*(?:分钟|min\b)/i);
  const seconds = slides.map(({ notes }) => {
    const m = String(notes || '').match(/^\s*用时[：:\s]*(\d+)\s*秒/);
    return m && +m[1] > 0 ? +m[1] : null;
  });
  if (!target && !seconds.some(Boolean)) return undefined;
  const targetSeconds = target ? Math.round(Number(target[1]) * 60) : null;
  const totalSeconds = seconds.reduce((sum, s) => sum + (s || 0), 0);
  const missingPages = seconds.flatMap((v, i) => v ? [] : [i + 1]);
  const complete = slides.length >= outline.length && missingPages.length === 0;
  return { targetSeconds, totalSeconds, missingPages, complete,
    differenceSeconds: complete && targetSeconds !== null ? totalSeconds - targetSeconds : null };
}
