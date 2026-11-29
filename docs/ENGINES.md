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

## 0.2.0 计划

- KiriKiri：`.xp3` 索引 + `.ks` 的 KAG 标签。
- NScripter：`nscript.dat`（XOR 0x84）/ `0.txt`、`arc.nsa`。
- Wolf RPG：`.wolf` 归档、`Game.dat`、地图/公共事件数据库。
- 参考：[morkt/GARbro](https://github.com/morkt/GARbro)、[stmkza/xp3.js](https://github.com/stmkza/xp3.js)、[Sinflower/UberWolf](https://github.com/Sinflower/UberWolf)、[danmig06/nscript.dat-tool](https://github.com/danmig06/nscript.dat-tool)。
