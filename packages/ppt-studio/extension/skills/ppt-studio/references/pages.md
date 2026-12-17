# 写入页面

每页用大纲原 id、prototype 和 slots。每页只讲一个判断，保留支撑材料。说明页用完整段落写清条件和原因。演讲提示写 notes。插件负责颜色、尺寸、具体坐标、版式与图片规格。下例仅示范字段，按当前材料填写。

```json
{
  "mode": "merge",
  "slides": [
    {"id":"p01","prototype":"cover","slots":{"title":"冷萃试销复盘","subtitle":"下一轮门店计划"}},
    {"id":"p02","prototype":"split","layout":{"variant":"right"},"slots":{"title":"午后补货","bullets":["记录门店售罄时间","调整下一批到货时间"]},"visuals":[{"id":"store","subject":"午后取餐台的冷萃咖啡","focus":"三只透明玻璃瓶","scene":"窗外是虚化的写字楼","subjectEn":"Cold brew on a café counter","detailsEn":"Three glass bottles, blurred offices outside"}]},
    {"id":"p03","prototype":"chart","slots":{"title":"日均销量对比","chartType":"col","categories":["办公区","社区"],"series":[{"name":"罐数","values":[36,21]}],"source":"试销台账"}}
  ]
}
```

| prototype | slots |
| --- | --- |
| cover | title，可选 eyebrow、subtitle、meta 和 rows 时间轴，每行 [时间,动作] |
| compose | title、blocks 数组，另可写 eyebrow、source、note |
| section | title、number、subtitle |
| statement | statement，可选 title、supporting |
| points | title、items 数组，普通要点 1–4 项，每项 heading、body。架构图最多 6 层，每层可写 nodes。分支图另写中心 heading。 |
| split | title、heading、bullets 文本数组或 body，至多 6 条 |
| stats | title、metrics 数组，1–4 项，每项 value、label、detail |
| chart | title、chartType 选 bar/col/line/pie/doughnut、categories、series，values 必须为等长数值数组，可选 stacked、takeaways |
| compare | title、columns 数组，2–3 列，每列 heading、points 文本数组，可选 tag、highlight |
| process | title、steps 数组，1–6 步，每步 step、heading、detail，交接图加 output，有时间点加 when |
| table | title、headers 文本数组、rows 等宽二维数组，每页最多 8 行，可选 note |
| quote | quote、author、role，逐句批注加 items |
| closing | title、subtitle、nextSteps 文本数组、contact |

## 节奏与版式

slots.rhythm 可选 brief、training、story。大纲用 visualSubject 写场景。生成页面时会按 id 继承，可用顶层 visuals 补充更完整的主体、动作和环境。示例中图框位置、推荐像素和拍摄要求会由插件补足。

```json
{"id":"p04","prototype":"compose","slots":{"rhythm":"training","title":"交班前先核对设备","blocks":[{"kind":"checks","primary":true,"rows":[["位置","楼层、房间和设备编号"],["状态","故障现象和发生时间"]]}]},"visuals":[{"subject":"交班同事一起检查空调","focus":"手指向空调面板的指示灯","scene":"门店二楼的办公室","details":"两位同事穿灰色工作服，接班人在纸上记录","camera":"从接班人的肩后近拍","lighting":"清晨侧窗光，保留设备纹理"}]}
```

网络关系、闭环、漏斗、金字塔与结构选择见[业务图设计](graphics.md)。

## 自由组合

可在同一页放 1–6 个独立组件。按阅读顺序给 blocks，每个组件必填 kind，可选 title、primary、wide。插件按字数、表格列宽、比例关系和可读字号选择左右分区或上下分区并递归排布。位置不足时重新分配组件宽度，必要时分组分页。无须自行计算坐标。

