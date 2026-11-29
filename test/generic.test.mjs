import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';
import { GameStore } from '../lib/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'generic-demo');

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-generic-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(FIXTURE, game, { recursive: true });
  // UTF-16LE + BOM：验证编码嗅探
  await writeFile(
    path.join(game, 'utf16.txt'),
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('沈砚：别出声。', 'utf16le')]),
  );
  return { tmp, workspace, game };
}

test('通用嗅探：JSON/CSV/PO/TXT 与 UTF-16 编码', async () => {
  const { workspace, game } = await setup();
  const results = await detectEngines(createCtx(game));
  const top = pickEngine(results);
  assert.ok(top);
  assert.equal(top.engineId, 'generic-text');
  assert.ok(top.confidence >= 0.5 && top.confidence < 0.7, '通用嗅探应是低置信');

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'generic-text');
  assert.ok(result.counts.scenes >= 4, `场景数应 >= 4，实际 ${result.counts.scenes}`);
  assert.ok(result.counts.lines >= 8, `台词数应 >= 8，实际 ${result.counts.lines}`);

  const store = new GameStore(workspace);
  const lines = [];
  for await (const row of store.iterateShards(result.gameId, result.genId)) {
    if (row.t === 'line') lines.push(row);
  }
  const texts = lines.map((line) => line.text);
  assert.ok(texts.includes('雾里有人。'));
  assert.ok(texts.includes('别出声。'));
  assert.ok(texts.includes('你迟到了。'));
  assert.ok(texts.includes('雾升起来了。'));
  assert.ok(texts.includes('别出声。') && lines.some((line) => line.speakerName === '沈砚' && line.text.includes('别出声')));
  assert.ok(lines.some((line) => line.speakerName === '阿岚'));

  // 低置信在覆盖率里可见
  assert.ok(result.coverage.summary.textBearing >= 4);
});
