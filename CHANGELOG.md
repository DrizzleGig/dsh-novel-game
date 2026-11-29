# CHANGELOG

## 0.2.0 — 2026-11-29

新增 KiriKiri / NScripter 两个 Galgame 引擎、Wolf RPG 文本抢救、剧情路线图与摘录失效标记。

### 新增

- **KiriKiri / KAG**：`.xp3` 归档（XP3 头、zlib/未压缩索引、File/info/data chunk；条目 zlib 解压）＋ `.ks` 剧本（label、文本行、`@jump/@call`、标签剥离、说话人「名字「…」/名字：…」）；散装 `.ks` 与归档内 `.ks` 都读。
- **NScripter / ONScripter**：`nscript.dat`（逐字节 XOR 0x84）与 `0.txt`/`*.nscript`；`*label`、`select` 选项、`goto/jumpf`、命令白名单（`bg/ld/play/…` 当演出指令跳过）；`.nsa` 记为不支持容器（通常只放图片/音频）。
- **Wolf RPG Editor（文本抢救）**：检测 `Data/`、`Data.wolf`、`Game.exe`；从 `Data/*.dat`/`*.mps` 里扫描可读文本段（UTF-16LE/UTF-8），标为低置信场景；默认不进可见范围与导出，需 `settings.includeLowConfidence=true`。
- **剧情路线图**：`game_routes` 工具 + 面板「路线图」；场景为节点，选项/跳转为边，标签解析为场景；未解析边单独计数，候选结局 = 无出边的场景。
- **摘录失效标记**：`game_pick` 列表对找不到的 `lineId` 标 `stale`（结构变化不再静默丢引用）。
- **低置信开关**：`includeLowConfidence` 控制 Wolf 抢救文本是否参与浏览/导出。

### 测试

- 18 项全过：新增 XP3 索引/条目、KiriKiri 解析、NScripter XOR 与选项、Wolf 抢救与低置信过滤、路线图、摘录 stale。

### 已知限制

- Wolf 只做文本抢救（`Game.dat` 常见加密，不破解）；`.nsa` 不解包。
- `.rpyc` 仍不反编译；KiriKiri 的 `[link]` 选项文本未单独建边（只做文本行与 jump）。
- 大 JSON 仍整文件解析（0.2.1 排流式 tokenizer）。

## 0.1.0 — 2026-11-29

首个可用版本：本地合法游戏副本的剧情/文本/设定解包，右栏六页面板，三件套单向导出。

### 新增

- **引擎适配器**
  - RPG Maker MV/MZ：`www/data` 与 `data` 双布局；地图事件、公共事件、战斗事件；101/401、105/405 消息块；102/402/403/404 选项分支；`\N[n]`/`\V[n]` 等控制符清洗；320 改名证据；231/241/250 媒体引用；355/356/655 计为未解析。
  - Ren'Py：明文 `.rpy` 的 label、`Character`、say、`menu`、`jump/call`、`scene/show`、`voice`；`.rpa`（RPA-2.0/3.0/3.2/4.0）受限 pickle 白名单解析；`.rpyc` 报未解析。
  - 通用文本嗅探：JSON/JSONL、CSV/TSV、PO、Yarn、Ink、TXT/MD、SRT；编码嗅探（UTF-8/UTF-16/GB18030/Shift-JIS/Big5）。
- **存储**：内容哈希分片 + `activeGeneration` 原子切换；旧代可读；JSONL 逐行容错；`sources.jsonl` 记哈希与状态。
- **增量**：只重解哈希变化的文件，未变化文件复用上一代分片；行 ID 由结构地址决定，文本变化不换 ID。
- **业务**：场景/台词/选项浏览、关键词检索、人物卡草稿、词条、同人准备篮、剧透边界、三件套导出。
- **Host 工具**：`game_status`、`game_list`、`game_detect`、`game_import`、`game_job_status`、`game_cancel_job`、`game_scenes`、`game_scene`、`game_search`、`game_characters`、`game_glossary`、`game_pick`、`game_export`。
- **右栏面板**：游戏库 / 解包 / 剧情 / 设定 / 检索 / 同人准备六页；导入进度轮询；长列表分页。
- **安全**：consent 同意闸；游戏目录只读；路径边界与 `realpath` 检查；导出剥离绝对路径；RPA 拒绝白名单外 opcode。

### 测试

- 13 项：三引擎探测与抽取、RPA 安全边界、隔离、增量与 ID 稳定、同意闸、未知引擎、后台任务、浏览/检索/人物/词条/摘录、导出快照、剧透边界。

### 已知限制

- 大 JSON 整文件解析（32MB 上限）；流式 tokenizer 排在 0.2.0。
- `.rpyc` 不反编译。
- 不模拟开关/变量；条件页并列展示为候选剧情。
- Unity / Godot / GameMaker 未支持。
- 真实 DSH 宿主逐页冒烟与真实游戏样本验收按工作区规则后置，当前以合成 fixtures 与组件/契约测试为准。
