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
| <img src="packages/notes-library/assets/artwork.webp" width="54" alt=""> [知识库](packages/notes-library/) | 管理本地笔记与项目资料，关联多个仓库，预览项目主页和 AGENTS.md | `studio.notes-library` |
| <img src="packages/asset-library/assets/artwork.webp" width="54" alt=""> [素材库](packages/asset-library/) | 按分类、比例和透明度查找已有图片，导入、比较变体并跨项目复用 | `studio.asset-library` |
| <img src="packages/excalidraw/assets/artwork.webp" width="54" alt=""> [Excalidraw](packages/excalidraw/) | 搜索收藏本地画板，引用到聊天继续绘图，恢复历史并导出 | `studio.excalidraw` |
| <img src="packages/ppt-studio/assets/artwork.webp" width="54" alt=""> [PPT 工坊](packages/ppt-studio/) | 选择模板，直接编辑幻灯片、对比 AI 修改并导出 | `studio.ppt-studio` |
| <img src="packages/keep-awake/assets/artwork.webp" width="54" alt=""> [防止电脑休眠](packages/keep-awake/) | 全局开关、定时唤醒和电源保护 | `studio.keep-awake` |

**确认插件是否已更新**　从[线上目录](https://huangrx6.github.io/weave-plugins/registry.json)找到上表中的插件 ID，对照桌面端显示的版本。若目录已有新版本，在「插件目录」刷新来源并查看更新。桌面端与插件独立发布，安装桌面更新后仍可单独检查插件。

## 控制中心与插件配图

防止电脑休眠可在控制中心直接操作。任务看板、知识库、素材库、Excalidraw 和 PPT 工坊在右侧展示近期内容，打开条目后进入悬浮窗。

- 知识库、任务看板、Excalidraw 和 PPT 工坊的空状态复用各自的高清插画。知识库可直接打开本地文件夹，关闭全部标签后可从空白页快速打开或新建笔记。
- 插件可在包内提供 `assets/artwork.webp`（最大 256 KiB）。构建时会将配图写入安装包，并为在线目录生成带版本号的 `artwork` 地址，供插件目录、详情和网站使用。
- `pi-studio.plugin.json` 中的 `icon` 指向同一张插画的小尺寸 PNG。标签页和菜单使用图标，未提供配图或图片加载失败时也会回退到图标。深浅色预览截图仍由 `media` 提供。

## 开发与发布

在 [`dev`](https://github.com/huangrx6/weave-plugins/tree/dev) 上开发插件、预览市场页面并联调。合入 [`main`](https://github.com/huangrx6/weave-plugins/tree/main) 前，先[核对差异](https://github.com/huangrx6/weave-plugins/compare/main...dev)。[Publish Plugin Registry](.github/workflows/publish-registry.yml) 在所有分支推送和 PR 上检查类型、看板构建产物、插件测试、七类绘图样例和浏览器交互。只有 `main` 推送或在 `main` 手动运行且验证通过后，才会把本次验证的 `site/` 部署到 GitHub Pages。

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
- 修改界面时先执行 `npm ci`，用 `npm run typecheck` 检查源码，看板脚本在 [src/task-board-ui](src/task-board-ui) 维护，用 `npm run build:task-ui` 生成并一同提交 `extension/ui/*.js`。其他界面按需运行 `npm run build:notes-ui`、`npm run build:assets-ui`、`npm run build:ppt-ui` 或 `npm run build:excalidraw-ui`。
- 用 `npm run test:browser` 回归市场下载区、画板、任务看板、防休眠、素材库和知识库面板。测试加载已构建的界面，使用临时数据和模拟宿主，不会改变电脑的休眠设置。安装依赖后运行 `npx playwright-core install --only-shell chromium`，也可用 `CHROMIUM_PATH` 指定本地 Chromium。
- 用 `npm run benchmark:notes` 在临时目录生成一万篇测试笔记，检查目录覆盖、正文命中，并统计 20 次查询的 P50 和 P95。测试结束后移除临时数据。
- 修改画图技能或工具后，用 Python 3.10+ 环境执行 `node --test tests/diagram-authoring/boards.test.mjs`，验证七类图的创建、检索与读取。
- 修改插件包时同步更新插件及扩展清单版本，重新构建并核对完整性清单。仅修改市场文案时，核对插件版本和 ZIP 摘要保持不变。

## 可选的本机使用统计

任务看板、知识库、素材库、Excalidraw 和防休眠默认不收集统计。需要排查问题时，可在仓库根目录按插件开启。以任务看板为例，其他插件将 `task-board` 换成 `notes-library`、`asset-library`、`excalidraw` 或 `keep-awake`。

```sh
npm run metrics -- task-board enable
npm run metrics -- task-board status
npm run metrics -- task-board disable
npm run metrics -- task-board clear
```

开启后重新加载插件。关闭即时停止计数，清空仅删除统计。默认读取已安装插件目录 `~/.weave/data/plugin-data/studio.<插件名>/studio.<插件名>/`，也可以在命令末尾指定开发环境的插件数据目录。

`local-metrics.sqlite` 只保存开关与累计次数，留在本机，不上传。包括各 AI 工具成功及报错次数、面板操作报错次数、建议与采纳或忽略次数、AI 实际写入与撤销次数。取消写入等被工具拒绝的请求也计入报错。计数不含时间、输入、返回内容、错误消息和会话标识。清空统计或跨时间段处理旧记录后，采纳与撤销次数可能涉及之前的操作。

## 发布签名和权限说明

提供访问声明的插件在各自的 `access.json` 描述文件、网络和系统操作。构建时会合并扩展清单中的宿主权限，写入注册表并展示在市场下载区。声明供用户审阅，实际访问控制由宿主与操作系统负责。

签名使用 Ed25519，覆盖 `site/registry.json` 的原始字节，包括每个 ZIP 的路径、大小、SHA-256 和权限说明。分离签名文件为 `site/registry.json.sig`。首次启用时，将发布者认可的 PEM 公钥保存为仓库根目录的 `registry-public.pem`，将对应的 PKCS#8 PEM 私钥配置为 GitHub Actions 的 `WEAVE_REGISTRY_SIGNING_KEY`。私钥仅在主分支的签名步骤中传入。仓库不保存私钥。

- 只配置其中一项、密钥不匹配或包校验失败时，签名步骤会中止发布。两项都未配置时，工作流给出未签名警告并保持原发布流程。
- 本地签名在构建后执行 `node scripts/registry-signature.mjs sign site ./registry-public.pem`，签名密钥通过同名环境变量传入。
- 验证已下载的注册表、签名和对应的 `dist/` 目录时，执行 `node scripts/registry-signature.mjs verify site /path/to/trusted-public.pem`。公钥须通过独立可信渠道预先确认。缺少签名时该命令将失败。

配套 Weave 桌面端从发行包内置公钥或环境变量 `PI_STUDIO_OFFICIAL_PLUGINS_PUBLIC_KEY` 读取可信 PEM 公钥。配置后，官方目录和磁盘缓存均须验签，安装前还会核对包大小、摘要、插件 ID、版本和发布者。未配置公钥的桌面端会标记签名未验证。安装预览从包中读取访问声明，并单独列出扩展申请的宿主权限。

在 Weave 主仓库完成桌面构建后，运行 `node scripts/qa/qa-plugin-registry.mjs ../weave-plugins/site studio.task-board studio.notes-library studio.excalidraw studio.keep-awake`，可用临时密钥和独立用户目录验证安装预览与篡改拒绝。运行 `node scripts/qa/qa-plugin-scenes.mjs ../weave-plugins/packages/excalidraw`，可验证七类图从绘图工具到桌面画板的转换。

在主仓库运行 `node scripts/qa/qa-plugin-generation.mjs ../weave-plugins`，可用桌面端同版本的任务运行器验证待办提取、去重和防休眠释放。脚本在内存中模拟模型回复和电源接口，使用临时任务库。

## 版本记录

[任务看板](packages/task-board/CHANGELOG.md) · [知识库](packages/notes-library/CHANGELOG.md) · [Excalidraw](packages/excalidraw/CHANGELOG.md) · [防止电脑休眠](packages/keep-awake/CHANGELOG.md)

更新版本时可以在对应文件顶部用 `## 版本号` 写给用户看的说明。若未填写，提交版本变更后在完整的 Git 仓库运行 `npm run build`，构建会按插件目录和界面源码的提交记录补齐缺少的版本，保留已有说明。请核对并提交生成的记录。每个 ZIP 都包含该插件的版本记录。

## 信任边界

插件的自定义界面运行在受控的 `pi-ext://` iframe 中。扩展的 Node.js 代码在桌面主进程执行，可以访问本机资源。SHA-256 用来检查文件是否与清单一致，安装前仍须确认发布者可信。仓库更名后继续使用原插件 ID 和 `pi-studio.plugin.json`、`pi-studio.extension.json` 文件名，以便已安装的插件识别更新。

[MIT 许可](LICENSE)
