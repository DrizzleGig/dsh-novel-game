import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * 计算文件 sha256。
 * limit > 0 时只读开头 limit 字节（用于大文件指纹；不做内容判等）。
 */
export async function sha256File(file, { limit = 0 } = {}) {
  const hash = createHash('sha256');
  if (!limit) {
    await pipeline(createReadStream(file), hash);
    return hash.digest('hex');
  }
  const handle = await open(file, 'r');
  try {
    const chunk = Buffer.alloc(Math.min(limit, 1024 * 1024));
    let offset = 0;
    while (offset < limit) {
      const want = Math.min(chunk.length, limit - offset);
      const { bytesRead } = await handle.read(chunk, 0, want, offset);
      if (!bytesRead) break;
      hash.update(chunk.subarray(0, bytesRead));
      offset += bytesRead;
    }
  } finally {
    await handle.close();
  }
  return hash.digest('hex');
}

export function shortHash(hex, length = 10) {
  return String(hex).slice(0, length);
}

/** 稳定摘要：把任意多段拼起来算哈希，避免字段拼接歧义。 */
export function digestOf(...parts) {
  return sha256Hex(parts.map((part) => String(part ?? '')).join('\u0000'));
}
