"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { evaluateDecisionTree, toAnswers } from "@/lib/ccpDecisionTree";

import { controlWarnings, modeFor, modeNames, type ControlFields } from '@/lib/planControls';

interface PlanSummary {
  id: string;
  name: string;
  isPaid: boolean;
  products: { id: string; name: string; processSteps: { name: string; hazards: (ControlFields & { id: string; description: string })[] }[] }[];
  sops: { id: string }[];
  recallContacts: { id: string }[];
  mockRecallRecords: { id: string }[];
  haccpTeamMembers: { id: string }[];
}

function ReviewExportInner({ params }: { params: { id: string } }) {
  const searchParams = useSearchParams();
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const p = await fetch(`/api/plans/${params.id}?include=sops`).then((r) => r.json());
    setPlan(p);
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
          ["已生成 SOP", plan.sops.length],
          ["召回团队成员", plan.recallContacts.length],
          ["已记录模拟召回", plan.mockRecallRecords.length],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border border-slate-200 bg-white p-4 text-center">
            <p className="text-2xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </dl>

      <div className="mt-8 rounded-lg border border-slate-200 bg-white p-6">
            <p className="text-sm font-semibold text-brand-700">直接导出当前版本，无需采纳建议或付费。</p>
            <a
              href={`/api/plans/${params.id}/export`}
              className="mt-3 inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              下载 .docx
            </a>
      </div>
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
