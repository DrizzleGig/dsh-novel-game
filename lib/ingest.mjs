import path from 'node:path';
import { open as openFile, rm, stat } from 'node:fs/promises';
import { GameError, ErrorCode } from './core/errors.mjs';
import { assertSeparateRoots } from './core/paths.mjs';
import { ensureDir } from './core/jsonl.mjs';
import { createCtx } from './ctx.mjs';
import { detectEngines, pickEngine } from './detect.mjs';
import { getAdapter } from './adapters/registry.mjs';
import { digestOf, sha256File } from './core/hash.mjs';
import { choiceIdOf, gameIdOf, glossaryIdOf, lineIdOf, sceneIdOf } from './core/ids.mjs';
import { GameStore } from './store.mjs';

/** 场景排序：Map 按数字，公共事件/战斗事件依次，其余按文件名。 */
export function sceneSortKey(container = '') {
  const map = /^Map(\d+)\.json$/i.exec(container);
  if (map) return `0${String(Number(map[1])).padStart(6, '0')}`;
  if (/^CommonEvents/i.test(container)) return '1';
  if (/^Troops/i.test(container)) return '2';
  return `3${container}`;
}

async function hashFiles(gameRoot, rels) {
  const map = new Map();
  for (const rel of rels) {
    try {
      map.set(rel, await sha256File(path.join(gameRoot, rel)));
    } catch {
      map.set(rel, null);
    }
  }
  return map;
}

/** 只探测与打开，不写任何东西。 */
export async function planImport({ gameRoot }) {
  const ctx = createCtx(gameRoot);
  const candidates = await detectEngines(ctx);
  const chosen = pickEngine(candidates);
  if (!chosen) {
    throw new GameError(ErrorCode.UNSUPPORTED_ENGINE, '未识别到支持的引擎（可能是加密、魔改或不支持的引擎）', {
      candidates,
    });
  }
  const adapter = getAdapter(chosen.adapterId);
  const source = await adapter.open(ctx, chosen);
  const meta = source.meta();
  const containers = source.containers();
  const fingerprintFiles = typeof source.fingerprintFiles === 'function' ? source.fingerprintFiles() : [];
  return { ctx, candidates, chosen, adapter, source, meta, containers, fingerprintFiles };
}

/**
 * 导入/重跑一个游戏。
 * - consent 必填（本地合法持有确认）
 * - mode=full 全量；incremental 只重解哈希变化的文件，其余代分片复用
 * - 单文件失败隔离，不中断整体
 */
export async function importGame(options) {
  const { workspace, gameRoot } = options;
  if (!options.consent) throw new GameError(ErrorCode.CONSENT_REQUIRED, '需要作者确认本地合法持有该游戏副本（consent=true）');
  const gameRootAbs = path.resolve(gameRoot);
  assertSeparateRoots(workspace, gameRootAbs);

  const store = new GameStore(workspace);
  await store.init();
  const lockDir = path.join(store.root, 'locks');
  await ensureDir(lockDir);
  const lockFile = path.join(lockDir, `${digestOf('lock', gameRootAbs).slice(0, 16)}.lock`);
  await acquireLock(lockFile);
  try {
    return await importGameUnlocked({ ...options, gameRoot: gameRootAbs });
  } finally {
    await rm(lockFile, { force: true }).catch(() => {});
  }
}

async function acquireLock(file) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await openFile(file, 'wx');
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
      await handle.close();
      return;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const info = await stat(file).catch(() => null);
      const stale = !info || Date.now() - info.mtimeMs > 10 * 60 * 1000;
      if (stale && attempt === 0) {
        await rm(file, { force: true }).catch(() => {});
        continue;
      }
      throw new GameError(ErrorCode.BUSY, '同一游戏已有导入任务在跑（稍后再试或取消旧任务）');
    }
  }
  throw new GameError(ErrorCode.BUSY, '无法获取导入锁');
}

