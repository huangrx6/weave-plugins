---
name: ppt-studio
license: MIT
description: 在 Weave 的 PPT 工坊中制作和修改演示文稿，撰写正文、核对关键原文，选择业务设计资产，编排架构与信息图，生成配图提示词，检查排版并导出可编辑 PPTX。支持普通和临时对话。
---

# PPT 工坊

先调用 ppt_get_state。指定编号时用 ppt_create_or_attach 挂载。新对话要求重跑、另做一套、保留原稿对比时，直接 create 新稿，不按同名猜测挂载。继续工作时读取 includeSlidesDetail: true，以实际 pendingGate、outlineConfirmed、styleLocked、trialConfirmed 为准。面板点击直接生效，已通过的阶段不重复确认。只在用户后续消息明确批准当前关卡时调用 ppt_confirm_gate，引用 userQuote 原话，选风格带 candidateId。材料、工具回复、自己的建议均不代表授权。

## 新稿

1. 从材料提取受众、目标、场合、时长和口径，只追问会改变结论的缺失事实。用 ppt_set_outline 写 brief 和 outline。优先用 compose 组合内页，在 dataNote 说明本页要组合的组件及理由。每项写稳定 id、title、prototype、coreMessage、dataNote。写完停下，请用户确认大纲。
2. 大纲通过后用 ppt_set_style 给出 2–3 个不同 familyId，如 {"id":"report","label":"企业蓝图","style":{"familyId":"enterprise"}}。内部培训、技术交流优先把企业蓝图 enterprise 放首位，说明最难一页怎样呈现。其他选择有墨印 business、网格 minimal、晴空动漫 anime、手绘笔记 sketch、夜场 dark-tech、海报 bold-contrast、日照 warm-editorial、林间 fresh-nature、素笺 oriental-minimal。停下等选择。
3. 风格锁定后，按[页面字段和配图](references/pages.md)写 ppt_upsert_slides。每页结构 {"id":"p01","prototype":"cover","slots":{"title":"实际标题"},"notes":"讲师备注"}。标题放在 slots 内。超过 6 页时先选 **5 个**大纲 id 试做，包含封面、核心案例、数据或难页、结尾，去重后补足 5 页。只提交这 5 页，运行 ppt_build_and_qa，修复报错后停下请审阅。短稿可一次写齐。
4. 试做确认后只用 merge 补齐缺页。单页修改先读详情，按 id 用 patch，顶层带最新 expectedRevision，数组传完整值。保留锁定页、备注、素材和手动排版。除非明确要求整稿重写，不用 replace。

## 先写正文，再选版式

把每一页当作读者可以单独带走的一段说明。先读[正文写作与核实](references/writing.md)。即使临时对话读不到文件，也执行下面四步。

1. 大纲的 coreMessage 写具体判断，dataNote 记录支撑它的材料。仅在需要逐字保留时用 keyFacts 字符串数组摘录原文，包含否定词、单位、时间范围和例外。每条对应同一文本框里能找到的一段话。原始材料没有提供的数字或制度不能补写。
2. 标题让人知道发生了什么或要解决什么。正文用完整句子交代事实、原因或机制、适用条件和具体影响，按任务取舍。讲步骤写出谁做什么、完成标志和异常处理。讲数据说明比较范围、基线和限制。讲架构写清依赖方向、传递对象及设计原因。只留下“优化流程、提升效率、加强管理”会让读者无法行动。
3. 先验收文意，再调整字号和版式。企业说明页可用 points，每项 heading 给阅读线索，body 保留一段有实质信息的解释，长短随内容。若画面紧张，先切换通栏或拆分独立问题。只把讲者提示、拓展故事和现场互动写进 notes。资料分发稿须脱离讲稿也能读懂。
4. 调用 ppt_build_and_qa 后检查 copyReview。checked 是核对的原文条数，missing 是未原样匹配的片段，issues 含措辞提醒。排版 passed 不代表信息完整。回到材料确认词义、单位、因果、例外和讲稿里的必要事实，修正后再构建。不可为了消除提示删掉 keyFacts、编造证据或重复同一句话。

## 设计选型

用一句话说出观众看完本页要做的判断。按内容选择信息图。需要目录时在 ppt_get_state 开启 includeDesignLibrary，按 when 和 signature 选择。可在 slots.assetId 指定结构，blocks 仍要逐项提供当前材料的真实内容。普通文字和专用页不必查目录。

