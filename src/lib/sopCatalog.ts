// Curated catalogue metadata for SOP / PRP / GMP templates.
//
// Why a separate catalogue instead of editing SOP_TEMPLATES:
// `template.key` and `template.category` are persisted on Sop rows and decide the
// Word export chapter (exportDocx section 5 vs section 10). This file ONLY adds
// display grouping, ordering, framework badges and overlap guidance, so existing
// documents, page filtering and exports are 100% unaffected.

export type SopFramework = 'SSOP' | 'GMP' | 'HACCP' | 'SC' | 'SPECIAL' | 'RECALL';

export type SopGroupKey =
  | 'ssop'
  | 'gmp_facility'
  | 'gmp_supply'
  | 'gmp_people'
  | 'gmp_system'
  | 'fs_incoming'
  | 'fs_product'
  | 'fs_verify'
  | 'sc_system'
  | 'special_plan'
  | 'recall_plan';

export interface SopGroupDef {
  key: SopGroupKey;
  label: string;
  description: string;
  order: number;
  category: 'gmp' | 'food_safety' | 'recall';
  suiteLabel?: string; // label for batch "generate remaining in group" button
}

export interface SopMetaEntry {
  key: string;
  group: SopGroupKey;
  framework: SopFramework;
  summary: string;
  overlapNote?: string;
}

// order 全局唯一且递增：既保证统一模板库按 1..11 组顺序排列，
// 也保持原 GMP 子集（10..50）和 food_safety 子集（60..100）内部相对顺序不变。
export const SOP_GROUPS: Record<SopGroupKey, SopGroupDef> = {
  ssop: {
    key: 'ssop',
    label: 'SSOP 卫生标准操作程序（8 项成套）',
    description: '国际通行的 8 项卫生标准操作程序，适合作为卫生类前提方案的骨架成套建立；与下方 GMP 程序文件可互补，不必重复建同主题文件。',
    order: 10,
    category: 'gmp',
    suiteLabel: 'SSOP（8 项）',
  },
  gmp_facility: {
    key: 'gmp_facility',
    label: 'GMP 厂房、仓储、设备与现场基础管理',
    description: '对应 GB 14881-2025 及 ISO 22000 前提方案的场地、仓储、设备、计量、班前卫生检查与环境监控（虫害单独见上方 SSOP 08）。',
    order: 20,
    category: 'gmp',
  },
  gmp_supply: {
    key: 'gmp_supply',
    label: '供应商准入、包材与运输防护',
    description: '供应链前提方案：合格供方准入、内包材食品接触符合性与储运防护。',
    order: 30,
    category: 'gmp',
  },
  gmp_people: {
    key: 'gmp_people',
    label: '组织架构、岗位职责与人员培训',
    description: '“架构图 → 岗位说明书 → 培训方案”三层人员管理文件（与下方 SC 许可制度的重叠部分已在取舍提示中标注）。',
    order: 40,
    category: 'gmp',
  },
  gmp_system: {
    key: 'gmp_system',
    label: '文件记录、内部审核与管理评审（体系运行）',
    description: 'ISO 22000 / FSSC 体系运行的程序文件（文件控制、内审、管理评审）。',
    order: 50,
    category: 'gmp',
  },
  fs_incoming: {
    key: 'fs_incoming',
    label: '运行操作 SOP（检验、接收、发运与温度）',
    description: '现场岗位照着做的操作步骤与表单，回答“具体怎么做、怎么记录”，与下方 SC 制度条款文体不同，同一事项选定一种口径即可。',
    order: 60,
    category: 'food_safety',
  },
  fs_product: {
    key: 'fs_product',
    label: '产品安全（过敏原、标签、追溯与客诉）',
    description: '产品身份与流向安全：按配方生成过敏原控制、标签核对、批号追溯及客诉调查处理。',
    order: 70,
    category: 'food_safety',
  },
  fs_verify: {
    key: 'fs_verify',
    label: '验证、纠偏与供应链确认',
    description: 'HACCP 体系确认验证、偏离纠正、供应商 CoA 验证与饮用水年度检测专项文件。',
    order: 80,
    category: 'food_safety',
  },
  sc_system: {
    key: 'sc_system',
    label: '中国 SC 食品生产许可管理制度（11 项）',
    description: '面向国内 SC 生产许可审查与日常监管的制度文本（制度条款文体）。与上方操作 SOP 同主题的条目已逐一标注区别，同一事项建议确定一份主文件，避免时限/频次口径冲突。',
    order: 90,
    category: 'food_safety',
    suiteLabel: 'SC 管理制度（11 项）',
  },
  special_plan: {
    key: 'special_plan',
    label: '专项计划（食品防护、欺诈、应急、文化与减浪费）',
    description: '对标 FSSC 22000 附加要求与体系评审常见补充项的 5 个专项计划。属于专项策划文件，按需选用；与 SSOP/GMP 日常卫生程序及召回程序边界不同。',
    order: 100,
    category: 'food_safety',
    suiteLabel: '专项计划（5 项）',
  },
  recall_plan: {
    key: 'recall_plan',
    label: '产品召回计划正文',
    description: '召回计划书面正文（自动读取「11. 召回计划」页维护的召回团队与模拟召回记录；团队与演练数据仍在该页维护）。',
    order: 110,
    category: 'recall',
  },
};

