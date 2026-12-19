import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { importGame } from '../lib/ingest.mjs';
import { GameService } from '../lib/service.mjs';

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'game-visible-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const workspace = path.join(root, 'ws');
  const gameRoot = path.join(root, 'game');
  await mkdir(gameRoot);
  const svc = new GameService({ workspace });
  const run = () => importGame({ workspace, gameRoot, consent: true });
  const read = file => readFile(path.join(svc.store.root, file), 'utf8');
  return { gameRoot, svc, run, read };
}

test('限制至第一场时，所有人物引文、选项数量和导出与可见内容一致', async t => {
  const { svc, gameRoot, run, read } = await setup(t);
  await cp(new URL('./fixtures/mv-demo', import.meta.url), gameRoot, { recursive: true });
  const map = path.join(gameRoot, 'www/data/Map002.json');
  const data = JSON.parse(await readFile(map, 'utf8'));
  const secret = '结局在旧灯塔。';
  data.events[1].pages[0].list = [
    { code: 101, parameters: ['Actor1', 1, 0, 2] },
    { code: 401, parameters: [secret] },
    { code: 102, parameters: [['特殊选项', '离开']] },
  ];
  await writeFile(map, JSON.stringify(data));
  const { gameId } = await run();
  const hit = await svc.search(gameId, { query: '特殊选项' });
  assert.equal(hit.items[0].kind, 'choice');
  assert.ok(hit.items[0].sceneId);
  assert.ok(JSON.stringify(await svc.characters(gameId)).includes(secret));
  await svc.saveSettings({ spoiler: { mode: 'scene', maxSceneOrder: 0 } });
  assert.equal((await svc.search(gameId, { query: '特殊选项' })).total, 0);
  assert.ok(!JSON.stringify(await svc.characters(gameId)).includes(secret));
  const { files } = await svc.export(gameId);
  for (const file of Object.values(files)) {
    const out = await read(file);
    assert.ok(!out.includes(secret));
    assert.ok(!out.includes('特殊选项'));
  }
  const canon = JSON.parse(await read(files.canon));
  assert.equal(canon.counts.choices, 1);
  assert.equal(canon.choices.length, 1);
  assert.equal(canon.scenes[0].choiceCount, 1);
});

test('默认过滤 Unity 低置信引文，开启后场景保留标记', async t => {
  const { svc, gameRoot, run, read } = await setup(t);
  const dir = path.join(gameRoot, 'Demo_Data/StreamingAssets');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, '../globalgamemanagers'), 'fixture');
  await writeFile(path.join(dir, 'scene.csv'), 'speaker,text\n小林,你迟到了。\n');
  const { gameId } = await run();
  assert.equal((await svc.scenes(gameId)).total, 0);
  const { files } = await svc.export(gameId);
  for (const file of Object.values(files)) assert.ok(!(await read(file)).includes('你迟到了。'));
  await svc.saveSettings({ includeLowConfidence: true });
  assert.equal((await svc.scenes(gameId)).items[0].lowConfidence, true);
  assert.equal((await svc.characters(gameId)).total, 1);
});

for (const [engine, file, script] of [
  ['renpy', 'game/start.rpy', 'label start:\n    "起点。"\n    jump finish\nlabel finish:\n    "完成。"\n'],
  ['kirikiri', 'main.ks', '*start\n起点。\n@jump target=*finish\n*finish\n完成。\n'],
  ['nscripter', '0.txt', '*start\n起点。@\ngoto *finish\n*finish\n完成。@\n'],
]) {
  test(engine + ' 跳转可解析，起点不列为结局', async t => {
    const { svc, gameRoot, run } = await setup(t);
    await mkdir(path.join(gameRoot, 'game'));
    await writeFile(path.join(gameRoot, file), script);
    const result = await run();
    assert.equal(result.engine.id, engine);
    const routes = await svc.routes(result.gameId);
    const finish = routes.nodes.find(node => node.title === 'finish');
    assert.equal(routes.edges[0].to, finish.sceneId);
    assert.deepEqual(routes.endings, [finish.sceneId]);
  });
}

test('新代列表与台词分页不遍历所有分片，三件套共用一次台词扫描', async t => {
  const { svc, gameRoot, run } = await setup(t);
  const dir = path.join(gameRoot, 'game');
  await mkdir(dir);
  const lines = Array.from({ length: 205 }, (_, i) => '    "第' + i + '句。"');
  await writeFile(path.join(dir, 'a.rpy'), ['label start:', ...lines].join('\n'));
  await writeFile(path.join(dir, 'b.rpy'), 'label end:\n    "结束了。"\n');
  const { gameId } = await run();
  let scans = 0;
  const iterate = svc.store.iterateShards.bind(svc.store);
  svc.store.iterateShards = (...args) => { scans++; return iterate(...args); };
  const { items } = await svc.scenes(gameId);
  const { sceneId, lineCount } = items.find(item => item.title === 'start');
  assert.equal(lineCount, 205);
  assert.equal((await svc.scene(gameId, { sceneId })).lines.length, 200);
  assert.equal((await svc.scene(gameId, { sceneId, offset: 200 })).lines.length, 5);
  assert.equal(scans, 0);
  await svc.export(gameId);
  assert.equal(scans, 1);
});
