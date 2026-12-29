"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PrefillBundle } from "@/modules/professional/facts/prefill";

type Payload = PrefillBundle & {
  existing: { products: number; steps: number; ingredients: number; facility: string | null };
};

export default function PrefillBar({ planId, variant }: { planId: string; variant: "facility" | "products" }) {
  const router = useRouter();
  const [data, setData] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(`/api/plans/${planId}/prefill`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setMessage("提取信息读取失败，请刷新。"); });
    return () => { alive = false; };
  }, [planId]);

  if (!data) return null;
  const facilityCount = Object.keys(data.facility).length;
  const productCount = Object.keys(data.product).length;
  const total = facilityCount + productCount + data.ingredients.length + data.steps.length;
  if (total === 0 && !data.notes.length) return null;

  async function apply() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/plans/${planId}/prefill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apply: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(json?.error || "预填失败");
      const a = json.applied || {};
      const parts = [
        a.facility?.length ? `企业概况 ${a.facility.length} 项` : "",
        a.product?.length ? `产品字段` : "",
        a.ingredients ? `原料 ${a.ingredients} 项` : "",
        a.steps ? `工序 ${a.steps} 项` : "",
      ].filter(Boolean);
      setMessage(parts.length ? `已带入可编辑草稿：${parts.join("、")}。请逐项核对后保存。` : "没有新的空字段需要带入（已存在的内容不会被覆盖）。");
      window.dispatchEvent(new Event("prefill-applied"));
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "预填失败");
    } finally {
      setBusy(false);
    }
  }

  const sources = [
    ...Object.entries(data.facility).map(([k, c]) => ({ label: `企业概况 · ${k}`, ...c })),
    ...Object.entries(data.product).map(([k, c]) => ({ label: `产品 · ${k}`, ...c })),
    ...data.ingredients.map((c) => ({ label: "原辅料", ...c })),
    ...data.steps.map((c) => ({ label: "工序", ...c })),
  ];

  return (
    <section className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-sm text-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-teal-900">从已上传资料识别到的基础事实（待企业核实）</h2>
          <p className="mt-1 text-xs text-slate-700">
            产品：{data.product.name?.value || "未识别"} · 原辅料 {data.ingredients.length} 项 · 包装材料 {data.product.packagingType?.value ? "已识别" : "未识别"} · 工序 {data.steps.length} 项 · 企业概况可填 {facilityCount} 项
          </p>
        </div>
        {total > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={apply}
            className="rounded-md bg-teal-800 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-900 disabled:opacity-50"
          >
            {busy ? "带入中…" : variant === "facility" ? "把空字段带入企业概况" : "一键带入产品、原料与工序"}
          </button>
        )}
      </div>
      {variant === "facility" && facilityCount === 0 && (
        <p className="mt-2 text-xs text-slate-600">
          资料中未识别到企业名称或地址，本页请手动填写；已识别的产品、原料与工序可在「4. 产品」页一键带入。
        </p>
      )}
      {message && <p role="status" className="mt-2 text-xs font-medium text-teal-900">{message}</p>}
      <details className="mt-2 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium text-teal-900">查看来源定位与核对提示（{sources.length} 项事实）</summary>
        <ul className="mt-2 max-h-64 space-y-1 overflow-auto border-t border-teal-200 pt-2">
          {sources.map((s, i) => (
            <li key={i}>
              <b>{s.label}</b> · {s.value.length > 100 ? s.value.slice(0, 100) + "…" : s.value}
              {s.source.locator && <span className="ml-1 text-slate-500">（{s.source.series} V{s.source.revision} · {s.source.locator}）</span>}
            </li>
          ))}
        </ul>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {data.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
        <p className="mt-2 text-amber-800">未带入：{data.excludedJudgments.join("、")}。</p>
      </details>
    </section>
  );
}
