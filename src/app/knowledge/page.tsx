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
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">知识库与法规资料中心</h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
              在目录树中选节直接阅读法规全文，或用搜索框跨库检索；资料仅供核对参考，不自动写入计划草稿。
            </p>
          </div>
          <details className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 lg:w-auto lg:max-w-md">
            <summary className="cursor-pointer font-medium text-slate-800">
              资料性质与使用边界说明（法规全文 / 标准定位 / 非约束指南）
            </summary>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed text-slate-600">
              <li><strong>法规原文全文</strong>：21 CFR 117/120/123、9 CFR 416/417 共 110 个条款官方英文全文（eCFR 时点快照锁定）；中文要点为辅助摘译，以英文原文为准。</li>
              <li><strong>标准条款定位与方法规则</strong>：GB 14881-2025、GB 2760-2024、GB 7718-2025、GB 5749-2022、CXC 1-1969 (2022) 的条款定位与核查规则提示；受版权保护的标准不复制全文，请用页面官方链接获取正版。</li>
              <li><strong>审核提示卡</strong>：ISO 22002 相关 PRP 要点与 ISO 22000 / FSSC V7 换版导航为内部方法提示，非标准原文翻译（现行 ISO 22000 本体为 2018 版，DIS 草案不作审核依据）。</li>
              <li><strong>指南危害参考</strong>：FDA 水产品指南、PCHF 指南参考、FSIS 与 Codex 参考均为非约束性资料，不是法规正文；指南矩阵空白标记不等于排除危害。其中 FDA 水产品指南（2022-06，36 个单元共 553 页）、PCHF 指南官方快照（15 个草案单元共 528 小节）与 USDA FSIS 肉禽危害与控制指南（2018-03，8 个单元共 66 页；另含 47 组 145 行工序矩阵）提供英文原文阅读与全文检索；表、流程图与判断树在纯文本提取中可能不完整，请以官方 PDF 原件为准。</li>
              <li><strong>控制依据卡</strong>：定位码为复核提示，不代表标准强制要求该措施，也不代表已在企业验证。</li>
            </ul>
          </details>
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
