import { contentErrors, normalizeSlide } from './design.mjs';
/**
 * Official PPT Studio presets, 12-prototype contracts,
 * strict style.json / content.json validators, and curated sample deck.
 */

export const DECK_STAGES = Object.freeze(['clarify', 'outline', 'style', 'trial', 'full', 'ready']);

export const PROTOTYPE_LIST = Object.freeze([
  'cover',
  'section',
  'statement',
  'points',
  'split',
  'stats',
  'chart',
  'compare',
  'process',
  'table',
  'quote',
  'closing',
]);

export const PROTOTYPE_META = Object.freeze({
  cover: {
    id: 'cover',
    label: '封面',
    short: '封面',
    description: '主标题、副标题、眉标与元信息，右侧配主视觉图或几何母题',
    defaultSlots: {
      eyebrow: 'FY2026 专题汇报',
      title: '季度经营回顾',
      subtitle: '业务表现与下季度计划',
      meta: '汇报团队 · 20 分钟',
    },
  },
  section: {
    id: 'section',
    label: '章节过渡',
    short: '章节',
    description: '主色深底章节编号 + 章节标题与导语',
    defaultSlots: {
      number: '01',
      title: '第一部分：现状与核心问题',
      subtitle: '先对齐关键指标，再拆解结构性机会',
    },
  },
  statement: {
    id: 'statement',
    label: '大字结论',
    short: '结论',
    description: '单页一句醒目结论与支撑论据',
    defaultSlots: {
      title: '核心判断',
      statement: '增长放缓不是流量见顶，而是转化结构错配。',
      supporting: '过去三个季度自然流量维持 +14%，但中段激活漏斗流失扩大了 9 个百分点。',
      source: '季度经营分析',
    },
  },
  points: {
    id: 'points',
    label: '要点卡片',
    short: '要点',
    description: '3–4 张等宽要点卡片（最多 4 项），配圆形图标母题',
    maxItems: 4,
    defaultSlots: {
      title: '三项最关键的突破动作',
      source: '项目复盘纪要',
      items: [
        {
          icon: 'fa/FaChartLine',
          heading: '聚焦高转化路径',
          body: '将 70% 投放预算收敛至 ROI 最高的两条自然增长渠道。',
        },
        {
          icon: 'fa/FaUsers',
          heading: '重塑首日引导',
          body: '将新客首次核心动作完成时间从 8 分钟缩短至 90 秒。',
        },
        {
          icon: 'fa/FaFlag',
          heading: '建立周度复盘',
          body: '以留存与净收入为主指标，替代单一获客数量考核。',
        },
      ],
    },
  },
  split: {
    id: 'split',
    label: '图文分栏',
    short: '分栏',
    description: '左文右图或左图右文（6+6 列），最多 6 条要点',
    maxBullets: 6,
    defaultSlots: {
      title: '架构升级后的核心变化',
      imageSide: 'right',
      heading: '端到端延迟下降 62%',
      bullets: [
        '热点元数据全面下沉至边缘缓存层',
        '同步阻塞调用改为异步事件编排',
        '峰值并发下的尾延迟 P99 稳定在 120ms 内',
      ],
      icon: 'fa/FaLayerGroup',
      visualNote: '可在此上传系统架构图或界面截图',
      source: '压测基线报告',
    },
  },
  stats: {
    id: 'stats',
    label: '大数字指标',
    short: '指标',
    description: '2–4 个核心指标卡（最多 4 项）',
    maxMetrics: 4,
    defaultSlots: {
      title: '关键业务指标达成情况',
      source: '财务与运营看板',
      metrics: [
        {
          icon: 'fa/FaRocket',
          value: '+24.6%',
          label: '年度营收同比',
          detail: '超额完成年度目标 4.6 个百分点',
        },
        { icon: 'fa/FaUsers', value: '86.2%', label: '核心客户留存', detail: '续约周期缩短 12 天' },
        { icon: 'fa/FaCheckCircle', value: '99.95%', label: '服务可用性', detail: '全年零 P0 级线上事故' },
      ],
    },
  },
  chart: {
    id: 'chart',
    label: '图表洞察',
    short: '图表',
    description: '原生柱图/条形图/折线图/饼图/环形图 + 右侧关键洞察',
    defaultSlots: {
      title: '各季度收入结构趋势（亿元）',
      chartType: 'col',
      stacked: false,
      categories: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [
        { name: '订阅收入', values: [3.2, 3.8, 4.5, 5.4] },
        { name: '专业服务', values: [1.4, 1.5, 1.6, 1.9] },
      ],
      takeawayTitle: '关键洞察',
      takeaways: [
        '订阅收入全年复合增长 68%，占比提升至 74%',
        'Q4 企业级大单集中交付带动季度新高',
        '专业服务维持稳步增长并有效撬动续费',
      ],
      source: 'FY2026 经营快报',
    },
  },
  compare: {
    id: 'compare',
    label: '多列对比',
    short: '对比',
    description: '2–3 列方案/现状对比，支持单列高亮推荐',
    minColumns: 2,
    maxColumns: 3,
    defaultSlots: {
      title: '两种推进方案对比评估',
      source: '技术评审委员会',
      columns: [
        {
          tag: '现有方案',
          heading: '渐进式局部优化',
          highlight: false,
          points: ['改造范围小、上线周期 2 周', '无法解决跨库事务瓶颈', '长期维护成本持续上升'],
        },
        {
          tag: '推荐方案',
          heading: '统一核心服务重构',
          highlight: true,
          points: ['一次性收敛 4 套冗余状态机', '研发交付效率提升 2 倍', '支持未来 3 年多租户扩展'],
        },
      ],
    },
  },
  process: {
    id: 'process',
    label: '流程时间线',
    short: '流程',
    description: '3–6 步横向阶段流程（最多 6 步）',
    maxSteps: 6,
    defaultSlots: {
      title: '下季度四阶段落地路线图',
      source: '项目排期表',
      steps: [
        { step: '01', icon: 'fa/FaCompass', heading: '需求锁定', detail: '完成核心指标口径与边界评审' },
        {
          step: '02',
          icon: 'fa/FaDraftingCompass',
          heading: '方案验证',
          detail: '选取 2 个标杆业务灰度试跑',
        },
        { step: '03', icon: 'fa/FaCogs', heading: '全量上线', detail: '自动化迁移存量数据与监控告警' },
        { step: '04', icon: 'fa/FaTrophy', heading: '复盘固化', detail: '沉淀标准手册并交付业务团队' },
      ],
    },
  },
  table: {
    id: 'table',
    label: '数据表格',
    short: '表格',
    description: '结构化数据表（超过 8 行必须拆页）',
    maxRows: 8,
    defaultSlots: {
      title: '各业务线关键里程碑核对',
      headers: ['业务线', '负责人', '当前进度', '目标节点', '风险状态'],
      rows: [
        ['核心交易', '研发一组', '85%', 'Q1 末', '低'],
        ['数据平台', '架构团队', '70%', 'Q2 中', '中（依赖上游）'],
        ['增长中台', '产品二组', '92%', '本月内', '低'],
        ['安全合规', '安全组', '100%', '已完成', '无'],
      ],
      note: '注：进度口径以灰度环境验收通过为准。',
      source: 'PMO 周报',
    },
  },
  quote: {
    id: 'quote',
    label: '引言页',
    short: '引言',
    description: '居中大字引言与出处署名',
    defaultSlots: {
      quote: '优秀的架构不是增加更多概念，而是让正确的事自然发生。',
      author: '技术委员会',
      role: '年度工程原则',
    },
  },
  closing: {
    id: 'closing',
    label: '结尾行动',
    short: '结尾',
    description: '主色底谢幕标题 + 右侧下一步行动清单',
    defaultSlots: {
      title: '谢谢聆听，欢迎交流',
      subtitle: '期待在本次评审后即刻启动第一阶段灰度落地',
      contact: '演示团队 · 内部评审版',
      nextSteps: [
        '本周五前确认最终优先级与资源配比',
        '下周一启动核心模块技术评审',
        '两周后交付首轮灰度数据复盘',
      ],
    },
  },
});

