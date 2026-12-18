"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const input = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const action = "rounded-md bg-brand-700 px-4 py-2 text-sm text-white disabled:opacity-40";

const ROLE_LABELS: Record<string, string> = {
  ORG_ADMIN: "组织管理员",
  AUTHOR: "资料员／编制人",
  EVALUATOR: "食品安全评价人",
  RESPONSIBLE: "整改责任人",
  REVIEWER: "独立复核人",
  APPROVER: "企业批准人",
  RULE_MAINTAINER: "规则维护人（不能读取企业计划）",
};

type Organization = {
  id: string;
  name: string;
  sites: { id: string; name: string }[];
  memberships: { id: string; role: string; siteId: string | null; activeFrom: string; activeTo: string | null }[];
};
type Member = {
  id: string;
  role: string;
  activeFrom: string;
  activeTo: string | null;
  user: { id: string; email: string; name: string | null };
  site: { id: string; name: string } | null;
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `请求失败（${response.status}）`;
    throw new Error(detail);
  }
  return data as T;
}

function postJson<T>(url: string, body: unknown) {
  return api<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function text(error: unknown) {
  return error instanceof Error ? error.message : "操作失败";
}

function time(value: string | null) {
  return value ? new Date(value).toLocaleString() : "长期有效";
}

export default function OrganizationsPage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberError, setMemberError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("正在加载组织…");

  const selected = organizations.find((organization) => organization.id === organizationId);
  const isAdmin =
    selected?.memberships.some(
      (membership) => membership.role === "ORG_ADMIN" && membership.siteId === null,
    ) ?? false;

  async function loadOrganizations(selectId?: string) {
    const list = await api<Organization[]>("/api/organizations");
    setOrganizations(list);
    setOrganizationId((current) => {
      if (selectId && list.some((organization) => organization.id === selectId)) return selectId;
      if (list.some((organization) => organization.id === current)) return current;
      return list[0]?.id ?? "";
    });
    setMessage(list.length ? "" : "还没有组织。先创建一个组织，再配置场所与成员。");
  }

  useEffect(() => {
    void loadOrganizations().catch((error) => setMessage(text(error)));
  }, []);

  useEffect(() => {
    if (!organizationId) {
      setSites([]);
      setMembers([]);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setMemberError("");
    (async () => {
      try {
        const siteList = await api<{ id: string; name: string }[]>(
          `/api/organizations/${organizationId}/sites`,
        );
        if (cancelled) return;
        setSites(siteList);
        try {
          const memberList = await api<Member[]>(
            `/api/organizations/${organizationId}/members`,
          );
          if (!cancelled) setMembers(memberList);
        } catch (error) {
          if (!cancelled) {
            setMembers([]);
            setMemberError(text(error));
          }
        }
      } catch (error) {
        if (!cancelled) setMessage(text(error));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  async function refreshSites() {
    if (!organizationId) return;
    setSites(await api(`/api/organizations/${organizationId}/sites`));
  }

  async function refreshMembers() {
    if (!organizationId) return;
    setMembers(await api(`/api/organizations/${organizationId}/members`));
  }

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-5 py-10 text-slate-800">
      <Link href="/dashboard" className="text-sm text-brand-700">
        ← 控制台
      </Link>
      <h1 className="text-2xl font-bold">组织与成员</h1>
      <p className="text-sm">
        组织是数据隔离边界，场所是事实与授权边界。同名组织不会被合并；成员必须拥有有效的授权区间和场所范围。
      </p>
      <p role="status" className="text-sm text-brand-700">
        {message}
      </p>

      <section className="space-y-4 rounded-xl border border-brand-100 bg-brand-50 p-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            setBusy(true);
            setMessage("正在创建组织…");
            try {
              const name = String(data.get("name") ?? "").trim();
              const siteName = String(data.get("siteName") ?? "").trim();
              const organization = await postJson<Organization>("/api/organizations", {
                name,
                ...(siteName ? { siteName } : {}),
              });
              form.reset();
              await loadOrganizations(organization.id);
              setMessage("组织已创建，创建者已获得全组织范围的管理员授权。");
            } catch (error) {
              setMessage(text(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="text-sm font-semibold">
            新组织名称
            <input name="name" required className={input} placeholder="例如：示例食品有限公司" />
          </label>
          <label className="text-sm font-semibold">
            首个场所（可选）
            <input name="siteName" className={input} placeholder="例如：一车间" />
          </label>
          <button className={action} disabled={busy}>
            创建组织
          </button>
        </form>
        <label className="block text-sm font-semibold">
          当前组织
          <select
            aria-label="当前组织"
            className="mt-2 block w-full max-w-xl rounded-md border border-slate-300 bg-white p-2 text-sm"
            value={organizationId}
            disabled={busy || !organizations.length}
            onChange={(event) => setOrganizationId(event.target.value)}
          >
            {!organizations.length && <option value="">暂无组织</option>}
            {organizations.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}（ID: {organization.id.slice(0, 8)}）
              </option>
            ))}
          </select>
        </label>
      </section>

      {selected && (
        <section className="space-y-4 rounded-xl border border-slate-200 p-5">
          <h2 className="font-semibold">场所</h2>
          {sites.length ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {sites.map((site) => (
                <li key={site.id} className="rounded border border-slate-200 p-3 text-sm">
                  {site.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">该组织还没有场所。</p>
          )}
          {isAdmin && (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={async (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const name = String(new FormData(form).get("name") ?? "").trim();
                setBusy(true);
                setMessage("正在保存场所…");
                try {
                  await postJson(`/api/organizations/${organizationId}/sites`, { name });
                  form.reset();
                  await refreshSites();
                  setMessage("场所已保存。");
                } catch (error) {
                  setMessage(text(error));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="text-sm font-semibold">
                新场所名称
                <input name="name" required className={input} placeholder="例如：二车间" />
              </label>
              <button className={action} disabled={busy}>
                添加场所
              </button>
            </form>
          )}
        </section>
      )}

      {selected && (
        <section className="space-y-4 rounded-xl border border-slate-200 p-5">
          <h2 className="font-semibold">成员与授权</h2>
          {memberError && <p className="text-sm text-amber-800">{memberError}</p>}
          {!isAdmin && !memberError && (
            <p className="text-sm text-slate-500">仅全组织范围的管理员可以查看和管理成员。</p>
          )}
          {isAdmin && (
            <>
              <ul className="space-y-2 text-sm">
                {members.map((member) => (
                  <li key={member.id} className="rounded border border-slate-200 p-3">
                    <span className="font-medium">{member.user.name || member.user.email}</span>
                    {member.user.name && <span className="text-slate-500"> · {member.user.email}</span>}
                    {" · "}
                    {ROLE_LABELS[member.role] ?? member.role}
                    {" · "}
                    {member.site?.name ?? "全组织范围"}
                    {" · "}
                    {time(member.activeFrom)} 至 {time(member.activeTo)}
                  </li>
                ))}
                {!members.length && <li className="text-slate-500">暂无成员记录。</li>}
              </ul>
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const data = new FormData(form);
                  setBusy(true);
                  setMessage("正在保存成员授权…");
                  try {
                    const activeFrom = String(data.get("activeFrom") ?? "").trim();
                    const activeTo = String(data.get("activeTo") ?? "").trim();
                    const siteId = String(data.get("siteId") ?? "");
                    const result = await postJson<{ reused: boolean }>(
                      `/api/organizations/${organizationId}/members`,
                      {
                        email: String(data.get("email") ?? "").trim(),
                        role: String(data.get("role") ?? ""),
                        ...(siteId ? { siteId } : {}),
                        ...(activeFrom ? { activeFrom: new Date(activeFrom).toISOString() } : {}),
                        ...(activeTo ? { activeTo: new Date(activeTo).toISOString() } : {}),
                      },
                    );
                    form.reset();
                    await refreshMembers();
                    setMessage(result.reused ? "成员已有该有效授权。" : "成员授权已保存。");
                  } catch (error) {
                    setMessage(text(error));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label className="text-sm font-semibold">
                  成员邮箱
                  <input name="email" type="email" required className={input} placeholder="member@example.com" />
                </label>
                <label className="text-sm font-semibold">
                  角色
                  <select name="role" required defaultValue="" className={input}>
                    <option value="">选择角色</option>
                    {Object.entries(ROLE_LABELS).map(([role, label]) => (
                      <option key={role} value={role}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  场所范围
                  <select name="siteId" className={input} defaultValue="">
                    <option value="">全组织范围</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  生效时间（可选）
                  <input name="activeFrom" type="datetime-local" className={input} />
                </label>
                <label className="text-sm font-semibold">
                  失效时间（可选）
                  <input name="activeTo" type="datetime-local" className={input} />
                </label>
                <div className="sm:col-span-2">
                  <button className={action} disabled={busy}>
                    添加成员授权
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}
    </main>
  );
}
