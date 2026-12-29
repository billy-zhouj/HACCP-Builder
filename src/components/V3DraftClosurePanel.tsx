"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type IssueItem = {
  code: string;
  level: "ACTION" | "WARNING" | "INFO";
  title: string;
  detail: string;
  count: number;
  suggestionIds?: string[];
  targetSlug?: string;
};

type DraftFactItem = {
  suggestionId: string;
  status: string;
  summary: string;
  source: string | null;
  isKnowledgeStale: boolean;
  updatedAt: string;
};

type OverviewDto = {
  planId: string;
  planName: string;
  entryMode: string;
  viewMode: "DRAFT" | "READONLY_REVISION" | "NO_DRAFT";
  currentKnowledgeVersion: string;
  currentRuleVersion: string;
  revision: { id: string; revisionNumber: number; status: string; isDraft: boolean; readOnlyReason: string | null } | null;
  revisions: Array<{
    id: string; revisionNumber: number; status: string; isDraft: boolean; isFrozen: boolean;
    frozenAt: string | null; snapshotSha256: string | null;
  }>;
  draftFacts: DraftFactItem[];
  consistency: {
    suggestionStats: {
      activeSuggestionCount: number;
      supersededCount: number;
      pendingActiveCount: number;
      pendingByType: Record<string, number>;
    };
    factStats: {
      totalDraftFacts: number;
      confirmedFactCount: number;
      nonConfirmedFactCount: number;
      confirmedByKind: Record<string, number>;
    };
    syncState: "IN_SYNC" | "NEEDS_SYNC" | "READONLY" | "NO_DRAFT";
    issues: IssueItem[];
    issueCounts: { action: number; warning: number; info: number };
  };
  materializationPreview: {
    summary: { skippedCount: number; pendingWriteCount: number; createdCount: number; updatedCount: number };
    items: Array<{ suggestionId: string; suggestionType: string; outcome: string; reason?: string }>;
  } | null;
  snapshotSummary: {
    snapshotSha256: string | null;
    frozenAt: string | null;
    productCount: number;
    processStepCount: number;
    hazardCount: number;
    confirmedSuggestionFactCount: number;
    adoptedItemsPreview: Array<{ suggestionId: string; summary: string }>;
  } | null;
  hazardSummary: {
    productCount: number;
    processStepCount: number;
    totalHazards: number;
    v3MaterializedHazardCount: number;
    pendingSlHazardCount: number;
    significantCount: number;
  } | null;
  boundaries: string[];
};

export const V3_DRAFT_CHANGED_EVENT = "v3:draft-facts-changed";

function notifyDraftChanged(planId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(V3_DRAFT_CHANGED_EVENT, { detail: { planId } }));
  }
}

function flashKey(planId: string) {
  return `v3.draftClosure.flash.${planId}`;
}

function readFlash(planId: string): string | null {
  try {
    const v = window.sessionStorage.getItem(flashKey(planId));
    if (v) window.sessionStorage.removeItem(flashKey(planId));
    return v;
  } catch {
    return null;
  }
}

function writeFlash(planId: string, message: string) {
  try {
    window.sessionStorage.setItem(flashKey(planId), message);
  } catch {
    // sessionStorage may be unavailable; non-fatal.
  }
}

const KIND_LABELS: Record<string, string> = {
  HAZARD_CANDIDATE: "危害候选",
  SIGNIFICANCE_ASSESSMENT: "显著性评估",
  CONTROL_RECOMMENDATION: "控制措施",
  EVIDENCE_GAP: "证据缺口",
};

