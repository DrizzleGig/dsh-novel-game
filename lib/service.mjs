import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { GameStore, TOOL_VERSION } from './store.mjs';
import { GameError, ErrorCode } from './core/errors.mjs';
import { checkDataDirs, validateImportRoots } from './core/paths.mjs';
import { sha256Hex } from './core/hash.mjs';
import { pickIdOf } from './core/ids.mjs';
import { planImport, importGame, withFileLock } from './ingest.mjs';
import { writeFileAtomic } from './core/jsonl.mjs';
import { JobRunner } from './jobs.mjs';

const MAX_QUOTE = 120;

function nowIso() {
  return new Date().toISOString();
}

function stamp() {
  return nowIso().replace(/[:.]/g, '-');
}

function summarizeScene(scene, stats = {}) {
  return {
    sceneId: scene.sceneId,
    seq: scene.seq ?? 0,
    title: scene.title,
    container: scene.container,
    lowConfidence: scene.lowConfidence === true,
    lineCount: stats.lines ?? scene.lineCount ?? 0,
    choiceCount: stats.choices ?? scene.choiceCount ?? 0,
    conditions: scene.conditions ?? null,
    src: scene.src ? { relPath: scene.src.relPath, path: scene.src.path } : null,
  };
}

export class GameService {
  constructor({ workspace, store } = {}) {
    this.workspace = path.resolve(workspace);
    this.store = store ?? new GameStore(this.workspace);
    this.jobs = new JobRunner(this.store);
  }

  async init() {
    await this.store.init();
  }

  /** 后台导入：立即返回 jobId，进度写 jobs/<id>.json。 */
  async startImport({ gameRoot, mode = 'incremental', consent = false } = {}) {
    if (consent !== true) throw new GameError(ErrorCode.CONSENT_REQUIRED, '需要作者确认本地合法持有该游戏副本（consent=true）');
    await validateImportRoots(this.workspace, gameRoot);
    const job = await this.jobs.create({ kind: 'import', gameRoot, meta: { mode } });
    void this.runImportJob(job.jobId, { gameRoot, mode });
    return { jobId: job.jobId, status: 'running' };
  }

  async runImportJob(jobId, { gameRoot, mode }) {
    try {
      const result = await importGame({
        workspace: this.workspace,
        gameRoot,
        consent: true,
        mode,
        onProgress: (progress) => {
          this.jobs.update(jobId, { progress }).catch(() => {});
        },
        shouldCancel: () => this.jobs.isCanceled(jobId),
        onCommit: () => this.jobs.beginCommit(jobId),
      });
      await this.jobs.update(jobId, { status: 'done', result, progress: { phase: 'done', done: 1, total: 1 } });
    } catch (error) {
      await this.jobs.update(jobId, {
        status: error?.code === 'CANCELED' ? 'canceled' : 'failed',
        error: { code: error?.code ?? 'IO_ERROR', message: String(error?.message ?? error) },
        progress: { phase: 'stopped', done: 0, total: 0 },
      }).catch(() => {});
    } finally {
      this.jobs.finish(jobId);
    }
  }

  async jobStatus(jobId) {
    const job = await this.jobs.get(jobId);
    return { job };
  }

  async cancelJob(jobId) {
    const { status } = await this.jobs.cancel(jobId);
    return { jobId, status };
  }

  async settings() {
    return this.store.readSettings();
  }

  async saveSettings(patch = {}) {
    const current = await this.store.readSettings();
    const next = {
      ...current,
      ...patch,
      spoiler: { ...current.spoiler, ...(patch.spoiler ?? {}) },
    };
    await this.store.saveSettings(next);
    return next;
  }

  async status() {
    const games = await this.store.listGames();
    return {
      games: games.length,
      list: games,
      settings: await this.store.readSettings(),
      toolVersion: TOOL_VERSION,
    };
  }

  async listGames() {
    return { games: await this.store.listGames() };
  }

