# HACCP-Builder｜食品安全管理体系专业评价与持续改进平台

面向食品企业提供 HACCP 计划相关工作的专业辅助。产品按 V3.0 设计提供三个并列主入口
（定义见 `src/domain/plan/planIntent.ts`，首页 `/` 直接展示）：

- **新建计划**（`/plans/new`，内部键 `CREATE`）：从空白开始或上传辅助资料，系统给出危害与控制建议，由企业决定是否采纳。
- **审核计划**（`/plans/review`，内部键 `REVIEW`）：上传已有 HACCP 计划，保留原文定位，识别遗漏、矛盾与证据不足，形成可追溯审核发现。
- **修订计划**（`/plans/update`，内部键 `UPDATE`）：上传现行计划或选择已有计划作为基线，登记变化并辅助影响分析与复评。

共同原则是**“系统建议—企业决策”**：共享同一套专业知识库，由系统提供带依据与适用边界的建议或发现，
企业逐项决定是否采纳（采纳 / 修改后采纳 / 不采纳 / 暂缓 / 需补充信息）并记录理由；采纳后写入计划草稿。
**本系统不管理企业内部复核人、批准人或审批流**（V3.0 契约明确拒绝这类字段）。详细设计见
`docs/v3.0/V3.0-重构计划书.md`；早期导入核对与研究链路的历史设计见
[V2.1 开发设计](docs/食品安全管理体系专业评价与持续改进平台开发设计-V2.1.md)。

> 本平台用于协助核对、起草与留痕，不能替代企业食品安全负责人、食品安全顾问或监管/认证机构的审核与签署。

## V3.0「系统建议—企业决策」分阶段落地状态

- **阶段 0（已完成）**：冻结三入口与建议/决策 Zod 契约（`src/domain/plan/suggestionContracts.ts`），禁止企业内部复核人/批准人等字段进入 V3 载荷；详见 `docs/v3.0/阶段0-领域契约与接口规范.md`。
- **阶段 1（已完成）**：`AnalysisSuggestion`（不可变）与 `EnterpriseDecision`（只追加）持久化、行锁 + `expectedLatestDecisionId` 乐观并发控制与决策 API；只有 `DRAFT` 修订可记录新决策；采纳/修改后采纳写入修订级 `FieldFact`（`field='v3.suggestion'`、`scope=suggestionId`），随冻结纳入快照并继承非 `REJECTED` 项；详见 `docs/v3.0/阶段1-持久化与决策接口实施记录.md`。
- **阶段 2（已完成）**：共享危害候选、显著性收敛包装与控制建议桥接包（`src/modules/plans/engines/`）接通，并把“建议—决策”接入**新建计划（`taskMode='CREATE'`）的危害分析页**：
  - 危害分析页展示 V3 建议工作区：可生成/重新分析建议（新 `suggestionId` + `supersedesSuggestionId` 关联旧建议，初始 `PENDING` 不继承旧决策）、查看结构化 `basis`/`limitations`/`missingFacts`、绑定 `knowledgeVersion`（`KB-YYYY.MM.N`）与 `ruleVersion`（`x.y.z`）、`isKnowledgeStale` 过期提示、5 种企业决策与乐观并发冲突自动刷新；非 `DRAFT` 修订只读。
  - 控制建议桥接 `controlMatrix`、`controlMechanisms`、`controlBasis`、`controlDecisions`：保留 `matchControl` 的 `CANDIDATE`/`NEED_LINK` 匹配状态与机理卡作用局限，列出控制分类（`classDecision`）与依据验证（`basisDecision`）待补事实，**不自动判定 CCP/OPRP、不宣称控制已验证**；控制矩阵未收录精确映射的危害改产 `EVIDENCE_GAP` 缺证提示，不跨桶硬套措施。
  - 指南参考候选同样走 V3 建议—决策流程，并标明非约束性参考指南性质、不预填 S/L；系统建议与决策本身**不直接改写产品级 `Hazard` 表**，采纳结果先进入草稿建议采纳项（`v3.suggestion` FieldFact），再由阶段 3 的显式同步动作物化到草稿危害表。
  - 历史兼容工作区（`taskMode` 为 `null`）保留原“加入计划”直接写入危害表方式并在页面上明示；详见 `docs/v3.0/阶段2-共享专业引擎与新建计划建议决策实施记录.md`（阶段 2 已合并进 `main`）。