export default function V3DraftClosurePanel({ planId }: { planId: string }) {
  const [overview, setOverview] = useState<OverviewDto | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null);
  const selectedRevisionRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [allowUnconfirmedFacts, setAllowUnconfirmedFacts] = useState(false);
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);
  const [isReviewExportPage, setIsReviewExportPage] = useState(false);

  const load = useCallback(
    async (revisionId?: string | null) => {
      const targetRev = revisionId !== undefined ? revisionId : selectedRevisionRef.current;
      const qs = targetRev ? `?revisionId=${encodeURIComponent(targetRev)}` : "";
      const res = await fetch(`/api/plans/${planId}/draft-closure${qs}`, { cache: "no-store" }).catch(() => null);
      if (!res || !res.ok) {
        const data = res ? await res.json().catch(() => ({})) : {};
        setError(data?.error ? `草稿闭环概览加载失败：${data.error}` : "草稿闭环概览加载失败（可能是无读取权限或会话过期），可刷新页面重试。");
        setLoading(false);
        return;
      }
      const data = (await res.json()) as OverviewDto;
      setOverview(data);
      selectedRevisionRef.current = revisionId === undefined ? null : revisionId;
      setSelectedRevisionId(selectedRevisionRef.current);
      setError("");
      setLoading(false);
    },
    [planId],
  );

  useEffect(() => {
    load(null);
    const f = readFlash(planId);
    if (f) setNotice(f);
    if (window.location.pathname.endsWith("/review-export")) {
      setIsReviewExportPage(true);
      setExpanded(true);
    }

    const onDraftChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ planId?: string }>).detail;
      if (!detail?.planId || detail.planId === planId) load();
    };
    const onFocus = () => load();
    window.addEventListener(V3_DRAFT_CHANGED_EVENT, onDraftChanged);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener(V3_DRAFT_CHANGED_EVENT, onDraftChanged);
      window.removeEventListener("focus", onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId, load]);

  async function handleMaterialize() {
    if (busyAction) return;
    setBusyAction("materialize");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/plans/${planId}/draft-closure/materialize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revisionId: null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(`同步未成功：${data?.error ?? `HTTP ${res.status}`}`);
        if (data?.code === "REVISION_NOT_DRAFT") await load(null);
        return;
      }
      const ac = data.materialization?.appliedCounts ?? {};
      const wrote =
        (ac.dbCreatedHazardRows ?? 0) + (ac.dbUpdatedHazardRows ?? 0) + (ac.dbDeletedHazardRows ?? 0) > 0;
      const msg =
        `已同步到计划危害/控制草稿：新建危害 ${ac.dbCreatedHazardRows ?? 0} 行、更新 ${ac.dbUpdatedHazardRows ?? 0} 行、` +
        `撤回未修改物化行 ${ac.dbDeletedHazardRows ?? 0} 行。未改动 CCP 管理方式、判定树作答与关键限值；S/L 待评价项请继续核对。`;
      if (wrote) {
        writeFlash(planId, msg);
        window.location.reload();
        return;
      }
      setNotice(msg);
      await load(null);
      notifyDraftChanged(planId);
    } catch {
      setError("同步请求网络异常，请检查网络后重试。");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFreeze() {
    if (busyAction || !overview?.revision?.isDraft) return;
    const rev = overview.revision;
    const ok = window.confirm(
      `确定将当前草稿 Rev.${rev.revisionNumber} 冻结为只读技术快照检查点吗？\n\n` +
      `· 冻结后本版建议与采纳项不可再改，系统会自动创建 Rev.${rev.revisionNumber + 1} 草稿并继承未拒绝的草稿采纳项；\n` +
      `· 这属于技术版本快照管理，不代表企业内部复核批准或控制措施验证通过；\n` +
      `· 冻结操作需要组织的“计划冻结”权限（AUTHOR 编制人角色本身无此权限，若返回权限错误会如实显示）。`,
    );
    if (!ok) return;
    setBusyAction("freeze");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/plans/${planId}/revisions/${rev.id}/freeze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowUnconfirmedFacts }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.code === "FACTS_UNRESOLVED") {
          setError(`${data.error}。如确认要在包含未决字段事实的情况下建立检查点，可勾选下方“允许带未决字段事实冻结”后重试。`);
        } else {
          setError(`冻结未完成：${data?.error ?? `HTTP ${res.status}`}`);
        }
        return;
      }
      writeFlash(
        planId,
        `已冻结 Rev.${rev.revisionNumber} 只读快照检查点，并生成新的工作草稿（非拒绝的建议采纳项已继承至新草稿）。`,
      );
      notifyDraftChanged(planId);
      window.location.reload();
    } catch {
      setError("冻结请求网络异常，请检查网络后重试。");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResetFromSelected() {
    if (busyAction || !overview?.revision || overview.revision.isDraft || !overview.snapshotSummary) return;
    const srcRev = overview.revision;
    if (
      !window.confirm(
        `⚠️ 危险操作确认：将从 Rev.${srcRev.revisionNumber} 的冻结快照恢复当前工作草稿。\n\n` +
        `这会替换当前工作草稿下的产品、工序、危害、团队、供应商、SOP、召回等子表及当前草稿修订的 FieldFact 基线（旧快照版本本身不受影响）。` +
        `自该快照之后新录入、但未保存在目标快照中的内容将从当前草稿中移除。\n\n请确认已完成必要备份或无需保留这些后续改动。`,
      )
    ) {
      return;
    }
    setBusyAction("reset");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/plans/${planId}/revisions/${srcRev.id}/reset-draft`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(`恢复草稿未完成：${data?.error ?? `HTTP ${res.status}`}`);
        return;
      }
      writeFlash(
        planId,
        `已从 Rev.${srcRev.revisionNumber} 冻结快照恢复当前工作草稿。建议重新核对草稿一致性，并在需要时重新同步已采纳建议。`,
      );
      notifyDraftChanged(planId);
      window.location.reload();
    } catch {
      setError("恢复草稿请求网络异常，请检查网络后重试。");
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
        正在加载新建计划草稿闭环状态…
      </div>
    );
  }
  if (!overview) {
    return error ? <p role="alert" className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{error}</p> : null;
  }

  const c = overview.consistency;
  const isDraft = Boolean(overview.revision?.isDraft);
  const confirmedKindText = Object.entries(c.factStats.confirmedByKind)
    .map(([k, n]) => `${KIND_LABELS[k] ?? k} ${n}`)
    .join(" · ");
  const levelStyle = (lv: IssueItem["level"]) =>
    lv === "ACTION"
      ? "border-orange-300 bg-orange-50 text-orange-950"
      : lv === "WARNING"
        ? "border-amber-200 bg-amber-50 text-amber-950"
        : "border-slate-200 bg-slate-50 text-slate-800";

  return (
    <section
      id="v3-draft-closure"
      aria-label="新建计划草稿闭环工作台"
      className="mb-6 rounded-lg border border-teal-300 bg-white shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-teal-900">新建计划 · 草稿闭环</span>
            {overview.revision ? (
              <span className={`rounded px-1.5 py-0.5 font-medium ${isDraft ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-700"}`}>
                {isDraft ? `Rev.${overview.revision.revisionNumber} DRAFT` : `查看 Rev.${overview.revision.revisionNumber} ${overview.revision.status}（只读）`}
              </span>
            ) : (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">当前无 DRAFT 草稿修订</span>
            )}
            <span className="text-slate-600">
              活动建议 {c.suggestionStats.activeSuggestionCount}（待决策 {c.suggestionStats.pendingActiveCount}） ·
              已采纳草稿项 {c.factStats.confirmedFactCount}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
            <span>
              同步状态：
              {c.syncState === "IN_SYNC" ? (
                <strong className="text-emerald-700">危害草稿与已采纳项已对齐</strong>
              ) : c.syncState === "NEEDS_SYNC" ? (
                <strong className="text-orange-700">有待同步变更</strong>
              ) : (
                "只读视图"
              )}
            </span>
            <span>·</span>
            <span>草稿危害 {overview.hazardSummary?.totalHazards ?? 0} 行（V3 物化 {overview.hazardSummary?.v3MaterializedHazardCount ?? 0} 行）</span>
            {(c.issueCounts.action > 0 || c.issueCounts.warning > 0) && (
              <span className="text-amber-800">
                · 提醒：待处理 {c.issueCounts.action} / 注意 {c.issueCounts.warning}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isDraft && c.syncState === "NEEDS_SYNC" && (
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleMaterialize}
              className="rounded bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300"
            >
              {busyAction === "materialize" ? "正在同步…" : "立即同步已采纳项"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="rounded border border-teal-300 px-3 py-1.5 font-medium text-teal-800 hover:bg-teal-50"
          >
            {expanded ? "收起闭环面板 ▲" : "展开草稿闭环面板 ▼"}
          </button>
        </div>
      </div>

      {(error || notice) && (
        <div className="px-4 pb-2 text-xs">
          {error && <p role="alert" className="mb-2 rounded border border-red-200 bg-red-50 p-2.5 text-red-800">{error}</p>}
          {notice && <p role="status" className="rounded border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">{notice}</p>}
        </div>
      )}

      {expanded && (
        <div className="space-y-4 border-t border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-800">
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-teal-50 px-3 py-2 text-teal-950">
            <strong>全流程闭环：</strong>
            <Link href={`/plans/${planId}/hazard-analysis`} className="underline">① 危害分析页生成建议并做决策</Link>
            <span>→</span>
            <span>② 同步已采纳项到危害草稿</span>
            <span>→</span>
            <Link href={`/plans/${planId}/ccp-determination`} className="underline">③ CCP 判定</Link> /{" "}
            <Link href={`/plans/${planId}/preventive-controls`} className="underline">预防控制</Link>
            <span>→</span>
            <Link href={`/plans/${planId}/review-export`} className="underline">④ 审核导出与快照</Link>
          </div>

          {isReviewExportPage && (
            <p className="rounded-md border border-teal-200 bg-teal-50 p-2.5 leading-relaxed text-teal-950">
              <strong>导出前核对：</strong>Word 计划书导出读取当前产品危害草稿表的 S/L、显著性、理由与控制措施字段。
              若上方显示“有待同步变更”，请先点击“同步已采纳建议到危害/控制草稿”，使已采纳建议完整反映到导出的计划书中。
              未评价 S/L 与未验证措施会在文档中如实标注。
            </p>
          )}

          {!isDraft && (
            <div className="rounded-md border border-slate-300 bg-white p-3">
              <p className="font-medium text-slate-800">
                正在查看历史只读视图（Rev.{overview.revision?.revisionNumber}，{overview.revision?.status}）
              </p>
              <p className="mt-1 text-slate-600">
                {overview.revision?.readOnlyReason ?? "非草稿修订只读查看。"}
              </p>
              <button
                type="button"
                onClick={() => { selectedRevisionRef.current = null; load(null); }}
                className="mt-2 rounded border border-teal-300 px-2.5 py-1 font-medium text-teal-800 hover:bg-teal-50"
              >
                切回当前活动草稿视图
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <p className="text-slate-500">活动建议 / 待处理</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {c.suggestionStats.activeSuggestionCount} / <span className="text-amber-700">{c.suggestionStats.pendingActiveCount}</span>
              </p>
              <p className="text-[11px] text-slate-500">另有 {c.suggestionStats.supersededCount} 条已被新版建议替代</p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <p className="text-slate-500">已采纳草稿项（CONFIRMED）</p>
              <p className="mt-1 text-lg font-bold text-emerald-800">{c.factStats.confirmedFactCount}</p>
              <p className="text-[11px] text-slate-500">{confirmedKindText || "尚无采纳项"}</p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <p className="text-slate-500">草稿危害 / 显著危害</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {overview.hazardSummary?.totalHazards ?? 0} / {overview.hazardSummary?.significantCount ?? 0}
              </p>
              <p className="text-[11px] text-slate-500">S/L 待评价危害 {overview.hazardSummary?.pendingSlHazardCount ?? 0} 条</p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <p className="text-slate-500">V3 物化危害行</p>
              <p className="mt-1 text-lg font-bold text-teal-800">{overview.hazardSummary?.v3MaterializedHazardCount ?? 0}</p>
              <p className="text-[11px] text-slate-500">带 v3 溯源标记的危害草稿行</p>
            </div>
          </div>

          {isDraft && (
            <div className="rounded-md border border-teal-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">同步已采纳建议到危害与控制草稿</h3>
                  <p className="mt-1 leading-relaxed text-slate-600">
                    把当前草稿中 CONFIRMED 的建议采纳项幂等写入产品级 Hazard 草稿（危害行、S/L、controlMethod）。
                    未采纳或改为不采纳的内容不写入；后续改为不采纳时，未被人工修改且无其他采纳来源的纯净物化行会撤回。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={handleMaterialize}
                  className="rounded bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300"
                >
                  {busyAction === "materialize" ? "正在同步…" : "同步已采纳建议到危害/控制草稿"}
                </button>
              </div>
              {overview.materializationPreview && overview.materializationPreview.items.length > 0 && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setShowSkippedDetails((v) => !v)}
                    className="text-teal-700 underline"
                  >
                    {showSkippedDetails ? "收起" : "查看"}物化预演明细（跳过 {overview.materializationPreview.summary.skippedCount} 条等）
                  </button>
                  {showSkippedDetails && (
                    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded bg-slate-50 p-2">
                      {overview.materializationPreview.items.map((it, idx) => (
                        <li key={`${it.suggestionId}-${idx}`}>
                          <span className="font-medium">[{it.outcome}]</span> {it.reason ?? "（无补充说明）"}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <h3 className="mb-2 font-semibold text-slate-900">草稿一致性与缺口核对（仅作提醒，不作内部审批门槛）</h3>
            {c.issues.length === 0 ? (
              <p className="rounded bg-emerald-50 p-2.5 text-emerald-900">当前未发现草稿一致性提醒项。</p>
            ) : (
              <ul className="space-y-2">
                {c.issues.map((issue) => (
                  <li key={issue.code} className={`rounded-md border p-3 ${levelStyle(issue.level)}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        <span className="mr-2 rounded bg-white/70 px-1.5 py-0.5 text-[10px]">
                          {issue.level === "ACTION" ? "建议先处理" : issue.level === "WARNING" ? "请核对" : "提示"}
                        </span>
                        {issue.title}（{issue.count}）
                      </p>
                      {issue.targetSlug && (
                        <Link
                          href={`/plans/${planId}/${issue.targetSlug}`}
                          className="font-medium underline"
                        >
                          前往核对 →
                        </Link>
                      )}
                    </div>
                    <p className="mt-1 leading-relaxed">{issue.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {isDraft ? (
            <div className="rounded-md border border-slate-200 bg-white p-3">
              <h3 className="font-semibold text-slate-900">技术快照检查点（冻结与版本回溯）</h3>
              <p className="mt-1 leading-relaxed text-slate-600">
                冻结会把当前草稿产品/工序/危害等子表、fieldFacts（含已采纳的 v3.suggestion 项）整体写入快照并置为 FROZEN 只读，随后自动生成下一版 DRAFT 草稿。
                它是技术版本管理手段，系统不管企业内部复核人或批准人。角色权限不足时后端会返回明确错误提示。
              </p>
              <label className="mt-2 flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={allowUnconfirmedFacts}
                  onChange={(e) => setAllowUnconfirmedFacts(e.target.checked)}
                />
                允许带未决字段事实冻结（仅在包含非 V3 的 PENDING/CONFLICTED 字段事实且确认保留时勾选）
              </label>
              <div className="mt-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={handleFreeze}
                  className="rounded bg-slate-800 px-3.5 py-1.5 font-semibold text-white hover:bg-slate-900 disabled:bg-slate-300"
                >
                  {busyAction === "freeze" ? "正在冻结…" : `冻结 Rev.${overview.revision?.revisionNumber} 并新建下一版草稿`}
                </button>
              </div>
            </div>
          ) : (
            overview.snapshotSummary && (
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <h3 className="font-semibold text-slate-900">Rev.{overview.revision?.revisionNumber} 冻结快照内容（只读）</h3>
                <p className="mt-1 text-slate-600">
                  产品 {overview.snapshotSummary.productCount} 项 · 工序 {overview.snapshotSummary.processStepCount} 个 ·
                  危害 {overview.snapshotSummary.hazardCount} 条 · 快照内已采纳建议项 {overview.snapshotSummary.confirmedSuggestionFactCount} 条 ·
                  摘要哈希 {overview.snapshotSummary.snapshotSha256?.slice(0, 12)}…
                </p>
                {overview.snapshotSummary.adoptedItemsPreview.length > 0 && (
                  <ul className="mt-2 max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-slate-700">
                    {overview.snapshotSummary.adoptedItemsPreview.map((it) => (
                      <li key={it.suggestionId}>{it.summary}</li>
                    ))}
                  </ul>
                )}
                {overview.revisions.some((r) => r.isFrozen && r.id === overview.revision?.id) && (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleResetFromSelected}
                    className="mt-3 rounded border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:text-slate-400"
                  >
                    {busyAction === "reset" ? "正在恢复…" : `从此快照恢复当前工作草稿（重置当前草稿子表）`}
                  </button>
                )}
              </div>
            )
          )}

          {overview.draftFacts.length > 0 && (
            <details className="rounded-md border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer font-semibold text-slate-800">
                当前查看修订的草稿采纳项明细（{overview.draftFacts.filter((f) => f.status === "CONFIRMED").length} 条 CONFIRMED / 共 {overview.draftFacts.length} 条）
              </summary>
              <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                {overview.draftFacts.map((f) => (
                  <li key={f.suggestionId} className="rounded bg-slate-50 px-2 py-1">
                    <span className={`mr-2 rounded px-1 text-[10px] ${f.status === "CONFIRMED" ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-700"}`}>
                      {f.status}
                    </span>
                    {f.summary}
                    {f.isKnowledgeStale && <span className="ml-2 text-orange-700">（知识版本已更新）</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-[11px] text-slate-600">
            <label className="flex items-center gap-2">
              查看历史修订/快照：
              <select
                aria-label="草稿闭环面板选择查看修订"
                value={selectedRevisionId ?? ""}
                onChange={(e) => {
                  const v = e.target.value || null;
                  selectedRevisionRef.current = v;
                  load(v);
                }}
                className="rounded border border-slate-300 bg-white px-2 py-1"
              >
                <option value="">当前活动草稿（默认）</option>
                {overview.revisions.map((r) => (
                  <option key={r.id} value={r.id}>
                    Rev.{r.revisionNumber}（{r.status}{r.isDraft ? "" : " · 只读"}）
                  </option>
                ))}
              </select>
            </label>
            <span>知识库版本 {overview.currentKnowledgeVersion} · 规则版本 {overview.currentRuleVersion}</span>
          </div>

          <ul className="list-disc space-y-1 pl-5 text-[11px] leading-relaxed text-slate-500">
            {overview.boundaries.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
