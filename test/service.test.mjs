import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { GameService } from '../lib/service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'mv-demo');

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-svc-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(FIXTURE, game, { recursive: true });
  const service = new GameService({ workspace });
  await service.init();
  return { tmp, workspace, game, service };
}

async function waitJob(service, jobId) {
  for (let i = 0; i < 100; i += 1) {
    const { job } = await service.jobStatus(jobId);
    if (job.status === 'done' || job.status === 'failed' || job.status === 'canceled') return job;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('job timeout');
}

test('后台任务：导入完成、结果可查', async () => {
  const { game, service } = await setup();
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  assert.equal(job.status, 'done');
  assert.ok(job.result?.gameId);
  const games = await service.listGames();
  assert.equal(games.games.length, 1);
});

test('浏览/检索/人物/词条/摘录', async () => {
  const { game, service } = await setup();
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const gameId = job.result.gameId;

  const scenes = await service.scenes(gameId);
  assert.equal(scenes.total, 3);
  assert.ok(scenes.items[0].lineCount > 0);

  const first = scenes.items[0];
  const detail = await service.scene(gameId, { sceneId: first.sceneId });
  assert.ok(detail.lines.length >= 3);
  assert.equal(detail.lines[0].speakerName, '林澈');
  assert.ok(detail.lines[0].src.relPath.endsWith('Map001.json'));

  const hits = await service.search(gameId, { query: '雾' });
  assert.ok(hits.total >= 1);
  assert.ok(hits.items.some((item) => item.text.includes('雾')));

  const characters = await service.characters(gameId);
  const lin = characters.characters.find((row) => row.name === '林澈');
  assert.ok(lin);
  assert.ok(lin.lineCount >= 1);
  assert.ok(lin.quotes.length >= 1);

  const items = await service.glossary(gameId, { kind: 'item' });
  assert.ok(items.items.some((row) => row.name === '铜钥匙'));

  const pick = await service.addPick(gameId, { kind: 'line', refId: detail.lines[0].lineId, note: '开场台词' });
  assert.ok(pick.pickId.startsWith('k_'));
  const picks = await service.picks(gameId);
  assert.equal(picks.total, 1);
  assert.equal(picks.items[0].note, '开场台词');
});

test('导出三件套：可读、带出处、不含绝对路径', async () => {
  const { tmp, workspace, game, service } = await setup();
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const gameId = job.result.gameId;

  const exported = await service.export(gameId);
  assert.ok(exported.files.story);
  assert.ok(exported.files.canon);
  assert.ok(exported.files.brief);

  const story = await readFile(path.join(workspace, '.dsh-novel-game', exported.files.story), 'utf8');
  const canon = JSON.parse(await readFile(path.join(workspace, '.dsh-novel-game', exported.files.canon), 'utf8'));
  const brief = await readFile(path.join(workspace, '.dsh-novel-game', exported.files.brief), 'utf8');

  assert.match(story, /# 雾港测试 · 剧情稿/);
  assert.match(story, /别回头，往前走。/);
  assert.match(story, /\[选项\] 追上去 \/ 留下/);
  assert.match(story, /来源：www\/data\/Map001\.json/);
  assert.equal(canon.title, '雾港测试');
  assert.ok(canon.characters.some((row) => row.name === '林澈'));
  assert.ok(canon.glossary.some((row) => row.name === '铜钥匙'));
  assert.match(brief, /写前简报/);
  assert.match(brief, /缺口与提醒/);

  for (const text of [story, brief, JSON.stringify(canon)]) {
    assert.ok(!text.includes(tmp), '导出物不应包含本机绝对路径');
    assert.ok(!text.includes('D:\\'), '导出物不应包含盘符路径');
  }
});

test('剧透边界：场景视图与导出都遵守', async () => {
  const { workspace, game, service } = await setup();
  const { jobId } = await service.startImport({ gameRoot: game, consent: true });
  const job = await waitJob(service, jobId);
  const gameId = job.result.gameId;

  await service.saveSettings({ spoiler: { mode: 'scene', maxSceneOrder: 0 } });
  const scenes = await service.scenes(gameId);
  assert.equal(scenes.total, 1);

  const exported = await service.export(gameId, { formats: ['story'] });
  const story = await readFile(path.join(workspace, '.dsh-novel-game', exported.files.story), 'utf8');
  assert.ok(!story.includes('雾很大。'), '后文不应出现在导出里');
  assert.match(story, /前 0 场/);
});
