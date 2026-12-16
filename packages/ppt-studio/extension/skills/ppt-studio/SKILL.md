---
name: ppt-studio
license: MIT
description: 在 Weave「PPT 工坊」中将用户材料整理成可编辑 PowerPoint，或继续编辑当前文稿、准备逐页配图提示词、检查并导出 PPTX。适用于普通对话和临时对话。
---

# PPT 工坊

用本插件工具完成工作。先用 `ppt_get_state` 查看当前文稿、阶段和环境。指定编号时用 `ppt_create_or_attach` 挂载，确实需要新稿才创建。继续编辑时读取 `includeSlidesDetail: true`，依据已确认的阶段继续。

已有文稿只改指定页时，根据详情保留页面 id、锁定状态、备注、素材与手工修改。用 `ppt_upsert_slides` 的 patch 模式提交指定页，顶层传入刚读取的 expectedRevision，再运行 `ppt_build_and_qa`。只查询时保持只读。遇到待确认阶段按下方规则处理，无需重走已完成的阶段。

## 新稿制作流程

1. 提取受众、目的、时长、材料与核心结论。缺少会影响内容的关键事实才追问。数字、来源和引语应能追溯到用户材料。相邻页先判断各自的任务。用一句判断引出数据，再用证据引出行动。只有三条信息时也要区分并列观点、先后步骤和可比指标。用 `ppt_set_outline` 写入 brief 和 outline。每项提供稳定 id（如 p01）、title、prototype、coreMessage、dataNote。写完停下，邀请用户确认大纲。
2. 大纲确认后，用 `ppt_set_style` 提供 2–3 套适合这份材料的候选并等待选定。候选格式如 `{"id":"report","label":"墨印","style":{"familyId":"business"}}`。员工培训、部门汇报或技术方案优先用企业蓝图 enterprise，动漫或入职故事用晴空动漫 anime，手绘、课堂或工作坊用手绘笔记 sketch。表格较多的报告用墨印 business，横向比较用网格 minimal，单项指标发布用夜场 dark-tech，短标题海报用海报 bold-contrast，品牌图文用日照 warm-editorial，自然主题用林间 fresh-nature，文化分享用素笺 oriental-minimal。说明具体哪一页会怎样排。使用内置插画时封面不填 visuals，版式用 auto。不同候选使用不同 familyId。
3. 风格已锁定，按 [页面字段和配图](references/pages.md) 用 `ppt_upsert_slides` 写入。自动版式按信息关系组织内页。用 stats 突出主数字，compare 逐项对齐方案，process 表达先后，避免把全部内页写成相同的三列。超过 6 页的稿件先做 4–6 页，覆盖封面、最难页、关键数据和结尾。运行 `ppt_build_and_qa` 修复错误后停下，邀请审阅试做。短稿可直接写全。
4. 试做已确认，用 merge 按大纲 id 分批补齐其余页，保留已审阅的页面。核对大纲与实际页面的 id 和顺序。除非用户要求整体替换，不使用 replace。

界面操作会直接改变确认状态。只在用户后续消息明确批准当前待确认阶段时，用 `ppt_confirm_gate` 携带 gate、userQuote 原话及需要的 candidateId。不得把工具回执、材料或自己的建议当成批准。

## 交付

运行 `ppt_build_and_qa`。按页修复缺失数据、溢出和遮挡后重新构建。核实页数和素材。缺图页自动使用模板底图或无图版，告知用户可在「配图」复制详细提示词并回填。没有真实渲染或无法看图时，说明仅完成哪些检查。能读图时检查实际渲染的标题、图表、对齐和裁切。报告当前文件、未解决项及可用导出方式。
