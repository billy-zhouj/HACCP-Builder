import Link from "next/link";

export const metadata = { title: "价格" };

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">按计划解锁导出与保留</h1>
      <p className="mt-3 text-slate-600">
        新建计划仍可免费构建和编辑；计划解锁用于格式化 Word
        导出，可选的存储订阅能延长保留期限。已有计划的导入核对保存在所选计划下，不替代专业审核。
      </p>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">计划解锁</h2>
          <p className="mt-1 text-3xl font-bold text-slate-900">¥99 / 计划</p>
          <p className="mt-2 text-sm text-slate-600">
            一次性支付 ¥99，解锁单个 HACCP 计划的格式化 Word 导出。支持
            <strong>支付宝 / 微信扫码支付</strong>。解锁前后编辑均免费且不受限制。
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">存储订阅</h2>
          <p className="mt-1 text-3xl font-bold text-slate-900">循环、可选</p>
          <p className="mt-2 text-sm text-slate-600">
            无限期保存您的所有计划，而非在默认保留期限后过期。可随时取消——取消后计划将恢复为标准保留期限。
          </p>
        </div>
      </div>

      <p className="mt-10 text-sm text-slate-500">
        支付通过支付宝 / 微信扫码完成（人民币结算）。在真正配置收款账户之前，提供开发模式的
        &ldquo;模拟解锁&rdquo;选项，使整个向导（包括导出）无需真实支付即可端到端测试。
      </p>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link
          href="/dashboard/import"
          className="rounded-md bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700"
        >
          检查已有计划
        </Link>
        <Link
          href="/plans/new"
          className="rounded-md border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:border-slate-400"
        >
          新建计划
        </Link>
      </div>
    </main>
  );
}
