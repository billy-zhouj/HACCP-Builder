"use client";

import { useEffect, useState } from "react";
import { EMPTY_FACILITY_PROFILE, type FacilityProfile } from "@/types";
import {scopeOptions,scopeSchema,scopeOptionLabel} from '@/domain/screening/screenContext';
import GuidancePanel from "@/components/GuidancePanel";
import PrefillBar from "@/components/PrefillBar";

export default function FacilityProfilePage({ params }: { params: { id: string } }) {
  const [profile, setProfile] = useState<FacilityProfile>(EMPTY_FACILITY_PROFILE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [prefilled, setPrefilled] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    async function load() {
      const plan = await fetch(`/api/plans/${params.id}`).then((r) => r.json());
      const current = { ...EMPTY_FACILITY_PROFILE, ...(plan.facilityProfile || {}) };
      const pre = await fetch(`/api/plans/${params.id}/prefill`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (!alive) return;
      const keys: string[] = [];
      if (pre?.facility) {
        for (const [key, candidate] of Object.entries(pre.facility) as [keyof typeof current, { value: string }][]) {
          if (candidate?.value && !String(current[key] || "").trim()) {
            current[key] = candidate.value;
            keys.push(String(key));
          }
        }
      }
      setProfile(current);
      setPrefilled(keys);
      setLoading(false);
    }
    load().catch(() => { if (alive) setLoading(false); });
    const onApplied = () => load();
    window.addEventListener("prefill-applied", onApplied);
    return () => { alive = false; window.removeEventListener("prefill-applied", onApplied); };
  }, [params.id]);

  function set<K extends keyof FacilityProfile>(key: K, value: FacilityProfile[K]) {
    setProfile((p) => ({ ...p, [key]: value }));
  }

  const [error,setError]=useState('');
  const scope=scopeSchema.safeParse(profile.screeningScope).data??{};
  async function save() {
    setSaving(true);setError('');setSavedAt(null);
    const result=await fetch(`/api/plans/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ facilityProfile: profile }),
    }).catch(()=>null);
    setSaving(false);
    if(!result?.ok) return setError('未保存，请检查范围、日期和连接。');
    setSavedAt(Date.now());
  }

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  return (
    <div>
      <PrefillBar planId={params.id} variant="facility"/>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">企业概况</h1>

      <GuidancePanel title="为何重要">
        本计划下所有产品共用此信息。
      </GuidancePanel>

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700">企业名称 {prefilled.includes("facilityName") && <span className="ml-1 text-xs font-normal text-teal-700">· 资料预填，待核实</span>}</label>
          <input
            value={profile.facilityName}
            onChange={(e) => set("facilityName", e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">地址 {prefilled.includes("address") && <span className="ml-1 text-xs font-normal text-teal-700">· 资料预填，待核实</span>}</label>
          <input
            value={profile.address}
            onChange={(e) => set("address", e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">生产的食品类别 {prefilled.includes("foodCategories") && <span className="ml-1 text-xs font-normal text-teal-700">· 资料预填，待核实</span>}</label>
          <input
            value={profile.foodCategories}
            onChange={(e) => set("foodCategories", e.target.value)}
            placeholder="例如：即食烘焙食品、常温货架期酱料"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">负责人 / HACCP 团队组长</label>
            <input
              value={profile.responsibleIndividual}
              onChange={(e) => set("responsibleIndividual", e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">联系方式</label>
            <input
              value={profile.responsibleIndividualContact}
              onChange={(e) => set("responsibleIndividualContact", e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <fieldset className="grid gap-3 rounded border p-4 text-sm sm:grid-cols-2">
          <legend>法规范围初筛（可选，按各产品另行核实）</legend>
          {(Object.keys(scopeOptions) as (keyof typeof scopeOptions)[]).map(k=><label key={k}>{scopeOptions[k][0]}
            <select className="mt-1 block w-full rounded border p-2" value={scope[k]??''} onChange={ev=>set('screeningScope',{...scope,[k]:ev.target.value})}>
              <option value="">待确定</option>{scopeOptions[k].slice(1).map(v=><option key={v} value={v}>{scopeOptionLabel(k,v)}</option>)}
            </select></label>)}
          <p className="text-xs text-slate-500 sm:col-span-2">当前内置条款核对覆盖：中国国标 GB 14881-2025、国际 Codex CXC 1-1969 方法对标、美国 FDA 21 CFR Part 117，以及专项法规库：水产品 21 CFR Part 123、果汁 21 CFR Part 120、FSIS 9 CFR 416/417（含独立 417 规则组）。销售市场决定法规适用方向（中国境内默认不套用美国法规）；“拟核对的法规标准体系”用于指定核对重点，其他国家/地区要求可在下方填写依据并人工核对。</p>
          <label>评价日期<input className="block w-full rounded border p-2" type="date" value={scope.asOf??''} onChange={ev=>set('screeningScope',{...scope,asOf:ev.target.value})}/></label>
          <label>范围、版本和豁免依据<textarea className="block w-full rounded border p-2" maxLength={1000} value={scope.basis??''} onChange={ev=>set('screeningScope',{...scope,basis:ev.target.value})}/></label>
        </fieldset>
        {error&&<p role="alert">{error}</p>}
        <button
          onClick={save}
          disabled={saving}
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存"}
        </button>
        {savedAt && <span className="ml-3 text-xs text-slate-500">已保存。</span>}
      </div>
    </div>
  );
}