- **阶段 3（已完成于 `feature/v3-0-stage3` 分支，合并状态以 `main` 为准）**：完善新建计划（`CREATE`）全流程前端草稿闭环：
  - 显式物化同步（`POST /api/plans/[id]/draft-closure/materialize` 与服务 `draftClosure.service.ts`、纯规划器 `src/domain/plan/draftMaterialization.ts`）：由用户点击触发，把当前草稿中 `CONFIRMED` 的 `v3.suggestion` 采纳项幂等写入产品级 `Hazard` 草稿（含修改后采纳的 `modifiedContent`），使第 8 步 CCP 判定页、第 9 步预防控制页与现有 Word 计划书导出直接读取。
  - 严格边界：指南参考候选物化后 S/L 恒为 `PENDING`（不代填指南分值）；显著性只来自被采纳的 `SIGNIFICANCE_ASSESSMENT`（不单独新建危害行）；控制建议只把措施名称合并进 `controlMethod`，**不改写 `managementMode`、四问作答、`criticalLimit`/`actionCriterion`**；证据缺口采纳项保留在草稿项中跟踪。
  - 幂等与人工保护：`originFacts.v3` 记录来源建议、决策 ID 与上次物化快照（键序无关 canonical JSON 比对）；人工修改过的字段与已存在的人工危害不被覆盖、不重复建行；后续改为不采纳/暂缓时，仅撤回无其他采纳来源且未被人工改动的纯净物化行，其余保留并提醒核对。
  - 新建计划全流程草稿闭环面板（`V3DraftClosurePanel`，挂载于 `CREATE` 计划布局、默认在“审核与导出”页展开，不改变 `WIZARD_STEPS` 顺序）：统一展示草稿修订、活动建议待决策数、已采纳草稿项与危害物化同步状态、12 类草稿一致性/缺口核对提醒（只提醒不作内部审批门槛）、一键同步、历史冻结快照只读查看与“冻结技术快照检查点 / 从冻结快照恢复当前草稿”入口。详见 `docs/v3.0/阶段3-新建计划全流程前端草稿闭环实施记录.md`。
- **后续阶段（尚未实施）**：阶段 4 审核计划发现清单、逐项处理理由与审核报告；阶段 5 修订计划变化登记、影响分析与新旧对比；阶段 6 观察期满后再清理旧兼容字段（须用户再次确认）。

计划工作区遵循《国际食品法典委员会》(Codex Alimentarius) / NACMCF 的 HACCP 结构——
**5 个预备步骤 + 7 项原则**。

## 已实现的已有计划主路径

当前工程能力：

- **成员隔离** — 组织、场所、成员、角色与有效期；同名组织按 id 隔离，旧计划保留所有者入口
- **计划修订** — 追加 `PlanRevision` / `StepRevision` / `FlowEdge` 快照，不覆盖旧修订
- **业务对象与生产线主数据** — 生产线、产品、产品组、组织/场所主数据、评价期间和范围（注：早期 `HaccpStudy` 等 Study 专用表已在 2B 阶段归档下线）
- **多格式解析（研究/资料链路 `src/lib/studyParsers.ts`）** — 服务端 SHA-256 去重、不可变原件保存；DOCX / DOTX 解析、XLSX 工作簿解析、PDF 文本层提取；旧 DOC 转换处理，扫描件 / 图片 / XLS 转人工定位
- **旧计划导入与原文核对（`/imports` 批次链路）** — Word / DOTX 解析、旧 DOC 服务端转换；保存文件版本、解析批次、原文锚点、核对记录；该批次链路对 PDF / XLSX 按人工定位处理（与上一条为两条不同链路）
- **字段冲突消解** — 跨来源候选按字段和范围分组，核对人修订后追加事实版本，保留所有来源原文
- **同名步骤配对** — 只生成 `IM-02` 待核候选，必须人工确认，不按名称自动连线
- **旧库只读盘点** — 按当前账号可查看计划统计新旧判定树回答，保留 `false` 值，不写回、不生成批准记录

界面入口：登录后从 `/dashboard/import` 进入已有计划核对，从 `/dashboard/organizations`
配置组织、场所与成员。

## 计划工作区左侧导航（12 个编号模块 + 变更与再分析）

