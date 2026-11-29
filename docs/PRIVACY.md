# 数据与隐私

## 写什么

只写 `<workspace>/.dsh-novel-game/`：

- `library.json`：游戏索引（标题、引擎、root、计数、状态、activeGeneration）。
- `games/<gameId>/manifest.json`：引擎证据、指纹、覆盖率、consent 时间、版本。
- `games/<gameId>/generations/<gen>/`：从游戏里抽出的文本分片与聚合。
- `games/<gameId>/picks.jsonl`、`notes.json`：作者的同人准备篮与批注。
- `games/<gameId>/exports/`：作者显式导出的 `story.md` / `canon.json` / `brief.md`。
- `jobs/<jobId>.json`：导入任务进度。
- `settings.json`：剧透边界、摘录长度等。

## 不写什么

- 不写游戏目录：所有读取只读；不修改、不移动、不删除游戏文件。
- 不写其它 `.dsh-novel-*/` 目录；不读它们的账本。
- 不上传任何东西：插件不发网络请求。

## 敏感信息

- `manifest.json` 与 `library.json` 里有本机游戏绝对路径（用于重连），**不会**进入导出物。
- 导出物只含相对路径与结构地址；`canon.json` 明确标注「逐条仍需作者确认」。
- 摘录在模型工具返回值里按需要截断；完整文本只在本地数据与作者主动导出里。

## 合法使用

插件只处理你合法持有的本地游戏副本。导入时必须确认 `consent=true`（面板里是勾选框）。游戏文本与素材版权归原权利人；导出内容仅供个人同人创作参考，不得用于传播盗版资源。
