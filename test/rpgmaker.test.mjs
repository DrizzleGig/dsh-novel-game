import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';
import { GameStore } from '../lib/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'mv-demo');

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(FIXTURE, game, { recursive: true });
  return { tmp, workspace, game };
}

async function collectLines(store, gameId, genId) {
  const rows = [];
  for await (const row of store.iterateShards(gameId, genId)) {
    if (row.t === 'line') rows.push(row);
  }
  return rows;
}

test('探测：识别 RPG Maker MV 并给出证据', async () => {
  const { game } = await setup();
  const results = await detectEngines(createCtx(game));
  const top = pickEngine(results);
  assert.ok(top, '应识别出引擎');
  assert.equal(top.engineId, 'rpgmaker');
  assert.equal(top.variant, 'mv');
  assert.ok(top.confidence >= 0.9);
  assert.equal(top.title, '雾港测试');
  assert.ok(top.evidence.some((item) => item.includes('System.json')));
});

test('导入：场景/台词/选项/词条/覆盖率齐全', async () => {
  const { workspace, game } = await setup();
  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.match(result.gameId, /^g_[0-9a-f]{10}$/);
  assert.ok(result.counts.scenes >= 3);
  assert.ok(result.counts.lines >= 8);
  assert.ok(result.counts.choices >= 1);
  assert.ok(result.counts.glossary >= 5);
  assert.equal(result.engine.id, 'rpgmaker');
  assert.ok(result.coverage.summary.containers > 0);

  const store = new GameStore(workspace);
  const manifest = await store.readManifest(result.gameId);
  assert.equal(manifest.readOnly, true);
  assert.equal(manifest.engine.variant, 'mv');
  assert.equal(manifest.consent.statement, 'local-legal-copy-v1');

  const scenes = await store.readScenes(result.gameId, result.genId);
  const station = scenes.find((scene) => scene.title.includes('废弃车站'));
  assert.ok(station, '应有车站场景');
  assert.ok(station.seq >= 0);

  const lines = await collectLines(store, result.gameId, result.genId);
  const sceneLines = lines.filter((line) => line.sceneId === station.sceneId).sort((a, b) => a.order - b.order);
  assert.equal(sceneLines[0].text, '别回头，往前走。');
  assert.equal(sceneLines[0].speakerName, '林澈');
  assert.ok(sceneLines[1].text.includes('沈砚'), '\\N[2] 应解析成沈砚');
  assert.ok(sceneLines[2].text.includes('林队'), '320 改名后 \\N[1] 应变成林队');

  const choices = await store.readChoices(result.gameId, result.genId);
  const choice = choices.find((row) => row.sceneId === station.sceneId);
  assert.equal(choice.options.length, 2);
  assert.equal(choice.options[0].targetLabel, 'chase');
  assert.equal(choice.options[1].targetLabel, null);

  const glossary = await store.readGlossary(result.gameId, result.genId);
  const key = glossary.find((row) => row.name === '铜钥匙');
  assert.ok(key, '物品应进词条');
  assert.equal(key.kind, 'item');
  assert.ok(glossary.some((row) => row.name === '林澈' && row.kind === 'actor'));
});

test('隔离：只写 .dsh-novel-game/，游戏目录不动', async () => {
  const { workspace, game } = await setup();
  const before = await readFile(path.join(game, 'www/data/Map001.json'), 'utf8');
  await importGame({ workspace, gameRoot: game, consent: true });
  const after = await readFile(path.join(game, 'www/data/Map001.json'), 'utf8');
  assert.equal(before, after, '游戏文件不应被修改');
  const workspaceEntries = (await readdir(workspace)).sort();
  assert.deepEqual(workspaceEntries, ['.dsh-novel-game']);
});

test('增量：只重解变化的文件，未变更场景复用，行 ID 稳定', async () => {
  const { workspace, game } = await setup();
  const first = await importGame({ workspace, gameRoot: game, consent: true });
  const store = new GameStore(workspace);
  const beforeLines = await collectLines(store, first.gameId, first.genId);
  const target = beforeLines.find((line) => line.text === '别回头，往前走。');
  assert.ok(target);

  const mapPath = path.join(game, 'www/data/Map001.json');
  const raw = JSON.parse(await readFile(mapPath, 'utf8'));
  raw.events[1].pages[0].list[1].parameters[0] = '别回头，往后退。';
  await writeFile(mapPath, JSON.stringify(raw, null, 2), 'utf8');

  const second = await importGame({ workspace, gameRoot: game, consent: true, mode: 'incremental' });
  assert.deepEqual(second.changed, ['www/data/Map001.json']);
  assert.ok(second.reused.includes('www/data/Map002.json'), '未变化文件的分片应复用');

  const afterLines = await collectLines(store, second.gameId, second.genId);
  const changedLine = afterLines.find((line) => line.text === '别回头，往后退。');
  assert.ok(changedLine, '新文本应被抽出');
  assert.equal(changedLine.lineId, target.lineId, '结构位置不变时行 ID 应稳定');

  const scenes = await store.readScenes(second.gameId, second.genId);
  assert.ok(scenes.some((scene) => scene.title.includes('雾港街道')), '未变化场景应复用');
  assert.equal(scenes.length, first.counts.scenes, '场景总数应稳定');
});

test('同意闸：没有 consent 拒绝导入', async () => {
  const { workspace, game } = await setup();
  await assert.rejects(
    () => importGame({ workspace, gameRoot: game, consent: false }),
    (error) => error.code === 'CONSENT_REQUIRED',
  );
});

test('未知引擎：返回 UNSUPPORTED_ENGINE 且带候选', async () => {
  const { tmp, workspace } = await setup();
  const empty = path.join(tmp, 'empty-game');
  await mkdir(empty, { recursive: true });
  await assert.rejects(
    () => importGame({ workspace, gameRoot: empty, consent: true }),
    (error) => error.code === 'UNSUPPORTED_ENGINE' && Array.isArray(error.detail?.candidates),
  );
});