顺序由 `src/components/WizardNav.tsx` 的 `WIZARD_STEPS` 唯一定义，并有 `tests/wizard-nav.test.ts` 固化：

1. **企业概况** — 企业名称、地址、食品类别、负责人与联系方式，以及「法规范围初筛」（拟核对的法规标准体系支持 GB、Codex、FDA、FSIS 及 21 CFR Part 123 / 120、9 CFR Part 417 专项选择）。
2. **HACCP 团队（预备步骤 1）** — 组建负责本计划的多学科团队。
3. **供应商** — 建立并维护合格供应商清单、保证书与认证。
4. **产品（预备步骤 2 和 3）** — 描述每个产品的组成、分销、预期用途与预期消费者（可单设产品级监管范围覆盖）。
5. **工艺流程（预备步骤 4 和 5）** — 绘制流程图并在现场确认。
6. **配方** — 原料级详细信息：占配方比例、功能作用、关联供应商、原产国、是否过敏原等。
7. **危害分析（原则 1）** — 每个工艺步骤的危害候选建议与核对提示，附 21 CFR Part 123 / 120、9 CFR Part 417 法规知识库速查面板；对水产品按 FDA 2022 年 6 月版水产品指南（非约束性参考）给出标明出处与页码的危害参考候选。
8. **CCP 判定（原则 2）** — Codex 四问判定树，每次作答后服务端重新评估。
9. **预防控制措施（原则 3-7）** — 关键限值、监控、纠正措施、验证、记录保存、责任人。
10. **召回计划** — 指定召回团队角色与联系人，并记录年度模拟召回。
11. **配套模板库（自愿选用）** — 集中提供全部 GMP/前提方案、SSOP、运行 SOP、SC 管理制度、专项计划与召回参考模板（53 个目录条目）。原 `/gmp`、`/sops` 独立页面已合并并通过路由重定向至 `/templates`。
12. **审核与导出** — 计划书文控信息、纳入模板选择与 Word 导出（主计划书导出为 13 章结构，另保留旧版合订本导出入口）。
- **计划维护 · 变更与再分析**（未编号链接）— 登记变更并生成受影响模块链接与再分析提示。
- **控制台** — 计划列表，支持新建、重命名、删除计划。

## 法规框架

本应用遵循 **Codex/NACMCF 的 HACCP 结构**（5 个预备步骤 + 7 项原则），这是国际上普遍
认可并采用的 HACCP 实施框架。各 SOP 模板的法规依据标注为：

- **CAC**：《食品卫生通则》（CAC/RCP 1-1969）
- **中国**：《食品安全国家标准 食品生产通用卫生规范》（GB 14881-**2025**，2026-09-02 实施，
  替代 GB 14881-2013）；食品添加剂限量引用《食品安全国家标准 食品添加剂使用标准》
  （GB 2760-**2024**，2025-02-08 实施，替代 GB 2760-2014）
- **过敏原**：按法域分开维护（`src/domain/hazard/allergenLibrary.ts`）——
  **GB 7718-2025**（2027-03-16 实施）八类强制标示；**Codex** 八类 + 芝麻 + 亚硫酸盐；
  **美国 Big 9** 含芝麻。芝麻与亚硫酸盐**不属**国标八类，中国境内为自愿标示。
  GB 14881-2025 第 8.4 条首次在国标层面提出致敏物质管理要求

> GB 14881-2025 相对 2013 版：删除「管理制度和人员」整章（章号前移，原第 14 章「记录和
> 文件管理」现为第 13 章）、5.x 设施条款全部重编、新增附录 A「HACCP 原理及其应用指南」、
> 新增寄生虫控制与致敏物质管理、微生物监控扩展至非食品接触表面。各模板引注均已按
> 2025 版条号重新映射，对照明细见 `docs/GB14881-2025-换版对照.md`。
>
> 标准引用一律带年份。`tests/standards-version.test.ts` 会校验 `src/` 中
> GB 14881 / GB 2760 / GB 7718 / GB 5749 的年份口径，并禁止出现已废止版本
> （2013 / 2014 / 2011），防止旧版条号与限量混入交付文档。

本构建是**通用/跨行业**的，不针对特定食品行业分支应用逻辑。您可以在「企业概况」步骤
记录食品类别，并在模板文档中按需补充所在行业的具体要求。

