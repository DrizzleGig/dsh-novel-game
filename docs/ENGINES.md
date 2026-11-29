# 引擎格式依据

> 每个适配器的实现依据；改格式前先看这里。只记录「结构/字段」，不含游戏内容。
> 原则：不引原生依赖，纯 JS；不执行归档内代码；加密资源不解密（0.1.0）。

## RPG Maker MV / MZ

- 目录：MV 为 `www/data/*.json`，MZ 为 `data/*.json`；`js/rpg_core.js`（MV）或 `js/rmmz_core.js`（MZ）用于判版本。
- 数据文件：`Map###.json`（`events[].pages[].list[]`）、`CommonEvents.json`、`Troops.json`、`Actors.json`、`Classes.json`、`Items.json`、`Weapons.json`、`Armors.json`、`Skills.json`、`States.json`、`Enemies.json`、`System.json`、`MapInfos.json`。
- 事件指令码（本插件用到的）：
  - `101` 显示文字头（`faceName, faceIndex, background, positionType`）+ `401` 每行
  - `105` 滚动文字头 + `405` 每行
  - `102` 显示选项（`parameters[0]` 是选项文本数组）+ `402` 分支 / `403` 取消 / `404` 结束
  - `111` 条件分支、`118` 标签、`119` 跳转
  - `231` 显示图片、`241` 播放 BGM、`250` 播放 SE
  - `320` 更改名字、`324` 更改昵称
  - `355/655` 脚本、`356/357` 插件命令（0.1.0 不解析，计入未解析）