// Array order = display order inside each group (fixes SSOP 02 appearing before SSOP 01).
export const SOP_CATALOG: SopMetaEntry[] = [
  // --- GMP / 前提方案页 ---
  {
    key: 'ssop_01_water', group: 'ssop', framework: 'SSOP',
    summary: '生产用水/冰的来源与供水系统防护、水质微生物与理化指标检测频次及记录。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“水质可饮用性与年度检测 SOP”同主题。若采用 SSOP 体系，本项作为主文件即可；两份都生成时请确保检测频次与项目一致。',
  },
  {
    key: 'sanitation', group: 'ssop', framework: 'SSOP',
    summary: '食品接触面识别、清洗消毒流程（SSOP 目标/监测/纠偏/记录）、消毒剂浓度与清洁效果验证。',
  },
  {
    key: 'ssop_03_cross_contamination', group: 'ssop', framework: 'SSOP',
    summary: '清洁区与污染区分隔、人流物流走向、工器具分色专用及防交叉污染措施。',
  },
  {
    key: 'ssop_04_handwashing', group: 'ssop', framework: 'SSOP',
    summary: '洗手消毒设施配置、正确洗手消毒程序、厕所卫生维护与防污染管理。',
  },
  {
    key: 'ssop_05_foreign_material', group: 'ssop', framework: 'SSOP',
    summary: '玻璃与脆硬材料、金属及其他外来污染物的预防、定期检查与破损处置（偏卫生前提方案视角）。',
    overlapNote: '与危害分析中的物理性异物（金属屑、筛网断丝、玻璃）管控互为支撑：本项是日常卫生预防文件，不替代具体金检/筛分 CCP/OPRP。',
  },
  {
    key: 'ssop_06_chemicals', group: 'ssop', framework: 'SSOP',
    summary: '清洁剂、消毒剂、杀虫剂等化学品的采购验收、MSDS、标识、专柜上锁储存与领用稀释管理。',
  },
  {
    key: 'ssop_07_employee_health', group: 'ssop', framework: 'SSOP',
    summary: '员工上岗健康检查、传染病症状报告、个人衣帽与饰物卫生及日常作业行为规范。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“SC 05 从业人员健康检查和培训管理制度”在健康部分重叠：SSOP 07 偏现场卫生行为规范，SC 05 偏健康证+培训制度条款。',
  },
  {
    key: 'ssop_08_pest', group: 'ssop', framework: 'SSOP',
    summary: '防鼠防蝇设施布点图、外包消杀公司资质与药剂管理、服务频次监督与虫害趋势分析。',
  },
  {
    key: 'gmp_01_premises', group: 'gmp_facility', framework: 'GMP',
    summary: '厂区与车间布局、建筑结构维护、通风照明排水、防渗漏与防交叉污染设施的日常维护管理。',
  },
  {
    key: 'gmp_02_storage', group: 'gmp_facility', framework: 'GMP',
    summary: '原辅料、包材与成品分区存放、离墙离地、温湿度监控、先进先出（FIFO）与在库防护。',
  },
  {
    key: 'gmp_03_equipment', group: 'gmp_facility', framework: 'GMP',
    summary: '设备台账与维护计划、温度计/压力表/电子秤等计量器具周期校准及校准状态标识。',
    overlapNote: '与下方“预防性维护 SOP”部分重叠：本项是设备+计量校准的全生命周期程序；「预防性维护 SOP」侧重保养周期表与现场点检记录。若无额外需要，以本项为主即可。',
  },
  {
    key: 'preventive_maintenance', group: 'gmp_facility', framework: 'GMP',
    summary: '按设备保养周期表执行日常点检、润滑、易损件更换与维修验收的操作记录文件。',
    overlapNote: '与上方“设备管理与计量校准程序”重叠（本项不含计量校准细则）；如需精简文件层级可不单独生成，将保养周期表并入设备程序。',
  },
  {
    key: 'pre_operational_inspection', group: 'gmp_facility', framework: 'GMP',
    summary: '每天开班前对设备清洁、残留异味/异物、化学品撤除及员工卫生逐项检查并签字放行的操作表。',
    overlapNote: '标题虽带“SOP”，但内容属于卫生前提方案的班前执行检查，因此归入 GMP 厂房与现场基础管理组。与 SSOP 02 配套使用落地效果最佳。',
  },
  {
    key: 'gmp_05_environmental_monitoring', group: 'gmp_facility', framework: 'GMP',
    summary: '生产环境微生物（指示菌/致病菌风险点位）监测布点、取样频次、警戒/行动限与失控趋势处置。',
    overlapNote: '对低水分抹茶粉且主要杀菌（气流灭菌）之后敞口暴露较少的工艺，应结合实际暴露点与产品属性评估环境监控必要性后再定制点位，不宜照搬即食肉制品模板。',
  },
  {
    key: 'vendor_qualification', group: 'gmp_supply', framework: 'GMP',
    summary: '合格供应商准入条件、资质审查与现场评估标准、合格供方名录建立及动态淘汰。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“供应链（供应商验证）方案”高度重叠：本项偏国内通用 GMP 合格供方准入；后者偏 FSMA/出口供应链风险验证方案。建议二选一作为主文件。',
  },
  {
    key: 'gmp_06_packaging', group: 'gmp_supply', framework: 'GMP',
    summary: '内包材食品接触符合性（GB 4806 系列、GB 9685）索证、型检报告核验、验收储存与防交叉污染管理。',
    overlapNote: '可直接作为危害分析中「包材有害物质迁移」OPRP（供方符合性声明+迁移/残留报告核查）的程序文件支撑。',
  },
  {
    key: 'transportation_guarantee', group: 'gmp_supply', framework: 'GMP',
    summary: '发给承运方的书面运输卫生承诺函：不混装有毒有害物品、装货前清洁检查、温控与防雨防污染承诺。',
    overlapNote: '注意文体：这是一份对外签发的保证函件，不是内部管理程序。仅在委托外部物流且要求承运方书面承诺时使用。',
  },
  {
    key: 'corporate_structure', group: 'gmp_people', framework: 'GMP',
    summary: '企业组织架构与食品安全管理网络（文本层级结构）、汇报关系与食品安全小组构成。',
    overlapNote: '与下方“岗位说明书”及「运行操作 SOP / SC 制度」分组“SC 08 岗位管理职责”配套：本项管“谁向谁汇报”，岗位说明管“每个岗位干什么”。导出前建议核对文本架构是否符合贵司实际。',
  },
  {
    key: 'job_descriptions', group: 'gmp_people', framework: 'GMP',
    summary: '企业负责人、食品安全总监/安全员、品控与检验等关键岗位的职责、权限与任职条件说明书。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“SC 08 岗位管理职责”内容相近：本项是岗位说明书格式（一岗一表），SC 08 是制度条款格式，建议按使用场景二选一。',
  },
  {
    key: 'personnel_training', group: 'gmp_people', framework: 'GMP',
    summary: '年度 GMP、SSOP、HACCP 及岗位技能培训计划、新员工岗前培训、效果考核与培训档案管理。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“SC 05 从业人员健康检查和培训管理制度”的培训章节重叠：本项专注培训细则，SC 05 同时覆盖健康检查制度。',
  },
  {
    key: 'gmp_04_documentation', group: 'gmp_system', framework: 'GMP',
    summary: '文件编号、编制审批、版本控制与作废回收，以及记录表单保存期限、检索与归档管理制度。',
  },
  {
    key: 'gmp_07_internal_audit', group: 'gmp_system', framework: 'GMP',
    summary: '内审方案与频次、内审员独立性、检查表编制、不符合项整改跟踪及内审报告程序。',
    overlapNote: '与「运行操作 SOP / SC 制度」分组“SC 04 食品安全自查管理制度”定位相近：本项对标 ISO 22000 内部审核；SC 04 对标《食品安全法》第 47 条企业自查。建议合并成一套或二选一。',
  },
  {
    key: 'gmp_08_management_review', group: 'gmp_system', framework: 'GMP',
    summary: '最高管理者主持的定期管理评审：输入资料（内审、客诉、验证结果）、改进决议与资源投入输出。',
  },

  // --- SOP（标准操作规程）页 ---
  {
    key: 'raw_material_inspection', group: 'fs_incoming', framework: 'HACCP',
    summary: '来料感官、理化与微生物指标的检验方法、抽样规则与合格判定标准（检验技术标准）。',
    overlapNote: '与下方“接收 SOP”分工不同：本项管“检什么、怎么判合格”；“接收 SOP”管“收货时核对单据/车温/数量、办入库的流程”。二者可配套使用；SC 01 则是同一环节的制度条款版。',
  },
  {
    key: 'receiving', group: 'fs_incoming', framework: 'HACCP',
    summary: '原辅料到货接收流程：车辆卫生与温度检查、合格证明核对、数量清点、拒收条件及接收日志表。',
    overlapNote: '与上方“原料/来料检验 SOP”互补（流程 vs 检验标准）；与下方“SC 01 进货查验记录管理制度”主题相同（操作 SOP vs 制度条款），同一企业不必建两套口径不一致的接收记录。',
  },
  {
    key: 'shipping', group: 'fs_incoming', framework: 'HACCP',
    summary: '成品出库检查、承运车辆卫生与清洁状态确认、装车防护、先进先出执行及发运日志记录。',
  },
  {
    key: 'temperature_monitoring', group: 'fs_incoming', framework: 'HACCP',
    summary: '加热、冷却或冷链储存环节的温度测量点位、监测频次、温度计校准比对与超温纠偏记录表。',
    overlapNote: '抹茶粉属低水分常温产品，主要关注杀青/气流灭菌温度与仓储温湿度：灭菌温度若已定 CCP/OPRP 关键限值，以 CCP/OPRP 监控计划为准，本表可作日常监控记录模板。',
  },
  {
    key: 'allergen_control', group: 'fs_product', framework: 'HACCP',
    summary: '按本计划各产品配方自动生成过敏原清单与声明，规定交叉接触预防、清洁验证与标签核对要求。',
    overlapNote: '核心价值在“按配方自动出过敏原声明”。若配方中无致敏原料，生成后核实清单准确即可，清洁隔离措施按实际风险精简。',
  },
  {
    key: 'label_inspection', group: 'fs_product', framework: 'HACCP',
    summary: '包装标签版面与配料表、过敏原提示、执行标准、净含量及保质期信息的审核与首件标签确认。',
    overlapNote: '与上方“过敏原控制计划”配套：过敏原计划负责确认配方含什么过敏原，本项负责核对印到包装上的标签写得对不对。',
  },
  {
    key: 'traceability', group: 'fs_product', framework: 'HACCP',
    summary: '原料批号、生产批号与成品批号的编码规则及关联台账，实现正反向快速追溯与批记录管理。',
    overlapNote: '与「召回计划」页联动：本项解决“产品批次怎么编、怎么查清流向”，召回页解决“召回团队、模拟召回记录与召回正文”。',
  },
  {
    key: 'customer_complaints', group: 'fs_product', framework: 'HACCP',
    summary: '客户投诉登记、涉事批次追溯与留样核查、原因分析、退换/纠偏处理时限及客户回复记录的操作流程。',
    overlapNote: '与下方“SC 10 消费者投诉受理制度”同主题：本项是操作流程版（步骤+表单），SC 10 是制度条款版。建议二选一或合并，避免两套处理时限。',
  },
  {
    key: 'supplier_verification', group: 'fs_verify', framework: 'HACCP',
    summary: '按物料风险等级实施供应商现场审核、文件审查、第三方检测或每批 CoA 验证的计划与批准记录。',
    overlapNote: '与「GMP / 前提方案」分组“供应商与供货商资质审定程序”重叠（本项偏 FSMA/供应链风险验证方案，GMP 项偏合格供方准入）；与下方“供应商保证与 CoA SOP”不同，后者只管 CoA 和保证书核对。建议供方准入类只保留一份主文件。',
  },
  {
    key: 'vendor_guarantee_coa', group: 'fs_verify', framework: 'HACCP',
    summary: '供应商书面保证书的签署归档与有效期跟踪、每批 CoA 检测项目与限值核对及定期送第三方验证。',
    overlapNote: '是供应商管理的“文件凭证核对”细则，不包含现场审核；若已建立供方准入程序（见 GMP / 供应商组），可将本项作为其附件 SOP。',
  },
  {
    key: 'water_potability', group: 'fs_verify', framework: 'HACCP',
    summary: '饮用水符合 GB 5749-2022 的年度第三方全项检测、日常余氯/微生物自检与管网末梢取样计划。',
    overlapNote: '与「GMP / 前提方案」分组“SSOP 01 — 水（冰）安全”同主题。若已生成 SSOP 01，通常不必再生成此项，或仅保留其“年度检测安排”并入 SSOP 01。',
  },
  {
    key: 'haccp_validation_reassessment', group: 'fs_verify', framework: 'HACCP',
    summary: 'HACCP 计划实施前的控制措施确认、运行中验证活动安排，以及年度或工艺变更后的再评估记录。',
    overlapNote: '与下方“纠正措施与验证记录 SOP”分工不同：本项管“HACCP 计划本身有没有效、要不要更新”（原则 6 确认验证）；纠正措施 SOP 管“偏差发生后怎么处理产品”。',
  },
  {
    key: 'corrective_action_verification_records', group: 'fs_verify', framework: 'HACCP',
    summary: 'CCP/OPRP 偏离时的现场纠偏、受影响产品隔离与处置评估、根因分析及纠正效果验证记录。',
  },
  {
    key: 'sc_01_incoming_verification', group: 'sc_system', framework: 'SC',
    summary: '法定进货查验义务、供货者许可证与合格证明查验、进货台账记录及凭证保存期限的制度条款。',
    overlapNote: '与上方“原料/来料检验 SOP”“接收 SOP”对应：本条是监管制度文本，前两者是现场操作流程与表单。SC 许可申报材料常配本条，现场岗位另配操作 SOP。',
  },
  {
    key: 'sc_02_process_control', group: 'sc_system', framework: 'SC',
    summary: '生产过程投料核对、工艺参数执行、关键工序监控、防交叉污染与生产记录管理的制度要求。',
    overlapNote: '属制度框架文件，不替代具体杀菌/干燥 CCP/OPRP 的关键限值与监控计划。',
  },
  {
    key: 'sc_03_factory_inspection', group: 'sc_system', framework: 'SC',
    summary: '成品出厂检验项目、检验条件或委托检验安排、批批检验记录与出厂合格放行管理制度。',
  },
  {
    key: 'sc_04_self_inspection', group: 'sc_system', framework: 'SC',
    summary: '依据《食品安全法》第 47 条建立定期食品安全自查、发现问题整改与自查报告存档的管理制度。',
    overlapNote: '与「GMP / 前提方案」分组“内部审核程序”功能相近：SC 04 偏国内法规自查，内审程序偏 ISO 22000 体系审核，建议整合或选定其一。',
  },
  {
    key: 'sc_05_personnel_health_training', group: 'sc_system', framework: 'SC',
    summary: '从业人员健康证持证上岗、每日健康晨检与患病调岗、食品安全知识培训考核的管理制度。',
    overlapNote: '同时覆盖 GMP 页“SSOP 07 员工健康”和“人员培训方案”的制度部分，注意三份文件在健康检查频次和培训学时上保持一致。',
  },
  {
    key: 'sc_06_recall', group: 'sc_system', framework: 'SC',
    summary: '不安全食品停止生产销售、通知购货者、分级召回时限与召回食品处置上报的管理制度。',
    overlapNote: '左侧导航已有专门「召回计划」页（含召回团队、模拟召回记录和召回计划正文）。建议以「召回计划」页为主；本条仅在编制 SC 许可制度汇编时补充。',
  },
  {
    key: 'sc_07_incident_response', group: 'sc_system', framework: 'SC',
    summary: '食品安全事故的应急处置启动、向监管部门报告、配合流行病学调查与防止危害扩散的管理制度。',
    overlapNote: '本页唯一覆盖“食品安全事故应急处置”的模板，其他模板没有直接重复项（注意它与“产品召回”不是一回事）。',
  },
  {
    key: 'sc_08_job_responsibilities', group: 'sc_system', framework: 'SC',
    summary: '企业负责人、食品安全总监、食品安全员及各生产岗位的食品安全职责分工制度条款。',
    overlapNote: '与「GMP / 前提方案」分组“岗位说明书（食品安全岗位）”相近：本条为制度条款体，后者为一岗一表说明书体。',
  },
  {
    key: 'sc_09_sales_ledger', group: 'sc_system', framework: 'SC',
    summary: '食品销售记录与流向台账（购货者名称、联系方式、批次、数量）的建立与保存期限管理制度。',
    overlapNote: '与上方“发运 SOP”“可追溯性与批号编码 SOP”衔接：本条管台账合规留存制度，SOP 管具体怎么记、怎么发货。',
  },
  {
    key: 'sc_10_complaint_handling', group: 'sc_system', framework: 'SC',
    summary: '消费者投诉受理渠道、登记台账、处理反馈时限与投诉分析改进的管理制度。',
    overlapNote: '与上方“客户投诉处理 SOP”同主题（制度条款 vs 操作流程），建议二选一或统一时限口径。',
  },
  {
    key: 'sc_11_risk_monitoring', group: 'sc_system', framework: 'SC',
    summary: '收集食品安全风险监测、监督抽检及风险评估信息，并用于企业自查整改与工艺调整的管理制度。',
    overlapNote: '侧重外部监管风险信息收集职责（SC 许可制度第 11 项），无直接同名重复模板。',
  },

  // --- 专项计划（FSSC 附加要求方向，供自愿选用） ---
  {
    key: 'special_food_defense', group: 'special_plan', framework: 'SPECIAL',
    summary: '针对蓄意污染与人为破坏威胁的评估、门禁与重点区域防护、食品防护演练计划（Food Defense）。',
    overlapNote: '防蓄意攻击（Food Defense）与防腐败、防普通污染的日常卫生 GMP 不同；与食品欺诈（经济动机掺假）威胁动机也不同，建议按威胁情景区分。',
  },
  {
    key: 'special_food_fraud', group: 'special_plan', framework: 'SPECIAL',
    summary: '按经济诱惑、供应波动、可检测性、供应链复杂度评估原料掺假脆弱性，并制定真实性验证抽检计划（EMA）。',
    overlapNote: '自动按配方带出原料名称生成脆弱性评估表骨架；食品欺诈关注“以次充好/经济动机”，与食品防护的“蓄意危害健康”分开评估。',
  },
  {
    key: 'special_emergency', group: 'special_plan', framework: 'SPECIAL',
    summary: '针对停电、停水、火灾、洪涝、化学泄漏、极端天气等突发事件的响应分级、产品隔离与复产确认方案。',
    overlapNote: '与「SC 07 食品安全事故处置制度」部分相关：本条偏灾害与运营中断的现场应急及产品隔离，SC 07 偏法定事故报告与处置程序；若两份都生成请统一应急牵头人与报告时限。',
  },
  {
    key: 'special_food_safety_culture', group: 'special_plan', framework: 'SPECIAL',
    summary: '管理层承诺、无责报告与主动沟通机制、年度文化活动计划及食品安全文化成熟度评估方案。',
    overlapNote: '属于组织文化与行为改进方案，不替代「人员培训方案」或 SSOP 07 的具体培训考核表。',
  },
  {
    key: 'special_waste_reduction', group: 'special_plan', framework: 'SPECIAL',
    summary: '识别各工序食品损失与浪费来源、设定损耗基线与降低目标，并明确“减浪费不以牺牲食品安全为代价”的底线。',
    overlapNote: '减损耗不得与食品安全冲突（如严禁为降低损耗而放宽杀菌或出厂检验标准）；不合格品处置仍以纠正措施与不合格品管理要求为准。',
  },

  // --- 召回计划正文 ---
  {
    key: 'recall', group: 'recall_plan', framework: 'RECALL',
    summary: '结合本计划已录入的召回团队、联系方式与模拟召回数据生成的召回计划书面正文。',
  },
];

