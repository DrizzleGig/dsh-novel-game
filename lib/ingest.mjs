import path from 'node:path';
import { open as openFile, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { GameError, ErrorCode } from './core/errors.mjs';
import { pathKey, requireGameRoot, validateImportRoots } from './core/paths.mjs';
import { ensureDir, retrySharingConflict } from './core/jsonl.mjs';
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

async function hashFiles(gameRoot, rels, shouldCancel) {
  const map = new Map();
  for (const rel of rels) {
    checkCanceled(shouldCancel);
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
  await requireGameRoot(gameRoot);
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
  if (options.consent !== true) throw new GameError(ErrorCode.CONSENT_REQUIRED, '需要作者确认本地合法持有该游戏副本（consent=true）');
  const gameRootAbs = await validateImportRoots(workspace, gameRoot);
  const store = new GameStore(workspace);
  await store.init();
  const lockDir = path.join(store.root, 'locks');
  await ensureDir(lockDir);
  // 身份分配、写入 manifest 和更新库索引必须处于同一临界区，含跨进程导入。
  const lockFile = path.join(lockDir, 'library.lock');
  return withFileLock(lockFile, () => importGameUnlocked({ ...options, gameRoot: gameRootAbs, store }), options.shouldCancel);
}

export async function withFileLock(lockFile, operation, shouldCancel) {
  const handle = await acquireLock(lockFile, shouldCancel);
  try {
    await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
    return await operation();
  } finally {
    await handle.close();
    await retrySharingConflict(() => rm(lockFile, { force: true }));
  }
}

function checkCanceled(shouldCancel) {
  if (shouldCancel?.()) throw new GameError(ErrorCode.CANCELED, '导入已取消，旧代可读');
}

async function acquireLock(file, shouldCancel) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    checkCanceled(shouldCancel);
    try {
      return await retrySharingConflict(() => openFile(file, 'wx'));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // 长任务仍可能活着，不能按时间抢占锁。
      if (Date.now() >= deadline) throw new GameError(ErrorCode.BUSY, '数据正在更新。若上次异常退出，请确认记录的进程已结束后清理 ' + file);
      await delay(40);
    }
  }
}