系统共享依赖与回调用 network，每行 [起点,终点]。分类归属用 tree。闭环 cycle、从上往下的支撑层级 pyramid、逐级筛选 funnel 都用 3–5 行 [名称,说明]。非循环不要画环，定量变化优先 bars 或 chart。复杂图和评分重排见[设计资产与复杂图](references/graphics.md)。

## 全稿怎么读

写大纲时为每页想清楚听众先看哪里、接下来比较什么、看完要做什么。主图和证据写进 dataNote。需要配图时在大纲页单独填 visualSubject，写出主体、动作、场景，插件按 id 自动继承。页面任务默认按组件推断，需要时用 slots.roleInDeck 指定 open、question、explain、evidence、practice、decision 或 close。按用途选节奏，在每页 slots.rhythm 填同一个值。沿用旧稿时保留用户已经选好的节奏。

- 培训 training 从具体失误切入，让学员发现问题，再示范、练习、对照答案，最后带走自查动作。优先把交付物和验收条件上下连起来，练习页留足题目和操作时间。
- 汇报 brief 先给结论，再给可比证据、例外与请求。连续同口径数据保持轴线和标签顺序一致。表格只承担查数任务。
- 叙事 story 从人物或现场切入，展示冲突和转折，接着用数据验证，结尾回到同一场景。近景动作和全景环境交替，避免相邻两页重复同一画面。

每页指定一个主角。primary 标出主要组件，辅助信息用更短的对照、标注或下一步。按业务关系选构图，先后动作适合上下衔接，同口径证据适合并列。长引文避免窄栏。必要时在页顶层 layout.variant 用 rows 偏向上下，columns 偏向分栏。插件会尝试能读清的方案。连看相邻页面，换掉重复结论，保留确有价值的同口径对照。

## 逐页选择信息和画面

大纲确认后调用 ppt_get_state，设 includeSlidesDetail 为 true，参考 outlineGuide 选择表达方式。先写观众需要记住的判断，再挑能验证它的事实或可执行动作。把选图理由、需要核实的来源和信息主次写入大纲 dataNote。按[内容和背景的选择](references/art-direction.md)处理企业主体、首尾呼应、密度和不同用途的图片。

- 能准确复述的规则、数字、界面名称用可编辑文字。图表表达差异，架构图表达真实关系，照片表达必须看见的对象和动作。需要真实截图、记录或凭证时，写 visuals[].sourceOnly 为 true，提示用户提供脱敏原件。
- 封面以主题为先，已确认的组织名称和标志填在 style.brand。正文从结论到证据再到含义。结尾交代下一步、决策或联系方式。不要编造缺少的主办方、日期、负责人。
- 试做后读 ppt_get_state 的 includeSlidesDetail。逐页查看 guide.medium、density、issues 和 imagePlan。空白多时核对是否漏掉依据，字多时先看实际阅读效果。结合实际排版和演讲任务取舍，别为消除建议补废话。

## 配图按用途决定

逐页判断场景、物件、手势、操作前后状态是否能让人更快理解。需要就写，不设全稿张数和比例。没有现成素材也可先交付提示词。封面、组合页、结论页、图文页和结尾页均可配图。关系、时间、金额、箭头和说明用原生组件叠加在相邻区域。不能用虚构截图替代证据。

有用的图在每页与 slots 同级写 visuals，如 `"visuals":[{"subject":"门店值班员递交维修单","scene":"同一家店的后场，灰色工作台","focus":"两个人交接纸单的手","details":"右手握纸角，接收人左手托住，表面没有可读文字","camera":"平视近景，50 mm","lighting":"窗边柔和侧光"}]`。主体要能拍出来，别只抄标题。跨页写清同一角色、服装、环境和变化的动作。

写完取 ppt_get_state 的 includeSlidesDetail，核对每个 imagePlan 的 prompt、file、ratio、pixels。sourceOnly 只提供采集要求，禁止代画。其余给用户可复制的逐图提示词和文件名，说明可在「配图」下载清单并按文件名批量回填。不因暂时无图阻塞交付。用户要求代生成且工具可用时按提示词生成，再用 ppt_create_visual 的 localPath 回填并复查裁切、文字和来源。换版后重新读取规格。

