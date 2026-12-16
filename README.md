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
| [规范化开发流](packages/workflow-studio/) | 用依赖图拆分工作，设置需要人工审批的节点，导出进展报告 | `studio.workflow` |
| [任务看板](packages/task-board/) | 按项目和状态跟进任务，查看时间线、归档与工作报告 | `studio.task-board` |
| [知识库](packages/notes-library/) | 在本地目录中检索、编辑和关联笔记，预览附件 | `studio.notes-library` |
| [Excalidraw](packages/excalidraw/) | 从对话生成草图，在画布上继续编辑与导出 | `studio.excalidraw` |
| [PPT 工坊](packages/ppt-studio/) | 分阶段确认大纲、样式与试做页，生成本地演示文稿 | `studio.ppt-studio` |
| [防止电脑休眠](packages/keep-awake/) | 运行长任务时临时保持唤醒，设置结束时间与退出条件 | `studio.keep-awake` |

[查看当前发布版本与文件摘要](https://huangrx6.github.io/weave-plugins/registry.json)

## 构建和验证

使用 Node.js 24，从仓库根目录运行以下命令。构建目录直接使用已提交的离线界面资源。

```sh
git clone https://github.com/huangrx6/weave-plugins.git
cd weave-plugins
npm run build
npm test
```

- `catalog.json` 定义插件目录与预览。`packages/` 保存插件清单、扩展和技能，`src/` 保存界面源码，`previews/` 保存市场预览。
- 修改界面时先执行 `npm ci`，按需运行 `npm run build:workflow-ui`、`npm run build:notes-ui` 或 `npm run build:ppt-ui`。部分构建脚本会从相邻的 `../weave/node_modules` 解析 Vite 等依赖。
- 修改插件内容后同步递增插件及扩展清单版本，重新构建并测试。根目录的 `registry.json` 用于本地源，`site/` 是生成的 Pages 站点。合入 `main` 后，工作流会重建并校验 ZIP、图标、预览与注册表，然后部署。

## 信任边界

插件的自定义界面运行在受控的 `pi-ext://` iframe 中。扩展的 Node.js 代码在桌面主进程执行，可以访问本机资源。SHA-256 用来检查文件是否与清单一致，安装前仍须确认发布者可信。仓库更名后继续使用原插件 ID 和 `pi-studio.plugin.json`、`pi-studio.extension.json` 文件名，以便已安装的插件识别更新。

[MIT 许可](LICENSE)
