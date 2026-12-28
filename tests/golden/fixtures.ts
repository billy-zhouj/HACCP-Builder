import { extractEvidence } from '../../src/modules/professional/facts/documents';
import type { StudyParsedAnchor } from '../../src/lib/studyParsers';
import type { HaccpPlanSource } from '../../src/domain/plan/haccpPlanModel';

export const GOLDEN_CASES = ['wizard-ccp', 'prp-oprp-boundary', 'import-r3-evidence'] as const;
export type GoldenCaseId = (typeof GOLDEN_CASES)[number];

const baseHazard = {
  type: 'BIOLOGICAL',
  ccpStatus: 'NOT_EVALUATED',
  ccpQ1CanBeControlledByPrp: null,
  ccpQ2HasSpecificControlMeasures: null,
  ccpQ3WillLaterStepPreventOrEliminate: null,
  ccpQ4CanStepPreventOrEliminate: null,
  severity: 'PENDING',
  likelihood: 'PENDING',
  significance: 'PENDING',
  requiresPreventiveControl: false,
  managementMode: 'AUTO',
  monitoringTasks: [],
};

const task = (name: string, freq: string) => ({
  target: `${name}温度`,
  method: '现场读取校验仪表',
  frequency: freq,
  owner: '当班操作员',
  record: `${name}运行记录表`,
});

function wizardCcp() {
  return {
    name: '抹茶粉危害控制计划（向导金样A）',
    facilityProfile: JSON.stringify({
      facilityName: '示例茶业有限公司',
      address: '云南省示例市茶园路 1 号',
      haccpPlanDoc: {
        docNo: 'GM-A-HACCP-01',
        version: 'A/0',
        clBasis: { h_ccp_steam: '依据蒸汽灭菌热分布验证报告 GM-RPT-01（金样固定数据）' },
        excludedPrpKeys: ['special_food_defense'],
      },
    }),
    products: [
      {
        id: 'p_a1',
        name: '抹茶粉',
        order: 1,
        foodCategory: '12.06',
        foodSubcategory: null,
        productDescription: '蒸青、烘干、超微粉碎、灭菌抹茶粉',
        intendedUse: '饮品与食品配料',
        intendedConsumer: '一般公众',
        packagingType: '铝箔复合袋',
        shelfLifeAndStorage: '12 个月，阴凉干燥密封',
        ingredients: [
          { id: 'i_a1', name: '茶鲜叶', order: 1, countryOfOrigin: '云南' },
          { id: 'i_a2', name: '铝箔复合袋', order: 2 },
        ],
        processSteps: [
          {
            id: 's_a1',
            name: '原料验收',
            order: 1,
            description: '查验供方合格证明与农残快检',
            hazards: [
              {
                ...baseHazard,
                id: 'h_a_prp',
                type: 'PHYSICAL',
                description: '原料中混有碎石等一般异物',
                severity: 'MODERATE',
                likelihood: 'RARE',
                significance: 'NO',
                managementMode: 'PRP',
                ccpStatus: 'NOT_A_CCP',
                controlMethod: '进料挑拣与清扫制度',
                justification: '后续过筛可去除且非显著',
                ccpQ1CanBeControlledByPrp: true,
              },
            ],
          },
          {
            id: 's_a2',
            name: '蒸汽灭菌',
            order: 2,
            description: '饱和蒸汽连续灭菌',
            hazards: [
              {
                ...baseHazard,
                id: 'h_ccp_steam',
                type: 'BIOLOGICAL',
                description: '耐热芽孢及致病菌残留',
                severity: 'SEVERE',
                likelihood: 'POSSIBLE',
                significance: 'YES',
                requiresPreventiveControl: true,
                managementMode: 'CCP',
                ccpStatus: 'CCP',
                controlMethod: '蒸汽灭菌温度与时间控制',
                criticalLimit: '≥ 121℃，≥ 15 min',
                monitoringTasks: [task('灭菌', '每批')],
                correctionAction: '隔离当批产品并重新灭菌验证',
                verificationProcedure: '每日复核灭菌记录并每周校准温度探头',
                justification: '鲜叶携带芽孢风险高，本步为末端灭菌',
                ccpQ1CanBeControlledByPrp: false,
                ccpQ2HasSpecificControlMeasures: true,
                ccpQ3WillLaterStepPreventOrEliminate: false,
                ccpQ4CanStepPreventOrEliminate: true,
              },
            ],
          },
          {
            id: 's_a3',
            name: '金属检测',
            order: 3,
            description: '成品金探剔除金属异物',
            hazards: [
              {
                ...baseHazard,
                id: 'h_a_metal',
                type: 'PHYSICAL',
                description: '设备磨损金属碎片混入',
                severity: 'MODERATE',
                likelihood: 'POSSIBLE',
                significance: 'YES',
                managementMode: 'AUTO',
                ccpStatus: 'NOT_EVALUATED',
                controlMethod: '金属检测机自动剔除',
                actionCriterion: 'Fe 1.5 mm / 非铁 2.0 mm 试块全检出',
                monitoringTasks: [task('金探', '每小时')],
                correctionAction: '停机调整并追溯上次合格测试后产品',
                verificationProcedure: '班前班后试块验证',
                ccpQ1CanBeControlledByPrp: false,
                ccpQ2HasSpecificControlMeasures: true,
                ccpQ3WillLaterStepPreventOrEliminate: false,
                ccpQ4CanStepPreventOrEliminate: false,
              },
            ],
          },
        ],
      },
    ],
    vendors: [{ name: '示例茶园合作社', materialsSupplied: '茶鲜叶', status: 'APPROVED' }],
    haccpTeamMembers: [
      { id: 'm_a1', name: '李质量', role: '质量经理', expertise: '食品工程', responsibilities: '组长，组织危害分析', order: 0 },
      { id: 'm_a2', name: '王生产', role: '生产主管', expertise: '杀菌工艺', responsibilities: '灭菌参数执行', order: 1 },
    ],
    sops: [
      { id: 'sp_a1', templateKey: 'ssop_01_water', title: 'SSOP 01 — 水（冰）安全', content: '# SSOP 01 水安全\n\n水质每日余氯检测并记录，暗号GM-A-SOP-WATER。' },
      { id: 'sp_a2', templateKey: 'special_food_defense', title: '食品防护计划', content: '# 食品防护\n\n暗号GM-A-SOP-FOOD-DEFENSE（第13章未勾选）。' },
      { id: 'sp_a3', templateKey: 'recall', title: '产品召回计划', content: '# 召回计划\n\n1. 成立召回小组\n\n2. 2 小时内追溯批次流向并启动通知。' },
      { id: 'sp_a4', templateKey: 'allergen_control', title: '过敏原控制程序', content: '# 过敏原控制\n\n- 含过敏原原料分区存放\n- 换线清洁后验证\n\n| 检查项 | 频次 |\n| --- | --- |\n| 标签核对 | 每批 |' },
    ],
    recallContacts: [{ name: '周客服', role: '召回协调员', phone: '0571-00000000', email: 'recall@example.test' }],
    mockRecallRecords: [{ performedAt: new Date('2026-03-01T08:00:00.000Z'), performedBy: '李质量', percentTraced: 100, resultsSummary: '2 小时追溯率 100%' }],
  };
}

