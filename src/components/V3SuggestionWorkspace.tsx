"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { severityLabels, likelihoodLabels } from "@/domain/screening/planAssessment";
import {
  suggestionTypeLabels,
  suggestionStatusLabels,
  decisionActionLabels,
  filterVisibleSuggestions,
  summarizeDraftSuggestionValue,
  type MinimalSuggestionRow,
} from "@/domain/plan/suggestionView";

type DecisionKind = keyof typeof decisionActionLabels;

type DecisionDto = {
  decisionId: string;
  suggestionId: string;
  decision: DecisionKind;
  reason: string;
  modifiedContent?: Record<string, unknown>;
  operatorId: string;
  operatedAt: string;
};

type BasisDto = {
  sourceType: string;
  code?: string;
  title: string;
  locator?: string;
};

type SuggestionDto = MinimalSuggestionRow & {
  planId: string;
  revisionId: string;
  entryMode: string;
  scope: { type: string; id: string; label?: string };
  suggestionType: string;
  inputFacts: Record<string, unknown>;
  result: Record<string, unknown>;
  rationale: string;
  basis: BasisDto[];
  assumptions: string[];
  limitations: string[];
  missingFacts: string[];
  knowledgeVersion: string;
  ruleVersion: string;
  supersedesSuggestionId: string | null;
  generatedAt: string;
  derivedStatus: string;
  isKnowledgeStale: boolean;
  latestDecision: DecisionDto | null;
  decisionCount: number;
};

type DraftFactDto = {
  suggestionId: string;
  status: string;
  value: Record<string, unknown> | null;
  source: string | null;
  decisionId: string | null;
  updatedAt: string;
};

type RevisionSummaryDto = {
  id: string;
  revisionNumber: number;
  parentId: string | null;
  isDraft: boolean;
  readOnlyReason: string | null;
};

type WorkspaceDto = {
  planId: string;
  entryMode: string;
  revision: RevisionSummaryDto | null;
  currentKnowledgeVersion: string;
  currentRuleVersion: string;
  suggestions: SuggestionDto[];
  draftFacts: DraftFactDto[];
  createdCount?: number;
  supersededPreviousCount?: number;
};

type RevisionOption = { id: string; revision: number; status: string };

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN");
  } catch {
    return iso;
  }
}

