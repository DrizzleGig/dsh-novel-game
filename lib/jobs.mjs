import { readFile } from 'node:fs/promises';
import { writeJsonAtomic } from './core/jsonl.mjs';
import { GameError, ErrorCode } from './core/errors.mjs';
import { assertSafeId, pathKey, pluginPath } from './core/paths.mjs';
import { jobIdOf } from './core/ids.mjs';

function nowIso() {
  return new Date().toISOString();
}

// 工具和面板每次请求都可能新建 GameService，仅在任务存活期间共享控制状态。
const activeJobs = new Map();
const terminal = new Set(['done', 'failed', 'canceled']);

/** 长任务：进度落 jobs/<jobId>.json，进程内维护取消标记。 */
export class JobRunner {
  constructor(store) {
    this.store = store;
    this.key = id => pathKey(this.pathOf(id));
  }

  pathOf(jobId) {
    assertSafeId(jobId, 'jobId');
    return pluginPath(this.store.workspace, 'jobs', `${jobId}.json`);
  }

  async create({ kind, gameRoot, meta = {} }) {
    const job = {
      jobId: jobIdOf(kind),
      kind,
      gameRoot,
      meta,
      status: 'running',
      progress: { phase: 'queued', done: 0, total: 0 },
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    await writeJsonAtomic(this.pathOf(job.jobId), job);
    activeJobs.set(this.key(job.jobId), { queue: Promise.resolve(), canceled: false, committing: false });
    return job;
  }

  /**
   * 串行更新：进度回调是 fire-and-forget，若并发读改写会把 done 覆盖回 running。
   * 每个 job 一条队列，写入基于队列内的最新文件内容。
   */
  update(jobId, patch) {
    const state = activeJobs.get(this.key(jobId));
    const previous = state?.queue ?? Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      const current = await this.get(jobId);
      if (terminal.has(current.status)) return current;
      const next = { ...current, ...patch, updatedAt: nowIso() };
      await writeJsonAtomic(this.pathOf(jobId), next);
      return next;
    });
    if (state) state.queue = task;
    return task;
  }

  async get(jobId) {
    const file = this.pathOf(jobId); // jobId 非法在这里就抛 INVALID_INPUT
    // Windows 上 rename 与读取可能撞车：短暂重试，避免把瞬时错误当成任务不存在。
    let lastError = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const job = JSON.parse(await readFile(file, 'utf8'));
        return job;
      } catch (error) {
        lastError = error;
        if (error?.code === 'ENOENT' && attempt === 4) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    if (lastError?.code === 'ENOENT') throw new GameError(ErrorCode.NOT_FOUND, `任务不存在：${jobId}`);
    throw new GameError(ErrorCode.IO_ERROR, `任务读取失败：${jobId}（${lastError?.message ?? 'unknown'}）`);
  }

  async cancel(jobId) {
    const state = activeJobs.get(this.key(jobId));
    if (!state || state.committing) {
      const job = await this.get(jobId);
      if (terminal.has(job.status)) return job;
      throw new GameError(ErrorCode.BUSY, '任务正在提交或不在当前进程中，无法取消');
    }
    state.canceled = true;
    return this.update(jobId, { status: 'canceling' });
  }

  isCanceled(jobId) {
    return activeJobs.get(this.key(jobId))?.canceled === true;
  }

  beginCommit(jobId) {
    activeJobs.get(this.key(jobId)).committing = true;
  }

  finish(jobId) {
    activeJobs.delete(this.key(jobId));
  }
}