## 覆盖范围与不覆盖项

对外表述必须与实现一致。以下清单是**代码事实**，改动前请先用 grep 核对。

### 已覆盖（模板与判定逻辑中确有对应实现）

| 法域 / 框架 | 依据 | 实现位置 |
|---|---|---|
| Codex / NACMCF | CAC/RCP 1-1969（CXC 1-1969 (2022) 对标），5 个预备步骤 + 7 项原则 | `ccpDecisionTree.ts`（四问判定树）、`src/lib/m0b.ts` CXC profile、主计划书 13 章导出（`src/modules/export/planDocx.ts`） |
| 中国 · 卫生规范 | GB 14881-2025（2026-09-02 实施） | 模板法规依据段映射（模板库共 53 个目录条目）+ `m0b.ts` GB 规则核对 |
| 中国 · 食品添加剂 | GB 2760-2024（2025-02-08 实施） | `sc_02` 4.2.8、`foodCategories.ts` 附录 E 分类 |
| 中国 · 致敏物质 | GB 7718-2025（2027-03-16 实施）、GB 14881-2025 第 8.4 条 | `allergenLibrary.ts`、`allergen_control`、`label_inspection` |
| 中国 · 饮用水 | GB 5749-2022 | `ssop_01_water`、`water_potability` |
| 美国 · 预防性控制（一般食品） | FDA 21 CFR Part 117 Subpart C（及 Part 117 其他子部分） | 61 个条款官方英文全文知识库（`/knowledge` 法规原文全文检索）+ `src/lib/m0b.ts` FDA profile（§117.130 危害分析等规则） |
| 美国 · 水产品 HACCP | 21 CFR 123（即 21 CFR Part 123，官方 eCFR 时点 XML 快照） | 13 个条款全文知识库、15 项初筛规则 `SH-01`～`SH-15`（`src/modules/screening/cfrHaccpRules.ts`），统一检索入口为 `/knowledge`（`/api/knowledge/catalog`；原接口 `/api/knowledge/haccp-regulations` 保留） |
| 美国 · 果汁 HACCP | 21 CFR 120（即 21 CFR Part 120，含 5-log 削减与 §120.25 验证） | 15 个条款全文知识库、15 项初筛规则 `JH-01`～`JH-15`，统一入口 `/knowledge` |
| 美国 · 肉禽 SSOP | 9 CFR 416（官方 eCFR 时点 XML 快照，含 §§416.11–416.17 SSOP 专项条款） | 13 个条款官方英文全文知识库（`/knowledge`）+ `ssop_01`～`ssop_08` 模板与 `m0b.ts` FS-04/FS-05 |
| 美国 · 肉禽 HACCP | 9 CFR 417（独立 Part 417 规则组，另有 `m0b.ts` FSIS profile 内部分条款） | 8 个条款全文知识库、14 项专项初筛规则 `MH-01`～`MH-14`，统一入口 `/knowledge` |
| 李斯特菌环境监测 | CAC/GL 61-2007 及附件 I / II | `gmp_05_environmental_monitoring` |
| 非强制参考指南 · 水产品危害参考 | FDA《Fish and Fishery Products Hazards and Controls Guidance》（2022 年 6 月版，非约束性指南，**不是** 21 CFR 123 法规正文） | 表 3-2/3-3 物种标记与表 3-4 加工/包装标记接入危害分析页候选（`src/modules/screening/seafoodGuideHazards.ts`），写明出处、PDF 页码、中文脚注与非约束性质，不预填 S/L；1028 行矩阵亦可在 `/knowledge` 指南危害参考分类中检索 |

五部美国法规（21 CFR Part 117 / 120 / 123 与 9 CFR Part 416 / 417）的全文知识库说明（统一独立入口：知识库与法规资料中心 `/knowledge`，危害分析页仅保留跳转链接、不再内嵌三部法规速查框）：
- 共收录 **110 个条款官方英文全文**（Part 117：61 节，Part 120：15 节，Part 123：13 节，Part 416：13 节，Part 417：8 节）。
  英文标题与逐段正文取自官方 eCFR API 时点快照（`2026-09-02` 与 `2026-12-16` 两个时点一致，文件 SHA-256 锁定）；
  中文标题与要点为辅助摘译，不替代英文原文。全文 JSON 随代码提交（`src/modules/screening/data/cfrHaccpKnowledge.json` 与
  `src/modules/knowledge/data/cfrExtraKnowledge.json`），由 `scripts/build-cfr-haccp-knowledge.mjs` 与 `scripts/build-cfr-extra-knowledge.mjs` 生成。
