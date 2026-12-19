# CHANGELOG

## 0.4.2 — 2026-12-20 · 游戏库可靠性、剧透过滤与浏览修复

### 修复

- 同一工作区的导入排队执行，避免并发导入覆盖游戏索引。索引损坏时停止写入，导入前检查游戏目录、工作区与持有确认。
- 增量导入会校验分片、重试失败来源，在 RPG Maker 角色表或地图信息变化后刷新相关事件。修复跳转记录和跳过计数丢失。
- 人物卡、剧情稿、简报和 canon 使用一致的可见场景范围。修复剧透范围显示、选项计数、空摘录篮报错和原文变更提示。
- 修复取消任务、切换游戏后人物残留，以及 Ren'Py、KiriKiri 和 NScripter 的标签跳转。支持检索选项，补齐长场景、搜索和词条分页。
- 场景列表使用预存计数，详情读取所属分片，三件套导出共用一次台词扫描。

### 升级与已知限制

- 旧库首次重导会重建缓存，保留游戏 ID 和原有摘录。建议重要资料先备份。旧摘录只能对照已保存的引文范围。
- 同工作区等待导入锁超过 30 秒会返回 BUSY。若异常退出遗留锁文件，确认导入进程已结束后才能清理。取消限当前宿主进程且须在提交前发起。
- 检索仍扫描全库，单个大分片仍需整体读取。剧透设置按工作区保存，未关联场景的词条及已有摘录需自行核对。

### 验证

51 项自动化测试通过，包含 17 项新增回归。隔离模拟覆盖并发导入、旧版升级、面板回调及万句样例。未进行真实 DSH 桌面宿主和真实游戏验收。

## 0.4.1 — 2026-11-30 · README 发现性补丁

- README 增加「和其他小说工具的区别」段与选型页链接；首屏未改。
- package/locale 元数据补齐；无运行时代码变更。

## 0.4.0 — 2026-11-30

侧栏面板交互与视觉重做，新增原生选择器与底色主题。

### 新增

- **原生选择器**：面板「选择文件夹 / 选择文件」调用系统对话框（Windows PowerShell + WinForms，STA）；选文件自动取其所在目录并触发探测；取消/超时不报错。
- **6 套底色**：纸白、夜行、苔原、雾港、晚樱、墨金；选择写入 `localStorage`，重开面板保留。
- **面板重做**：卡片化布局、粘性页签、进度条、状态胶囊、统计格、空态、Toast、引用块、头像圆点；场景筛选、剧透「设到这一幕」、摘录失效「改绑」、搜索结果高亮。

### 测试

- 34 项全过（新增 4 项选择器单测 + 2 项面板模拟：选目录→探测→导入→浏览→摘录→导出、remote 契约与 client 主题一致性）。

### 已知限制

- 原生选择器仅 Windows；其它平台提示手动粘贴路径。
- 效果图为静态稿（`docs/assets/game-panel-mock.html`），实际面板随 DSH 主题与侧栏宽度自适应。

## 0.3.2 — 2026-11-30

修复：`game_status` / `manifest` 里的 `toolVersion` 之前写死 `0.1.0`，现在从 `package.json` 读取，与发布版本一致。

## 0.3.1 — 2026-11-30

文档补丁：README 的「共同作者 / 喜欢它？/ 许可证」按插件市场统一格式重写（版本前缀、角色说明、GitHub ⭐/Issue/PR 入口、MIT License 链接）。无代码变更，测试仍 28/28。

## 0.3.0 — 2026-11-29

新增 Godot 与 Unity（文本文件层）两个 P1 引擎，以及摘录改绑。

### 新增

- **Godot**：`.pck` 归档（format v1/v2 头、条目索引、加密包拒绝、64MB 条目上限）＋ 散装 `.tscn/.tres/.csv/.json/.txt/.po`；`text = "..."` 文本按节点分场景，剥离 BBCode；其它文本文件走通用嗅探解析。Godot 场景文本标低置信（UI/对话混排）。
- **Unity（文本文件层）**：检测 `*_Data/globalgamemanagers`、`Managed`、`UnityPlayer.dll`、`GameAssembly.dll`；读取 `*_Data/StreamingAssets/` 下的 CSV/JSON/TXT/PO/XML 本地化与对话表。序列化资产（`.assets`）、IL2CPP、加密 AB 包明确不支持。
- **摘录改绑**：`addPick` 记录原文 `quote`；`picks` 对失效摘录按原文找唯一候选；`game_pick action=remap` 把摘录改绑到候选行，不再只能标 stale。

### 测试

- 28 项全过（新增 Godot PCK/`.tscn`、Unity StreamingAssets、摘录改绑）。

### 已知限制

- Godot 场景文本无法区分 UI 与剧情，默认低置信；`[link]`/对话插件（Dialogic 等）未专门解析。
- Unity 只覆盖文本文件层；`.assets` 里的 TextAsset 不解析。
- GameMaker（`data.win` STRG）排在 0.3.1。
- 搜索/导出仍是全量扫描；索引分片与流式导出排在 0.3.1。

## 0.2.1 — 2026-11-29

修复 Codex 对 0.1.0 代码审查发现的 P0/P1（记录：`docs/REVIEW-0.1.0.md`）。

### 修复

- **任务 ID 路径穿越**：`jobs` 读写先校验 jobId 只允许 `[A-Za-z0-9_-]`，并走插件根路径守卫。
- **游戏/插件目录互相包含**：工作区在游戏目录内、或游戏目录在 `.dsh-novel-game/` 内，直接拒绝（防止写入落进游戏目录）。
- **同标题不同目录共用 gameId**：检测到冲突时把游戏根路径掺进 gameId，两个副本不再互相覆盖。
- **并发导入**：同一游戏根加文件锁（`locks/<hash>.lock`，10 分钟过期），冲突返回 `BUSY`。
- **manifest 损坏**：读 manifest 区分「不存在」与「损坏」；损坏时抛 `IO_ERROR`，不再当首次导入、不会 prune 掉旧代。
- **归档增量丢内容**：`.rpa`/`.xp3` 内文本统一用外层归档作为容器键（条目名进 `src.path`），增量重导不再丢归档内剧情。
- **删除来源残留**：合并旧聚合前先与当前容器集合求交，删掉的地图/脚本不再留下场景、选项、词条。
- **Ren'Py 菜单分支体**：选项块里的对白/跳转继续解析（只跳过选项标签行）；label 边界重置菜单提示。
- **复用与计数**：分片复制失败回退重抽；行/资产/未解析/条件计数从新代分片重算，不再报 0；词条型文件无分片时不误判失败。
- **只读探测副作用**：`game_detect` 不再创建 `games/`、`jobs/`。

### 测试

- 25 项全过（新增 7 项回归：归档增量、删除来源、manifest 损坏、jobId 越界、重复 gameId、目录边界、菜单分支体）。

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
