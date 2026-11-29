import path from 'node:path';

const EXTENSIONS = ['.json', '.jsonl', '.csv', '.tsv', '.txt', '.md', '.po', '.yarn', '.ink', '.srt'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '__pycache__', 'cache', 'logs']);
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const TEXT_KEYS = /^(text|message|dialogue|dialog|line|content|body|talk|words?)$/i;
const SPEAKER_KEYS = /^(speaker|name|character|who|actor|role)$/i;
const LIST_KEYS = /^(lines|dialogue|dialogues|messages|texts|scripts?|talks?)$/i;

function unescapePo(text) {
  return String(text).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

/** JSON/JSONL：找「像对话」的对象（text 字段 + 可选 speaker）或字符串数组。 */
function collectJsonLines(value) {
  const out = [];
  const visit = (node, addr) => {
    if (Array.isArray(node)) {
      const strings = node.filter((item) => typeof item === 'string' && item.trim().length > 0);
      if (strings.length === node.length && strings.length > 0 && node.length <= 5000) {
        node.forEach((text, index) => out.push({ speaker: null, text, addr: `${addr}[${index}]` }));
        return;
      }
      node.forEach((item, index) => visit(item, `${addr}[${index}]`));
      return;
    }
    if (!node || typeof node !== 'object') return;
    const keys = Object.keys(node);
    const textKey = keys.find((key) => TEXT_KEYS.test(key) && typeof node[key] === 'string' && node[key].trim());
    if (textKey) {
      const speakerKey = keys.find((key) => SPEAKER_KEYS.test(key) && typeof node[key] === 'string' && node[key].trim());
      out.push({ speaker: speakerKey ? node[speakerKey] : null, text: node[textKey], addr: `${addr}.${textKey}` });
      return;
    }
    for (const key of keys) {
      if (LIST_KEYS.test(key) && Array.isArray(node[key])) {
        visit(node[key], `${addr}.${key}`);
        continue;
      }
      visit(node[key], `${addr}.${key}`);
    }
  };
  visit(value, '$');
  return out;
}

function splitCsvLine(line, delimiter) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === delimiter && !quoted) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function parseCsv(text, relPath) {
  const rows = text.split(/\r?\n/).filter((line) => line.trim());
  if (rows.length < 2) return [];
  const delimiter = rows[0].includes('\t') ? '\t' : ',';
  const header = splitCsvLine(rows[0], delimiter);
  const textIndex = header.findIndex((cell) => TEXT_KEYS.test(cell) || /对话|文本|台词|内容/.test(cell));
  const speakerIndex = header.findIndex((cell) => SPEAKER_KEYS.test(cell) || /角色|人物|说话人/.test(cell));
  const start = textIndex >= 0 ? 1 : 0;
  const out = [];
  for (let index = start; index < rows.length; index += 1) {
    const cells = splitCsvLine(rows[index], delimiter);
    if (textIndex >= 0 && cells[textIndex]?.trim()) {
      out.push({
        speaker: speakerIndex >= 0 ? cells[speakerIndex] || null : null,
        text: cells[textIndex],
        addr: `${relPath}#row:${index + 1}`,
      });
    } else if (cells.length >= 2 && cells[0] && cells[1]) {
      out.push({ speaker: cells[0], text: cells[1], addr: `${relPath}#row:${index + 1}` });
    }
  }
  return out;
}

function parsePo(text, relPath) {
  const out = [];
  const blocks = text.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const msgid = /^msgid\s+"((?:[^"\\]|\\.)*)"/m.exec(block)?.[1];
    const msgstr = /^msgstr\s+"((?:[^"\\]|\\.)*)"/m.exec(block)?.[1];
    const textValue = unescapePo(msgstr || msgid || '');
    if (textValue.trim()) out.push({ speaker: null, text: textValue, addr: `${relPath}#po:${out.length}` });
  }
  return out;
}

function parseYarn(text, relPath) {
  const out = [];
  let node = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === '---' || line.startsWith('//')) continue;
    const title = /^title:\s*(.+)$/i.exec(line);
    if (title) {
      node = title[1].trim();
      continue;
    }
    if (line.startsWith('<<') || line.startsWith('=>') || line.startsWith('===')) continue;
    if (/^[A-Za-z_]\w*:\s*$/.test(line)) continue;
    const speaker = /^([^:：]{1,16})[:：]\s*(.+)$/.exec(line);
    if (speaker && !/^[a-z_]+$/i.test(speaker[1])) {
      out.push({ speaker: speaker[1].trim(), text: speaker[2].trim(), addr: `${relPath}#${node ?? 'node'}:${out.length}` });
    } else {
      out.push({ speaker: null, text: line, addr: `${relPath}#${node ?? 'node'}:${out.length}` });
    }
  }
  return out;
}