export const ICON_CATALOG = Object.freeze([
  { id: 'fa/FaChartLine', label: '趋势增长', group: '数据' },
  { id: 'fa/FaChartBar', label: '柱状分析', group: '数据' },
  { id: 'fa/FaChartPie', label: '占比结构', group: '数据' },
  { id: 'fa/FaDatabase', label: '数据存储', group: '技术' },
  { id: 'fa/FaRocket', label: '高速增长', group: '业务' },
  { id: 'fa/FaUsers', label: '用户团队', group: '业务' },
  { id: 'fa/FaFlag', label: '关键里程碑', group: '管理' },
  { id: 'fa/FaBullseye', label: '精准目标', group: '管理' },
  { id: 'fa/FaCheckCircle', label: '达标完成', group: '状态' },
  { id: 'fa/FaShieldAlt', label: '安全风控', group: '技术' },
  { id: 'fa/FaCogs', label: '引擎流程', group: '技术' },
  { id: 'fa/FaLayerGroup', label: '分层架构', group: '技术' },
  { id: 'fa/FaBolt', label: '高效响应', group: '性能' },
  { id: 'fa/FaClock', label: '周期时效', group: '管理' },
  { id: 'fa/FaLightbulb', label: '洞察创意', group: '策略' },
  { id: 'fa/FaCompass', label: '方向规划', group: '策略' },
  { id: 'fa/FaGlobe', label: '全局生态', group: '业务' },
  { id: 'fa/FaTrophy', label: '核心成果', group: '业务' },
  { id: 'fa/FaCode', label: '研发交付', group: '技术' },
  { id: 'fa/FaStar', label: '核心亮点', group: '状态' },
  { id: 'fa/FaCoins', label: '成本营收', group: '数据' },
  { id: 'fa/FaDraftingCompass', label: '方案设计', group: '策略' },
  { id: 'fa/FaHandshake', label: '协同合作', group: '业务' },
  { id: 'fa/FaExclamationTriangle', label: '风险预警', group: '状态' },
]);

