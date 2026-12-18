export default function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-xs text-slate-400 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-3xl space-y-2">
          <p className="font-semibold text-slate-600">
            HACCP-Builder · 食品安全管理体系专业评价与持续改进平台
          </p>
          <p>
            从已有 HACCP 计划的原文核对开始，按阶段支持专业体检、复评与改进。它不能替代企业食品安全负责人、
            食品安全顾问或监管/认证机构的审核与签署，也不代表相关机构对计划的认可。
          </p>
        </div>
        <p className="shrink-0">&copy; {new Date().getFullYear()} HACCP-Builder</p>
      </div>
    </footer>
  );
}
