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

export default function NewPlanPage() {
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
    setLoading(true);
    setMessage("");
    const res = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name || "未命名 HACCP 计划",
        ...(organizationId ? { organizationId } : {}),
        ...(organizationId && siteId ? { siteId } : {}),
      }),
    });
    const plan = await res.json().catch(() => null);
    setLoading(false);
    if (res.ok && plan?.id) {
      router.push(`/plans/${plan.id}/facility`);
      return;
    }
    setMessage(plan?.error ?? "创建失败");
  }

  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-2xl font-bold text-slate-900">新建 HACCP 计划</h1>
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
          {loading ? "创建中…" : "创建计划"}
        </button>
      </form>
    </main>
  );
}
