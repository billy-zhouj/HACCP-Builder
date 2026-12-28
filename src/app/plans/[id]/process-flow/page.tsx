"use client";

import { useEffect, useMemo, useState } from "react";
import ProductSelector from "@/components/ProductSelector";
import GuidancePanel from "@/components/GuidancePanel";
import { COMMON_STEP_NAMES } from "@/domain/hazard/hazardLibrary";
import { quality } from "@/modules/screening/qualityContext";

interface Step {
  id: string;
  order: number;
  name: string;
  description: string | null;
  hazards?: { id: string }[];
}

interface Ingredient {
  id: string;
  name: string;
}

interface ProductData {
  id: string;
  updatedAt: string;
  name: string;
  qualityContext?: unknown;
  ingredients?: Ingredient[];
  processSteps: Step[];
  flowConfirmedBy: string | null;
  flowConfirmedAt: string | null;
  flowConfirmationNotes: string | null;
}

const inputCls = "rounded-md border border-slate-300 px-2.5 py-1.5 text-sm";

export default function ProcessFlowPage({ params }: { params: { id: string } }) {
  const [products, setProducts] = useState<ProductData[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmedBy, setConfirmedBy] = useState("");
  const [confirmNotes, setConfirmNotes] = useState("");

  // Add panel state
  const [addMode, setAddMode] = useState<"linear" | "branch">("linear");
  const [addName, setAddName] = useState("");
  const [addAfterId, setAddAfterId] = useState<string>("__END__"); // __END__ = append, __TOP__ = top, else step id
  const [branchFromId, setBranchFromId] = useState<string>("__ROOT__"); // __ROOT__ = independent branch root, else step id
  const [branchMergeId, setBranchMergeId] = useState<string>(""); // '' = no merge yet, else step id
  const [addInputs, setAddInputs] = useState<string[]>([]);
  const [seedHazards, setSeedHazards] = useState(false);

  // Inline "insert after this step" state
  const [inlineAfterId, setInlineAfterId] = useState<string | null>(null);
  const [inlineName, setInlineName] = useState("");
  const [inlineMergeId, setInlineMergeId] = useState(""); // optional branch merge target
  const [inlineInputs, setInlineInputs] = useState<string[]>([]);

  async function load(keepActive = true) {
    const plan = await fetch(`/api/plans/${params.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!plan) {
      setSaveError("未能加载计划数据，请刷新重试。");
      setLoading(false);
      return;
    }
    setProducts(plan.products ?? []);
    if (!keepActive || !activeId) setActiveId(plan.products?.[0]?.id ?? null);
    setLoading(false);
  }

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const active = products.find((p) => p.id === activeId) ?? null;
  const sortedSteps = useMemo(
    () => (active ? [...active.processSteps].sort((a, b) => a.order - b.order) : []),
    [active],
  );
  const ingredients = active?.ingredients ?? [];

  // Effective upstream map for display (explicit previous edges when graph set, else linear chain).
  const { prevMap, nextMap, graphExplicit } = useMemo(() => {
    const q = quality(active?.qualityContext);
    const explicit = q.routes.some((r) => r.previous.length > 0 || r.rework.length > 0);
    const byStep = new Map(q.routes.map((r) => [r.step, r]));
    const pm = new Map<string, string[]>();
    sortedSteps.forEach((s, i) => {
      const r = byStep.get(s.id);
      if (explicit && r) pm.set(s.id, r.previous.filter((id) => id !== s.id));
      else pm.set(s.id, i === 0 ? [] : [sortedSteps[i - 1].id]);
    });
    const nm = new Map<string, string[]>();
    for (const [id, prevs] of pm) {
      for (const p of prevs) nm.set(p, [...(nm.get(p) ?? []), id]);
    }
    return { prevMap: pm, nextMap: nm, graphExplicit: explicit };
  }, [active?.qualityContext, sortedSteps]);

  // Topological layers for the branch/merge overview (longest-path depth).
  const layers = useMemo(() => {
    const depth = new Map<string, number>();
    for (let pass = 0; pass < sortedSteps.length + 2; pass++) {
      for (const s of sortedSteps) {
        const prevs = (prevMap.get(s.id) ?? []).filter((p) => p !== s.id);
        const d = prevs.length === 0 ? 0 : 1 + Math.max(...prevs.map((p) => depth.get(p) ?? 0));
        if (depth.get(s.id) !== d) depth.set(s.id, d);
      }
    }
    const maxD = sortedSteps.length ? Math.max(...sortedSteps.map((s) => depth.get(s.id) ?? 0)) : -1;
    const out: Step[][] = Array.from({ length: maxD + 1 }, () => []);
    for (const s of sortedSteps) out[depth.get(s.id) ?? 0].push(s);
    return out;
  }, [sortedSteps, prevMap]);

  function nameOf(id: string) {
    return sortedSteps.find((s) => s.id === id)?.name ?? "未知工序";
  }

  async function callApi(url: string, method: string, payload?: unknown, okMsg?: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setSaveError("");
    setNotice("");
    try {
      const res = await fetch(url, {
        method,
        headers: payload !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(data.error || "操作未成功，请刷新核对当前流程。");
        await load();
        return false;
      }
      await load();
      if (okMsg) setNotice(okMsg);
      return true;
    } catch {
      setSaveError("网络请求失败，请检查连接后重试。");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const stepsUrl = active ? `/api/plans/${params.id}/products/${active.id}/process-steps` : "";
  const stepUrl = (id: string) => `${stepsUrl}/${id}`;

  async function addStepFromPanel() {
    if (!active || !addName.trim()) {
      setSaveError("请先输入要添加的工序名称。");
      return;
    }
    const payload: Record<string, unknown> = {
      name: addName.trim(),
      seedHazards,
      inputs: addInputs,
    };
    if (addMode === "linear") {
      payload.mode = "linear";
      payload.afterStepId = addAfterId === "__END__" ? sortedSteps[sortedSteps.length - 1]?.id ?? null : addAfterId === "__TOP__" ? null : addAfterId;
    } else {
      payload.mode = "branch";
      payload.branchFromStepId = branchFromId === "__ROOT__" ? null : branchFromId;
      payload.mergeIntoStepId = branchMergeId || null;
    }
    const ok = await callApi(
      stepsUrl,
      "POST",
      payload,
      addMode === "branch"
        ? `已添加分支工序「${addName.trim()}」${branchMergeId ? "并接入汇合点" : ""}。流程已重置为待现场确认。`
        : `已在指定位置插入工序「${addName.trim()}」并完成编号与路线衔接。`,
    );
    if (ok) {
      setAddName("");
      setAddInputs([]);
    }
  }

  async function addQuickChip(name: string) {
    if (!active) return;
    // Quick chip inserts according to current position selection (defaults to append end).
    const payload: Record<string, unknown> = {
      name,
      mode: "linear",
      afterStepId: addAfterId === "__END__" ? sortedSteps[sortedSteps.length - 1]?.id ?? null : addAfterId === "__TOP__" ? null : addAfterId,
      inputs: [],
      seedHazards,
    };
    await callApi(stepsUrl, "POST", payload, `已在指定位置添加「${name}」。`);
  }

  async function submitInlineInsert(anchorId: string) {
    if (!inlineName.trim()) {
      setSaveError("请输入插入工序的名称。");
      return;
    }
    const payload: Record<string, unknown> = {
      name: inlineName.trim(),
      mode: inlineMergeId ? "branch" : "linear",
      afterStepId: anchorId,
      placeBeforeStepId: inlineMergeId || undefined,
      previousIds: inlineMergeId ? [anchorId] : undefined,
      mergeIntoStepId: inlineMergeId || null,
      inputs: inlineInputs,
      seedHazards,
    };
    const ok = await callApi(stepsUrl, "POST", payload, `已在「${nameOf(anchorId)}」之后插入「${inlineName.trim()}」。`);
    if (ok) {
      setInlineAfterId(null);
      setInlineName("");
      setInlineMergeId("");
      setInlineInputs([]);
    }
  }

  async function updateStep(stepId: string, patch: Record<string, unknown>) {
    await callApi(stepUrl(stepId), "PATCH", patch);
  }

  async function toggleLink(stepId: string, kind: "previousIds" | "inputs", targetId: string) {
    if (!active) return;
    if (kind === "previousIds") {
      const cur = prevMap.get(stepId) ?? [];
      const next = cur.includes(targetId) ? cur.filter((x) => x !== targetId) : [...cur, targetId];
      await callApi(stepUrl(stepId), "PATCH", { previousIds: next }, "直接上游已更新（改动后请重新现场确认）。");
    } else {
      const cur = new Set(currentInputsFor(stepId));
      if (cur.has(targetId)) cur.delete(targetId);
      else cur.add(targetId);
      await callApi(stepUrl(stepId), "PATCH", { inputs: [...cur] }, "本步投料/接收原料绑定已更新。");
    }
  }

  function currentInputsFor(stepId: string): string[] {
    const q = quality(active?.qualityContext);
    const r = q.routes.find((x) => x.step === stepId);
    return r ? r.inputs : [];
  }

  async function removeStep(s: Step) {
    const hz = s.hazards?.length ?? 0;
    const extra = hz > 0 ? `该工序下已记录的 ${hz} 条危害也会一并删除。` : "";
    if (!window.confirm(`确认删除工序「${s.name}」？${extra}删除后会自动重连其上下游并重新连续编号。`)) return;
    await callApi(stepUrl(s.id), "DELETE", undefined, `已删除「${s.name}」，上下游已自动重连。`);
  }

  async function confirmFlow() {
    if (!active || !confirmedBy.trim()) {
      setSaveError("现场确认请填写确认人姓名。");
      return;
    }
    await callApi(
      `/api/plans/${params.id}/products/${active.id}/confirm-flow`,
      "POST",
      { confirmedBy: confirmedBy.trim(), notes: confirmNotes },
      "流程图已完成现场确认。",
    );
  }

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  function upstreamAncestorsOf(stepId: string): Set<string> {
    const seen = new Set<string>();
    const stack = [...(prevMap.get(stepId) ?? [])];
    while (stack.length) {
      const cur = stack.pop()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const p of prevMap.get(cur) ?? []) stack.push(p);
    }
    return seen;
  }
  const branchFromAncestors = branchFromId !== "__ROOT__" ? upstreamAncestorsOf(branchFromId) : new Set<string>();
  const inlineAnchorAncestors = inlineAfterId ? upstreamAncestorsOf(inlineAfterId) : new Set<string>();

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">工艺流程（预备步骤 4 和 5）</h1>
      <p className="mt-1 text-sm text-slate-600">
        支持在中间任意位置插入工序、添加平行分支并设置汇合点、调整顺序与直接上游连接。流程结构每次变更后需重新完成现场确认。
      </p>

      <ProductSelector products={products} activeProductId={activeId} onSelect={(id) => { setActiveId(id); setSaveError(""); setNotice(""); setInlineAfterId(null); }} />

      {active && (
        <>
          {saveError && <p role="alert" className="mb-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{saveError}</p>}
          {notice && <p role="status" className="mb-3 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

          <GuidancePanel title="常用步骤名称（点击插入到下方所选位置）">
            <p className="mb-2">
              插入位置：
              <select value={addAfterId} onChange={(e) => setAddAfterId(e.target.value)} className="ml-1 rounded border border-slate-300 px-2 py-1 text-xs">
                <option value="__END__">末尾（最后一步之后）</option>
                <option value="__TOP__">最前面（第 1 步之前）</option>
                {sortedSteps.map((s) => (
                  <option key={s.id} value={s.id}>在「{s.order}. {s.name}」之后</option>
                ))}
              </select>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_STEP_NAMES.map((name) => (
                <button
                  key={name}
                  disabled={busy}
                  onClick={() => addQuickChip(name)}
                  className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  + {name}
                </button>
              ))}
            </div>
          </GuidancePanel>

          {/* Unified add panel: linear insert or branch */}
          <div className="mb-6 rounded-lg border border-brand-200 bg-brand-50/40 p-4">
            <div className="mb-3 flex flex-wrap items-center gap-4 text-sm font-medium text-slate-800">
              <span>添加新工序：</span>
              <label className="flex items-center gap-1.5 font-normal">
                <input type="radio" checked={addMode === "linear"} onChange={() => setAddMode("linear")} />
                串联插入（插在某步之后，自动衔接上下游）
              </label>
              <label className="flex items-center gap-1.5 font-normal">
                <input type="radio" checked={addMode === "branch"} onChange={() => setAddMode("branch")} />
                分支流程（平行支路 / 独立验收支路，可指定汇合点）
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">工序名称</span>
                <input
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder={addMode === "branch" ? "如：外购碾茶验收、外购辅料验收" : "如：过筛、冷却、暂存"}
                  className={`w-full ${inputCls}`}
                />
              </label>

              {addMode === "linear" ? (
                <label className="text-sm">
                  <span className="mb-1 block text-xs font-medium text-slate-600">插入位置</span>
                  <select value={addAfterId} onChange={(e) => setAddAfterId(e.target.value)} className={`w-full ${inputCls}`}>
                    <option value="__END__">最后一步之后（追加）</option>
                    <option value="__TOP__">最前面（第 1 步之前）</option>
                    {sortedSteps.map((s) => (
                      <option key={s.id} value={s.id}>{s.order}. {s.name} 之后</option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs font-medium text-slate-600">分支上游（从哪里分出）</span>
                    <select value={branchFromId} onChange={(e) => setBranchFromId(e.target.value)} className={`w-full ${inputCls}`}>
                      <option value="__ROOT__">独立支路起点（不从现有步骤分出）</option>
                      {sortedSteps.map((s) => (
                        <option key={s.id} value={s.id}>从「{s.order}. {s.name}」之后分出</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm">
                    <span className="mb-1 block text-xs font-medium text-slate-600">汇合位置（并入哪个工序）</span>
                    <select value={branchMergeId} onChange={(e) => setBranchMergeId(e.target.value)} className={`w-full ${inputCls}`}>
                      <option value="">暂不汇合（稍后指定上游）</option>
                      {sortedSteps
                        .filter((s) => s.id !== branchFromId && !branchFromAncestors.has(s.id))
                        .map((s) => (
                          <option key={s.id} value={s.id}>汇合到「{s.order}. {s.name}」</option>
                        ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {ingredients.length > 0 && (
              <div className="mt-3 text-xs text-slate-700">
                <span className="font-medium">本步接收/投料的原料（选填；绑定后危害分析只按本支路所接收的原料出候选）：</span>
                <div className="mt-1 flex flex-wrap gap-3">
                  {ingredients.map((m) => (
                    <label key={m.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={addInputs.includes(m.id)}
                        onChange={(e) => setAddInputs(e.target.checked ? [...addInputs, m.id] : addInputs.filter((x) => x !== m.id))}
                      />
                      {m.name}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <label className="text-xs text-slate-600">
                <input type="checkbox" checked={seedHazards} onChange={(e) => setSeedHazards(e.target.checked)} className="mr-1" />
                同时预填静态模板危害（推荐不勾选，之后去「危害分析」从带机理评级的候选中加入）
              </label>
              <button
                disabled={busy || !addName.trim()}
                onClick={addStepFromPanel}
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {addMode === "branch" ? "添加分支工序" : "插入工序"}
              </button>
            </div>
          </div>

          {/* Topological layer preview showing parallel branches and merges */}
          {sortedSteps.length > 0 && (
            <div className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-800">支路与汇合结构预览（按路线流向分层）</h2>
                <span className="text-xs text-slate-500">
                  {graphExplicit ? "当前按显式路线连接计算（多列并排代表平行支路）" : "当前为线性顺序视图（配置直接上游后自动切换为支路图）"}
                </span>
              </div>
              <div className="overflow-x-auto pb-2">
                <div className="flex min-w-max items-stretch gap-1.5">
                  {layers.map((layer, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <div className="flex flex-col gap-1.5">
                        {layer.map((s) => {
                          const p = prevMap.get(s.id) ?? [];
                          const nx = nextMap.get(s.id) ?? [];
                          const tag = p.length > 1 ? "汇合" : nx.length > 1 ? "分出" : p.length === 0 && idx > 0 ? "支路" : "";
                          return (
                            <a
                              key={s.id}
                              href={`#step-${s.id}`}
                              title={`${s.name}${p.length ? `（上游：${p.map(nameOf).join('、')}）` : ''}`}
                              className={`block max-w-44 truncate rounded border px-2 py-1 text-xs ${
                                tag === "汇合"
                                  ? "border-amber-400 bg-amber-50 text-amber-900"
                                  : tag === "分出"
                                    ? "border-blue-400 bg-blue-50 text-blue-900"
                                    : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                              }`}
                            >
                              {s.order}. {s.name}{tag ? `（${tag}）` : ""}
                            </a>
                          );
                        })}
                      </div>
                      {idx < layers.length - 1 && <span className="px-0.5 text-xs text-slate-400">→</span>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Step cards */}
          <div className="space-y-3">
            {sortedSteps.map((s, idx) => {
              const prevIds = prevMap.get(s.id) ?? [];
              const nextIds = nextMap.get(s.id) ?? [];
              const boundInputs = currentInputsFor(s.id);
              const isInlineOpen = inlineAfterId === s.id;

              return (
                <div key={s.id} id={`step-${s.id}`}>
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-8 text-xs font-semibold text-slate-400">#{s.order}</span>
                      <input
                        key={`name-${s.id}-${s.name}`}
                        defaultValue={s.name}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v && v !== s.name) updateStep(s.id, { name: v });
                          else e.target.value = s.name;
                        }}
                        className="min-w-40 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium"
                      />
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <button
                          disabled={busy || idx === 0}
                          onClick={() => updateStep(s.id, { direction: "up" })}
                          title="上移一位（普通串联步骤会同步调整上下游连接）"
                          className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-100 disabled:opacity-40"
                        >
                          ↑ 上移
                        </button>
                        <button
                          disabled={busy || idx === sortedSteps.length - 1}
                          onClick={() => updateStep(s.id, { direction: "down" })}
                          title="下移一位（普通串联步骤会同步调整上下游连接）"
                          className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-100 disabled:opacity-40"
                        >
                          ↓ 下移
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => {
                            setInlineAfterId(isInlineOpen ? null : s.id);
                            setInlineName("");
                            setInlineMergeId("");
                            setInlineInputs([]);
                          }}
                          className="rounded border border-brand-300 bg-brand-50 px-2 py-1 text-brand-700 hover:bg-brand-100"
                        >
                          {isInlineOpen ? "收起插入" : "在此后插入"}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => removeStep(s)}
                          className="rounded px-2 py-1 font-medium text-red-600 hover:bg-red-50 hover:underline"
                        >
                          删除
                        </button>
                      </div>
                    </div>

                    {/* Topology badges & inline editors */}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {prevIds.length > 1 && (
                        <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                          汇合点（{prevIds.length} 路汇入）
                        </span>
                      )}
                      {nextIds.length > 1 && (
                        <span className="rounded bg-blue-100 px-2 py-0.5 font-medium text-blue-800">
                          分支点（向 {nextIds.length} 路分出）
                        </span>
                      )}
                      {prevIds.length === 0 && idx > 0 && (
                        <span className="rounded bg-sky-100 px-2 py-0.5 font-medium text-sky-800">独立支路起点</span>
                      )}
                      <span className="text-slate-500">
                        ← 上游：{prevIds.length ? prevIds.map(nameOf).join("、") : "无（起点）"}
                      </span>
                      <span className="text-slate-500">
                        ｜→ 下游：{nextIds.length ? nextIds.map(nameOf).join("、") : "末端"}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-700">
                      <details className="rounded border border-slate-200 bg-slate-50 px-2 py-1">
                        <summary className="cursor-pointer">直接上游（可多选形成汇合）：{prevIds.length} 个</summary>
                        <div className="mt-1.5 max-h-48 space-y-1 overflow-y-auto pr-2">
                          {sortedSteps
                            .filter((x) => x.id !== s.id)
                            .map((x) => (
                              <label key={x.id} className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  disabled={busy}
                                  checked={prevIds.includes(x.id)}
                                  onChange={() => toggleLink(s.id, "previousIds", x.id)}
                                />
                                {x.order}. {x.name}
                              </label>
                            ))}
                        </div>
                      </details>

                      {ingredients.length > 0 && (
                        <details className="rounded border border-slate-200 bg-slate-50 px-2 py-1">
                          <summary className="cursor-pointer">
                            接收/投料原料{boundInputs.length ? `：已绑 ${boundInputs.map((id) => ingredients.find((m) => m.id === id)?.name).filter(Boolean).join("、")}` : "（未单独绑定）"}
                          </summary>
                          <div className="mt-1.5 space-y-1">
                            {ingredients.map((m) => (
                              <label key={m.id} className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  disabled={busy}
                                  checked={boundInputs.includes(m.id)}
                                  onChange={() => toggleLink(s.id, "inputs", m.id)}
                                />
                                {m.name}
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>

                    <textarea
                      key={`desc-${s.id}-${s.description ?? ''}`}
                      defaultValue={s.description ?? ""}
                      onBlur={(e) => {
                        if (e.target.value !== (s.description ?? "")) updateStep(s.id, { description: e.target.value });
                      }}
                      placeholder="步骤描述（选填）"
                      rows={1}
                      className="mt-2 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>

                  {/* Inline insert right after this step */}
                  {isInlineOpen && (
                    <div className="mt-2 rounded-lg border-2 border-dashed border-brand-300 bg-brand-50/30 p-3 text-sm">
                      <p className="mb-2 font-medium text-slate-800">在「{s.order}. {s.name}」之后插入新工序</p>
                      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                        <input
                          value={inlineName}
                          onChange={(e) => setInlineName(e.target.value)}
                          placeholder="新工序名称"
                          className={inputCls}
                        />
                        <select
                          value={inlineMergeId}
                          onChange={(e) => setInlineMergeId(e.target.value)}
                          className={inputCls}
                          title="若选择汇合目标，则新工序作为分支：从当前步骤分出，并入所选汇合工序"
                        >
                          <option value="">普通串联插入（接到后续原链上）</option>
                          {sortedSteps
                            .filter((m) => m.id !== s.id && !inlineAnchorAncestors.has(m.id) && m.id !== inlineAfterId)
                            .map((m) => (
                              <option key={m.id} value={m.id}>作为分支，汇合到「{m.order}. {m.name}」</option>
                            ))}
                        </select>
                        <button
                          disabled={busy || !inlineName.trim()}
                          onClick={() => submitInlineInsert(s.id)}
                          className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                        >
                          确认插入
                        </button>
                      </div>
                      {ingredients.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-700">
                          <span>绑定本步接收/投料原料：</span>
                          {ingredients.map((m) => (
                            <label key={m.id} className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={inlineInputs.includes(m.id)}
                                onChange={(e) => setInlineInputs(e.target.checked ? [...inlineInputs, m.id] : inlineInputs.filter((x) => x !== m.id))}
                              />
                              {m.name}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-800">预备步骤 5——现场确认</h2>
            <p className="mt-1 text-xs text-slate-500">
              {active.flowConfirmedAt
                ? `由 ${active.flowConfirmedBy ?? "—"} 于 ${new Date(active.flowConfirmedAt).toLocaleString()} 确认。`
                : "尚未确认——增删、移动或修改连接后须重新现场走查并确认此流程图与实际操作一致。"}
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={confirmedBy}
                onChange={(e) => setConfirmedBy(e.target.value)}
                placeholder="确认人（姓名）"
                className={inputCls}
              />
              <input
                value={confirmNotes}
                onChange={(e) => setConfirmNotes(e.target.value)}
                placeholder="备注（选填）"
                className={inputCls}
              />
            </div>
            <button
              disabled={busy}
              onClick={confirmFlow}
              className="mt-3 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              确认流程图
            </button>
          </div>
        </>
      )}
    </div>
  );
}
