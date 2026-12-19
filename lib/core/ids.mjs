import { randomUUID } from 'node:crypto';
import { digestOf } from './hash.mjs';

/**
 * ID 规则（见方案 §10）：
 * - 结构地址决定 ID，文本内容不参与；文本改了 ID 不变，摘录标 textChanged。
 * - 因此游戏更新/重导入时，位置不变的台词仍然可回查。
 */
export function makeId(prefix, ...parts) {
  return `${prefix}_${digestOf(...parts).slice(0, 10)}`;
}

export function gameIdOf(engineId, fingerprintDigest, salt = '') {
  return makeId('g', engineId, fingerprintDigest, salt);
}

export function sceneIdOf(gameId, relPath, address) {
  return makeId('s', gameId, relPath, address);
}

export function lineIdOf(gameId, relPath, address, kind) {
  return makeId('l', gameId, relPath, address, kind);
}

export function choiceIdOf(gameId, relPath, address) {
  return makeId('c', gameId, relPath, address);
}

export function glossaryIdOf(gameId, relPath, address) {
  return makeId('t', gameId, relPath, address);
}

export function characterIdOf(gameId, name) {
  return makeId('p', gameId, name);
}

export function pickIdOf(gameId, kind, refId) {
  return makeId('k', gameId, kind, refId);
}

export function jobIdOf(seed) {
  return makeId('j', seed, randomUUID());
}

/** 文件名安全的分片键。 */
export function shardKey(relPath) {
  return digestOf(relPath).slice(0, 12);
}
