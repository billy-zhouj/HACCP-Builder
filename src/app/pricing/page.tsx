import Link from 'next/link';
export const metadata = { title: '导出与保留' };
export default function PricingPage(){
  return <main className="mx-auto max-w-3xl space-y-6 px-6 py-16">
    <h1 className="text-3xl font-bold">导出与保留</h1>
    <p>创建、编辑和导出 Word 计划无需付费。专业建议供企业自主选择，不影响下载。存储订阅和数据保留期限与导出分开管理。</p>
    <div className="flex gap-6 text-brand-700"><Link href="/dashboard/import">审查已有计划</Link><Link href="/plans/new">新建计划</Link></div>
  </main>;
}