- 另设 **FDA PCHF 草案指南官方快照全文库**（`/knowledge` 左侧目录独立分组，与法规原文分区展示）：从 FDA 官网指南汇总页逐章获取 15 个已发布单元的官方 PDF，按 SHA-256 锁定字节并提取 528 个小节英文全文（共 652 PDF 页，页码标记保留）。依据 FDA 官网站点政策（官网内容原则属公共领域；FDA 建议复制时标注复制日期并回链出处链接），逐章记录复制日期 `2026-12-30`、SHA-256、官方 PDF 链接与联邦公报通知链接。这 15 个单元当前均为草案（Draft – Not for Implementation，非约束性建议），其中第 12 章为 2026-10-22 发布版本；第 7、8、9、10、13、17 章官网仍标 Coming Soon，未伪造正文。生成脚本为 `scripts/build-pchf-guide-knowledge.mjs`（重跑字节一致）。
- 规则评估遵循 `m0b` 同一证据原则：未核实版本/日期/适用性或 `verified=false` 的事实一律返回 `UNKNOWN`
  或 `NOT_APPLICABLE`，不作 `PASS` / `FAIL` 结论；所有结果 `previewOnly=true`。
- `/knowledge` 除法规全文外还收录（严格区分内容性质与适用边界）：
  1. **国标与国际方法定位卡**：GB 14881-2025、GB 2760-2024、GB 7718-2025、GB 5749-2022、CXC 1-1969 (2022) 的条款定位与候选核查规则，
     以及 ISO 22000:2018（现行本体）/ Amd 1:2024 / FSSC 22000 V7（ISO 22002-x:2025）版本状态导航；受版权保护的标准**不复制原文全文**，
     卡片提供官方查询/获取入口。
  2. **前提方案 PRP 审核提示**：26 条 ISO 22002-1:2025 / ISO 22002-100:2025 章节复核提示（内部审核提示，非标准原文翻译）。
  3. **指南危害参考（非约束性）**：左侧菜单分组展示——
     - **食品组危害矩阵**（`食品组危害矩阵（16 大组，原料亚类→生物/化学危害标记+脚注）`）：PCHF 附录 1 的 1A–1P（生物）/ 2A–2P（化学）共 32 组（28 张 X 标记矩阵表 + 2A/2F/2M/2N 四组叙述说明）、218 个原料/食品亚类行（生物 183 + 化学 35）、499 处 X 标记与 65 条表下脚注全文，逐行标注官方 PDF 页码；支持中文/英文检索（如“生乳/沙门氏菌/铅”），搜索“铅”仅召回真正标记铅的行，且可直接在矩阵视图打开或在 PCHF 阅读器查看 A1.10 / A1.11 官方快照原文。
     - **工艺与设施危害参考**：FSIS 肉禽危害与控制指南 47 个工序组、145 行潜在危害与控制措施参考、235 条分组建议核查问题与 11 条通用问题，并设 PCHF §3.3.4 / §3.3.5 / A1.7 / §3.4.2.3 / §3.5 与附录 1 官方表格全文专题直达。FSIS 本地副本来源如实标注为“用户提供，检查人员核查参考，不作为企业法规义务，未与官网逐字节比对”。
     - **水产品物种矩阵**（1028 行，表 3-2/3-3/3-4）、**附录 1 官方表格全文**（跳转 PCHF 阅读器 app1 单元 A1.10/A1.11）、**指南出处与章节导航**（4 份指南出处卡），以及原 27 条参考条目改名的 **特定规则候选条目（27 条）**（仅为特定核查规则的候选提示，不再代表全部危害参考）。
     - 以上全部为**非约束性参考指南/草案**（非 21 CFR 法规正文），不预填 S/L、不自动判 CCP/OPRP；**X 标记不等于显著危害、矩阵空白格或“No common hazard”不等于排除危害**。
  4. **控制措施与依据卡**：28 个控制码的作用目标、适用条件、确认与持续验证思路、能力局限与复核提示定位。