const META_MAP = new Map<string, SopMetaEntry>(SOP_CATALOG.map((m) => [m.key, m]));
const INDEX_MAP = new Map<string, number>(SOP_CATALOG.map((m, i) => [m.key, i]));

/** 按统一目录正序排列已生成模板（未登记的自定义/历史 key 排在末尾，不丢失）。 */
export function sortByCatalogOrder<T extends { templateKey: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => (INDEX_MAP.get(a.templateKey) ?? 9999) - (INDEX_MAP.get(b.templateKey) ?? 9999),
  );
}

export function getSopMeta(key: string): (SopMetaEntry & { groupDef: SopGroupDef }) | null {
  const entry = META_MAP.get(key);
  if (!entry) return null;
  return { ...entry, groupDef: SOP_GROUPS[entry.group] };
}

export const FRAMEWORK_LABEL: Record<SopFramework, string> = {
  SSOP: 'SSOP',
  GMP: 'GMP/PRP',
  HACCP: 'HACCP',
  SC: 'SC 许可制度',
  SPECIAL: '专项计划',
  RECALL: '召回',
};

export const FRAMEWORK_BADGE_CLASS: Record<SopFramework, string> = {
  SSOP: 'bg-sky-50 text-sky-700 border-sky-200',
  GMP: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  HACCP: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  SC: 'bg-amber-50 text-amber-800 border-amber-200',
  SPECIAL: 'bg-purple-50 text-purple-700 border-purple-200',
  RECALL: 'bg-rose-50 text-rose-700 border-rose-200',
};