async function importGameUnlocked({
  store,
  gameRoot,
  onCommit = () => {},
  mode = 'incremental',
  onProgress = () => {},
  shouldCancel = () => false,
}) {
  checkCanceled(shouldCancel);
  const library = await store.readLibrary();
  onProgress({ phase: 'detect', done: 0, total: 1 });
  const plan = await planImport({ gameRoot });
  const { chosen, adapter, source, meta, containers, fingerprintFiles } = plan;

  const textContainers = containers.filter((container) => container.textBearing !== false);
  const rels = [...new Set([...fingerprintFiles, ...textContainers.map((container) => container.rel)])].sort();
  onProgress({ phase: 'hash', done: 0, total: rels.length });
  const hashes = await hashFiles(gameRoot, rels, shouldCancel);

  // 稳定身份：同一路径优先复用已有 gameId；否则用「引擎 + 标题 + 指纹文件清单」生成。
  // 注意：不把剧情文件内容哈希放进 gameId，否则改一句台词就会变成新游戏。
  const fingerprintDigest = digestOf(adapter.id, meta.title || '', ...[...fingerprintFiles].sort());
  checkCanceled(shouldCancel);
  const byRoot = (library.games ?? []).find(
    (game) => game.root && pathKey(game.root) === pathKey(gameRoot),
  );
  let gameId = byRoot?.gameId ?? gameIdOf(adapter.id, fingerprintDigest);
  if (!byRoot) {
    // 同标题/同指纹但不同目录：不能共用 gameId，否则两个游戏的数据会互相覆盖。
    const conflict = (library.games ?? []).find(
      (game) => game.gameId === gameId && pathKey(game.root) !== pathKey(gameRoot),
    );
    if (conflict) gameId = gameIdOf(adapter.id, fingerprintDigest, path.resolve(gameRoot));
  }
  const previous = await store.readManifest(gameId);
  if ((byRoot && !previous) || (previous && pathKey(previous.root) !== pathKey(gameRoot))) {
    throw new GameError(ErrorCode.IO_ERROR, '游戏索引与清单来源不一致，请先恢复游戏库');
  }
  const previousSources = new Map((previous?.sources ?? []).map((row) => [row.rel, row]));

  // 旧版本没有分片校验信息，首次升级重建。依赖表变化也会改变地图中的姓名和标题。
  const force = mode === 'full' || previous?.cacheVersion !== 2 || previous?.engine?.id !== adapter.id;
  const changed = new Set();
  const dependencyChanged = adapter.id === 'rpgmaker' &&
    [...new Set([...previousSources.keys(), ...rels])].some(rel =>
      /\/(Actors|MapInfos)\.json$/i.test(rel) && previousSources.get(rel)?.sha256 !== hashes.get(rel));
  for (const { rel } of textContainers) {
    const old = previousSources.get(rel);
    if (force || !hashes.get(rel) || old?.sha256 !== hashes.get(rel) || old.status === 'error' ||
        (dependencyChanged && /\/(Map\d+|CommonEvents|Troops)\.json$/i.test(rel))) changed.add(rel);
  }
  const nonText = new Set(containers.filter(c => c.textBearing === false).map(c => c.rel));
  const shouldRead = rel => changed.has(rel) || nonText.has(rel) || !previousSources.has(rel);
  const genId = await store.beginGeneration(gameId, { previous });
  const reused = [];
  const shardHashes = new Map();
  for (const { rel } of textContainers) {
    checkCanceled(shouldCancel);
    if (shouldRead(rel)) continue;
    const old = previousSources.get(rel);
    if (old.shardHash) {
      const copied = await store.copyShard(gameId, previous.activeGeneration, genId, rel, old.shardHash);
      if (!copied) {
        changed.add(rel);
        continue;
      }
      shardHashes.set(rel, old.shardHash);
    } else if (old.shardHash !== null || old.units > 0) {
      changed.add(rel);
      continue;
    }
    reused.push(rel);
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
      const hash = await store.writeShard(gameId, genId, currentRel, bucket);
      shardHashes.set(currentRel, hash);
    }
    bucket = [];
  };

  onProgress({ phase: 'extract', done: 0, total: Math.max(changed.size, 1) });
  let processedFiles = 0;
  let seen = 0;

  for await (const unit of source.extract({ shouldRead })) {
    checkCanceled(shouldCancel);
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
  checkCanceled(shouldCancel);
  const currentRels = new Set(containers.map((container) => container.rel));
  const prevScenes = !force && previous?.activeGeneration ? await store.readScenes(gameId, previous.activeGeneration) : [];
  const prevChoices = !force && previous?.activeGeneration ? await store.readChoices(gameId, previous.activeGeneration) : [];
  const prevGlossary = !force && previous?.activeGeneration ? await store.readGlossary(gameId, previous.activeGeneration) : [];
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
  for (const scene of allScenes) {
    scene.lineCount = 0;
    scene.choiceCount = 0;
  }
  for (const choice of allChoices) {
    const scene = allScenes[seqOfScene.get(choice.sceneId)];
    if (scene) scene.choiceCount++;
  }
  for await (const row of store.iterateShards(gameId, genId)) {
    checkCanceled(shouldCancel);
    if (row.t === 'line') {
      recount.lines++;
      const scene = allScenes[seqOfScene.get(row.sceneId)];
      if (scene) scene.lineCount++;
    } else if (row.t === 'asset') recount.assets += 1;
    else if (row.t === 'skip') recount.skipped += 1;
    else if (row.t === 'condition') recount.conditions += 1;
  }
  Object.assign(counts, recount);

  onProgress({ phase: 'finalize', done: 0, total: 1 });
  await store.writeAggregates(gameId, genId, { scenes: allScenes, choices: allChoices, glossary: allGlossary });

  const errorByRel = new Map();
  for (const { rel, message } of coverageErrors) {
    const container = currentRels.has(rel) ? rel : containers.find(item => rel.startsWith(item.rel + '!'))?.rel;
    errorByRel.set(container ?? rel, message);
  }
  const sources = containers.map((container) => {
    const rel = container.rel;
    const previousRow = previousSources.get(rel);
    const stats = perFile.get(rel) ?? (!shouldRead(rel) && previousRow ? { lines: previousRow.units ?? 0, scenes: previousRow.scenes ?? 0 } : {});
    const read = shouldRead(rel);
    return {
      rel,
      sha256: hashes.get(rel) ?? null,
      shardHash: shardHashes.get(rel) ?? null,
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

  checkCanceled(shouldCancel);
  onCommit();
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
