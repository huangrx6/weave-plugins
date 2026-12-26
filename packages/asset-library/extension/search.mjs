// One index for the panel and the agent. An image has one identity, but can
// be useful in several places. Group names are for browsing, aliases for lookup.
const subjects = {
  '数据与存储': 'host-database host-tape host-server plan-backup files floppy server usb',
  '开发与运维': 'host-database host-terminal host-container host-jobs host-server host-rocket plan-code-audit plan-monitor terminal server',
  '网络与通信': 'host-bridge host-cloud host-globe host-router host-tower host-walkie orbit satellite antenna telephone phonebooth letter mailbox bottle',
  '安全与权限': 'host-shield safe shield key padlock',
  '日程与提醒': 'plan-notify host-jobs clock task-board-icon task-board-artwork',
  '图表与报告': 'plan-analytics plan-briefing plan-monitor ppt-studio-icon ppt-studio-artwork',
  '文档与创作': 'files notes-library-icon notes-library-artwork excalidraw-icon excalidraw-artwork books sketchbook paint crane sewing typewriter printer paintcan',
  '设备与硬件': 'keep-awake-icon keep-awake-artwork computer keyboard tower mouse chip battery usb bot robot host-router host-server',
  '音乐与音频': 'synth microphone headphones guitar drum piano trumpet vinyl cassette radio accordion record',
  '摄影与视频': 'camera cinema moviecamera television clapper',
  '游戏与娱乐': 'arcade chess circus joystick kite cabinet arcadehall',
  '交通出行': 'balloon biplane cablecar ferry bicycle camper busstop trafficlight foodtruck train submarine sailboat',
  '航天与探索': 'rocket host-rocket rover shuttle observatory telescope moon',
  '旅行与导航': 'compass treasuremap backpack lantern tent lighthouse host-lighthouse anchor lifebuoy',
  '城市与建筑': 'factory greenhouse lab mill museum pagoda pavilion windmill treehouse cabin lighthouse host-lighthouse host-bridge',
  '自然与植物': 'bonsai sunflower mushrooms monstera cactus bamboo maple',
  '动物伙伴': 'fox whale octopus crab reeffish turtle shrimp orca jellyfish heron koi swan',
  '食物与饮品': 'latte cake cafe ramen candystore foodtruck',
  '工具与科学': 'toolbox lamp magnifier microscope robotarm drill fan bulb lab',
  '山川风景': 'mountains',
  '运动与场馆': 'stadium',
  '海洋生物': 'shells octopus crab reeffish turtle shrimp orca jellyfish whale',
  '人物与角色': 'astronaut alien robot bot',
};
const byId = new Map();
for (const [name,ids] of Object.entries(subjects)) {
  for (const id of ids.split(' ')) {
    if (!byId.has(id)) byId.set(id,[]);
    byId.get(id).push(name);
  }
}
const series = new Map(Object.entries({
  星际旅行:'航天与探索', 交通模型:'交通出行', 花鸟四季:'自然与植物', 山川远景:'山川风景',
  街巷漫步:'城市与建筑', 霓虹街区:'城市与建筑', 奇幻冒险:'游戏与冒险',
  飞鸟图鉴:'鸟类', 水果篮子:'水果', 午后烘焙:'烘焙与甜品', 数码基地:'设备与硬件',
  定时计划:'定时计划', 智能体:'人物与角色', 移动头像:'主题标识',
}));
const keywords = new Map(Object.entries({
  'host-database':'数据库 数据表 查询 关系型 数据管理 database db sql sqlite mysql postgresql postgres nosql mongodb redis query storage',
  'host-rocket':'发布 部署 上线 launch deploy', 'host-terminal':'终端 控制台 terminal cli shell ssh bash 命令行',
  'host-cloud':'云端 云计算 云存储 cloud', 'host-container':'容器 虚拟化 docker kubernetes k8s',
  'host-server':'服务器 主机 后端 机房 server backend hosting', 'host-router':'网关 局域网 wifi 路由 网络',
  'host-jobs':'任务 排队 进程 队列 queue cron', 'host-tape':'磁带 备份 归档 backup archive',
  'host-globe':'全球 国际化 网站 域名 web internet globe', 'host-shield':'防护 防火墙 验证 security firewall',
  'host-walkie':'消息 沟通 chat', 'host-tower':'信号 无线 signal',
  'plan-code-audit':'编程 编码 审查 review code git', 'plan-backup':'备份 恢复 同步 backup restore sync',
  'plan-monitor':'状态 性能 监控 心跳 status monitor', 'plan-notify':'通知 消息 铃铛 订阅 alert notification bell',
  'plan-analytics':'统计 折线 趋势 数据分析 chart analytics', 'plan-briefing':'报告 日报 周报 report',
  files:'文件 目录 文件夹 文档 folder directory file', padlock:'隐私 密码 登录 加密 权限 privacy lock login',
  key:'密钥 密码 登录 password auth', floppy:'保存 磁盘 save disk', usb:'优盘 u盘 移动硬盘 flash drive',
  bot:'机器人 人工智能 智能体 ai robot agent', computer:'计算机 电脑 显示器 pc desktop mac', chip:'处理器 cpu gpu',
  books:'阅读 知识 图书 书籍 library read', bulb:'灵感 创意 想法 idea light', magnifier:'搜索 查找 search find',
  clock:'定时 时间 提醒 timer alarm', letter:'邮件 信封 消息 email mail', camera:'拍照 照片 photo image',
  microphone:'录音 语音 麦克风 voice mic', tent:'露营 户外 camping', compass:'方向 定位 navigation location',
  fox:'狐狸 睡眠 休息 sleep', tabby:'小猫 猫咪 cat kitten', corgi:'小狗 狗狗 dog puppy',
  latte:'咖啡 休息 coffee', arcade:'游戏 手柄 game gaming', rocket:'启动 发射 launch',
}));
keywords.set('terminal',keywords.get('host-terminal'));
keywords.set('server',keywords.get('host-server'));
const kinds = new Map(Object.entries({
  图标:'icon icons', 插画:'illustration', 头像:'avatar', 背景图:'背景 壁纸 wallpaper background',
  封面:'cover', 界面截图:'截图 screenshot',
}));
const iconSeries = new Set(['远程主机','数码基地']);
const cache = new WeakMap();
const normalize = value => value.normalize('NFKC').toLowerCase().trim();
const split = value => value?.split(/[,，、;；]+/).map(s => s.trim()).filter(Boolean) ?? [];

