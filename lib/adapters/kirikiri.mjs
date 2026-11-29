import path from 'node:path';
import { isXp3, readXp3Entry, readXp3Index } from '../archive/xp3.mjs';

/**
 * KAG 剧本解析（KiriKiri .ks）。
 * 只做静态解析：标签、文本行、跳转；不解释表达式、不执行。
 */
export function* parseKagScript(text, { relPath, pathPrefix = '' }) {
  const lines = String(text).split(/\r?\n/);
  let sceneKey = null;
  let sceneOrder = 0;
  let lineOrder = 0;
  let label = null;

  const ensureScene = function* () {
    if (sceneKey) return;
    sceneKey = `${relPath}#${pathPrefix}top`;
    yield { type: 'scene', key: sceneKey, title: '开场', container: relPath, order: sceneOrder++, conditions: null, src: { relPath, path: `${pathPrefix}top` } };
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(';') || trimmed.startsWith('//')) continue;
    const src = { relPath, path: `${pathPrefix}line:${index + 1}`, index };

    const labelMatch = /^\*([A-Za-z_][\w.-]*)\s*$/.exec(trimmed);
    if (labelMatch) {
      label = labelMatch[1];
      sceneKey = `${relPath}#${pathPrefix}label:${label}`;
      lineOrder = 0;
      yield { type: 'scene', key: sceneKey, title: label, container: relPath, order: sceneOrder++, conditions: null, src };
      continue;
    }

    // 命令：@jump / @call / [jump ...] / [link ...]
    const jump = /^@(?:jump|call)\s+(?:target|storage)=["']?([^"'\s]+)/.exec(trimmed)
      ?? /^\[(?:jump|call)\s+(?:target|storage)=["']?([^"'\s]+)/.exec(trimmed);
    if (jump) {
      yield* ensureScene();
      yield { type: 'jump', sceneKey, label: jump[1].replace(/^\*/, ''), src };
      continue;
    }
    if (/^@|^\[(?:cm|er|hr|r|p|l|delay|wait|locate|position|image|bg|music|sound|se|voice|trans|quake|flash|fadein|fadeout|graph|move|anim|stop|play|call|jump|if|elsif|else|endif|end|link|endlink|macro|endmacro|ignore|endignore)\b/.test(trimmed)) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: 'kag-tag', src };
      continue;
    }

    // 文本行：去掉 [tag]
    const plain = trimmed.replace(/\[[^\]]*\]/g, '').trim();
    if (!plain) continue;
    const speaker = /^([^「」:：]{1,16})[「:：]\s*[「]?(.+?)[」]?$/.exec(plain);
    yield* ensureScene();
    yield {
      type: 'line',
      sceneKey,
      order: lineOrder++,
      kind: speaker ? 'dialogue' : 'narration',
      speakerId: speaker ? `name:${speaker[1]}` : null,
      speakerName: speaker ? speaker[1].trim() : null,
      text: speaker ? speaker[2].trim() : plain,
      refs: {},
      src,
    };
  }
}

async function walk(ctx, dir, extensions, depth = 2, level = 0, out = []) {
  if (level > depth) return out;
  for (const entry of await ctx.list(dir)) {
    if (entry.dir) await walk(ctx, entry.rel, extensions, depth, level + 1, out);
    else if (extensions.some((ext) => entry.name.toLowerCase().endsWith(ext))) out.push(entry.rel);
  }
  return out;
}

export const kirikiri = {
  id: 'kirikiri',
  label: 'KiriKiri / KAG',

  async detect(ctx) {
    const evidence = [];
    let score = 0;
    const archives = [];
    for (const dir of ['', 'game', 'data']) {
      for (const entry of await ctx.list(dir || '.')) {
        if (!entry.dir && entry.name.toLowerCase().endsWith('.xp3')) archives.push(entry.rel);
      }
    }
    if (archives.length) {
      score = 0.9;
      evidence.push(`${archives.length} 个 .xp3`);
    }
    const scripts = await walk(ctx, '.', ['.ks'], 2);
    if (scripts.length) {
      score = Math.max(score, 0.86);
      evidence.push(`${scripts.length} 个 .ks`);
    }
    if (await ctx.exists('krkr.exe') || await ctx.exists('TVP(KIRIKIRI) Z.exe') || (await ctx.list('.')).some((entry) => /tvp|kirikiri/i.test(entry.name))) {
      score = Math.max(score, 0.78);
      evidence.push('KiriKiri 可执行文件');
    }
    if (score === 0) return null;
    return {
      engineId: 'kirikiri',
      label: 'KiriKiri / KAG',
      confidence: score,
      variant: 'kag',
      evidence,
      title: path.basename(ctx.root),
      archives,
      scripts,
    };
  },

  async open(ctx, detection) {
    const archives = detection.archives ?? [];
    const scripts = detection.scripts ?? (await walk(ctx, '.', ['.ks'], 2));
    const containers = [
      ...archives.map((rel) => ({ rel, kind: 'archive', textBearing: true, note: 'XP3' })),
      ...scripts.map((rel) => ({ rel, kind: 'script', textBearing: true, note: '' })),
    ];

    return {
      id: 'kirikiri',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: 'KiriKiri / KAG',
          variant: 'kag',
          encrypted: false,
          dataDir: '.',
          archiveCount: archives.length,
          scriptCount: scripts.length,
        };
      },
      containers() {
        return containers;
      },
      fingerprintFiles() {
        return [...archives, ...scripts].slice(0, 3);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;

        for (const rel of scripts) {
          if (!shouldRead(rel)) continue;
          try {
            const { text } = await ctx.readText(rel, 8 * 1024 * 1024);
            yield* parseKagScript(text, { relPath: rel });
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
          }
        }

        for (const rel of archives) {
          if (!shouldRead(rel)) continue;
          let buffer;
          try {
            buffer = await ctx.readBuffer(rel, 1024 * 1024 * 1024);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          if (!isXp3(buffer)) {
            yield { type: 'error', relPath: rel, message: '不是 XP3 归档（可能加密/定制）' };
            continue;
          }
          let entries;
          try {
            entries = readXp3Index(buffer);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          for (const entry of entries) {
            if (!/\.ks$/i.test(entry.name)) continue;
            let content;
            try {
              content = readXp3Entry(buffer, entry);
            } catch (error) {
              yield { type: 'error', relPath: `${rel}!${entry.name}`, message: error.message };
              continue;
            }
            yield* parseKagScript(content.toString('utf8'), { relPath: rel, pathPrefix: `${entry.name}:` });
          }
        }
      },
    };
  },
};

export default kirikiri;