- quote、text、number 使用 text 字符串。
- list、checks、path 用 rows，每行 1–2 列。timeline 每行时间和事件，或时间、负责人和事件。layers 每行层名后接 1–5 个节点。
- 先判断关系。一个对象有多个观察维度，用 hub，title 写中心主题（建议 6 字内），rows 填 2–4 行 [维度,说明]。依据条件采取不同动作，用 decision，title 写问题，rows 填 2–3 行 [条件,对应动作]。角色之间传递成果，用 handoff，每行 [交出方,交付物,接收方]，最多 4 行，姓名和角色不重复写进中间列。还可用 tree 组织父子关系，title 写根节点，rows 填 2–6 行 [分组,子项]，同名分组合并。
- 同一张单据只完整展示一次。有准确列名或逐行查询需要才放表格。概念页可用中心图，案例页可用交接图，判断页可用分支图。组合与原文匹配的图，不为用图编造角色、条件和结果。练习页只给原题和评价方式，避免透露答案。
- 示例组合 {"kind":"handoff","rows":[["前台","报修单","工程师"],["工程师","维修记录","前台"]]} 和 {"kind":"decision","title":"复测通过吗","rows":[["通过","通知使用人"],["仍有故障","继续排查"]]}。
- bars 用 [名称,数值]，仅用同一口径的数、百分比或同分母计数。table 首行是表头。每项 rows 最多六行。

```json
{"prototype":"compose","slots":{"title":"步行时间与路线","blocks":[{"kind":"bars","title":"分钟","rows":[["老城","45"],["河岸","30"]],"primary":true},{"kind":"number","title":"节省","text":"15 分钟"},{"kind":"path","wide":true,"rows":[["出发","车站"],["沿河","步道"],["抵达","码头"]]}]}}
```

## 业务配图

图中的文字可单独修改。以下均为 slots 示例，按原始业务替换。箭头只表达已知的顺序。并列能力避免强加上下游关系。图旁或页底补一条影响决策的规则，用 note。标题与图内避免复述。

- quote 原话批注图用 items 给出 2–4 个原句短语 heading 及其追问 body。短语必须在 quote 中按顺序出现，保留原文。用短句，每条批注只讲一个缺口。
- process 时间线用 when 写时间，step 写负责人。2–5 步、至多 3 人。横向均匀排列表示先后，纵向折线表示换人。按材料列出时间，不能推测。
- points 分层架构图可容纳 6 层、每层最多 5 个节点。六层时每个节点尽量 6 字内，复杂约束可用相邻说明页展开。节点含全角竖线时分两行。3–4 层的图留出一列交代约束或职责。
- points 分支图由 heading 和普通 items 组成。适合用图说明同一业务对象需要满足的不同条件。不要和分层 nodes 混用。
- process 交接图上排写 3–5 个短动作，每个动作下方是责任人、具体操作与产出。每项操作 22 字内、产出 8 字内。角色不存在时省略 step。

```json
{"title":"报修服务由谁负责","items":[{"heading":"受理","nodes":["电话｜登记故障","前台｜核对地址"],"body":"客服确认报修人"},{"heading":"处置","nodes":["派单","到场检查","维修"],"body":"维修员记录结果"},{"heading":"验收","nodes":["现场试用","确认结果"],"body":"报修人确认后结单"}],"note":"未恢复使用时保持工单开放。"}
```

## 选版式

优先保留已有页面的手动版式。新页默认用 auto，只有明确需要时才写 layout.variant。

- 一句话能讲清的判断用 statement，statement 写结论，supporting 写证据。title 可省略，避免重复结论。引语用 quote 并核对原话。
- 数字可平等比较时用 stats 的 columns。要逐项解释时用 rows。只有第一个数字最重要时才用 focus。四项并列可用 grid。需要精确读数或比较趋势时用 table 或 chart。
- 并列观点用 points，步骤用 process，两种选择用 compare。连续出现相同版式时先检查段落是否重复，保留必要的同口径对照。
- cover 和 split 可以用 left、right、square 或 plain。组合、结论和结尾页可配图，缺少现成素材也可规划画面。仅使用材料中已有的眉标、来源和署名，不添加装饰性英文、版式名或页码。来源写入 source。

## 内页示例

陈述结论用 statement，比较数值用 stats，路线或执行步骤用 process。保持自动版式，让插件按风格决定图片、文字与坐标。连续几页换用不同的信息结构，口径相同的系列数据保留相同结构。

