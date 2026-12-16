# Excalidraw for Weave

从工具栏打开「我的画板」即可创建和编辑白板，无需先打开聊天。聊天中生成的图也会出现在这里，旧画板沿用原有文件。

- 「最近」按打开时间排列，「全部」按修改时间排列。可切换缩略图与列表，按名称或 ID 搜索，或筛选「AI 绘制」。每页显示 24 块画板。
- 编辑时点左上角「← 画板」返回列表。点名称可重命名，回车保存，Esc 取消。
- 在「画板外观」中选择跟随应用、浅色或深色，调整背景和网格。可导出 PNG、SVG、可编辑的 `.excalidraw` 文件，或复制图片。
- 点卡片或列表行旁的复制图标即可复制 `boardRef="…"`。粘贴到搜索框可定位画板，也可粘贴或拖到目标线程的输入框。编辑器的「在聊天中引用画板」菜单也提供「复制画板 ID」。ID 在重命名后保持不变，删除后失效。
- 「新建临时对话」只预填新草稿，不自动发送。插件不会替换已打开的输入框内容。
- AI 修改、导入替换与版本恢复前会为已有内容保留快照，保留最近 8 版。手动编辑自动保存，不逐笔生成快照。

需要 Weave **0.0.13 或更新版本**。从聊天自动排版需要本机 **Python 3.10+**。画布编辑器、逐笔动画与场景校验完全打包在插件自身的 `extension/ui/` 与 `extension/scene.mjs` 中，通过 Studio 的通用沙箱视图协议 `tool.view`（`pi-ext://`）加载，不与主应用前端耦合。

## 安装

- **插件市场**。在「能力中心 → 插件目录 → 浏览市场」进入「官方精选」，安装 **Excalidraw**。
- **本地安装**。在「能力中心 → 插件目录 → 本地安装」选择含 `pi-studio.plugin.json` 的插件目录，或选择 `.pi-plugin.zip` 包。

安装后从启动台的「插件」组选择 **Excalidraw**，也可以在输入框执行 `/excalidraw`。

## 使用

- **新建**。在启用 Excalidraw 工具的线程或对话中说「画一张横向架构图，客户端请求 API，API 读取数据库」。插件会将新图保存到「我的画板」，不会切换你正在编辑的画板。
- **查找**。可以说「列出名字带登录的画板」。`excalidraw_list` 分页返回画板名称、ID 和修改时间。启用工具后，AI 可以按 ID 读取和编辑本机画板，无需事先绑定聊天。
- **继续绘图**。给出名称或粘贴画板 ID，再说「加一个缓存节点，连到 API」。`excalidraw_read` 读取指定画板，`excalidraw_draw` 使用同一 ID 和最新版本修改。版本冲突需要重读。
- **接着手改**。绘制完成后，可在画布上调整形状、文字和连线。使用「导入与导出 → 可编辑画板」保存可编辑副本。

画布支持架构图、依赖图、流程图、状态图、时序图（`sequence`）、拓扑图和思维导图共 7 类技术图。重启后可直接从画板列表继续编辑。画布数据由 Studio 单独管理，安装包只分发代码、技能和资源。

## 导入与技能

| 来源 | 打开方式 |
| --- | --- |
| `.excalidraw` | 在画布工具栏选择「导入 .excalidraw」。替换已有内容前会显示确认。 |
| Mermaid | 在工具栏选择「从 Mermaid 导入」，粘贴支持的 Mermaid 图形并插入到画布。 |
| `.drawio` | 在 Draw.io 中编辑。需要在工具面板继续时，可用同一份规格生成 `.excalidraw` 版。 |

随包的 [`diagram-authoring`](extension/skills/diagram-authoring/SKILL.md) 与上游 `agent-skills` 仓库同名同源，包含完整脚本、参考文档、7 类标准样例与跨后端 `.excalidrawlib` 图标支持：
- **布局与正交路由**：集成 Gansner Network Simplex 紧凑分层、段级 Brandes-Köpf 四向对齐、菱形紧凑折行与三顶点分流、同通道零交叉轨道排序、低割边多阶段自动折栏，以及 Excalidraw 原生 `elbowed: true` + `fixedSegments` 锁定正交路由（拖动节点不散架）。
- **视觉层级与多后端对齐**：三档语义边线宽、分支/长边标签贴近起点、不透明区域标题底板、画布感知图标题换行与无框 `shape: "icon"`；同步支持原生 `type: "sequence"` 时序图（Excalidraw / draw.io / Mermaid 三后端同源，含自调用与跨生命线净空避让）。
- **同步方式**：聊天工具直接调用包内的 `emit_excalidraw.py`，与命令行生成共用规格、配色、图标、排版和校验；包内保留 Draw.io（含非矩形真实形状锁定子图标、参数化沿边标签与 PNG `IEND` 幂等修复）和 Mermaid 后端，后续用上游目录覆盖同步（保留 `LICENSE`）后在插件仓库根目录运行 `npm run build && npm test` 即可完成封装。

聊天绘图走 Studio 本地工具和事件接口，安装后可直接使用。官方编辑器在 Studio 内运行，绘图无需连接 Excalidraw MCP 或 Excalidraw 网站。

## 包结构

```text
excalidraw/
├── pi-studio.plugin.json
├── README.md
├── LICENSE
├── assets/
│   ├── icon.png
│   └── EXCALIDRAW-LICENSE
├── extension/
│   ├── pi-studio.extension.json
│   ├── extension.mjs
│   ├── scene.mjs
│   ├── diagram-authoring.mjs
│   ├── diagram.mjs
│   ├── integrity.json
│   ├── ui/                    # 独立构建的前端静态产物与 Excalidraw 字体资源
│   └── skills/diagram-authoring/
│       ├── SKILL.md
│       ├── scripts/
│       ├── references/
│       └── examples/
```

`extension.mjs` 提供 `excalidraw_list`、`excalidraw_read`、`excalidraw_draw` 和 `scene` 数据源（支持 `invoke('save', ...)`）。`scene.mjs` 负责画布结构校验；`diagram-authoring.mjs` 调用随包的技能排版引擎；`diagram.mjs` 处理连接到现有对象的节点与连线。整个目录可以复制出来单独安装。

## 校验与打包

在 weave-plugins 仓库根目录运行以下命令。构建会更新完整性清单，生成本地目录和 `site/dist` 下的安装包。

```sh
npm ci
npm run build:excalidraw-ui
npm run build
npm test
```

## 许可

插件代码和随包技能均使用 MIT 许可。包内图标来自 Excalidraw。分别见 [插件许可](LICENSE)、[技能许可](extension/skills/diagram-authoring/LICENSE) 和 [Excalidraw 许可](assets/EXCALIDRAW-LICENSE)。
