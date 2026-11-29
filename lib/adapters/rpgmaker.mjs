import { GameError, ErrorCode } from '../core/errors.mjs';

const DATABASES = [
  ['Actors.json', 'actor'],
  ['Classes.json', 'class'],
  ['Items.json', 'item'],
  ['Weapons.json', 'weapon'],
  ['Armors.json', 'armor'],
  ['Skills.json', 'skill'],
  ['States.json', 'state'],
  ['Enemies.json', 'enemy'],
];

const TEXT_DATA_RE = /^(Map\d+\.json|MapInfos\.json|CommonEvents\.json|Troops\.json|Actors\.json|Classes\.json|Items\.json|Weapons\.json|Armors\.json|Skills\.json|States\.json|Enemies\.json|System\.json)$/i;

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function textOf(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * 清理 MV/MZ 控制符：
 * \N[n] 换成角色名；\V[n] 保留为 [V:n]（不求值）；其余展示控制符去掉。
 * 原文由调用方另行保留（src 指向原文件），这里只产出可读文本。
 */
export function cleanControlCodes(raw, nameOf = (id) => `[N:${id}]`) {
  let text = textOf(raw);
  text = text.replace(/\\N\[(\d+)\]/g, (_, n) => nameOf(Number(n)));
  text = text.replace(/\\P\[(\d+)\]/g, (_, n) => `[P:${n}]`);
  text = text.replace(/\\V\[(\d+)\]/g, (_, n) => `[V:${n}]`);
  text = text.replace(/\\[A-Za-z]+\[[^\]]*\]/g, '');
  text = text.replace(/\\[A-Za-z]+/g, '');
  text = text.replace(/\\\\/g, '\\');
  return text.trim();
}

/** 头像名 + 头像序号 → 角色（唯一匹配才返回，避免乱认）。 */
export function speakerFromFace(actors, faceName, faceIndex) {
  if (!faceName) return null;
  const same = actors.filter((actor) => actor.faceName === faceName);
  if (same.length === 0) return null;
  const exact = same.find((actor) => Number(actor.faceIndex) === Number(faceIndex));
  if (exact) return exact;
  return same.length === 1 ? same[0] : null;
}

/**
 * 收集一个选项块的选项与分支跳转目标（119 跳标签）。
 * 不模拟条件，只记录静态可达的标签。
 */
export function collectChoice(list, startIndex) {
  const command = list[startIndex] || {};
  const options = asArray(command.parameters?.[0]).map((option) => String(option));
  const branches = [];
  let depth = 1;
  let current = null;
  for (let k = startIndex + 1; k < list.length; k += 1) {
    const item = list[k] || {};
    if (item.code === 102) depth += 1;
    else if (item.code === 404) {
      depth -= 1;
      if (depth === 0) break;
    } else if (depth === 1 && item.code === 402) {
      current = { index: Number(item.parameters?.[0] ?? branches.length), label: null };
      branches.push(current);
    } else if (depth === 1 && item.code === 403) {
      current = null;
    } else if (depth === 1 && item.code === 119 && current) {
      current.label = textOf(item.parameters?.[0]) || null;
    }
  }
  return {
    options: options.map((text, index) => ({
      index,
      text,
      targetLabel: branches.find((branch) => branch.index === index)?.label ?? null,
    })),
  };
}

