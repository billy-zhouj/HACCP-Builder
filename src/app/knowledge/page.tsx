import Link from 'next/link';
import KnowledgeCenter from '@/components/KnowledgeCenter';

export const metadata = {
  title: '知识库与法规资料中心 · HACCP-Builder',
  description: '独立检索美国 eCFR 法规全文（21 CFR 117/120/123、9 CFR 416/417）、中国 GB 与 Codex/ISO 方法定位、PRP 审核要点、非约束性指南危害参考与控制依据卡。',
};

export default function KnowledgePage({
  searchParams,
}: {
  searchParams?: { category?: string; part?: string; q?: string };
}) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-800">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-brand-700">KNOWLEDGE & REFERENCE CENTER</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">知识库与法规资料中心</h1>
            <p className="mt-2 max-w-4xl text-sm leading-relaxed text-slate-600">
              独立于危害分析等业务步骤的共享资料库：集中检索美国法规官方英文全文、中国 GB 与国际 Codex/ISO 条款定位与方法规则、前提方案审核提示、非约束性指南危害参考和控制依据卡。
              资料按来源性质与适用范围分类标注，供人工核对与填写依据时参考；查询结果不会自动写入计划草稿，也不替代企业判断或法定合规结论。
            </p>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            返回首页
          </Link>
        </div>

        <KnowledgeCenter
          initialCategory={searchParams?.category}
          initialPart={searchParams?.part}
          initialQuery={searchParams?.q}
        />
      </div>
    </main>
  );
}
