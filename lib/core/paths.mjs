import path from 'node:path';
import { realpath, stat } from 'node:fs/promises';
import { GameError, ErrorCode } from './errors.mjs';

/** 插件唯一写入目录（相对工作区根）。 */
export const PLUGIN_DIR = '.dsh-novel-game';

export function pluginRoot(workspace) {
  return path.join(path.resolve(workspace), PLUGIN_DIR);
}

function isAbsoluteInput(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export async function requireWorkspace(dir) {
  if (!isAbsoluteInput(dir)) {
    throw new GameError(ErrorCode.INVALID_INPUT, 'dir 不能为空（传工作区绝对路径）');
  }
  const abs = path.resolve(dir);
  let info;
  try {
    info = await stat(abs);
  } catch {
    throw new GameError(ErrorCode.NOT_FOUND, `工作区不存在：${abs}`);
  }
  if (!info.isDirectory()) throw new GameError(ErrorCode.INVALID_INPUT, `工作区不是目录：${abs}`);
  return abs;
}

export async function requireGameRoot(dir) {
  if (!isAbsoluteInput(dir)) {
    throw new GameError(ErrorCode.INVALID_INPUT, '游戏目录不能为空');
  }
  const abs = path.resolve(dir);
  let info;
  try {
    info = await stat(abs);
  } catch {
    throw new GameError(ErrorCode.NOT_FOUND, `游戏目录不存在：${abs}`);
  }
  if (!info.isDirectory()) throw new GameError(ErrorCode.INVALID_INPUT, `游戏路径不是目录：${abs}`);
  return abs;
}

/** 校验 target 在 base 内（字面路径，不解析符号链接）。 */
export function assertInside(base, target) {
  const b = path.resolve(base);
  const t = path.resolve(target);
  if (t !== b && !t.startsWith(b + path.sep)) {
    throw new GameError(ErrorCode.INVALID_INPUT, `路径越界：${t} 不在 ${b} 内`);
  }
  return t;
}

/** 符号链接逃逸检查：解析真实路径后再比对。目标不存在时按字面判断。 */
export async function realpathInside(base, target) {
  const b = await realpath(path.resolve(base));
  let t;
  try {
    t = await realpath(path.resolve(target));
  } catch {
    t = path.resolve(target);
  }
  if (t !== b && !t.startsWith(b + path.sep)) {
    throw new GameError(ErrorCode.INVALID_INPUT, `路径逃逸（符号链接）：${target}`);
  }
  return t;
}

export function assertSafeId(id, name = 'id') {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
    throw new GameError(ErrorCode.INVALID_INPUT, `${name} 非法：${String(id)}`);
  }
  return id;
}

/** 只允许写插件目录内的相对路径。 */
export function pluginPath(workspace, ...segments) {
  const root = pluginRoot(workspace);
  const target = path.join(root, ...segments);
  return assertInside(root, target);
}