/** 一个事件页 → 台词/选项/资产/跳过记录。 */
function* pageUnits({ relPath, listPath, sceneKey, list, actors, actorById }) {
  const overrides = new Map();
  const nameOf = (id) => overrides.get(id) ?? actorById.get(id)?.name ?? `[N:${id}]`;
  let order = 0;
  let lastLine = null;
  let lastSpeaker = null;
  let currentBranch = null;

  for (let i = 0; i < list.length; i += 1) {
    const command = list[i] || {};
    const params = asArray(command.parameters);
    const src = { relPath, path: `${listPath}[${i}]`, index: i };

    switch (command.code) {
      case 101: {
        const faceName = textOf(params[0]);
        const faceIndex = Number(params[1] ?? 0);
        const speaker = speakerFromFace(actors, faceName, faceIndex);
        lastSpeaker = speaker;
        let j = i + 1;
        while (j < list.length && list[j]?.code === 401) {
          const text = cleanControlCodes(list[j].parameters?.[0], nameOf);
          if (text) {
            yield {
              type: 'line',
              sceneKey,
              order: order++,
              kind: speaker ? 'dialogue' : 'narration',
              speakerId: speaker ? `actor:${speaker.id}` : null,
              speakerName: speaker?.name ?? null,
              text,
              refs: {},
              src: { relPath, path: `${listPath}[${j}]`, index: j },
            };
            lastLine = text;
          }
          j += 1;
        }
        i = j - 1;
        break;
      }
      case 105: {
        let j = i + 1;
        while (j < list.length && list[j]?.code === 405) {
          const text = cleanControlCodes(list[j].parameters?.[0], nameOf);
          if (text) {
            yield {
              type: 'line',
              sceneKey,
              order: order++,
              kind: 'narration',
              speakerId: null,
              speakerName: null,
              text,
              refs: {},
              src: { relPath, path: `${listPath}[${j}]`, index: j },
            };
            lastLine = text;
          }
          j += 1;
        }
        i = j - 1;
        break;
      }
      case 405: {
        const text = cleanControlCodes(params[0], nameOf);
        if (text) {
          yield {
            type: 'line',
            sceneKey,
            order: order++,
            kind: 'narration',
            speakerId: null,
            speakerName: null,
            text,
            refs: {},
            src,
          };
          lastLine = text;
        }
        break;
      }
      case 401: {
        // 没有 101 头的孤立文本行（魔改/拆包不全）：仍按可见文本收，说话人沿用上一条。
        const text = cleanControlCodes(params[0], nameOf);
        if (text) {
          yield {
            type: 'line',
            sceneKey,
            order: order++,
            kind: lastSpeaker ? 'dialogue' : 'narration',
            speakerId: lastSpeaker ? `actor:${lastSpeaker.id}` : null,
            speakerName: lastSpeaker?.name ?? null,
            text,
            refs: {},
            src,
          };
          lastLine = text;
        }
        break;
      }
      case 102: {
        const { options } = collectChoice(list, i);
        yield {
          type: 'choice',
          sceneKey,
          order: order++,
          prompt: lastLine ?? '',
          options: options.map((option) => ({
            id: option.index,
            text: cleanControlCodes(option.text, nameOf),
            targetLabel: option.targetLabel,
          })),
          src,
        };
        lastLine = null;
        break;
      }
      case 402:
        currentBranch = Number(params[0] ?? 0);
        break;
      case 403:
      case 404:
        currentBranch = null;
        break;
      case 320: {
        const actorId = Number(params[0]);
        const name = textOf(params[1]);
        if (Number.isFinite(actorId) && name) overrides.set(actorId, name);
        break;
      }
      case 231: {
        const picture = textOf(params[1]);
        if (picture) {
          yield { type: 'asset', sceneKey, asset: { kind: 'cg', relPath: `img/pictures/${picture}`, note: 'Show Picture' }, src };
        }
        break;
      }
      case 241: {
        const name = textOf(params[0]);
        if (name) yield { type: 'asset', sceneKey, asset: { kind: 'bgm', relPath: `audio/bgm/${name}`, note: '' }, src };
        break;
      }
      case 250: {
        const name = textOf(params[0]);
        if (name) yield { type: 'asset', sceneKey, asset: { kind: 'se', relPath: `audio/se/${name}`, note: '' }, src };
        break;
      }
      case 118: {
        const label = textOf(params[0]);
        if (label) yield { type: 'label', sceneKey, label, src };
        break;
      }
      case 119: {
        const label = textOf(params[0]);
        if (label) yield { type: 'jump', sceneKey, label, src };
        break;
      }
      case 355:
      case 356:
      case 655:
        yield { type: 'skip', sceneKey, reason: command.code === 356 ? 'plugin-command' : 'script', src };
        break;
      case 111:
        yield { type: 'condition', sceneKey, expression: JSON.stringify(params), branch: currentBranch, src };
        break;
      default:
        break;
    }
  }
}

/**
 * RPG Maker MV/MZ 适配器。
 * 只读 data/*.json；不解密图片/音频，不执行脚本与插件命令。
 */