export default function V3SuggestionWorkspace({
  planId,
  activeProduct,
  focusCandidateKey,
  onClearFocus,
  onDraftMaterialized,
}: {
  planId: string;
  activeProduct: { id: string; name: string; processSteps: Array<{ id: string; name: string; order: number }> } | null;
  focusCandidateKey?: string | null;
  onClearFocus?: () => void;
  onDraftMaterialized?: () => void | Promise<void>;
}) {
  const [workspace, setWorkspace] = useState<WorkspaceDto | null>(null);
  const [revisions, setRevisions] = useState<RevisionOption[]>([]);
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [materializing, setMaterializing] = useState(false);
  const [materializeNotice, setMaterializeNotice] = useState("");

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [onlyActiveProduct, setOnlyActiveProduct] = useState(true);

  const loadWorkspace = useCallback(
    async (revisionId?: string | null) => {
      const qs = revisionId ? `?revisionId=${encodeURIComponent(revisionId)}` : "";
      const res = await fetch(`/api/plans/${planId}/suggestions${qs}`).catch(() => null);
      if (!res?.ok) {
        setError("未能加载系统建议工作区，请刷新页面重试。");
        setLoading(false);
        return null;
      }
      const data = (await res.json()) as WorkspaceDto;
      setWorkspace(data);
      setSelectedRevisionId(revisionId ?? null);
      setLoading(false);
      return data;
    },
    [planId],
  );

  const loadRevisions = useCallback(async () => {
    const res = await fetch(`/api/plans/${planId}/revisions`).catch(() => null);
    if (!res?.ok) return;
    const rows = (await res.json().catch(() => [])) as RevisionOption[];
    if (Array.isArray(rows)) setRevisions(rows);
  }, [planId]);

  useEffect(() => {
    loadWorkspace(null);
    loadRevisions();
  }, [loadWorkspace, loadRevisions]);

  useEffect(() => {
    if (focusCandidateKey) {
      setStatusFilter("ALL");
      setTypeFilter("ALL");
      setOnlyActiveProduct(true);
    }
  }, [focusCandidateKey]);

  const activeProductStepIds = useMemo(() => {
    if (!onlyActiveProduct || !activeProduct) return null;
    return new Set(activeProduct.processSteps.map((s) => s.id));
  }, [onlyActiveProduct, activeProduct]);

  const filtered = useMemo(
    () =>
      filterVisibleSuggestions(workspace?.suggestions ?? [], {
        showSuperseded,
        statusFilter,
        typeFilter,
        stepIds: focusCandidateKey ? null : activeProductStepIds,
        candidateKey: focusCandidateKey ?? null,
      }),
    [workspace?.suggestions, showSuperseded, statusFilter, typeFilter, activeProductStepIds, focusCandidateKey],
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, { label: string; items: SuggestionDto[] }>();
    for (const s of filtered.visible) {
      const stepName =
        activeProduct?.processSteps.find((p) => p.id === s.scope.id)?.name ??
        (s.scope.label ? s.scope.label.split(" · ")[0] : s.scope.id);
      const key = `${s.scope.type}:${s.scope.id}`;
      const g = groups.get(key) ?? { label: stepName, items: [] };
      g.items.push(s);
      groups.set(key, g);
    }
    return [...groups.entries()];
  }, [filtered.visible, activeProduct]);

  async function handleGenerate(scopeAll: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // Always generate against the active working DRAFT (server resolves or creates
      // it safely). Never generate into a historical/frozen revision.
      const res = await fetch(`/api/plans/${planId}/suggestions/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: scopeAll ? null : (activeProduct?.id ?? null) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(`生成建议失败：${data?.error ?? `HTTP ${res.status}`}`);
        await loadWorkspace(null);
        await loadRevisions();
        return;
      }
      const ws = data as WorkspaceDto;
      setWorkspace(ws);
      setSelectedRevisionId(null);
      setStatusFilter("ALL");
      setShowSuperseded(false);
      await loadRevisions();
      const created = ws.createdCount ?? ws.suggestions.filter((s) => !ws.suggestions.some((o) => o.supersedesSuggestionId === s.suggestionId)).length;
      setNotice(
        `已完成分析并生成 ${created} 条新建议（替代了 ${ws.supersededPreviousCount ?? 0} 条旧建议）。新建议初始均为“待处理”，不继承旧决策；本次未写入任何草稿采纳项。`,
      );
    } catch {
      setError("生成建议请求异常，请检查网络后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(
    s: SuggestionDto,
    body: { decision: DecisionKind; reason: string; modifiedContent?: Record<string, unknown> },
  ): Promise<boolean> {
    if (!workspace?.revision || decidingId) return false;
    setDecidingId(s.suggestionId);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/plans/${planId}/revisions/${workspace.revision.id}/suggestions/${s.suggestionId}/decisions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: body.decision,
            reason: body.reason,
            ...(body.modifiedContent !== undefined ? { modifiedContent: body.modifiedContent } : {}),
            expectedLatestDecisionId: s.latestDecision?.decisionId ?? null,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data?.code as string | undefined;
        if (code === "CONCURRENT_DECISION_CONFLICT") {
          setError("该建议刚被其他操作更新了处理决定（并发冲突），已为你刷新最新状态，请核对后再操作。");
          await loadWorkspace(workspace.revision.id);
        } else if (code === "REVISION_NOT_DRAFT") {
          setError("该修订已不再是可编辑草稿，不能记录新决策，已刷新为只读视图。");
          await loadWorkspace(workspace.revision.id);
        } else {
          setError(`决策未保存：${data?.error ?? `HTTP ${res.status}`}`);
        }
        return false;
      }
      await loadWorkspace(workspace.revision.id);
      window.dispatchEvent(new CustomEvent("v3:draft-facts-changed", { detail: { planId } }));
      const label = decisionActionLabels[body.decision];
      setNotice(
        body.decision === "ACCEPTED" || body.decision === "ACCEPTED_WITH_MODIFICATION"
          ? `已记录“${label}”决定，内容已写入本修订草稿的建议采纳项（原始系统建议不变）。如需反映到下方危害列表、CCP 判定、预防控制与 Word 导出，请点击下方“同步已采纳项到危害与控制草稿”。`
          : `已记录“${label}”决定（理由已留存）；本次不采纳内容不写入草稿。若此前已同步到危害草稿，可点击下方同步按钮撤回未被人为修改的纯净物化行。`,
      );
      return true;
    } catch {
      setError("提交决策时网络异常，请刷新核对当前状态后重试。");
      return false;
    } finally {
      setDecidingId(null);
    }
  }

  async function handleMaterializeDraft() {
    if (materializing || !canDecide) return;
    setMaterializing(true);
    setMaterializeNotice("");
    setError("");
    try {
      const res = await fetch(`/api/plans/${planId}/draft-closure/materialize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionId: null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(`同步到危害草稿失败：${data?.error ?? `HTTP ${res.status}`}`);
        if (data?.code === "REVISION_NOT_DRAFT") await loadWorkspace(null);
        return;
      }
      const ac = data.materialization?.appliedCounts ?? {};
      setMaterializeNotice(
        `已同步到计划危害/控制草稿：新建 ${ac.dbCreatedHazardRows ?? 0} 行、更新 ${ac.dbUpdatedHazardRows ?? 0} 行、撤回纯净物化行 ${ac.dbDeletedHazardRows ?? 0} 行。` +
          `S/L 保持 PENDING 的项仍需在下方评价；未写入项（如目标危害尚未在草稿中）可在顶部草稿闭环面板查看原因。`,
      );
      window.dispatchEvent(new CustomEvent("v3:draft-facts-changed", { detail: { planId } }));
      if (onDraftMaterialized) await onDraftMaterialized();
    } catch {
      setError("同步请求网络异常，请稍后重试。");
    } finally {
      setMaterializing(false);
    }
  }

  const canDecide = Boolean(workspace?.revision?.isDraft);
  const activeDraftFacts = (workspace?.draftFacts ?? []).filter((f) => f.status === "CONFIRMED");
  const nonActiveDraftFacts = (workspace?.draftFacts ?? []).filter((f) => f.status !== "CONFIRMED");

  return (
    <section id="v3-suggestion-workspace" className="mb-8 rounded-lg border-2 border-teal-200 bg-teal-50/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">系统建议—企业决策（新建计划 · V3）</h2>
            <span className="rounded bg-teal-700 px-2 py-0.5 text-xs font-medium text-white">建议与草稿分离</span>
            <span className="rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-700">不管理内部复核/批准人</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-700">
            下方建议来自共享专业引擎（危害候选、机理显著性收敛、控制措施桥接包及指南/法规参考后处理）。
            <strong>未经您明确采纳，任何系统建议都不会写入计划草稿</strong>；采纳或修改后采纳仅写入当前草稿修订的建议采纳项（FieldFact），原始建议永不被修改。
          </p>
          <p className="mt-1 text-xs text-slate-500">
            知识库版本：{workspace?.currentKnowledgeVersion ?? "…"} · 规则版本：{workspace?.currentRuleVersion ?? "…"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-slate-600">查看修订：</label>
          <select
            aria-label="选择查看的建议修订版本"
            value={selectedRevisionId ?? ""}
            onChange={(e) => loadWorkspace(e.target.value || null)}
            className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
          >
            <option value="">当前活动草稿（默认）</option>
            {revisions.map((r) => (
              <option key={r.id} value={r.id}>
                Rev.{r.revision}（{r.status}{r.status !== "DRAFT" ? " · 只读" : ""}）
              </option>
            ))}
          </select>
        </div>
      </div>

      {workspace?.revision ? (
        <div className={`mt-3 rounded-md px-3 py-2 text-xs ${canDecide ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
          {canDecide
            ? `当前修订：Rev.${workspace.revision.revisionNumber}（DRAFT，可记录建议决策）`
            : `正在查看 Rev.${workspace.revision.revisionNumber} 历史修订：${workspace.revision.readOnlyReason ?? "只读"}`}
        </div>
      ) : (
        <p className="mt-3 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-700">
          当前计划尚未建立草稿修订建议记录。点击下方“生成当前产品建议”，系统会自动准备草稿修订并生成建议（不会直接修改下方危害表）。
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => handleGenerate(false)}
          className="rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:bg-slate-300"
        >
          {busy ? "分析生成中…" : activeProduct ? `生成当前产品建议（${activeProduct.name}）` : "生成当前产品建议"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleGenerate(true)}
          className="rounded border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:text-slate-400"
        >
          为全部产品生成建议
        </button>
        {workspace?.suggestions.length ? (
          <button
            type="button"
            disabled={busy || !canDecide}
            onClick={() => handleGenerate(!onlyActiveProduct || !activeProduct)}
            title="重新运行专业引擎，为同一分析对象生成新 suggestionId 并用 supersedesSuggestionId 关联旧建议"
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:text-slate-400"
          >
            重新分析（替代旧建议、重置为新待处理）
          </button>
        ) : null}
      </div>

      {error && <p role="alert" className="mt-3 rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded bg-emerald-50 p-2 text-xs text-emerald-800">{notice}</p>}

      {focusCandidateKey && (
        <div className="mt-3 flex items-center justify-between rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span>正在聚焦候选：{focusCandidateKey}（已清除其他筛选条件）</span>
          <button type="button" onClick={onClearFocus} className="ml-3 underline">取消聚焦</button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md bg-white p-3 text-xs text-slate-700">
        <label>
          处理状态：
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="ml-1 rounded border px-1.5 py-1">
            <option value="ALL">全部状态</option>
            <option value="PENDING">待处理（未决策）</option>
            {(Object.keys(suggestionStatusLabels) as Array<keyof typeof suggestionStatusLabels>).map((k) =>
              k === "PENDING" ? null : <option key={k} value={k}>{suggestionStatusLabels[k]}</option>,
            )}
          </select>
        </label>
        <label>
          建议类型：
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="ml-1 rounded border px-1.5 py-1">
            <option value="ALL">全部类型</option>
            {(Object.keys(suggestionTypeLabels) as Array<keyof typeof suggestionTypeLabels>).map((k) => (
              <option key={k} value={k}>{suggestionTypeLabels[k]}</option>
            ))}
          </select>
        </label>
        {activeProduct && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={onlyActiveProduct} onChange={(e) => setOnlyActiveProduct(e.target.checked)} />
            仅看当前产品（{activeProduct.name}）
          </label>
        )}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={showSuperseded} onChange={(e) => setShowSuperseded(e.target.checked)} />
          显示已被替代的历史建议（{filtered.supersededCount}）
        </label>
        <span className="text-slate-500">
          活动建议 {filtered.activeCount} 条 · 当前显示 {filtered.visible.length} 条
        </span>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-500">正在加载建议…</p>
      ) : grouped.length === 0 ? (
        <p className="mt-4 rounded bg-white p-4 text-xs text-slate-500">
          当前筛选条件下暂无系统建议。可点击上方“生成当前产品建议”运行共享专业引擎；未生成建议不代表无危害。
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {grouped.map(([groupKey, group]) => (
            <div key={groupKey} className="rounded-md border border-slate-200 bg-white p-3">
              <h3 className="text-xs font-semibold text-slate-800">工序：{group.label}（{group.items.length} 条建议）</h3>
              <div className="mt-2 space-y-3">
                {group.items.map((s) => (
                  <SuggestionCard
                    key={`${s.suggestionId}-${s.decisionCount}-${s.derivedStatus}`}
                    suggestion={s}
                    isSuperseded={filtered.supersededIds.has(s.suggestionId)}
                    canDecide={canDecide}
                    busy={decidingId === s.suggestionId}
                    highlighted={Boolean(focusCandidateKey && str(s.result.candidateKey) === focusCandidateKey)}
                    onDecide={(body) => handleDecide(s, body)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-5 rounded-md border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
        <h3 className="font-semibold text-emerald-950">
          已采纳进当前修订草稿的建议项（{activeDraftFacts.length} 条）
        </h3>
        <p className="mt-1 text-[11px] leading-relaxed text-emerald-900">
          此处展示本修订下 field=v3.suggestion、状态为 CONFIRMED 的草稿采纳项。它会随修订冻结自动纳入快照，并在新版本草稿继承；之后若把同一建议改为不采纳/暂缓/需补充信息，该项会转为 REJECTED 不再继承。
          点击下方按钮可将已采纳项幂等同步到下方产品危害表（供第 8 步 CCP 判定、第 9 步预防控制与导出读取）：指南参考候选物化后 S/L 仍为待评价，控制建议只合并措施名称，不自动判定 CCP 或填写关键限值；已被人工修改的字段不会被覆盖。
        </p>
        {canDecide && (activeDraftFacts.length > 0 || nonActiveDraftFacts.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={materializing}
              onClick={handleMaterializeDraft}
              className="rounded bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300"
            >
              {materializing ? "正在同步到危害草稿…" : "同步已采纳项到危害与控制草稿"}
            </button>
            <a href="#v3-draft-closure" className="text-teal-800 underline">查看顶部草稿闭环状态与一致性核对 ↑</a>
          </div>
        )}
        {materializeNotice && (
          <p role="status" className="mt-2 rounded border border-teal-300 bg-white p-2 text-teal-950">{materializeNotice}</p>
        )}
        {activeDraftFacts.length === 0 ? (
          <p className="mt-2 text-emerald-900/80">当前还没有建议被采纳写入草稿。</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {activeDraftFacts.map((f) => {
              const orig = workspace?.suggestions.find((s) => s.suggestionId === f.suggestionId);
              const supersededOrig = Boolean(orig && filtered.supersededIds.has(orig.suggestionId));
              return (
                <li key={f.suggestionId} className="rounded bg-white px-2.5 py-1.5 text-emerald-950">
                  <span className="mr-2 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[11px]">
                    {f.source === "USER_MODIFIED" ? "修改后采纳" : "按原建议采纳"}
                  </span>
                  <span>{summarizeDraftSuggestionValue(f.value)}</span>
                  {supersededOrig && (
                    <span className="ml-2 text-amber-700">（原建议已有新版建议：本草稿项暂保留上次已确认值，直至对新建议作出决策）</span>
                  )}
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    来源建议 {f.suggestionId.slice(0, 8)}… · 更新时间 {fmtTime(f.updatedAt)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {nonActiveDraftFacts.length > 0 && (
          <details className="mt-2 text-[11px] text-slate-600">
            <summary className="cursor-pointer">曾被采纳、但最新决策已撤回为不采纳/暂缓等的草稿项（{nonActiveDraftFacts.length}，保留审计值、不继承）</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {nonActiveDraftFacts.map((f) => (
                <li key={f.suggestionId}>{summarizeDraftSuggestionValue(f.value)}（当前状态 {f.status}）</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

function SuggestionCard({
  suggestion: s,
  isSuperseded,
  canDecide,
  busy,
  highlighted,
  onDecide,
}: {
  suggestion: SuggestionDto;
  isSuperseded: boolean;
  canDecide: boolean;
  busy: boolean;
  highlighted: boolean;
  onDecide: (body: { decision: DecisionKind; reason: string; modifiedContent?: Record<string, unknown> }) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const [modifyOpen, setModifyOpen] = useState(false);
  const [modifiedText, setModifiedText] = useState("");
  const [cardError, setCardError] = useState("");

  const r = s.result;
  const isGuide =
    r.isNonBindingGuidelineReference === true ||
    s.basis.some((b) => b.code === "FDA-SEAFOOD-GUIDE-2022" || b.title.includes("FDA 2022") || b.locator?.includes("非约束性"));
  const disabled = !canDecide || isSuperseded || busy;

  function openModify() {
    setModifyOpen(true);
    setModifiedText(JSON.stringify(s.result, null, 2));
    setCardError("");
  }

  async function submitDirect(decision: Exclude<DecisionKind, "ACCEPTED_WITH_MODIFICATION">) {
    setCardError("");
    if (decision !== "ACCEPTED" && reason.trim().length < 2) {
      setCardError("不采纳、暂缓或需补充信息时，请先填写至少 2 个字的具体理由。");
      return;
    }
    const ok = await onDecide({ decision, reason: reason.trim() });
    if (ok) {
      setReason("");
      setModifyOpen(false);
    }
  }

  async function submitModify() {
    setCardError("");
    if (reason.trim().length < 2) {
      setCardError("修改后采纳必须填写至少 2 个字的修改理由。");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(modifiedText);
    } catch {
      setCardError("修改后内容不是合法的 JSON，请检查格式。");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.keys(parsed as Record<string, unknown>).length === 0) {
      setCardError("修改后内容必须是非空 JSON 对象。");
      return;
    }
    const ok = await onDecide({
      decision: "ACCEPTED_WITH_MODIFICATION",
      reason: reason.trim(),
      modifiedContent: parsed as Record<string, unknown>,
    });
    if (ok) {
      setReason("");
      setModifyOpen(false);
    }
  }

  return (
    <div
      className={`rounded-md border p-3 text-xs ${
        highlighted ? "border-teal-500 ring-2 ring-teal-200 bg-teal-50/40" : isSuperseded ? "border-slate-100 bg-slate-50 text-slate-600" : "border-slate-200 bg-slate-50/70"
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded bg-slate-200 px-2 py-0.5 font-medium text-slate-800">
          {suggestionTypeLabels[s.suggestionType as keyof typeof suggestionTypeLabels] ?? s.suggestionType}
        </span>
        <span
          className={`rounded px-2 py-0.5 font-medium ${
            s.derivedStatus === "PENDING"
              ? "bg-amber-100 text-amber-900"
              : s.derivedStatus === "ACCEPTED" || s.derivedStatus === "ACCEPTED_WITH_MODIFICATION"
                ? "bg-emerald-100 text-emerald-900"
                : "bg-slate-200 text-slate-700"
          }`}
        >
          {suggestionStatusLabels[s.derivedStatus as keyof typeof suggestionStatusLabels] ?? s.derivedStatus}
        </span>
        {isGuide && (
          <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-900" title="非约束性参考指南，非 21 CFR 123 法规正文">
            指南参考 · 非约束性（非 21 CFR 123 法规正文）
          </span>
        )}
        {s.isKnowledgeStale && (
          <span className="rounded bg-orange-100 px-2 py-0.5 text-orange-900">知识库已更新，可重新分析</span>
        )}
        {isSuperseded && (
          <span className="rounded bg-slate-300 px-2 py-0.5 text-slate-700" title={s.supersedesSuggestionId ? `替代了 ${s.supersedesSuggestionId}` : undefined}>
            已被新建议替代（仅供历史查看）
          </span>
        )}
      </div>

      <div className="mt-2 font-medium text-slate-900">
        {s.suggestionType === "CONTROL_RECOMMENDATION" ? (
          <span>
            {str(r.controlName)}（{str(r.controlCode)}）→ 针对「{str(r.targetHazardDescription)}」
          </span>
        ) : (
          <span>{str(r.description) || str(r.controlName) || s.scope.label || s.suggestionType}</span>
        )}
      </div>

      {s.suggestionType === "SIGNIFICANCE_ASSESSMENT" && (
        <div className="mt-1.5 rounded bg-emerald-50 p-2 text-emerald-950">
          固有严重性：{severityLabels[str(r.severity)] ?? str(r.severity)} · 固有发生可能性：
          {likelihoodLabels[str(r.likelihood)] ?? str(r.likelihood)} · 本步固有显著性：
          {r.significance === "YES" ? "显著" : r.significance === "NO" ? "非显著" : str(r.significance)}
          <div className="mt-0.5">{str(r.placementSummary)}</div>
        </div>
      )}

      {s.suggestionType === "CONTROL_RECOMMENDATION" && (
        <div className="mt-1.5 space-y-1 rounded bg-white p-2 text-slate-700">
          <p>
            <strong>候选途径：</strong>{str(r.pathwayName)}（{str(r.pathwayId)}） ·
            <strong> 矩阵匹配状态：</strong>{str(r.matchStatus)}
            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">CCP/OPRP 分类：待企业确认</span>
          </p>
          <p><strong>作用：</strong>{str(r.effect)} · <strong>作用局限：</strong>{str(r.limit)}</p>
          <p><strong>需核查证据：</strong>{str(r.evidenceToCheck)} · <strong>确认要求：</strong>{str(r.validationPrompt)}</p>
          <p className="text-amber-800">{str(r.placementNote)}</p>
          {str(r.matchReason) && <p className="text-slate-600">{str(r.matchReason)}</p>}
          {Array.isArray(r.otherCandidateControlCodes) && strArr(r.otherCandidateControlCodes).length > 0 && (
            <p className="text-slate-500">该途径其他矩阵候选编码（未单独展开成卡）：{strArr(r.otherCandidateControlCodes).join("、")}</p>
          )}
        </div>
      )}

      {s.suggestionType === "EVIDENCE_GAP" && (
        <div className="mt-1.5 rounded bg-amber-50 p-2 text-amber-950">
          <p>{str(r.reason)}</p>
          {strArr(r.manualReviewPrompts).length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {strArr(r.manualReviewPrompts).map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          )}
        </div>
      )}

      <p className="mt-2 leading-relaxed text-slate-700">{s.rationale}</p>

      <div className="mt-2 rounded bg-amber-50/80 p-2 text-slate-800">
        <p className="font-medium text-amber-950">适用限制（{s.limitations.length} 条）</p>
        <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
          {s.limitations.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
      </div>

      <details className="mt-2 text-slate-700">
        <summary className="cursor-pointer text-teal-800">
          查看依据（{s.basis.length}）、假设、缺证信息（{s.missingFacts.length}）与知识版本
        </summary>
        <div className="mt-1 space-y-2 rounded bg-white p-2">
          <div>
            <p className="font-medium">依据来源</p>
            <ul className="mt-0.5 space-y-1">
              {s.basis.map((b, i) => (
                <li key={i}>
                  [{b.sourceType}]{b.code ? ` ${b.code}` : ""} {b.title}
                  {b.locator ? <span className="block pl-4 text-slate-500">定位：{b.locator}</span> : null}
                </li>
              ))}
            </ul>
          </div>
          {s.missingFacts.length > 0 && (
            <div>
              <p className="font-medium">待补事实/证据</p>
              <ul className="mt-0.5 list-disc pl-4">
                {s.missingFacts.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
            </div>
          )}
          {s.assumptions.length > 0 && (
            <div>
              <p className="font-medium">假设</p>
              <ul className="mt-0.5 list-disc pl-4">
                {s.assumptions.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
            </div>
          )}
          <p className="text-slate-500">
            建议绑定知识版本：{s.knowledgeVersion} · 规则版本：{s.ruleVersion} · 生成时间：{fmtTime(s.generatedAt)}
          </p>
        </div>
      </details>

      {s.latestDecision && (
        <div className="mt-2 rounded bg-white p-2 text-slate-700">
          <p>
            最近一次决策：
            <strong>{suggestionStatusLabels[s.latestDecision.decision] ?? s.latestDecision.decision}</strong>
            {s.latestDecision.reason ? ` · 理由：${s.latestDecision.reason}` : "（未附理由）"}
          </p>
          {s.latestDecision.modifiedContent && (
            <details className="mt-1">
              <summary className="cursor-pointer text-teal-700">查看修改后采纳的内容</summary>
              <pre className="mt-1 max-h-40 overflow-auto rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(s.latestDecision.modifiedContent, null, 2)}</pre>
            </details>
          )}
          <p className="mt-0.5 text-[11px] text-slate-500">
            操作时间：{fmtTime(s.latestDecision.operatedAt)} · 本建议累计 {s.decisionCount} 次决策记录（只追加保留，PENDING 为无最新决策时的派生状态）
          </p>
        </div>
      )}

      <div className="mt-3 border-t border-slate-200 pt-2">
        {!canDecide ? (
          <p className="text-slate-500">当前修订只读（非 DRAFT），不能新增或更改决策。</p>
        ) : isSuperseded ? (
          <p className="text-slate-500">该建议已被新建议替代，请在新版本建议上作出企业决策；上方历史决策仅作追溯保留。</p>
        ) : (
          <>
            <label className="block text-slate-700">
              处理理由（采纳可选填；修改后采纳、不采纳、暂缓、需补充信息必填，至少 2 字）：
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="例如：结合供应商批次检测与原料规格，决定采纳 / 不采纳的理由"
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5"
              />
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => submitDirect("ACCEPTED")}
                className="rounded bg-emerald-700 px-2.5 py-1 text-white hover:bg-emerald-800 disabled:bg-slate-300"
              >
                采纳
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={modifyOpen ? () => setModifyOpen(false) : openModify}
                className="rounded bg-teal-700 px-2.5 py-1 text-white hover:bg-teal-800 disabled:bg-slate-300"
              >
                修改后采纳
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => submitDirect("REJECTED")}
                className="rounded border border-red-300 bg-white px-2.5 py-1 text-red-700 hover:bg-red-50 disabled:text-slate-400"
              >
                不采纳
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => submitDirect("DEFERRED")}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100 disabled:text-slate-400"
              >
                暂缓
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => submitDirect("NEEDS_MORE_INFORMATION")}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100 disabled:text-slate-400"
              >
                需补充信息
              </button>
            </div>

            {modifyOpen && (
              <div className="mt-2 rounded border border-teal-200 bg-white p-2">
                <p className="text-[11px] text-slate-600">
                  请编辑将写入草稿的 JSON 对象（原建议 result 会保留在审计上下文，不会被覆盖）：
                </p>
                <textarea
                  aria-label="修改后采纳内容 JSON"
                  rows={6}
                  value={modifiedText}
                  onChange={(e) => setModifiedText(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 p-2 font-mono text-[11px]"
                />
                <div className="mt-1 flex gap-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={submitModify}
                    className="rounded bg-teal-700 px-2.5 py-1 text-white disabled:bg-slate-300"
                  >
                    确认提交修改后采纳
                  </button>
                  <button type="button" onClick={() => setModifyOpen(false)} className="text-slate-600 underline">收起</button>
                </div>
              </div>
            )}
            {cardError && <p role="alert" className="mt-2 text-red-700">{cardError}</p>}
          </>
        )}
      </div>
    </div>
  );
}
