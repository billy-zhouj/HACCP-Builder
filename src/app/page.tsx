import Link from "next/link";

const entries = [
  {
    no: "01",
    badge: "建立新计划",
    title: "新建计划",
    href: "/plans/new",
    scenario: "还没有 HACCP 计划，或不想直接沿用旧计划的结论。",
    capabilities: [
      "可不上传资料、从空白开始；也可上传相关资料辅助建档。",
      "只提取产品名称、原辅料、包装材料、工序等基础事实与工艺流向线索，逐条核对后再采用。",
      "即使上传旧计划，原资料的 CCP/OPRP 判定、关键限值和监控结论也只作参考展示，不继承进新计划。",
    ],
    boundary: "产出：经你核实的新计划基础草稿。",
    cta: "进入新建计划",
    primary: true,
  },
  {
    no: "02",
    badge: "核对现有计划",
    title: "审核计划",
    href: "/plans/review",
    scenario: "已有 HACCP 计划，想检查遗漏、矛盾、证据不足及依据是否充分。",
    capabilities: [
      "上传完整计划书（Word / PDF），还原原文结构、原有判断及原文位置。",
      "对照工艺、危害、控制措施与依据，提示可能遗漏的危害、显著性理由不足或控制覆盖缺口。",
      "系统只提出审核发现和建议，企业逐项决定是否采纳、修改后采纳、不采纳或暂缓，并记录理由。",
    ],
    boundary: "边界：不直接覆盖原计划；审核发现与控制建议是专业辅助，不代表系统替企业判定合规。",
    cta: "进入审核计划",
    primary: false,
  },
  {
    no: "03",
    badge: "基于现行版本修订",
    title: "修订计划",
    href: "/plans/update",
    scenario: "原料、配方、工艺、设备或法规发生变化，需要在现行计划基础上评估和修订。",
    capabilities: [
      "上传完整现行计划或选择已有计划作为基线，保留基线原文与原判断作为对照。",
      "登记变化事项，提示可能受影响的产品、工序、危害与控制措施，不静默改写未受影响结论。",
      "系统生成复评建议，企业决定是否采纳、调整复评范围或保留原判断，并记录处理理由。",
    ],
    boundary: "边界：不直接覆盖基线版本；复评建议是否采纳由企业自行决定。",
    cta: "进入修订计划",
    primary: false,
  },
];

const sharedFacts = [
  {
    title: "原文位置可回溯",
    text: "提取的事实和原判断都保留文件、段落或表格单元格位置；读不出或不确定的地方标为待核，不当作企业没有规定。",
  },
  {
    title: "支持常见文档与流程图",
    text: "资料上传支持 .docx、.xlsx、.pdf；可解析表格合并单元格与编号工艺描述，并对嵌入流程图做版面与离线文字核对。",
  },
  {
    title: "三类信息分开呈现",
    text: "客观事实、企业原有判断、系统核对结论分区展示。系统结论仅作核对参考，不自动采纳为企业的专业决定。",
  },
  {
    title: "企业保留决策权",
    text: "系统不自动判定计划合规，不做热穿透等工艺验证，也不替代企业食品安全负责人或审核、认证机构的审核与签署。",
  },
];

export default function HomePage() {
  return (
    <main className="bg-slate-50 text-slate-800">
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 pb-12 pt-14 sm:pt-20">
          <p className="text-sm font-semibold text-brand-700">HACCP-Builder</p>
          <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-4xl">
            HACCP 计划的新建、审核与修订
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-slate-600">
            这是一个辅助企业整理和核对 HACCP 计划的工具：从现有资料中把事实和原有判断提取清楚、附上原文位置，再做交叉对照。最终判断和决策始终由企业作出。
          </p>
          <p className="mt-3 text-sm text-slate-500">
            选择下面任一入口即可开始。未登录时会先显示登录 / 注册界面，完成后自动回到你选择的入口。
          </p>
        </div>
      </section>

      <section aria-label="三个业务入口" className="mx-auto max-w-6xl px-6 py-10 sm:py-12">
        <div className="grid gap-6 lg:grid-cols-3">
          {entries.map((entry) => (
            <article
              key={entry.no}
              className={`flex flex-col rounded-2xl border bg-white p-6 shadow-sm sm:p-7 ${
                entry.primary ? "border-brand-300 ring-1 ring-brand-100" : "border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wider text-brand-700">{entry.badge}</span>
                <span className="font-mono text-xs text-slate-400">{entry.no}</span>
              </div>
              <h2 className="mt-3 text-2xl font-bold text-slate-900">{entry.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{entry.scenario}</p>

              <ul className="mt-5 flex-1 space-y-3 text-sm leading-relaxed text-slate-700">
                {entry.capabilities.map((item) => (
                  <li key={item} className="flex gap-2.5">
                    <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                {entry.boundary}
              </p>
              <Link
                href={entry.href}
                className={`mt-6 block rounded-lg px-4 py-3 text-center text-sm font-semibold transition-colors ${
                  entry.primary
                    ? "bg-brand-600 text-white hover:bg-brand-700"
                    : "border border-slate-300 bg-white text-slate-800 hover:border-brand-500 hover:text-brand-700"
                }`}
              >
                {entry.cta} →
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section aria-label="共同能力与边界" className="mx-auto max-w-6xl px-6 pb-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-slate-900">三个入口共享的基础能力</h2>
          <div className="mt-5 grid gap-6 sm:grid-cols-2">
            {sharedFacts.map((fact) => (
              <div key={fact.title}>
                <h3 className="text-sm font-semibold text-slate-800">{fact.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{fact.text}</p>
              </div>
            ))}
          </div>
          <div className="mt-7 flex flex-col gap-3 rounded-xl border border-brand-100 bg-brand-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">知识库与法规资料中心（独立检索入口）</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                集中检索美国法规官方英文全文、中国国家标准与国际 Codex/ISO 的条款定位与方法规则、前提方案审核提示、非约束性指南危害参考和控制依据卡；按来源性质与适用边界分类展示，供人工核对参考。
              </p>
            </div>
            <Link
              href="/knowledge"
              className="shrink-0 rounded-lg border border-brand-300 bg-white px-4 py-2 text-center text-xs font-semibold text-brand-700 hover:bg-brand-50"
            >
              进入知识库 / 资料中心 →
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
