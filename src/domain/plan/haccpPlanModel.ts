import { modeFor, tasksFor, type ControlFields } from '@/domain/screening/planControls';
import { severityLabels, likelihoodLabels } from '@/domain/screening/planAssessment';
import {
  readHaccpPlanDocExtras,
  riskLevelGrade,
  type HaccpPlanDocExtras,
  type MaterialKind,
} from '@/domain/plan/haccpPlanExtras';
import { sortByCatalogOrder } from '@/domain/sop/sopCatalog';

const MISSING = '[待企业补充]';
function fill(v: string | null | undefined, alt = MISSING): string {
  return v && v.trim() ? v.trim() : alt;
}

const HAZARD_TYPE_LONG: Record<string, string> = {
  BIOLOGICAL: '生物性危害',
  CHEMICAL: '化学性危害',
  PHYSICAL: '物理性危害',
  RADIOLOGICAL: '放射性危害',
};
const HAZARD_TYPE_SHORT: Record<string, string> = {
  BIOLOGICAL: '生物危害',
  CHEMICAL: '化学危害',
  PHYSICAL: '物理危害',
  RADIOLOGICAL: '放射性危害',
};

export interface HazardLike {
  id: string;
  type: string;
  description: string;
  severity: string;
  likelihood: string;
  significance: string;
  requiresPreventiveControl?: boolean;
  managementMode?: string | null;
  ccpStatus?: string | null;
  justification?: string | null;
  controlMethod?: string | null;
  ccpQ1CanBeControlledByPrp?: boolean | null;
  ccpQ2HasSpecificControlMeasures?: boolean | null;
  ccpQ3WillLaterStepPreventOrEliminate?: boolean | null;
  ccpQ4CanStepPreventOrEliminate?: boolean | null;
  criticalLimit?: string | null;
  actionCriterion?: string | null;
  otherCriterion?: string | null;
  monitoringTasks?: unknown;
  monitoringProcedure?: string | null;
  monitoringFrequency?: string | null;
  responsibleParty?: string | null;
  recordkeepingProcedure?: string | null;
  correctionAction?: string | null;
  verificationProcedure?: string | null;
}

export interface IngredientLike {
  id: string;
  name: string;
  percentageOfFormulation?: string | null;
  functionalRole?: string | null;
  countryOfOrigin?: string | null;
  isAllergen?: boolean;
  allergenType?: string | null;
  notes?: string | null;
  supplierVendor?: { name: string } | null;
}

export interface StepLike {
  id: string;
  name: string;
  order: number;
  description?: string | null;
  hazards: HazardLike[];
}

export interface ProductLike {
  id: string;
  name: string;
  order: number;
  productDescription?: string | null;
  intendedUse?: string | null;
  intendedConsumer?: string | null;
  packagingType?: string | null;
  shelfLifeAndStorage?: string | null;
  flowConfirmedBy?: string | null;
  flowConfirmedAt?: Date | string | null;
  flowConfirmationNotes?: string | null;
  qualityContext?: unknown;
  processSteps: StepLike[];
  ingredients: IngredientLike[];
}

export interface HaccpPlanSource {
  name: string;
  facilityProfile?: string | null;
  products: ProductLike[];
  vendors?: Array<{ name: string; materialsSupplied?: string | null; status?: string | null }>;
  haccpTeamMembers: Array<{
    id: string;
    name: string;
    role?: string | null;
    expertise?: string | null;
    responsibilities?: string | null;
    order: number;
  }>;
  sops: Array<{ id: string; templateKey: string; title: string }>;
}

export interface KeyValueTableModel {
  caption: string;
  rows: Array<[string, string]>;
}

export interface ProductChapterModel {
  productId: string;
  productName: string;
  flowArrowLines: string[];
  branchNotes: string[];
  flowConfirmedText: string;
  processDescriptions: Array<{ index: number; name: string; badge: string; description: string }>;
  hazardRows: Array<{
    stepLabel: string;
    stepSpan: number;
    isFirstInStep: boolean;
    cells: string[]; // 12 个非合并列：危害、S、L、风险等级、Q1、依据、措施、Q2..Q5、控制结论
  }>;
  productDescTable: KeyValueTableModel;
}

