"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const CREATE_ROLES = new Set(["ORG_ADMIN", "AUTHOR"]);

type OrganizationOption = {
  id: string;
  name: string;
  sites: { id: string; name: string }[];
  memberships: { id: string; role: string; siteId: string | null }[];
};

import {intents,type Intent} from '@/domain/plan/planIntent';
type Base={id:string;name:string;organizationId:string|null;siteId:string|null;taskMode:string|null};
export function TaskStart({mode}:{mode:Intent}) {
  const task=intents[mode];
  const [bases,setBases]=useState<Base[]>([]);
  useEffect(()=>{
    if(mode==='UPDATE')fetch('/api/plans').then(r=>r.ok?r.json():Promise.reject()).then(setBases).catch(()=>setMessage('已有计划加载失败，请刷新或使用文件上传。'));
  },[mode]);
  const router = useRouter();
  const [name, setName] = useState("");
  const [organizations, setOrganizations] = useState<OrganizationOption[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/organizations")
      .then(async (response) => {
        const data = await response.json().catch(() => []);
        if (!response.ok) throw new Error(data?.error ?? "组织加载失败");
        if (!cancelled) setOrganizations(data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "组织加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectableOrganizations = organizations.filter((organization) =>
    organization.memberships.some((membership) => CREATE_ROLES.has(membership.role)),
  );
  const selectedOrganization = selectableOrganizations.find(
    (organization) => organization.id === organizationId,
  );
  const creatorMemberships =
    selectedOrganization?.memberships.filter((membership) => CREATE_ROLES.has(membership.role)) ??
    [];
  const orgWide = creatorMemberships.some((membership) => membership.siteId === null);
  const sites = selectedOrganization
    ? selectedOrganization.sites.filter(
        (site) =>
          orgWide || creatorMemberships.some((membership) => membership.siteId === site.id),
      )
    : [];

  function chooseOrganization(nextId: string) {
    setOrganizationId(nextId);
    const organization = selectableOrganizations.find((item) => item.id === nextId);
    const creator = organization?.memberships.filter((membership) =>
      CREATE_ROLES.has(membership.role),
    );
    if (organization && creator && !creator.some((membership) => membership.siteId === null)) {
      setSiteId(
        organization.sites.find((site) =>
          creator.some((membership) => membership.siteId === site.id),
        )?.id ?? "",
      );
    } else {
      setSiteId("");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const form=new FormData(e.currentTarget as HTMLFormElement);
    const baselineId=form.get('baselineId')||undefined;
    const blank=mode==='CREATE'&&form.has('blank');
    setLoading(true);
    try {
    setMessage("");
    const res = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode, baselineId, name: name.trim() || `${task.label} · ${new Date().toLocaleString('zh-CN')}`,
        ...(organizationId ? { organizationId } : {}),
        ...(organizationId && siteId ? { siteId } : {}),
      }),
    });
    const plan = await res.json().catch(() => null);
    setLoading(false);
    if (res.ok && plan?.id) {
      router.push(`/plans/${plan.id}/${blank?'facility':'evidence'}`);
      return;
    }
    setMessage(plan?.error ?? '创建失败');
    } catch {setLoading(false);setMessage('请求未完成，请先返回工作台检查任务是否已保存。');}
  }

  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <a className="text-sm text-teal-800" href="/dashboard">← 工作台</a>
      <h1 className="my-3 text-2xl font-bold text-slate-900">{task.label}</h1>
      <p className="text-sm text-slate-600">{task.input} 保存任务后可随时从工作台继续。</p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700">计划名称</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：示例食品公司——1 号线 HACCP 计划"
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">计划归属</label>
          <select
            value={organizationId}
            onChange={(event) => chooseOrganization(event.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">个人计划（仅本人）</option>
            {selectableOrganizations.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}（ID: {organization.id.slice(0, 8)}）
              </option>
            ))}
          </select>
        </div>
        {selectedOrganization && (
          <div>
            <label className="block text-sm font-medium text-slate-700">场所</label>
            <select
              value={siteId}
              onChange={(event) => setSiteId(event.target.value)}
              required={!orgWide}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {orgWide ? (
                <option value="">组织级（不指定场所）</option>
              ) : (
                <option value="">选择有权限的场所</option>
              )}
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {mode==='CREATE'&&<label className="block text-sm"><input type="checkbox" name="blank"/> 从空白开始，跳过资料上传</label>}
        {mode==='UPDATE'&&<label className="block text-sm">现行计划<select key={`${organizationId}:${siteId}`} name="baselineId" className="mt-2 w-full rounded border p-2">
          <option value="">下一步上传完整计划</option>
          {bases.filter(b=>!b.taskMode||b.taskMode==='CREATE').filter(b=>(b.organizationId||'')===organizationId&&(b.siteId||'')===siteId).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>}
        {message && (
          <p role="alert" className="text-sm text-red-600">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {loading ? '保存中…' : '保存并继续'}
        </button>
      </form>
    </main>
  );
}
