"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  readHaccpPlanDocExtras,
  MATERIAL_KIND_LABEL,
  type HaccpPlanDocExtras,
  type MaterialKind,
  type MaterialSpecFields,
  type ProductSpecFields,
  type MemberMetaFields,
} from "@/domain/plan/haccpPlanExtras";
import { modeFor, type ControlFields } from "@/domain/screening/planControls";

interface FormHazard {
  id: string;
  type: string;
  description: string;
  criticalLimit?: string | null;
}

interface FormProduct {
  id: string;
  name: string;
  order: number;
  ingredients: Array<{ id: string; name: string; functionalRole?: string | null }>;
  processSteps: Array<{ id: string; name: string; order: number; hazards: Array<FormHazard & Record<string, unknown>> }>;
}

interface FormPlan {
  facilityProfile?: Record<string, unknown>;
  haccpTeamMembers: Array<{ id: string; name: string; role?: string | null; order: number }>;
  products: FormProduct[];
  sops: Array<{ id: string; templateKey: string; title: string }>;
}

const DOC_FIELDS: Array<{ key: keyof HaccpPlanDocExtras; label: string; placeholder: string }> = [
  { key: "docNo", label: "文件编号", placeholder: "如 XXX-HACCP-2026" },
  { key: "version", label: "版本版次", placeholder: "默认 A/0" },
  { key: "preparedBy", label: "编写", placeholder: "默认 HACCP 小组" },
  { key: "reviewedBy", label: "审核", placeholder: "审核人姓名（留空显示待签署）" },
  { key: "approvedBy", label: "批准", placeholder: "批准人姓名（留空显示待签署）" },
  { key: "controlledStatus", label: "受控状态", placeholder: "默认 受控" },
  { key: "issueDate", label: "发布日期", placeholder: "如 2026-12-01" },
  { key: "effectiveDate", label: "实施日期", placeholder: "如 2026-12-19" },
  { key: "generalManager", label: "总经理签名/姓名（用于第 1、2 章签署行）", placeholder: "总经理姓名" },
];

const MATERIAL_FIELDS: Array<{ key: keyof MaterialSpecFields; label: string }> = [
  { key: "composition", label: "原辅料组成 / 包材材质结构（4.2、4.3 用）" },
  { key: "origin", label: "产地 / 来源" },
  { key: "characteristics", label: "重要特性（理化、微生物或食品接触指标）" },
  { key: "specialAttribute", label: "与食品安全相关特殊属性（过敏原、转基因、辐照等）" },
  { key: "processMethod", label: "生产与加工方式" },
  { key: "packagingDelivery", label: "包装与交付方式" },
  { key: "storage", label: "储存条件" },
  { key: "shelfLife", label: "保质期" },
  { key: "pretreatment", label: "使用前预处理" },
  { key: "acceptanceCriteria", label: "接收准则" },
];

const PRODUCT_FIELDS: Array<{ key: keyof ProductSpecFields; label: string }> = [
  { key: "origin", label: "产地 / 来源" },
  { key: "characteristics", label: "重要特性（感官、水分、理化与微生物特性）" },
  { key: "specialAttribute", label: "与食品安全相关特殊属性" },
  { key: "productionMethod", label: "生产与加工方式" },
  { key: "packagingDelivery", label: "包装与交付方式" },
  { key: "storage", label: "储存条件" },
  { key: "shelfLife", label: "保质期（留空则取产品档案保质期）" },
  { key: "distribution", label: "分销方式" },
  { key: "acceptanceCriteria", label: "接收准则" },
  { key: "pretreatment", label: "使用前预处理" },
  { key: "safetyNotes", label: "安全相关注意事项" },
  { key: "labelNotes", label: "标签说明（对应 GB 7718-2025 核对要点）" },
];

function TextField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-xs text-slate-700">
      <span className="mb-0.5 block font-medium">{label}</span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
      />
    </label>
  );
}

