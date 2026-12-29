"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const WIZARD_STEPS = [
  { slug: "facility", label: "1. 企业概况" },
  { slug: "haccp-team", label: "2. HACCP 团队（预备步骤 1）" },
  { slug: "vendors", label: "3. 供应商" },
  { slug: "products", label: "4. 产品（预备步骤 2 和 3）" },
  { slug: "process-flow", label: "5. 工艺流程（预备步骤 4 和 5）" },
  { slug: "formulations", label: "6. 配方" },
  { slug: "hazard-analysis", label: "7. 危害分析（原则 1）" },
  { slug: "ccp-determination", label: "8. CCP 判定（原则 2）" },
  { slug: "preventive-controls", label: "9. 预防控制措施（原则 3-7）" },
  { slug: "recall", label: "10. 召回计划" },
  { slug: "templates", label: "11. 配套模板库（自愿选用）" },
  { slug: "review-export", label: "12. 审核与导出" },
  { slug: "reanalysis", label: "计划维护 · 变更与再分析" },
];

const STEPS = WIZARD_STEPS;

export default function WizardNav({ planId }: { planId: string }) {
  const pathname = usePathname();

  return (
    <nav className="w-full shrink-0 sm:w-64">
      <ul className="space-y-1">
        {STEPS.map((step) => {
          const href = `/plans/${planId}/${step.slug}`;
          const active = pathname === href;
          return (
            <li key={step.slug}>
              <Link
                href={href}
                className={`block rounded-md px-3 py-2 text-sm ${
                  active ? "bg-brand-600 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {step.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <Link href="/dashboard" className="mt-4 block text-xs text-slate-400 hover:text-slate-600">
        ← 返回控制台
      </Link>
    </nav>
  );
}
