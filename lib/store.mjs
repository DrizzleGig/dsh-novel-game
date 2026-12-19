import path from 'node:path';
import { readFileSync } from 'node:fs';
import { copyFile, readdir, readFile, rm } from 'node:fs/promises';
import { assertSafeId, checkDataDirs, pathKey, pluginRoot } from './core/paths.mjs';
import { GameError, ErrorCode } from './core/errors.mjs';
import {
  appendJsonl,
  ensureDir,
  readJson,
  readJsonl,
  writeJsonAtomic,
  writeJsonl,
} from './core/jsonl.mjs';
import { sha256File } from './core/hash.mjs';
import { shardKey } from './core/ids.mjs';

const SCHEMA_VERSION = 1;
// 版本从 package.json 读，避免代码里的常量与发布版本不一致。
const TOOL_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

/**
 * .dsh-novel-game/ 的唯一读写入口。
 * 布局见方案 §10：games/<gameId>/generations/<genId>/story/...
 */
export class GameStore {
  constructor(workspace) {
    this.workspace = path.resolve(workspace);
    this.root = pluginRoot(this.workspace);
  }

  async init() {
    await checkDataDirs(this.workspace);
    await ensureDir(path.join(this.root, 'games'));
    await ensureDir(path.join(this.root, 'jobs'));
  }

  libraryPath() {
    return path.join(this.root, 'library.json');
  }

  settingsPath() {
    return path.join(this.root, 'settings.json');
  }

  gameDir(gameId) {
    return path.join(this.root, 'games', assertSafeId(gameId, 'gameId'));
  }

  manifestPath(gameId) {
    return path.join(this.gameDir(gameId), 'manifest.json');
  }

  genDir(gameId, genId) {
    return path.join(this.gameDir(gameId), 'generations', assertSafeId(genId, 'generation'));
  }

  storyDir(gameId, genId) {
    return path.join(this.genDir(gameId, genId), 'story');
  }

  shardPath(gameId, genId, relPath) {
    return path.join(this.storyDir(gameId, genId), 'shards', `${shardKey(relPath)}.jsonl`);
  }

  scenesPath(gameId, genId) {
    return path.join(this.storyDir(gameId, genId), 'scenes.jsonl');
  }

  choicesPath(gameId, genId) {
    return path.join(this.storyDir(gameId, genId), 'choices.jsonl');
  }

  glossaryPath(gameId, genId) {
    return path.join(this.genDir(gameId, genId), 'glossary.jsonl');
  }

  picksPath(gameId) {
    return path.join(this.gameDir(gameId), 'picks.jsonl');
  }

  notesPath(gameId) {
    return path.join(this.gameDir(gameId), 'notes.json');
  }

  exportsDir(gameId) {
    return path.join(this.gameDir(gameId), 'exports');
  }

  async readLibrary() {
    try {
      const library = JSON.parse(await readFile(this.libraryPath(), 'utf8'));
      if (library?.schemaVersion !== SCHEMA_VERSION || !Array.isArray(library.games)) {
        throw new Error('索引格式错误');
      }
      const ids = new Set();
      const roots = new Set();
      for (const game of library.games) {
        const id = assertSafeId(game.gameId, 'gameId');
        if (!path.isAbsolute(game.root) || ids.has(id) || roots.has(pathKey(game.root))) {
          throw new Error('游戏 ID 或来源重复或无效');
        }
        ids.add(id);
        roots.add(pathKey(game.root));
      }
      return library;
    } catch (error) {
      if (error.code === 'ENOENT') return { schemaVersion: SCHEMA_VERSION, games: [] };
      throw new GameError(ErrorCode.IO_ERROR, '游戏库索引损坏或不可读，请先恢复 library.json：' + error.message);
    }
  }

  async listGames() {
    const library = await this.readLibrary();
    return Array.isArray(library.games) ? library.games : [];
  }

  /**
   * 读 manifest：文件不存在返回 null；存在但损坏必须抛错。
   * 否则损坏会被当成「首次导入」，随后的 prune 可能删掉仍可读的旧代。
   */
  async readManifest(gameId) {
    try {
      const data = JSON.parse(await readFile(this.manifestPath(gameId), 'utf8'));
      if (data?.schemaVersion !== SCHEMA_VERSION || data.gameId !== gameId ||
          !path.isAbsolute(data.root) || !Array.isArray(data.sources) ||
          !data.generations?.some(item => item.id === data.activeGeneration)) {
        throw new Error('游戏清单结构错误');
      }
      assertSafeId(data.activeGeneration, 'generation');
      return data;
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw new GameError(ErrorCode.IO_ERROR, `manifest 损坏或不可读：${gameId}（${error.message}）`, { gameId });
    }
  }

  async readSettings() {
    return (await readJson(this.settingsPath())) ?? {
      schemaVersion: SCHEMA_VERSION,
      spoiler: { mode: 'all', maxSceneOrder: null, hiddenRoutes: [], hideEndings: false },
      maxQuoteChars: 120,
      collectNotes: false,
    };
  }

  async saveSettings(settings) {
    await checkDataDirs(this.workspace);
    await writeJsonAtomic(this.settingsPath(), { schemaVersion: SCHEMA_VERSION, ...settings });
  }

  async beginGeneration(gameId, { previous = null } = {}) {
    await checkDataDirs(this.workspace, gameId);
    await ensureDir(this.gameDir(gameId));
    const existing = previous?.generations?.length ?? 0;
    const genId = `gen-${String(existing + 1).padStart(4, '0')}-${Date.now().toString(36)}`;
    await ensureDir(this.storyDir(gameId, genId));
    await ensureDir(path.dirname(this.shardPath(gameId, genId, 'x')));
    return genId;
  }

