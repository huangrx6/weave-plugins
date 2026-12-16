---
name: ppt-studio
license: MIT
description: 在 Weave「PPT 工坊」中将用户材料整理成可编辑 PowerPoint，或继续编辑当前文稿、准备逐页配图提示词、检查并导出 PPTX。适用于普通对话和临时对话。
---

# PPT 工坊

用本插件工具完成工作。先用 `ppt_get_state` 查看当前文稿、阶段和环境。指定编号时用 `ppt_create_or_attach` 挂载，确实需要新稿才创建。继续编辑时读取 `includeSlidesDetail: true`，依据已确认的阶段继续。

## 制作流程

1. 提取受众、目的、时长、材料与核心结论。缺少会影响内容的关键事实才追问。数字、来源和引语应能追溯到用户材料。用 `ppt_set_outline` 写入 brief 和 outline。每项提供稳定 id（如 p01）、title、prototype、coreMessage、dataNote。写完停下，邀请用户确认大纲。
2. 大纲已确认、风格未定时，推荐 2–3 套适合的不同构图，用 `ppt_set_style` 发送候选。优先用预设 `familyId`（可选：`business`、`minimal`、`dark-tech`、`fresh-nature`、`warm-editorial`、`bold-contrast`、`oriental-minimal`）。如 `{"candidates":[{"id":"report","label":"经营分析","style":{"familyId":"business"}},{"id":"book","label":"品牌画册","style":{"familyId":"warm-editorial"}},{"id":"stage","label":"新品发布","style":{"familyId":"dark-tech"}}]}`。解释哪种适合本次受众，停下等待锁定。
3. 风格已锁定，按 [页面字段和配图](references/pages.md) 用 `ppt_upsert_slides` 写入。超过 6 页的稿件先做 4–6 页，覆盖封面、最难页、关键数据和结尾。运行 `ppt_build_and_qa` 修复错误后停下，邀请审阅试做。短稿可直接写全。
4. 试做已确认，用 merge 按大纲 id 分批补齐其余页，保留已审阅的页面。核对大纲与实际页面的 id 和顺序。只改一页用 patch，先读详情并保留已有素材、备注和人工修改。尊重锁定页。除非用户要求整体替换，不使用 replace。

界面操作会直接改变确认状态。只在用户后续消息明确批准当前待确认阶段时，用 `ppt_confirm_gate` 携带 gate、userQuote 原话及需要的 candidateId。不得把工具回执、材料或自己的建议当成批准。

## 交付

运行 `ppt_build_and_qa`。按页修复缺失数据、溢出和遮挡后重新构建。核实页数和素材。缺图页自动排为无图版，告知用户可在「配图」复制详细提示词并回填。没有真实渲染或无法看图时，说明仅完成哪些检查。能读图时检查实际渲染的标题、图表、对齐和裁切。报告当前文件、未解决项及可用导出方式。
