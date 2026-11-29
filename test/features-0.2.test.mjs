import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { GameService } from '../lib/service.mjs';
import { createCtx } from '../lib/ctx.mjs';
import { detectEngines, pickEngine } from '../lib/detect.mjs';
import { importGame } from '../lib/ingest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MV = path.join(HERE, 'fixtures', 'mv-demo');

async function setup(prefix, fixture) {
  const tmp = await mkdtemp(path.join(os.tmpdir(), prefix));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  if (fixture) await cp(fixture, game, { recursive: true });
  else await mkdir(game, { recursive: true });
  const service = new GameService({ workspace });
  await service.init();
  return { tmp, workspace, game, service };
}

async function waitJob(service, jobId) {
  for (let i = 0; i < 100; i += 1) {
    const { job } = await service.jobStatus(jobId);
    if (job.status !== 'running') return job;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job timeout');
}

test('Wolf：文本抢救进低置信场景，默认不进可见范围', async () => {
  const { workspace, game, service } = await setup('dsh-game-wolf-');
  await mkdir(path.join(game, 'Data'), { recursive: true });
  const noise = Buffer.alloc(64, 0x00);
  const payload = Buffer.concat([noise, Buffer.from('雾港的钟楼没有响。', 'utf16le'), noise]);
  await writeFile(path.join(game, 'Data', 'Game.dat'), payload);

  const top = pickEngine(await detectEngines(createCtx(game)));
  assert.equal(top.engineId, 'wolf');
  assert.ok(top.confidence >= 0.7);

  const result = await importGame({ workspace, gameRoot: game, consent: true });
  assert.equal(result.engine.id, 'wolf');
  assert.ok(result.counts.lines >= 1);

  const visibleBefore = await service.scenes(result.gameId);
  assert.equal(visibleBefore.total, 0, '低置信场景默认不显示');
  await service.saveSettings({ includeLowConfidence: true });
  const visibleAfter = await service.scenes(result.gameId);
  assert.equal(visibleAfter.total, 1);
});

test('路线图：选项/跳转成边，结局与未解析边可辨', async () => {
  const { game, service } = await setup('dsh-game-routes-', MV);
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const routes = await service.routes(job.result.gameId);

  assert.ok(routes.nodes.length >= 3);
  assert.ok(routes.edges.some((edge) => edge.kind === 'choice' && edge.label === '追上去' && edge.resolved));
  assert.ok(routes.edges.some((edge) => edge.kind === 'choice' && edge.label === '留下' && !edge.resolved));
  assert.ok(routes.edges.some((edge) => edge.kind === 'jump' && edge.targetLabel === 'chase'));
  assert.ok(routes.endings.length >= 1);
  assert.ok(routes.unresolved >= 1);
});

test('摘录失效：结构变化后旧 pick 标 stale 而不是消失', async () => {
  const { game, service } = await setup('dsh-game-stale-', MV);
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const gameId = job.result.gameId;

  const scenes = await service.scenes(gameId);
  const detail = await service.scene(gameId, { sceneId: scenes.items[0].sceneId });
  const lastLine = detail.lines[detail.lines.length - 1];
  const pick = await service.addPick(gameId, { kind: 'line', refId: lastLine.lineId, note: '要留的台词' });
  assert.ok(pick.pickId);

  const mapPath = path.join(game, 'www/data/Map001.json');
  const map = JSON.parse(await readFile(mapPath, 'utf8'));
  const list = map.events[1].pages[0].list;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].code === 401) {
      list.splice(i, 1);
      break;
    }
  }
  await writeFile(mapPath, JSON.stringify(map, null, 2), 'utf8');

  const { jobId: secondId } = await service.startImport({ gameRoot: game, consent: true });
  await waitJob(service, secondId);

  const picks = await service.picks(gameId);
  assert.equal(picks.total, 1);
  assert.equal(picks.items[0].note, '要留的台词');
  assert.equal(picks.items[0].stale, true, '结构移动后应标 stale');
  assert.equal(picks.staleCount, 1);
});