/**
 * 7 official style families from references/styles-and-fonts.md,
 * each with 3 compliant 6-digit hex palettes (no gradients, no '#').
 */
export const STYLE_FAMILIES = Object.freeze([
  {
    id: 'business',
    name: '墨水经典',
    tagline: '电子杂志 × 电子墨水，克制稳重',
    audience: '商业发布、方案评审、年度汇报、通用默认',
    motif: '黑墨暗底封面 + 暖米纸正文 + 杂志眉脚与细线层级',
    palettes: [
      {
        id: 'business-navy',
        label: '墨黑 · 暖米纸',
        colors: {
          bg: 'F1EFEA',
          surface: 'E8E4DC',
          border: 'D3CEC4',
          text: '1A1A1C',
          muted: '5F5D58',
          primary: '0A0A0B',
          secondary: '3A3936',
          accent: '111111',
        },
      },
      {
        id: 'business-slate',
        label: '靛青 · 瓷白',
        colors: {
          bg: 'F1F3F5',
          surface: 'E6EBF0',
          border: 'CCD5DF',
          text: '13243B',
          muted: '4F627A',
          primary: '0A1F3D',
          secondary: '315D93',
          accent: '315D93',
        },
      },
      {
        id: 'business-burgundy',
        label: '石墨 · 琥珀',
        colors: {
          bg: 'F6F4F0',
          surface: 'EDEAE3',
          border: 'D8D3C8',
          text: '1C1917',
          muted: '5E5852',
          primary: '1C1917',
          secondary: '57534E',
          accent: '9A5B25',
        },
      },
    ],
  },
  {
    id: 'minimal',
    name: '瑞士克莱因',
    tagline: '高级暖白灰阶 + 单一克莱因蓝锚点',
    audience: '商业发布、AI 产品、方法论、设计评审',
    motif: '超大极细无衬线标题 + 1px 瑞士细线网格 + 克莱因蓝锚点',
    palettes: [
      {
        id: 'minimal-ink',
        label: '克莱因蓝 IKB',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: '002FA7',
        },
      },
      {
        id: 'minimal-teal',
        label: '冷灰 · 极简墨',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: '115E59',
        },
      },
      {
        id: 'minimal-coral',
        label: '安全橙 · Swiss',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: 'FF6B35',
        },
      },
    ],
  },
  {
    id: 'dark-tech',
    name: '靛蓝瓷',
    tagline: '深靛蓝/墨黑暗底，衬线高阶刊物感',
    audience: '技术发布、AI 架构、研究报告、深度分享',
    motif: '深靛蓝暗夜画布 + 瓷白衬线大字 + 极微弱半透细线卡',
    palettes: [
      {
        id: 'dark-cyan',
        label: '深靛瓷 · 瓷白',
        colors: {
          bg: '0A1F3D',
          surface: '112A4E',
          border: '24436E',
          text: 'E6ECF2',
          muted: '98AECB',
          primary: 'F1F3F5',
          secondary: 'B9CDE4',
          accent: '6BA3E5',
        },
      },
      {
        id: 'dark-indigo',
        label: '墨水暗夜 · 暖白',
        colors: {
          bg: '0A0A0B',
          surface: '151517',
          border: '2A2A2E',
          text: 'E8E5DF',
          muted: '9D9A93',
          primary: 'F1EFEA',
          secondary: 'C8C4BC',
          accent: 'D4B483',
        },
      },
      {
        id: 'dark-emerald',
        label: '森林暗墨 · 象牙',
        colors: {
          bg: '1A2E1F',
          surface: '223B28',
          border: '35563D',
          text: 'ECE7DC',
          muted: 'A3B8A7',
          primary: 'F5F1E8',
          secondary: 'C9D6CA',
          accent: '86C4A1',
        },
      },
    ],
  },
  {
    id: 'fresh-nature',
    name: '森林墨',
    tagline: '象牙纸底 × 深森林绿，沉静有呼吸感',
    audience: '生态、品牌叙事、文化观察、产品增长',
    motif: '森林绿深墨大字 + 暖象牙画布 + 柔和圆角卡片',
    palettes: [
      {
        id: 'nature-sage',
        label: '森林墨 · 象牙',
        colors: {
          bg: 'F5F1E8',
          surface: 'EAE4D7',
          border: 'D5CEBE',
          text: '1A2E1F',
          muted: '4F6354',
          primary: '1A2E1F',
          secondary: '2E6B4F',
          accent: '2E6B4F',
        },
      },
      {
        id: 'nature-mint',
        label: '青苔 · 暖白',
        colors: {
          bg: 'F4F6F3',
          surface: 'E7ECE6',
          border: 'CFD9CE',
          text: '1B2A22',
          muted: '53685D',
          primary: '1D4D3B',
          secondary: '34745B',
          accent: '2F7D61',
        },
      },
      {
        id: 'nature-olive',
        label: '橄榄 · 暖石',
        colors: {
          bg: 'F4F3EC',
          surface: 'E9E7DC',
          border: 'D5D2C3',
          text: '24291D',
          muted: '5B634E',
          primary: '324A1E',
          secondary: '547332',
          accent: '7A5C28',
        },
      },
    ],
  },
  {
    id: 'warm-editorial',
    name: '牛皮纸',
    tagline: '怀旧纸感与衬线排印，人文杂志美学',
    audience: '品牌故事、案例复盘、人文阅读、创意提案',
    motif: '温润牛皮纸底 + 竖细线双栏排印 + 经典衬线大标题',
    palettes: [
      {
        id: 'warm-terracotta',
        label: '牛皮纸 · 棕墨',
        colors: {
          bg: 'EEDFC7',
          surface: 'E5D3B6',
          border: 'CEBA9A',
          text: '2A1E13',
          muted: '634E39',
          primary: '2A1E13',
          secondary: '5C432C',
          accent: '804212',
        },
      },
      {
        id: 'warm-espresso',
        label: '暖麻纸 · 浓缩咖',
        colors: {
          bg: 'F5EFE4',
          surface: 'EBE2D3',
          border: 'D6C9B4',
          text: '261D15',
          muted: '665645',
          primary: '3B2A1C',
          secondary: '6B513A',
          accent: '9A4A1C',
        },
      },
      {
        id: 'warm-plum',
        label: '藕灰 · 梅子墨',
        colors: {
          bg: 'F4EFEF',
          surface: 'EAE2E3',
          border: 'D6C8CA',
          text: '261E21',
          muted: '66575D',
          primary: '4A1D32',
          secondary: '753954',
          accent: '8C3B4E',
        },
      },
    ],
  },
  {
    id: 'bold-contrast',
    name: '瑞士安全橙',
    tagline: '极简暖白底 + 单一高饱和高亮锚点',
    audience: '工业发布、路演开场、强视觉焦点、数据陈述',
    motif: '满版锚点色封面 + 直角 1px 瑞士齐平格 + 单格高亮焦点',
    palettes: [
      {
        id: 'bold-cobalt',
        label: '安全橙 · Safety',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: 'FF6B35',
        },
      },
      {
        id: 'bold-crimson',
        label: '克莱因蓝 · IKB',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: '002FA7',
        },
      },
      {
        id: 'bold-violet',
        label: '柠檬黄 · Lemon',
        colors: {
          bg: 'FAFAF8',
          surface: 'F0F0EE',
          border: 'D4D4D2',
          text: '0A0A0A',
          muted: '636360',
          primary: '0A0A0A',
          secondary: '40403E',
          accent: 'FFD500',
        },
      },
    ],
  },
  {
    id: 'oriental-minimal',
    name: '沙丘留白',
    tagline: '画廊级沙色留白与东方印记，沉静克制',
    audience: '设计提案、艺术文化、高端品牌、画廊手册',
    motif: '沙丘暖纸 + 衬线大字 + 极细留白目录与朱砂点睛',
    palettes: [
      {
        id: 'oriental-ink',
        label: '沙丘 · 炭墨',
        colors: {
          bg: 'F0E6D2',
          surface: 'E6D9C0',
          border: 'D0C1A5',
          text: '1F1A14',
          muted: '5E5346',
          primary: '1F1A14',
          secondary: '524739',
          accent: '705833',
        },
      },
      {
        id: 'oriental-indigo',
        label: '宣纸 · 朱砂印',
        colors: {
          bg: 'F6F4EE',
          surface: 'ECE8DF',
          border: 'D7D2C5',
          text: '1D1F1D',
          muted: '5D605C',
          primary: '1D1F1D',
          secondary: '494E4A',
          accent: 'A62C22',
        },
      },
      {
        id: 'oriental-jade',
        label: '月白 · 黛青',
        colors: {
          bg: 'F4F6F4',
          surface: 'E8EDE9',
          border: 'CFD8D2',
          text: '1A2621',
          muted: '52635B',
          primary: '1D3B32',
          secondary: '41665A',
          accent: '8E2A25',
        },
      },
    ],
  },
]);

