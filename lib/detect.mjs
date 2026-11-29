import { ADAPTERS } from './adapters/registry.mjs';

/**
 * 多候选引擎探测：每个 adapter 自报置信度与证据，核心只排序与筛选。
 * 低置信不自动导入（方案 §9.1）。
 */
export async function detectEngines(ctx, { adapters = ADAPTERS } = {}) {
  const results = [];
  for (const adapter of adapters) {
    try {
      const found = await adapter.detect(ctx);
      if (found) {
        results.push({
          adapterId: adapter.id,
          engineId: found.engineId ?? adapter.id,
          label: found.label ?? adapter.label,
          confidence: Number(found.confidence) || 0,
          ...found,
        });
      }
    } catch (error) {
      results.push({
        adapterId: adapter.id,
        engineId: adapter.id,
        label: adapter.label,
        confidence: 0,
        error: String(error?.message ?? error),
      });
    }
  }
  results.sort((a, b) => b.confidence - a.confidence);
  return results;
}

export function pickEngine(results, { minConfidence = 0.5 } = {}) {
  const top = results.find((result) => !result.error && result.confidence >= minConfidence);
  return top ?? null;
}