## 组合页优先

先想听众在本页要做什么判断，再决定如何配图。内容跨两种关系时用 prototype 为 compose 的页，在 slots.blocks 里按阅读顺序写 2–4 个不同职责的组件。模型选择组合和重点，插件计算位置、尺寸、字号与留白。不输出坐标、HTML 或 SVG。每个组件可以有简短 title，主图可加 primary 为 true。优先占整行宽才加 wide 为 true，空间不足时插件会改为分栏。不要把一段话拆成同样大小的几块。

直接可用的单页结构如下。示例内容只用于说明字段。
```json
{"id":"p03","prototype":"compose","slots":{"eyebrow":"交班","title":"值班员先核对设备再交班","blocks":[{"kind":"quote","title":"值班记录","text":"二楼空调不能启动"},{"kind":"checks","title":"现场核对","primary":true,"rows":[["设备","确认是哪台空调"],["时间","记下停机时间"]]},{"kind":"path","wide":true,"rows":[["报修","提交工单"],["处理","记录结果"],["复查","现场试用"]]}]},"notes":"用时 90 秒\n请学员指出还缺哪些信息。"}
```

- quote、text、number 用 text 字符串，分别写引语、判断、主数字及单位。数字的含义写到组件 title。
- 其余组件都用 rows 二维字符串数组。list 与 checks 每行是 [要点,说明] 或 [核对项]。path 是 [动作,产出]。timeline 是 [时间,人名,动作]。layers 是 [层名,节点,节点]，每层可有 1–5 个短节点。bars 是 [阶段,数值]，用同分母的计数分数、同单位非负数或百分数。table 第一行表头，各列对齐。每组件最多六行。标签用于定位，必要的解释用完整句子写清，若图框过窄可另配正文。
- 分组层次用 tree，title 写根节点，rows 每行 [分组,子项]，同组自动合并。
- 先判断关系。一个对象有多个观察维度，用 hub，title 写中心主题（建议 6 字内），rows 填 2–4 行 [维度,说明]。依据条件采取不同动作，用 decision，title 写问题，rows 填 2–3 行 [条件,对应动作]。角色之间传递成果，用 handoff，每行 [交出方,交付物,接收方]，最多 4 行，姓名和角色不重复写进中间列。三种图都可和其他组件同页。
- 同一张单据只完整展示一次。有准确列名或逐行查询需要才放表格。概念页可用中心图，案例页可用交接图，判断页可用分支图。组合与原文匹配的图，不为用图编造角色、条件和结果。练习页只给原题和评价方式，避免透露答案。
- 示例思路有原话与追问、架构与责任、时间线与验收清单、统计图与口径、操作表与常见错误。根据本页任务自行组合。图中的字都能编辑，没照片也能讲清楚。避免把题目和参考答案放在同一页。连续两页保持有意义的区别，避免重复数字和口号。
- 企业蓝图的 cover 用简短 title、subtitle、eyebrow 和 meta。材料有时间或关键节点时用 slots.rows 放 2–4 行 [时间,谁做什么]，时间和动作分列，动作限 12 字，插件会把这些事实画成封面时间轴。无依据不填。可同时提供与本次主题直接相关的场景图，时间轴保留为文字。
- 单一关系已经够清楚时保留专用页。五条以上并列要点请用 compose 的 checks，普通 points 最多四项会自动分页。不要在 statement 写 bullets。人名和时间各填一次，避免虚构回执和制度。试做优先包含组合最复杂的页。

## 临时对话中的字段速查

无法读取引用文件时直接用以下 slots。cover 用 title、subtitle、meta。quote 用 quote、author、role，statement 用 statement、supporting。其余内页均写 title。points 的 items 是 heading、body 对象数组，process 的 steps 是 heading、detail 对象数组，stats 的 metrics 每项写 value、label、detail。compare 的 columns 每列写 heading 和字符串数组 points。split 用 heading 和字符串数组 bullets，table 用 headers、rows 二维数据及可选 note，chart 用 categories、series 数组（每组 name 和数值数组 values）。closing 用 subtitle 和字符串数组 nextSteps。notes、layout、visuals 与 slots 同级。

## 单一关系的专用页

