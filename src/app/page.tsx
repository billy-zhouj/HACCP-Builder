import Link from "next/link";

const method = [
  {
    no: "01",
    title: "导入已有计划",
    description:
      "从一份现有 HACCP 计划开始，保留文件版本、表格行列和原文锚点。解析不了的格式转人工定位，不把“读不出”写成“企业没规定”。",
    status: "当前可用",
  },
  {
    no: "02",
    title: "逐项核对事实",
    description:
      "围绕工序、危害、判据、监控和记录要求逐项确认。可修订、可拒绝、可待补证；每次决定都留下核对人、理由和时间。",
    status: "当前可用",
  },
  {
    no: "03",
    title: "处理冲突与配对",
    description:
      "同名工序只生成候选，不按名称自动连线；跨来源字段结论必须引用全部来源，新来源出现后重新打开冲突。",
    status: "当前可用",
  },
  {
    no: "04",
    title: "留痕、复评与改进",
    description:
      "计划修订追加保存，不覆盖旧版本。变更影响、整改复核和批准快照在后续阶段按核准规则开放。",
    status: "部分基础",
  },
];

const stages = [
  {
    code: "M1",
    title: "导入核对",
    description: "把已有计划变成可追溯的候选事实、原文定位和核对记录。",
    state: "当前可用",
  },
  {
    code: "M2",
    title: "专业体检",
    description: "按核准规则检查流程、显著性、判据和监控设计，报告必须带原文位置与处置建议。",
    state: "按规则核准开放",
  },
  {
    code: "M3",
    title: "复评与改进",
    description: "登记变更、追踪影响、整改与独立复核，保留批准快照和替代轨迹。",
    state: "后续阶段",
  },
  {
    code: "M4–M6",
    title: "法规、运行与辅助",
    description: "法规条款包、运行记录评价和 AI 辅助，按范围、记录质量和授权逐步试用。",
    state: "按范围开放",
  },
];

const startingPoints = [
  "已有 HACCP 计划，准备定期复审或客户审核",
  "配方、工艺、设备、包装或预期用途发生变化",
  "需要把散落在 Word、表格和旧版计划里的判断重新核对",
  "希望把原文、修订、复核和版本边界放在同一条证据链上",
];

const boundaries = [
  "自动判定企业合规、自动放行批次或自动关闭整改",
  "未经规则核准与人工复核的专业结论",
  "替代企业负责人、食品安全顾问、监管或认证机构的审核与签署",
  "关键限值的工艺验证，如热穿透试验、杀菌强度计算",
  "美国 FDA 水产品、果汁 HACCP，美国 FSIS 肉禽 HACCP，加拿大 CFIA 相关要求，GFSI 基准认证条款符合性",
];

