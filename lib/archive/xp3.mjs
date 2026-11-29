import zlib from 'node:zlib';
import { GameError, ErrorCode } from '../core/errors.mjs';

export const XP3_MAGIC = Buffer.from([0x58, 0x50, 0x33, 0x0d, 0x0a, 0x20, 0x1a, 0x8b, 0x67, 0x01]);
const MAX_INDEX = 64 * 1024 * 1024;
const MAX_ENTRY = 64 * 1024 * 1024;

function readU64LE(buffer, offset) {
  return Number(buffer.readBigUInt64LE(offset));
}

/** 判断是否 XP3 归档（KiriKiri / TVP）。 */
export function isXp3(buffer) {
  return buffer.length >= XP3_MAGIC.length + 8 && buffer.subarray(0, XP3_MAGIC.length).equals(XP3_MAGIC);
}

/**
 * 读取 XP3 索引。
 * 索引在 header 之后由 u64 偏移指出；多数游戏是 zlib 压缩的 chunk 流，也有未压缩的。
 * 返回 [{ name, offset, packedSize, unpackedSize }]。
 */
export function readXp3Index(buffer, { maxEntries = 50000 } = {}) {
  if (!isXp3(buffer)) throw new GameError(ErrorCode.PARSE_ERROR, '不是 XP3 归档');
  const indexOffset = readU64LE(buffer, XP3_MAGIC.length);
  if (indexOffset <= 0 || indexOffset >= buffer.length) {
    throw new GameError(ErrorCode.PARSE_ERROR, `XP3 索引偏移非法：${indexOffset}`);
  }
  const raw = buffer.subarray(indexOffset);
  let data;
  try {
    data = zlib.inflateSync(raw, { maxOutputLength: MAX_INDEX });
  } catch {
    data = raw; // 部分归档索引未压缩
  }

  const entries = [];
  let pos = 0;
  const CHUNK_HEADER = 12;
  while (pos + CHUNK_HEADER <= data.length) {
    const magic = data.readUInt32LE(pos);
    const size = readU64LE(data, pos + 4);
    pos += CHUNK_HEADER;
    if (size < 0 || pos + size > data.length) break;
    const payload = data.subarray(pos, pos + size);
    pos += size;
    if (magic !== 0x656c6946) continue; // 'File'
    const entry = parseFileChunk(payload);
    if (entry) {
      entries.push(entry);
      if (entries.length > maxEntries) throw new GameError(ErrorCode.PARSE_ERROR, 'XP3 条目超过上限');
    }
  }
  return entries;
}

function parseFileChunk(payload) {
  if (payload.length < 4) return null;
  let cursor = 4; // flags
  let name = null;
  let offset = null;
  let packedSize = null;
  let unpackedSize = null;
  while (cursor + 12 <= payload.length) {
    const magic = payload.readUInt32LE(cursor);
    const size = readU64LE(payload, cursor + 4);
    cursor += 12;
    if (size < 0 || cursor + size > payload.length) break;
    const seg = payload.subarray(cursor, cursor + size);
    cursor += size;
    if (magic === 0x6f666e69) {
      // 'info'：u16 名称长度（字符）+ UTF-16LE 名称 + 文件大小
      if (seg.length < 2) continue;
      const nameLen = seg.readUInt16LE(0);
      const byteLen = nameLen * 2;
      if (2 + byteLen <= seg.length) {
        name = seg.subarray(2, 2 + byteLen).toString('utf16le');
        const rest = seg.subarray(2 + byteLen);
        if (rest.length >= 8) unpackedSize = readU64LE(rest, 0);
        else if (rest.length >= 4) unpackedSize = rest.readUInt32LE(0);
      }
    } else if (magic === 0x64617461) {
      // 'data'：offset u64 + packed u64 + unpacked u64
      if (seg.length >= 24) {
        offset = readU64LE(seg, 0);
        packedSize = readU64LE(seg, 8);
        unpackedSize = readU64LE(seg, 16);
      }
    }
  }
  if (!name || offset === null || packedSize === null) return null;
  return { name, offset, packedSize, unpackedSize: unpackedSize ?? packedSize };
}

/** 读取并解压一个条目。packedSize === unpackedSize 时视为未压缩。 */
export function readXp3Entry(buffer, entry, { maxBytes = MAX_ENTRY } = {}) {
  const begin = entry.offset;
  const end = begin + entry.packedSize;
  if (begin < 0 || end > buffer.length) throw new GameError(ErrorCode.PARSE_ERROR, `XP3 条目越界：${entry.name}`);
  const slice = buffer.subarray(begin, end);
  if (entry.packedSize === entry.unpackedSize) return slice;
  try {
    return zlib.inflateSync(slice, { maxOutputLength: maxBytes });
  } catch (error) {
    throw new GameError(ErrorCode.PARSE_ERROR, `XP3 条目解压失败：${entry.name}（${error.message}）`);
  }
}
