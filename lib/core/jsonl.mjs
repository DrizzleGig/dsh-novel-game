import path from 'node:path';
import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import readline from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

function tmpName(file) {
  return `${file}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
}

// Windows 关闭或替换文件的短暂窗口内，独占创建也可能遇到共享冲突。
// 不处理 EEXIST，是否等待现有锁由调用方决定。
export async function retrySharingConflict(operation, platform = process.platform) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (platform !== 'win32' || attempt >= 6 ||
          !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await delay(10 * (attempt + 1));
    }
  }
}

/** 原子写：临时文件 + rename（同卷）。 */
export async function writeFileAtomic(file, data) {
  await ensureDir(path.dirname(file));
  const tmp = tmpName(file);
  try {
    await writeFile(tmp, data, 'utf8');
    await retrySharingConflict(() => rename(tmp, file));
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

export async function writeJsonAtomic(file, value) {
  await writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function appendJsonl(file, rows) {
  if (!rows || rows.length === 0) return;
  await ensureDir(path.dirname(file));
  const body = rows.map((row) => JSON.stringify(row)).join('\n');
  await appendFile(file, `${body}\n`, 'utf8');
}

export async function writeJsonl(file, rows) {
  await writeFileAtomic(file, rows.length ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '');
}

export async function* readJsonl(file, { limit = 0 } = {}) {
  if (!file) return;
  const stream = createReadStream(file, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let count = 0;
  try {
    for await (const raw of rl) {
      const line = raw.trim();
      if (!line) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue; // 坏行跳过，不中断（方案 §16：逐行校验、损坏回退）
      }
      yield row;
      count += 1;
      if (limit && count >= limit) break;
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

export async function countJsonl(file) {
  let n = 0;
  for await (const _ of readJsonl(file)) n += 1;
  return n;
}