export const REFERENCE_PRP_TITLES = [
  '《个人卫生管理程序》',
  '《清洗消毒管理程序》',
  '《虫鼠害防治管理程序》',
  '《设备设施维护保养管理程序》',
  '《采购管理程序》',
  '《防止交叉污染管理程序》',
  '《致敏物质管理程序》',
  '《化学品管理程序》',
  '《文件与记录控制程序》',
];

function yn(v: boolean | null | undefined): string {
  return v === true ? '是' : v === false ? '否' : '—';
}

function guessMaterialKind(i: IngredientLike): MaterialKind {
  if (/袋|卷膜|薄膜|罐|瓶|盒|纸箱|纸盒|标签|包材|封口膜|瓶盖|托盘|铝箔/.test(i.name)) return 'PACK';
  if (/防腐剂|抗氧化剂|酸度调节|增稠剂|乳化剂|着色|色素|甜味剂|香精|膨松剂|酶制剂|添加剂|加工助剂/.test(`${i.name} ${i.functionalRole ?? ''}`)) return 'ADD';
  return 'RAW';
}

function toControlFields(h: HazardLike): ControlFields {
  return {
    ...h,
    managementMode: h.managementMode ?? undefined,
    ccpStatus: h.ccpStatus ?? 'NOT_EVALUATED',
  } as ControlFields;
}

/** 读取工艺分流/汇流 routes（来自 Product.qualityContext.routes），失败返回空数组。 */
function routesOf(product: ProductLike): Array<{ step: string; previous: string[] }> {
  const raw = product.qualityContext;
  if (!raw || typeof raw !== 'object') return [];
  const r = (raw as { routes?: unknown }).routes;
  if (!Array.isArray(r)) return [];
  const out: Array<{ step: string; previous: string[] }> = [];
  for (const item of r) {
    if (item && typeof item === 'object' && typeof (item as { step?: unknown }).step === 'string') {
      const prev = (item as { previous?: unknown }).previous;
      out.push({
        step: (item as { step: string }).step,
        previous: Array.isArray(prev) ? prev.filter((x): x is string => typeof x === 'string') : [],
      });
    }
  }
  return out;
}

function buildControlTables(products: ProductLike[], hazardsMeta: Array<{
  hazard: HazardLike;
  step: StepLike;
  product: ProductLike;
  mode: string;
  code: string | null;
}>): { ccpByProduct: Array<{ productName: string; rows: string[][] }>; oprpByProduct: Array<{ productName: string; rows: string[][] }> } {
  const buildRows = (h: HazardLike, codeLabel: string, isCcp: boolean): string[][] => {
    const tasks = tasksFor(h as unknown as ControlFields);
    const criterion = isCcp ? fill(h.criticalLimit, '[待补充关键限值]') : fill(h.actionCriterion, '[待补充行动准则]');
    const first: string[] = [
      codeLabel,
      `${HAZARD_TYPE_SHORT[h.type] ?? '其他危害'}：${h.description}`,
      criterion,
    ];
    const tail = [
      fill(h.correctionAction, '[待补充纠正措施]'),
      '', // 记录按 task 填
      fill(h.verificationProcedure, '[待补充验证活动]'),
    ];
    if (!tasks.length) {
      const hasLegacy = [h.monitoringProcedure, h.monitoringFrequency, h.responsibleParty, h.recordkeepingProcedure].some((v) => v?.trim());
      const m = hasLegacy ? '监控要素未拆分（见方法栏旧版原文）' : '[待补充监控项目]';
      return [[
        ...first, m,
        h.monitoringProcedure?.trim() || '[待补充监控方法]',
        h.monitoringFrequency?.trim() || '[待补充监控频次]',
        h.responsibleParty?.trim() || '[待补充监控人]',
        tail[0], h.recordkeepingProcedure?.trim() || '[待补充监控记录]', tail[2],
      ]];
    }
    return tasks.map((t) => [
      ...first,
      t.target.trim() || '[待补充监控项目]',
      t.method.trim() || h.monitoringProcedure?.trim() || '[待补充监控方法]',
      t.frequency.trim() || h.monitoringFrequency?.trim() || '[待补充监控频次]',
      t.owner.trim() || h.responsibleParty?.trim() || '[待补充监控人]',
      tail[0],
      t.record.trim() || h.recordkeepingProcedure?.trim() || '[待补充监控记录]',
      tail[2],
    ]);
  };

  const ccpMap = new Map<string, { productName: string; rows: string[][] }>();
  const oprpMap = new Map<string, { productName: string; rows: string[][] }>();
  for (const item of hazardsMeta) {
    if (item.mode !== 'CCP' && item.mode !== 'OPRP') continue;
    const targetMap = item.mode === 'CCP' ? ccpMap : oprpMap;
    let bucket = targetMap.get(item.product.id);
    if (!bucket) {
      bucket = { productName: item.product.name, rows: [] };
      targetMap.set(item.product.id, bucket);
    }
    bucket.rows.push(...buildRows(item.hazard, item.code ?? '', item.mode === 'CCP'));
  }
  const orderProducts = products.slice().sort((a, b) => a.order - b.order);
  const sortMap = (m: Map<string, { productName: string; rows: string[][] }>) =>
    orderProducts.map((p) => m.get(p.id)).filter((x): x is { productName: string; rows: string[][] } => Boolean(x));
  return { ccpByProduct: sortMap(ccpMap), oprpByProduct: sortMap(oprpMap) };
}

