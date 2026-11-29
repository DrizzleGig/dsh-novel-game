import path from 'node:path';

/** NScripter 常用命令白名单：命中则不当正文。 */
const COMMANDS = new Set([
  'game', 'mode', 'bg', 'ld', 'cl', 'csp', 'cell', 'print', 'ruby', 'textwindow', 'setwindow',
  'caption', 'monocro', 'dwave', 'play', 'stop', 'se', 'bgm', 'wait', 'click', 'delay',
  'erasetextwindow', 'line', 'br', 'windoweffect', 'quake', 'flash', 'trans', 'effect',
  'select', 'goto', 'jumpf', 'gosub', 'return', 'if', 'notif', 'for', 'next', 'break',
  'mov', 'add', 'sub', 'mul', 'div', 'mod', 'inc', 'dec', 'random', 'numalias', 'stralias',
  'defsub', 'getparam', 'itoa', 'atoi', 'itoa2', 'atoi2', 'skip', 'autosave', 'save', 'load',
  'resettimer', 'gettimer', 'fileexist', 'getversion', 'systemcall', 'nsa', 'arc', 'resume',
  'automode', 'btnwait', 'btndef', 'btntime', 'menuset', 'lookback', 'humanz', 'isskip',
  'isvolume', 'english', 'japanese', 'chinese', 'korean', 'setlayer', 'spriteset',
  'effect', 'blt', 'tablegoto', 'getspmode', 'spmode', 'bgmvol', 'sevol', 'voicevol',
  'movie', 'avi', 'mp3', 'wav', 'dll', 'nscom', 'rubyon', 'rubyoff', 'luasub',
]);

/** nscript.dat 是逐字节 XOR 0x84 的 Shift-JIS 文本。 */
export function decodeNscript(buffer) {
  const bytes = Buffer.from(buffer);
  if (bytes.length === 0) return { text: '', encoding: 'utf-8' };
  if (bytes[0] === (0x2a ^ 0x84)) {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] ^= 0x84;
    return { text: bytes.toString('utf8'), encoding: 'ns-xor' };
  }
  return { text: bytes.toString('utf8'), encoding: 'plain' };
}

function isCommand(trimmed) {
  const word = /^\\?([A-Za-z_]\w*)/.exec(trimmed)?.[1]?.toLowerCase();
  if (!word) return false;
  return COMMANDS.has(word);
}

function parseSelectOptions(raw) {
  const parts = [];
  let current = '';
  let quoted = false;
  for (const ch of raw) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    if (ch !== '"') current += ch;
  }
  parts.push(current.trim());
  const options = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const text = parts[i];
    const target = parts[i + 1]?.replace(/^\*/, '') ?? null;
    if (text) options.push({ id: options.length, text, targetLabel: target });
  }
  return options;
}

/** 解析 NScripter 脚本（nscript.dat / 0.txt）。 */
export function* parseNscripter(text, { relPath }) {
  const lines = String(text).split(/\r?\n/);
  let sceneKey = null;
  let sceneOrder = 0;
  let lineOrder = 0;

  const ensureScene = function* () {
    if (sceneKey) return;
    sceneKey = `${relPath}#top`;
    yield { type: 'scene', key: sceneKey, title: '开场', container: relPath, order: sceneOrder++, conditions: null, src: { relPath, path: 'top' } };
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(';')) continue;
    const src = { relPath, path: `line:${index + 1}`, index };

    const label = /^\*([A-Za-z_][\w.-]*)\s*$/.exec(trimmed);
    if (label) {
      if (label[1].toLowerCase() === 'define') continue;
      sceneKey = `${relPath}#label:${label[1]}`;
      lineOrder = 0;
      yield { type: 'scene', key: sceneKey, title: label[1], container: relPath, order: sceneOrder++, conditions: null, src };
      continue;
    }

    const select = /^select\s+(.+)$/i.exec(trimmed);
    if (select) {
      yield* ensureScene();
      yield { type: 'choice', sceneKey, order: lineOrder++, prompt: '', options: parseSelectOptions(select[1]), src };
      continue;
    }

    const jump = /^(?:goto|jumpf)\s+\*?([A-Za-z_][\w.-]*)/i.exec(trimmed);
    if (jump) {
      yield* ensureScene();
      yield { type: 'jump', sceneKey, label: jump[1], src };
      continue;
    }

    if (isCommand(trimmed) || trimmed.startsWith('\\')) {
      yield* ensureScene();
      yield { type: 'skip', sceneKey, reason: 'ns-command', src };
      continue;
    }

    const plain = trimmed
      .replace(/\\n/g, ' ')
      .replace(/\\[a-zA-Z~|!]/g, '')
      .replace(/\\@[a-zA-Z0-9]+/g, '')
      .trim();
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

async function listScripts(ctx) {
  const entries = await ctx.list('.');
  const names = entries.filter((entry) => !entry.dir).map((entry) => entry.name);
  const scripts = [];
  if (names.includes('nscript.dat')) scripts.push('nscript.dat');
  else {
    for (const name of names) {
      if (/^\d+\.txt$/i.test(name) || /\.nscript$/i.test(name)) scripts.push(name);
    }
  }
  const archives = names.filter((name) => /\.nsa$/i.test(name));
  return { scripts, archives };
}

export const nscripter = {
  id: 'nscripter',
  label: 'NScripter / ONScripter',

  async detect(ctx) {
    const { scripts, archives } = await listScripts(ctx);
    const evidence = [];
    let score = 0;
    if (scripts.length) {
      score = 0.9;
      evidence.push(scripts.slice(0, 3).join(', '));
    }
    if (archives.length) {
      score = Math.max(score, scripts.length ? score : 0.7);
      evidence.push(`${archives.length} 个 .nsa`);
    }
    const entries = await ctx.list('.');
    if (entries.some((entry) => /^(nscr|onscripter)/i.test(entry.name))) {
      score = Math.max(score, 0.78);
      evidence.push('NScripter 可执行文件');
    }
    if (score === 0) return null;
    return {
      engineId: 'nscripter',
      label: 'NScripter / ONScripter',
      confidence: score,
      variant: 'ns',
      evidence,
      title: path.basename(ctx.root),
      scripts,
      archives,
    };
  },

  async open(ctx, detection) {
    const { scripts = [], archives = [] } = detection;
    return {
      id: 'nscripter',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: 'NScripter',
          variant: 'ns',
          encrypted: false,
          dataDir: '.',
          scriptCount: scripts.length,
          archiveCount: archives.length,
        };
      },
      containers() {
        return [
          ...scripts.map((rel) => ({ rel, kind: 'script', textBearing: true, note: '' })),
          ...archives.map((rel) => ({ rel, kind: 'archive', textBearing: false, note: '0.2.0 不解包 .nsa（通常为图片/音频）' })),
        ];
      },
      fingerprintFiles() {
        return scripts.slice(0, 2);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;
        for (const rel of scripts) {
          if (!shouldRead(rel)) continue;
          try {
            const buffer = await ctx.readBuffer(rel, 64 * 1024 * 1024);
            const { text } = decodeNscript(buffer);
            yield* parseNscripter(text, { relPath: rel });
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
          }
        }
      },
    };
  },
};

export default nscripter;
