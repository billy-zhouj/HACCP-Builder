"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { evaluateDecisionTree, toAnswers } from "@/domain/ccp/ccpDecisionTree";
import { controlWarnings, modeFor, modeNames, type ControlFields } from "@/domain/screening/planControls";
import HaccpPlanExtrasForm from "@/components/HaccpPlanExtrasForm";
import { TEMPLATE_DISCLAIMER } from "@/domain/plan/haccpPlanExtras";

interface PlanSummary {
  id: string;
  name: string;
  products: { id: string; name: string; processSteps: { name: string; hazards: (ControlFields & { id: string; description: string })[] }[] }[];
  sops: { id: string; title: string }[];
  recallContacts: { id: string }[];
  mockRecallRecords: { id: string }[];
  haccpTeamMembers: { id: string }[];
}

function ReviewExportInner({ params }: { params: { id: string } }) {
  const searchParams = useSearchParams();
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  async function load() {
    const p = await fetch(`/api/plans/${params.id}?include=sops`, { cache: "no-store" }).then((r) => r.json());
    setPlan(p);
    setSelectedIds((p.sops ?? []).map((s: { id: string }) => s.id));
    setLoading(false);
  }

  useEffect(() => {
    load();
    if (searchParams.get("unlocked")) setMessage("可直接下载当前版本。");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  if (loading || !plan) return <p className="text-sm text-slate-500">加载中…</p>;

  const reviews = plan.products.flatMap(p => p.processSteps.flatMap(s => s.hazards.map(h => ({
    id: h.id, text: `${p.name} / ${s.name}：${h.description}`,
    mode:modeFor(h), notes:controlWarnings(h),
    state: evaluateDecisionTree(toAnswers(h)).controlStatus,
  }))));
  const unresolved = reviews.filter(r => r.state === "UNCONTROLLED");
  const pending = reviews.filter(r => r.state === "PENDING_DOWNSTREAM");
  const totalHazards = plan.products.reduce((sum, p) => sum + p.processSteps.reduce((s, st) => s + st.hazards.length, 0), 0);
  const checks = reviews.filter(r=>r.notes.length);

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">审核与导出</h1>
      <p className="mt-1 text-sm text-slate-600">{plan.name} 的摘要与导出选项。</p>

      {message && <p className="mt-3 rounded-md border border-brand-200 bg-brand-50 p-2 text-sm text-brand-800">{message}</p>}

      <p className="my-3 text-sm">以下核对提示不限制导出。企业可保留原判断；未评价与信息不足会在文档中标明。</p>
      {checks.length>0 && <details className="my-3 rounded bg-amber-50 p-4">
        <summary>建议核对的危害：{checks.length} 项</summary>
        <ul>{checks.map(r=><li key={r.id}>{r.text} · {modeNames[r.mode]}：{r.notes.join('；')}</li>)}</ul>
      </details>}
      {unresolved.length > 0 && (
        <section role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-red-900">
          <strong>判断树提示危害未受控：{unresolved.length} 项。建议优先核实控制缺口，调整工艺或产品后重新分析。</strong>
          <ul>{unresolved.map(r => <li key={r.id}>{r.text}</li>)}</ul>
        </section>
      )}
      {pending.length > 0 && (
        <details className="mt-4 rounded-lg bg-amber-50 p-4 text-amber-900">
          <summary>后续控制待确认：{pending.length} 项。请逐项核实后续控制措施。</summary>
          <ul>{pending.map(r => <li key={r.id}>{r.text}</li>)}</ul>
        </details>
      )}
      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ["产品", plan.products.length],
          ["已识别危害", totalHazards],
          ...(['CCP','OPRP','PRP','PRW','OTHER','PENDING'] as const).map(mode=>[modeNames[mode]+' · 危害条目',reviews.filter(r=>r.mode===mode).length]),
          ["HACCP 团队成员", plan.haccpTeamMembers.length],
          ["已生成配套模板", plan.sops.length],
          ["召回团队成员", plan.recallContacts.length],
          ["已记录模拟召回", plan.mockRecallRecords.length],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border border-slate-200 bg-white p-4 text-center">
            <p className="text-2xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </dl>

      {/* 1. 独立 HACCP 计划书导出 */}
      <div className="mt-8 rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">一、下载独立 HACCP 计划书（危害控制计划）</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          按参考蓝本《危害控制计划》独立成册编排：封面文控表 → 修改页 → 目录 → 1 颁布令 → 2 任命书 → 3 小组职责 → 4 原辅料/包材/添加剂描述 → 5 终产品描述 → 6 工艺流程与描述 → 7 危害分析工作单 → 8 危害控制计划表（CCP）→ 9 OPRP 控制表 → 10 关键限值制定依据 → 11 纠正措施程序 → 12 CCP 验证程序 → 13 PRP 与支撑文件清单。
          第 7–9 章大表采用横向 A4 页；第 11、12 章正文内嵌；第 13 章仅列出已勾选纳入的支撑文件名称，<strong>不附带各 SOP 模板全文</strong>。
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <a
            href={`/api/plans/${params.id}/export`}
            className="inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            下载 HACCP 计划书（.docx）
          </a>
          <a href={`/api/plans/${params.id}/export?kind=legacy`} className="text-xs text-slate-500 underline hover:text-slate-700">
            兼容旧版：下载全量合订本（含第 5/10 章模板全文）
          </a>
        </div>
        <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">
            计划书文控与补充信息填写（封面编号/版本/日期、成员部门职务、包材分类特性、CCP 限值依据、第 13 章勾选）
          </summary>
          <HaccpPlanExtrasForm planId={params.id} />
        </details>
      </div>

      {/* 2. 配套模板文件导出 */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">二、下载配套模板文件（独立于 HACCP 计划书）</h2>
            <p className="mt-1 text-sm text-slate-600">
              已生成 {plan.sops.length} 份配套文件。勾选要打包下载的文件，或到模板库逐份下载/继续生成新模板。
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <a href={`/plans/${params.id}/templates`} className="rounded-md border border-brand-200 px-3 py-1.5 font-semibold text-brand-700 hover:bg-brand-50">
              前往「11. 配套模板库」→
            </a>
            {plan.sops.length > 0 && (
              <a href={`/api/plans/${params.id}/export/templates`} className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50">
                一键下载全部（{plan.sops.length} 份）
              </a>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-md bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
          {TEMPLATE_DISCLAIMER}导出的汇编封面与每份文件正文前均会自动附上此声明。
        </div>

        {plan.sops.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500">尚未生成配套模板文件，可前往「11. 配套模板库（自愿选用）」按需生成（不必全部生成）。</p>
        ) : (
          <div className="mt-4">
            <div className="mb-2 flex items-center gap-4 text-xs">
              <button type="button" onClick={() => setSelectedIds(plan.sops.map((s) => s.id))} className="text-brand-700 underline">全选</button>
              <button type="button" onClick={() => setSelectedIds([])} className="text-slate-600 underline">清空选择</button>
            </div>
            <ul className="max-h-72 space-y-1.5 overflow-y-auto rounded-md border border-slate-100 p-2 text-xs">
              {plan.sops.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 rounded px-2 py-1 hover:bg-slate-50">
                  <label className="flex flex-1 items-center gap-2 text-slate-800">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={(e) =>
                        setSelectedIds((prev) => e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id))
                      }
                    />
                    {s.title}
                  </label>
                  <a href={`/api/plans/${params.id}/export/templates?sopId=${s.id}`} className="shrink-0 text-brand-700 underline">
                    单份下载
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-4">
              {selectedIds.length > 0 ? (
                <a
                  href={`/api/plans/${params.id}/export/templates?ids=${encodeURIComponent(selectedIds.join(","))}`}
                  className="inline-block rounded-md bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900"
                >
                  下载所选配套文件汇编（{selectedIds.length} 份 .docx）
                </a>
              ) : (
                <span className="inline-block rounded-md bg-slate-200 px-4 py-2 text-xs text-slate-500">请至少勾选 1 份文件</span>
              )}
            </div>
          </div>
        )}
      </div>

      <p className="mt-6 text-xs text-slate-500">直接导出当前版本，无需采纳建议或付费。</p>
    </div>
  );
}

export default function ReviewExportPage({ params }: { params: { id: string } }) {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">加载中…</p>}>
      <ReviewExportInner params={params} />
    </Suspense>
  );
}