export default function HomePage() {
  return (
    <main className="text-slate-800">
      <section className="relative overflow-hidden bg-haccpslate text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-brand-500/10 blur-3xl"
        />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-6 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-24">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.22em] text-brand-100">
              HACCP-Builder
            </p>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.15] tracking-tight sm:text-5xl">
              先把原文核对清楚，
              <br />
              再谈专业评价。
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-300">
              没有计划，可以从空白或手头资料开始。已有计划，可以核对原文，或为生产变化建立独立的更新任务。
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/plans/new"
                className="rounded-lg bg-brand-500 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-600"
              >
                新建计划
              </Link>
              <Link href="/plans/review" className="rounded-lg border border-white/20 px-5 py-3 text-sm font-semibold">审查计划</Link>
              <Link
                href="/plans/update"
                className="rounded-lg border border-white/20 px-5 py-3 text-sm font-semibold text-slate-100 transition-colors hover:border-white/40 hover:bg-white/5"
              >
                计划更新
              </Link>
            </div>
            <p className="mt-5 max-w-xl text-xs leading-relaxed text-slate-400">
              当前阶段以 M1 导入核对和计划修订边界为主；专业体检、变更复评与受控批准按核准规则和阶段逐步开放。
            </p>
          </div>

          <aside
            aria-label="原文核对示意"
            className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl shadow-black/20"
          >
            <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.18em] text-slate-400">
              <span>核对示意 · 不含企业数据</span>
              <span className="rounded-full border border-white/15 px-2 py-0.5">M1</span>
            </div>
            <div className="mt-5 space-y-4">
              <div className="rounded-xl bg-white p-4 text-slate-800">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>原文锚点</span>
                  <span className="font-mono">T10 R3 C6</span>
                </div>
                <p className="mt-3 text-lg font-semibold">冷却工序 · 关键限值 ≤ 4 ℃</p>
                <p className="mt-1 text-xs text-slate-500">来源：控制计划.docx · 批次 #18</p>
              </div>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-slate-400">来源 A</p>
                  <p className="mt-1 text-slate-100">≤ 4 ℃</p>
                </div>
                <span className="text-slate-500">vs</span>
                <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-3">
                  <p className="text-amber-200">来源 B</p>
                  <p className="mt-1 text-slate-100">≤ 6 ℃</p>
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-xs leading-relaxed text-slate-300">
                <p>
                  <span className="text-slate-500">核对人</span> · 王工
                </p>
                <p className="mt-1">
                  <span className="text-slate-500">处理</span> · 按工艺验证修订限值，保留两处原文、理由和时间
                </p>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                同名工序只作候选，不自动连线；字段冲突必须引用全部来源，结论按版本追加。
              </p>
            </div>
          </aside>
        </div>
      </section>

      <section id="method" className="mx-auto max-w-6xl px-6 py-20">
        <div className="max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-600">工作方法</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
            证据先行，先核对再评价
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            系统不替企业选择控制方案，也不把未核对的内容当作事实。每一处候选、冲突、修订和配对都保留来源与版本。
          </p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {method.map((item) => (
            <article
              key={item.no}
              className="rounded-2xl border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-slate-400">{item.no}</span>
                <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700">
                  {item.status}
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold text-slate-900">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="stages" className="border-y border-slate-200 bg-[#f5f3ee]">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-600">阶段交付</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
              按阶段交付，不把未完成的判断包装成结论
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              阶段由经核准的规则、证据链和专家复核共同决定，不以“页面看起来能跑”作为上线标准。
            </p>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {stages.map((stage) => (
              <article
                key={stage.code}
                className={
                  "rounded-2xl border p-6 " +
                  (stage.code === "M1"
                    ? "border-haccpslate bg-haccpslate text-white"
                    : "border-slate-200 bg-white")
                }
              >
                <div className="flex items-center justify-between">
                  <span
                    className={
                      "font-mono text-xs " + (stage.code === "M1" ? "text-brand-100" : "text-slate-400")
                    }
                  >
                    {stage.code}
                  </span>
                  <span
                    className={
                      "text-[11px] " + (stage.code === "M1" ? "text-slate-300" : "text-slate-500")
                    }
                  >
                    {stage.state}
                  </span>
                </div>
                <h3
                  className={
                    "mt-5 text-lg font-semibold " + (stage.code === "M1" ? "text-white" : "text-slate-900")
                  }
                >
                  {stage.title}
                </h3>
                <p
                  className={
                    "mt-2 text-sm leading-relaxed " +
                    (stage.code === "M1" ? "text-slate-300" : "text-slate-600")
                  }
                >
                  {stage.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-6 py-20 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-600">适用起点</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
            不是一份“填完即合规”的问卷
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            平台服务于已经被企业写下来的判断，先把它们核对成可追溯的事实，再讨论是否成立、是否需要补证或复评。
          </p>
          <ul className="mt-6 space-y-3 text-sm text-slate-600">
            {startingPoints.map((point) => (
              <li key={point} className="flex gap-3">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-sm font-semibold text-slate-900">从零新建计划</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              上传产品资料、配方或工艺文件，先核对建档线索。也可以不上传，直接开始填写。
            </p>
            <Link href="/plans/new" className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline">
              进入新建向导 →
            </Link>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-slate-400">边界</p>
          <h2 className="mt-3 text-xl font-semibold text-slate-900">当前不承担的判断</h2>
          <ul className="mt-5 space-y-3 text-sm leading-relaxed text-slate-600">
            {boundaries.map((boundary) => (
              <li key={boundary} className="flex gap-3">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>{boundary}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
            本平台用于核对、起草、核对记录与版本留痕，不能替代企业食品安全负责人、食品安全顾问或监管/认证机构的审核与签署。
          </p>
        </div>
      </section>

      <section className="bg-brand-700 text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-12 sm:flex-row sm:items-center">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-100">Start from evidence</p>
            <h2 className="mt-2 text-2xl font-semibold">从一份现有 HACCP 计划开始检查</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-brand-100">
              核对原文与企业原有判断，审查任务与新建、更新任务分别保存。
            </p>
          </div>
          <Link
            href="/plans/review"
            className="shrink-0 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-brand-900 transition-colors hover:bg-brand-50"
          >
            进入原文核对
          </Link>
        </div>
      </section>
    </main>
  );
}
