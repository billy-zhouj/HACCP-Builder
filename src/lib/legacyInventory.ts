import { createHash } from "node:crypto";

// Server only. Never infer answers from cached classifications or billing state.
const current = [
  "ccpQ1CanBeControlledByPrp",
  "ccpQ2HasSpecificControlMeasures",
  "ccpQ3WillLaterStepPreventOrEliminate",
  "ccpQ4CanStepPreventOrEliminate",
] as const;
const legacy = [
  "ccpQ1DoControlMeasuresExist",
  "ccpQ2IsStepSpecificallyToControl",
  "ccpQ3CouldContaminationExceedLimit",
  "ccpQ4WillLaterStepEliminate",
] as const;
type Hazard = { id: string } & Partial<Record<(typeof current | typeof legacy)[number], boolean | null>>;
type Plan = {
  id: string;
  userId: string;
  products: { id: string; processSteps: { id: string; hazards: Hazard[] }[] }[];
};
// Scope at the root before reading any children. Use one snapshot, project only IDs and answers.
// When planIds is supplied, the caller has already resolved accessible plans
// through organization/site membership; the default keeps the legacy owner scope.
export function inventoryQuery(userId: string, planIds?: readonly string[]) {
  if (!userId.trim()) throw Error("缺少当前用户");
  const answers = Object.fromEntries([...current, ...legacy].map((key) => [key, true])) as Record<
    (typeof current)[number] | (typeof legacy)[number],
    true
  >;
  const hazards = { select: { id: true, ...answers } };
  const processSteps = { select: { id: true, hazards } };
  const products = { select: { id: true, processSteps } };
  return {
    relationLoadStrategy: "join",
    where: planIds ? { id: { in: [...planIds] } } : { userId },
    select: { id: true, userId: true, products },
  } as const;
}

const sorted = <T extends { id: string }>(list: readonly T[]) =>
  [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
export function inventory(
  userId: string,
  plans: readonly Plan[],
  accessiblePlanIds?: ReadonlySet<string>,
) {
  if (
    !userId.trim() ||
    plans.some((p) => p.userId !== userId && !accessiblePlanIds?.has(p.id))
  )
    throw Error("计划不属于当前用户");
  const counts = { 仅新: 0, 仅旧: 0, 并存: 0, 均无: 0 };
  const totals = { plans: plans.length, products: 0, steps: 0, hazards: 0, modern: 0, legacy: 0 };
  const hash = createHash("sha256");
  const append = (item: unknown) => hash.update(JSON.stringify(item) + "\n");
  append(["inventory-v1", userId, current, legacy]);
  const rows = sorted(plans).flatMap((p) => {
    append(["plan", p.id]);
    totals.products += p.products.length;
    return sorted(p.products).flatMap((product) => {
      append(["product", p.id, product.id]);
      totals.steps += product.processSteps.length;
      return sorted(product.processSteps).flatMap((step) => {
        append(["step", product.id, step.id]);
        totals.hazards += step.hazards.length;
        return sorted(step.hazards).map((h) => {
          const modern = current.map((k) => h[k] ?? null),
            old = legacy.map((k) => h[k] ?? null);
          const a = modern.filter((v) => v !== null).length,
            b = old.filter((v) => v !== null).length;
          totals.modern += a;
          totals.legacy += b;
          const branch = a ? (b ? "并存" : "仅新") : b ? "仅旧" : "均无";
          counts[branch]++;
          const row = { plan: p.id, product: product.id, step: step.id, hazard: h.id, modern, old, branch };
          append(row);
          return row;
        });
      });
    });
  });
  return { plans: plans.length, counts, rows, totals, sha256: hash.digest("hex") };
}
