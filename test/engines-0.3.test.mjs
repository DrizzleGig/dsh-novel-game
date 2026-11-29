import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';
import { GameStore } from '../lib/store.mjs';
import { readPckIndex } from '../lib/archive/pck.mjs';

const HEADER_LEN = 100;

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

function buildPck(files) {
  const payload = files.map((file) => {
    const name = Buffer.from(file.name, 'utf8');
    const padLen = Math.ceil((4 + name.length) / 4) * 4;
    const pathBuf = Buffer.alloc(padLen);
    pathBuf.writeUInt32LE(name.length, 0);
    name.copy(pathBuf, 4);
    return { pathBuf, data: Buffer.from(file.content, 'utf8') };
  });
  let dataOffset = HEADER_LEN + payload.reduce((sum, entry) => sum + entry.pathBuf.length + 36, 0);
  const header = Buffer.alloc(HEADER_LEN);
  header.write('GDPC', 0, 'ascii');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(4, 8);
  header.writeUInt32LE(3, 12);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(0, 20);
  header.writeBigUInt64LE(0n, 24);
  header.writeUInt32LE(files.length, 96);
  const entries = [];
  const blobs = [];
  for (const entry of payload) {
    entries.push(entry.pathBuf, u64(dataOffset), u64(entry.data.length), Buffer.alloc(16), u32(0));
    blobs.push(entry.data);
    dataOffset += entry.data.length;
  }
  return Buffer.concat([header, ...entries, ...blobs]);
}

async function setupDirs(prefix) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), prefix));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await mkdir(game, { recursive: true });
  return { tmp, workspace, game };
}

async function readLines(store, gameId, genId) {
  const lines = [];
  for await (const row of store.iterateShards(gameId, genId)) if (row.t === 'line') lines.push(row);
  return lines;
}

test('Godot：PCK 索引与 .tscn 文本', async () => {
  const tscn = [
    '[gd_scene load_steps=2 format=3]',
    '',
    '[node name="DialogueLabel" type="Label"]',
    'text = "雾里有人。"',
    '',
    '[node name="Next" type="Label"]',
    'text = "[b]别回头。[/b]"',
  ].join('\n');
  const buffer = buildPck([{ name: 'main.tscn', content: tscn }]);
  const { entries } = readPckIndex(buffer);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'main.tscn');

  const { workspace, game } = await setupDirs('dsh-game-godot-');
  await writeFile(path.join(game, 'game.pck'), buffer);
  const top = pickEngine(await detectEngines(createCtx(game)));
  assert.equal(top.engineId, 'godot');
  assert.ok(top.confidence >= 0.85);

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'godot');
  const store = new GameStore(workspace);
  const lines = await readLines(store, result.gameId, result.genId);
  assert.ok(lines.some((line) => line.text === '雾里有人。'));
  assert.ok(lines.some((line) => line.text === '别回头。'), 'BBCode 应被剥离');
});

test('Unity：StreamingAssets 文本表', async () => {
  const { workspace, game } = await setupDirs('dsh-game-unity-');
  await mkdir(path.join(game, 'Game_Data', 'StreamingAssets'), { recursive: true });
  await writeFile(path.join(game, 'Game_Data', 'globalgamemanagers'), Buffer.from([0, 1, 2]));
  await writeFile(path.join(game, 'UnityPlayer.dll'), Buffer.from('nope'));
  await writeFile(
    path.join(game, 'Game_Data', 'StreamingAssets', 'dialogue.csv'),
    'speaker,text\n沈砚,你迟到了。\n,钟楼没有响。\n',
  );

  const top = pickEngine(await detectEngines(createCtx(game)));
  assert.equal(top.engineId, 'unity');
  assert.ok(top.confidence >= 0.85);

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'unity');
  const store = new GameStore(workspace);
  const lines = await readLines(store, result.gameId, result.genId);
  assert.ok(lines.some((line) => line.speakerName === '沈砚' && line.text === '你迟到了。'));
  assert.ok(lines.some((line) => line.text === '钟楼没有响。'));
});
