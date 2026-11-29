/**
 * Host half of the game sidebar. Every UI call goes through the same
 * GameService as the agent tools, so panel and agent never disagree.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { SessionId } from '@deepseek-ai/dsh-session';
import { DESCRIPTORS } from './remote-contract.js';
import { bindRemoteMethods, runRemoteInitializers } from './typert-bind.js';
import { GameStore } from './store.mjs';
import { GameService } from './service.mjs';
import { pickPath } from './picker.mjs';
import { REMOTE_INJECT } from './inject.mjs';

const fail = (message) => {
  throw new Error(message);
};

class GamePanelRemote extends TypertRemoteService {
  static inject = REMOTE_INJECT;

  constructor(ctx) {
    super(ctx, 'gamePanel');
    runRemoteInitializers(this);
    ctx.typert.register({
      package: 'dsh-novel-game',
      face: 'host',
      schemas: [],
      model: { services: [], events: [], objects: [] },
      invocations: DESCRIPTORS,
    });
  }

  agent(id) {
    const agent = this.ctx.agents.get(SessionId(id));
    if (!agent) fail('会话尚未加载或已关闭，请重新打开会话后重试。');
    return agent;
  }

  async dirFor(id) {
    const agent = this.agent(id);
    const dir = await this.ctx.workingDirectory.ensure(agent);
    if (!dir) fail('拿不到当前工作区。');
    await fs.mkdir(path.join(dir, '.dsh-novel-game'), { recursive: true }).catch(() => undefined);
    return dir;
  }

  async service(id) {
    const dir = await this.dirFor(id);
    const store = new GameStore(dir);
    await store.init();
    return new GameService({ workspace: dir, store });
  }

  async status(id) {
    return (await this.service(id)).status();
  }

  async listGames(id) {
    return (await this.service(id)).listGames();
  }

  async detect(id, options = {}) {
    const service = await this.service(id);
    return service.detect({ gameRoot: path.resolve(String(options.path ?? '')) });
  }

  async import(id, options = {}) {
    const service = await this.service(id);
    return service.startImport({
      gameRoot: path.resolve(String(options.path ?? '')),
      consent: options.consent === true,
      mode: options.mode === 'full' ? 'full' : 'incremental',
    });
  }

  async jobStatus(id, options = {}) {
    return (await this.service(id)).jobStatus(String(options.jobId ?? ''));
  }

  async cancelJob(id, options = {}) {
    return (await this.service(id)).cancelJob(String(options.jobId ?? ''));
  }

  async scenes(id, options = {}) {
    return (await this.service(id)).scenes(String(options.gameId ?? ''), {
      offset: Number(options.offset ?? 0),
      limit: Number(options.limit ?? 100),
    });
  }

  async scene(id, options = {}) {
    return (await this.service(id)).scene(String(options.gameId ?? ''), {
      sceneId: String(options.sceneId ?? ''),
      offset: Number(options.offset ?? 0),
      limit: Number(options.limit ?? 200),
    });
  }

  async search(id, options = {}) {
    return (await this.service(id)).search(String(options.gameId ?? ''), {
      query: String(options.query ?? ''),
      limit: Number(options.limit ?? 30),
    });
  }

  async characters(id, options = {}) {
    return (await this.service(id)).characters(String(options.gameId ?? ''));
  }

  async routes(id, options = {}) {
    return (await this.service(id)).routes(String(options.gameId ?? ''));
  }

  async glossary(id, options = {}) {
    return (await this.service(id)).glossary(String(options.gameId ?? ''), {
      kind: options.kind ? String(options.kind) : undefined,
      limit: Number(options.limit ?? 100),
    });
  }

  async picks(id, options = {}) {
    return (await this.service(id)).picks(String(options.gameId ?? ''));
  }

  async addPick(id, options = {}) {
    return (await this.service(id)).addPick(String(options.gameId ?? ''), {
      kind: options.kind ? String(options.kind) : 'line',
      refId: String(options.refId ?? ''),
      note: String(options.note ?? ''),
      tags: Array.isArray(options.tags) ? options.tags.map(String) : [],
    });
  }

  async remapPick(id, options = {}) {
    return (await this.service(id)).remapPick(String(options.gameId ?? ''), { pickId: String(options.pickId ?? '') });
  }

  async pickPath(id, options = {}) {
    return pickPath({ kind: options.kind === 'file' ? 'file' : 'folder' });
  }

  async export(id, options = {}) {
    const formats = Array.isArray(options.formats) && options.formats.length ? options.formats.map(String) : undefined;
    return (await this.service(id)).export(String(options.gameId ?? ''), { formats });
  }

  async getSettings(id) {
    return (await this.service(id)).settings();
  }

  async saveSettings(id, options = {}) {
    const service = await this.service(id);
    return service.saveSettings(options);
  }
}

bindRemoteMethods(
  GamePanelRemote,
  Object.fromEntries(DESCRIPTORS.map((descriptor) => [descriptor.method, 'GameResult'])),
  (method, name) => Remote(name),
);

export default GamePanelRemote;