- 结构化矩阵快照入库与可复现构建：CI/生产运行时只读 git 跟踪的 JSON（`src/modules/knowledge/data/app1HazardMatrix.json` 与 `fsisHazardMatrix.json`），不依赖本机 PDF；重新生成脚本为 `scripts/build-app1-hazard-matrix.py`（`python -X utf8` 或本机 `py -X utf8`，依赖 `pdfplumber`）与 `scripts/build-fsis-hazard-matrix.mjs`（`node`，或 `npm run app1:matrix:build` / `npm run fsis:matrix:build`），均锁定源 PDF / 提取索引的 SHA-256 且输出不含运行时日期（重跑字节一致）。
- 原文快照与官方链接随代码附在 `benchmark/m0/sources/`；`tests/cfr-haccp-knowledge.test.ts` 与 `tests/knowledge-center.test.ts`
  逐段核对收录正文与官方 XML 零差异、条款号真实存在。

FDA 2022 年 6 月版水产品指南危害参考候选（方案 A）的边界说明：
- **参考性质**：该指南是 FDA 非约束性行业指导文件，**不是法规正文**，也不替代 21 CFR Part 123 的强制要求。
  每条指南候选的 `basis`（及点击“加入计划”后持久化的 `originFacts.sources`）均写明指南标题、原件文件名、
  SHA-256 前缀、表号与 PDF 页码、适用脚注中文译文、“非约束性参考”声明及当前环境本地原件核验状态，页面上同时展示显式参考说明卡片。
- **快照与本地原件分离**：原 PDF（553 页）与整页提取索引属本地参考件（`benchmark/m0/sources/.gitignore` 不入库），
  线上候选读取随代码提交的原表行标记快照 `src/modules/screening/data/seafoodGuideMatrix.json`
  （由 `scripts/build-seafood-guide-matrix.mjs` 从 SHA-256 核验后的本地索引生成，共 1028 行表 3-2/3-3/3-4 行数据），
  因此 CI 公共门禁和未放置 PDF 原件的部署环境也能正常出候选，并在 `basis` 中如实注明“本地原件未检出可核验副本，请对照官方原文复核”。
- **候选来源**：物种相关候选取自指南原表 **表 3-2**（脊椎动物物种，PDF 第 34–70 页）与 **表 3-3**
  （无脊椎动物物种，PDF 第 71–82 页）的实际标记列（含 `CFP`/`ASP`/`PSP`/`PFP` 等官方毒素代码对应到具体毒素术语）；
  加工/包装相关候选取自 **表 3-4**（PDF 第 83–86 页）的成品类别+包装方式标记行。原表空白列不硬造物种候选，
  捕捞水域病原体（CHP 4，表 3-2 表题注 17）等非打勾提示以核对问题呈现。
- **位置与不预填 S/L**：物种候选只挂原料验收类工序（无独立验收工序时暂挂首步并明确标注）；表 3-4 候选按
  成品类别、低氧/非低氧包装方式匹配后按工序语义挂接到相关步骤，未匹配工序的章节以问题提示人工归属。
  指南不提供企业特定步骤的 S/L 分值，本来源新增候选一律**不预填 `assessment`**，入库后 S/L 与显著性均为
  “待评价（PENDING）”，也不自动判定 CCP/OPRP；若本系统已有同概念候选，则把指南出处合并进其 `basis` 而不重复建卡。
- **物种匹配局限**：按中文俗名/英文市场名单词匹配表 3-2/3-3 的 `MARKET NAMES` 行（避免把泛称“鱼”映射成全部鱼类），
  候选同时列出匹配到的英文市场名与拉丁名供企业核对；未做拉丁学名逐条鉴定，也不排除物种替代/误标风险
  （提示企业另核指南表 3-1，PDF 第 33 页）。测试见 `tests/seafood-guide-candidates.test.ts`。

### 不覆盖（当前不承担相应判断，**不得**在文案中声称覆盖）

- **加拿大 CFIA**：全库 0 次实质实现，仅在过敏原提示中提及加拿大额外致敏原
- **GFSI 基准认证（BRCGS / IFS / FSSC 22000 / SQF）**：无条款映射层。
  这类审核以条款为索引取证，与本工具的"按 HACCP 环节组织"结构不同
