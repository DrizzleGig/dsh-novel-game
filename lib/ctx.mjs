import path from 'node:path';
import { readdir, readFile, stat } from 'node:fs/promises';
import { decodeBuffer } from './core/encoding.mjs';
import { GameError, ErrorCode } from './core/errors.mjs';

/**
 * 游戏目录只读上下文。所有路径均为「相对游戏根目录」的 POSIX 路径。
 * 适配器只能通过这里读文件，不直接碰 fs —— 便于测试与边界检查。
 */
export function createCtx(root) {
  const base = path.resolve(root);

  function abs(rel) {
    const target = path.resolve(base, rel || '.');
    if (target !== base && !target.startsWith(base + path.sep)) {
      throw new GameError(ErrorCode.INVALID_INPUT, `路径越界：${rel}`);
    }
    return target;
  }

  const api = {
    root: base,
    abs,
    async exists(rel) {
      try {
        await stat(abs(rel));
        return true;
      } catch {
        return false;
      }
    },
    async stat(rel) {
      try {
        return await stat(abs(rel));
      } catch {
        return null;
      }
    },
    async list(rel = '') {
      try {
        const entries = await readdir(abs(rel), { withFileTypes: true });
        const prefix = rel && rel !== '.' ? rel.replace(/\\/g, '/').replace(/\/$/, '') : '';
        return entries
          .filter((entry) => !entry.name.startsWith('.'))
          .map((entry) => ({
            name: entry.name,
            dir: entry.isDirectory(),
            rel: prefix ? `${prefix}/${entry.name}` : entry.name,
          }))
          .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
      } catch {
        return [];
      }
    },
    async readBuffer(rel, maxBytes = 32 * 1024 * 1024) {
      const info = await api.stat(rel);
      if (!info || !info.isFile()) throw new GameError(ErrorCode.NOT_FOUND, `文件不存在：${rel}`);
      if (info.size > maxBytes) {
        throw new GameError(ErrorCode.INVALID_INPUT, `文件超过上限（${info.size} > ${maxBytes}）：${rel}`);
      }
      return readFile(abs(rel));
    },
    async readText(rel, maxBytes = 16 * 1024 * 1024) {
      const buffer = await api.readBuffer(rel, maxBytes);
      return decodeBuffer(buffer);
    },
    async readJson(rel, maxBytes = 32 * 1024 * 1024) {
      const { text, encoding } = await api.readText(rel, maxBytes);
      try {
        return { value: JSON.parse(text), encoding };
      } catch (error) {
        throw new GameError(ErrorCode.PARSE_ERROR, `JSON 解析失败：${rel}（${error.message}）`, { rel });
      }
    },
  };

  return api;
}
