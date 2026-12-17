// Real, short slide inputs for the picker. They are never inserted into a new
// document or sent to the model. All numbers refer to a fictional city walk.
const travel = {
  title: '沿河步行，少走十五分钟',
  metrics: [
    { value: '45 分钟', label: '街区线', detail: '经老车站和集市' },
    { value: '30 分钟', label: '沿河线', detail: '沿步道直达码头' },
    { value: '33.3%', label: '用时降幅', detail: '同一起点与终点' },
  ],
  source: '路线试走记录（示例）',
};
const route = {
  title: '一次漫游，三个停靠点',
  steps: [
    { heading: '老街集合', detail: '在车站旁领一张地图' },
    { heading: '沿河向北', detail: '跟着蓝色路标穿过市集' },
    { heading: '登上山坡', detail: '在观景台看日落' },
  ],
};
const views = {
  title: '周末路线怎么选',
  columns: [
    { tag: '路线一', heading: '穿过老城', points: ['从老车站出发', '逛市集和旧书店', '在钟楼下集合'] },
    {
      tag: '路线二',
      heading: '走向河岸',
      points: ['从南码头出发', '沿林荫步道看水鸟', '在观景台集合'],
      highlight: true,
    },
  ],
};
const features = {
  title: '随身采集的三件事',
  items: [
    { heading: '一段声音', body: '录下街口第一班车的铃声。' },
    { heading: '一道光', body: '午后两点，拍下窗棂的影子。' },
    { heading: '一张地图', body: '标出你想再去一次的地方。' },
  ],
};
const network = {
  eyebrow: '运营方案',
  title: '周末导览如何分工',
  items: [
    {
      heading: '报名入口',
      nodes: ['服务台｜现场登记', '市集摊位｜扫码报名', '线上预约｜自选时段'],
      body: '游客选定出发时段',
    },
    { heading: '协调排班', nodes: ['核对名额', '安排领队'], body: '协调员发布带队名单' },
    { heading: '现场服务', nodes: ['签到', '讲解', '沿途补给', '返程'], body: '领队逐站清点人数' },
    { heading: '意见反馈', nodes: ['路线体验', '服务建议'], body: '运营组汇总下周调整项' },
  ],
  note: '每团由一名领队负责，临时换班须同步到服务台。',
};
const examples = {
  business: ['compare', views],
  'warm-editorial': [
    'statement',
    {
      title: '街区观察    /    光影',
      statement: '午后四点，\n光落在街角。',
      supporting: '从骑楼走到巷口，留意玻璃与墙面的倒影。',
    },
  ],
  'dark-tech': [
    'stats',
    {
      title: '夜行路线开放预约',
      metrics: [
        { value: '12 km', label: '全程', detail: '沿河环线' },
        { value: '18:30', label: '集合', detail: '中央车站南广场' },
        { value: '4', label: '停靠点', detail: '含两处补给站' },
      ],
    },
  ],
  anime: [
    'statement',
    {
      title: '第一站    /    天台',
      statement: '从高处，认出这座城',
      supporting: '顺着天际线，找一找明天要走的路。',
    },
  ],
  sketch: ['process', route],
  minimal: [
    'stats',
    {
      title: '漫游计划一览',
      metrics: [
        { value: '03', label: '精选路线', detail: '街区、山林与河岸' },
        { value: '12', label: '集合站点', detail: '每条路线设四站' },
        { value: '90', label: '参与名额', detail: '每队最多三十人' },
      ],
    },
  ],
  'fresh-nature': [
    'statement',
    {
      title: '森林步道',
      statement: '沿着树影，\n慢慢走。',
      supporting: '从林间小径出发，在溪水汇合处停一停。',
    },
  ],
  'bold-contrast': [
    'stats',
    {
      title: '周六，步行穿城',
      metrics: [
        { value: '06:30', label: '清晨出发', detail: '日出前在东门集合' },
        { value: '8 km', label: '路程' },
        { value: '2 h', label: '预计用时' },
      ],
    },
  ],
  'oriental-minimal': ['quote', { quote: '行到水穷处，坐看云起时。', author: '王维', role: '《终南别业》' }],
  enterprise: ['points', network],
};
const common = { stats: travel, points: features, process: route, compare: views };
export const interiorOptions = [
  { value: 'featured', label: '精选内页' },
  { value: 'compose', label: '自由组合' },
  { value: 'layers', label: '业务架构' },
  { value: 'stats', label: '指标对比' },
  { value: 'points', label: '并列要点' },
  { value: 'process', label: '步骤流程' },
  { value: 'compare', label: '方案对照' },
];
export function galleryPage(id, mode = 'featured') {
  if (mode === 'compose')
    return {
      id: 'example-' + id,
      prototype: 'compose',
      slots: {
        title: '沿河步行，少走十五分钟',
        blocks: [
          {
            kind: 'bars',
            title: '步行用时（分钟）',
            rows: [
              ['街区线', '45'],
              ['沿河线', '30'],
            ],
            primary: true,
          },
          { kind: 'number', title: '节省时间', text: '15 分钟' },
          {
            kind: 'path',
            title: '沿河路线',
            wide: true,
            rows: [
              ['老街', '车站集合'],
              ['河岸', '沿步道向北'],
              ['码头', '观景台会合'],
            ],
          },
        ],
      },
    };
  if (mode === 'layers') return { id: 'example-' + id, prototype: 'points', slots: network };
  const [prototype, slots] = Object.hasOwn(common, mode)
    ? [mode, common[mode]]
    : examples[id] || examples.business;
  return { id: 'example-' + id, prototype, slots };
}
