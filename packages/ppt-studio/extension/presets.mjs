import { pointLimit } from './diagrams.mjs';
import { contentErrors, normalizeSlide } from './design.mjs';
/**
 * Official PPT Studio presets, prototype contracts,
 * strict style.json / content.json validators, and curated sample deck.
 */

export const PROTOTYPE_LIST = Object.freeze([
  'cover',
  'compose',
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
      eyebrow: '门店运营组    /    试点记录',
      title: '午间取餐提速',
      subtitle: '八家门店的两周试验',
      meta: '六月月报   ·   示例文稿',
    },
  },
  compose: {
    id:'compose',label:'自由组合',short:'组合',description:'按业务内容组合数字、引用、流程、时间线、架构、表格与清单，自动计算版面。',
    defaultSlots:{
      title:'午间取餐先分流，再核对',
      blocks:[
        {kind:'number',title:'试点门店',text:'8 家'},
        {kind:'path',title:'取餐流程',primary:true,rows:[['查看尾号','选取餐区'],['核对小票','确认餐品'],['取餐','离开取餐区']]}
      ]
    }
  },
  section: {
    id: 'section',
    label: '章节过渡',
    short: '章节',
    description: '主色深底章节编号 + 章节标题与导语',
    defaultSlots: {
      number: '01',
      title: '午高峰的排队时间',
      subtitle: '从下单到取餐，顾客在哪一步等得最久？',
    },
  },
  statement: {
    id: 'statement',
    label: '大字结论',
    short: '结论',
    description: '单页一句醒目结论与支撑论据',
    defaultSlots: {
      title: '现场观察',
      statement: '餐做好了，顾客还在等。',
      supporting: '午高峰的八分钟里，有三分钟花在找订单和核对尾号上。',
      source: '模拟门店观察记录',
    },
  },
  points: {
    id: 'points',
    label: '要点',
    short: '要点',
    description: '3–4 张等宽要点（最多 4 项），配圆形图标母题',
    maxItems: 4,
    defaultSlots: {
      title: '取餐台做了三处调整',
      source: '模拟试点记录',
      items: [
        { heading: '按尾号分区', body: '把取餐架分成三个区，顾客按订单尾号找位置。' },
        { heading: '提前报号', body: '封袋时同步叫号，顾客有时间走到取餐区。' },
        { heading: '单独处理异常', body: '改餐和补单移到侧台，取餐队伍可以继续往前走。' },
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
      title: '怎样判断改动有效',
      heading: '只改变取餐流程',
      bullets: [
        '选择八家客流相近的门店，四家试点，四家对照。',
        '每天午间 12 点到 14 点记录订单。',
        '两组门店都维持原有菜单和排班。',
      ],
      source: '模拟试验方案',
    },
  },
  stats: {
    id: 'stats',
    label: '大数字指标',
    short: '指标',
    description: '1–4 个核心指标，数字与口径对齐',
    maxMetrics: 4,
    defaultSlots: {
      title: '试点店平均快了三分钟',
      source: '模拟订单记录，按午间订单统计',
      metrics: [
        { value: '8 分钟', label: '试点前', detail: '两组门店的平均用时相同' },
        { value: '5 分钟', label: '试点后', detail: '对照店仍需 8 分钟' },
        { value: '37.5%', label: '用时降幅', detail: '从下单到取餐的全程用时' },
      ],
    },
  },
  chart: {
    id: 'chart',
    label: '图表洞察',
    short: '图表',
    description: '原生柱图/条形图/折线图/饼图/环形图 + 右侧关键洞察',
    defaultSlots: {
      title: '第二周，取餐用时降到五分钟',
      categories: ['试点前', '第一周', '第二周'],
      series: [
        { name: '试点店', values: [8, 6.5, 5] },
        { name: '对照店', values: [8, 8, 8] },
      ],
      chartType: 'col',
      takeawayTitle: '平均用时（分钟）',
      takeaways: ['试点店每周缩短 1.5 分钟。', '对照店的平均用时保持在 8 分钟。'],
      source: '模拟门店订单记录',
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
      title: '两种取餐方式',
      source: '模拟试点记录',
      columns: [
        {
          tag: '对照店',
          heading: '单队取餐',
          points: ['按下单顺序排队', '店员逐一核对尾号', '补单时暂停取餐'],
        },
        {
          tag: '试点店',
          heading: '分区取餐',
          highlight: true,
          points: ['按尾号选择取餐区', '顾客凭号码取餐', '补单交给侧台处理'],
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
      title: '下个月再试六家店',
      steps: [
        { heading: '选店', detail: '按客流量匹配三组门店。' },
        { heading: '培训', detail: '开店前演练分区、报号和异常处理。' },
        { heading: '记录', detail: '连续两周记录取餐时间和错单数。' },
        { heading: '复核', detail: '核对高峰期用时和错单率。' },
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
      title: '六家门店的准备进度',
      headers: ['门店组', '负责人', '取餐架', '培训安排'],
      rows: [
        ['东区', '周宁', '已安装', '7 月 2 日'],
        ['南区', '陈岚', '已安装', '7 月 3 日'],
        ['西区', '许阳', '配送中', '7 月 5 日'],
      ],
      note: '每组含两家门店，其中一家沿用原有流程。',
      source: '模拟门店排期',
    },
  },
  quote: {
    id: 'quote',
    label: '引言页',
    short: '引言',
    description: '居中大字引言与出处署名',
    defaultSlots: {
      quote: '以前要一直听着叫号，现在看一眼就知道该去哪儿。',
      author: '试点店顾客',
      role: '模拟访谈',
    },
  },
  closing: {
    id: 'closing',
    label: '结尾行动',
    short: '结尾',
    description: '主色底谢幕标题 + 右侧下一步行动清单',
    defaultSlots: {
      title: '再验证两周',
      subtitle: '在更多门店跟踪速度和准确率。',
      nextSteps: ['周五前确认门店名单', '下周完成培训和试运行', '月底汇总用时与错单率'],
      contact: '门店运营组   ·   示例文稿',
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
 * Seven built-in families with stable ids for existing documents,
 * each with 3 compliant 6-digit hex palettes (no gradients, no '#').
 */
function palette(id, label, bg, surface, border, text, muted, primary, secondary, accent) {
  return { id, label, colors: { bg, surface, border, text, muted, primary, secondary, accent } };
}

export const STYLE_FAMILIES = Object.freeze([
  {
    id: 'business',
    name: '墨印',
    tagline: '深色扉页，正文按行对照',
    audience: '商业发布、方案评审、年度汇报、通用默认',
    motif: '墨色扉页与横向明细表',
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
    name: '网格',
    tagline: '左对齐标题，等宽数据列',
    audience: '商业发布、AI 产品、方法论、设计评审',
    motif: '等宽网格与单色圆阵',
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
    name: '夜场',
    tagline: '暗底，单个关键数字优先',
    audience: '技术发布、AI 架构、研究报告、深度分享',
    motif: '同心线条与暗底大字',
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
    name: '林间',
    tagline: '自然色块与横向时间线',
    audience: '生态、品牌叙事、文化观察、产品增长',
    motif: '深色扉页与浅色正文',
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
    name: '日照',
    tagline: '杂志扉页，衬线标题与大图',
    audience: '品牌故事、案例复盘、人文阅读、创意提案',
    motif: '日落图形与衬线标题',
    palettes: [
      {
        id: 'warm-terracotta',
        label: '奶油白 · 朱橙',
        colors: {
          bg: 'FFF8E9',
          surface: 'F6EEDC',
          border: 'D9CCBD',
          text: '241D19',
          muted: '674C40',
          primary: '241D19',
          secondary: 'BC411C',
          accent: 'FB5525',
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
    name: '海报',
    tagline: '满版色彩，粗体标题',
    audience: '工业发布、路演开场、强视觉焦点、数据陈述',
    motif: '整页强调色与粗体大字',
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
    name: '素笺',
    tagline: '居中题签与宽页边距',
    audience: '设计提案、艺术文化、高端品牌、画廊手册',
    motif: '居中题签与宽页边距',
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
  {
    id: 'enterprise',
    name: '企业蓝图',
    tagline: '时间轴封面，业务组件自由组合',
    audience: '员工培训、技术方案、部门汇报',
    motif: '章节页眉、流程箭头与对照表',
    palettes: [
      palette(
        'enterprise-blue',
        '科技蓝',
        'FFFFFF',
        'EDF0FC',
        'CFD8F6',
        '182647',
        '44566C',
        '3651C9',
        '237E88',
        'ED7718',
      ),
      palette(
        'enterprise-teal',
        '松石青',
        'FCFEFE',
        'E7F5F1',
        'C4DFDB',
        '103336',
        '325956',
        '006660',
        '2FA598',
        'B47010',
      ),
      palette(
        'enterprise-gray',
        '石墨灰',
        'FDFDFD',
        'EFF1F5',
        'CBD0D5',
        '1E2633',
        '485365',
        '343F53',
        '6587AC',
        'B2412F',
      ),
    ],
  },
  {
    id: 'anime',
    name: '晴空动漫',
    tagline: '动画场景，漫画分镜与醒目数字',
    audience: '新人入职、校园宣讲、故事分享',
    motif: '夏日晴空与描边分镜',
    palettes: [
      palette(
        'anime-sky',
        '晴空蓝',
        'F6FBFF',
        'DFEFFF',
        'B9D7EF',
        '102651',
        '324974',
        '0649AF',
        '39A9EB',
        'FC8126',
      ),
      palette(
        'anime-evening',
        '晚霞紫',
        'FFFAFE',
        'F0E7FE',
        'D9C6ED',
        '2D1946',
        '593F74',
        '603A9A',
        'A98ED2',
        'FF775F',
      ),
      palette(
        'anime-sea',
        '浅海青',
        'F3FFFD',
        'D3F4EF',
        'A8DCD9',
        '002B36',
        '295360',
        '006369',
        '43B5C0',
        'EE5D38',
      ),
    ],
  },
  {
    id: 'sketch',
    name: '手绘笔记',
    tagline: '彩铅插图，圈注和横线笔记',
    audience: '工作坊、复盘、课程讲义',
    motif: '铅笔线条与纸张',
    palettes: [
      palette(
        'sketch-ink',
        '蓝铅笔',
        'FFFBF1',
        'FFE79C',
        'D8CEB9',
        '29251F',
        '595146',
        '204791',
        '4C856C',
        'BE4027',
      ),
      palette(
        'sketch-moss',
        '苔绿',
        'FBFCF2',
        'D7EBB6',
        'C7D6BA',
        '212D28',
        '445945',
        '235B46',
        '98B451',
        'AE412D',
      ),
      palette(
        'sketch-berry',
        '莓红',
        'FFF9F3',
        'FAD1BE',
        'DFCEC1',
        '342222',
        '604949',
        '902D50',
        'CD7958',
        '305189',
      ),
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

const SERIF_FAMILIES = new Set(['business', 'warm-editorial', 'oriental-minimal']);

/** @param {string|null} [paletteId] */
export function buildDefaultStyle(recommendedFont = 'PingFang SC', familyId = 'business', paletteId = null) {
  const family = STYLE_FAMILIES.find((item) => item.id === familyId) || STYLE_FAMILIES[0];
  const palette = (paletteId && family.palettes.find((item) => item.id === paletteId)) || family.palettes[0];
  return normalizeStyle(
    {
      name: `${family.name} · ${palette.label}`,
      familyId: family.id,
      paletteId: palette.id,
      colors: { ...palette.colors },
      motif: family.motif,
      fonts: {
        body: recommendedFont,
        zh: recommendedFont,
        latin: 'Helvetica Neue',
      },
    },
    recommendedFont,
  );
}

export function normalizeStyle(raw = {}, recommendedFont = 'PingFang SC') {
  // PowerPoint accepts a single typeface. Older styles stored CSS fallback lists.
  const face = (value) =>
    String(value || '')
      .split(',')[0]
      .trim()
      .replace(/^['"]|['"]$/g, '');
  const bodyFont = face(raw?.fonts?.body || raw?.fonts?.zh || recommendedFont) || 'PingFang SC';
  const serif = SERIF_FAMILIES.has(raw?.familyId);
  const serifFace = /YaHei|SimHei/i.test(bodyFont)
    ? 'SimSun'
    : /Noto|WenQuan/i.test(bodyFont)
      ? 'Noto Serif CJK SC'
      : '宋体-简';
  const title =
    raw?.fonts?.title ||
    (raw?.familyId === 'sketch'
      ? /YaHei|SimHei/i.test(bodyFont)
        ? 'KaiTi'
        : /Noto|WenQuan/i.test(bodyFont)
          ? serifFace
          : '楷体-简'
      : null);
  const baseFont =
    typeof title === 'string' && title && !title.includes(',') ? face(title) : serif ? serifFace : bodyFont;
  const latinFont = face(raw?.fonts?.latin) || 'Helvetica Neue';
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
    ...(raw?.brand && {
      brand: {
        name: String(raw.brand.name || '')
          .trim()
          .slice(0, 32),
        footer: String(raw.brand.footer || '')
          .trim()
          .slice(0, 72),
        logo:
          typeof raw.brand.logo === 'string' &&
          /^assets\/[\p{L}\p{N}_.-]+\.(png|jpe?g)$/iu.test(raw.brand.logo)
            ? raw.brand.logo
            : undefined,
      },
    }),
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
      zh: String(raw?.fonts?.zh || bodyFont).trim() || baseFont,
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
    motif: String(raw?.motif || '以文字与数据为主')
      .trim()
      .slice(0, 180),
    rules: {
      titleAlign: rulesIn.titleAlign === 'center' ? 'center' : 'left',
      titleSize: Math.max(36, Number(rulesIn.titleSize) || 36),
      coverTitleSize: Math.max(44, Number(rulesIn.coverTitleSize) || 44),
      bodySize: Math.max(14, Number(rulesIn.bodySize) || 18),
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
    const limit = pointLimit(slots);
    if (items.length > limit)
      errors.push(`第 ${pageNum} 页（points）有 ${items.length} 项，超过上限 ${limit} 项，请拆页`);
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
  const pages = [
    [
      'cover',
      {
        title: '昼野冷萃',
        eyebrow: 'YÉ.　/　SUMMER',
        subtitle: '夏季新品提案',
        meta: '品牌企划组　·　示例文稿',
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
    styleCandidates: [],
    styleLocked: true,
    stage: 'full',
  };
}
