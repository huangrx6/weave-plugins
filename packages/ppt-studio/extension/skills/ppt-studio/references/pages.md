# 写入页面

每页用大纲原 id、prototype 和 slots。每页只讲一个判断，保留支撑材料。长解释写 notes。插件负责颜色、尺寸、具体坐标、版式与图片规格。下例仅示范字段，按当前材料填写。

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
| cover | title，可选 eyebrow、subtitle、meta |
| section | title、number、subtitle |
| statement | statement，可选 title、supporting |
| points | title、items 数组，1–4 项，每项 heading、body |
| split | title、heading、bullets 文本数组或 body，至多 6 条 |
| stats | title、metrics 数组，1–4 项，每项 value、label、detail |
| chart | title、chartType 选 bar/col/line/pie/doughnut、categories、series，values 必须为等长数值数组，可选 stacked、takeaways |
| compare | title、columns 数组，2–3 列，每列 heading、points 文本数组，可选 tag、highlight |
| process | title、steps 数组，1–6 步，每步 step、heading、detail |
| table | title、headers 文本数组、rows 等宽二维数组，每页最多 8 行，可选 note |
| quote | quote、author、role |
| closing | title、subtitle、nextSteps 文本数组、contact |

## 选版式

优先保留已有页面的手动版式。新页默认用 auto，只有明确需要时才写 layout.variant。

- 一句话能讲清的判断用 statement，statement 写结论，supporting 写证据。title 可省略，避免重复结论。引语用 quote 并核对原话。
- 数字可平等比较时用 stats 的 columns。要逐项解释时用 rows。只有第一个数字最重要时才用 focus。四项并列可用 grid。需要精确读数或比较趋势时用 table 或 chart。
- 并列观点用 points，步骤用 process，两种选择用 compare。连续出现相同版式时先检查段落是否重复，保留必要的同口径对照。
- cover 和 split 可以用 left、right、square 或 plain。没提供图片线索时省略 visuals。仅使用材料中已有的眉标、来源和署名，不添加装饰性英文、版式名或页码。来源写入 source。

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
- 三种模板的自动封面均有离线底图。想保留底图就省略 visuals、imagePrompt、image 和 imageSide。用户指定主图时再写相应画面。图文页配图的画法和光影会跟随所选风格。

## 配图

只有需要图片的 cover 或 split 才写 1–2 条 visuals。用 subject、focus、scene、details 讲清主体、环境、材质、动作。需要精确光影或镜头可写 lighting、camera。可用 focusX 指定焦点横向位置（0–100）。提供 subjectEn 和 detailsEn 用于英文版，指定镜头和光影时一并提供 cameraEn 和 lightingEn。不同页面保持产品外观与人物一致。换版后从 ppt_get_state 的页面 imagePlan 读取最新建议尺寸、构图、色彩、留白和光影。可用 ppt_create_visual 的 imagePrompt 补充描述或 localPath 导入用户指定的真实图片。不画 SVG，不要求用户付费生图，不生成假的数据截图。

修改第三页标题的示例为 `{"mode":"patch","slides":[{"slideIndex":3,"slots":{"title":"结论标题"}}]}`。先读取当前版本，修改时在请求顶层传入 expectedRevision。修改数组时提交完整数组。遇到错误时只修正报错的页，重新检查。

## 企业内页与授课时长

- 企业版内页的 eyebrow 用 2–8 字概括所在环节，如「案例研讨」。封面用 title，结尾的 nextSteps 用可以复制执行的短句。不要强制换行或自行绘制色块。
- 数值和标签分开。例 {"title":"试点后等待时间缩短","eyebrow":"试点观察","metrics":[{"label":"试点前","value":"15 分钟","detail":"午间 30 笔订单"},{"label":"试点后","value":"9 分钟","detail":"午间 30 笔订单"}],"source":"课堂模拟记录"}。同单位前后两数并列展示，插件计算比例。变化幅度与百分点须分清，缺口径就不推算。
- 练习用 split，heading 写可独立阅读的题干，bullets 写任务、时间和验收条件。已给原话时把原话放在本页，避免让学员回翻。表格首列放短字段，note 只留读表结论。流程每步 heading 是动作，detail 交代条件和产出，省略纯序号 step。
- 讲师备注在每页顶层 notes，首行「用时 N 秒」，下文换行写实际讲法。全稿检查 timing，missingPages 为缺预算页，differenceSeconds 为实际减目标的差值。修改备注用 patch，保留该页正文。不要把试做页总计当成全稿。
