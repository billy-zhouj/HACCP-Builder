import { stepClass, receiptForRecipe } from '@/modules/screening/qKnowledge';
import type { StepOverride, StepOverrideMap } from '@/domain/hazard/stepSemantics';

type StepLike = { id: string; name: string };
type ProductLike = { processSteps: StepLike[]; ingredients: { name: string }[] };

export type OverrideBuilderDeps = {
  resolveByName?: (names: string[]) => Promise<Map<string, StepOverride>>;
};

// Server-side async bridge: resolves semantic understanding ONLY for steps that
// strict stepClass / recipe-receiving aliases do not already classify. Returns
// undefined when the local model is unavailable so callers can pass no overrides
// and retain the deterministic rule-based fallback.
export async function buildStepOverrides(
  products: ProductLike[],
  deps: OverrideBuilderDeps = {},
): Promise<StepOverrideMap | undefined> {
  const pending = new Map<string, string>(); // step.id -> raw name
  const uniqueNames = new Set<string>();
  for (const p of products) {
    const recipe = p.ingredients.map((m) => m.name);
    for (const s of p.processSteps) {
      if (receiptForRecipe(s.name, recipe) || stepClass(s.name)) continue;
      pending.set(s.id, s.name);
      uniqueNames.add(s.name);
    }
  }
  if (!pending.size) return undefined;

  const resolve = deps.resolveByName ?? (async (names: string[]) => {
    const mod = await import('@/modules/embedding/stepEmbeddingEngine');
    return mod.resolveStepOverridesByName(names);
  });
  try {
    const byName = await resolve([...uniqueNames]);
    const byStep = new Map<string, StepOverride>();
    for (const [stepId, raw] of pending) {
      const ov = byName.get(raw);
      if (ov) byStep.set(stepId, ov);
    }
    return byStep.size ? byStep : undefined;
  } catch (err) {
    console.warn('[semantic] 本地语义向量模型不可用，回退规则语义兜底：', (err as Error)?.message ?? err);
    return undefined;
  }
}