function parseInk(text, relPath) {
  const out = [];
  let knot = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const knotMatch = /^=+\s*([A-Za-z_]\w*)\s*=+/.exec(line);
    if (knotMatch) {
      knot = knotMatch[1];
      continue;
    }
    if (line.startsWith('->') || line.startsWith('~') || line.startsWith('VAR ') || line.startsWith('CONST ') || line.startsWith('INCLUDE')) continue;
    const choice = /^[+*]\s*(.+)$/.exec(line);
    if (choice) {
      out.push({ speaker: null, text: choice[1].trim(), addr: `${relPath}#${knot ?? 'top'}:${out.length}` });
      continue;
    }
    const speaker = /^([^:：]{1,16})[:：]\s*(.+)$/.exec(line);
    if (speaker && !/^[a-z_]+$/i.test(speaker[1])) {
      out.push({ speaker: speaker[1].trim(), text: speaker[2].trim(), addr: `${relPath}#${knot ?? 'top'}:${out.length}` });
    } else {
      out.push({ speaker: null, text: line, addr: `${relPath}#${knot ?? 'top'}:${out.length}` });
    }
  }
  return out;
}

function parseTxt(text, relPath) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    if (/^[-=*_]{3,}$/.test(line)) continue;
    const speaker = /^([^:：]{1,16})[:：]\s*(.+)$/.exec(line);
    if (speaker) {
      out.push({ speaker: speaker[1].trim(), text: speaker[2].trim(), addr: `${relPath}#line:${out.length}` });
    } else if (line.length <= 240) {
      out.push({ speaker: null, text: line, addr: `${relPath}#line:${out.length}` });
    }
  }
  return out;
}

function parseSrt(text, relPath) {
  const out = [];
  const blocks = text.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const texts = lines.filter((line) => !/^\d+$/.test(line) && !/-->/.test(line));
    if (texts.length) out.push({ speaker: null, text: texts.join(' '), addr: `${relPath}#cue:${out.length}` });
  }
  return out;
}

/** 按扩展名解析一个文本文件 → 台词候选。 */
export function parseGenericFile(text, relPath, ext = path.extname(relPath).toLowerCase()) {
  try {
    switch (ext) {
      case '.json':
      case '.jsonl': {
        if (ext === '.jsonl') {
          const rows = [];
          for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              rows.push(JSON.parse(trimmed));
            } catch {
              // 坏行跳过
            }
          }
          return collectJsonLines(rows);
        }
        return collectJsonLines(JSON.parse(text));
      }
      case '.csv':
      case '.tsv':
        return parseCsv(text, relPath);
      case '.po':
        return parsePo(text, relPath);
      case '.yarn':
        return parseYarn(text, relPath);
      case '.ink':
        return parseInk(text, relPath);
      case '.srt':
        return parseSrt(text, relPath);
      case '.txt':
      case '.md':
        return parseTxt(text, relPath);
      default:
        return [];
    }
  } catch {
    return [];
  }
}

async function walk(ctx, dir = '.', depth = 0, out = []) {
  if (depth > 2) return out;
  const entries = await ctx.list(dir);
  for (const entry of entries) {
    if (entry.dir) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      await walk(ctx, entry.rel, depth + 1, out);
    } else if (EXTENSIONS.includes(path.extname(entry.name).toLowerCase())) {
      out.push(entry.rel);
    }
  }
  return out;
}

export const generic = {
  id: 'generic-text',
  label: '通用文本嗅探',

  async detect(ctx) {
    const files = await walk(ctx);
    if (files.length === 0) return null;
    let sampled = 0;
    let lines = 0;
    for (const rel of files.slice(0, 8)) {
      const info = await ctx.stat(rel);
      if (!info || info.size > MAX_FILE_BYTES) continue;
      const { text } = await ctx.readText(rel, MAX_FILE_BYTES);
      const parsed = parseGenericFile(text, rel);
      lines += parsed.length;
      sampled += 1;
      if (lines >= 8) break;
    }
    if (sampled === 0 || lines < 3) return null;
    return {
      engineId: 'generic-text',
      label: '通用文本嗅探',
      confidence: 0.58,
      variant: 'generic',
      evidence: [`${files.length} 个候选文本文件`, `抽样 ${sampled} 个，识别 ${lines} 条候选台词`],
      title: path.basename(ctx.root),
      files: files.slice(0, 200),
    };
  },

  async open(ctx, detection) {
    const files = (detection.files ?? (await walk(ctx))).slice(0, 300);
    return {
      id: 'generic-text',
      meta() {
        return {
          title: detection.title || path.basename(ctx.root),
          engine: '通用文本',
          variant: 'generic',
          encrypted: false,
          dataDir: '.',
          fileCount: files.length,
        };
      },
      containers() {
        return files.map((rel) => ({ rel, kind: 'text', textBearing: true, note: '通用嗅探（低置信，请核对）' }));
      },
      fingerprintFiles() {
        return files.slice(0, 3);
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;
        let sceneOrder = 0;
        for (const rel of files) {
          if (!shouldRead(rel)) continue;
          let parsed = [];
          try {
            const { text } = await ctx.readText(rel, MAX_FILE_BYTES);
            parsed = parseGenericFile(text, rel);
          } catch (error) {
            yield { type: 'error', relPath: rel, message: error.message };
            continue;
          }
          if (parsed.length < 1) continue;
          const sceneKey = `${rel}#file`;
          yield {
            type: 'scene',
            key: sceneKey,
            title: path.basename(rel),
            container: rel,
            order: sceneOrder++,
            conditions: null,
            src: { relPath: rel, path: 'file' },
          };
          for (let index = 0; index < parsed.length; index += 1) {
            const item = parsed[index];
            if (!item.text || !item.text.trim()) continue;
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

export default generic;