/** @returns {{types:string[], purposes:string[], text:string, codes:string[]}} */
export function describe(a) {
  if (cache.has(a)) return cache.get(a);
  const types = [a.type];
  if (!a.local && iconSeries.has(a.topic) && a.type !== '图标') types.push('图标');
  const groups = a.local ? split(a.purpose) : [...(byId.get(a.id) ?? [])];
  const seriesGroup = !a.local && series.get(a.topic);
  if (seriesGroup) groups.push(seriesGroup);
  const database = a.local && /数据库|database|\b(?:db|mysql|sql)\b/i.test([a.name,a.file,a.keywords].join(' '));
  if (database && !groups.length) groups.push('数据与存储','开发与运维');
  if (!groups.length) groups.push(a.topic);
  const purposes = [...new Set(groups)];
  const aliases = keywords.get(a.id) ?? (database ? keywords.get('host-database') : '');
  const text = normalize([a.name,a.id,a.file,a.topic,a.style,a.format,a.source,a.family,a.keywords,aliases,
    ...types,...types.map(t => kinds.get(t)),...purposes].join(' '));
  const codes = text.match(/(?<![a-z0-9])[a-z0-9]{2}(?![a-z0-9])/g) ?? [];
  const result = { types, purposes, text, codes };
  cache.set(a,result);
  return result;
}

/** @returns {string[]} */
export function termsFor(query) {
  return normalize(query).replace(/(图标|插画|头像|背景图|界面截图|封面)/g,' $1 ')
    .split(/[\s,，、]+/).filter(Boolean);
}

export function matchesTerm(asset,term) {
  if (term === '透明' || term === '不透明') return asset.alpha === (term === '透明');
  const {text,types,codes} = describe(asset);
  if (kinds.has(term)) return types.includes(term);
  if (term === 'icon' || term === 'icons') return types.includes('图标');
  // Short aliases like "db" shouldn't match arbitrary parts of a filename or hash.
  if (/^[a-z0-9]{2}$/.test(term)) return codes.includes(term);
  return text.includes(term);
}

export function needsPreview(a) {
  return !a.local && a.format !== 'SVG' && Math.max(a.w,a.h) > 720 && (a.type === '界面截图' || a.type === '背景图');
}
