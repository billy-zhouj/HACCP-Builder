"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { intents } from "@/domain/plan/planIntent";
import { safeCallbackUrl, withCallback } from "@/shared/authRedirect";

export default function AuthPanel({ initialTab }: { initialTab: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const target = safeCallbackUrl(params.get("callbackUrl"));
  const destinationLabel = Object.values(intents).find((item) => item.path === target)?.label;

  const [tab, setTab] = useState<"login" | "register">(initialTab);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (tab === "register") {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || undefined, email, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const detail = typeof body.error === "string"
          ? body.error
          : Array.isArray(body.error?.fieldErrors?.password)
            ? body.error.fieldErrors.password[0]
            : "注册失败，请检查邮箱和密码格式。";
        setError(detail);
        setLoading(false);
        return;
      }
    }

    const signInRes = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (signInRes?.error) {
      setError(tab === "register" ? "账号已创建，但自动登录失败，请切换到“登录”重新登录。" : "邮箱或密码不正确。");
      if (tab === "register") setTab("login");
      return;
    }
    router.replace(target);
    router.refresh();
  }

  return (
    <main className="mx-auto max-w-md px-6 py-12 sm:py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
          <Link
            href={withCallback("/login", target)}
            onClick={(e) => {
              e.preventDefault();
              setTab("login");
              setError(null);
              router.replace(withCallback("/login", target), { scroll: false });
            }}
            className={`rounded-md py-2 text-center transition-colors ${tab === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
          >
            登录
          </Link>
          <Link
            href={withCallback("/register", target)}
            onClick={(e) => {
              e.preventDefault();
              setTab("register");
              setError(null);
              router.replace(withCallback("/register", target), { scroll: false });
            }}
            className={`rounded-md py-2 text-center transition-colors ${tab === "register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
          >
            注册
          </Link>
        </div>

        <h1 className="mt-6 text-2xl font-bold text-slate-900">
          {tab === "login" ? "登录账户" : "创建账户"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {destinationLabel
            ? `完成${tab === "login" ? "登录" : "注册并登录"}后，将自动进入你刚才选择的「${destinationLabel}」。`
            : `完成${tab === "login" ? "登录" : "注册并登录"}后，将自动进入工作台。`}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {tab === "register" && (
            <div>
              <label className="block text-sm font-medium text-slate-700">姓名（可选）</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-slate-700">邮箱</label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">密码</label>
            <input
              type="password"
              required
              minLength={tab === "register" ? 8 : undefined}
              autoComplete={tab === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            {tab === "register" && <p className="mt-1 text-xs text-slate-500">密码至少 8 个字符。</p>}
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {loading
              ? tab === "login" ? "登录中…" : "创建并登录中…"
              : tab === "login" ? "登录并继续" : "注册并继续"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          {tab === "login" ? "还没有账号？" : "已有账号？"}{" "}
          <button
            type="button"
            onClick={() => {
              const next = tab === "login" ? "register" : "login";
              setTab(next);
              setError(null);
              router.replace(withCallback(`/${next}`, target), { scroll: false });
            }}
            className="font-medium text-brand-600 hover:underline"
          >
            {tab === "login" ? "立即注册" : "直接登录"}
          </button>
        </p>
      </div>
    </main>
  );
}
