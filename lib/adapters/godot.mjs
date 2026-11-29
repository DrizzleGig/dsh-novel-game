import path from 'node:path';
import { isPck, readPckEntry, readPckIndex } from '../archive/pck.mjs';
import { parseGenericFile } from './generic.mjs';

const TEXT_EXT = /\.(tscn|tres|csv|json|txt|po|md)$/i;
const BBCode = /\[\/?[a-zA-Z][^\]]*\]/g;

function unescapeTscn(value) {
  return String(value)
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

/**
 * Godot 场景/资源里的可见文本：`text = "..."`（Label/RichTextLabel 等）。
 * 只做静态读取：不还原节点继承，不执行脚本。
 */
export function* parseGodotText(text, { relPath, pathPrefix = '' }) {
  const lines = String(text).split(/\r?\n/);
  let node = null;
  let nodeType = null;
  let sceneKey = null;
  let sceneOrder = 0;
  let lineOrder = 0;

  const ensureScene = function* () {
    if (sceneKey) return;
    sceneKey = `${relPath}#${pathPrefix}node:${node ?? 'root'}`;
    yield {
      type: 'scene',
      key: sceneKey,
      title: node ? `${node}${nodeType ? ` (${nodeType})` : ''}` : '场景文本',
      container: relPath,
      order: sceneOrder++,
      conditions: null,
      lowConfidence: true,
      src: { relPath, path: `${pathPrefix}node:${node ?? 'root'}` },
    };
  };

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    const nodeMatch = /^\[node\s+name="([^"]+)"(?:\s+type="([^"]+)")?/.exec(trimmed);
    if (nodeMatch) {
      node = nodeMatch[1];
      nodeType = nodeMatch[2] ?? null;
      sceneKey = null;
      lineOrder = 0;
      continue;
    }
    const textMatch = /^text\s*=\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(trimmed);
    if (!textMatch) continue;
    const value = unescapeTscn(textMatch[1]).replace(BBCode, '').trim();
    if (!value || /^(res:\/\/|uid:\/\/|0$)/.test(value)) continue;
    yield* ensureScene();
    yield {
      type: 'line',
      sceneKey,
      order: lineOrder++,
      kind: 'narration',
      speakerId: null,
      speakerName: null,
      text: value,
      refs: {},
      src: { relPath, path: `${pathPrefix}line:${index + 1}`, index },
    };
  }
}

function* parseTextFile(text, relPath, pathPrefix = '') {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.tscn' || ext === '.tres') {
    yield* parseGodotText(text, { relPath, pathPrefix });
    return;
  }
  const parsed = parseGenericFile(text, relPath, ext);
  if (parsed.length === 0) return;
  const sceneKey = `${relPath}#${pathPrefix}file`;
  yield {
    type: 'scene',
    key: sceneKey,
    title: path.basename(relPath),
    container: relPath,
    order: 0,
    conditions: null,
    lowConfidence: true,
    src: { relPath, path: `${pathPrefix}file` },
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
      src: { relPath, path: `${pathPrefix}${item.addr}`, index },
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

export const godot = {
  id: 'godot',
  label: 'Godot',

  async detect(ctx) {
    const evidence = [];
    let score = 0;
    if (await ctx.exists('project.godot')) {
      score = 0.92;
      evidence.push('project.godot');
    }
    const pcks = await walk(ctx, '.', ['.pck'], 1);
    if (pcks.length) {
      score = Math.max(score, 0.86);
      evidence.push(`${pcks.length} 个 .pck`);
    }
    const scenes = await walk(ctx, '.', ['.tscn'], 2);
    if (scenes.length) {
      score = Math.max(score, score ? score : 0.8);
      evidence.push(`${scenes.length} 个 .tscn`);
    }
    if (await ctx.exists('godot.exe') || (await ctx.list('.')).some((entry) => /godot/i.test(entry.name))) {
      score = Math.max(score, score ? score : 0.72);
      evidence.push('Godot 可执行文件/名称');
    }
    if (score === 0) return null;
    return {
      engineId: 'godot',
      label: 'Godot',
      confidence: score,
      variant: 'godot',
      evidence: [...new Set(evidence)],
      title: path.basename(ctx.root),
      pcks,
      scenes,
    };
  },

  async open(ctx, detection) {
    const pcks = detection.pcks ?? (await walk(ctx, '.', ['.pck'], 1));
    const loose = await walk(ctx, '.', ['.tscn', '.tres', '.csv', '.json', '.txt', '.po'], 2);
    const containers = [
      ...pcks.map((rel) => ({ rel, kind: 'archive', textBearing: true, note: 'PCK' })),
      ...loose.map((rel) => ({ rel, kind: 'text', textBearing: true, note: '' })),
    ];

    return {
      id: 'godot',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: 'Godot',
          variant: 'godot',
          encrypted: false,
          dataDir: '.',
          pckCount: pcks.length,
          fileCount: loose.length,
        };
      },
      containers() {
        return containers;
      },
      fingerprintFiles() {
        return [...(detection.scenes ?? []).slice(0, 2), ...pcks.slice(0, 1)];
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;

        for (const rel of loose) {
          if (!shouldRead(rel)) continue;
          try {
            const { text } = await ctx.readText(rel, 16 * 1024 * 1024);
            yield* parseTextFile(text, rel);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
          }
        }

        for (const rel of pcks) {
          if (!shouldRead(rel)) continue;
          let buffer;
          try {
            buffer = await ctx.readBuffer(rel, 1024 * 1024 * 1024);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          if (!isPck(buffer)) {
            yield { type: 'error', relPath: rel, message: '不是 Godot PCK（可能嵌入可执行文件）' };
            continue;
          }
          let info;
          try {
            info = readPckIndex(buffer);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          const encrypted = (info.flags & 1) === 1;
          for (const entry of info.entries) {
            if (!TEXT_EXT.test(entry.name)) continue;
            let content;
            try {
              content = readPckEntry(buffer, entry, { encrypted });
            } catch (error) {
              yield { type: 'error', relPath: `${rel}!${entry.name}`, message: error.message };
              continue;
            }
            yield* parseTextFile(content.toString('utf8'), entry.name, `${entry.name}:`);
          }
        }
      },
    };
  },
};

export default godot;
