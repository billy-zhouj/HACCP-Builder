import Link from "next/link";
import { getCurrentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { listAccessiblePlanIds } from "@/lib/access";
import PlanActions from "@/components/PlanActions";

export const metadata = { title: "工作台" };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const planIds = await listAccessiblePlanIds(db, user.id);
  const plans = await db.plan.findMany({
    where: { id: { in: planIds } },
    orderBy: { updatedAt: "desc" },
    include: {
      products: { select: { id: true } },
      organization: { select: { name: true } },
      site: { select: { name: true } },
    },
  });

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-600">HACCP-Builder</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">工作台</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            优先从已有计划开始核对；确需补写、修订或开发新产品时，再进入新建向导。
          </p>
        </div>
        <Link
          href="/plans/new"
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-slate-400"
        >
          + 新建计划
        </Link>
      </div>

      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <Link
          href="/dashboard/import"
          className="group rounded-2xl bg-haccpslate p-6 text-white transition-colors hover:bg-[#203246]"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">01</span>
            <span className="rounded-full bg-brand-500/20 px-2.5 py-1 text-brand-100">当前可用</span>
          </div>
          <h2 className="mt-6 text-xl font-semibold">检查已有计划</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            导入 Word 原文，核对事实、消解字段冲突，并保留核对记录和计划修订边界。
          </p>
          <span className="mt-5 inline-block text-sm font-medium text-brand-100">进入原文核对 →</span>
        </Link>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 opacity-80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">02</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">后续阶段</span>
          </div>
          <h2 className="mt-6 text-xl font-semibold text-slate-900">登记变更</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            登记配方、工艺、设备或用途变化，追踪受影响的评价对象与复评任务。
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 opacity-80">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">03</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">后续阶段</span>
          </div>
          <h2 className="mt-6 text-xl font-semibold text-slate-900">继续整改</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            查看整改、补证与独立复核任务，确认关闭前保留理由和依据。
          </p>
        </div>
      </section>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Link href="/dashboard/organizations" className="text-brand-700 underline">
          组织、场所与成员授权
        </Link>
        {plans.length > 0 && (
          <Link href="/dashboard/inventory" prefetch={false} className="text-brand-700 underline">
            只读盘点已有计划
          </Link>
        )}
        <span className="text-xs text-slate-400">当前阶段：M1 导入核对</span>
      </div>

      <section className="mt-10">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">可访问的计划</h2>
            <p className="mt-1 text-sm text-slate-500">包括个人计划与组织授权范围内的计划。</p>
          </div>
          {plans.length > 0 && <span className="text-xs text-slate-400">共 {plans.length} 份</span>}
        </div>

        {plans.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-8 text-center">
            <p className="text-sm text-slate-500">您还没有可访问的计划。</p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <Link
                href="/dashboard/import"
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                检查已有计划
              </Link>
              <Link
                href="/plans/new"
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:border-slate-400"
              >
                新建计划
              </Link>
            </div>
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {plans.map((p) => (
              <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {p.organization
                        ? `${p.organization.name}${p.site ? ` / ${p.site.name}` : ""} · `
                        : "个人计划 · "}
                      状态：{p.status} · {p.products.length} 个产品 ·{" "}
                      {p.isPaid ? "已解锁" : "尚未解锁"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/plans/${p.id}/facility`}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      打开计划
                    </Link>
                    <PlanActions planId={p.id} planName={p.name} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
