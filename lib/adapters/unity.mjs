import path from 'node:path';
import { parseGenericFile } from './generic.mjs';

const TEXT_EXT = ['.csv', '.json', '.txt', '.xml', '.po', '.tsv'];

async function walk(ctx, dir, depth = 3, level = 0, out = []) {
  if (level > depth) return out;
  for (const entry of await ctx.list(dir)) {
    if (entry.dir) await walk(ctx, entry.rel, depth, level + 1, out);
    else if (TEXT_EXT.includes(path.extname(entry.name).toLowerCase())) out.push(entry.rel);
  }
  return out;
}

async function findDataDirs(ctx) {
  const dirs = [];
  for (const entry of await ctx.list('.')) {
    if (!entry.dir) continue;
    if (/_Data$/i.test(entry.name) || entry.name.toLowerCase() === 'streamingassets') dirs.push(entry.rel);
  }
  return dirs;
}

/**
 * Unity：0.3.0 只做「文本文件层」——StreamingAssets / *_Data 下的 CSV/JSON/TXT/PO 本地化表与对话表。
 * 序列化资产（.assets）、IL2CPP、加密 AB 包不做。
 */
export const unity = {
  id: 'unity',
  label: 'Unity（文本文件层）',

  async detect(ctx) {
    const evidence = [];
    let score = 0;
    const dataDirs = await findDataDirs(ctx);
    for (const dir of dataDirs) {
      const name = path.basename(dir);
      if (/_Data$/i.test(name)) {
        const hasGameManager = await ctx.exists(`${dir}/globalgamemanagers`);
        const hasManaged = await ctx.exists(`${dir}/Managed`);
        if (hasGameManager || hasManaged) {
          score = Math.max(score, 0.9);
          evidence.push(`${dir}/globalgamemanagers`);
        }
      }
      if (name.toLowerCase() === 'streamingassets') {
        const files = await walk(ctx, dir, 3);
        if (files.length) {
          score = Math.max(score, 0.8);
          evidence.push(`${dir}/ 下 ${files.length} 个文本文件`);
        }
      }
    }
    for (const name of ['UnityPlayer.dll', 'GameAssembly.dll', 'UnityCrashHandler64.exe']) {
      if (await ctx.exists(name)) {
        score = Math.max(score, score ? score : 0.76);
        evidence.push(name);
      }
    }
    if (score === 0) return null;
    return {
      engineId: 'unity',
      label: 'Unity（文本文件层）',
      confidence: score,
      variant: 'unity-text',
      evidence,
      title: path.basename(ctx.root),
      dataDirs,
    };
  },

  async open(ctx, detection) {
    const dataDirs = detection.dataDirs ?? (await findDataDirs(ctx));
    const files = [];
    for (const dir of dataDirs) {
      if (!/_Data$|streamingassets/i.test(dir)) continue;
      for (const rel of await walk(ctx, dir, 3)) files.push(rel);
    }
    const unique = [...new Set(files)].sort();

    return {
      id: 'unity',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: 'Unity（文本文件层）',
          variant: 'unity-text',
          encrypted: false,
          dataDir: dataDirs.join(', '),
          fileCount: unique.length,
        };
      },
      containers() {
        return unique.map((rel) => ({ rel, kind: 'text', textBearing: true, note: 'StreamingAssets 文本' }));
      },
      fingerprintFiles() {
        return unique.slice(0, 3);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;
        let sceneOrder = 0;
        for (const rel of unique) {
          if (!shouldRead(rel)) continue;
          let parsed = [];
          try {
            const { text } = await ctx.readText(rel, 16 * 1024 * 1024);
            parsed = parseGenericFile(text, rel);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          if (parsed.length === 0) continue;
          const sceneKey = `${rel}#file`;
          yield {
            type: 'scene',
            key: sceneKey,
            title: path.basename(rel),
            container: rel,
            order: sceneOrder++,
            conditions: null,
            lowConfidence: true,
            src: { relPath: rel, path: 'file' },
          };
          for (let index = 0; index < parsed.length; index += 1) {
            const item = parsed[index];
            if (!item.text?.trim()) continue;
            yield {
              type: 'line',
              sceneKey,
              order: index,
              kind: item.speaker ? 'dialogue' : 'narration',
              speakerId: item.speaker ? `name:${item.speaker}` : null,
              speakerName: item.speaker || null,
              text: item.text.trim(),
              refs: {},
              src: { relPath: rel, path: item.addr, index },
            };
          }
        }
      },
    };
  },
};

export default unity;