export interface GroupedTemplates<T> {
  group: SopGroupDef;
  items: T[];
}

/**
 * Group templates by curated group, in canonical group + catalogue order.
 * Items missing catalog metadata (future custom templates) go into a trailing
 * "其他" bucket rather than disappearing.
 */
export function groupTemplates<T extends { key: string; category?: SopGroupDef['category'] }>(items: T[]): GroupedTemplates<T>[] {
  const buckets = new Map<SopGroupKey, T[]>();
  const others: T[] = [];
  for (const item of items) {
    const meta = META_MAP.get(item.key);
    if (meta && (!item.category || SOP_GROUPS[meta.group].category === item.category)) {
      const arr = buckets.get(meta.group) ?? [];
      arr.push(item);
      buckets.set(meta.group, arr);
    } else {
      others.push(item);
    }
  }
  const result: GroupedTemplates<T>[] = [];
  for (const group of Object.values(SOP_GROUPS).sort((a, b) => a.order - b.order)) {
    const arr = buckets.get(group.key);
    if (arr && arr.length) {
      const sorted = [...arr].sort(
        (a, b) => (INDEX_MAP.get(a.key) ?? 999) - (INDEX_MAP.get(b.key) ?? 999),
      );
      result.push({ group, items: sorted });
    }
  }
  if (others.length) {
    result.push({
      group: {
        key: 'gmp_system',
        label: '其他模板',
        description: '未归入上述分组的模板。',
        order: 999,
        category: others[0].category ?? 'gmp',
      },
      items: others,
    });
  }
  return result;
}