export function sanitizeHex6(raw, fallback = '1F2937') {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return fallback;
  }
  return cleaned.toUpperCase();
}

const SERIF_FAMILIES = new Set(['business', 'dark-tech', 'warm-editorial', 'oriental-minimal', 'fresh-nature']);

/** @param {string|null} [paletteId] */
export function buildDefaultStyle(recommendedFont = 'PingFang SC', familyId = 'business', paletteId = null) {
  const family = STYLE_FAMILIES.find((item) => item.id === familyId) || STYLE_FAMILIES[0];
  const palette = (paletteId && family.palettes.find((item) => item.id === paletteId)) || family.palettes[0];
  const titleFont = SERIF_FAMILIES.has(family.id)
    ? `'Songti SC', 'Noto Serif CJK SC', 'STSong', Georgia, serif`
    : `'Helvetica Neue', '${recommendedFont}', 'Inter', sans-serif`;
  return normalizeStyle(
    {
      name: `${family.name} · ${palette.label}`,
      familyId: family.id,
      paletteId: palette.id,
      colors: { ...palette.colors },
      motif: family.motif,
      fonts: {
        title: titleFont,
        body: recommendedFont,
        zh: recommendedFont,
        latin: SERIF_FAMILIES.has(family.id) ? 'Georgia' : 'Helvetica Neue',
      },
    },
    recommendedFont,
  );
}

