import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { GameService } from '../lib/service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MV = path.join(HERE, 'fixtures', 'mv-demo');

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-remap-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(MV, game, { recursive: true });
  const service = new GameService({ workspace });
  await service.init();
  return { tmp, workspace, game, service };
}

async function waitJob(service, jobId) {
  for (let i = 0; i < 200; i += 1) {
    const { job } = await service.jobStatus(jobId);
    if (job.status !== 'running') return job;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job timeout');
}

test('摘录改绑：结构位移后按原文找回唯一候选', async () => {
  const { game, service } = await setup();
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const gameId = job.result.gameId;

  const scenes = await service.scenes(gameId);
  const detail = await service.scene(gameId, { sceneId: scenes.items[0].sceneId });
  const target = detail.lines.find((line) => line.text === '你追了上去。');
  assert.ok(target, '目标台词存在');
  const pick = await service.addPick(gameId, { kind: 'line', refId: target.lineId, note: '分支台词' });
  assert.equal(pick.quote, '你追了上去。', 'addPick 应记下原文，供改绑用');

  // 删掉目标之前的一条指令，后续结构地址整体前移 → 旧 lineId 失效，但文本还在
  const mapPath = path.join(game, 'www/data/Map001.json');
  const map = JSON.parse(await readFile(mapPath, 'utf8'));
  map.events[1].pages[0].list.splice(3, 1);
  await writeFile(mapPath, JSON.stringify(map, null, 2), 'utf8');

  const { jobId: secondId } = await service.startImport({ gameRoot: game, consent: true });
  await waitJob(service, secondId);

  const picks = await service.picks(gameId);
  assert.equal(picks.staleCount, 1);
  assert.ok(picks.items[0].candidate, '应按原文找到唯一候选');
  assert.equal(picks.remappable, 1);

  const remapped = await service.remapPick(gameId, { pickId: pick.pickId });
  assert.notEqual(remapped.refId, target.lineId);
  const after = await service.picks(gameId);
  assert.equal(after.staleCount, 0, '改绑后不再失效');
  assert.equal(after.items[0].refId, remapped.refId);
});
