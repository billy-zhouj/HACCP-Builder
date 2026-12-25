"use client";

import { useEffect, useState } from "react";
import TemplateDocsEditor, { type GeneratedSop } from "@/components/TemplateDocsEditor";
import { SOP_TEMPLATES } from "@/lib/sopTemplates";
import GuidancePanel from "@/components/GuidancePanel";

const AVAILABLE = SOP_TEMPLATES.filter((t) => t.category === "food_safety").map((t) => ({
  key: t.key,
  title: t.title,
  category: t.category,
}));

export default function SopsPage({ params }: { params: { id: string } }) {
  const [generated, setGenerated] = useState<GeneratedSop[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    const res = await fetch(`/api/plans/${params.id}?include=sops`);
    if (!res.ok) throw new Error("load failed");
    const plan = await res.json();
    setGenerated((plan.sops ?? []).filter((s: GeneratedSop) => AVAILABLE.some((a) => a.key === s.templateKey)));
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
      <h1 className="text-2xl font-bold text-slate-900">运行 SOP 与 SC 管理制度</h1>
      <p className="mt-1 text-sm text-slate-600">
        危害相关与产品安全操作规程，以及中国 SC 生产许可管理制度。在此生成或编辑的文档，导出 Word 时统一汇入第 10 章「食品安全 SOP」。
      </p>
      <div className="mt-3">
        <GuidancePanel title="为什么这里有两类文体？建议这样选">
          <p>
            本页上半部分（前三组）是<strong>现场操作 SOP</strong>（步骤 + 表单记录：检验、接收、过敏原声明、追溯、验证与纠偏）；
            最后一组单独列出的是<strong>中国 SC 食品生产许可 11 项管理制度</strong>（面向许可申报/监管的条款体制度文本），其中多项与上方操作 SOP 或 GMP 页制度同主题。
          </p>
          <p className="mt-1">
            <strong>建议原则</strong>：同一事项选一份主文件或合并成一份（操作版 + 制度版二选一，或明确“制度管原则、SOP 管步骤”并统一时限/频次）。
            过敏原控制计划会按各产品配方自动生成过敏原声明；召回计划正文与模拟召回记录请优先在
            <a href={`/plans/${params.id}/recall`} className="mx-1 font-medium text-brand-700 underline">「召回计划」页 →</a>
            维护；卫生与前提方案见
            <a href={`/plans/${params.id}/gmp`} className="ml-1 font-medium text-brand-700 underline">「3. GMP 与前提方案」页 →</a>。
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
          water_potability: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页的“SSOP 01 水（冰）安全”' }],
          supplier_verification: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页的“供应商与供货商资质审定程序”' }],
          vendor_guarantee_coa: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页供方准入程序' }],
          sc_04_self_inspection: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页的“内部审核程序”' }],
          sc_05_personnel_health_training: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页培训方案与 SSOP 07' }],
          sc_06_recall: [
            { href: `/plans/${params.id}/recall`, label: '打开专门的「召回计划」页（推荐主入口）' },
          ],
          sc_08_job_responsibilities: [{ href: `/plans/${params.id}/gmp`, label: '查看 GMP 页岗位说明书与组织架构' }],
        }}
      />
    </div>
  );
}