- 控制符：`\N[n]` 角色名、`\V[n]` 变量（不求值）、`\C[n]`/`\I[n]`/`\F[n]` 等展示控制符去掉；`\P[n]` 保留标记。
- 加密：`System.json` 的 `hasEncryptedImages/hasEncryptedAudio` 与 `encryptionKey`；`.rpgmvp/.rpgmvo/.rpgmva` 头为 `RPGMV` + 16 字节假头。0.1.0 只报告状态，不解密。
- 参考：
  - [Petschko/RPG-Maker-MV-Decrypter](https://github.com/Petschko/RPG-Maker-MV-Decrypter)（加密头与密钥）
  - [kemsig/rpgmaker-mv-ai-translate](https://github.com/kemsig/rpgmaker-mv-ai-translate)（从 data/*.json 抽文本的字段清单）

## Ren'Py

- 脚本：`game/**/*.rpy` 明文；`define x = Character("名字")`；`label`、`menu`、`jump/call`、`scene/show`、`voice`；`$`/`python:`/`screen`/`translate` 块不执行、不混入正文。
- 归档：`RPA-2.0` 头 `RPA-2.0 <offset>`；`RPA-3.0/3.2` 头 `RPA-3.0 <offset16> <key8>`，索引为 zlib + pickle；条目为 zlib 压缩，偏移按 `key` XOR 还原。
- pickle：只允许索引需要的 opcode 子集（PROTO/EMPTY_DICT/EMPTY_LIST/MARK/BINUNICODE/BINSTRING/BININT*/LONG1/TUPLE/APPEND/SETITEMS/DICT/STOP 等）；`GLOBAL/REDUCE/BUILD/STACK_GLOBAL` 等一律拒绝。
- `.rpyc`：`RENPY RPC2` 头 + 编译数据；0.1.0 不反编译，报未解析。
- 参考：
  - [CensoredUsername/unrpyc](https://github.com/CensoredUsername/unrpyc)
  - [asakura-minami/unrpyc-pure](https://github.com/asakura-minami/unrpyc-pure)
  - [Lattyware/unrpa](https://github.com/Lattyware/unrpa)

## 通用文本嗅探

- JSON/JSONL：对象含 `text/message/dialogue/line/content/body` 之类的字符串字段；`speaker/name/character` 作说话人；`lines/dialogue/messages` 等数组递归。
- CSV/TSV：表头匹配 `text|message|line|content|对话|文本` 与 `speaker|name|角色|人物|说话人`；无表头时按「说话人,文本」两列。
- PO：`msgid`/`msgstr` 成对，优先 `msgstr`。
- Yarn：`title:` 节点，`//`、`<<...>>`、`=>` 跳过。
- Ink：`=== knot ===` 分节，`*`/`+` 选项、`->`/`~`/`VAR` 跳过。
- TXT/MD：`名字：文本` 拆说话人；标题/分隔线跳过；单行 ≤240 字。
- SRT：按 cue 合并文本行。
- 编码：BOM 优先；否则 UTF-8 / GB18030 / Shift-JIS / Big5 里选坏字符最少者。

## KiriKiri / KAG（0.2.0）

- 归档：`.xp3` 头 11 字节 `XP3\r\n \x1a\x8b\x67\x01`，其后 u64 索引偏移；索引多数为 zlib 压缩，少数未压缩（读取时先试 inflate，失败按原文解析）。
- 索引为 chunk 流：`File`（0x656C6946）chunk 内含 `info`（u16 名称长度 + UTF-16LE 名称 + 文件大小）与 `data`（offset / packedSize / unpackedSize 三个 u64）。
- 条目：`packedSize === unpackedSize` 视为未压缩，否则 zlib 解压；有 64MB 上限。
- 剧本：`.ks` 的 `*label`、文本行、`[tag]` 剥离、`@jump/@call target=...`；`@bg` 等演出指令计入未解析。
- 参考：[stmkza/xp3.js](https://github.com/stmkza/xp3.js)、[morkt/GARbro](https://github.com/morkt/GARbro)。
- 已知缺口：`[link]` 选项未建边；加密/定制 xp3 只报错。

## NScripter / ONScripter（0.2.0）

- `nscript.dat` 为逐字节 XOR 0x84 的脚本（`*` 0x2A → 0xAE 可作签名）；`0.txt`/`*.nscript` 为明文。
- 语法：`*label`、`select "文本",*标签,...`、`goto/jumpf`、命令白名单（`bg/ld/play/stop/wait/…`）跳过；文本行剥离 `\n` 等转义。
- `.nsa` 不解包（通常只放图片/音频），在覆盖率里标「不支持」。
- 参考：[danmig06/nscript.dat-tool](https://github.com/danmig06/nscript.dat-tool)。

## Wolf RPG Editor（0.2.0，文本抢救）

- 检测：`Data/`、`Data.wolf`、`Game.exe`。
- `Game.dat` 常见加密，**不破解**；对 `Data/*.dat`、`MapData/*.mps` 做 UTF-16LE / UTF-8 可读文本段扫描（含 CJK 或句末标点/长英文句），去重后作为低置信旁白。
- 低置信场景默认不参与浏览与导出；`settings.includeLowConfidence=true` 才显示。
- 参考：[Sinflower/UberWolf](https://github.com/Sinflower/UberWolf)（加密与归档的权威实现；本插件不集成）。
- 0.2.1 计划：`.wolf` 归档读取与明文 `Game.dat` 的结构化抽取。

## Godot（0.3.0）

- `.pck`：magic `GDPC`；v1/v2 头（v2 多 `flags` 与 `file_base`）；条目 `path_len + path + offset/size(u64) + md5[16] + flags(v2)`，路径 4 字节对齐；`flags & 1` 视为加密包，直接拒绝。
- 散装项目：`project.godot`、`*.tscn`、`*.tres`、`*.csv/.json/.txt/.po`。
- `.tscn/.tres`：按 `[node name=... type=...]` 分场景，取 `text = "..."`，剥离 BBCode；标低置信（UI 与剧情混排）。
- CSV/JSON/TXT/PO：走通用嗅探解析。
- 不做：`.gd` 脚本、`.translation` 二进制、Dialogic 等插件专用格式（0.3.1 评估）。

## Unity（0.3.0，文本文件层）

- 检测：`*_Data/globalgamemanagers`、`*_Data/Managed`、`StreamingAssets`、`UnityPlayer.dll`、`GameAssembly.dll`。
- 抽取：`*_Data/StreamingAssets/` 下 CSV/TSV/JSON/TXT/PO/XML，按通用嗅探解析；文件名作场景名，标低置信。
- 不做：`.assets`/AssetBundle/IL2CPP、`TextAsset` 二进制、加密 AB。
- 参考：[AssetRipper/AssetRipper](https://github.com/AssetRipper/AssetRipper)、[K0lb3/UnityPy](https://github.com/K0lb3/UnityPy)（仅格式参考，不集成）。

## 0.3.1 计划

- GameMaker：`data.win` 的 `STRG` 字符串表与 `CODE` 引用。
- Godot：Dialogic/自定义对话格式、`.translation`。
- 检索索引分片 + 流式导出；KiriKiri `[link]` 建边；Wolf 抢救噪声过滤。
- 参考：[UnderminersTeam/UndertaleModTool](https://github.com/UnderminersTeam/UndertaleModTool)。
