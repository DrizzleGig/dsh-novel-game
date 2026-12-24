# dsh-novel-game

[![npm version](https://img.shields.io/npm/v/dsh-novel-game.svg)](https://www.npmjs.com/package/dsh-novel-game)
[![License: MIT](https://img.shields.io/npm/l/dsh-novel-game.svg)](https://github.com/DrizzleGig/dsh-novel-game/blob/main/LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/DrizzleGig/dsh-novel-game.svg?style=social)](https://github.com/DrizzleGig/dsh-novel-game/stargazers)

**把本地游戏里「玩家能看到的剧情、文本、设定」整理成可通读、可检索、可摘录的同人 canon 依据。**

DSH 插件：Host 工具 + 右侧栏六页面板。只处理你自己合法持有的本地游戏副本；游戏目录全程只读；只写 `<workspace>/.dsh-novel-game/`。

## 它能做什么

- **选目录**：原生「选择文件夹 / 选择文件」按钮，选完自动探测；也可以直接粘贴路径。
- **6 套底色**：纸白 / 夜行 / 苔原 / 雾港 / 晚樱 / 墨金，选择保存在本地，重开面板仍保留。
- **认引擎**：RPG Maker MV/MZ、Ren'Py（含 `.rpa` 归档）、以及任意目录的通用文本嗅探（JSON/CSV/PO/Yarn/Ink/TXT）。
- **读剧情**：按场景读对话、旁白、选项与跳转；每条文本带来源指针（文件 + 结构地址），能回查。
- **查设定**：人物卡草稿（出场、首现、代表台词）、物品/技能/敌人/UI 词条。
- **攒依据**：把关键台词收进同人准备篮，加批注与标签。
- **交出去**：导出 `story.md`（可直接给 `dsh-novel-fanfic` 用 `/fic import` 导入）、`canon.json`、`brief.md` 三件套。

## 它不做什么

- 不解析完整游戏代码、不反编译着色器/引擎运行时；只抽「玩家可见内容」。
- 不解密图片/音频、不复制素材、不生成缩略图（0.2.0）。
- 不做盗版下载、不绕过 DRM/在线验证、不处理手游/联机/抽卡的服务端内容。
- 不写其它 `.dsh-novel-*/` 目录；与 fanfic/kit 只做单向导出。

## 安装

```bash
npm i dsh-novel-game
```

在 DSH 里启用插件并选择工作区后，点击「游戏」打开右侧栏。

## 快速开始

**面板**。选择工作区后，点击新会话输入框上方或已有会话标题栏的「游戏」，也可以从右栏的「游戏剧情」打开。选择本地游戏目录，探测后勾选「我合法持有该游戏副本」，点击「导入」。任务页可以查看进度或请求取消。点库中的游戏直接打开剧情。

**为一章准备参考**。在「检索」搜台词，或在「设定」点人物引文，核对高亮原句及上下文。点「摘录」快速收下，也可用「加批注」记录写作意图和标签。在「摘录」页勾选本章需要的引文，填入写作目标，预览并复制。插件不会自动发送给模型。写作目标和勾选只在当前面板中保留，已保存的摘录、批注和标签留在本地。

- 单条摘录最多保留 120 字，查看完整上下文可点「查看原句」。完全相同的摘录和批注只保存一次。已失效或原文已变化的摘录不可勾选。
- 「剧透到此」按场景序号限制整个工作区。在限制范围内无法核实的摘录会隐藏，恢复全部剧情后可重新检查。未关联场景的词条仍可能含后续信息。
- 「导出三件套」按游戏当前可见范围导出资料，不受准备篮勾选影响。只想带走选中的引文时请用「复制参考」。

**对话**：

```text
帮我看看 D:\Games\某游戏 的剧情，整理成能写同人的资料。
```

模型会依次调用 `game_detect` → `game_import`（需要 `consent: true`）→ `game_job_status` → `game_scenes` / `game_search` / `game_characters` → `game_export`。

## 支持引擎

| 引擎 | 状态 | 能拿到 |
|---|---|---|
| RPG Maker MV / MZ | 0.1.0 | 地图/公共/战斗事件的对白与选项、角色/物品/技能/敌人/系统词条、图片与 BGM 引用 |
| Ren'Py | 0.1.0 | 明文 `.rpy` 的 label、Character、say、menu、jump/call、scene/show、voice；`.rpa` 内文本条目 |
| 通用文本嗅探 | 0.1.0 | JSON/CSV/PO/Yarn/Ink/TXT/SRT 里的对话候选（低置信，需核对） |
| KiriKiri / KAG | 0.2.0 | `.xp3` 归档 + 散装 `.ks`：label、对白、`@jump/@call`、标签剥离 |
| NScripter / ONScripter | 0.2.0 | `nscript.dat`（XOR）/`0.txt`：对白、`select` 选项、`goto/jumpf`；`.nsa` 报不支持 |
| Wolf RPG Editor | 0.2.0（文本抢救） | `Data/*.dat` 里可读文本段；低置信，默认不显示/不导出 |
| Godot | 0.3.0 | `.pck`（v1/v2）与散装 `.tscn/.tres/.csv/.json/.txt`；`text = "..."` 按节点分场景 |
| Unity | 0.3.0（文本文件层） | `*_Data/StreamingAssets` 下的 CSV/JSON/TXT/PO 本地化与对话表 |
| GameMaker | 暂不支持 | — |

`.rpyc` 编译脚本在 0.1.0 不解反编译：会出现在覆盖率报告里并提示用 `unrpyc` 或提供明文脚本。

## 数据与边界

```text
<workspace>/.dsh-novel-game/
  library.json
  games/<gameId>/
    manifest.json          # 引擎、指纹、覆盖率、consent、activeGeneration
    generations/<gen>/     # 内容哈希分片 + scenes/choices/glossary 聚合
    picks.jsonl            # 同人准备篮
    exports/               # story.md / canon.json / brief.md
```

- 游戏目录只读，不修改、不移动。
- 导出物不含本机绝对路径。
- 同一路径重导入复用 `gameId`；改一句台词不会变成新游戏；结构位置不变的行 ID 保持稳定，摘录不会丢。
- 导入前必须确认「本地合法持有」；没有确认会返回 `CONSENT_REQUIRED`。

## 工具

| 工具 | 作用 |
|---|---|
| `game_status` / `game_list` | 状态与游戏列表 |
| `game_detect` | 只探测不写入 |
| `game_import` / `game_job_status` / `game_cancel_job` | 后台导入与进度 |
| `game_scenes` / `game_scene` | 场景列表 / 场景台词与选项 |
| `game_routes` | 剧情路线图（节点/边/候选结局） |
| `game_search` | 台词、选项与词条检索 |
| `game_characters` / `game_glossary` | 人物卡草稿 / 词条 |
| `game_pick` | 同人准备篮（add / list / remap 改绑失效摘录） |
| `game_export` | 导出三件套 |

## 开发

```bash
npm test        # node --test test/*.test.mjs
npm run check
node test/panel.edge.mjs  # 可选的无头 Edge 点击测试
```

浏览器测试使用 Node 24、Microsoft Edge 和本地可解析的 `react`、`react-dom`、`esbuild`、`playwright-core`、`@deepseek-ai/dsh-session`、`@deepseek-ai/dsh-typert-protocol`，可通过 `NODE_PATH` 指定测试依赖目录。设置 `GAME_UI_SHOTS` 可保存截图。测试在临时工作区调用真实插件服务，模拟宿主插槽、Typert 返回包装、系统选框及剪贴板。运行插件无需这些额外的浏览器测试依赖。

## 已知限制（0.5.0）

- 大 JSON 目前整文件解析（有 32MB 上限）。
- `.rpyc` 不反编译；`.rpa` 只支持受限 pickle 子集（白名单外拒绝）。
- 不模拟 RPG Maker 的开关/变量；条件页并列展示为候选剧情，不声称实际游玩顺序。
- Wolf RPG 只做文本抢救（`Game.dat` 常见加密，不破解）；NScripter 的 `.nsa` 不解包。
- KiriKiri 的 `[link]` 选项没有单独建边。
- Godot 场景文本分不清 UI 与剧情（低置信）；Unity 只覆盖 StreamingAssets 文本层；GameMaker 未支持。
- 搜索与导出仍需扫描全库，场景详情读取所属分片。

## 和其他小说工具的区别

- game 管本地合法游戏副本的剧情 canon；fanfic 管原著文本 canon；idole 管明星/CP 公开资料。
- 三者是不同资料来源，不互相替代；game 只读游戏目录，不提供游戏本体或盗版源。
- **选型页**：<https://drizzlegig.github.io/dsh-novel-kit/>

## 共同作者

[@MiyueWinter](https://github.com/MiyueWinter) —— 文案、测试、设计与开发。

## 喜欢它？

如果「游戏剧情解包」帮你把游戏里的剧情、文本和设定读出来了，欢迎在 [GitHub](https://github.com/DrizzleGig/dsh-novel-game) 点亮 ⭐，也欢迎 [Issue](https://github.com/DrizzleGig/dsh-novel-game/issues) 或 [PR](https://github.com/DrizzleGig/dsh-novel-game/pulls)。

## 许可证

MIT License，见 [LICENSE](./LICENSE)。
