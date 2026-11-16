import Link from "next/link";

const steps = [
  { title: "企业概况", desc: "告诉我们您的企业信息以及适用的法规范围。" },
  { title: "HACCP 团队", desc: "预备步骤 1——组建负责本计划的多学科团队。" },
  { title: "GMP 与前提方案", desc: "卫生、清洁消毒、虫害控制、培训等前提方案。" },
  { title: "供应商", desc: "建立合格供应商清单、保证书和认证。" },
  { title: "产品", desc: "预备步骤 2 和 3——描述产品、分销、预期用途和消费者。" },
  { title: "工艺流程", desc: "预备步骤 4 和 5——绘制流程图并在现场确认。" },
  { title: "配方", desc: "原料级详细信息，与合格供应商清单关联。" },
  { title: "危害分析", desc: "原则 1——每个步骤的生物、化学、物理和放射性危害。" },
  { title: "CCP 判定", desc: "原则 2——Codex 四问判定树，智能评估。" },
  { title: "预防控制措施", desc: "原则 3-7——关键限值、监控、纠正、验证、记录。" },
  { title: "召回计划", desc: "指定召回团队角色和联系人，跟踪模拟召回。" },
  { title: "SOP", desc: "过敏原声明、供应商验证、计划验证与再评估等。" },
  { title: "审核与导出", desc: "以 Word 文档形式下载可审计的 HACCP 计划。" },
];

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-20">
      <div className="text-center">
        <p className="text-sm font-medium tracking-wide text-brand-600">
          HACCP 计划生成器——面向中国中小食品企业运营者
        </p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          一步一步构建结构完整、可经受审核的 HACCP 计划
        </h1>
        <div className="mx-auto mt-5 max-w-2xl space-y-3 text-left text-base leading-relaxed text-slate-600">
          <p>
            本向导按 <strong className="text-slate-700">Codex Alimentarius / NACMCF</strong> 的 HACCP
            框架组织，引导您逐步完成<strong className="text-slate-700">5 个预备步骤</strong>与<strong className="text-slate-700">7 项核心原则</strong>，产出危害分析、CCP 判定、预防控制与配套 SOP 齐备的计划文档，并标注各条对应的国标条款。
          </p>
          <p className="pt-2 text-slate-500">
            如需要为多个产品分别建立计划，逐个添加产品，即可自动生成各自的工艺流程、配方与危害分析。
          </p>
        </div>
        <div className="mt-9 flex justify-center gap-3">
          <Link
            href="/register"
            className="rounded-lg bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-md shadow-brand-600/20 transition-all hover:bg-brand-700 hover:shadow-lg hover:shadow-brand-600/25"
          >
            开始创建计划
          </Link>
          <Link
            href="/pricing"
            className="rounded-lg border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-600 transition-all hover:border-slate-400 hover:text-slate-900"
          >
            查看价格
          </Link>
        </div>
      </div>

      <div className="mt-20 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <div
            key={s.title}
            className="group rounded-xl border border-slate-200 bg-white p-5 transition-all hover:border-slate-300 hover:shadow-md"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-sm font-semibold text-brand-600 transition-colors group-hover:bg-brand-100">
              {i + 1}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-slate-900">{s.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{s.desc}</p>
          </div>
        ))}
      </div>

      <div className="mx-auto mt-16 max-w-3xl rounded-lg border border-slate-200 bg-slate-50 p-5 text-left">
        <h2 className="text-sm font-semibold text-slate-700">本工具覆盖什么、不覆盖什么</h2>
        <div className="mt-3 grid gap-4 text-xs leading-relaxed text-slate-600 sm:grid-cols-2">
          <div>
            <p className="font-medium text-slate-700">已覆盖</p>
            <ul className="mt-1.5 space-y-1">
              <li>· Codex/NACMCF 的 5 个预备步骤与 7 项原则结构</li>
              <li>· GB 14881-2025 食品生产通用卫生规范（前提方案与卫生管理条款）</li>
              <li>· GB 2760-2024 食品添加剂使用（限量查表顺序与复配规则）</li>
              <li>· GB 7718-2025 致敏物质八类强制标示</li>
              <li>· 9 CFR 416 卫生标准操作程序（出口美国肉禽企业的 SSOP 要求）</li>
              <li>· 召回计划、供应商验证、模拟召回等配套程序</li>
            </ul>
          </div>
          <div>
            <p className="font-medium text-slate-700">不覆盖（须另行专业处理）</p>
            <ul className="mt-1.5 space-y-1">
              <li>· 美国 FDA 水产品（21 CFR 123）、果汁（21 CFR 120）专项 HACCP 要求</li>
              <li>· 美国 FSIS 肉禽 HACCP（9 CFR 417，与本工具的 SSOP 部分不同）</li>
              <li>· 加拿大 CFIA 相关要求</li>
              <li>· GFSI 基准认证（BRCGS / IFS / FSSC 22000 / SQF）的条款符合性</li>
              <li>· 关键限值的工艺验证（如热穿透试验、杀菌强度计算）</li>
              <li>· 出口目标市场的注册、备案与口岸要求</li>
            </ul>
          </div>
        </div>
        <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-500">
          上述未覆盖项不是"将来再说"的路线图，而是本工具<strong className="text-slate-600">当前不承担</strong>的判断。需要时请咨询对应市场的合规顾问或认证机构。
        </p>
      </div>

      <p className="mt-10 text-center text-xs text-slate-400">
        本工具仅协助起草 HACCP 计划，不能替代贵企业负责食品安全的主管人员、食品安全顾问或相关机构的审核。
      </p>
    </main>
  );
}
