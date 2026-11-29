import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';
import { GameStore } from '../lib/store.mjs';
import { readRpaEntry, readRpaIndex } from '../lib/archive/rpa.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'renpy-demo');
const HEADER = 'RPA-3.0 0000000000000000 00000000\n';

function pickleDict(entries) {
  const parts = [Buffer.from([0x80, 0x02, 0x7d, 0x28])]; // PROTO2, EMPTY_DICT, MARK
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const len = Buffer.alloc(4);
    len.writeUInt32LE(name.length);
    parts.push(Buffer.from([0x58]), len, name); // BINUNICODE
    parts.push(Buffer.from([0x5d, 0x28])); // EMPTY_LIST, MARK
    for (const num of [entry.offset, entry.length, entry.start ?? 0]) {
      const buf = Buffer.alloc(5);
      buf[0] = 0x4a; // BININT
      buf.writeInt32LE(num, 1);
      parts.push(buf);
    }
    parts.push(Buffer.from([0x74, 0x61])); // TUPLE, APPEND
  }
  parts.push(Buffer.from([0x75, 0x2e])); // SETITEMS, STOP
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
  const header = Buffer.from(`RPA-3.0 ${cursor.toString(16).padStart(16, '0')} 00000000\n`);
  header.copy(out, 0);
  return out;
}

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-renpy-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(FIXTURE, game, { recursive: true });
  await writeFile(path.join(game, 'game/old.rpyc'), Buffer.from('RENPY RPC2'), 'utf8');
  await writeFile(
    path.join(game, 'game/archive.rpa'),
    buildRpa([{ name: 'game/extra.rpy', content: 'label extra:\n    "档案里的台词。"\n' }]),
  );
  return { tmp, workspace, game };
}

test('RPA：索引与条目可读，遇到非白名单 opcode 拒绝', () => {
  const buffer = buildRpa([{ name: 'game/a.rpy', content: 'label a:\n    "一句话"\n' }]);
  const { version, entries } = readRpaIndex(buffer);
  assert.equal(version, 'RPA-3.0');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'game/a.rpy');
  assert.match(readRpaEntry(buffer, entries[0]).toString('utf8'), /一句话/);

  const header = 'RPA-3.0 0000000000000000 00000000\n';
  const raw = Buffer.from([0x80, 0x02, 0x63, 0x2e]); // PROTO, GLOBAL, STOP —— 白名单外
  const bad = Buffer.concat([Buffer.from(header), zlib.deflateSync(raw)]);
  assert.throws(() => readRpaIndex(bad), (error) => error.code === 'PARSE_ERROR');
});

test("Ren'Py：探测、明文本解析、RPA 条目与 .rpyc 未解析", async () => {
  const { workspace, game } = await setup();
  const results = await detectEngines(createCtx(game));
  const top = pickEngine(results);
  assert.ok(top, '应识别 Ren\'Py');
  assert.equal(top.engineId, 'renpy');
  assert.ok(top.confidence >= 0.9);
  assert.equal(top.title, '雾港小样');
  assert.ok(top.evidence.some((item) => item.includes('.rpy')));

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'renpy');
  assert.ok(result.counts.scenes >= 4);
  assert.ok(result.counts.lines >= 7);

  const store = new GameStore(workspace);
  const lines = [];
  for await (const row of store.iterateShards(result.gameId, result.genId)) {
    if (row.t === 'line') lines.push(row);
  }
  const line = (text) => lines.find((row) => row.text === text);

  assert.equal(line('别回头，往前走。')?.speakerName, '艾琳');
  assert.equal(line('你确定？')?.speakerName, '麦穗');
  assert.equal(line('雾从站台尽头漫过来。')?.speakerName, null);
  assert.equal(line('快走。')?.refs?.voice, 'audio/voice/ev0217.ogg');
  assert.ok(line('档案里的台词。'), 'RPA 里的脚本应被解析');
  assert.ok(line('你追了上去。'), 'label 分支的台词应在');
  assert.ok(line('你留在了原地。'));

  const choices = await store.readChoices(result.gameId, result.genId);
  assert.equal(choices.length, 1);
  assert.deepEqual(choices[0].options.map((option) => option.targetLabel), ['chase', 'stay']);

  const coverage = result.coverage.containers.find((row) => row.rel.endsWith('old.rpyc'));
  assert.ok(coverage, '.rpyc 应出现在覆盖率报告里');
  assert.equal(coverage.status, 'no-text');
  assert.ok(result.counts.skipped >= 1, '.rpyc 应计入未解析');
});
