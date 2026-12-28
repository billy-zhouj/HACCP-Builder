"use client";

import { useCallback, useEffect, useState } from "react";
import TemplateDocsEditor, { type GeneratedSop } from "@/components/TemplateDocsEditor";
import { SOP_TEMPLATES } from "@/domain/sop/sopTemplates";
import { readHaccpPlanDocExtras } from "@/domain/plan/haccpPlanExtras";

const AVAILABLE = SOP_TEMPLATES.map((t) => ({
  key: t.key,
  title: t.title,
  category: t.category,
}));

export default function TemplateLibraryPage({ params }: { params: { id: string } }) {
  const [generated, setGenerated] = useState<GeneratedSop[]>([]);
  const [facilityProfile, setFacilityProfile] = useState<Record<string, unknown>>({});
  const [excludedPrpKeys, setExcludedPrpKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/plans/${params.id}?include=sops`, { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const plan = await res.json();
    // 传入全部已生成文档，不按页面 category 过滤，确保任何历史/自定义文档都不丢失
    setGenerated(plan.sops ?? []);
    setFacilityProfile(plan.facilityProfile ?? {});
    setExcludedPrpKeys(readHaccpPlanDocExtras(plan.facilityProfile ?? null).excludedPrpKeys ?? []);
    setLoading(false);
  }, [params.id]);

  useEffect(() => {
    load().catch(() => {
      setLoadError("加载模板库失败，请刷新页面或检查登录状态。");
      setLoading(false);
    });
  }, [load]);

  async function generate(key: string) {
    const res = await fetch(`/api/plans/${params.id}/sops`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateKey: key }),
    });
    if (!res.ok) throw new Error("generate failed");
    await load();
  }

  async function save(sopId: string, content: string, title?: string) {
    const res = await fetch(`/api/plans/${params.id}/sops/${sopId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, ...(title ? { title } : {}) }),
    });
    if (!res.ok) throw new Error("save failed");
    await load();
  }

  async function remove(sopId: string) {
    const res = await fetch(`/api/plans/${params.id}/sops/${sopId}`, { method: "DELETE" });
    if (!res.ok) throw new Error("delete failed");
    await load();
  }

  async function togglePrpInclude(templateKey: string, include: boolean) {
    const prev = excludedPrpKeys;
    const next = include ? prev.filter((k) => k !== templateKey) : Array.from(new Set([...prev, templateKey]));
    setExcludedPrpKeys(next);
    const res = await fetch(`/api/plans/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        facilityProfile: { ...facilityProfile, haccpPlanDoc: { excludedPrpKeys: next } },
      }),
    });
    if (!res.ok) {
      setExcludedPrpKeys(prev);
      throw new Error("save failed");
    }
    const updated = await res.json();
    setFacilityProfile(updated.facilityProfile ?? facilityProfile);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">配套模板库（自愿选用）</h1>
        <p className="mt-1 text-sm text-slate-600">
          原「GMP 与前提方案」「运行 SOP 与 SC 管理制度」两页的全部模板已合并于此，按业务主题统一分类，供按需自愿选择生成。
        </p>
      </div>

      <div role="note" className="rounded-lg border-2 border-amber-300 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
        <p className="font-semibold">模板使用声明：所有模板仅供参考，用户需按生产实际修改</p>
        <p className="mt-1">
          本库所有文件（含 SSOP、GMP、运行 SOP、SC 管理制度、专项计划与召回计划）均为通用参考模板，仅供企业建立食品安全管理体系时参考。
          <strong>使用企业必须结合自身生产实际、产品工艺、设备设施、原辅料特性及现行法律法规和标准逐份审核、修改、验证，并经企业内部审核与批准受控后方可执行，切勿直接照搬套用。</strong>
        </p>
        <p className="mt-1 text-xs text-amber-900">
          与 HACCP 计划书的关系：独立下载的《危害控制计划》Word 文件按 13 章蓝本编排，<strong>不把这些模板的全文塞进计划书</strong>；
          仅当您勾选“纳入第 13 章清单”时，在计划书第 13 章列出支撑文件名称。本库文件可单份下载或打包成配套汇编单独导出。
        </p>
      </div>

      {loadError && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">{loadError}</p>}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs">
        <div className="mr-2 text-sm font-semibold text-slate-800">导出与联动：</div>
        {generated.length > 0 ? (
          <a
            href={`/api/plans/${params.id}/export/templates`}
            className="rounded-md bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            下载全部已生成配套汇编（{generated.length} 份 .docx）
          </a>
        ) : (
          <span className="text-slate-400">生成任意模板后可导出配套汇编（未勾选“纳入第 13 章”的文件也会包含在全部汇编中）</span>
        )}
        <a href={`/api/plans/${params.id}/export`} className="rounded-md border border-brand-200 px-3 py-2 font-medium text-brand-700 hover:bg-brand-50">
          单独下载 HACCP 计划书 .docx
        </a>
        <a href={`/plans/${params.id}/review-export`} className="text-brand-700 underline">
          到「审核与导出」按勾选下载 / 填写文控信息 →
        </a>
        <a href={`/plans/${params.id}/recall`} className="text-slate-600 underline hover:text-brand-700">
          维护召回团队与模拟召回记录（第 11 页）→
        </a>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">正在加载模板目录与已生成文件…</p>
      ) : (
      <TemplateDocsEditor
        available={AVAILABLE}
        generated={generated}
        onGenerate={generate}
        onSave={save}
        onDelete={remove}
        singleDownloadHref={(sop) => `/api/plans/${params.id}/export/templates?sopId=${sop.id}`}
        prpExcludedKeys={excludedPrpKeys}
        onTogglePrpInclude={togglePrpInclude}
      />
      )}
    </div>
  );
}