  async detect({ gameRoot }) {
    const plan = await planImport({ gameRoot });
    return {
      candidates: plan.candidates,
      chosen: {
        engineId: plan.chosen.engineId,
        label: plan.chosen.label,
        variant: plan.chosen.variant ?? null,
        confidence: plan.chosen.confidence,
        evidence: plan.chosen.evidence ?? [],
      },
      meta: plan.meta,
      containers: plan.containers.map((container) => ({ rel: container.rel, kind: container.kind, textBearing: container.textBearing !== false })),
    };
  }

  async manifest(gameId) {
    const manifest = await this.store.readManifest(gameId);
    if (!manifest) throw new GameError(ErrorCode.NOT_FOUND, `游戏不存在：${gameId}`);
    return manifest;
  }

  async active(gameId) {
    const manifest = await this.manifest(gameId);
    const genId = manifest.activeGeneration;
    const [scenes, choices] = await Promise.all([
      this.store.readScenes(gameId, genId),
      this.store.readChoices(gameId, genId),
    ]);
    return { manifest, genId, scenes, choices };
  }

  visibleScenes(scenes, settings) {
    const spoiler = settings?.spoiler ?? {};
    let visible = scenes;
    if (!settings?.includeLowConfidence) {
      visible = visible.filter((scene) => scene.lowConfidence !== true);
    }
    if (spoiler.mode === 'scene' && Number.isFinite(Number(spoiler.maxSceneOrder))) {
      const max = Number(spoiler.maxSceneOrder);
      visible = visible.filter((scene) => (scene.seq ?? 0) <= max);
    }
    return visible;
  }

  async sceneCounts(gameId, genId) {
    const counts = new Map();
    for await (const row of this.store.iterateShards(gameId, genId)) {
      if (row.t !== 'line') continue;
      const entry = counts.get(row.sceneId) ?? { lines: 0 };
      entry.lines += 1;
      counts.set(row.sceneId, entry);
    }
    return counts;
  }

  async scenes(gameId, { offset = 0, limit = 100, query = '' } = {}) {
    const { manifest, genId, scenes, choices } = await this.active(gameId);
    const settings = await this.store.readSettings();
    const needle = String(query).trim().toLowerCase();
    const visible = this.visibleScenes(scenes, settings)
      .filter(scene => !needle || String(scene.title ?? '').toLowerCase().includes(needle));
    const page = visible.slice(offset, offset + limit);
    const counts = page.some(scene => scene.lineCount == null) ? await this.sceneCounts(gameId, genId) : new Map();
    const choiceCounts = new Map();
    for (const choice of choices) {
      choiceCounts.set(choice.sceneId, (choiceCounts.get(choice.sceneId) ?? 0) + 1);
    }
    const items = page
      .map((scene) => summarizeScene(scene, { ...(counts.get(scene.sceneId) ?? {}), choices: choiceCounts.get(scene.sceneId) ?? 0 }));
    return {
      gameId,
      generation: genId,
      total: visible.length,
      offset,
      limit,
      items,
      spoiler: settings.spoiler,
      counts: manifest.counts,
    };
  }

