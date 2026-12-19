import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apply } from '../index.js';
import { GameService } from '../lib/service.mjs';
import { importGame } from '../lib/ingest.mjs';
import { retrySharingConflict } from '../lib/core/jsonl.mjs';

test('Windows 锁交接：短暂 EPERM 可恢复，持续失败有上限，已有锁不抢占', async () => {
  let attempts = 0;
  const fail = code => { throw Object.assign(new Error(code), { code }); };
  const result = await retrySharingConflict(() => ++attempts < 3 ? fail('EPERM') : 'owned', 'win32');
  assert.equal(result, 'owned');
  assert.equal(attempts, 3);
  for (const [code, count] of [['EPERM', 7], ['EEXIST', 1]]) {
    attempts = 0;
    await assert.rejects(retrySharingConflict(() => { attempts++; fail(code); }, 'win32'), { code });
    assert.equal(attempts, count);
  }
});

const tools = new Map();
apply({ effect: fn => fn(), tools: { register: t => tools.set(t.name, t.execute) } });
const call = (name, args) => tools.get(name)(args);

async function setup(t, fixture = 'mv-demo') {
  const root = await mkdtemp(path.join(tmpdir(), 'game-integrity-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = path.join(root, 'ws');
  const game = path.join(root, 'game');
  await mkdir(dir);
  await cp(new URL('./fixtures/' + fixture, import.meta.url), game, { recursive: true });
  const svc = new GameService({ workspace: dir });
  const run = (gameRoot = game, mode = 'incremental') =>
    importGame({ workspace: dir, gameRoot, consent: true, mode });
  const data = name => path.join(game, 'www', 'data', name + '.json');
  return { root, dir, game, data, run, svc, store: svc.store };
}

for (const same of [true, false]) {
  test('双目录同时导入并重开，独立保留两个来源：' + (same ? '同标题' : '异标题'), async t => {
    const { root, game, run, store } = await setup(t);
    const other = path.join(root, 'other');
    await cp(game, other, { recursive: true });
    if (!same) await writeFile(path.join(other, 'www/data/System.json'), '{"gameTitle":"另一款"}');
    const [a, b] = await Promise.all([run(), run(other)]);
    assert.notEqual(a.gameId, b.gameId);
    assert.equal((await store.listGames()).length, 2);
    for (const [result, source] of [[a, game], [b, other]]) {
      const manifest = await store.readManifest(result.gameId);
      assert.equal(manifest.root, source);
      assert.equal(manifest.activeGeneration, result.genId);
      assert.ok((await store.readScenes(result.gameId, result.genId)).length);
    }
  });
}

test('索引损坏或缺失时，其他来源不能接管旧 ID 或改动原摘录', async t => {
  const { game, root, run, store, svc } = await setup(t);
  const other = path.join(root, 'other');
  await cp(game, other, { recursive: true });
  const { gameId } = await run();
  const stored = await readFile(store.manifestPath(gameId));
  const { items } = await svc.scenes(gameId);
  const line = (await svc.scene(gameId, items[0])).lines[0];
  await svc.addPick(gameId, { refId: line.lineId });
  const picks = await readFile(store.picksPath(gameId));
  for (const invalid of ['{', 'null', '{"schemaVersion":1,"games":{}}']) {
    await writeFile(store.libraryPath(), invalid);
    await assert.rejects(run(other), { code: 'IO_ERROR' });
    assert.equal(await readFile(store.libraryPath(), 'utf8'), invalid);
  }
  await rm(store.libraryPath());
  await assert.rejects(run(other), { code: 'IO_ERROR' });
  assert.deepEqual(await readFile(store.manifestPath(gameId)), stored);
  assert.deepEqual(await readFile(store.picksPath(gameId)), picks);
});

test('工具拒绝空路径、未确认和重叠输入，检测与拒绝均不建数据目录', async t => {
  const { game, dir } = await setup(t);
  const inside = path.join(game, 'workspace');
  await mkdir(inside);
  for (const args of [{ dir, path: '' }, { dir, path: '.' }, { dir: inside, path: game }]) {
    assert.equal((await call('game_import', { ...args, consent: true })).code, 'INVALID_INPUT');
  }
  assert.equal((await call('game_import', { dir, path: game, consent: false })).code, 'CONSENT_REQUIRED');
  assert.equal((await call('game_detect', { dir, path: game })).ok, true);
  assert.deepEqual(await readdir(inside), []);
  assert.deepEqual(await readdir(dir), []);
});

test('实际工具可跨请求取消，已结束状态不可退回 canceling', async t => {
  const { dir, game, run, store } = await setup(t);
  const before = await run();
  const { jobId } = await call('game_import', { dir, path: game, consent: true });
  assert.equal((await call('game_cancel_job', { dir, jobId })).status, 'canceling');
  let job;
  for (let i = 0; i < 200; i++) {
    ({ job } = await call('game_job_status', { dir, jobId }));
    if (job && !['running', 'canceling'].includes(job.status)) break;
    await delay(30);
  }
  assert.equal(job.status, 'canceled');
  assert.equal((await call('game_cancel_job', { dir, jobId })).status, 'canceled');
  assert.equal((await store.readManifest(before.gameId)).activeGeneration, before.genId);
});

test('损坏源持续 partial，损坏缓存从源重建', async t => {
  const { run, data, store } = await setup(t);
  await writeFile(data('Map002'), '{');
  const a = await run();
  const rel = 'www/data/Map001.json';
  await writeFile(store.shardPath(a.gameId, a.genId, rel), '{\n');
  const b = await run();
  assert.equal(b.counts.errors, 1);
  assert.equal((await store.listGames())[0].status, 'partial');
  assert.ok(b.changed.includes(rel));
  assert.equal(b.counts.lines, a.counts.lines);
  assert.deepEqual(b.counts, (await run(undefined, 'full')).counts);
});

test('角色表更新刷新对白，同地址改文保留历史摘录并提示变化', async t => {
  const { run, data, svc } = await setup(t);
  const { gameId } = await run();
  assert.equal((await svc.picks(gameId)).total, 0);
  const first = (await svc.scenes(gameId)).items[0];
  const line = (await svc.scene(gameId, first)).lines[0];
  await svc.addPick(gameId, { refId: line.lineId });
  await writeFile(data('Actors'), (await readFile(data('Actors'), 'utf8')).replace('林澈', '新主角'));
  await run();
  assert.equal((await svc.scene(gameId, first)).lines[0].speakerName, '新主角');
  await writeFile(data('Map001'), (await readFile(data('Map001'), 'utf8')).replace(line.text, '台词已修改。'));
  await run();
  const pick = (await svc.picks(gameId)).items[0];
  assert.equal(pick.stale, false);
  assert.equal(pick.quote, line.text);
  assert.equal(pick.textChanged, true);
});

test('跳转专用分片和编译文件的跳过计数在各代保持一致', async t => {
  const { game, run, svc } = await setup(t, 'renpy-demo');
  await writeFile(path.join(game, 'game', 'intro.rpy'), 'label intro:\n    jump start\n');
  await writeFile(path.join(game, 'game', 'extra.rpyc'), 'fixture');
  const a = await run();
  for (const mode of ['incremental', 'full']) {
    const b = await run(game, mode);
    assert.deepEqual(b.counts, a.counts);
    assert.ok((await svc.routes(b.gameId)).edges.some(e => e.targetLabel === 'start' && e.resolved));
  }
});
