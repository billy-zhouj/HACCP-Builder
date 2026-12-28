// Pure graph snapshot replay & diff functions (database-bound Study persistence retired in 2B/B0).
import { z } from "zod";
import { StudySetupError } from "@/lib/studySetup";
import { snapshotDigest, snapshotIntegrity } from "@/lib/snapshotDigest";
import { projectGraph as legacyGraph } from "@/lib/studyGraphV3";
import { evidence, replayV4, replayUnverified, projectGraph, proposition, reading } from "@/lib/studyGraphModel";

export function replayGraph(snapshot: { payload: unknown; sha256: string } | null, study: string, id: string) {
  if (!snapshot || snapshotIntegrity(snapshot) !== "VERIFIED") throw new StudySetupError(409, "GRAPH_UNVERIFIED", "快照不可验证");
  const p = z.object({
    studyId: z.literal(study), revisionId: z.literal(id), schemaVersion: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    scopes: z.array(z.object({ productId: z.string().nullish(), productGroupId: z.string().nullish(), productionLineId: z.string().nullish(), note: z.string().nullish() })).default([]),
    files: z.array(z.object({ fileVersionId: z.string(), role: z.string().nullish() })).default([]),
    facts: evidence.array(), graph: z.object({ events: z.array(z.unknown()) }).passthrough(),
  }).safeParse(snapshot.payload);
  if (!p.success) throw new StudySetupError(409, "GRAPH_UNAVAILABLE", "快照不含可回放的本修订关系图");
  const project = p.data.schemaVersion === 3 ? legacyGraph : p.data.schemaVersion === 4 ? replayV4 : p.data.schemaVersion === 5 ? projectGraph : replayUnverified;
  const graph = p.data.schemaVersion === 5 ? projectGraph(p.data.graph.events, p.data.facts, true, false) : project(p.data.graph.events, p.data.facts, true);
  if (snapshotDigest(graph) !== snapshotDigest(p.data.graph)) throw new StudySetupError(409, "GRAPH_INCONSISTENT", "快照事件与关系图不一致");
  return { graph, facts: p.data.facts.filter((f) => f.status === "CONFIRMED"), allFacts: p.data.facts, scopes: p.data.scopes, files: p.data.files };
}

type Replay = ReturnType<typeof replayGraph>;
type View = Pick<Replay, "facts" | "graph"> & Partial<Replay>;

function entries({ graph, facts, allFacts = facts, scopes = [], files = [] }: View) {
  const rows = new Map<string, string>();
  const lookup = new Map(facts.map((f) => [f.id, f]));
  const layers = new Map<string, string[]>();
  function add(key: string[], value: unknown) {
    const k = JSON.stringify(key), values = layers.get(k) ?? [];
    values.push(JSON.stringify(value)); layers.set(k, values);
  }
  for (const s of scopes) add(["SCOPE"], [s.productId, s.productGroupId, s.productionLineId, s.note]);
  for (const f of files) add(["FILE"], [f.fileVersionId, f.role]);
  const anchors = new Map<string, string>();
  const identify = (id: string) => { const f = lookup.get(id); return f ? [proposition(f), reading(f)] : null; };
  const unbound = new Set(graph.unbound);
  for (const f of allFacts) {
    const k = proposition(f);
    add(["FACT", k], [reading(f), f.status, unbound.has(f.id)]);
    for (const s of f.sources) {
      const ref = JSON.stringify([s.fileVersionId, s.at, s.raw]);
      anchors.set(s.anchorId, ref); add(["EVIDENCE", k], [reading(f), ref]);
    }
    for (const r of f.reviews ?? []) add(["DECISION", k], [reading(f), r.decision, r.reason, r.reviewerId, r.value]);
  }
  for (const e of graph.events) {
    const c = e.command;
    if (c.action === "RESOLVE") add(["DECISION", "RESOLVE"], [c.factIds.map(identify).sort(), c.selectedId && identify(c.selectedId), "excluded" in c ? c.excluded?.map((x) => [identify(x.id), x.reason]) : null, e.actor, e.reason]);
    if ("from" in c) add(["DECISION", c.type, c.from, c.to], [c.action, "decision" in c ? c.decision : null, e.actor, e.reason, "proof" in c ? c.proof?.map((id) => anchors.get(id)).sort() : null, "sharing" in c ? c.sharing : null, "direction" in c ? c.direction : null]);
  }
  for (const [k, v] of layers) rows.set(k, JSON.stringify(v.sort()));
  for (const n of graph.nodes) {
    const fields = n.activeFactIds.map((id) => {
      const f = lookup.get(id)!;
      return JSON.stringify([proposition(f), reading(f)]);
    }).sort();
    rows.set(JSON.stringify(["OBJECT", n.key]), JSON.stringify([n.kind, n.label, fields]));
  }
  for (const l of graph.relations) rows.set(JSON.stringify([l.type, l.from, l.to]), l.status);
  return rows;
}

export function graphDiff(before: View, after: View) {
  const a = entries(before), b = entries(after);
  return [...new Set([...a.keys(), ...b.keys()])].sort().filter((k) => a.get(k) !== b.get(k)).map((k) => ({
    key: JSON.parse(k), change: !a.has(k) ? "ADDED" : !b.has(k) ? "REMOVED" : "CHANGED", before: a.get(k), after: b.get(k),
  }));
}