- **Part 123 / Part 120 / Part 417 的全部子条款执法级判定**：上述三部分目前实现为
  全文知识检索 + 重点条款初筛核对清单（44 项规则），不等于覆盖每一子项行政处罚要件；
  水产品指南参考候选也不代表指南数值限量的自动合规核算或热杀菌/冷冻杀灭参数自动验证
- **关键限值的工艺验证**：热处理验证、杀菌强度计算、热穿透试验等需要工艺权威
  或第三方实验室介入，工具只提供填写字段
- **出口目标市场的注册、备案、口岸要求**

上述任一项若要转为"覆盖"，需先落地条款级实现并在此表登记，**不得先改文案**。

## 技术栈

- **Next.js 14**（App Router）+ TypeScript + Tailwind CSS
- **Prisma** ORM，目标数据库 **Postgres**（本机可用 Docker 运行，或使用 Neon/Supabase 等免费实例）
- **NextAuth**（邮箱 + 密码凭据登录，bcrypt 加密，JWT 会话）
- **Stripe** 计费（仅可选周期存储订阅，用于延长默认数据保留期；Word 导出对所有有权限用户免费）
- **docx** 生成导出的 Word 文档

## 本地运行

```bash
cd haccp-builder
npm install
cp .env.example .env        # 至少填写 DATABASE_URL（Postgres）和 NEXTAUTH_SECRET
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

`schema` 面向 Postgres——即使本地开发 `DATABASE_URL` 也须指向真实的 Postgres 实例。
可使用免费的 [Neon](https://neon.tech) 或 [Supabase](https://supabase.com)，或在本地运行：

```bash
docker run -d --name haccp-postgres -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=haccp_builder -p 5432:5432 postgres
```

启动后访问 `http://localhost:3000`：注册账号、选择新建/审核/修订入口，按 12 个编号模块及「变更与再分析」逐项填写。
Word 导出无需解锁或付费（`canExportPlan()` 恒为 `true`，导出接口仅校验登录与计划访问权限）。
`STRIPE_SECRET_KEY` 为空时，仅存储订阅 checkout 不可用（返回 501），不影响计划向导和 Word 导出。

## 数据模型

详见 `prisma/schema.prisma`。核心实体：

- `User` — 账号与存储订阅/保留状态
- `Organization` / `Site` / `Membership` — 组织、场所与成员角色权限（与旧 `userId` 所有者并存）
- `Plan` — 一个 HACCP 计划工作区（`taskMode` 区分 `CREATE` / `REVIEW` / `UPDATE`），持有序列化的 JSON `facilityProfile`，并关联 `products`、`vendors`、`sops`、`recallContacts`、`mockRecallRecords`、`haccpTeamMembers`、`exports` 与 `revisions`
- `PlanRevision` / `StepRevision` — 追加式计划修订与步骤快照（旧修订不覆盖）
- `AnalysisSuggestion` / `EnterpriseDecision` — V3.0「系统建议—企业决策」记录（建议只追加、决策只追加不修改，只记企业是否采纳及理由，不存内部审批字段）
- `HaccpTeamMember` — 预备步骤 1：HACCP 团队（区别于 `RecallContact` 召回团队）
- `Vendor` — 全厂合格供应商清单，可由配方的 `Ingredient` 关联
- `Product` — 厂内一个产品：预备步骤 2、3 的产品字段 + 预备步骤 5 的现场确认字段，
  并拥有自己的 `processSteps` 与 `ingredients`
- `Ingredient` — 产品级原料：名称、占配方比例、功能作用、可选关联 `Vendor`、
  原产国、过敏原标记与类型（由 Codex/GB 7718 过敏原清单提示）。驱动建议危害
  与按产品的过敏原声明
- `ProcessStep` — 产品工艺流程中的一个步骤（预备步骤 4）
- `Hazard` — 某步骤的一个危害，含 CCP 四问判定树的作答、`ccpStatus` 及预防控制字段（原则 3-7）
- `Sop` — 生成/编辑后的 GMP 或食品安全文档
- `RecallContact` / `MockRecallRecord` — 召回团队与模拟召回日志
- `PlanExport` — 导出文件记录（审计/再下载用）

> 多个字段（会员等级、计划状态、危害类型/严重度/可能性、CCP 状态）遵循既有约定
> 以 `String` 存储，允许值在 schema 注释与应用代码中说明。