  async writeShard(gameId, genId, relPath, rows) {
    const file = this.shardPath(gameId, genId, relPath);
    await writeJsonl(file, rows);
    return sha256File(file);
  }

  async copyShard(gameId, fromGen, toGen, relPath, expectedHash) {
    const from = this.shardPath(gameId, fromGen, relPath);
    const to = this.shardPath(gameId, toGen, relPath);
    await ensureDir(path.dirname(to));
    try {
      await copyFile(from, to);
      if (await sha256File(to) === expectedHash) return true;
    } catch {
      // 旧分片缺失，重新抽取。
    }
    await rm(to, { force: true });
    return false;
  }

  async writeAggregates(gameId, genId, { scenes, choices, glossary }) {
    await writeJsonl(this.scenesPath(gameId, genId), scenes);
    await writeJsonl(this.choicesPath(gameId, genId), choices);
    await writeJsonl(this.glossaryPath(gameId, genId), glossary);
  }

  async *iterateScene(gameId, genId, scene) {
    if (scene.lineCount === 0) return;
    if (!scene.src?.relPath || scene.lineCount == null) {
      yield* this.iterateShards(gameId, genId);
      return;
    }
    yield* readJsonl(this.shardPath(gameId, genId, scene.src.relPath));
  }

  async readScenes(gameId, genId) {
    const rows = [];
    for await (const row of readJsonl(this.scenesPath(gameId, genId))) rows.push(row);
    return rows;
  }

  async readChoices(gameId, genId) {
    const rows = [];
    for await (const row of readJsonl(this.choicesPath(gameId, genId))) rows.push(row);
    return rows;
  }

  async readGlossary(gameId, genId) {
    const rows = [];
    for await (const row of readJsonl(this.glossaryPath(gameId, genId))) rows.push(row);
    return rows;
  }

  async readPicks(gameId) {
    const rows = [];
    try {
      for await (const row of readJsonl(this.picksPath(gameId))) rows.push(row);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return rows;
  }

  async addPick(gameId, pick) {
    await checkDataDirs(this.workspace, gameId);
    await appendJsonl(this.picksPath(gameId), [pick]);
    return pick;
  }

  async writePicks(gameId, rows) {
    await checkDataDirs(this.workspace, gameId);
    await writeJsonl(this.picksPath(gameId), rows);
    return rows;
  }

  async readNotes(gameId) {
    return (await readJson(this.notesPath(gameId))) ?? { schemaVersion: SCHEMA_VERSION, notes: [] };
  }

  async writeNotes(gameId, notes) {
    await writeJsonAtomic(this.notesPath(gameId), { schemaVersion: SCHEMA_VERSION, ...notes });
  }

  /** 迭代某个 generation 的所有分片行（跳过聚合文件）。 */
  async *iterateShards(gameId, genId) {
    const dir = path.join(this.storyDir(gameId, genId), 'shards');
    const files = (await readdir(dir)).filter((name) => name.endsWith('.jsonl')).sort();
    for (const file of files) {
      for await (const row of readJsonl(path.join(dir, file))) yield row;
    }
  }

  async finalizeGeneration(gameId, {
    genId,
    title,
    engine,
    root,
    consent,
    sources,
    coverage,
    counts,
    fingerprint,
    previous = null,
  }) {
    const now = new Date().toISOString();
    const generations = Array.isArray(previous?.generations) ? [...previous.generations] : [];
    generations.push({ id: genId, createdAt: now, status: counts.errors > 0 ? 'partial' : 'ready', counts });
    const manifest = {
      schemaVersion: SCHEMA_VERSION,
      gameId,
      title,
      engine,
      root,
      readOnly: true,
      cacheVersion: 2,
      consent: consent ?? previous?.consent ?? null,
      fingerprint: fingerprint ?? previous?.fingerprint ?? null,
      activeGeneration: genId,
      generations: generations.slice(-2),
      sources,
      coverage,
      counts,
      toolVersion: TOOL_VERSION,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    };
    const library = await this.readLibrary();
    const games = Array.isArray(library.games) ? library.games.filter((game) => game.gameId !== gameId) : [];
    games.push({
      gameId,
      title,
      engine: engine?.label ?? '',
      engineId: engine?.id ?? '',
      root,
      status: counts.errors > 0 ? 'partial' : 'ready',
      counts,
      coverage: coverage?.summary ?? null,
      activeGeneration: genId,
      importedAt: previous?.createdAt ?? now,
      updatedAt: now,
    });
    await writeJsonAtomic(this.manifestPath(gameId), manifest);
    try {
      await writeJsonAtomic(this.libraryPath(), { schemaVersion: SCHEMA_VERSION, games });
    } catch (error) {
      // 索引更新失败时恢复先前可见的清单，不清理旧代。
      if (previous) await writeJsonAtomic(this.manifestPath(gameId), previous);
      else await rm(this.manifestPath(gameId), { force: true });
      throw error;
    }
    return manifest;
  }

  /** 只保留当前代与上一代（keep = 总代数）。 */
  async pruneGenerations(gameId, keep = 2) {
    const manifest = await this.readManifest(gameId);
    if (!manifest?.generations?.length) return;
    const history = manifest.generations.filter((gen) => gen.id !== manifest.activeGeneration);
    const kept = history.slice(-Math.max(0, keep - 1)).map((gen) => gen.id);
    const keepIds = new Set([manifest.activeGeneration, ...kept]);
    const dir = path.join(this.gameDir(gameId), 'generations');
    let entries = [];
    try {
      entries = await readdir(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!keepIds.has(entry)) await rm(path.join(dir, entry), { recursive: true, force: true });
    }
  }
}

export { SCHEMA_VERSION, TOOL_VERSION };
