import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import SignOutButton from "@/components/SignOutButton";

export default async function SiteHeader() {
  const session = await getServerSession(authOptions);

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-haccpslate text-sm font-bold text-white">
            H
          </span>
          <span className="min-w-0">
            <span className="block text-base font-semibold leading-tight text-haccpslate">HACCP-Builder</span>
            <span className="hidden text-[10px] leading-tight text-slate-500 sm:block">
              食品安全管理体系专业评价与持续改进平台
            </span>
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-4 sm:gap-6">
          <Link href="/#method" className="hidden text-sm font-medium text-slate-600 hover:text-slate-900 sm:inline">
            工作方法
          </Link>
          <Link href="/pricing" className="text-sm font-medium text-slate-600 hover:text-slate-900">
            价格
          </Link>
          {session?.user ? (
            <>
              <Link href="/dashboard" className="text-sm font-medium text-slate-600 hover:text-slate-900">
                工作台
              </Link>
              <Link href="/dashboard/import" className="hidden text-sm font-medium text-brand-700 hover:text-brand-900 sm:inline">
                检查已有计划
              </Link>
              <SignOutButton />
            </>
          ) : (
            <>
              <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900">
                登录
              </Link>
              <Link
                href="/dashboard/import"
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                开始检查
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