export function normalizeStyle(raw = {}, recommendedFont = 'PingFang SC') {
  const baseFont =
    String(raw?.fonts?.title || raw?.fonts?.zh || recommendedFont || 'PingFang SC').trim() || 'PingFang SC';
  const bodyFont = String(raw?.fonts?.body || raw?.fonts?.zh || baseFont).trim() || baseFont;
  const latinFont = String(raw?.fonts?.latin || 'Calibri').trim() || 'Calibri';
  const family = STYLE_FAMILIES.find((f) => f.id === raw?.familyId);
  const palette = family?.palettes.find((p) => p.id === raw?.paletteId) || family?.palettes[0];
  const colorsIn = { ...palette?.colors, ...raw?.colors };
  const gridIn = raw?.grid || {};
  const rulesIn = raw?.rules || {};

  return {
    name: String(raw?.name || family?.name || '商务稳重 · 默认方案')
      .trim()
      .slice(0, 80),
    familyId: typeof raw?.familyId === 'string' ? raw.familyId : undefined,
    paletteId: typeof raw?.paletteId === 'string' ? raw.paletteId : undefined,
    size: {
      layout: 'LAYOUT_WIDE',
      width: 13.333,
      height: 7.5,
    },
    grid: {
      columns: 12,
      marginX: Number.isFinite(gridIn.marginX) ? Math.max(0.5, Number(gridIn.marginX)) : 0.6,
      marginTop: Number.isFinite(gridIn.marginTop) ? Math.max(0.5, Number(gridIn.marginTop)) : 0.5,
      gutter: Number.isFinite(gridIn.gutter) ? Math.max(0.3, Number(gridIn.gutter)) : 0.3,
      header: {
        y: Number.isFinite(gridIn.header?.y) ? Number(gridIn.header.y) : 0.5,
        h: Number.isFinite(gridIn.header?.h) ? Number(gridIn.header.h) : 1.0,
      },
      body: {
        y: Number.isFinite(gridIn.body?.y) ? Number(gridIn.body.y) : 1.8,
        h: Number.isFinite(gridIn.body?.h) ? Number(gridIn.body.h) : 4.8,
      },
      footer: {
        y: Number.isFinite(gridIn.footer?.y) ? Number(gridIn.footer.y) : 6.8,
        h: Number.isFinite(gridIn.footer?.h) ? Number(gridIn.footer.h) : 0.3,
      },
    },
    fonts: {
      title: baseFont,
      body: bodyFont,
      zh: String(raw?.fonts?.zh || baseFont).trim() || baseFont,
      latin: latinFont,
    },
    colors: {
      bg: sanitizeHex6(colorsIn.bg, 'FFFFFF'),
      surface: sanitizeHex6(colorsIn.surface, 'F4F6F9'),
      border: sanitizeHex6(colorsIn.border, 'DCE3EC'),
      text: sanitizeHex6(colorsIn.text, '1F2937'),
      muted: sanitizeHex6(colorsIn.muted, '64748B'),
      primary: sanitizeHex6(colorsIn.primary, '1B365D'),
      secondary: sanitizeHex6(colorsIn.secondary, '3B6EA5'),
      accent: sanitizeHex6(colorsIn.accent, 'D97706'),
      weights: {
        primary: colorsIn.weights?.primary || '65%',
        secondary: colorsIn.weights?.secondary || '25%',
        accent: colorsIn.weights?.accent || '10%',
      },
    },
    motif: String(raw?.motif || '圆形图标底：每个要点与指标模块左上配纯色圆形图标底托')
      .trim()
      .slice(0, 180),
    rules: {
      titleAlign: rulesIn.titleAlign === 'center' ? 'center' : 'left',
      titleSize: Math.max(36, Number(rulesIn.titleSize) || 36),
      coverTitleSize: Math.max(44, Number(rulesIn.coverTitleSize) || 44),
      bodySize: Math.max(14, Number(rulesIn.bodySize) || 15),
      captionSize: Math.max(10, Number(rulesIn.captionSize) || 11),
      cardRadius: Number.isFinite(rulesIn.cardRadius)
        ? Math.min(0.4, Math.max(0, Number(rulesIn.cardRadius)))
        : 0.12,
    },
  };
}