function boundaryPlan() {
  return {
    name: 'PRP-PRW-OPRP 边界金样B',
    facilityProfile: JSON.stringify({
      facilityName: '边界工艺测试工厂',
      haccpPlanDoc: { docNo: 'GM-B-BOUND-02', clBasis: { h_b_ccp: '金样B杀菌验证' } },
    }),
    products: [
      {
        id: 'p_b1',
        name: '低水分抹茶粉与即食粉混合物',
        order: 1,
        foodCategory: null,
        foodSubcategory: null,
        productDescription: '低水分粉末混合产品',
        intendedUse: '即食冲调',
        intendedConsumer: '成人',
        packagingType: '纸罐内衬袋',
        shelfLifeAndStorage: '9 个月常温',
        qualityContext: { scope: { market: '中国境内', activity: '生产加工', asOf: '2026-06-01' } },
        ingredients: [{ id: 'i_b1', name: '米粉', order: 1 }, { id: 'i_b2', name: '花生粉', order: 2, isAllergen: true, allergenType: '花生' }],
        processSteps: [
          {
            id: 's_b1',
            name: '干混',
            order: 1,
            description: '常温干混不加热',
            hazards: [
              {
                ...baseHazard,
                id: 'h_b_allergen',
                type: 'ALLERGEN',
                description: '花生过敏原交叉接触与标签漏标',
                severity: 'SEVERE',
                likelihood: 'LIKELY',
                significance: 'YES',
                managementMode: 'AUTO',
                controlMethod: '过敏原专线与标签双人复核',
                ccpQ1CanBeControlledByPrp: false,
                ccpQ2HasSpecificControlMeasures: true,
              },
              {
                ...baseHazard,
                id: 'h_b_prw',
                type: 'CHEMICAL',
                description: '霉菌毒素残留（黄曲霉毒素 B1）',
                severity: 'SEVERE',
                likelihood: 'POSSIBLE',
                significance: 'YES',
                managementMode: 'PRW',
                ccpStatus: 'PRW',
                controlMethod: '原料黄曲霉毒素批批快检与拒收',
                actionCriterion: '快检阴性',
                monitoringTasks: [task('毒素快检', '每批')],
                ccpQ1CanBeControlledByPrp: false,
                ccpQ2HasSpecificControlMeasures: true,
              },
            ],
          },
          {
            id: 's_b2',
            name: '烘烤杀菌',
            order: 2,
            description: '干热烘烤杀菌',
            hazards: [
              {
                ...baseHazard,
                id: 'h_b_ccp',
                type: 'BIOLOGICAL',
                description: '沙门氏菌存活',
                severity: 'SEVERE',
                likelihood: 'POSSIBLE',
                significance: 'YES',
                managementMode: 'CCP',
                ccpStatus: 'CCP',
                controlMethod: '烘烤中心温度保持',
                criticalLimit: '中心温度 ≥ 95℃ 保持 20 min',
                monitoringTasks: [task('烘烤', '连续')],
                correctionAction: '隔离偏差批次评估处理',
                verificationProcedure: '每批复核温度曲线',
                ccpQ1CanBeControlledByPrp: false,
                ccpQ2HasSpecificControlMeasures: true,
                ccpQ3WillLaterStepPreventOrEliminate: false,
                ccpQ4CanStepPreventOrEliminate: true,
              },
              {
                ...baseHazard,
                id: 'h_b_pending',
                type: 'CHEMICAL',
                description: '清洁剂残留',
                severity: 'MODERATE',
                likelihood: 'POSSIBLE',
                significance: 'PENDING',
                managementMode: 'PENDING',
                ccpStatus: 'NOT_EVALUATED',
              },
            ],
          },
          {
            id: 's_b3',
            name: '包装密封',
            order: 3,
            description: '自动充氮封口',
            hazards: [
              {
                ...baseHazard,
                id: 'h_b_override',
                type: 'PHYSICAL',
                description: '封口异物混入（企业人工覆盖控制方式）',
                severity: 'MODERATE',
                likelihood: 'POSSIBLE',
                significance: 'NO',
                managementMode: 'OPRP',
                ccpStatus: 'PRP',
                controlMethod: '封口前在线检查',
                actionCriterion: '包装内无异物',
                monitoringTasks: [task('封口', '每小时')],
                ccpQ1CanBeControlledByPrp: true,
              },
            ],
          },
        ],
      },
    ],
    vendors: [],
    haccpTeamMembers: [{ id: 'm_b1', name: '陈组长', role: 'HACCP 组长', order: 0 }],
    sops: [
      { id: 'sp_b1', templateKey: 'allergen_control', title: '过敏原控制程序', content: '# 过敏原控制\n\n含花生原料分区存放，换线清洁验证后转产。' },
      { id: 'sp_b2', templateKey: 'ssop_01_water', title: '人员卫生管理制度', content: '# 卫生制度\n\n进入车间前洗手消毒并穿戴洁净服。' },
    ],
  };
}

