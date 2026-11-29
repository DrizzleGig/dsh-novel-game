import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { GameService } from '../lib/service.mjs';
import { importGame } from '../lib/ingest.mjs';
import { digestOf } from '../lib/core/hash.mjs';
import { GameStore } from '../lib/store.mjs';
import { parseRenpyScript } from '../lib/adapters/renpy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MV = path.join(HERE, 'fixtures', 'mv-demo');
const RENPY = path.join(HERE, 'fixtures', 'renpy-demo');
const HEADER = 'RPA-3.0 0000000000000000 00000000\n';

function pickleDict(entries) {
  const parts = [Buffer.from([0x80, 0x02, 0x7d, 0x28])];
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const len = Buffer.alloc(4);
    len.writeUInt32LE(name.length);
    parts.push(Buffer.from([0x58]), len, name, Buffer.from([0x5d, 0x28]));
    for (const num of [entry.offset, entry.length, 0]) {
      const buf = Buffer.alloc(5);
      buf[0] = 0x4a;
      buf.writeInt32LE(num, 1);
      parts.push(buf);
    }
    parts.push(Buffer.from([0x74, 0x61]));
  }
  parts.push(Buffer.from([0x75, 0x2e]));
  return Buffer.concat(parts);
}

function buildRpa(files) {
  const headerLength = Buffer.byteLength(HEADER);
  const chunks = [];
  const metas = [];
  let cursor = headerLength;
  for (const file of files) {
    const compressed = zlib.deflateSync(Buffer.from(file.content, 'utf8'));
    metas.push({ name: file.name, offset: cursor, length: compressed.length });
    chunks.push(compressed);
    cursor += compressed.length;
  }
  const index = zlib.deflateSync(pickleDict(metas));
  const out = Buffer.concat([Buffer.alloc(headerLength), ...chunks, index]);
  Buffer.from(`RPA-3.0 ${cursor.toString(16).padStart(16, '0')} 00000000\n`).copy(out, 0);
  return out;
}

async function makeDirs(prefix) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), prefix));
  const workspace = path.join(tmp, 'ws');
  await mkdir(workspace, { recursive: true });
  return { tmp, workspace };
}

async function collectLines(store, gameId, genId) {
  const lines = [];
  for await (const row of store.iterateShards(gameId, genId)) if (row.t === 'line') lines.push(row);
  return lines;
}

test('Ren\'Py 归档：增量重导不丢归档内剧情', async () => {
  const { workspace } = await makeDirs('dsh-game-rpa-inc-');
  const game = path.join(workspace, '..', 'game');
  await cp(RENPY, game, { recursive: true });
  await writeFile(path.join(game, 'game/old.rpyc'), 'RENPY RPC2', 'utf8');
  await writeFile(path.join(game, 'game/archive.rpa'), buildRpa([{ name: 'game/extra.rpy', content: 'label extra:\n    "档案里的台词。"\n' }]));

  const first = await importGame({ workspace, gameRoot: game, consent: true });
  const store = new GameStore(workspace);
  const before = await collectLines(store, first.gameId, first.genId);
  assert.ok(before.some((line) => line.text === '档案里的台词。'));

  const second = await importGame({ workspace, gameRoot: game, consent: true, mode: 'incremental' });
  const after = await collectLines(store, second.gameId, second.genId);
  assert.ok(after.some((line) => line.text === '档案里的台词。'), '归档内台词在增量后应保留');
  assert.ok(after.length >= before.length);
  const scenes = await store.readScenes(second.gameId, second.genId);
  assert.ok(scenes.some((scene) => scene.title === 'extra'));
});

test('删除来源：旧场景/台词不残留', async () => {
  const { workspace } = await makeDirs('dsh-game-delete-');
  const game = path.join(workspace, '..', 'game');
  await cp(MV, game, { recursive: true });
  const first = await importGame({ workspace, gameRoot: game, consent: true });
  const store = new GameStore(workspace);

  await rm(path.join(game, 'www/data/Map002.json'));
  const second = await importGame({ workspace, gameRoot: game, consent: true });
  const scenes = await store.readScenes(second.gameId, second.genId);
  assert.ok(!scenes.some((scene) => scene.title.includes('雾港街道')), '删除的地图不应保留场景');
  const lines = await collectLines(store, second.gameId, second.genId);
  assert.ok(!lines.some((line) => line.text.includes('雾很大')), '删除地图的台词不应残留');
  assert.ok(second.counts.scenes < first.counts.scenes);
});

test('manifest 损坏：拒绝继续，不 prune 旧代', async () => {
  const { workspace } = await makeDirs('dsh-game-corrupt-');
  const game = path.join(workspace, '..', 'game');
  await cp(MV, game, { recursive: true });
  const first = await importGame({ workspace, gameRoot: game, consent: true });
  const store = new GameStore(workspace);
  const manifestPath = store.manifestPath(first.gameId);
  await writeFile(manifestPath, '{ broken json', 'utf8');

  await assert.rejects(
    () => importGame({ workspace, gameRoot: game, consent: true }),
    (error) => error.code === 'IO_ERROR',
  );
  const gens = await readdir(path.join(store.gameDir(first.gameId), 'generations'));
  assert.ok(gens.length >= 1, '旧代不应被删除');
});

test('任务 ID：路径穿越被拒绝', async () => {
  const { workspace } = await makeDirs('dsh-game-jobid-');
  const service = new GameService({ workspace });
  await service.init();
  await assert.rejects(() => service.jobStatus('../../evil'), (error) => error.code === 'INVALID_INPUT');
});

test('同标题不同目录：不会共用 gameId', async () => {
  const { workspace } = await makeDirs('dsh-game-dup-');
  const a = path.join(workspace, '..', 'game-a');
  const b = path.join(workspace, '..', 'game-b');
  await cp(MV, a, { recursive: true });
  await cp(MV, b, { recursive: true });
  const first = await importGame({ workspace, gameRoot: a, consent: true });
  const second = await importGame({ workspace, gameRoot: b, consent: true });
  assert.notEqual(first.gameId, second.gameId);
  const store = new GameStore(workspace);
  const library = await store.readLibrary();
  assert.equal(library.games.length, 2);
});

test('边界：工作区在游戏目录内会被拒绝', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-bound-'));
  const game = path.join(tmp, 'game');
  await cp(MV, game, { recursive: true });
  const workspace = path.join(game, 'ws');
  await mkdir(workspace, { recursive: true });
  await assert.rejects(
    () => importGame({ workspace, gameRoot: game, consent: true }),
    (error) => error.code === 'INVALID_INPUT',
  );
});

test('Ren\'Py 菜单：选项分支体里的对白会被解析', () => {
  const script = [
    'define e = Character("艾琳")',
    'label start:',
    '    e "选哪边？"',
    '    menu:',
    '        "追上去":',
    '            e "你追了上去。"',
    '            jump chase',
    '        "留下":',
    '            "你留在了原地。"',
    'label chase:',
    '    e "到了。"',
  ].join('\n');
  const units = [...parseRenpyScript(script, { relPath: 'test.rpy' })];
  const lines = units.filter((unit) => unit.type === 'line').map((unit) => unit.text);
  assert.ok(lines.includes('你追了上去。'), '选项分支内的对白应被解析');
  assert.ok(lines.includes('你留在了原地。'));
  assert.ok(units.some((unit) => unit.type === 'jump' && unit.label === 'chase'));
});
