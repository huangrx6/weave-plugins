<img src="website/assets/weave-mark.svg" width="48" alt="Weave">

# Weave Plugins · 织序插件

> **织散为序，延展其器。**
> *Weave scattered threads into order — extend the workbench with craft.*

[插件市场](https://huangrx6.github.io/weave-plugins/) · [Weave 桌面端](https://github.com/huangrx6/weave) · [Weave Skills](https://huangrx6.github.io/weave-skills/) · [Weave MCPs](https://github.com/huangrx6/weave-mcps) · [开发手册](https://huangrx6.github.io/weave/plugin-dev.html)

这里维护 Weave 的官方插件、安装包和目录。打开桌面端的 **能力中心 → 插件目录**，检查插件说明、来源与权限，再选择安装。旧版客户端可手动添加以下官方源。

```text
https://huangrx6.github.io/weave-plugins/registry.json
```

## 按任务选择插件

| 插件 | 用途 | 稳定标识 |
| --- | --- | --- |
| <img src="packages/task-board/assets/artwork.webp" width="54" alt=""> [任务看板](packages/task-board/) | 快速添加与批量更新任务，查看今日进度、归档与工作报告 | `studio.task-board` |
| <img src="packages/notes-library/assets/artwork.webp" width="54" alt=""> [知识库](packages/notes-library/) | 在本地目录中检索、编辑和关联笔记，预览附件 | `studio.notes-library` |
| <img src="packages/excalidraw/assets/artwork.webp" width="54" alt=""> [Excalidraw](packages/excalidraw/) | 搜索收藏本地画板，引用到聊天继续绘图，恢复历史并导出 | `studio.excalidraw` |
| <img src="packages/ppt-studio/assets/artwork.webp" width="54" alt=""> [PPT 工坊](packages/ppt-studio/) | 选择模板，直接编辑幻灯片、对比 AI 修改并导出 | `studio.ppt-studio` |
| <img src="packages/keep-awake/assets/artwork.webp" width="54" alt=""> [防止电脑休眠](packages/keep-awake/) | 全局开关、定时唤醒和电源保护 | `studio.keep-awake` |

**确认插件是否已更新**　从[线上目录](https://huangrx6.github.io/weave-plugins/registry.json)找到上表中的插件 ID，对照桌面端显示的版本。若目录已有新版本，在「插件目录」刷新来源并查看更新。桌面端与插件独立发布，安装桌面更新后仍可单独检查插件。

## 控制中心与插件配图

防止电脑休眠可在控制中心直接操作。任务看板、知识库、Excalidraw 和 PPT 工坊在右侧展示近期内容，打开条目后进入悬浮窗。

- 知识库、任务看板、Excalidraw 和 PPT 工坊的空状态复用各自的高清插画。知识库可直接打开本地文件夹，关闭全部标签后可从空白页快速打开或新建笔记。
- 插件可在包内提供 `assets/artwork.webp`（最大 256 KiB）。构建时会将配图写入安装包，并为在线目录生成带版本号的 `artwork` 地址，供插件目录、详情和网站使用。
- `pi-studio.plugin.json` 中的 `icon` 指向同一张插画的小尺寸 PNG。标签页和菜单使用图标，未提供配图或图片加载失败时也会回退到图标。深浅色预览截图仍由 `media` 提供。

## 开发与发布

在 [`dev`](https://github.com/huangrx6/weave-plugins/tree/dev) 上开发插件、预览市场页面并联调。合入 [`main`](https://github.com/huangrx6/weave-plugins/tree/main) 前，先[核对差异](https://github.com/huangrx6/weave-plugins/compare/main...dev)。推送到 `main` 会触发 [Publish Plugin Registry](.github/workflows/publish-registry.yml)，自动构建插件包、运行测试并将 `site/` 部署到 GitHub Pages。

| 要修改的内容 | 维护位置 |
| --- | --- |
| 市场页面与常见问题 | [website/](website/) |
| 目录信息与预览图 | [catalog.json](catalog.json) 和 [previews/](previews/) |
| 插件清单、扩展和技能 | [packages/](packages/) |
| 插件界面源码 | [src/](src/) |

## 构建和验证

使用 Node.js 24，从仓库根目录运行以下命令。构建目录直接使用已提交的离线界面资源。

```sh
git clone --branch dev https://github.com/huangrx6/weave-plugins.git
cd weave-plugins
npm run build
npm test
```

- 构建后打开 `site/index.html` 预览。根目录的 `registry.json` 指向本地插件，`site/registry.json` 指向待部署的 ZIP。目录由构建脚本生成，请在源文件里修改描述和版本。
- 修改界面时先执行 `npm ci`，用 `npm run typecheck` 检查源码，按需运行 `npm run build:notes-ui`、`npm run build:ppt-ui` 或 `npm run build:excalidraw-ui`。
- 修改画图技能或工具后，用 Python 3.10+ 环境执行 `node --test tests/diagram-authoring/boards.test.mjs`，验证七类图的创建、检索与读取。
- 修改插件包时同步更新插件及扩展清单版本，重新构建并核对完整性清单。仅修改市场文案时，核对插件版本和 ZIP 摘要保持不变。

## 信任边界

插件的自定义界面运行在受控的 `pi-ext://` iframe 中。扩展的 Node.js 代码在桌面主进程执行，可以访问本机资源。SHA-256 用来检查文件是否与清单一致，安装前仍须确认发布者可信。仓库更名后继续使用原插件 ID 和 `pi-studio.plugin.json`、`pi-studio.extension.json` 文件名，以便已安装的插件识别更新。

[MIT 许可](LICENSE)
