import { GameError, ErrorCode } from '../core/errors.mjs';

const MAGIC = Buffer.from('GDPC', 'ascii');
const MAX_ENTRIES = 200000;

export function isPck(buffer) {
  return buffer.length > 24 && buffer.subarray(0, 4).equals(MAGIC);
}

function align4(value) {
  return (value + 3) & ~3;
}

/**
 * 读取 Godot .pck 索引（format v1/v2）。
 * v2 头：magic + version + major/minor/patch + flags + file_base + 16*u32 reserved + count
 * 条目：path_len + path(utf8, 4 字节对齐) + offset u64 + size u64 + md5[16] + flags(v2)
 */
export function readPckIndex(buffer) {
  if (!isPck(buffer)) throw new GameError(ErrorCode.PARSE_ERROR, '不是 Godot .pck 归档');
  let pos = 4;
  const version = buffer.readUInt32LE(pos);
  pos += 4;
  if (version !== 1 && version !== 2) {
    throw new GameError(ErrorCode.PARSE_ERROR, `不支持的 PCK 版本：${version}`);
  }
  const engine = { major: buffer.readUInt32LE(pos), minor: buffer.readUInt32LE(pos + 4), patch: buffer.readUInt32LE(pos + 8) };
  pos += 12;
  let flags = 0;
  let fileBase = 0;
  if (version === 2) {
    flags = buffer.readUInt32LE(pos);
    pos += 4;
    fileBase = Number(buffer.readBigUInt64LE(pos));
    pos += 8;
  }
  pos += 16 * 4; // reserved
  const count = buffer.readUInt32LE(pos);
  pos += 4;
  if (count > MAX_ENTRIES) throw new GameError(ErrorCode.PARSE_ERROR, `PCK 条目超过上限：${count}`);

  const entries = [];
  for (let i = 0; i < count; i += 1) {
    if (pos + 4 > buffer.length) break;
    const pathLen = buffer.readUInt32LE(pos);
    pos += 4;
    if (pos + pathLen > buffer.length) break;
    const name = buffer.toString('utf8', pos, pos + pathLen);
    pos = align4(pos + pathLen);
    const offset = Number(buffer.readBigUInt64LE(pos));
    const size = Number(buffer.readBigUInt64LE(pos + 8));
    pos += 16 + 16;
    if (version === 2) pos += 4;
    entries.push({ name, offset: offset + (version === 2 ? fileBase : 0), size });
  }
  return { version, engine, flags, entries };
}

/** 读一个 PCK 条目；加密包直接拒绝。 */
export function readPckEntry(buffer, entry, { encrypted = false, maxBytes = 64 * 1024 * 1024 } = {}) {
  if (encrypted) throw new GameError(ErrorCode.ENCRYPTED, 'PCK 加密（需要游戏自身的 key），本插件不解密');
  if (entry.size > maxBytes) throw new GameError(ErrorCode.INVALID_INPUT, `PCK 条目超过上限：${entry.name}`);
  if (entry.offset < 0 || entry.offset + entry.size > buffer.length) {
    throw new GameError(ErrorCode.PARSE_ERROR, `PCK 条目越界：${entry.name}`);
  }
  return buffer.subarray(entry.offset, entry.offset + entry.size);
}
