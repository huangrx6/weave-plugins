# 如何选择设计资产和复杂图

先确认业务关系，再选择对应结构。需要目录时调用 `ppt_get_state`，参数 `{"includeDesignLibrary":true}`。返回 designLibrary，每项的 when 解释用途，signature 按顺序列出组件。无需向用户询问内部 ID。

## 从关系到组件

| 材料表达的关系 | kind 与输入 | 应保留的事实 |
| --- | --- | --- |
| 多入口、共享依赖、异步回调 | network，每行 [起点,终点] | 一行一条真实有向边。相同名称是同一节点 |
| 父子归属 | tree，title 是根，每行 [分组,子项] | 只表示包含关系，不画调用 |
| 分层建设 | layers，每行 [层名,节点,节点…] | 有明确分层、没有明确调用时使用 |
| 工作反复迭代 | cycle，title 是环心，每行 [环节,动作] | 最后一项确实回到第一项 |
| 条件逐步收窄 | funnel，每行 [阶段,通过条件] | 表示筛选顺序。要比较数量或转化率时另用 bars 或 chart |
| 上层目标由底层支撑 | pyramid，每行 [层名,说明] | 自上而下写。面积不编码数量 |
| 人与人传递成果 | handoff，每行 [交出方,交付物,接收方] | 需要写交付物时别简化成一条依赖边 |
| 不同情况对应不同动作 | decision，title 写问题，每行 [条件,动作] | 分支条件与处理方式一一配对 |

network 支持 1–16 条关系、至多 12 个节点，节点名最多 14 字。不可自连、重复边或把收发方向倒置。不要把同一系统一会儿叫订单服务、一会儿叫订单中心。只知道系统清单时不要臆造调用。cycle、pyramid、funnel 各支持 3–5 项。事件不重复用 path，普通并列关系用 list、hub 或 checks。

## 三种可执行输入

只复用结构。业务名称、数值、阶段、输入与输出都要来自当前材料。assetId 可省略，使用时 slots.blocks 的类型与顺序必须匹配目录。可在大纲阶段用 dataNote 记下关系与图形选择。

```json
{"id":"arch","prototype":"compose","slots":{"title":"两类入口共用同一身份服务","rhythm":"brief","assetId":"shared","blocks":[{"kind":"network","primary":true,"rows":[["网页","身份服务"],["移动端","身份服务"],["身份服务","用户目录"],["身份服务","审计服务"]]}]}}
```

```json
{"id":"review","prototype":"compose","slots":{"title":"复查结果进入下一轮质检","rhythm":"training","blocks":[{"kind":"cycle","title":"抽检闭环","rows":[["抽样","选取待检批次"],["核查","记录不合格项"],["跟进","确认整改结果"],["复查","按复发情况调整抽样范围"]]}]}}
```

```json
{"id":"screen","prototype":"compose","slots":{"title":"候选项目如何进入试点","blocks":[{"kind":"funnel","rows":[["初筛","满足申报条件"],["评估","通过项目评审"],["试点","取得资源确认"]]}]}}
```

## 评分与修复

- 让插件计算坐标。不要写 geometry、路径、SVG、分数或样例图。只有内容相同的候选方案才可直接比较设计分。
- 优先处理构建错误和真实断行，再看 designScores 的 reasons、components、variant 以及 designSuggestions。分数只用于排序。无错误时，不要为提高几分反复重写材料。
- 架构图挤压时先尝试把同页的长说明移到备注，给主图通栏。必要时使用顶层 layout.variant 的 columns 横向或 rows 纵向。节点太多时按子系统拆分，保留跨系统的接口节点和方向。
- 文字与配图冲突时，保留事实和来源，调整构图。图片还没生成时仍交付 prompt。修改已有组件时按 id 用 patch 传完整 blocks，不覆盖锁定页、现有图片或用户的画布修改。
