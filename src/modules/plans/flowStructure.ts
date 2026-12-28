// Pure process-flow structure helpers: step ordering (1..N sequential),
// linear insertion with chain splicing, parallel branch creation with
// optional merge target, safe step deletion (predecessor contraction +
// orphan evidence cleanup) and direct-upstream link edits.
// Routes always satisfy qualitySchema / validLinks conventions: previous
// edges are normal (non-rework) edges and must remain acyclic; rework links
// never participate in normal-route traversal.

import { quality, type Quality, type Route, conditions } from '@/modules/screening/qualityContext';

export type StepLite = { id: string; name?: string; order: number };

type FactKey = (typeof conditions)[number];

function cleanFacts(raw: unknown): Route['facts'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<FactKey, boolean>> = {};
  for (const k of conditions) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length ? (out as Route['facts']) : undefined;
}

function uniqValid(ids: string[], allowed: Set<string>, excludeSelf?: string): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (!allowed.has(id) || id === excludeSelf || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

export function makeEmptyRoute(stepId: string): Route {
  return { step: stepId, inputs: [], previous: [], rework: [], line: '', equipment: '' };
}

// Normalizes any stored qualityContext into canonical route entries (one per
// existing step) plus non-route fields preserved from the original object.
export function normalizeFlow(
  rawQc: unknown,
  steps: StepLite[],
  ingredientIds: string[],
  extraHazardIds?: Set<string>,
): Quality {
  const base = quality(rawQc);
  const stepIds = new Set(steps.map((s) => s.id));
  const ingSet = new Set(ingredientIds);
  const byStep = new Map<string, Route>();

  for (const r of base.routes) {
    if (!stepIds.has(r.step) || byStep.has(r.step)) continue;
    const prev = uniqValid(r.previous, stepIds, r.step);
    const rework = uniqValid(r.rework, stepIds, r.step).filter((id) => !prev.includes(id));
    const norm: Route = {
      step: r.step,
      inputs: uniqValid(r.inputs, ingSet),
      previous: prev,
      rework,
      line: r.line ?? '',
      equipment: r.equipment ?? '',
    };
    const facts = cleanFacts(r.facts);
    if (facts) norm.facts = facts;
    byStep.set(r.step, norm);
  }

  const orderedSteps = [...steps].sort((a, b) => a.order - b.order);
  // If the product had NO route records at all, it was a pure linear flow:
  // materialize the linear chain in `previous` so switching to explicit graph
  // edges does not turn unlinked steps into fake parallel branch origins.
  if (base.routes.length === 0) {
    orderedSteps.forEach((s, i) => {
      byStep.set(s.id, { ...makeEmptyRoute(s.id), previous: i === 0 ? [] : [orderedSteps[i - 1].id] });
    });
  }
  const routes: Route[] = orderedSteps.map((s) => byStep.get(s.id) ?? makeEmptyRoute(s.id));
  const finalEvidence = base.evidence;

  return {
    routes,
    evidence: finalEvidence,
    ...(base.scope ? { scope: base.scope } : {}),
    ...(base.use !== undefined ? { use: base.use } : {}),
  };
}

function reachability(prevMap: Map<string, string[]>, start: string, forward: boolean): Set<string> {
  const seen = new Set<string>();
  const stack = [start];
  const nextMap = new Map<string, string[]>();
  if (forward) {
    for (const [s, prevs] of prevMap) {
      for (const p of prevs) nextMap.set(p, [...(nextMap.get(p) ?? []), s]);
    }
  }
  while (stack.length) {
    const cur = stack.pop()!;
    const next = forward ? nextMap.get(cur) ?? [] : prevMap.get(cur) ?? [];
    for (const n of next) {
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen;
}

// Throws a readable Error if any cycle or self-loop exists in `previous` edges.
export function assertAcyclic(steps: StepLite[], routes: Route[]): void {
  const stepIds = new Set(steps.map((s) => s.id));
  const prevMap = new Map<string, string[]>();
  for (const r of routes) {
    prevMap.set(r.step, r.previous.filter((p) => stepIds.has(p) && p !== r.step));
  }
  for (const s of steps) {
    const anc = reachability(prevMap, s.id, false);
    if (anc.has(s.id)) {
      const nm = s.name ? `「${s.name}」` : '';
      throw new Error(`工序${nm}的直接上游包含其下游工序，会形成循环路线`);
    }
  }
}

export function reindexedOrders(orderedIds: string[]): Map<string, number> {
  return new Map(orderedIds.map((id, i) => [id, i + 1]));
}

function spliceDisplayOrder(existingSorted: StepLite[], newId: string, placeAfterId: string | null): string[] {
  const ids = existingSorted.map((s) => s.id);
  if (placeAfterId === null) return [newId, ...ids];
  const idx = ids.indexOf(placeAfterId);
  if (idx === -1) return [...ids, newId];
  return [...ids.slice(0, idx + 1), newId, ...ids.slice(idx + 1)];
}

export type InsertFlowOptions = {
  mode?: 'append' | 'linear' | 'branch';
  // linear/append: insert right after this step (null = very top, undefined = append at end)
  afterStepId?: string | null;
  // explicit predecessors override default chain linking (empty array = branch root)
  previousIds?: string[];
  // optional raw materials entering at this step (route.inputs)
  inputs?: string[];
  // branch options
  branchFromStepId?: string | null; // null/omitted -> independent parallel branch start
  mergeIntoStepId?: string | null;  // add new step into this step's previous (merge node)
  placeBeforeStepId?: string | null; // display-position override: place immediately before this step
};

export type FlowMutationResult = {
  orderedIds: string[];
  quality: Quality;
};

// Compute the resulting structure AFTER a new step with id newStepId has been
// inserted into the database. Pure: caller runs DB writes in a transaction.
export function computeInsertFlow(
  rawQc: unknown,
  existingSteps: StepLite[],
  ingredientIds: string[],
  newStepId: string,
  opts: InsertFlowOptions,
): FlowMutationResult {
  const sorted = [...existingSteps].sort((a, b) => a.order - b.order);
  const baseQ = normalizeFlow(rawQc, existingSteps, ingredientIds);

  let placeAfterId: string | null;
  const allIds = sorted.map((s) => s.id);
  const validStepIds = new Set([...allIds, newStepId]);
  const ingSet = new Set(ingredientIds);

  const isBranch = opts.mode === 'branch' || opts.branchFromStepId !== undefined || (opts.mergeIntoStepId !== undefined && opts.mergeIntoStepId !== null) || (opts.previousIds !== undefined && opts.previousIds.length === 0);

  if (opts.placeBeforeStepId && allIds.includes(opts.placeBeforeStepId)) {
    const i = allIds.indexOf(opts.placeBeforeStepId);
    placeAfterId = i === 0 ? null : allIds[i - 1];
  } else if (opts.afterStepId !== undefined) {
    placeAfterId = opts.afterStepId && allIds.includes(opts.afterStepId) ? opts.afterStepId : opts.afterStepId === null ? null : allIds[allIds.length - 1] ?? null;
  } else if (opts.mergeIntoStepId && allIds.includes(opts.mergeIntoStepId)) {
    // Default branch display position: just before the merge node if possible.
    const i = allIds.indexOf(opts.mergeIntoStepId);
    placeAfterId = i === 0 ? null : allIds[i - 1];
  } else if (isBranch && opts.branchFromStepId && allIds.includes(opts.branchFromStepId)) {
    placeAfterId = opts.branchFromStepId;
  } else {
    placeAfterId = allIds[allIds.length - 1] ?? null;
  }

  const orderedIds = spliceDisplayOrder(sorted, newStepId, placeAfterId);
  const q: Quality = { ...baseQ, routes: baseQ.routes.map((r) => ({ ...r })) };
  const routeMap = new Map(q.routes.map((r) => [r.step, { ...r }]));

  let prevForNew: string[];
  if (opts.previousIds) {
    prevForNew = uniqValid(opts.previousIds, validStepIds, newStepId);
  } else if (isBranch) {
    prevForNew = opts.branchFromStepId && validStepIds.has(opts.branchFromStepId) && opts.branchFromStepId !== newStepId
      ? [opts.branchFromStepId]
      : [];
  } else {
    prevForNew = placeAfterId ? [placeAfterId] : [];
  }

  const newRoute = makeEmptyRoute(newStepId);
  newRoute.previous = prevForNew;
  if (opts.inputs) newRoute.inputs = uniqValid(opts.inputs, ingSet);
  routeMap.set(newStepId, newRoute);

  // Linear chain splicing: for non-branch inserts, replace `placeAfterId` with
  // newStepId ONLY in steps that are positioned after the inserted position and
  // directly referenced placeAfterId. Existing parallel branches keep their
  // other upstream edges untouched.
  if (!isBranch) {
    const idxNew = orderedIds.indexOf(newStepId);
    for (let pos = idxNew + 1; pos < orderedIds.length; pos++) {
      const sid = orderedIds[pos];
      const r = routeMap.get(sid)!;
      if (placeAfterId && r.previous.includes(placeAfterId)) {
        r.previous = uniqValid(r.previous.map((p) => (p === placeAfterId ? newStepId : p)), validStepIds, sid);
      } else if (!placeAfterId && r.previous.length === 0) {
        // Inserted at the very top of a linear flow: former root steps now follow it.
        r.previous = [newStepId];
      }
    }
  }

  // Branch merge link: attach new step into target merge node's predecessors
  // without removing any existing upstream edges.
  if (opts.mergeIntoStepId && opts.mergeIntoStepId !== newStepId && validStepIds.has(opts.mergeIntoStepId)) {
    const target = routeMap.get(opts.mergeIntoStepId)!;
    if (!target.previous.includes(newStepId)) target.previous = [...target.previous, newStepId];
  }

  q.routes = orderedIds.map((id) => routeMap.get(id) ?? makeEmptyRoute(id));
  assertAcyclic(orderedIds.map((id) => ({ id, order: 0 })), q.routes);
  return { orderedIds, quality: q };
}

export function computeDeleteFlow(
  rawQc: unknown,
  existingSteps: StepLite[],
  ingredientIds: string[],
  deletedStepId: string,
  deletedHazardIds: string[],
): FlowMutationResult {
  const sorted = [...existingSteps].filter((s) => s.id !== deletedStepId).sort((a, b) => a.order - b.order);
  const remainingIds = sorted.map((s) => s.id);
  const remainingSet = new Set(remainingIds);
  const prevAll = normalizeFlow(rawQc, existingSteps, ingredientIds);

  // Find deleted step's predecessors for contraction.
  const oldRouteMap = new Map(prevAll.routes.map((r) => [r.step, r]));
  const deletedPreds = (oldRouteMap.get(deletedStepId)?.previous ?? []).filter((p) => remainingSet.has(p));

  // Collect remaining hazard IDs from raw quality evidence retention: caller
  // supplies deletedHazardIds; evidence for deleted hazards must be pruned.
  const delHazSet = new Set(deletedHazardIds);
  const keptEvidence = prevAll.evidence.filter((e) => !delHazSet.has(e.hazard));

  const q: Quality = {
    ...prevAll,
    evidence: keptEvidence,
    routes: sorted.map((s) => {
      const old = oldRouteMap.get(s.id) ?? makeEmptyRoute(s.id);
      // Contract chain: A -> deleted -> B becomes A -> B (and for merge nodes,
      // expand deleted's predecessors in place of `deleted`, deduplicated).
      const nextPrev: string[] = [];
      for (const p of old.previous) {
        if (p === deletedStepId) {
          for (const dp of deletedPreds) if (!nextPrev.includes(dp)) nextPrev.push(dp);
        } else if (remainingSet.has(p) && p !== s.id && !nextPrev.includes(p)) {
          nextPrev.push(p);
        }
      }
      return {
        ...old,
        previous: nextPrev,
        rework: old.rework.filter((r) => remainingSet.has(r) && r !== s.id && !nextPrev.includes(r)),
      };
    }),
  };

  assertAcyclic(sorted, q.routes);
  return { orderedIds: remainingIds, quality: q };
}

export type MoveSpec = { direction: 'up' | 'down' } | { moveAfterStepId: string | null } | { targetOrder: number };

export function computeMoveOrder(existingSteps: StepLite[], stepId: string, spec: MoveSpec): string[] {
  const sorted = [...existingSteps].sort((a, b) => a.order - b.order);
  const ids = sorted.map((s) => s.id);
  const from = ids.indexOf(stepId);
  if (from === -1) return ids;

  const next = [...ids];
  next.splice(from, 1);
  if ('direction' in spec) {
    const to = spec.direction === 'up' ? Math.max(0, from - 1) : Math.min(ids.length - 1, from + 1);
    next.splice(to, 0, stepId);
  } else if ('moveAfterStepId' in spec) {
    if (spec.moveAfterStepId === null || spec.moveAfterStepId === stepId) {
      // null means move to very top (unless moving to after itself -> keep near front safely)
      const insertIdx = spec.moveAfterStepId === null ? 0 : Math.min(1, next.length);
      next.splice(insertIdx, 0, stepId);
    } else {
      const targetIdx = next.indexOf(spec.moveAfterStepId);
      const insertIdx = targetIdx === -1 ? next.length : targetIdx + 1;
      next.splice(insertIdx, 0, stepId);
    }
  } else {
    const target = Math.max(1, Math.min(ids.length, Math.round(spec.targetOrder)));
    next.splice(target - 1, 0, stepId);
  }
  return next;
}

export function computeMoveFlow(
  rawQc: unknown,
  existingSteps: StepLite[],
  ingredientIds: string[],
  stepId: string,
  spec: MoveSpec,
): FlowMutationResult {
  const sorted = [...existingSteps].sort((a, b) => a.order - b.order);
  const norm = normalizeFlow(rawQc, existingSteps, ingredientIds);
  const curRoute = norm.routes.find((r) => r.step === stepId);
  const prevCount = curRoute?.previous.length ?? 0;

  const orderedIds = computeMoveOrder(existingSteps, stepId, spec);
  // In pure linear flows (single root, every step has 0 or 1 predecessor),
  // moving a step re-splices the chain. In branched graphs (multiple roots or
  // merge/split nodes), display reorder must never break branch/merge edges.
  const rootCount = norm.routes.filter((r) => r.previous.length === 0).length;
  const isPureLinear = norm.routes.every((r) => r.previous.length <= 1) && rootCount <= 1;
  if (prevCount > 1 || !isPureLinear) {
    return { orderedIds, quality: { ...norm, routes: orderedIds.map((id) => norm.routes.find((r) => r.step === id)!) } };
  }

  const contracted = computeDeleteFlow(rawQc, existingSteps, ingredientIds, stepId, []);
  const posNew = orderedIds.indexOf(stepId);
  const placeAfterId = posNew === 0 ? null : orderedIds[posNew - 1];

  // Build routes from contracted + moved step spliced at its new position.
  const routeMap = new Map(contracted.quality.routes.map((r) => [r.step, { ...r }]));
  const movedRoute = { ...(curRoute ?? makeEmptyRoute(stepId)), previous: placeAfterId ? [placeAfterId] : [] };
  routeMap.set(stepId, movedRoute);

  const idxNew = orderedIds.indexOf(stepId);
  for (let pos = idxNew + 1; pos < orderedIds.length; pos++) {
    const sid = orderedIds[pos];
    const r = routeMap.get(sid);
    if (!r) continue;
    if (placeAfterId && r.previous.includes(placeAfterId)) {
      r.previous = uniqValid(r.previous.map((p) => (p === placeAfterId ? stepId : p)), new Set(orderedIds), sid);
    } else if (!placeAfterId && r.previous.length === 0) {
      r.previous = [stepId];
    }
  }

  const quality: Quality = {
    ...contracted.quality,
    routes: orderedIds.map((id) => routeMap.get(id) ?? makeEmptyRoute(id)),
  };
  assertAcyclic(orderedIds.map((id, i) => ({ id, order: i + 1 })), quality.routes);
  return { orderedIds, quality };
}

export function computeRelink(
  rawQc: unknown,
  existingSteps: StepLite[],
  ingredientIds: string[],
  stepId: string,
  patch: { previousIds?: string[]; inputs?: string[]; reworkIds?: string[] },
): Quality {
  const baseQ = normalizeFlow(rawQc, existingSteps, ingredientIds);
  const stepSet = new Set(existingSteps.map((s) => s.id));
  const ingSet = new Set(ingredientIds);
  const q: Quality = {
    ...baseQ,
    routes: baseQ.routes.map((r) => {
      if (r.step !== stepId) return r;
      const previous = patch.previousIds ? uniqValid(patch.previousIds, stepSet, stepId) : r.previous;
      const rework = patch.reworkIds
        ? uniqValid(patch.reworkIds, stepSet, stepId).filter((id) => !previous.includes(id))
        : r.rework.filter((id) => !previous.includes(id));
      return {
        ...r,
        previous,
        rework,
        ...(patch.inputs ? { inputs: uniqValid(patch.inputs, ingSet) } : {}),
      };
    }),
  };
  assertAcyclic(existingSteps, q.routes);
  return q;
}
