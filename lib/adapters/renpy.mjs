import path from 'node:path';
import { parseRpaHeader, readRpaEntry, readRpaIndex } from '../archive/rpa.mjs';

const INDENT_WIDTH = 4;

function indentOf(line) {
  const prefix = /^[ \t]*/.exec(line)?.[0] ?? '';
  let width = 0;
  for (const ch of prefix) width += ch === '\t' ? INDENT_WIDTH : 1;
  return width;
}

function unescape(text) {
  return String(text)
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

/** 从 `define e = Character(_("艾琳"), ...)` 里取显示名；动态名返回 null。 */
export function characterNameOf(line) {
  const match = /Character\s*\(\s*(?:_\(\s*)?(["'])((?:(?!\1)[^\\]|\\.)*)\1/.exec(line);
  if (!match) return null;
  const name = unescape(match[2]).trim();
  if (!name || name.startsWith('[')) return null;
  return name;
}

/** 解析一句 say；返回 { speakerName, text } 或 null。 */
export function parseSayLine(line, characters) {
  const match = /^(?:([A-Za-z_]\w*)\s+)?(["'])((?:(?!\2)[^\\]|\\.)*)\2(?:\s+with\s+[\w.]+)?\s*$/.exec(line);
  if (!match) return null;
  const varName = match[1] ?? null;
  const text = unescape(match[3]);
  if (!text.trim()) return null;
  if (!varName) return { speakerName: null, varName: null, text };
  return { speakerName: characters.get(varName) ?? varName, varName, text };
}

function parseMenuBlock(lines, startIndex) {
  const baseIndent = indentOf(lines[startIndex]);
  const entries = [];
  let end = startIndex + 1;
  while (end < lines.length) {
    const raw = lines[end];
    const trimmed = raw.trim();
    const indent = indentOf(raw);
    if (trimmed && indent <= baseIndent) break;
    if (trimmed) entries.push({ index: end, indent, trimmed });
    end += 1;
  }
  const optionLines = entries.filter((entry) => /^["'].*["']\s*:/.test(entry.trimmed));
  if (optionLines.length === 0) return { end, options: [] };
  const minIndent = Math.min(...optionLines.map((entry) => entry.indent));
  const options = [];
  for (const option of optionLines.filter((entry) => entry.indent === minIndent)) {
    const match = /^(["'])((?:(?!\1)[^\\]|\\.)*)\1\s*:/.exec(option.trimmed);
    if (!match) continue;
    const text = unescape(match[2]);
    let targetLabel = null;
    const from = entries.findIndex((entry) => entry.index === option.index);
    for (let k = from + 1; k < entries.length; k += 1) {
      const next = entries[k];
      if (next.indent === minIndent && /^["'].*["']\s*:/.test(next.trimmed)) break;
      const jump = /^(jump|call)\s+([A-Za-z_][\w.]*)/.exec(next.trimmed);
      if (jump) {
        targetLabel = jump[2];
        break;
      }
    }
    options.push({ id: options.length, text, targetLabel });
  }
  return { end, options, optionLines: optionLines.map((entry) => entry.index) };
}

/**
 * 解析一个 Ren'Py 脚本（明文 .rpy）。
 * 只做静态解析：不执行 $ / python: 块，不求值条件；screen 文本不混入剧情。
 */
export function* parseRenpyScript(text, { relPath, pathPrefix = '' }) {
  const lines = String(text).split(/\r?\n/);
  const characters = new Map();
  let sceneKey = null;
  let sceneTitle = null;
  let sceneOrder = 0;
  let lineOrder = 0;
  let lastText = '';
  let pendingVoice = null;
  let skipDeeperThan = null;
  const skipLines = new Set();

  const ensureScene = function* () {
    if (sceneKey) return;
    sceneKey = `${relPath}#${pathPrefix}top`;
    sceneTitle = '开场';
    yield {
      type: 'scene',
      key: sceneKey,
      title: sceneTitle,
      container: relPath,
      order: sceneOrder++,
      conditions: null,
      src: { relPath, path: `${pathPrefix}top` },
    };
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (!trimmed || skipLines.has(index)) continue;
    if (trimmed.startsWith('#')) continue;
    const indent = indentOf(raw);

    if (skipDeeperThan !== null) {
      if (indent > skipDeeperThan) continue;
      skipDeeperThan = null;
    }
    const src = { relPath, path: `${pathPrefix}line:${index + 1}`, index };

    // label → 新场景
    const labelMatch = /^label\s+([A-Za-z_][\w.]*)\s*(?:\([^)]*\))?\s*:/.exec(trimmed);
    if (labelMatch && indent === 0) {
      sceneKey = `${relPath}#${pathPrefix}label:${labelMatch[1]}`;
      sceneTitle = labelMatch[1];
      lineOrder = 0;
      lastText = '';
      yield {
        type: 'scene',
        key: sceneKey,
        title: sceneTitle,
        container: relPath,
        order: sceneOrder++,
        conditions: null,
        src,
      };
      continue;
    }

    // 角色定义
    const defineMatch = /^define\s+([A-Za-z_]\w*)\s*=\s*Character\s*\(/.exec(trimmed);
    if (defineMatch) {
      const name = characterNameOf(trimmed);
      if (name) characters.set(defineMatch[1], name);
      continue;
    }

    // 菜单
    if (/^menu\s*:/.test(trimmed)) {
      const { options, optionLines } = parseMenuBlock(lines, index);
      yield* ensureScene();
      if (options.length > 0) {
        yield {
          type: 'choice',
          sceneKey,
          order: lineOrder++,
          prompt: lastText,
          options,
          src,
        };
        lastText = '';
      }
      // 不跳过整个块：让选项分支体里的对白/跳转继续被主循环解析；只跳过选项标签行。
      for (const lineIndex of optionLines) skipLines.add(lineIndex);
      continue;
    }

    // 需要整块跳过的块（不执行、不当剧情）
    if (/^(python|init|screen|style|transform|translate|image|define\s+\w+\s*=\s*(?:Transform|Movie|Image|Text|Layer|DynamicDisplayable))\b.*:$/.test(trimmed)) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: /^screen/.test(trimmed) ? 'screen-block' : /^translate/.test(trimmed) ? 'translate-block' : 'code-block', src };
      skipDeeperThan = indent;
      continue;
    }
    if (trimmed.startsWith('$')) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: 'inline-python', src };
      continue;
    }

    // 音频/舞台
    const voiceMatch = /^voice\s+(?:["']([^"']+)["']|([A-Za-z_][\w.]*))/.exec(trimmed);
    if (voiceMatch) {
      pendingVoice = voiceMatch[1] ?? voiceMatch[2] ?? null;
      continue;
    }
    const sceneBg = /^scene\s+(?:bg\s+)?([\w./-]+)(?:\s+with\s+\w+)?\s*$/.exec(trimmed);
    if (sceneBg) {
      yield* ensureScene();
      yield { type: 'asset', sceneKey, asset: { kind: 'bg', relPath: `images/${sceneBg[1]}`, note: 'scene' }, src };
      continue;
    }
    const showMatch = /^(show|hide)\s+([\w-]+)/.exec(trimmed);
    if (showMatch) {
      yield* ensureScene();
      yield {
        type: 'asset',
        sceneKey,
        asset: { kind: 'sprite', relPath: `images/${showMatch[2]}`, note: `${showMatch[1]} ${trimmed.slice(showMatch[0].length).trim()}` },
        src,
      };
      continue;
    }

    // 跳转
    const jumpMatch = /^(jump|call)\s+([A-Za-z_][\w.]*)/.exec(trimmed);
    if (jumpMatch) {
      yield* ensureScene();
      yield { type: 'jump', sceneKey, label: jumpMatch[2], src };
      continue;
    }

    // beep / pause / window / with 等演出指令：跳过但不当作文本
    if (/^(pause|beep|window|play|stop|queue|$)/.test(trimmed) || /^play\s+(music|sound|voice)/.test(trimmed)) {
      if (/^play\s+(music|sound)\s+["']([^"']+)["']/.test(trimmed)) {
        const audio = /^play\s+(music|sound)\s+["']([^"']+)["']/.exec(trimmed);
        yield* ensureScene();
        yield { type: 'asset', sceneKey, asset: { kind: audio[1] === 'music' ? 'bgm' : 'se', relPath: `audio/${audio[2]}`, note: '' }, src };
      }
      continue;
    }

    // say
    const say = parseSayLine(trimmed, characters);
    if (say) {
      yield* ensureScene();
      yield {
        type: 'line',
        sceneKey,
        order: lineOrder++,
        kind: say.speakerName ? 'dialogue' : 'narration',
        speakerId: say.varName ? `char:${say.varName}` : null,
        speakerName: say.speakerName,
        text: say.text,
        refs: pendingVoice ? { voice: pendingVoice } : {},
        src,
      };
      pendingVoice = null;
      lastText = say.text;
      continue;
    }

    // extend "..." 追加到上一句
    const extendMatch = /^extend\s+(["'])((?:(?!\1)[^\\]|\\.)*)\1/.exec(trimmed);
    if (extendMatch) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: 'extend', src };
      continue;
    }

    // 其它无法识别的行：记一条 skip，便于覆盖率报告
    if (/^[A-Za-z_]\w*\s+/.test(trimmed)) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: 'unparsed-line', src };
    }
  }
}

async function walkFiles(ctx, dir, { extensions = [], depth = 3 } = {}) {
  const found = [];
  const walk = async (rel, level) => {
    if (level > depth) return;
    const entries = await ctx.list(rel);
    for (const entry of entries) {
      if (entry.dir) {
        await walk(entry.rel, level + 1);
      } else if (extensions.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
        found.push(entry.rel);
      }
    }
  };
  await walk(dir, 0);
  return found.sort();
}

export const renpy = {
  id: 'renpy',
  label: "Ren'Py",

  async detect(ctx) {
    const evidence = [];
    let score = 0;
    const scripts = await walkFiles(ctx, 'game', { extensions: ['.rpy'], depth: 3 });
    if (scripts.length > 0) {
      score = 0.95;
      evidence.push(`${scripts.length} 个 .rpy`);
    }
    const archives = await walkFiles(ctx, 'game', { extensions: ['.rpa'], depth: 2 });
    if (archives.length > 0) {
      score = Math.max(score, scripts.length > 0 ? score : 0.82);
      evidence.push(`${archives.length} 个 .rpa`);
    }
    if (await ctx.exists('renpy')) {
      score = Math.max(score, scripts.length || archives.length ? score : 0.7);
      evidence.push('renpy/');
    }
    if (score === 0) return null;

    let title = '';
    try {
      const { text } = await ctx.readText('game/options.rpy', 1024 * 1024);
      title = /define\s+config\.name\s*=\s*(?:_\()?\s*["']([^"']+)["']/.exec(text)?.[1] ?? '';
    } catch {
      // options.rpy 可能不存在
    }

    return {
      engineId: 'renpy',
      label: "Ren'Py",
      confidence: score,
      variant: 'renpy',
      evidence,
      title: title || path.basename(ctx.root),
    };
  },

  async open(ctx, detection) {
    const scripts = await walkFiles(ctx, 'game', { extensions: ['.rpy'], depth: 3 });
    const archives = await walkFiles(ctx, 'game', { extensions: ['.rpa'], depth: 2 });
    const compiled = await walkFiles(ctx, 'game', { extensions: ['.rpyc'], depth: 3 });

    const containers = [
      ...scripts.map((rel) => ({ rel, kind: 'script', textBearing: true, note: '' })),
      ...archives.map((rel) => ({ rel, kind: 'archive', textBearing: true, note: '' })),
      ...compiled.map((rel) => ({ rel, kind: 'compiled', textBearing: false, note: '编译脚本；0.1.0 不反编译' })),
    ];

    return {
      id: 'renpy',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: "Ren'Py",
          variant: detection.variant ?? 'renpy',
          encrypted: false,
          dataDir: 'game',
          scriptCount: scripts.length,
          archiveCount: archives.length,
        };
      },
      containers() {
        return containers;
      },
      fingerprintFiles() {
        const preferred = ['game/options.rpy', 'game/script.rpy'].filter((rel) => scripts.includes(rel));
        return preferred.length ? preferred : scripts.slice(0, 3);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;

        for (const rel of scripts) {
          if (!shouldRead(rel)) continue;
          let text;
          try {
            ({ text } = await ctx.readText(rel, 16 * 1024 * 1024));
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          yield* parseRenpyScript(text, { relPath: rel });
        }

        for (const rel of archives) {
          if (!shouldRead(rel)) continue;
          let buffer;
          try {
            buffer = await ctx.readBuffer(rel, 512 * 1024 * 1024);
            const { entries } = readRpaIndex(buffer);
            for (const entry of entries) {
              if (!/\.(rpy|txt)$/i.test(entry.name)) continue;
              let content;
              try {
                content = readRpaEntry(buffer, entry);
              } catch (error) {
                yield { type: 'error', relPath: `${rel}!${entry.name}`, message: error.message };
                continue;
              }
              const text = content.toString('utf8');
              yield* parseRenpyScript(text, { relPath: rel, pathPrefix: `${entry.name}:` });
            }
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
          }
        }

        for (const rel of compiled) {
          if (!shouldRead(rel)) continue;
          yield { type: 'skip', sceneKey: `${rel}#compiled`, reason: 'compiled-script', src: { relPath: rel, path: 'compiled' } };
        }
      },
    };
  },
};

export default renpy;
