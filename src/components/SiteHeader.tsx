import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/infra/auth";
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
              HACCP 计划建立、审查与更新辅助工具
            </span>
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-4 sm:gap-5">
          <Link href="/knowledge" className="text-sm font-medium text-slate-600 hover:text-slate-900">
            知识库
          </Link>
          {session?.user ? (
            <>
              <Link href="/dashboard" className="text-sm font-medium text-slate-600 hover:text-slate-900">
                我的任务
              </Link>
              <SignOutButton />
            </>
          ) : (
            <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900">
              登录 / 注册
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
