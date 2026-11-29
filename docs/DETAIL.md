# 实现细节

## 分层

```
index.js                Host 工具注册（13 个）
lib/core/               错误码、路径守卫、哈希、ID、编码、JSONL 原子写
lib/ctx.mjs             游戏目录只读上下文
lib/detect.mjs          多候选引擎探测与筛选
lib/adapters/           rpgmaker / renpy / generic-text + registry
lib/archive/rpa.mjs     RPA 头、受限 pickle、条目解压
lib/ingest.mjs          导入编排：哈希、增量、分片、聚合、manifest
lib/store.mjs           .dsh-novel-game/ 读写与 generation
lib/service.mjs         业务：浏览/检索/人物/词条/摘录/导出
lib/jobs.mjs            长任务（串行更新，避免进度覆盖 done）
lib/remote-contract.js  面板的 Typert 契约
lib/remote.js           Host 侧 remote 服务
client.js               右栏六页面板
```

## 导入流程

1. `planImport`：探测 → 选 adapter → `open` → meta/containers/fingerprintFiles。
2. 对指纹文件与文本容器算 sha256；`gameId` 优先复用同 root 的已有游戏，否则由「引擎 + 标题 + 指纹文件清单」生成。
3. `beginGeneration` 建新代；未变化文件的旧分片拷进新代。
4. `source.extract({ shouldRead })` 流式产出：
   - `scene` → scenes 聚合
   - `line` → 当前文件分片
   - `choice` → choices 聚合
   - `glossary` → glossary 聚合
   - `asset`/`skip`/`label`/`jump`/`condition` → 当前文件分片
   - `error` → 覆盖率错误
5. 合并上一代未变化文件的场景/选项/词条；场景按 Map 序号排序并写 `seq`。
6. 写聚合 → `finalizeGeneration`（manifest + library）→ `pruneGenerations(2)`。

## ID 规则

```
gameId     = g_ + hash(engine + title + 指纹文件清单)
sceneId    = s_ + hash(gameId + relPath + sceneKey)
lineId     = l_ + hash(gameId + relPath + src.path + kind)
choiceId   = c_ + hash(gameId + relPath + src.path)
glossaryId = t_ + hash(gameId + relPath + entry.key)
```

文本内容不参与 ID：改一句台词不会丢摘录；结构移动由 UI 提示（0.2.0 做旧新映射）。

## 分片

- 每个源文件一个分片：`story/shards/<hash(rel)>.jsonl`，行带 `t` 区分 `line/asset/skip/label/jump/condition`。
- 聚合：`story/scenes.jsonl`、`story/choices.jsonl`、`glossary.jsonl`。
- 增量：分片按哈希复用；新代只重写变化文件的分片。

## 错误与部分成功

- 单文件失败只进 `coverage.errors`，不中断整本。
- `manifest.status = partial`（有错误）或 `ready`。
- 工具返回 `{ ok: true, partial: true, ... }` 表示有缺口。

## 剧透边界

`settings.json` 的 `spoiler = { mode: 'all' | 'scene', maxSceneOrder }`：场景列表、场景详情、导出都按 `seq` 过滤；`mode=route` 预留给 0.2.0。
