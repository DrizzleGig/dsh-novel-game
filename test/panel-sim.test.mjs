import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { cp, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { GameService } from '../lib/service.mjs';
import { DESCRIPTORS } from '../lib/remote-contract.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MV = path.join(HERE, 'fixtures', 'mv-demo');
const SESSION = 'session-sim';

/** 用真实 service 模拟面板 remote：签名与 client 调用完全一致。 */
function fakeRemote(service, pickedPath) {
  return {
    async status() { return service.status(); },
    async detect(_sid, options) { return service.detect({ gameRoot: options.path }); },
    async import(_sid, options) { return service.startImport({ gameRoot: options.path, consent: options.consent, mode: options.mode }); },
    async jobStatus(_sid, options) { return service.jobStatus(options.jobId); },
    async cancelJob(_sid, options) { return service.cancelJob(options.jobId); },
    async scenes(_sid, options) { return service.scenes(options.gameId, options); },
    async scene(_sid, options) { return service.scene(options.gameId, options); },
    async search(_sid, options) { return service.search(options.gameId, options); },
    async routes(_sid, options) { return service.routes(options.gameId); },
    async characters(_sid, options) { return service.characters(options.gameId); },
    async glossary(_sid, options) { return service.glossary(options.gameId, options); },
    async picks(_sid, options) { return service.picks(options.gameId); },
    async addPick(_sid, options) { return service.addPick(options.gameId, options); },
    async remapPick(_sid, options) { return service.remapPick(options.gameId, options); },
    async pickPath() { return { kind: 'folder', canceled: false, path: pickedPath }; },
    async export(_sid, options) { return service.export(options.gameId, { formats: options.formats }); },
    async saveSettings(_sid, options) { return service.saveSettings(options); },
  };
}

const unwrap = (value) => {
  if (!value || value.ok === false) throw new Error(value?.message || '调用失败');
  return value;
};

async function setup() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'dsh-game-panel-'));
  const workspace = path.join(tmp, 'ws');
  const game = path.join(tmp, 'game');
  await mkdir(workspace, { recursive: true });
  await cp(MV, game, { recursive: true });
  const service = new GameService({ workspace });
  await service.init();
  return { tmp, workspace, game, service, remote: fakeRemote(service, game) };
}

test('面板模拟：选目录 → 探测 → 导入 → 浏览 → 摘录 → 导出', async () => {
  const { game, remote, workspace } = await setup();

  const empty = unwrap(await remote.status(SESSION));
  assert.equal(empty.games, 0);

  const picked = unwrap(await remote.pickPath(SESSION, { kind: 'folder' }));
  assert.equal(picked.canceled, false);
  assert.equal(picked.path, game);

  const detected = unwrap(await remote.detect(SESSION, { path: picked.path }));
  assert.equal(detected.chosen.engineId, 'rpgmaker');
  assert.ok(detected.containers.some((c) => c.textBearing));

  const started = unwrap(await remote.import(SESSION, { path: picked.path, consent: true, mode: 'incremental' }));
  let job = unwrap(await remote.jobStatus(SESSION, { jobId: started.jobId })).job;
  for (let i = 0; i < 100 && job.status === 'running'; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    job = unwrap(await remote.jobStatus(SESSION, { jobId: started.jobId })).job;
  }
  assert.equal(job.status, 'done');
  const gameId = job.result.gameId;

  const list = unwrap(await remote.status(SESSION));
  assert.equal(list.games, 1);
  assert.ok(list.list[0].counts.lines > 0);

  const scenes = unwrap(await remote.scenes(SESSION, { gameId }));
  assert.ok(scenes.items.length >= 3);
  const detail = unwrap(await remote.scene(SESSION, { gameId, sceneId: scenes.items[0].sceneId }));
  assert.ok(detail.lines.length >= 1);

  const pick = unwrap(await remote.addPick(SESSION, { gameId, kind: 'line', refId: detail.lines[0].lineId }));
  assert.ok(pick.pickId);
  const picks = unwrap(await remote.picks(SESSION, { gameId }));
  assert.equal(picks.items[0].quote, detail.lines[0].text);

  const routes = unwrap(await remote.routes(SESSION, { gameId }));
  assert.ok(routes.nodes.length >= 3);

  const people = unwrap(await remote.characters(SESSION, { gameId }));
  assert.ok(people.characters.length >= 1);

  const exported = unwrap(await remote.export(SESSION, { gameId, formats: ['story', 'canon', 'brief'] }));
  assert.ok(exported.files.story && exported.files.canon && exported.files.brief);
  const story = await readFile(path.join(workspace, '.dsh-novel-game', exported.files.story), 'utf8');
  assert.match(story, /剧情稿/);

  await unwrap(await remote.saveSettings(SESSION, { spoiler: { mode: 'scene', maxSceneOrder: 0 } }));
  const limited = unwrap(await remote.scenes(SESSION, { gameId }));
  assert.equal(limited.total, 1);
});

test('面板契约：remote 描述符与 client 实现一致', async () => {
  const methods = DESCRIPTORS.map((descriptor) => descriptor.method);
  for (const method of ['status', 'detect', 'import', 'scenes', 'scene', 'search', 'routes', 'characters', 'glossary', 'picks', 'addPick', 'remapPick', 'pickPath', 'export', 'saveSettings']) {
    assert.ok(methods.includes(method), `缺少 ${method}`);
  }
  const source = await readFile(path.join(HERE, '..', 'client.js'), 'utf8');
  for (const id of ['paper', 'night', 'forest', 'ocean', 'rose', 'ink']) {
    assert.ok(source.includes(`id: "${id}"`), `缺少底色 ${id}`);
  }
  assert.match(source, /选择文件夹/);
  assert.match(source, /选择文件/);
  assert.match(source, /remote\.pickPath/);
  assert.match(source, /saveSettings/);
});