async function importGameUnlocked({
  workspace,
  gameRoot,
  consent,
  mode = 'incremental',
  onProgress = () => {},
  shouldCancel = () => false,
}) {
  if (!consent) throw new GameError(ErrorCode.CONSENT_REQUIRED, '需要作者确认本地合法持有该游戏副本（consent=true）');
  const store = new GameStore(workspace);
  await store.init();

  onProgress({ phase: 'detect', done: 0, total: 1 });
  const plan = await planImport({ gameRoot });
  const { chosen, adapter, source, meta, containers, fingerprintFiles } = plan;

  const textContainers = containers.filter((container) => container.textBearing !== false);
  const rels = [...new Set([...fingerprintFiles, ...textContainers.map((container) => container.rel)])].sort();
  onProgress({ phase: 'hash', done: 0, total: rels.length });
  const hashes = await hashFiles(gameRoot, rels);

  // 稳定身份：同一路径优先复用已有 gameId；否则用「引擎 + 标题 + 指纹文件清单」生成。
  // 注意：不把剧情文件内容哈希放进 gameId，否则改一句台词就会变成新游戏。
  const fingerprintDigest = digestOf(adapter.id, meta.title || '', ...[...fingerprintFiles].sort());
  const library = await store.readLibrary();
  const byRoot = (library.games ?? []).find(
    (game) => game.root && path.resolve(game.root) === path.resolve(gameRoot),
  );
  let gameId = byRoot?.gameId ?? gameIdOf(adapter.id, fingerprintDigest);
  if (!byRoot) {
    // 同标题/同指纹但不同目录：不能共用 gameId，否则两个游戏的数据会互相覆盖。
    const conflict = (library.games ?? []).find(
      (game) => game.gameId === gameId && path.resolve(game.root ?? '') !== path.resolve(gameRoot),
    );
    if (conflict) gameId = gameIdOf(adapter.id, fingerprintDigest, path.resolve(gameRoot));
  }
  const previous = await store.readManifest(gameId);
  const previousSources = new Map((previous?.sources ?? []).map((row) => [row.rel, row]));

  const changed = new Set(
    mode === 'full'
      ? textContainers.map((container) => container.rel)
      : textContainers
          .filter((container) => previousSources.get(container.rel)?.sha256 !== hashes.get(container.rel))
          .map((container) => container.rel),
  );
  const shouldRead = (rel) => changed.has(rel) || !previousSources.has(rel);

  const genId = await store.beginGeneration(gameId, { previous });

  // 未变化文件：把上一代分片原样拷到新代
  const reused = [];
  if (previous?.activeGeneration) {
    for (const container of textContainers) {
      if (shouldRead(container.rel)) continue;
      const previousRow = previousSources.get(container.rel);
      // 上一代没有分片（只产词条、没有台词的文件）时不需要复制，也不算失败。
      if (previousRow && (previousRow.units ?? 0) === 0) continue;
      const ok = await store.copyShard(gameId, previous.activeGeneration, genId, container.rel);
      if (ok) reused.push(container.rel);
      else changed.add(container.rel); // 旧分片缺失/损坏：回退重抽，不能标 reused
    }
  }

  const scenes = [];
  const choices = [];
  const glossary = [];
  const counts = { scenes: 0, lines: 0, choices: 0, glossary: 0, assets: 0, skipped: 0, errors: 0, conditions: 0 };
  const coverageErrors = [];
  const perFile = new Map();
  const increment = (rel, key, by = 1) => {
    const row = perFile.get(rel) ?? { units: 0 };
    row[key] = (row[key] ?? 0) + by;
    perFile.set(rel, row);
  };

  let currentRel = null;
  let bucket = [];
  const flush = async () => {
    if (currentRel && bucket.length > 0) {
      await store.writeShard(gameId, genId, currentRel, bucket);
    }
    bucket = [];
  };

  onProgress({ phase: 'extract', done: 0, total: Math.max(changed.size, 1) });
  let processedFiles = 0;
  let seen = 0;

  for await (const unit of source.extract({ shouldRead })) {
    if (shouldCancel()) throw new GameError(ErrorCode.CANCELED, '导入已取消（已提交的分片保留，旧代可读）');
    seen += 1;
    if (seen % 500 === 0) onProgress({ phase: 'extract', done: processedFiles, total: Math.max(changed.size, 1) });

    const rel = unit.src?.relPath ?? unit.entry?.src?.relPath ?? unit.relPath ?? null;
    if (rel && rel !== currentRel) {
      await flush();
      currentRel = rel;
      processedFiles += 1;
    }
    const srcRel = rel ?? '';

    switch (unit.type) {
      case 'scene': {
        const scene = {
          sceneId: sceneIdOf(gameId, srcRel, unit.key),
          key: unit.key,
          title: unit.title || unit.key,
          container: unit.container || path.basename(srcRel),
          order: unit.order ?? scenes.length,
          conditions: unit.conditions ?? null,
          lowConfidence: unit.lowConfidence === true,
          src: unit.src,
        };
        scenes.push(scene);
        increment(srcRel, 'scenes');
        break;
      }
      case 'line': {
        bucket.push({
          t: 'line',
          lineId: lineIdOf(gameId, srcRel, unit.src?.path ?? String(unit.order), unit.kind),
          sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey),
          order: unit.order ?? 0,
          kind: unit.kind,
          speakerId: unit.speakerId ?? null,
          speakerName: unit.speakerName ?? null,
          text: unit.text,
          refs: unit.refs ?? {},
          src: unit.src,
        });
        counts.lines += 1;
        increment(srcRel, 'lines');
        break;
      }
      case 'choice': {
        const row = {
          choiceId: choiceIdOf(gameId, srcRel, unit.src?.path ?? String(unit.order)),
          sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey),
          order: unit.order ?? 0,
          prompt: unit.prompt ?? '',
          options: unit.options ?? [],
          src: unit.src,
        };
        choices.push(row);
        increment(srcRel, 'choices');
        counts.choices += 1;
        break;
      }
      case 'glossary': {
        const entry = unit.entry ?? {};
        glossary.push({
          glossaryId: glossaryIdOf(gameId, srcRel, entry.key ?? entry.name),
          kind: entry.kind ?? 'term',
          name: entry.name ?? '',
          aliases: entry.aliases ?? [],
          description: entry.description ?? '',
          src: entry.src ?? unit.src,
        });
        counts.glossary += 1;
        increment(srcRel, 'glossary');
        break;
      }
      case 'asset': {
        bucket.push({
          t: 'asset',
          sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey),
          kind: unit.asset?.kind ?? 'asset',
          relPath: unit.asset?.relPath ?? '',
          note: unit.asset?.note ?? '',
          src: unit.src,
        });
        counts.assets += 1;
        increment(srcRel, 'assets');
        break;
      }
      case 'skip': {
        bucket.push({ t: 'skip', sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey), reason: unit.reason ?? 'unknown', src: unit.src });
        counts.skipped += 1;
        increment(srcRel, 'skipped');
        break;
      }
      case 'label':
      case 'jump': {
        bucket.push({ t: unit.type, sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey), label: unit.label, src: unit.src });
        break;
      }
      case 'condition': {
        bucket.push({ t: 'condition', sceneId: sceneIdOf(gameId, srcRel, unit.sceneKey), expression: unit.expression, branch: unit.branch ?? null, src: unit.src });
        counts.conditions += 1;
        break;
      }
      case 'error': {
        coverageErrors.push({ rel: unit.relPath ?? srcRel, message: String(unit.message ?? '') });
        counts.errors += 1;
        break;
      }
      default:
        break;
    }
  }
  await flush();

  // 合并未变化文件的旧场景/选项/词条；已删除的来源（不在当前容器里）一律不保留。
  const currentRels = new Set(containers.map((container) => container.rel));
  const prevScenes = previous?.activeGeneration ? await store.readScenes(gameId, previous.activeGeneration) : [];
  const prevChoices = previous?.activeGeneration ? await store.readChoices(gameId, previous.activeGeneration) : [];
  const prevGlossary = previous?.activeGeneration ? await store.readGlossary(gameId, previous.activeGeneration) : [];
  const keepIfUnchanged = (row) => {
    const rel = row.src?.relPath ?? '';
    return !shouldRead(rel) && currentRels.has(rel);
  };

  const sceneMap = new Map(prevScenes.filter(keepIfUnchanged).map((row) => [row.sceneId, row]));
  for (const row of scenes) sceneMap.set(row.sceneId, row);
  const allScenes = [...sceneMap.values()]
    .sort((a, b) => {
      const keyA = sceneSortKey(a.container);
      const keyB = sceneSortKey(b.container);
      return keyA === keyB ? (a.order ?? 0) - (b.order ?? 0) : keyA.localeCompare(keyB);
    })
    .map((row, index) => ({ ...row, seq: index }));
  const seqOfScene = new Map(allScenes.map((row) => [row.sceneId, row.seq]));

  const choiceMap = new Map(prevChoices.filter(keepIfUnchanged).map((row) => [row.choiceId, row]));
  for (const row of choices) choiceMap.set(row.choiceId, row);
  const allChoices = [...choiceMap.values()]
    .sort((a, b) => (seqOfScene.get(a.sceneId) ?? 0) - (seqOfScene.get(b.sceneId) ?? 0) || (a.order ?? 0) - (b.order ?? 0))
    .map((row, index) => ({ ...row, seq: index }));

  const glossaryMap = new Map(prevGlossary.filter(keepIfUnchanged).map((row) => [row.glossaryId, row]));
  for (const row of glossary) glossaryMap.set(row.glossaryId, row);
  const allGlossary = [...glossaryMap.values()].sort((a, b) => `${a.kind}:${a.name}`.localeCompare(`${b.kind}:${b.name}`));

  counts.scenes = allScenes.length;
  counts.choices = allChoices.length;
  counts.glossary = allGlossary.length;

  // 计数从新代分片重算：复用文件的分片不经过本次抽取，不能只统计新单元。
  const recount = { lines: 0, assets: 0, skipped: 0, conditions: 0 };
  for await (const row of store.iterateShards(gameId, genId)) {
    if (row.t === 'line') recount.lines += 1;
    else if (row.t === 'asset') recount.assets += 1;
    else if (row.t === 'skip') recount.skipped += 1;
    else if (row.t === 'condition') recount.conditions += 1;
  }
  Object.assign(counts, recount);

  onProgress({ phase: 'finalize', done: 0, total: 1 });
  await store.writeAggregates(gameId, genId, { scenes: allScenes, choices: allChoices, glossary: allGlossary });

  const errorByRel = new Map(coverageErrors.map((row) => [row.rel, row.message]));
  const sources = containers.map((container) => {
    const rel = container.rel;
    const previousRow = previousSources.get(rel);
    const stats = perFile.get(rel) ?? (previousRow ? { lines: previousRow.units ?? 0, scenes: previousRow.scenes ?? 0 } : {});
    const read = shouldRead(rel);
    return {
      rel,
      sha256: hashes.get(rel) ?? null,
      textBearing: container.textBearing !== false,
      status: container.textBearing === false ? 'no-text' : errorByRel.has(rel) ? 'error' : read ? 'extracted' : 'reused',
      units: stats.lines ?? 0,
      scenes: stats.scenes ?? 0,
      ...(errorByRel.has(rel) ? { error: errorByRel.get(rel) } : {}),
    };
  });

  const coverage = {
    summary: {
      containers: containers.length,
      textBearing: textContainers.length,
      extracted: sources.filter((row) => row.status === 'extracted').length,
      reused: sources.filter((row) => row.status === 'reused').length,
      errors: coverageErrors.length,
      skippedUnits: counts.skipped,
    },
    containers: sources,
    errors: coverageErrors,
  };

  const manifest = await store.finalizeGeneration(gameId, {
    genId,
    title: meta.title,
    engine: {
      id: adapter.id,
      label: chosen.label,
      variant: chosen.variant ?? null,
      confidence: chosen.confidence,
      evidence: chosen.evidence ?? [],
      encrypted: Boolean(meta.encrypted),
    },
    root: gameRoot,
    consent: { acceptedAt: new Date().toISOString(), statement: 'local-legal-copy-v1' },
    sources,
    coverage,
    counts,
    fingerprint: { digest: fingerprintDigest, files: fingerprintFiles },
    previous,
  });

  await store.pruneGenerations(gameId, 2);
  onProgress({ phase: 'done', done: 1, total: 1 });

  return {
    gameId,
    genId,
    title: meta.title,
    engine: manifest.engine,
    counts,
    coverage,
    changed: [...changed],
    reused,
    mode,
  };
}