/**
 * Strictly validates a slide entry against ppt-studio hard rules.
 * Never silently truncates overflowing items—returns actionable Chinese errors.
 */
export function validateSlideEntry(entry, pageNum) {
  const errors = [];
  if (!entry || typeof entry !== 'object') {
    return [`第 ${pageNum} 页结构无效`];
  }
  entry = normalizeSlide(entry);
  const proto = String(entry.prototype || '');
  if (!PROTOTYPE_LIST.includes(proto)) {
    return [`第 ${pageNum} 页原型「${proto}」不支持，可选：${PROTOTYPE_LIST.join(', ')}`];
  }
  const slots = entry.slots && typeof entry.slots === 'object' ? entry.slots : {};

  if (proto === 'points') {
    const items = Array.isArray(slots.items) ? slots.items : [];
    if (items.length === 0) errors.push(`第 ${pageNum} 页（points）至少需要 1 个要点项`);
    if (items.length > 4)
      errors.push(`第 ${pageNum} 页（points）有 ${items.length} 项，超过上限 4 项，请拆页`);
  }
  if (proto === 'stats') {
    const metrics = Array.isArray(slots.metrics) ? slots.metrics : [];
    if (metrics.length === 0) errors.push(`第 ${pageNum} 页（stats）至少需要 1 个指标项`);
    if (metrics.length > 4)
      errors.push(`第 ${pageNum} 页（stats）有 ${metrics.length} 项，超过上限 4 项，请拆页`);
  }
  if (proto === 'compare') {
    const cols = Array.isArray(slots.columns) ? slots.columns : [];
    if (cols.length < 2 || cols.length > 3) {
      errors.push(`第 ${pageNum} 页（compare）需要 2–3 列，当前为 ${cols.length} 列`);
    }
    cols.forEach((col, cIdx) => {
      const pts = Array.isArray(col?.points) ? col.points : [];
      if (pts.length > 6) {
        errors.push(
          `第 ${pageNum} 页（compare）第 ${cIdx + 1} 列有 ${pts.length} 条要点，超过上限 6 条，请拆页`,
        );
      }
    });
  }
  if (proto === 'process') {
    const steps = Array.isArray(slots.steps) ? slots.steps : [];
    if (steps.length === 0) errors.push(`第 ${pageNum} 页（process）至少需要 1 个步骤`);
    if (steps.length > 6)
      errors.push(`第 ${pageNum} 页（process）有 ${steps.length} 步，超过上限 6 步，请拆页`);
  }
  if (proto === 'table') {
    const rows = Array.isArray(slots.rows) ? slots.rows : [];
    if (rows.length > 8) errors.push(`第 ${pageNum} 页（table）有 ${rows.length} 行，超过上限 8 行，请拆页`);
  }
  if (proto === 'split') {
    const bullets = Array.isArray(slots.bullets) ? slots.bullets : [];
    if (bullets.length > 6)
      errors.push(`第 ${pageNum} 页（split）有 ${bullets.length} 条要点，超过上限 6 条，请拆页`);
  }
  if (proto === 'chart') {
    const series = Array.isArray(slots.series) ? slots.series : [];
    const categories = Array.isArray(slots.categories) ? slots.categories : [];
    if (categories.length === 0 || series.length === 0) {
      errors.push(`第 ${pageNum} 页（chart）需要提供 categories 与 series 数据`);
    }
    const takeaways = Array.isArray(slots.takeaways) ? slots.takeaways : [];
    if (takeaways.length > 6) {
      errors.push(`第 ${pageNum} 页（chart）旁注要点超过 6 条，请精简或拆页`);
    }
  }
  if (proto === 'closing') {
    const nextSteps = Array.isArray(slots.nextSteps) ? slots.nextSteps : [];
    if (nextSteps.length > 6) {
      errors.push(`第 ${pageNum} 页（closing）下一步行动超过 6 条，请精简`);
    }
  }
  return [...errors, ...contentErrors(entry, pageNum)];
}

