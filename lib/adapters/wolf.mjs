import path from 'node:path';

/**
 * Wolf RPG Editor：0.2.0 做「检测 + 文本抢救」。
 * Game.dat 常见加密（需 UberWolf 之类外部工具），本插件不破解；
 * 这里只从 Data/*.dat、MapData/*.mps 里扫描可读文本段（UTF-16LE / UTF-8），
 * 标为低置信，不进 canon 的默认导出范围。
 */
function hasCjk(text) {
  return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(text);
}

function looksLikeText(value) {
  const text = value.trim();
  if (text.length < 4 || text.length > 200) return false;
  const control = [...text].filter((ch) => {
    const code = ch.codePointAt(0);
    return code < 0x20 || (code > 0x7e && code < 0xa0);
  }).length;
  if (control / text.length > 0.1) return false;
  if (hasCjk(text)) return true;
  if (/[。！？…—「」『』]/.test(text)) return true;
  return /^[A-Za-z][A-Za-z0-9 .,!?'"()\-]{10,}$/.test(text);
}

/** 从二进制里抢救可读文本段。 */
export function salvageText(buffer, { limit = 2000 } = {}) {
  const found = [];
  const seen = new Set();
  const push = (value) => {
    const text = value.replace(/\s+/g, ' ').trim();
    if (!looksLikeText(text) || seen.has(text)) return;
    seen.add(text);
    found.push(text);
  };

  for (const raw of buffer.toString('utf16le').split(/[\u0000-\u001f]+/u)) push(raw);
  for (const raw of buffer.toString('utf8').split(/[\u0000-\u0008\u000b-\u001f]+/u)) push(raw);

  return found.slice(0, limit);
}

async function listDataFiles(ctx) {
  const files = [];
  const entries = await ctx.list('Data');
  for (const entry of entries) {
    if (entry.dir) {
      for (const child of await ctx.list(entry.rel)) {
        if (!child.dir && /\.(dat|mps|txt|json)$/i.test(child.name)) files.push(child.rel);
      }
    } else if (/\.(dat|mps|txt|json)$/i.test(entry.name)) {
      files.push(entry.rel);
    }
  }
  return files;
}

export const wolf = {
  id: 'wolf',
  label: 'Wolf RPG Editor',

  async detect(ctx) {
    const evidence = [];
    let score = 0;
    if (await ctx.exists('Data')) {
      const files = await listDataFiles(ctx);
      if (files.length) {
        score = 0.74;
        evidence.push(`Data/ 下 ${files.length} 个数据文件`);
      }
    }
    for (const name of ['Data.wolf', 'Game.exe', 'WolfRPG.exe']) {
      if (await ctx.exists(name)) {
        score = Math.max(score, score ? score : 0.7);
        evidence.push(name);
      }
    }
    if (score === 0) return null;
    return {
      engineId: 'wolf',
      label: 'Wolf RPG Editor',
      confidence: score,
      variant: 'wolf',
      evidence,
      title: path.basename(ctx.root),
      salvage: true,
    };
  },

  async open(ctx, detection) {
    const files = await listDataFiles(ctx);
    return {
      id: 'wolf',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: 'Wolf RPG Editor',
          variant: 'wolf-salvage',
          encrypted: false,
          dataDir: 'Data',
          fileCount: files.length,
        };
      },
      containers() {
        return files.map((rel) => ({ rel, kind: 'binary', textBearing: true, note: '文本抢救（低置信）' }));
      },
      fingerprintFiles() {
        return files.slice(0, 3);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;
        let sceneOrder = 0;
        for (const rel of files) {
          if (!shouldRead(rel)) continue;
          let buffer;
          try {
            buffer = await ctx.readBuffer(rel, 256 * 1024 * 1024);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          const texts = salvageText(buffer);
          if (texts.length === 0) continue;
          const sceneKey = `${rel}#salvage`;
          yield {
            type: 'scene',
            key: sceneKey,
            title: `${path.basename(rel)}（文本抢救）`,
            container: rel,
            order: sceneOrder++,
            conditions: null,
            lowConfidence: true,
            src: { relPath: rel, path: 'salvage' },
          };
          for (let index = 0; index < texts.length; index += 1) {
            yield {
              type: 'line',
              sceneKey,
              order: index,
              kind: 'narration',
              speakerId: null,
              speakerName: null,
              text: texts[index],
              refs: {},
              src: { relPath: rel, path: `salvage:${index}`, index },
            };
          }
        }
      },
    };
  },
};

export default wolf;