  async scene(gameId, { sceneId, lineId, offset = 0, limit = 200 } = {}) {
    const { manifest, genId, scenes, choices } = await this.active(gameId);
    const scene = scenes.find((row) => row.sceneId === sceneId);
    if (!scene) throw new GameError(ErrorCode.NOT_FOUND, `场景不存在：${sceneId}`);
    const settings = await this.store.readSettings();
    const visible = this.visibleScenes(scenes, settings);
    if (!visible.some((row) => row.sceneId === sceneId)) {
      throw new GameError(ErrorCode.NOT_FOUND, '该场景在剧透边界之外（可在设置里放宽）');
    }
    const lines = [];
    for await (const row of this.store.iterateScene(gameId, genId, scene)) {
      if (row.t === 'line' && row.sceneId === sceneId) lines.push(row);
    }
    lines.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (lineId) {
      const index = lines.findIndex(row => row.lineId === lineId);
      if (index < 0) throw new GameError(ErrorCode.NOT_FOUND, '台词位置已变化，请刷新后重试');
      offset = Math.floor(index / limit) * limit;
    }
    const sceneChoices = choices.filter((row) => row.sceneId === sceneId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return {
      game: { gameId, title: manifest.title, engine: manifest.engine, generation: genId },
      scene: summarizeScene(scene, { lines: lines.length, choices: sceneChoices.length }),
      total: lines.length,
      offset,
      limit,
      lines: lines.slice(offset, offset + limit).map((line) => ({
        lineId: line.lineId,
        order: line.order,
        kind: line.kind,
        speakerName: line.speakerName,
        text: line.text,
        refs: line.refs ?? {},
        src: line.src ? { relPath: line.src.relPath, path: line.src.path } : null,
      })),
      choices: sceneChoices.map((choice) => ({
        choiceId: choice.choiceId,
        prompt: choice.prompt,
        options: choice.options,
        src: choice.src ? { relPath: choice.src.relPath, path: choice.src.path } : null,
      })),
    };
  }

  async search(gameId, { query, limit = 30, offset = 0 } = {}) {
    const text = String(query ?? '').trim();
    if (!text) throw new GameError(ErrorCode.INVALID_INPUT, 'query 不能为空');
    const needle = text.toLowerCase();
    const { genId, scenes, choices } = await this.active(gameId);
    const settings = await this.store.readSettings();
    const visible = new Set(this.visibleScenes(scenes, settings).map((scene) => scene.sceneId));
    const sceneMap = new Map(scenes.map((scene) => [scene.sceneId, scene]));
    const hits = [];
    for await (const row of this.store.iterateShards(gameId, genId)) {
      if (row.t !== 'line' || !visible.has(row.sceneId)) continue;
      const haystack = `${row.speakerName ?? ''} ${row.text ?? ''}`.toLowerCase();
      if (!haystack.includes(needle)) continue;
      const scene = sceneMap.get(row.sceneId);
      hits.push({
        kind: 'line',
        lineId: row.lineId,
        sceneId: row.sceneId,
        sceneSeq: scene?.seq ?? 0,
        sceneTitle: scene?.title ?? '',
        speakerName: row.speakerName ?? null,
        text: row.text,
        order: row.order ?? 0,
      });
    }
    for (const choice of choices) {
      if (!visible.has(choice.sceneId)) continue;
      const scene = sceneMap.get(choice.sceneId);
      for (const option of choice.options) {
        if (!String(option.text).toLowerCase().includes(needle)) continue;
        hits.push({
          kind: 'choice', choiceId: choice.choiceId, optionId: option.id, text: option.text,
          sceneId: choice.sceneId, sceneTitle: scene.title, sceneSeq: scene.seq, order: choice.order,
        });
      }
    }
    const glossary = await this.store.readGlossary(gameId, genId);
    for (const row of glossary) {
      if (`${row.name} ${row.description}`.toLowerCase().includes(needle)) {
        hits.push({
          kind: 'glossary',
          glossaryId: row.glossaryId,
          term: row.name,
          termKind: row.kind,
          description: row.description,
          sceneTitle: '词条',
          sceneSeq: Number.MAX_SAFE_INTEGER,
        });
      }
    }
    hits.sort((a, b) => (a.sceneSeq ?? 0) - (b.sceneSeq ?? 0) || (a.order ?? 0) - (b.order ?? 0));
    return { gameId, query: text, total: hits.length, offset, limit, items: hits.slice(offset, offset + limit) };
  }

  async characters(gameId) {
    const { genId, scenes } = await this.active(gameId);
    const visible = this.visibleScenes(scenes, await this.store.readSettings());
    return this.collectCharacters(gameId, genId, visible, this.store.iterateShards(gameId, genId));
  }

  async collectCharacters(gameId, genId, scenes, rows) {
    const seqOfScene = new Map(scenes.map((scene) => [scene.sceneId, scene.seq ?? 0]));
    const titleOfScene = new Map(scenes.map((scene) => [scene.sceneId, scene.title]));
    const map = new Map();
    for await (const row of rows) {
      if (row.t !== 'line' || !row.speakerName || !seqOfScene.has(row.sceneId)) continue;
      const name = row.speakerName;
      const entry = map.get(name) ?? { name, lineCount: 0, sceneIds: new Set(), quotes: [], firstSeq: Number.MAX_SAFE_INTEGER };
      entry.lineCount += 1;
      entry.sceneIds.add(row.sceneId);
      if (seqOfScene.get(row.sceneId) < entry.firstSeq) {
        entry.firstSeq = seqOfScene.get(row.sceneId);
        entry.firstId = row.sceneId;
      }
      const text = String(row.text ?? '').trim();
      if (text.length >= 4 && text.length <= 60 && entry.quotes.length < 5) {
        entry.quotes.push({ text, sceneId: row.sceneId, lineId: row.lineId });
      }
      map.set(name, entry);
    }
    const glossary = await this.store.readGlossary(gameId, genId);
    for (const term of glossary.filter((row) => row.kind === 'actor')) {
      const entry = map.get(term.name);
      if (entry && term.aliases?.length) entry.aliases = term.aliases;
    }
    const characters = [...map.values()]
      .sort((a, b) => b.lineCount - a.lineCount || a.name.localeCompare(b.name))
      .map((entry) => ({
        characterId: `p_${entry.name}`,
        name: entry.name,
        aliases: entry.aliases ?? [],
        lineCount: entry.lineCount,
        firstScene: { sceneId: entry.firstId ?? null, title: titleOfScene.get(entry.firstId) ?? '', seq: entry.firstSeq },
        sceneCount: entry.sceneIds.size,
        quotes: entry.quotes,
      }));
    return { gameId, total: characters.length, characters };
  }

  async glossary(gameId, { kind, offset = 0, limit = 100 } = {}) {
    const { manifest, genId } = await this.active(gameId);
    let rows = await this.store.readGlossary(gameId, genId);
    if (kind) rows = rows.filter((row) => row.kind === kind);
    return {
      gameId,
      generation: manifest.activeGeneration,
      total: rows.length,
      offset,
      limit,
      items: rows.slice(offset, offset + limit).map((row) => ({
        glossaryId: row.glossaryId,
        kind: row.kind,
        name: row.name,
        aliases: row.aliases,
        description: row.description,
        src: row.src ? { relPath: row.src.relPath, path: row.src.path } : null,
      })),
    };
  }

  async addPick(gameId, { kind = 'line', refId, note = '', tags = [] } = {}) {
    if (!refId) throw new GameError(ErrorCode.INVALID_INPUT, 'refId 不能为空');
    const manifest = await this.manifest(gameId);
    let quote = '';
    let textHash = null;
    if (kind === 'line') {
      const scenes = await this.store.readScenes(gameId, manifest.activeGeneration);
      const visible = new Set(this.visibleScenes(scenes, await this.settings()).map(scene => scene.sceneId));
      for await (const row of this.store.iterateShards(gameId, manifest.activeGeneration)) {
        if (row.t === 'line' && row.lineId === refId) {
          if (!visible.has(row.sceneId)) throw new GameError(ErrorCode.NOT_FOUND, '该台词不在当前可见范围内');
          quote = String(row.text ?? '').slice(0, MAX_QUOTE);
          textHash = sha256Hex(String(row.text ?? ''));
          break;
        }
      }
    }
    if (kind === 'line' && !textHash) throw new GameError(ErrorCode.NOT_FOUND, '摘录台词不存在');
    const pick = {
      textHash,
      pickId: pickIdOf(gameId, kind, refId),
      kind,
      refId,
      quote,
      note: String(note ?? ''),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      generation: manifest.activeGeneration,
      createdAt: nowIso(),
    };
    return this.withPickLock(gameId, async () => {
      const previous = await this.store.readPicks(gameId);
      const existing = previous.find(row => row.kind === kind && row.refId === refId &&
        row.textHash === textHash && (row.note ?? '') === pick.note &&
        JSON.stringify(row.tags ?? []) === JSON.stringify(pick.tags));
      if (existing) return { ...existing, duplicate: true };
      // 同一句可以有不同的创作批注，旧摘录和改绑后的标识必须保留。
      const ids = new Set(previous.map(row => row.pickId));
      for (let n = 1; ids.has(pick.pickId); n++) pick.pickId = pickIdOf(gameId, kind, refId + '#' + n);
      await this.store.addPick(gameId, pick);
      return pick;
    });
  }

  async withPickLock(gameId, operation) {
    await checkDataDirs(this.workspace, gameId);
    const dir = path.join(this.store.root, 'locks');
    await mkdir(dir, { recursive: true });
    return withFileLock(path.join(dir, gameId + '.picks.lock'), operation);
  }

  async picks(gameId) {
    const rows = await this.store.readPicks(gameId);
    const { genId, scenes } = await this.active(gameId);
    const settings = await this.settings();
    const visible = new Map(this.visibleScenes(scenes, settings).map(scene => [scene.sceneId, scene]));
    if (!rows.length) return { gameId, total: 0, items: [], changedCount: 0, staleCount: 0, remappable: 0 };
    const wantedIds = new Set(rows.filter(row => row.kind === 'line').map(row => row.refId));
    const wantedHashes = new Set(rows.filter(row => row.quote).map(row => row.textHash ?? sha256Hex(row.quote)));
    const lines = new Map();
    const textIndex = new Map();
    for await (const row of this.store.iterateShards(gameId, genId)) {
      if (row.t !== 'line') continue;
      if (wantedIds.has(row.lineId)) lines.set(row.lineId, row);
      const text = String(row.text ?? '');
      if (text) {
        const key = sha256Hex(text);
        if (!wantedHashes.has(key)) continue;
        const list = textIndex.get(key) ?? [];
        list.push({ lineId: row.lineId, sceneId: row.sceneId });
        textIndex.set(key, list);
      }
    }
    const items = rows.map((row) => {
      const line = lines.get(row.refId);
      const scene = visible.get(line?.sceneId);
      const stale = row.kind === 'line' && !lines.has(row.refId);
      const current = String(line?.text ?? '');
      const textChanged = row.kind === 'line' && !stale && (row.textHash
        ? sha256Hex(current) !== row.textHash
        : current.slice(0, MAX_QUOTE) !== row.quote);
      let candidate = null;
      if (stale && row.quote) {
        const found = (textIndex.get(row.textHash ?? sha256Hex(row.quote)) ?? []).filter((entry) => entry.lineId !== row.refId);
        if (found.length === 1 && visible.has(found[0].sceneId)) candidate = found[0];
      }
      // 失效或已变化的旧引文无法证明在剧透边界内。受限时不向面板或工具返回原文。
      if ((line && !scene) || (settings.spoiler?.mode === 'scene' && (!scene || textChanged))) return null;
      const source = scene ? {
        sceneId: scene.sceneId, sceneTitle: scene.title, sceneSeq: scene.seq,
        speakerName: line.speakerName ?? null, lowConfidence: scene.lowConfidence === true,
        truncated: current.length > MAX_QUOTE, relPath: line.src?.relPath, path: line.src?.path,
      } : null;
      return { ...row, stale, textChanged, candidate, source };
    }).filter(Boolean);
    return {
      gameId,
      hiddenCount: rows.length - items.length,
      total: items.length,
      items,
      changedCount: items.filter(row => row.textChanged).length,
      staleCount: items.filter((row) => row.stale).length,
      remappable: items.filter((row) => row.candidate).length,
    };
  }

  /** 把失效摘录改绑到候选行（只改插件自己的 picks）。 */
  async remapPick(gameId, { pickId } = {}) {
    if (!pickId) throw new GameError(ErrorCode.INVALID_INPUT, 'pickId 不能为空');
    return this.withPickLock(gameId, async () => {
      const current = await this.picks(gameId);
      const target = current.items.find((row) => row.pickId === pickId);
      if (!target) throw new GameError(ErrorCode.NOT_FOUND, `摘录不存在：${pickId}`);
      if (!target.candidate) throw new GameError(ErrorCode.NOT_FOUND, '没有唯一候选可改绑（可能文本已变或有多处相同）');
      const rows = (await this.store.readPicks(gameId)).map((row) => (row.pickId === pickId
        ? { ...row, refId: target.candidate.lineId, remappedFrom: row.refId, remappedAt: nowIso() }
        : row));
      await this.store.writePicks(gameId, rows);
      return { pickId, refId: target.candidate.lineId, remappedFrom: target.refId };
    });
  }

  /**
   * 剧情路线图：场景为节点，选项/跳转为边，标签解析为场景；未解析的边保留 resolved=false。
   * 注意：这是静态可达图，不是实际游玩顺序（不模拟开关/变量）。
   */
  async routes(gameId) {
    const { manifest, genId, scenes, choices } = await this.active(gameId);
    const settings = await this.store.readSettings();
    const visible = this.visibleScenes(scenes, settings);
    const visibleIds = new Set(visible.map((scene) => scene.sceneId));
    // 保留旧代已保存的脚本场景键。重名标签优先在同一容器解析，歧义时不猜测。
    const labels = new Map();
    const byId = new Map(visible.map(scene => [scene.sceneId, scene]));
    const addLabel = (name, id) => {
      if (!labels.has(name)) labels.set(name, new Set());
      labels.get(name).add(id);
    };
    for (const scene of visible) {
      const label = /(?:#|:)label:([\w.-]+)$/.exec(scene.key ?? '');
      if (label) addLabel(label[1], scene.sceneId);
    }
    const resolveLabel = (name, from) => {
      const candidates = [...(labels.get(name) ?? [])];
      const local = candidates.filter(id => byId.get(id).src?.relPath === byId.get(from).src?.relPath);
      if (local.length === 1) return local[0];
      return candidates.length === 1 ? candidates[0] : null;
    };
    const jumps = [];
    for await (const row of this.store.iterateShards(gameId, genId)) {
      if (row.t === 'label' && visibleIds.has(row.sceneId)) addLabel(row.label, row.sceneId);
      if (row.t === 'jump' && visibleIds.has(row.sceneId)) jumps.push(row);
    }
    const counts = visible.some(scene => scene.lineCount == null) ? await this.sceneCounts(gameId, genId) : new Map();
    const nodes = visible.map((scene) => ({
      sceneId: scene.sceneId,
      seq: scene.seq ?? 0,
      title: scene.title,
      lowConfidence: scene.lowConfidence === true,
      lineCount: scene.lineCount ?? counts.get(scene.sceneId)?.lines ?? 0,
    }));
    const edges = [];
    for (const choice of choices) {
      if (!visibleIds.has(choice.sceneId)) continue;
      for (const option of choice.options ?? []) {
        const target = option.targetLabel ? resolveLabel(option.targetLabel, choice.sceneId) : null;
        edges.push({
          from: choice.sceneId,
          to: target,
          kind: 'choice',
          label: option.text,
          targetLabel: option.targetLabel ?? null,
          resolved: Boolean(target),
        });
      }
    }
    for (const jump of jumps) {
      const target = resolveLabel(jump.label, jump.sceneId);
      edges.push({ from: jump.sceneId, to: target, kind: 'jump', label: jump.label, targetLabel: jump.label, resolved: Boolean(target) });
    }
    const outgoing = new Set(edges.filter((edge) => edge.resolved).map((edge) => edge.from));
    return {
      gameId,
      generation: manifest.activeGeneration,
      nodes,
      edges,
      endings: nodes.filter((node) => !outgoing.has(node.sceneId)).map((node) => node.sceneId),
      unresolved: edges.filter((edge) => !edge.resolved).length,
      note: '静态可达图，不模拟开关/变量；未解析边不代表没有后续。',
    };
  }

  async export(gameId, { formats = ['story', 'canon', 'brief'] } = {}) {
    const wanted = new Set(formats);
    const { manifest, genId, scenes, choices } = await this.active(gameId);
    const settings = await this.store.readSettings();
    const visible = this.visibleScenes(scenes, settings);
    const visibleIds = new Set(visible.map((scene) => scene.sceneId));
    const linesByScene = new Map();
    for await (const row of this.store.iterateShards(gameId, genId)) {
      if (row.t !== 'line' || !visibleIds.has(row.sceneId)) continue;
      const list = linesByScene.get(row.sceneId) ?? [];
      list.push(row);
      linesByScene.set(row.sceneId, list);
    }
    for (const list of linesByScene.values()) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const visibleChoices = choices.filter(choice => visibleIds.has(choice.sceneId));
    function* visibleLines() {
      for (const scene of visible) yield* linesByScene.get(scene.sceneId) ?? [];
    }
    const characters = wanted.has('brief') || wanted.has('canon')
      ? await this.collectCharacters(gameId, genId, visible, visibleLines()) : null;

    await checkDataDirs(this.workspace, gameId);
    const dir = this.store.exportsDir(gameId);
    await mkdir(dir, { recursive: true });
    const base = `${stamp()}-${gameId}`;
    const files = {};

    if (wanted.has('story')) {
      const file = path.join(dir, `${base}-story.md`);
      await writeFileAtomic(file, this.buildStoryMarkdown({ manifest, scenes: visible, linesByScene, choices: visibleChoices, settings }));
      files.story = path.relative(this.store.root, file);
    }
    if (wanted.has('brief')) {
      const file = path.join(dir, `${base}-brief.md`);
      await writeFileAtomic(file, this.buildBriefMarkdown({ manifest, scenes: visible, linesByScene, characters, settings }));
      files.brief = path.relative(this.store.root, file);
    }
    if (wanted.has('canon')) {
      const file = path.join(dir, `${base}-canon.json`);
      const canon = await this.buildCanon({ manifest, scenes: visible, choices: visibleChoices, characters, linesByScene, settings, formatFiles: files });
      await writeFileAtomic(file, `${JSON.stringify(canon, null, 2)}\n`);
      files.canon = path.relative(this.store.root, file);
    }

    return {
      gameId,
      generation: genId,
      files,
      counts: {
        scenes: visible.length,
        lines: [...linesByScene.values()].reduce((sum, list) => sum + list.length, 0),
      },
      spoiler: settings.spoiler,
      note: '导出仅供个人同人创作参考；文件不含本机绝对路径。',
    };
  }

  buildStoryMarkdown({ manifest, scenes, linesByScene, choices, settings }) {
    const out = [];
    out.push(`# ${manifest.title} · 剧情稿`);
    out.push('');
    out.push(`> 引擎：${manifest.engine?.label ?? manifest.engine?.id ?? ''}`);
    out.push(`> 导出：${nowIso()}；来源：本地副本（绝对路径已移除）`);
    out.push(`> 剧透范围：${settings.spoiler?.mode === 'scene' ? `前 ${Number(settings.spoiler.maxSceneOrder) + 1} 场` : '全部'}`);
    out.push('');
    const choicesByScene = new Map();
    for (const choice of choices) {
      const list = choicesByScene.get(choice.sceneId) ?? [];
      list.push(choice);
      choicesByScene.set(choice.sceneId, list);
    }
    for (const scene of scenes) {
      out.push(`## ${String((scene.seq ?? 0) + 1).padStart(3, '0')} ${scene.title}`);
      if (scene.src) out.push(`<!-- 来源：${scene.src.relPath} :: ${scene.src.path} -->`);
      out.push('');
      for (const line of linesByScene.get(scene.sceneId) ?? []) {
        out.push(line.speakerName ? `**${line.speakerName}**：${line.text}` : line.text);
      }
      for (const choice of choicesByScene.get(scene.sceneId) ?? []) {
        if (choice.prompt) out.push('');
        if (choice.prompt) out.push(`> ${choice.prompt}`);
        out.push(`> [选项] ${choice.options.map((option) => option.text).join(' / ')}`);
      }
      out.push('');
    }
    return `${out.join('\n').trimEnd()}\n`;
  }

  buildBriefMarkdown({ manifest, scenes, linesByScene, characters, settings }) {
    const out = [];
    const top = characters.characters.slice(0, 8);
    out.push(`# 写前简报 · ${manifest.title}`);
    out.push('');
    out.push(`- 引擎：${manifest.engine?.label ?? ''}；场景 ${scenes.length} 个；人物 ${characters.total} 个`);
    out.push(`- 剧透范围：${settings.spoiler?.mode === 'scene' ? `前 ${Number(settings.spoiler.maxSceneOrder) + 1} 场` : '全部'}`);
    out.push(`- 抽取方式：静态解析（不模拟开关/变量；分支持久标记为候选）`);
    out.push('');
    out.push('## 人物');
    for (const character of top) {
      const first = scenes.find((scene) => scene.sceneId === character.firstScene.sceneId);
      out.push(`### ${character.name}${character.aliases?.length ? `（${character.aliases.join('、')}）` : ''}`);
      out.push(`- 台词 ${character.lineCount} 句，出场 ${character.sceneCount} 场；首现：${first?.title ?? '未知'}`);
      for (const quote of character.quotes.slice(0, 3)) out.push(`- 「${quote.text}」`);
      out.push('');
    }
    out.push('## 时间线（按场景顺序）');
    for (const scene of scenes.slice(0, 80)) {
      const count = (linesByScene.get(scene.sceneId) ?? []).length;
      out.push(`${(scene.seq ?? 0) + 1}. ${scene.title}（${count} 句）`);
    }
    if (scenes.length > 80) out.push(`… 其余 ${scenes.length - 80} 场见剧情稿`);
    out.push('');
    out.push('## 缺口与提醒');
    const summary = manifest.coverage?.summary ?? {};
    out.push(`- 文本容器：${summary.textBearing ?? 0} 个；未解析/跳过单元：${summary.skippedUnits ?? 0}`);
    for (const container of (manifest.coverage?.containers ?? []).filter((row) => row.status === 'error').slice(0, 5)) {
      out.push(`- 解析失败：${container.rel}（${container.error ?? '未知原因'}）`);
    }
    out.push('- 静态抽取不包含变量/开关状态；未求值分支标「候选」，不等于实际游玩顺序。');
    return `${out.join('\n').trimEnd()}\n`;
  }

  async buildCanon({ manifest, scenes, choices, characters, linesByScene, settings, formatFiles }) {
    const glossary = await this.store.readGlossary(manifest.gameId, manifest.activeGeneration);
    return {
      schemaVersion: 1,
      generatedBy: `dsh-novel-game@${TOOL_VERSION}`,
      generatedAt: nowIso(),
      gameId: manifest.gameId,
      title: manifest.title,
      engine: { id: manifest.engine?.id, label: manifest.engine?.label, variant: manifest.engine?.variant ?? null },
      consent: { statement: manifest.consent?.statement ?? null, acceptedAt: manifest.consent?.acceptedAt ?? null },
      spoiler: settings.spoiler,
      counts: {
        scenes: scenes.length,
        lines: [...linesByScene.values()].reduce((sum, list) => sum + list.length, 0),
        characters: characters.total,
        glossary: glossary.length,
        choices: choices.length,
      },
      coverage: manifest.coverage?.summary ?? null,
      characters: characters.characters.map((character) => ({
        characterId: character.characterId,
        name: character.name,
        aliases: character.aliases,
        lineCount: character.lineCount,
        sceneCount: character.sceneCount,
        firstScene: character.firstScene,
        quotes: character.quotes.map((quote) => ({ text: quote.text.slice(0, MAX_QUOTE), sceneId: quote.sceneId, lineId: quote.lineId })),
      })),
      glossary: glossary.map((row) => ({
        glossaryId: row.glossaryId,
        kind: row.kind,
        name: row.name,
        aliases: row.aliases,
        description: row.description,
        src: row.src ? { relPath: row.src.relPath, path: row.src.path } : null,
      })),
      scenes: scenes.map((scene) => summarizeScene(scene, { lines: (linesByScene.get(scene.sceneId) ?? []).length })),
      choices: choices.map((choice) => ({
          choiceId: choice.choiceId,
          sceneId: choice.sceneId,
          prompt: choice.prompt,
          options: choice.options.map((option) => ({ text: option.text, targetLabel: option.targetLabel ?? null })),
          src: choice.src ? { relPath: choice.src.relPath, path: choice.src.path } : null,
        })),
      exports: formatFiles,
      note: '逐条 canon 仍需作者确认；本文件不含本机绝对路径。',
    };
  }
}

export { MAX_QUOTE };
