"use client";

import { useEffect, useState } from "react";
import ProductSelector from "@/components/ProductSelector";
import DecisionTreeGuide from "@/components/DecisionTreeGuide";
import { evaluateDecisionTree, controlLabels, toAnswers, describeAnswerPath, type DecisionTreeAnswers } from "@/domain/ccp/ccpDecisionTree";

import { modeFor, modeNames } from '@/domain/screening/planControls';
interface Hazard {
  managementMode: string;
  id: string;
  type: string;
  description: string;
  requiresPreventiveControl: boolean;
  ccpQ1CanBeControlledByPrp: boolean | null;
  ccpQ2HasSpecificControlMeasures: boolean | null;
  ccpQ3WillLaterStepPreventOrEliminate: boolean | null;
  ccpQ4CanStepPreventOrEliminate: boolean | null;
  ccpStatus: string;
}

interface Step {
  id: string;
  order: number;
  name: string;
  hazards: Hazard[];
}

interface ProductData {
  id: string;
  name: string;
  processSteps: Step[];
}

export default function CcpDeterminationPage({ params }: { params: { id: string } }) {
  const [products, setProducts] = useState<ProductData[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  // After resetting a step's decision tree, keep all of its hazards visible so
  // non-significant hazards (requiresPreventiveControl=false) do not vanish
  // from the default filter right when the user wants to re-judge them.
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(keepActive = true) {
    const res = await fetch(`/api/plans/${params.id}`);
    const plan = await res.json().catch(() => null);
    if (!res.ok || !plan) throw new Error(plan?.error || "加载计划数据失败");
    setProducts(plan.products ?? []);
    if (!keepActive || !activeId) setActiveId(plan.products?.[0]?.id ?? null);
    setLoading(false);
  }

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const active = products.find((p) => p.id === activeId) ?? null;

  async function answer(stepId: string, hazardId: string, field: keyof DecisionTreeAnswers, value: boolean) {
    if (!active || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const fieldMap: Record<keyof DecisionTreeAnswers, string> = {
        q1CanBeControlledByPrp: "ccpQ1CanBeControlledByPrp",
        q2HasSpecificControlMeasures: "ccpQ2HasSpecificControlMeasures",
        q3WillLaterStepPreventOrEliminate: "ccpQ3WillLaterStepPreventOrEliminate",
        q4CanStepPreventOrEliminate: "ccpQ4CanStepPreventOrEliminate",
      };
      const res = await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [fieldMap[field]]: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "作答保存失败，请重试。");
        return;
      }
      await load();
    } catch {
      setError("网络请求失败，请检查连接后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function resetHazard(stepId: string, hazardId: string) {
    if (!active || busy) return;
    if (!confirm("仅清空本条危害的四问作答、重新走判定树？企业已指定的计划管理方式与已填关键限值/监控内容均保留。")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ccpQ1CanBeControlledByPrp: null,
          ccpQ2HasSpecificControlMeasures: null,
          ccpQ3WillLaterStepPreventOrEliminate: null,
          ccpQ4CanStepPreventOrEliminate: null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "重置失败，请重试。");
        return;
      }
      setExpandedSteps((prev) => ({ ...prev, [stepId]: true }));
      await load();
    } catch {
      setError("网络请求失败，请检查连接后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function resetStep(stepId: string) {
    if (!active || busy) return;
    if (!confirm("将该步骤所有危害恢复为未评定状态？此操作将清空全部四问作答；企业已指定的计划管理方式（如 CCP/OPRP）与已填关键限值/监控内容保留，重答四问后生成新的判定树结论。")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/reset-ccp`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "重新评定失败，请重试。");
        return;
      }
      setExpandedSteps((prev) => ({ ...prev, [stepId]: true }));
      await load();
      setNotice("已恢复为未评定状态，该步骤全部危害已展开，请从 Q1 重新判定。");
    } catch {
      setError("网络请求失败，请检查连接后重试。");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">CCP 判定（原则 2）</h1>
      <p className="mt-1 text-sm text-slate-600">
        让每个重大危害通过 Codex 四问判定树（2022 修订版，CXC 1-1969 附件 IV 图 1：前提方案控制 →
        本步骤特定控制措施 → 后续步骤控制 → 本步骤控制能力）。
      </p>
      <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        判定树已升级为 Codex 2022 修订版。此前的四问（经典版）作答不会自动沿用——请对每个重大危害重新判定。
      </p>
      <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
        显示所有危害（默认显示显著危害及已开始判定的危害）
      </label>

      {error && <p role="alert" className="mb-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mb-3 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <ProductSelector products={products} activeProductId={activeId} onSelect={(id) => { setActiveId(id); setError(""); setNotice(""); }} />

      {active &&
        [...active.processSteps].sort((a, b) => a.order - b.order).map((step) => {
          const stepShowAll = showAll || !!expandedSteps[step.id];
          const hazards = step.hazards.filter((h) => stepShowAll || h.requiresPreventiveControl || modeFor(h)!=='PENDING' || h.ccpQ1CanBeControlledByPrp != null);
          if (hazards.length === 0) return null;
          const hiddenCount = step.hazards.length - hazards.length;
          return (
            <div key={step.id} className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-800">
                <span>
                  步骤 {step.order}：{step.name}
                </span>
                <span className="flex items-center gap-2 text-xs font-normal">
                  {!showAll && (hiddenCount > 0 || expandedSteps[step.id]) && (
                    <button
                      onClick={() => setExpandedSteps((prev) => ({ ...prev, [step.id]: !prev[step.id] }))}
                      className="rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100 hover:underline"
                    >
                      {expandedSteps[step.id] ? "仅看显著/已答危害" : `展开其余 ${hiddenCount} 条危害`}
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => resetStep(step.id)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {busy ? "处理中…" : "重新评定"}
                  </button>
                </span>
              </h2>
              <div className="mt-3 space-y-4">
                {hazards.map((h) => {
                  const answers = toAnswers(h);
                  const result = evaluateDecisionTree(answers);
                  const started = h.ccpQ1CanBeControlledByPrp != null || h.ccpQ2HasSpecificControlMeasures != null;
                  return (
                    <div key={h.id} className="rounded-md border border-slate-100 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-medium text-slate-800">
                          {h.type}: {h.description}
                        </p>
                        {(started || h.managementMode !== "AUTO") && (
                          <button
                            disabled={busy}
                            onClick={() => resetHazard(step.id, h.id)}
                            className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                          >
                            本条重判
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{describeAnswerPath(answers) || "暂无作答"}</p>
                      <p
                        className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                          result.controlStatus === "UNCONTROLLED"
                            ? "bg-red-700 text-white"
                            : result.controlStatus === "CCP" ? "bg-blue-100 text-blue-800"
                            : result.controlStatus === "PRP" ? "bg-slate-200 text-slate-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        判断树：{controlLabels[result.controlStatus]} · 计划管理方式：{modeNames[modeFor(h)]}
                      </p>
                      {result.reason && <p className="mt-1 text-xs text-slate-600">{result.reason}</p>}
                      {result.controlStatus === "NOT_EVALUATED" && h.managementMode !== "AUTO" && (
                        <p className="mt-1 text-xs text-amber-700">
                          提示：四问已清空，判定树待重答；当前「{modeNames[modeFor(h)]}」为企业指定管理方式，不会随四问重置而自动撤销。若需跟随判定树，请将该危害的管理方式改回「参考判定树」。
                        </p>
                      )}

                      {result.nextQuestion && (
                        <>
                          <DecisionTreeGuide nextQuestion={result.nextQuestion} />
                          <div className="flex gap-2">
                            <button
                              disabled={busy}
                              onClick={() => answer(step.id, h.id, result.nextQuestion!, true)}
                              className="rounded-md bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                            >
                              是
                            </button>
                            <button
                              disabled={busy}
                              onClick={() => answer(step.id, h.id, result.nextQuestion!, false)}
                              className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              否
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
    </div>
  );
}
