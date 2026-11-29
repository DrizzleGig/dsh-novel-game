# CHANGELOG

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
