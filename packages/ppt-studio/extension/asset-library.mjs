// Each recipe is a tested structure and an example, never fallback business data.
import routes from './vendor/asset-routes.mjs';
const entries = [
  [
    'service',
    '架构',
    '服务依赖',
    '同一节点接收多路输入，或存在回调',
    '订单从多个入口进入履约系统',
    [
      {
        kind: 'network',
        rows: [
          ['移动端', '接入网关'],
          ['门店', '接入网关'],
          ['接入网关', '订单服务'],
          ['订单服务', '支付中心'],
          ['订单服务', '库存中心'],
          ['支付中心', '履约服务'],
          ['库存中心', '履约服务'],
          ['履约服务', '通知中心'],
          ['通知中心', '移动端'],
        ],
      },
    ],
  ],
  [
    'shared',
    '架构',
    '共享服务',
    '多条路径共同读写同一服务',
    '多个系统共用身份和审计服务',
    [
      {
        kind: 'network',
        rows: [
          ['销售系统', '身份服务'],
          ['销售系统', '审计服务'],
          ['财务系统', '身份服务'],
          ['财务系统', '审计服务'],
          ['身份服务', '统一目录'],
          ['审计服务', '日志仓库'],
        ],
      },
    ],
    'columns',
  ],
  [
    'taxonomy',
    '架构',
    '能力分组',
    '每个子项只属于一个分组',
    '平台将六项能力归入三个领域',
    [
      {
        kind: 'tree',
        title: '平台能力',
        rows: [
          ['接入', '统一登录'],
          ['接入', '权限校验'],
          ['协作', '文件共享'],
          ['协作', '版本管理'],
          ['治理', '操作留痕'],
          ['治理', '用量分析'],
        ],
      },
    ],
  ],
  [
    'layers',
    '架构',
    '技术分层',
    '上下层有明确职责边界',
    '从业务入口追踪到底层资源',
    [
      {
        kind: 'layers',
        rows: [
          ['应用', '网页端', '移动端', '运营后台'],
          ['服务', '客户', '商品', '订单'],
          ['中间件', '消息队列', '缓存'],
          ['存储', '对象存储', '关系数据库'],
        ],
      },
    ],
  ],
  [
    'pyramid',
    '层次',
    '层级金字塔',
    '顶层依赖底层基础，按从顶到底输入',
    '从目标逐层落到工作标准',
    [
      {
        kind: 'pyramid',
        rows: [
          ['目标', '缩短从报障到恢复的时间'],
          ['策略', '按业务影响划分优先级'],
          ['行动', '明确当班负责人和升级路径'],
          ['基础', '统一工单字段与计时口径'],
        ],
      },
    ],
  ],
  [
    'flywheel',
    '过程',
    '业务闭环',
    '最后一步会补充下一轮输入',
    '用工单复查结果调整下一轮巡检',
    [
      {
        kind: 'cycle',
        title: '巡检闭环',
        rows: [
          ['发现', '现场记录异常'],
          ['分派', '按区域确定负责人'],
          ['处理', '修复后提交凭证'],
          ['复查', '把复发问题加入巡检项'],
        ],
      },
    ],
  ],
  [
    'screen',
    '过程',
    '筛选漏斗',
    '逐级缩小对象范围，宽度不代表数量',
    '供应商通过四轮审查后入围',
    [
      {
        kind: 'funnel',
        rows: [
          ['资质', '营业范围符合要求'],
          ['样品', '通过质量抽检'],
          ['试单', '按期完成小批次供货'],
          ['入围', '采购与质检共同确认'],
        ],
      },
    ],
  ],
  [
    'handover',
    '过程',
    '交接与核对',
    '交接双方需要确认可查验的产出',
    '上线前先核对发布单和回退方案',
    [
      {
        kind: 'handoff',
        rows: [
          ['开发', '发布单', '运维'],
          ['运维', '验证结果', '测试'],
        ],
      },
      { kind: 'checks', title: '上线条件', rows: [['版本一致'], ['回退脚本已验证'], ['值班人员已到位']] },
    ],
    'columns',
  ],
  [
    'decision',
    '判断',
    '分支决策',
    '每条条件都对应明确处理动作',
    '按故障影响范围选择响应动作',
    [
      {
        kind: 'decision',
        title: '有多大影响？',
        rows: [
          ['单个用户', '核对账户与权限'],
          ['一个站点', '检查现场网络'],
          ['多个站点', '启动跨区排查'],
        ],
      },
    ],
    'columns',
  ],
  [
    'review',
    '判断',
    '原文批注',
    '一段真实引语需要逐项追问',
    '客户的描述还缺少定位信息',
    [
      { kind: 'quote', text: '最近系统很慢，偶尔还会断开。' },
      {
        kind: 'checks',
        title: '追问方向',
        rows: [
          ['时间', '从哪天开始出现'],
          ['范围', '哪些操作会变慢'],
          ['条件', '断开前做了什么'],
        ],
      },
    ],
    'columns',
  ],
  [
    'hub',
    '层次',
    '中心与维度',
    '围绕同一个对象介绍并列维度',
    '从四个方面检查交付质量',
    [
      {
        kind: 'hub',
        title: '交付质量',
        rows: [
          ['范围', '是否覆盖约定对象'],
          ['准确', '能否追溯原始凭证'],
          ['时效', '能否赶上使用时间'],
          ['责任', '谁来确认验收'],
        ],
      },
    ],
  ],
  [
    'delta',
    '证据',
    '证据与结论',
    '同口径数据支撑一条判断',
    '周末下午的客流超过上午',
    [
      {
        kind: 'bars',
        title: '客流量（人次）',
        rows: [
          ['上午', '125'],
          ['下午', '240'],
          ['晚上', '170'],
        ],
      },
      { kind: 'text', title: '排班建议', text: '把机动班次调到下午。' },
    ],
    'focus',
  ],
  [
    'measure',
    '证据',
    '数字与口径',
    '一个关键数值需要说明计算边界',
    '按承诺时间检查到货表现',
    [
      { kind: 'number', title: '按期到货率', text: '94%' },
      {
        kind: 'list',
        title: '计算范围',
        rows: [
          ['分母', '本月应到货的订单'],
          ['分子', '承诺日期前完成签收的订单'],
        ],
      },
    ],
    'columns',
  ],
  [
    'route',
    '过程',
    '步骤与例外',
    '有顺序的动作带有例外处理',
    '退货验收需要逐步核对',
    [
      {
        kind: 'path',
        wide: true,
        rows: [
          ['扫码', '调出订单'],
          ['核验', '比对型号'],
          ['入库', '登记库位'],
        ],
      },
      { kind: 'text', title: '例外处理', text: '型号不一致时单独存放，交由主管复核。' },
    ],
    'rows',
  ],
  [
    'check',
    '判断',
    '交接与判断',
    '先展示交付方向，再解释通过与退回条件',
    '试制样品由质检员核验',
    [
      { kind: 'handoff', rows: [['生产组', '首件样品', '质检员']] },
      {
        kind: 'decision',
        title: '能否量产？',
        rows: [
          ['尺寸符合图纸', '签字后开始生产'],
          ['尺寸超差', '退回调整设备'],
        ],
      },
    ],
    'rows',
  ],
  [
    'milestones',
    '过程',
    '关键节点',
    '按时间和责任人追踪项目',
    '上线前明确每个时点的责任人',
    [
      {
        kind: 'timeline',
        rows: [
          ['周一', '产品', '确认需求范围'],
          ['周三', '开发', '提交试用版本'],
          ['周四', '测试', '完成回归检查'],
          ['周五', '运维', '安排灰度上线'],
        ],
      },
    ],
  ],
];
export const library = entries.map(([id, group, label, when, title, blocks, variant = 'auto']) => ({
  id,
  group,
  label,
  when,
  title,
  blocks,
  variant,
  signature: blocks.map((b) => b.kind).join('+'),
}));
export const signatureOf = (s) => (Array.isArray(s?.blocks) ? s.blocks.map((b) => b?.kind).join('+') : '');
export function examplePage(asset) {
  const page = {
    prototype: 'compose',
    slots: {
      title: asset.title,
      eyebrow: asset.group + '示例',
      blocks: structuredClone(asset.blocks),
      source: '排版示例，内容仅供演示',
    },
  };
  if (routes[asset.id]) page.slots.blocks[0].geometry = routes[asset.id];
  return applyRecipe(page, asset);
}
// Only layout metadata is copied into a real slide. No operation infers new facts.
export function applyRecipe(page, asset) {
  const s = page.slots;
  if (
    !asset ||
    page.prototype !== 'compose' ||
    signatureOf(s) !== asset.signature ||
    s.locked ||
    s.canvasEdits?.items ||
    s.variant === 'plain'
  )
    return page;
  return {
    ...page,
    slots: {
      ...s,
      assetId: asset.id,
      variant: asset.variant,
      blocks: s.blocks.map((b, i) => ({ ...b, wide: !!asset.blocks[i].wide, primary: i === 0 })),
    },
  };
}