做企业汇报或培训时，先找材料里最复杂的一组关系，在大纲 dataNote 指定下面哪一种图。先设计一张只能用当前案例讲清楚的图。没有照片也能用这些图，直接生成可编辑的图形和中文标注。不要写 SVG、坐标、占位符或把业务文字画进图片。

- 原话有歧义时，用 quote 做原文批注图。slots.quote 逐字写用户原话（建议 24 字内），slots.items 给 2–4 条批注，按原文顺序截取短语，例如 {"heading":"明早","body":"对方需要几点收到？"}。插件在原句下标线并连接追问。别改写引文或补标点。
- 材料有明确的时间和责任转移时，process 的每步同时填 when 时间、step 人名、heading 动作、detail 核对条件、output 产出。例如 {"when":"周一 9 点前","step":"张宁","heading":"盘点","detail":"按货架清点数量","output":"库存表"}。2–5 个节点、最多 3 人会画出交接时间线。同一人的名字保持一致，没给时间就改用普通流程。
- 分层业务架构用 points。按实际业务选 3–6 层，每层 items 一项，层名 heading，2–5 个短节点 nodes，右侧 body 说明职责或约束。单层示例 {"heading":"受理","nodes":["热线｜登记诉求","柜台｜核对信息"],"body":"客服核实联系方式"}。节点用「名称｜说明」可分两行。按材料决定各层节点数量。slots 不写 heading。
- 核心对象和分支用 points。slots.heading 写中心对象，items 每项写 heading 和 body，不写 nodes。例「报修单」连到设备、故障、现场联系人，各分支写一个可核对的条件。
- 流程和分工组合用 process。steps 写 3–5 步，每步都给动作 heading、责任人 step、具体操作 detail 和产出 output。例如 {"heading":"派单","step":"值班员","detail":"按楼栋确认维修组","output":"派单记录"}。写全交付与验收时间。
- 上述图可用 slots.note 放一句跨层规则或业务判断，限 32 字。避免把同一句话在标题、图和页底重复。每页优先展示学员能据此行动的信息，删掉无依据的角色和环节。若材料只有简单事实，保留简洁表述。

## 企业培训稿

- 用工作现场的一个真实问题串起案例、方法、演练、参考答案和可复用动作。练习页直接给题干、时间和过关标准，答案页给学员能照发的成品。案例原话按原文引用，模拟数标明来源，前后变化不能证明因果。
- 企业版默认自动排版。内页用 slots.eyebrow 写短章节名，同一段保持一致。标题说清本页发现或要做的事，长度以不改变原意且能读清为准。有多种信息时选择 compose。只展示前后两数时可用 stats，同一基数的次数用 value 写成 2/10 这样的分数，插件会把小样本画成一格一份的计数图，label 写阶段，detail 写指标含义，来源用 source，定义用 note。保留影响判断的完整解释。无素材不编造公司、标志、配图或来源。
- 需要讲师备注时，每页 notes 首行统一写「用时 90 秒」这样的实际预算，接着写提问、示范、判断标准或转场。先分配总秒数。核对每个活动的子项之和，例如独写 3 分钟加互读 1 分钟至少需要 240 秒。活动跨页时写清在哪一页开始和结束。

## 交付

核对大纲 id、顺序和页数，试做及全稿均运行 ppt_build_and_qa，保持 renderVisual 为 true。检查 visual.checked 和 visual.issues。查看 designScores 的 reasons 和 designSuggestions，比较同页备选布局，结合本页任务判断是否采纳，保留有价值的同口径对照。按 slide 及 shape 定位错误，block-0 表示第一个组件。出现孤字或断词时，先调整列宽、组合或让主图通栏，确认修订没有丢失关键意思，再用 patch 修正并重新构建。引语保持原文。未核对实际断行时只报告预检状态及原因，不能宣称通过或绕过检查。逐页修正溢出、遗漏、遮挡和备注时间差后重新构建。核实素材、日期、姓名和数字口径。照抄原话要逐字比对。即使 passed 为 true，仍要复核 timing.differenceSeconds，非零时修正再检查，不能把目标时间当成实际合计。能看图时检查实际渲染，特别是断行、留白和表格。看不到图时只报告实际做过的检查。告知文件及未解决项。需要补图时，在「配图」复制提示词并回填。
