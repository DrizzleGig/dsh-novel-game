import zlib from 'node:zlib';
import { GameError, ErrorCode } from '../core/errors.mjs';

const HEADER_RE = /^RPA-(\d+)\.(\d+)\s+([0-9a-fA-F]+)(?:\s+([0-9a-fA-F]+))?/;

/**
 * RPA 头：RPA-2.0 / 3.0 / 3.2 / 4.0
 * RPA-3.x 的 key 用于对索引里的 offset 做 XOR。
 */
export function parseRpaHeader(buffer) {
  const end = buffer.indexOf(0x0a);
  if (end < 0) throw new GameError(ErrorCode.PARSE_ERROR, 'RPA 头缺失（没有换行）');
  const line = buffer.subarray(0, end).toString('latin1').trim();
  const match = HEADER_RE.exec(line);
  if (!match) throw new GameError(ErrorCode.PARSE_ERROR, `不是可识别的 RPA 头：${line.slice(0, 40)}`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    offset: Number.parseInt(match[3], 16),
    key: match[4] ? Number.parseInt(match[4], 16) : 0,
  };
}

/**
 * 受限 pickle 读取：只支持 RPA 索引会用到的 opcode。
 * 遇到 GLOBAL/REDUCE/BUILD/STACK_GLOBAL 等可执行/构造类 opcode 直接拒绝 —— 不反序列化执行。
 */
export function readPickle(buffer, { maxBytes = 64 * 1024 * 1024 } = {}) {
  if (buffer.length > maxBytes) {
    throw new GameError(ErrorCode.PARSE_ERROR, `pickle 超过上限（${buffer.length} > ${maxBytes}）`);
  }
  const stack = [];
  const marks = [];
  const memo = new Map();
  let i = 0;

  const need = (n) => {
    if (i + n > buffer.length) throw new GameError(ErrorCode.PARSE_ERROR, 'pickle 数据截断');
  };
  const popToMark = () => {
    const start = marks.pop();
    if (start === undefined) throw new GameError(ErrorCode.PARSE_ERROR, 'pickle mark 不匹配');
    return stack.splice(start);
  };

  while (i < buffer.length) {
    const op = buffer[i];
    i += 1;
    switch (op) {
      case 0x80: // PROTO
        need(1);
        i += 1;
        break;
      case 0x7d: // EMPTY_DICT
        stack.push({});
        break;
      case 0x5d: // EMPTY_LIST
        stack.push([]);
        break;
      case 0x28: // MARK
        marks.push(stack.length);
        break;
      case 0x58: { // BINUNICODE
        need(4);
        const len = buffer.readUInt32LE(i);
        i += 4;
        need(len);
        stack.push(buffer.subarray(i, i + len).toString('utf8'));
        i += len;
        break;
      }
      case 0x8c: { // SHORT_BINUNICODE
        need(1);
        const len = buffer[i];
        i += 1;
        need(len);
        stack.push(buffer.subarray(i, i + len).toString('utf8'));
        i += len;
        break;
      }
      case 0x54: { // BINSTRING
        need(4);
        const len = buffer.readUInt32LE(i);
        i += 4;
        need(len);
        stack.push(buffer.subarray(i, i + len).toString('utf8'));
        i += len;
        break;
      }
      case 0x55: { // SHORT_BINSTRING
        need(1);
        const len = buffer[i];
        i += 1;
        need(len);
        stack.push(buffer.subarray(i, i + len).toString('utf8'));
        i += len;
        break;
      }
      case 0x4a: { // BININT
        need(4);
        stack.push(buffer.readInt32LE(i));
        i += 4;
        break;
      }
      case 0x4b: // BININT1
        need(1);
        stack.push(buffer[i]);
        i += 1;
        break;
      case 0x4d: { // BININT2
        need(2);
        stack.push(buffer.readUInt16LE(i));
        i += 2;
        break;
      }
      case 0x8a: { // LONG1
        need(1);
        const len = buffer[i];
        i += 1;
        need(len);
        let value = 0;
        for (let k = 0; k < len; k += 1) value += buffer[i + k] * 256 ** k;
        i += len;
        stack.push(value);
        break;
      }
      case 0x88: stack.push(true); break; // NEWTRUE
      case 0x89: stack.push(false); break; // NEWFALSE
      case 0x4e: stack.push(null); break; // NONE
      case 0x74: { // TUPLE
        stack.push(popToMark());
        break;
      }
      case 0x85: case 0x86: case 0x87: { // TUPLE1/2/3
        const count = op - 0x84;
        const items = stack.splice(stack.length - count, count);
        stack.push(items);
        break;
      }
      case 0x6c: { // LIST
        stack.push(popToMark());
        break;
      }
      case 0x61: { // APPEND
        const value = stack.pop();
        const list = stack[stack.length - 1];
        if (!Array.isArray(list)) throw new GameError(ErrorCode.PARSE_ERROR, 'pickle APPEND 目标不是列表');
        list.push(value);
        break;
      }
      case 0x65: { // APPENDS
        const items = popToMark();
        const list = stack[stack.length - 1];
        if (!Array.isArray(list)) throw new GameError(ErrorCode.PARSE_ERROR, 'pickle APPENDS 目标不是列表');
        list.push(...items);
        break;
      }
      case 0x73: { // SETITEM
        const value = stack.pop();
        const key = stack.pop();
        const dict = stack[stack.length - 1];
        if (!dict || typeof dict !== 'object' || Array.isArray(dict)) {
          throw new GameError(ErrorCode.PARSE_ERROR, 'pickle SETITEM 目标不是字典');
        }
        dict[key] = value;
        break;
      }
      case 0x75: { // SETITEMS
        const items = popToMark();
        const dict = stack[stack.length - 1];
        if (!dict || typeof dict !== 'object' || Array.isArray(dict)) {
          throw new GameError(ErrorCode.PARSE_ERROR, 'pickle SETITEMS 目标不是字典');
        }
        for (let k = 0; k + 1 < items.length; k += 2) dict[items[k]] = items[k + 1];
        break;
      }
      case 0x64: { // DICT
        const items = popToMark();
        const dict = {};
        for (let k = 0; k + 1 < items.length; k += 2) dict[items[k]] = items[k + 1];
        stack.push(dict);
        break;
      }
      case 0x71: { // BINPUT
        need(1);
        memo.set(buffer[i], stack[stack.length - 1]);
        i += 1;
        break;
      }
      case 0x72: { // LONG_BINPUT
        need(4);
        memo.set(buffer.readUInt32LE(i), stack[stack.length - 1]);
        i += 4;
        break;
      }
      case 0x67: { // GET
        need(1);
        stack.push(memo.get(buffer[i]));
        i += 1;
        break;
      }
      case 0x70: { // PUT
        need(1);
        memo.set(buffer[i], stack[stack.length - 1]);
        i += 1;
        break;
      }
      case 0x2e: // STOP
        return stack.pop();
      default:
        throw new GameError(ErrorCode.PARSE_ERROR, `pickle opcode 不在白名单：0x${op.toString(16)}（拒绝反序列化执行）`);
    }
  }
  throw new GameError(ErrorCode.PARSE_ERROR, 'pickle 缺少 STOP');
}

