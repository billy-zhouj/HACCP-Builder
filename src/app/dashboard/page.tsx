import Link from "next/link";
import { getCurrentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import PlanActions from "@/components/PlanActions";

export const metadata = { title: "控制台" };

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const plans = await db.plan.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    include: { products: { select: { id: true } } },
  });

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">您的 HACCP 计划</h1>
        <Link
          href="/plans/new"
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          + 新建计划
        </Link>
      </div>

      <Link href="/dashboard/import" className="mt-6 block rounded-xl border border-brand-100 bg-brand-50 p-5 text-brand-900 hover:border-brand-500">
        <strong>导入已有计划 · 原文核对 →</strong>
        <p className="mt-1 text-sm">选择计划并导入 Word 原文；解析批次与核对记录保存在所选计划下，不改写计划原有内容。</p>
      </Link>

      {plans.length > 0 && <Link href="/dashboard/inventory" prefetch={false} className="mt-3 inline-block text-sm text-brand-700 underline">只读盘点已有计划的新旧判定树回答</Link>}

      {plans.length === 0 ? (
        <p className="mt-8 rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          您还没有任何计划。创建一个开始吧。
        </p>
      ) : (
        <ul className="mt-8 space-y-3">
          {plans.map((p) => (
            <li key={p.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-xs text-slate-500">
                    状态：{p.status} · {p.products.length} 个产品 ·{" "}
                    {p.isPaid ? "已解锁" : "尚未解锁"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/plans/${p.id}/facility`}
                    className="rounded-md border border-brand-200 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"
                  >
                    打开
                  </Link>
                  <PlanActions planId={p.id} planName={p.name} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