function evidencePayload(clValue: string, docName: string, version: string) {
  const rows: Array<[string, string, string | null]> = [
    ['p1', '5终产品描述', null],
    ['T1R1C1', '产品名称', '表头'],
    ['T1R1C2', '抹茶粉', null],
    ['p2', '8.危害控制计划', null],
    ['T2R1C1', '关键控制点名称', '表头'],
    ['T2R1C2', '显著危害', '表头'],
    ['T2R1C3', '关键限值', '表头'],
    ['T2R1C4', '监 控', '表头'],
    ['T2R1C8', '纠正措施', '表头'],
    ['T2R2C4', '监控项目', '表头'],
    ['T2R2C5', '监控方法', '表头'],
    ['T2R2C6', '监控频次', '表头'],
    ['T2R2C7', '监控人', '表头'],
    ['T2R3C1', 'CCP1：杀菌', null],
    ['T2R3C2', '致病菌', null],
    ['T2R3C3', clValue, null],
    ['T2R3C4', '温度', null],
    ['T2R3C5', '测温', null],
    ['T2R3C6', '每小时', null],
    ['T2R3C7', '操作员', null],
    ['T2R3C8', '停机', null],
  ];
  const anchors: StudyParsedAnchor[] = rows.map(([at, raw, hold], position) => ({
    at,
    raw,
    position,
    heading: '',
    hold,
    field: null,
    contentRole: null,
    valueState: null,
    locatorKind: at.startsWith('T') ? 'TABLE_CELL' : 'PARAGRAPH',
    locator: {},
  }));
  return extractEvidence(
    Buffer.from(`${docName}-${version}\n${rows.map((r) => r[1]).join('\n')}`),
    { tenant: 'gm-tenant', enterprise: 'gm-tenant', plan: 'p_c1', document: docName, title: 'HACCP计划书.docx', version } as Parameters<typeof extractEvidence>[1],
    { status: 'PARSED', issues: [], parser: 'golden-fixture', anchors },
  );
}