/**
 * 读取 RPA 索引。
 * 返回 { version, entries: [{ name, offset, length, start }] }。
 */
export function readRpaIndex(buffer, { maxEntries = 50000 } = {}) {
  const header = parseRpaHeader(buffer);
  if (header.offset <= 0 || header.offset >= buffer.length) {
    throw new GameError(ErrorCode.PARSE_ERROR, `RPA 索引偏移非法：${header.offset}`);
  }
  let raw;
  try {
    raw = zlib.inflateSync(buffer.subarray(header.offset), { maxOutputLength: 64 * 1024 * 1024 });
  } catch (error) {
    throw new GameError(ErrorCode.PARSE_ERROR, `RPA 索引解压失败：${error.message}`);
  }
  const index = readPickle(raw);
  if (!index || typeof index !== 'object' || Array.isArray(index)) {
    throw new GameError(ErrorCode.PARSE_ERROR, 'RPA 索引不是字典');
  }
  const entries = [];
  for (const [name, segments] of Object.entries(index)) {
    if (!Array.isArray(segments)) continue;
    for (const segment of segments) {
      if (!Array.isArray(segment) || segment.length < 2) continue;
      const rawOffset = Number(segment[0]);
      const length = Number(segment[1]);
      const start = Number(segment[2] ?? 0);
      const offset = header.key ? (rawOffset ^ header.key) : rawOffset;
      entries.push({ name, offset, length, start });
      if (entries.length > maxEntries) {
        throw new GameError(ErrorCode.PARSE_ERROR, `RPA 条目超过上限（${maxEntries}）`);
      }
    }
  }
  return { version: `RPA-${header.major}.${header.minor}`, entries };
}

/** 读取一个归档条目的解压后内容。 */
export function readRpaEntry(buffer, entry, { maxBytes = 64 * 1024 * 1024 } = {}) {
  const begin = entry.offset + (entry.start || 0);
  const end = begin + entry.length;
  if (begin < 0 || end > buffer.length) {
    throw new GameError(ErrorCode.PARSE_ERROR, `RPA 条目越界：${entry.name}`);
  }
  try {
    return zlib.inflateSync(buffer.subarray(begin, end), { maxOutputLength: maxBytes });
  } catch (error) {
    throw new GameError(ErrorCode.PARSE_ERROR, `RPA 条目解压失败：${entry.name}（${error.message}）`);
  }
}
