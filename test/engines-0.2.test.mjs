import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';
import { GameStore } from '../lib/store.mjs';
import { decodeNscript } from '../lib/adapters/nscripter.mjs';
import { readXp3Entry, readXp3Index, XP3_MAGIC } from '../lib/archive/xp3.mjs';

const HEADER_LEN = XP3_MAGIC.length + 8;

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

function chunk(magic, payload) {
  return Buffer.concat([u32(magic), u64(payload.length), payload]);
}
function segment(magic, payload) {
  return Buffer.concat([u32(magic), u64(payload.length), payload]);
}

function buildXp3(files) {
  const blobs = [];
  const metas = [];
  let cursor = HEADER_LEN;
  for (const file of files) {
    const data = Buffer.from(file.content, 'utf8');
    metas.push({ name: file.name, offset: cursor, size: data.length });
    blobs.push(data);
    cursor += data.length;
  }
  const fileChunks = metas.map((meta) => {
    const name = Buffer.from(meta.name, 'utf16le');
    const info = Buffer.concat([u16(name.length / 2), name, u64(meta.size)]);
    const dataSeg = Buffer.concat([u64(meta.offset), u64(meta.size), u64(meta.size)]);
    const payload = Buffer.concat([u32(0), segment(0x6f666e69, info), segment(0x64617461, dataSeg)]);
    return chunk(0x656c6946, payload);
  });
  const index = zlib.deflateSync(Buffer.concat(fileChunks));
  const indexOffset = cursor;
  return Buffer.concat([XP3_MAGIC, u64(indexOffset), ...blobs, index]);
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

test('XP3：索引/条目可读，KiriKiri 的 .ks 可解析', async () => {
  const ks = [
    '*start',
    '@bg storage="bg01"',
    '沈砚「雾里有人。」',
    '艾琳：别回头。',
    '@jump target=*next',
    '*next',
    '你追了上去。',
  ].join('\n');
  const buffer = buildXp3([{ name: 'game/script.ks', content: ks }]);
  const entries = readXp3Index(buffer);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'game/script.ks');
  assert.match(readXp3Entry(buffer, entries[0]).toString('utf8'), /雾里有人/);

  const { workspace, game } = await setupDirs('dsh-game-krkr-');
  await writeFile(path.join(game, 'data.xp3'), buffer);
  const top = pickEngine(await detectEngines(createCtx(game)));
  assert.equal(top.engineId, 'kirikiri');
  assert.ok(top.confidence >= 0.85);

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'kirikiri');
  assert.ok(result.counts.scenes >= 2);
  assert.ok(result.counts.lines >= 3);
  const store = new GameStore(workspace);
  const lines = await readLines(store, result.gameId, result.genId);
  assert.ok(lines.some((line) => line.text.includes('雾里有人') && line.speakerName === '沈砚'));
  assert.ok(lines.some((line) => line.speakerName === '艾琳' && line.text === '别回头。'));
  assert.ok(lines.some((line) => line.text === '你追了上去。'));
});

test('NScripter：nscript.dat XOR 解码、对话、选项与跳转', async () => {
  const script = [
    '*define',
    'game',
    '*start',
    'bg "bg\\\\room.jpg",1',
    '沈砚「别出声。」',
    '艾琳：快走。',
    'select "追上去",*chase,"留下",*stay',
    '*chase',
    '你追了上去。',
    'goto *end',
    '*stay',
    '你留在了原地。',
    '*end',
    'end',
  ].join('\r\n');
  const plain = Buffer.from(script, 'utf8');
  const encoded = Buffer.from(plain.map((byte) => byte ^ 0x84));
  assert.equal(decodeNscript(encoded).text.includes('别出声'), true);

  const { workspace, game } = await setupDirs('dsh-game-ns-');
  await writeFile(path.join(game, 'nscript.dat'), encoded);
  const top = pickEngine(await detectEngines(createCtx(game)));
  assert.equal(top.engineId, 'nscripter');
  assert.ok(top.confidence >= 0.85);

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'nscripter');
  assert.ok(result.counts.lines >= 4);
  assert.ok(result.counts.choices >= 1);
  const store = new GameStore(workspace);
  const lines = await readLines(store, result.gameId, result.genId);
  assert.ok(lines.some((line) => line.speakerName === '沈砚' && line.text === '别出声。'));
  assert.ok(lines.some((line) => line.text === '你留在了原地。'));
  const choices = await store.readChoices(result.gameId, result.genId);
  assert.deepEqual(choices[0].options.map((option) => option.targetLabel), ['chase', 'stay']);
});