function importR3Evidence() {
  const plan = {
    name: '导入核对与 R3 证据金样C',
    facilityProfile: JSON.stringify({ facilityName: '金样 C 食品有限公司', haccpPlanDoc: { docNo: 'GM-C-IMP-03' } }),
    products: [
      {
        id: 'p_c1',
        name: '抹茶粉',
        order: 1,
        foodCategory: null,
        foodSubcategory: null,
        productDescription: '蒸青抹茶',
        intendedUse: '饮料原料',
        intendedConsumer: '一般公众',
        packagingType: '复合袋',
        shelfLifeAndStorage: '12 个月',
        ingredients: [{ id: 'i_c1', name: '茶鲜叶', order: 1 }],
        processSteps: [
          {
            id: 's_c1',
            name: '灭菌',
            order: 1,
            description: '导入文档：蒸汽灭菌 121℃ 15min',
            hazards: [
              {
                ...baseHazard,
                id: 'h_c1',
                type: 'BIOLOGICAL',
                description: '致病菌残留',
                severity: 'SEVERE',
                likelihood: 'POSSIBLE',
                significance: 'YES',
                managementMode: 'CCP',
                ccpStatus: 'CCP',
                controlMethod: '蒸汽灭菌',
                criticalLimit: '121℃ / 15 min',
                monitoringTasks: [task('灭菌', '每批')],
                correctionAction: '重新灭菌',
                verificationProcedure: '温度记录审核',
              },
            ],
          },
        ],
      },
    ],
    vendors: [],
    haccpTeamMembers: [{ id: 'm_c1', name: '导入员', role: '质量负责人', order: 0 }],
    sops: [{ id: 'sp_c1', templateKey: 'ssop_01_water', title: 'SSOP 01 — 水（冰）安全', content: '# 水安全\n\n金样C SOP 正文。' }],
  };

  // DB-shaped PlanEvidence + EvidenceReview rows (fixed timestamps/ids for determinism).
  // currentEvidence() requires series === source.document and String(revision) === source.version.
  const docSeries = '灭菌工艺说明.docx';
  const p1 = evidencePayload('温度≥80℃', docSeries, '1');
  const p2 = evidencePayload('温度≥85℃', docSeries, '2');

  const planEvidenceRows = [
    {
      id: 'pe_c_old',
      planId: 'p_c1',
      series: docSeries,
      revision: 1,
      productId: null,
      actor: 'gm-reviewer',
      createdAt: '2026-05-01T08:00:00.000Z',
      decisions: [],
      payload: p1,
    },
    {
      id: 'pe_c_cur',
      planId: 'p_c1',
      series: docSeries,
      revision: 2,
      productId: null,
      actor: 'gm-reviewer',
      createdAt: '2026-05-02T08:00:00.000Z',
      // position 0 is the productName claim anchored at T1R1C2; dismissing it must remove that fact.
      decisions: [{ position: 0, decision: 'dismiss', actor: 'gm-reviewer', sourceId: 'pe_c_cur', createdAt: '2026-05-02T08:30:00.000Z' }],
      payload: p2,
    },
  ];
  return { plan, planEvidenceRows, mode: 'REVIEW', scope: { tenant: 'gm-tenant', enterprise: 'gm-tenant', plan: 'p_c1' } };
}

export interface GoldenFixture {
  plan: Record<string, any>;
  planEvidenceRows?: Array<Record<string, any>>;
  mode?: string;
  scope?: { tenant: string; enterprise: string; plan: string };
}

export function getGoldenFixture(id: GoldenCaseId): GoldenFixture {
  if (id === 'wizard-ccp') return { plan: wizardCcp() };
  if (id === 'prp-oprp-boundary') return { plan: boundaryPlan() };
  return importR3Evidence();
}
