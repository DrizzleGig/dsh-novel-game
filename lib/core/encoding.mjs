/**
 * 编码嗅探：BOM 优先，其次在 UTF-8 / GB18030 / Shift-JIS / Big5 中挑「坏字符最少」的。
 * 只做解码，不做转码；原文始终保留。
 */
const CANDIDATES = ['utf-8', 'gb18030', 'shift_jis', 'big5'];

function badness(text) {
  let score = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code === 0xfffd) score += 12;
    else if (code < 0x09) score += 8;
    else if (code > 0x7f && code < 0xa0) score += 4;
    else if (code === 0x0b || code === 0x0c) score += 2;
  }
  return score;
}

export function decodeBuffer(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? []);
  if (buf.length === 0) return { text: '', encoding: 'utf-8' };

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString('utf8'), encoding: 'utf-8-bom' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'utf-16le' };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'utf-16be' };
  }

  let best = null;
  for (const encoding of CANDIDATES) {
    let text;
    try {
      text = new TextDecoder(encoding, { fatal: encoding === 'utf-8' }).decode(buf);
    } catch {
      continue;
    }
    const score = badness(text);
    if (!best || score < best.score) best = { text, encoding, score };
    if (score === 0) break;
  }
  if (best) return best;

  return { text: buf.toString('latin1'), encoding: 'latin1', score: Number.POSITIVE_INFINITY };
}

/** 编码 → Node 接受的 label；未知返回 utf-8。 */
export function normalizeEncodingName(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.includes('utf-16le')) return 'utf-16le';
  if (lower.includes('utf-16be')) return 'utf-16be';
  if (lower.includes('gb')) return 'gb18030';
  if (lower.includes('shift') || lower.includes('sjis')) return 'shift_jis';
  if (lower.includes('big5')) return 'big5';
  return 'utf-8';
}