export function createSampleDeckPayload(recommendedFont = 'PingFang SC') {
  const style = buildDefaultStyle(recommendedFont, 'warm-editorial');
  Object.assign(style, { name: '昼野 · 品牌画册', paletteId: 'daylight' });
  Object.assign(style.colors, {
    bg: 'FFF8E9',
    surface: 'FFF8E9',
    primary: '241D19',
    secondary: 'E55022',
    accent: 'C03912',
    text: '241D19',
    muted: '674C40',
    border: 'D9CCBD',
  });
  const pages = [
    [
      'cover',
      {
        title: '昼野冷萃',
        eyebrow: 'YÉ.　/　SUMMER',
        subtitle: '夏季新品提案',
        meta: '品牌企划组　·　示例文稿',
        variant: 'plain',
      },
    ],
    [
      'statement',
      {
        title: '午后的咖啡',
        statement: '午餐后是购买高峰',
        supporting: '街角店的午间订单集中在 12 点至 14 点。',
        source: '模拟试销台账',
      },
    ],
    [
      'split',
      {
        title: '轻装出发。',
        heading: '一罐 250 mL 的随行冷萃',
        body: '',
        eyebrow: 'YÉ.　/　COLD BREW',
        source: '产品系列',
        imageSide: 'right',
        image: 'assets/cold-brew.png',
        visuals: [
          {
            id: 'hero',
            subject: '奶油白色冷萃咖啡铝罐，橙红色日落图案，银色瓶口',
            subjectEn: 'Cream coffee can with a bright tangerine sunset motif and a silver top',
            focus: '略向右倾斜，瓶口与罐底完整',
          },
        ],
      },
    ],
    [
      'stats',
      {
        title: '办公区门店每天多卖 15 罐',
        metrics: [
          { value: '36', label: '办公区单店日均销量（罐）' },
          { value: '21', label: '社区单店日均销量（罐）' },
          { value: '+15', label: '单店日均差值（罐）' },
        ],
        source: '模拟试销台账，两组门店均试销 7 天',
      },
    ],
    [
      'process',
      {
        title: '下一轮试销怎么做',
        steps: [
          { heading: '选店', detail: '确定门店名单，保留一组作对照。' },
          { heading: '试销', detail: '按门店记录每日销量和售罄时间。' },
          { heading: '复盘', detail: '比较闭店余量，确认是否扩大铺货。' },
        ],
      },
    ],
    ['closing', { title: '午后见。', subtitle: '昼野冷萃　·　夏季新品提案', contact: '品牌企划组' }],
  ];
  const slides = pages.map(([prototype, slots], i) => ({ id: 'p0' + (i + 1), prototype, slots }));
  const outline = slides.map(({ id, prototype, slots }) => ({
    id,
    prototype,
    title: slots.title,
    coreMessage: slots.statement || slots.subtitle || slots.heading || slots.title,
    dataNote: slots.source || '',
  }));
  return {
    title: '昼野冷萃 · 新品提案',
    author: '品牌企划组',
    brief: {
      purpose: '夏季新品提案',
      audience: '产品团队',
      durationOrPages: '6 页',
      materialsSummary: '虚构的冷萃咖啡试销数据，仅作示例。',
    },
    slides,
    outline,
    style,
    styleCandidates: [{ id: 'daylight', label: style.name, tagline: '编辑示例', style }],
    styleLocked: true,
    stage: 'full',
  };
}