## 核心逻辑

- `src/domain/ccp/ccpDecisionTree.ts` — Codex 四问 CCP 判定树的纯函数实现；危害 API 路由在每次
  作答更新后于服务端重跑，`ccpStatus` 绝不信任客户端传入
- `src/domain/hazard/hazardLibrary.ts` — 按工艺步骤名称的预填危害建议，以及按过敏原原料
  在接收/混合/包装/换产等步骤生成交叉接触危害建议
- `src/domain/hazard/allergenLibrary.ts` — 对齐 Codex 过敏原清单与 GB 7718 的主要过敏原清单
- `src/domain/sop/sopTemplates.ts` — GMP/前提方案、召回计划及剩余食品安全 SOP 的起始模板，
  法规依据标注为 CAC/RCP 1-1969 与 GB 14881-2025；`allergen_control` 模板为**按产品**生成，
  直接取自每个产品的 `Ingredient` 记录
- `src/modules/export/legacyDocx.ts` — 通过 `docx` 包将整个计划组装为单个 Word 文档
- `src/modules/plans/entitlements.ts` — 用户/计划权限的统一来源（导出门控、保留窗口、订阅状态）

## 隐私与数据安全

- **按计划与组织权限隔离**。API 路由从已签名会话解析当前用户（`src/infra/session.ts`），通过
  `src/modules/auth/access.ts`（`getAccessiblePlan` / `assertCan`）校验访问权与角色权限矩阵：
  兼容旧 `Plan.userId` 所有者入口，组织/场所成员按 `ROLE_ACTION_MATRIX` 授权（如 `plan:read` / `plan:write`）。
  不存在接受裸 plan/product/step/hazard/ingredient id 而不校验访问权的接口。
- **凭据登录而非 OAuth**。邮箱 + 密码（bcrypt 12 轮哈希），会话为签名的 JWT（`NEXTAUTH_SECRET`）。
- **保留模型**。标准套餐的计划在创建时设置 `retentionExpiresAt`
  （`DEFAULT_RETENTION_DAYS`，默认 90 天），订阅事件时刷新；有效的存储订阅会移除该期限。
  > 清理任务由部署方通过 `POST /api/cron/retention-purge` 定时调用（见
  > DEPLOYMENT.md），需设置 `CRON_SECRET`；未配置时该端点拒绝执行。
- **用户主动删除**。`DELETE /api/plans/[id]` 通过级联删除删除计划及其全部关联数据。
  控制台提供「删除」按钮并带二次确认。

## 计费模型

Word 导出对所有有权限的计划用户免费（不检查付费字段）。可选的周期存储订阅
（`User.storageSubscriptionEnd`）用于移除默认数据保留期限。使用 Stripe Checkout
（`/api/billing/checkout`，仅 `type: "storage_subscription"`），由 webhook
（`/api/billing/webhook`）完成履约。未设置 `STRIPE_SECRET_KEY` 时，两个路由返回
501，不影响任何导出或向导功能。

正式启用存储订阅：在 Stripe 创建一个周期价格，设置 `STRIPE_SECRET_KEY`、
`STRIPE_WEBHOOK_SECRET`、`STRIPE_PRICE_ID_STORAGE_SUBSCRIPTION`，并在 Stripe
后台注册 webhook 端点（监听 `checkout.session.completed`）。

## 待办事项 / 后续计划

1. **账户删除流程** — 尚无用户可见的「删除账号及全部数据」动作（级联关系已就绪）。
2. **邮箱验证 / 密码重置** — 注册即刻完成，无邮箱验证环节。
3. **PDF 导出** — 在 docx 之外按需增加。
4. **导出层面的企业自行确认记录** — 本系统按 V3.0 边界不建设企业内部复核/批准工作流；
   如未来增加导出附注，仅展示企业自行填写的确认信息与「用户采纳/拒绝建议」的决策留痕。
5. **模板与判定树语言的法规复核** — 模板语言遵循标准 Codex/NACMCF 结构，未经食品安全
   顾问、律师或监管机构审查，请作为起草起点而非合规保证。
6. **生产数据库** — Postgres 已是配置的 provider（见 DEPLOYMENT.md）；字符串类型的枚举字段
   与 JSON 字符串 `facilityProfile` 可按需转换为原生 Prisma `enum`/`Json` 类型。
