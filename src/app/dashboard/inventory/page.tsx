import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { listAccessiblePlanIds } from "@/modules/auth/access";
import { inventory, inventoryQuery } from "@/modules/imports/legacyInventory";

export const dynamic = "force-dynamic";
export const metadata = { title: "已有计划 · 判定树只读盘点" };

export default async function InventoryPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const planIds = await listAccessiblePlanIds(db, user.id);
  const plans = await db.plan.findMany(inventoryQuery(user.id, planIds));
  const { totals, counts, sha256 } = inventory(user.id, plans, new Set(planIds));
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10 text-slate-800">
      <Link href="/dashboard" className="text-sm text-brand-700">
        ← 控制台
      </Link>
      <h1 className="text-2xl font-bold">已有计划 · 判定树只读盘点</h1>
      <p>
        当前账号可查看 {totals.plans} 份计划、{totals.products} 个产品、{totals.steps} 道工序、{totals.hazards}{" "}
        条危害记录。
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries(counts).map(([label, value]) => (
          <div key={label} className="rounded-lg bg-brand-50 p-4 text-brand-900">
            <dt>{label}</dt>
            <dd className="mt-1 text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        新版已答 {totals.modern} 项，旧版已答 {totals.legacy}{" "}
        项。每条危害按两套四问是否各有回答分组。“否”也是回答；“均无”只表示均未填写。
      </p>
      <p className="text-sm">仅统计原始回答，不合并两套问题，不推断是否为 CCP，不写回计划或生成批准记录。</p>
      <section className="rounded-lg border p-4 text-sm">
        <h2>只读盘点摘要 · SHA-256</h2>
        <code className="block break-all py-2">{sha256}</code>
        <p>覆盖当前账号可查看的计划、各层记录编号、归属关系和新旧回答，供同一账号前后比对。不是整份计划的文件摘要。</p>
      </section>
    </main>
  );
}