export const rpgmaker = {
  id: 'rpgmaker',
  label: 'RPG Maker MV / MZ',

  async detect(ctx) {
    const evidence = [];
    let dataDir = null;
    let score = 0;
    for (const dir of ['www/data', 'data']) {
      if (await ctx.exists(`${dir}/System.json`)) {
        dataDir = dataDir ?? dir;
        score = Math.max(score, 0.95);
        evidence.push(`${dir}/System.json`);
      } else if (await ctx.exists(`${dir}/Map001.json`)) {
        dataDir = dataDir ?? dir;
        score = Math.max(score, 0.72);
        evidence.push(`${dir}/Map001.json`);
      }
    }
    if (!dataDir) return null;

    let variant = 'unknown';
    if (await ctx.exists('js/rmmz_core.js')) variant = 'mz';
    else if (await ctx.exists('www/js/rpg_core.js') || (await ctx.exists('www/js/rpg_managers.js'))) variant = 'mv';
    else if (dataDir === 'www/data') variant = 'mv';
    else if (dataDir === 'data') variant = 'mz';
    if (variant !== 'unknown') evidence.push(variant === 'mz' ? 'js/rmmz_core.js' : 'www/js/rpg_core.js');

    let encrypted = false;
    let title = '';
    try {
      const { value } = await ctx.readJson(`${dataDir}/System.json`);
      encrypted = Boolean(value?.hasEncryptedImages || value?.hasEncryptedAudio);
      title = textOf(value?.gameTitle || value?.title);
    } catch {
      // System.json 损坏也允许继续，报告里会体现
    }

    return {
      engineId: 'rpgmaker',
      label: variant === 'mz' ? 'RPG Maker MZ' : 'RPG Maker MV',
      confidence: score,
      variant,
      dataDir,
      encrypted,
      title,
      evidence,
    };
  },

  async open(ctx, detection) {
    const dataDir = detection.dataDir;
    const entries = await ctx.list(dataDir);
    const jsonFiles = entries
      .filter((entry) => !entry.dir && entry.name.toLowerCase().endsWith('.json'))
      .map((entry) => entry.name)
      .sort();

    const system = await ctx.readJson(`${dataDir}/System.json`).then((r) => r.value).catch(() => null);
    const mapInfos = await ctx.readJson(`${dataDir}/MapInfos.json`).then((r) => r.value).catch(() => null);
    const actors = await ctx.readJson(`${dataDir}/Actors.json`).then((r) => r.value).catch(() => null);
    const actorList = asArray(actors).filter((actor) => actor && Number.isFinite(Number(actor.id)));
    const actorById = new Map(actorList.map((actor) => [Number(actor.id), actor]));

    const mapNameOf = (id) => {
      const fromInfos = asArray(mapInfos).find((info) => Number(info?.id) === Number(id))?.name;
      return textOf(fromInfos);
    };

    const containers = jsonFiles
      .filter((name) => TEXT_DATA_RE.test(name))
      .map((name) => ({
        rel: `${dataDir}/${name}`,
        kind: 'json',
        textBearing: !/^Tilesets\.json$/i.test(name),
        note: '',
      }));

    return {
      id: 'rpgmaker',
      meta() {
        return {
          title: textOf(system?.gameTitle || system?.title) || mapNameOf(1) || '未命名游戏',
          engine: detection.label,
          variant: detection.variant,
          encrypted: Boolean(system?.hasEncryptedImages || system?.hasEncryptedAudio),
          dataDir,
          actorCount: actorList.length,
        };
      },
      containers() {
        return containers;
      },
      fingerprintFiles() {
        return [`${dataDir}/System.json`, `${dataDir}/Actors.json`, ...jsonFiles.filter((name) => /^Map\d+\.json$/i.test(name)).slice(0, 5).map((name) => `${dataDir}/${name}`)];
      },

      async *extract(options = {}) {
        const shouldRead = typeof options.shouldRead === 'function' ? options.shouldRead : () => true;
        let sceneOrder = 0;
        let skipped = 0;

        // 1) 数据库 → 词条 / 角色
        for (const [file, kind] of DATABASES) {
          if (!jsonFiles.includes(file)) continue;
          const relPath = `${dataDir}/${file}`;
          if (!shouldRead(relPath)) continue;
          let rows;
          try {
            rows = asArray((await ctx.readJson(relPath)).value);
          } catch (error) {
            yield { type: 'error', relPath, message: error.message };
            continue;
          }
          for (let index = 0; index < rows.length; index += 1) {
            const row = rows[index];
            if (!row || typeof row !== 'object') continue;
            const name = textOf(row.name);
            if (!name) continue;
            yield {
              type: 'glossary',
              entry: {
                key: `${relPath}#${kind}:${row.id ?? index}`,
                kind,
                name,
                aliases: kind === 'actor' ? [textOf(row.nickname)].filter(Boolean) : [],
                description: textOf(row.description || row.profile || row.note),
                src: { relPath, path: `[${index}]`, index },
              },
            };
          }
        }

        // 2) 系统词条（UI 文本）
        if (system && typeof system.terms === 'object' && shouldRead(`${dataDir}/System.json`)) {
          const basic = asArray(system.terms.basic);
          for (let index = 0; index < basic.length; index += 1) {
            const value = textOf(basic[index]);
            if (!value) continue;
            yield {
              type: 'glossary',
              entry: {
                key: `${dataDir}/System.json#term:${index}`,
                kind: 'ui',
                name: value,
                aliases: [],
                description: '',
                src: { relPath: `${dataDir}/System.json`, path: `terms.basic[${index}]`, index },
              },
            };
          }
        }

        // 3) 地图事件
        const mapFiles = jsonFiles
          .filter((name) => /^Map\d+\.json$/i.test(name))
          .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));

        for (const file of mapFiles) {
          const relPath = `${dataDir}/${file}`;
          if (!shouldRead(relPath)) continue;
          let map;
          try {
            map = (await ctx.readJson(relPath)).value;
          } catch (error) {
            yield { type: 'error', relPath, message: error.message };
            continue;
          }
          const events = asArray(map?.events);
          for (const event of events) {
            if (!event) continue;
            const pages = asArray(event.pages);
            for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
              const page = pages[pageIndex] || {};
              const list = asArray(page.list);
              if (list.length === 0) continue;
              const sceneKey = `${file}#e${event.id}p${pageIndex}`;
              yield {
                type: 'scene',
                key: sceneKey,
                title: [textOf(map?.displayName) || mapNameOf(map?.id) || file, textOf(event.name) || `事件${event.id}`].filter(Boolean).join(' · '),
                container: file,
                order: sceneOrder++,
                conditions: page.conditions ?? null,
                src: { relPath, path: `events[${event.id}].pages[${pageIndex}]` },
              };
              yield* pageUnits({ relPath, listPath: `events[${event.id}].pages[${pageIndex}].list`, sceneKey, list, actors: actorList, actorById });
            }
          }
        }

        // 4) 公共事件
        if (jsonFiles.includes('CommonEvents.json') && shouldRead(`${dataDir}/CommonEvents.json`)) {
          const relPath = `${dataDir}/CommonEvents.json`;
          let rows;
          try {
            rows = asArray((await ctx.readJson(relPath)).value);
          } catch (error) {
            yield { type: 'error', relPath, message: error.message };
            rows = [];
          }
          for (const row of rows) {
            if (!row) continue;
            const list = asArray(row.list);
            if (list.length === 0) continue;
            const sceneKey = `CommonEvents#c${row.id}`;
            yield {
              type: 'scene',
              key: sceneKey,
              title: textOf(row.name) || `公共事件 ${row.id}`,
              container: 'CommonEvents.json',
              order: sceneOrder++,
              conditions: null,
              src: { relPath, path: `[${row.id}]` },
            };
            yield* pageUnits({ relPath, listPath: `[${row.id}].list`, sceneKey, list, actors: actorList, actorById });
          }
        }

        // 5) 战斗事件（Troops）
        if (jsonFiles.includes('Troops.json') && shouldRead(`${dataDir}/Troops.json`)) {
          const relPath = `${dataDir}/Troops.json`;
          let troops;
          try {
            troops = asArray((await ctx.readJson(relPath)).value);
          } catch (error) {
            yield { type: 'error', relPath, message: error.message };
            troops = [];
          }
          for (const troop of troops) {
            if (!troop) continue;
            const pages = asArray(troop.pages);
            for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
              const list = asArray(pages[pageIndex]?.list);
              if (list.length === 0) continue;
              const sceneKey = `Troops#t${troop.id}p${pageIndex}`;
              yield {
                type: 'scene',
                key: sceneKey,
                title: `战斗 · ${textOf(troop.name) || troop.id}`,
                container: 'Troops.json',
                order: sceneOrder++,
                conditions: pages[pageIndex]?.conditions ?? null,
                src: { relPath, path: `[${troop.id}].pages[${pageIndex}]` },
              };
              yield* pageUnits({ relPath, listPath: `[${troop.id}].pages[${pageIndex}].list`, sceneKey, list, actors: actorList, actorById });
            }
          }
        }

        yield { type: 'report', skipped, files: jsonFiles.length };
      },
    };
  },
};

export default rpgmaker;