下面的模拟数据仅示范字段。优先保留用户提供的值、单位和口径。若有一个明确的核心指标，可给它设置 highlight。墨印与企业蓝图在主数字旁比较另外两项，只有非负数字且带相同单位时才画比例条。不同统计口径的数值不要放在同一组对比。

```json
{"prototype":"stats","slots":{"title":"试点店平均快了三分钟","metrics":[{"label":"试点前","value":"8 分钟"},{"label":"试点后","value":"5 分钟"},{"label":"用时降幅","value":"37.5%","highlight":true}],"source":"模拟订单记录"}}
```

- 员工培训用 process，步骤标题写动作，detail 写执行要点。手绘笔记的三个简短步骤如无需专属编号可省略 step，插件用地图、指南针和山峰串联。
- 两种方案用 compare，双方各写两到三项，保持维度顺序一致。不要为了对称编造缺失项。
- 短引语用 quote，给出作者和出处。长背景写进备注。内置摄影和水墨只做装饰，需要说明真实场景时另用 split 配合用户图片。

## 三种插画模板

- enterprise 的封面用两行以内的标题，每行建议不超过 10 个汉字。版本或材料类型放 eyebrow，受众和日期放 meta。企业或部门与页脚可写入 style.brand，如 `{"familyId":"enterprise","brand":{"name":"门店运营组","footer":"内部培训资料"}}`。只使用用户提供的品牌信息，缺省时留空。需要标志时在面板上传。
- anime 的 points 和短流程用分镜。每格写一个动作，3–4 格即可。sketch 的 points 会圈注编号，process 会分区记录步骤。勿在 heading 里重复编号。
- 企业自动封面使用原生文字和时间轴。另两种自动封面有离线底图。想保留底图就省略 visuals、imagePrompt、image 和 imageSide。场景能帮助理解时就写具体画面。图文页配图的画法和光影会跟随所选风格。

## 配图

按阅读需要，在 cover、split、compose、statement 或 closing 的页面顶层写 visuals。全稿不设配图数量。用 subject、focus、scene、details 讲清主体、环境、材质、动作。需要精确光影或镜头可写 lighting、camera。可用 focusX 指定焦点横向位置（0–100）。提供 subjectEn 和 detailsEn 用于英文版，指定镜头和光影时一并提供 cameraEn 和 lightingEn。不同页面保持产品外观与人物一致。换版后从 ppt_get_state 的页面 imagePlan 读取最新建议尺寸、构图、色彩、留白和光影。可用 ppt_create_visual 的 imagePrompt 补充描述或 localPath 导入用户指定的真实图片。不画 SVG，不要求用户付费生图，不生成假的数据截图。

修改第三页标题的示例为 `{"mode":"patch","slides":[{"slideIndex":3,"slots":{"title":"结论标题"}}]}`。先读取当前版本，修改时在请求顶层传入 expectedRevision。修改数组时提交完整数组。遇到错误时只修正报错的页，重新检查。

## 企业内页与授课时长

- 企业版内页的 eyebrow 用 2–8 字概括所在环节，如「案例研讨」。封面用 title，结尾的 nextSteps 用可以复制执行的短句。不要强制换行或自行绘制色块。
- 数值和标签分开。例 {"title":"试点后等待时间缩短","eyebrow":"试点观察","metrics":[{"label":"试点前","value":"15 分钟","detail":"午间 30 笔订单"},{"label":"试点后","value":"9 分钟","detail":"午间 30 笔订单"}],"source":"课堂模拟记录"}。同单位前后两数并列展示，插件计算比例。变化幅度与百分点须分清，缺口径就不推算。
- 练习用 split，heading 写可独立阅读的题干，bullets 写任务、时间和验收条件。已给原话时把原话放在本页，避免让学员回翻。表格首列放短字段，note 只留读表结论。流程每步 heading 是动作，detail 交代条件和产出，省略纯序号 step。
- 讲师备注在每页顶层 notes，首行「用时 N 秒」，下文换行写实际讲法。全稿检查 timing，missingPages 为缺预算页，differenceSeconds 为实际减目标的差值。修改备注用 patch，保留该页正文。不要把试做页总计当成全稿。