export function buildHaccpPlanModel(source: HaccpPlanSource) {
  const extras: HaccpPlanDocExtras = readHaccpPlanDocExtras(source.facilityProfile ?? null);
  const products = [...source.products].sort((a, b) => a.order - b.order);
  const team = [...source.haccpTeamMembers].sort((a, b) => a.order - b.order);
  const leader = team.find((m) => /组长/.test(`${m.role ?? ''} ${m.responsibilities ?? ''}`)) ?? team[0];

  // 1. 为全部危害分配编号与模式（按产品 order、步骤 order、步骤内录入顺序）
  const meta: Array<{ hazard: HazardLike; step: StepLike; product: ProductLike; mode: string; code: string | null }> = [];
  let ccpCount = 0;
  let oprpCount = 0;
  for (const p of products) {
    const steps = [...p.processSteps].sort((a, b) => a.order - b.order);
    for (const s of steps) {
      for (const h of s.hazards) {
        const mode = modeFor(toControlFields(h));
        let code: string | null = null;
        if (mode === 'CCP') code = `CCP${++ccpCount}`;
        else if (mode === 'OPRP') code = `OPRP${++oprpCount}`;
        meta.push({ hazard: h, step: s, product: p, mode, code });
      }
    }
  }
  const metaByStep = new Map<string, typeof meta>();
  for (const m of meta) {
    const arr = metaByStep.get(m.step.id) ?? [];
    arr.push(m);
    metaByStep.set(m.step.id, arr);
  }

  // 2. 第 3 章 团队 5 列
  const teamRows = team.map((m, idx) => {
    const mm = extras.memberMeta?.[m.id];
    const adminRole = fill(mm?.adminRole ?? m.role, MISSING);
    const fallbackTeamRole = /组长/.test(m.role ?? '') ? '组长' : '';
    const teamRole = fill(mm?.teamRole, fallbackTeamRole || (idx === 0 && team.length === 1 ? '组长' : MISSING));
    const dept = fill(mm?.department, MISSING);
    const duty = fill(m.responsibilities ?? m.expertise, MISSING);
    return [m.name || MISSING, adminRole, teamRole, dept, duty] as string[];
  });

  // 3. 第 4 章 原辅料 / 包材 / 添加剂特性表（跨产品按 ingredient id 去重汇总适用产品）
  const ingMap = new Map<string, { ing: IngredientLike; productNames: string[] }>();
  const orderOf = (x: unknown) => (typeof (x as { order?: unknown })?.order === 'number' ? ((x as { order: number }).order) : 0);
  for (const p of products) {
    for (const ing of [...p.ingredients].sort((a, b) => orderOf(a) - orderOf(b))) {
      const cur = ingMap.get(ing.id);
      if (cur) {
        if (!cur.productNames.includes(p.name)) cur.productNames.push(p.name);
      } else {
        ingMap.set(ing.id, { ing, productNames: [p.name] });
      }
    }
  }
  const rawMaterialTables: KeyValueTableModel[] = [];
  const packMaterialTables: KeyValueTableModel[] = [];
  const addMaterialTables: KeyValueTableModel[] = [];
  for (const { ing, productNames } of ingMap.values()) {
    const spec = extras.materialSpecs?.[ing.id] ?? {};
    const kind: MaterialKind = spec.kind ?? guessMaterialKind(ing);
    const origin = spec.origin?.trim() || [ing.countryOfOrigin?.trim(), ing.supplierVendor?.name?.trim()].filter(Boolean).join(' / ') || MISSING;
    const special = spec.specialAttribute?.trim() || (ing.isAllergen ? `含致敏物质：${ing.allergenType?.trim() || '类型待企业确认'}` : MISSING);
    const nameCell = `${ing.name}${ing.percentageOfFormulation?.trim() ? `（占比 ${ing.percentageOfFormulation.trim()}）` : ''}（适用：${productNames.join('、')}）`;
    const common = [
      ['重要特性', fill(spec.characteristics)],
      ['与食品安全相关特殊属性', fill(special)],
      ['生产与加工方式', fill(spec.processMethod)],
      ['包装与交付方式', fill(spec.packagingDelivery)],
      ['储存条件', fill(spec.storage)],
      ['保质期', fill(spec.shelfLife)],
      ['使用前预处理', fill(spec.pretreatment)],
      ['接收准则', fill(spec.acceptanceCriteria, fill(ing.notes, MISSING))],
    ] as Array<[string, string]>;
    if (kind === 'PACK') {
      packMaterialTables.push({
        caption: `包材名称：${ing.name}`,
        rows: [
          ['物料名称', nameCell],
          ['原辅料组成', fill(spec.composition, fill(ing.functionalRole, '[待补充包材材质结构/组成]'))],
          ['产地/来源', fill(origin)],
          ...common,
        ],
      });
    } else if (kind === 'ADD') {
      addMaterialTables.push({
        caption: `添加剂名称：${ing.name}`,
        rows: [
          ['物料名称', nameCell],
          ['功能类别 / 组成', fill(spec.composition, fill(ing.functionalRole))],
          ['产地/来源', fill(origin)],
          ...common,
        ],
      });
    } else {
      rawMaterialTables.push({
        caption: `原料名称：${ing.name}`,
        rows: [
          ['物料名称', nameCell],
          ['产地/来源', fill(origin)],
          ...common,
        ],
      });
    }
  }

  // 4. 各产品第 5、6、7 章数据
  const productChapters = products.map((p) => {
    const steps = [...p.processSteps].sort((a, b) => a.order - b.order);
    const badgeOf = (stepId: string) => {
      const ms = (metaByStep.get(stepId) ?? []).filter((m) => m.code);
      const codes = ms.map((m) => m.code!);
      return codes.length ? `【${codes.join('、')}】` : '';
    };
    const arrowParts = steps.map((s) => `${s.name}${badgeOf(s.id)}`);
    const flowArrowLines: string[] = [];
    for (let i = 0; i < arrowParts.length; i += 3) {
      const chunk = arrowParts.slice(i, i + 3).join('  →  ');
      flowArrowLines.push(i === 0 ? chunk : `↓\n${chunk}`);
    }

    const routes = routesOf(p);
    const routeMap = new Map(routes.map((r) => [r.step, r.previous]));
    const prevNames = (s: StepLike) =>
      (routeMap.get(s.id) ?? []).map((id) => steps.find((x) => x.id === id)?.name).filter(Boolean) as string[];
    const branchNotes: string[] = [];
    for (const s of steps) {
      const ups = prevNames(s);
      if (ups.length > 1) branchNotes.push(`汇入关系：${ups.join('、')} → ${s.name}`);
    }

    const stepLabel = (s: StepLike) => `${s.order}. ${s.name}${badgeOf(s.id)}`;
    const hazardRows: ProductChapterModel['hazardRows'] = [];
    for (const s of steps) {
      const ms = metaByStep.get(s.id) ?? [];
      if (!ms.length) {
        hazardRows.push({
          stepLabel: stepLabel(s),
          stepSpan: 1,
          isFirstInStep: true,
          cells: ['[本步骤尚未录入危害条目，请核实后补充]', MISSING, MISSING, '待评', '待评价', MISSING, '[待补充]', '—', '—', '—', '—', '待判定'],
        });
      } else {
        ms.forEach((m, idx) => {
          const h = m.hazard;
          const sigText = h.significance === 'YES' ? '是' : h.significance === 'NO' ? '否' : '待评价';
          const conclusion =
            m.mode === 'CCP' ? m.code! :
            m.mode === 'OPRP' ? m.code! :
            m.mode === 'PRP' ? 'PRP' :
            m.mode === 'PRW' ? 'PRW' :
            m.mode === 'OTHER' ? '其他管理' : '待判定';
          hazardRows.push({
            stepLabel: stepLabel(s),
            stepSpan: ms.length,
            isFirstInStep: idx === 0,
            cells: [
              `${HAZARD_TYPE_LONG[h.type] ?? '潜在危害'}：${h.description}`,
              severityLabels[h.severity] ?? '待评价',
              likelihoodLabels[h.likelihood] ?? '待评价',
              riskLevelGrade(h.severity, h.likelihood),
              sigText,
              fill(h.justification),
              fill(h.controlMethod, '[待补充预防/控制措施]'),
              yn(h.ccpQ1CanBeControlledByPrp),
              yn(h.ccpQ2HasSpecificControlMeasures),
              yn(h.ccpQ3WillLaterStepPreventOrEliminate),
              yn(h.ccpQ4CanStepPreventOrEliminate),
              conclusion,
            ],
          });
        });
      }
    }

    const processDescriptions = steps.map((s, i) => {
      const ms = (metaByStep.get(s.id) ?? []).filter((m) => m.code);
      const limits = ms
        .map((m) => {
          if (m.mode === 'CCP' && m.hazard.criticalLimit?.trim()) return `${m.code} 关键限值：${m.hazard.criticalLimit.trim()}`;
          if (m.mode === 'OPRP' && m.hazard.actionCriterion?.trim()) return `${m.code} 行动准则：${m.hazard.actionCriterion.trim()}`;
          return m.code!;
        })
        .join('；');
      return {
        index: i + 1,
        name: s.name,
        badge: badgeOf(s.id),
        description: `${fill(s.description, '[待企业补充本步骤操作要点、温度/时间等工艺参数]')}${limits ? `\n（控制标识：${limits}）` : ''}`,
      };
    });

    const sp = extras.productSpecs?.[p.id] ?? {};
    const mainIngs = p.ingredients
      .slice()
      .sort((a, b) => ((a as unknown as { order?: number }).order ?? 0) - ((b as unknown as { order?: number }).order ?? 0))
      .map((i) => `${i.name}${i.percentageOfFormulation?.trim() ? `（${i.percentageOfFormulation.trim()}）` : ''}`)
      .join('、');
    const allergens = Array.from(new Set(p.ingredients.filter((i) => i.isAllergen).map((i) => i.allergenType?.trim() || i.name)));
    const ingredientOrigins = Array.from(new Set(p.ingredients.map((i) => i.countryOfOrigin?.trim()).filter(Boolean))).join('、');
    const intended = [p.intendedUse?.trim(), p.intendedConsumer?.trim()].filter(Boolean).join('；');
    const flowConfirmedText = p.flowConfirmedAt
      ? `已于 ${new Date(p.flowConfirmedAt).toLocaleDateString('zh-CN')} 由 ${fill(p.flowConfirmedBy, MISSING)} 现场确认。${p.flowConfirmationNotes?.trim() ? `确认备注：${p.flowConfirmationNotes.trim()}` : ''}`
      : '尚未完成现场确认——定稿前请 HACCP 小组到生产现场逐工序核对本流程与实际操作一致，并补充签字确认。';

    const productDescTable: KeyValueTableModel = {
      caption: `产品名称：${p.name}`,
      rows: [
        ['产品名称', p.name],
        ['主要原料及辅料', fill(mainIngs)],
        ['产地/来源', fill(sp.origin, ingredientOrigins || MISSING)],
        ['重要特性', fill(sp.characteristics, '[待企业补充：感官、水分/水活度、理化及微生物特性]')],
        ['与食品安全相关特殊属性', fill(sp.specialAttribute, allergens.length ? `含致敏物质：${allergens.join('、')}` : '[待企业补充：致敏物质、转基因、辐照等属性]')],
        ['生产与加工方式', fill(sp.productionMethod, fill(p.productDescription, MISSING))],
        ['包装与交付方式', fill(sp.packagingDelivery, fill(p.packagingType, MISSING))],
        ['储存条件', fill(sp.storage, '[待企业补充温度、湿度、避光等储存要求]')],
        ['保质期', fill(sp.shelfLife, fill(p.shelfLifeAndStorage, MISSING))],
        ['预期用途及消费对象', fill(intended)],
        ['分销方式', fill(sp.distribution)],
        ['接收准则', fill(sp.acceptanceCriteria)],
        ['使用前预处理', fill(sp.pretreatment)],
        ['安全相关注意事项', fill(sp.safetyNotes)],
        ['标签说明', fill(sp.labelNotes, '[待企业补充：按 GB 7718-2025 及产品执行标准核对标签标注内容]')],
      ],
    };

    return {
      productId: p.id,
      productName: p.name,
      flowArrowLines,
      branchNotes,
      flowConfirmedText,
      processDescriptions,
      hazardRows,
      productDescTable,
    };
  });

  const { ccpByProduct, oprpByProduct } = buildControlTables(products, meta);
  const ccpItems = meta.filter((m) => m.mode === 'CCP');
  const clBasisItems = ccpItems.map((m, idx) => ({
    seq: idx + 1,
    heading: `10.1.${idx + 1} ${m.code}（${m.step.name}）关键限值（CL）制定依据`,
    criticalLimit: fill(m.hazard.criticalLimit, '[待补充关键限值数值]'),
    basis: fill(
      extras.clBasis?.[m.hazard.id],
      '[待企业补充：列出法规/食品安全国家标准条款、科学文献、设备制造商参数或本企业确认/验证试验报告名称与结论；如引用标准请注明现行年份]',
    ),
  }));

  const excluded = new Set(extras.excludedPrpKeys ?? []);
  const prpSupportItems = sortByCatalogOrder(source.sops.filter((s) => !excluded.has(s.templateKey))).map((s, i) => ({
    seq: i + 1,
    title: s.title,
    code: '[企业受控编号]',
  }));

  const companyName = fill(
    (() => {
      try {
        const raw = source.facilityProfile ? JSON.parse(source.facilityProfile) : {};
        return typeof raw.facilityName === 'string' ? raw.facilityName : '';
      } catch {
        return '';
      }
    })(),
    '[公司名称]'
  );

  const docControl = {
    docNo: fill(extras.docNo, `XXX-XX-HACCP（${new Date().getFullYear()}）`),
    version: fill(extras.version, 'A/0'),
    preparedBy: fill(extras.preparedBy, 'HACCP 小组'),
    reviewedBy: fill(extras.reviewedBy, '[待签署]'),
    approvedBy: fill(extras.approvedBy, '[待签署]'),
    controlledStatus: fill(extras.controlledStatus, '受控'),
    issueDate: fill(extras.issueDate, '[待填发布日期]'),
    effectiveDate: fill(extras.effectiveDate, '[待填实施日期]'),
    generalManager: fill(extras.generalManager, '[总经理签名]'),
    groupLeaderName: leader?.name ? `${leader.name}${leader.role ? `（${leader.role}）` : ''}` : MISSING,
    memberNames: team.length ? team.map((m) => m.name).join('、') : MISSING,
  };

  return {
    planName: source.name,
    companyName,
    docControl,
    teamRows,
    leader,
    rawMaterialTables,
    packMaterialTables,
    addMaterialTables,
    productChapters,
    ccpByProduct,
    oprpByProduct,
    clBasisItems,
    prpSupportItems,
    referencePrpTitles: REFERENCE_PRP_TITLES,
    stats: {
      productCount: products.length,
      ccpCount: ccpCount,
      oprpCount: oprpCount,
      hazardRowCount: meta.length,
      materialCount: ingMap.size,
      prpSupportCount: prpSupportItems.length,
    },
  };
}
