import path from 'node:path';
import { lstat, realpath, stat } from 'node:fs/promises';
import { GameError, ErrorCode } from './errors.mjs';

/** 插件唯一写入目录（相对工作区根）。 */
export const PLUGIN_DIR = '.dsh-novel-game';

export function pluginRoot(workspace) {
  return path.join(path.resolve(workspace), PLUGIN_DIR);
}

function isAbsoluteInput(value) {
  return typeof value === 'string' && value.trim().length > 0 && path.isAbsolute(value);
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
    throw new GameError(ErrorCode.INVALID_INPUT, '请输入游戏目录的绝对路径');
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

export function pathKey(file) {
  const abs = path.resolve(file);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

/** 游戏目录与插件数据目录不得互相包含。 */
export function assertSeparateRoots(workspace, gameRoot) {
  const plugin = path.resolve(workspace, PLUGIN_DIR);
  const game = path.resolve(gameRoot);
  const contains = (base, child) => {
    const rel = path.relative(base, child);
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
  };
  if (contains(plugin, game) || contains(game, plugin)) {
    throw new GameError(ErrorCode.INVALID_INPUT, '游戏目录与插件数据目录不能重叠，请换一个工作区');
  }
  return true;
}

async function resolveExistingParent(dir) {
  try {
    return await realpath(dir);
  } catch (error) {
    if (error.code !== 'ENOENT' || dir === path.dirname(dir)) throw error;
    return path.join(await resolveExistingParent(path.dirname(dir)), path.basename(dir));
  }
}

// 在创建任务、锁或数据目录之前检查。直接调用导入时允许工作区尚未创建。
export async function validateImportRoots(workspace, gameRoot) {
  const game = await requireGameRoot(gameRoot);
  assertSeparateRoots(workspace, game);
  const base = await resolveExistingParent(path.resolve(workspace));
  const source = await realpath(game);
  assertSeparateRoots(base, source);
  await checkDataDirs(base);
  return game;
}

export async function checkDataDirs(workspace, gameId) {
  const root = pluginRoot(workspace);
  const dirs = [root, ...['games', 'jobs', 'locks'].map(name => path.join(root, name))];
  if (gameId !== undefined) {
    const game = path.join(root, 'games', assertSafeId(gameId, 'gameId'));
    dirs.push(game, path.join(game, 'generations'), path.join(game, 'exports'));
  }
  for (const dir of dirs) {
    const info = await lstat(dir).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (info && (!info.isDirectory() || info.isSymbolicLink())) {
      throw new GameError(ErrorCode.INVALID_INPUT, '插件数据目录必须是真实目录：' + dir);
    }
  }
}

/** 只允许写插件目录内的相对路径。 */
export function pluginPath(workspace, ...segments) {
  const root = pluginRoot(workspace);
  const target = path.join(root, ...segments);
  return assertInside(root, target);
}
