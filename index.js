/**
 * dsh-novel-game — Host 半。
 *
 * 注册模型工具；所有持久化只写 <workspace>/.dsh-novel-game/。
 * 游戏目录只读；与 fanfic/kit 只做单向导出。
 */
import path from 'node:path';
import { access } from 'node:fs/promises';
import { GameService } from './lib/service.mjs';
import { asErrorPayload } from './lib/core/errors.mjs';

export const name = 'novel-game';
export const inject = ['tools'];

const output = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
};

const dirParam = {
  type: 'string',
  description: '工作区根目录（绝对路径）。插件只在这个目录下的 .dsh-novel-game/ 读写。',
};

const gameRootParam = {
  type: 'string',
  description: '本地游戏目录（绝对路径）。只读；必须是你合法持有的副本。',
};

const gameIdParam = { type: 'string', description: '游戏 ID（g_ 开头，从 game_list 拿）' };

async function requireDir(args, exec) {
  const raw = args?.dir ?? exec?.cwd;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('dir 不能为空（传工作区绝对路径）');
  const dir = path.resolve(raw);
  try {
    await access(dir);
  } catch {
    throw new Error(`dir 不存在：${dir}`);
  }
  return dir;
}

async function serviceFor(dir, { init = true } = {}) {
  const service = new GameService({ workspace: dir });
  if (init) await service.init();
  return service;
}

function guarded(fn) {
  return async (args, exec) => {
    try {
      return { ok: true, ...(await fn(args ?? {}, exec)) };
    } catch (error) {
      return asErrorPayload(error);
    }
  };
}

const tools = [
  {
    name: 'game_status',
    description: '查看 dsh-novel-game 状态：已导入游戏、设置、版本。只读 .dsh-novel-game/。',
    parameters: { type: 'object', properties: { dir: dirParam }, required: ['dir'], additionalProperties: false },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.status();
    }),
  },
  {
    name: 'game_list',
    description: '列出已导入的游戏（引擎、覆盖率、状态）。',
    parameters: { type: 'object', properties: { dir: dirParam }, required: ['dir'], additionalProperties: false },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.listGames();
    }),
  },
  {
    name: 'game_detect',
    description: '只探测一个游戏目录：返回引擎候选、置信度、证据、文本容器，不写入。',
    parameters: {
      type: 'object',
      properties: { dir: dirParam, path: gameRootParam },
      required: ['dir', 'path'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec), { init: false });
      return service.detect({ gameRoot: path.resolve(args.path) });
    }),
  },
  {
    name: 'game_import',
    description:
      '导入本地合法持有的游戏副本（后台任务，返回 jobId）。必须传 consent=true 表示你确认合法持有。只读游戏目录，只写 .dsh-novel-game/。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        path: gameRootParam,
        consent: { type: 'boolean', description: '确认本地合法持有该副本，仅用于个人同人创作参考' },
        mode: { type: 'string', enum: ['incremental', 'full'], description: '默认 incremental：只重解变化的文件' },
      },
      required: ['dir', 'path', 'consent'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.startImport({ gameRoot: path.resolve(args.path), consent: args.consent === true, mode: args.mode ?? 'incremental' });
    }),
  },
  {
    name: 'game_job_status',
    description: '查询导入任务进度/结果/错误。',
    parameters: {
      type: 'object',
      properties: { dir: dirParam, jobId: { type: 'string' } },
      required: ['dir', 'jobId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.jobStatus(args.jobId);
    }),
  },
  {
    name: 'game_cancel_job',
    description: '取消导入任务（已提交的分片保留，旧代可读）。',
    parameters: {
      type: 'object',
      properties: { dir: dirParam, jobId: { type: 'string' } },
      required: ['dir', 'jobId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.cancelJob(args.jobId);
    }),
  },
  {
    name: 'game_scenes',
    description: '列出一本游戏的场景（分页，遵守剧透边界）。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        offset: { type: 'number' },
        limit: { type: 'number' },
      },
      required: ['dir', 'gameId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.scenes(args.gameId, { offset: args.offset ?? 0, limit: args.limit ?? 100 });
    }),
  },
  {
    name: 'game_scene',
    description: '读一个场景的台词与选项（分页）。每条台词带来源指针。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        sceneId: { type: 'string' },
        offset: { type: 'number' },
        limit: { type: 'number' },
      },
      required: ['dir', 'gameId', 'sceneId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.scene(args.gameId, { sceneId: args.sceneId, offset: args.offset ?? 0, limit: args.limit ?? 200 });
    }),
  },
  {
    name: 'game_search',
    description: '在剧情、旁白、选项与词条里检索关键词，返回命中与场景定位。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['dir', 'gameId', 'query'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.search(args.gameId, { query: args.query, limit: args.limit ?? 30 });
    }),
  },
  {
    name: 'game_characters',
    description: '人物卡草稿：按台词说话人统计出场、首现与代表台词（带 lineId 出处）。',
    parameters: {
      type: 'object',
      properties: { dir: dirParam, gameId: gameIdParam },
      required: ['dir', 'gameId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.characters(args.gameId);
    }),
  },
  {
    name: 'game_glossary',
    description: '词条：角色/物品/技能/敌人/世界设定等（可按 kind 过滤）。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        kind: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['dir', 'gameId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.glossary(args.gameId, { kind: args.kind, limit: args.limit ?? 100 });
    }),
  },
  {
    name: 'game_pick',
    description: '同人准备篮：action=add 收一条摘录（refId 用 lineId/场景 ID），action=list 列已收。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        action: { type: 'string', enum: ['add', 'list', 'remap'] },
        pickId: { type: 'string', description: 'action=remap 时要改绑的摘录 ID' },
        kind: { type: 'string', enum: ['line', 'scene', 'glossary', 'character'] },
        refId: { type: 'string' },
        note: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['dir', 'gameId', 'action'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      if (args.action === 'list') return service.picks(args.gameId);
      if (args.action === 'remap') return service.remapPick(args.gameId, { pickId: args.pickId });
      return service.addPick(args.gameId, {
        kind: args.kind ?? 'line',
        refId: args.refId,
        note: args.note,
        tags: args.tags,
      });
    }),
  },
  {
    name: 'game_routes',
    description: '剧情路线图：场景节点、选项/跳转边、候选结局；未解析边单独标出。',
    parameters: {
      type: 'object',
      properties: { dir: dirParam, gameId: gameIdParam },
      required: ['dir', 'gameId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.routes(args.gameId);
    }),
  },
  {
    name: 'game_export',
    description: '导出三件套到 .dsh-novel-game/exports/：story.md（可给 fanfic /fic import）、canon.json、brief.md。',
    parameters: {
      type: 'object',
      properties: {
        dir: dirParam,
        gameId: gameIdParam,
        formats: { type: 'array', items: { type: 'string', enum: ['story', 'canon', 'brief'] } },
      },
      required: ['dir', 'gameId'],
      additionalProperties: false,
    },
    output,
    execute: guarded(async (args, exec) => {
      const service = await serviceFor(await requireDir(args, exec));
      return service.export(args.gameId, { formats: args.formats ?? ['story', 'canon', 'brief'] });
    }),
  },
];

export function apply(ctx) {
  for (const definition of tools) {
    if (typeof ctx.tools?.register !== 'function') continue;
    ctx.effect(() => ctx.tools.register(definition));
  }
}

export default apply;