export default function HaccpPlanExtrasForm({ planId, onSaved }: { planId: string; onSaved?: () => void }) {
  const [plan, setPlan] = useState<FormPlan | null>(null);
  const [extras, setExtras] = useState<HaccpPlanDocExtras>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/plans/${planId}?include=sops`, { cache: "no-store" });
    if (!res.ok) throw new Error("load failed");
    const data: FormPlan = await res.json();
    setPlan(data);
    setExtras(readHaccpPlanDocExtras(data.facilityProfile ?? null));
  }, [planId]);

  useEffect(() => {
    load().catch(() => setError("补充信息加载失败，请刷新页面重试。"));
  }, [load]);

  const ccpList = useMemo(() => {
    if (!plan) return [];
    const out: Array<{ hazard: FormHazard; stepName: string; code: string }> = [];
    let n = 0;
    const products = [...plan.products].sort((a, b) => a.order - b.order);
    for (const p of products) {
      const steps = [...p.processSteps].sort((a, b) => a.order - b.order);
      for (const s of steps) {
        for (const h of s.hazards) {
          if (modeFor(h as unknown as ControlFields) === "CCP") {
            out.push({ hazard: h, stepName: `${p.name} · ${s.name}`, code: `CCP${++n}` });
          }
        }
      }
    }
    return out;
  }, [plan]);

  async function save() {
    if (!plan) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const res = await fetch(`/api/plans/${planId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facilityProfile: { ...(plan.facilityProfile ?? {}), haccpPlanDoc: extras } }),
      });
      if (!res.ok) throw new Error("save failed");
      const updated = await res.json();
      setPlan({ ...plan, facilityProfile: updated.facilityProfile ?? plan.facilityProfile });
      setMessage("已保存。重新下载 HACCP 计划书即可看到最新内容。");
      onSaved?.();
    } catch {
      setError("保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  if (!plan) {
    return error ? <p role="alert" className="p-3 text-xs text-red-600">{error}</p> : <p className="p-3 text-xs text-slate-500">正在加载文控与补充信息…</p>;
  }

  const excluded = new Set(extras.excludedPrpKeys ?? []);
  const setMaterialField = (ingId: string, key: keyof MaterialSpecFields, value: string) => {
    const cur = extras.materialSpecs?.[ingId] ?? {};
    setExtras((e) => ({
      ...e,
      materialSpecs: { ...(e.materialSpecs ?? {}), [ingId]: { ...cur, [key]: value } },
    }));
  };
  const setProductField = (pId: string, key: keyof ProductSpecFields, value: string) => {
    const cur = extras.productSpecs?.[pId] ?? {};
    setExtras((e) => ({
      ...e,
      productSpecs: { ...(e.productSpecs ?? {}), [pId]: { ...cur, [key]: value } },
    }));
  };
  const setMemberField = (mId: string, key: keyof MemberMetaFields, value: string) => {
    const cur = extras.memberMeta?.[mId] ?? {};
    setExtras((e) => ({
      ...e,
      memberMeta: { ...(e.memberMeta ?? {}), [mId]: { ...cur, [key]: value } },
    }));
  };

  const inputCls = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs";

  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      <p className="text-xs leading-relaxed text-slate-600">
        此处信息仅用于完善独立《危害控制计划》Word 的对应章节，不会改动您的危害分析结论。未填写的项目在 Word 中显示为“[待企业补充]”占位，绝不自动编造指标；系统已存的企业名、配方、产品描述、过敏原、限值和团队成员会自动带入。
      </p>

      {/* 1. 封面文控 */}
      <details open className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">封面文控信息（文件编号、版本、编审批、日期、总经理签署）</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {DOC_FIELDS.map((f) => (
            <TextField
              key={f.key}
              label={f.label}
              placeholder={f.placeholder}
              value={String(extras[f.key] ?? "")}
              onChange={(v) => setExtras((e) => ({ ...e, [f.key]: v }))}
            />
          ))}
        </div>
      </details>

      {/* 2. 第 13 章清单 */}
      <details className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">
          第 13 章「PRP 与支撑文件清单」纳入范围（默认纳入全部已生成模板，共 {plan.sops.length} 份）
        </summary>
        {plan.sops.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">尚未在模板库生成任何配套文件。</p>
        ) : (
          <div className="mt-2 space-y-1.5 text-xs">
            {plan.sops.map((s) => (
              <label key={s.id} className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={!excluded.has(s.templateKey)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? Array.from(excluded).filter((k) => k !== s.templateKey)
                      : Array.from(new Set([...Array.from(excluded), s.templateKey]));
                    setExtras((prev) => ({ ...prev, excludedPrpKeys: next }));
                  }}
                />
                {s.title}
              </label>
            ))}
          </div>
        )}
      </details>

      {/* 3. 成员职务部门 */}
      <details className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">3.1 食品安全小组岗位职责补充（行政职务 / 组内职务 / 所在部门）</summary>
        {plan.haccpTeamMembers.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">尚未添加团队成员，请先在「2. HACCP 团队」页添加。</p>
        ) : (
          <div className="mt-3 space-y-3">
            {plan.haccpTeamMembers.map((m) => {
              const mm = extras.memberMeta?.[m.id] ?? {};
              return (
                <div key={m.id} className="grid grid-cols-1 gap-2 rounded border border-slate-200 bg-white p-2 sm:grid-cols-4">
                  <div className="text-xs font-semibold text-slate-800 sm:pt-5">{m.name}</div>
                  <input className={inputCls} placeholder={`行政职务（默认 ${m.role || "待补充"}）`} value={mm.adminRole ?? ""} onChange={(e) => setMemberField(m.id, "adminRole", e.target.value)} />
                  <input className={inputCls} placeholder="组内职务（如 组长/组员）" value={mm.teamRole ?? ""} onChange={(e) => setMemberField(m.id, "teamRole", e.target.value)} />
                  <input className={inputCls} placeholder="所在部门（如 品控部）" value={mm.department ?? ""} onChange={(e) => setMemberField(m.id, "department", e.target.value)} />
                </div>
              );
            })}
          </div>
        )}
      </details>

      {/* 4. 原料/包材/添加剂 */}
      <details className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">第 4 章 原辅料 / 食品接触包装材料 / 食品添加剂特性表（按类别与细项完善）</summary>
        {plan.products.every((p) => p.ingredients.length === 0) ? (
          <p className="mt-2 text-xs text-slate-500">尚未在「7. 配方」页录入原料/包材。录入后会自动出现在第 4 章（包材未在配方录入时也可在此提示中查看）。</p>
        ) : (
          <div className="mt-3 space-y-2">
            {plan.products.map((p) => (
              <div key={p.id} className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">所属产品：{p.name}</div>
                {p.ingredients.map((ing) => {
                  const spec = extras.materialSpecs?.[ing.id] ?? {};
                  return (
                    <details key={ing.id} className="rounded border border-slate-200 bg-white p-2">
                      <summary className="cursor-pointer text-xs text-slate-800">
                        {ing.name} — 当前类别：{spec.kind ? MATERIAL_KIND_LABEL[spec.kind] : "自动识别（点击展开确认/修改）"}
                      </summary>
                      <div className="mt-2">
                        <label className="block text-xs font-medium text-slate-700">
                          物料类别（决定归入 4.1 原料、4.2 包材还是 4.3 添加剂）
                          <select
                            value={spec.kind ?? ""}
                            onChange={(e) => setMaterialField(ing.id, "kind", e.target.value)}
                            className={`mt-1 ${inputCls}`}
                          >
                            <option value="">自动识别（按名称/功能初分，可在此固定指定）</option>
                            {(Object.keys(MATERIAL_KIND_LABEL) as MaterialKind[]).map((k) => (
                              <option key={k} value={k}>{MATERIAL_KIND_LABEL[k]}</option>
                            ))}
                          </select>
                        </label>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {MATERIAL_FIELDS.map((mf) => (
                            <TextField
                              key={mf.key}
                              label={mf.label}
                              placeholder="留空则使用系统已有字段或显示待补充"
                              value={String(spec[mf.key] ?? "")}
                              onChange={(v) => setMaterialField(ing.id, mf.key, v)}
                            />
                          ))}
                        </div>
                      </div>
                    </details>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </details>

      {/* 5. 终产品 */}
      <details className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">第 5 章 终产品描述补充（15 行特性表）</summary>
        <div className="mt-3 space-y-2">
          {plan.products.map((p) => {
            const sp = extras.productSpecs?.[p.id] ?? {};
            return (
              <details key={p.id} className="rounded border border-slate-200 bg-white p-2">
                <summary className="cursor-pointer text-xs font-semibold text-slate-800">{p.name}</summary>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PRODUCT_FIELDS.map((pf) => (
                    <TextField key={pf.key} label={pf.label} value={String(sp[pf.key] ?? "")} onChange={(v) => setProductField(p.id, pf.key, v)} />
                  ))}
                </div>
              </details>
            );
          })}
        </div>
      </details>

      {/* 6. CL 制定依据 */}
      <details className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-800">第 10 章 关键限值（CL）制定依据（当前共 {ccpList.length} 个 CCP）</summary>
        {ccpList.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">当前没有管理方式判定为 CCP 的危害条目。</p>
        ) : (
          <div className="mt-3 space-y-3">
            {ccpList.map(({ hazard, stepName, code }) => (
              <div key={hazard.id} className="rounded border border-slate-200 bg-white p-2 text-xs">
                <p className="font-semibold text-slate-800">{code} · {stepName} · {hazard.description}</p>
                <p className="mt-0.5 text-slate-500">当前关键限值：{hazard.criticalLimit?.trim() || "[未填写]"}</p>
                <textarea
                  rows={2}
                  placeholder="填写制定依据：引用法规/标准具体条款（注明现行版本年份）、科学文献、验证试验报告编号与结论等"
                  value={extras.clBasis?.[hazard.id] ?? ""}
                  onChange={(e) =>
                    setExtras((prev) => ({ ...prev, clBasis: { ...(prev.clBasis ?? {}), [hazard.id]: e.target.value } }))
                  }
                  className={`mt-1 ${inputCls}`}
                />
              </div>
            ))}
          </div>
        )}
      </details>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="rounded-md bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存补充信息"}
        </button>
        {message && <span className="text-xs font-medium text-emerald-700">{message}</span>}
        {error && <span className="text-xs font-medium text-red-600">{error}</span>}
      </div>
    </div>
  );
}
