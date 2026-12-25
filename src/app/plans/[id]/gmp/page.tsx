"use client";

import { useEffect, useState } from "react";
import TemplateDocsEditor, { type GeneratedSop } from "@/components/TemplateDocsEditor";
import { SOP_TEMPLATES } from "@/lib/sopTemplates";
import GuidancePanel from "@/components/GuidancePanel";

const AVAILABLE = SOP_TEMPLATES.filter((t) => t.category === "gmp").map((t) => ({
  key: t.key,
  title: t.title,
  category: t.category,
}));

export default function GmpPage({ params }: { params: { id: string } }) {
  const [generated, setGenerated] = useState<GeneratedSop[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    const res = await fetch(`/api/plans/${params.id}?include=sops`);
    if (!res.ok) throw new Error("load failed");
    const plan = await res.json();
    const sops = (plan.sops ?? []).filter((s: GeneratedSop) => AVAILABLE.some((a) => a.key === s.templateKey));
    setGenerated(sops);
    setLoading(false);
  }

  useEffect(() => {
    load().catch(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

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

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">GMP 与前提方案</h1>
      <p className="mt-1 text-sm text-slate-600">
        前提方案（PRP/GMP）与卫生标准操作程序（SSOP）基础文件。在此生成或编辑的文档，导出 Word 时统一汇入第 5 章「GMP 与前提方案」。
      </p>
      <div className="mt-3">
        <GuidancePanel title="这一页放什么、和「SOP」页怎么分工？">
          <p>
            本页放<strong>前提条件与卫生基础管理</strong>：8 项 SSOP（卫生操作规范）、厂房设备仓储与计量、供应商准入与包材防护、组织岗位培训、内审与管理评审。
            同一事项跨页重复（如水质、供应商准入、内审/自查、培训与健康）已在每条模板下方用黄色「取舍提示」说明，选定一份主文件即可，不必全部生成。
          </p>
          <p className="mt-1">
            操作步骤与表单类（怎么检验、怎么收货、批号怎么编、CCP 偏离怎么纠）以及中国 SC 生产许可 11 项管理制度，请见
            <a href={`/plans/${params.id}/sops`} className="ml-1 font-medium text-brand-700 underline">「12. 运行 SOP 与 SC 管理制度」页 →</a>。
          </p>
        </GuidancePanel>
      </div>
      <TemplateDocsEditor
        available={AVAILABLE}
        generated={generated}
        onGenerate={generate}
        onSave={save}
        onDelete={remove}
        linksByKey={{
          ssop_01_water: [{ href: `/plans/${params.id}/sops`, label: '对照 SOP 页的“水质可饮用性与年度检测 SOP”' }],
          vendor_qualification: [{ href: `/plans/${params.id}/sops`, label: '对照 SOP 页的“供应链验证方案 / CoA SOP”' }],
          gmp_07_internal_audit: [{ href: `/plans/${params.id}/sops`, label: '对照 SOP 页的“SC 04 自查制度”' }],
          personnel_training: [{ href: `/plans/${params.id}/sops`, label: '对照 SOP 页的“SC 05 健康与培训制度”' }],
        }}
      />
    </div>
  );
}
