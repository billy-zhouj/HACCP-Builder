import { matrixSignificanceOrPending } from '@/domain/screening/planAssessment';

/**
 * 独立《危害控制计划》计划书的补充字段与模板库联动选项。
 * 存储位置：Plan.facilityProfile JSON 内的 `haccpPlanDoc` 键（不改动数据库表结构）。
 * 所有字段均可留空，导出 Word 时缺失值统一显示 [待企业补充]，绝不编造。
 */

export type MaterialKind = 'RAW' | 'PACK' | 'ADD';

export const MATERIAL_KIND_LABEL: Record<MaterialKind, string> = {
  RAW: '原辅料（原料）',
  PACK: '食品接触包装材料',
  ADD: '食品添加剂 / 加工助剂',
};

export interface MaterialSpecFields {
  kind?: MaterialKind;
  composition?: string;        // 原辅料组成 / 包材材质结构（4.2/4.3 用）
  origin?: string;             // 产地/来源
  characteristics?: string;    // 重要特性
  specialAttribute?: string;   // 与食品安全相关特殊属性
  processMethod?: string;      // 生产与加工方式
  packagingDelivery?: string;  // 包装与交付方式
  storage?: string;            // 储存条件
  shelfLife?: string;          // 保质期
  pretreatment?: string;       // 使用前预处理
  acceptanceCriteria?: string; // 接收准则
}

export interface ProductSpecFields {
  origin?: string;
  characteristics?: string;
  specialAttribute?: string;
  productionMethod?: string;
  packagingDelivery?: string;
  distribution?: string;
  acceptanceCriteria?: string;
  pretreatment?: string;
  safetyNotes?: string;
  labelNotes?: string;
  storage?: string;
  shelfLife?: string;
}

export interface MemberMetaFields {
  adminRole?: string;
  teamRole?: string;
  department?: string;
}

export interface HaccpPlanDocExtras {
  docNo?: string;
  version?: string;
  preparedBy?: string;
  reviewedBy?: string;
  approvedBy?: string;
  controlledStatus?: string;
  issueDate?: string;
  effectiveDate?: string;
  generalManager?: string;
  clBasis?: Record<string, string>;
  materialSpecs?: Record<string, MaterialSpecFields>;
  productSpecs?: Record<string, ProductSpecFields>;
  memberMeta?: Record<string, MemberMetaFields>;
  excludedPrpKeys?: string[]; // 不纳入第 13 章 PRP 清单的模板 templateKey
}

export const TEMPLATE_DISCLAIMER =
  '声明：本文件所有模板及参考文本（含危害控制计划章节示例文本、前提方案、SOP、管理制度与专项计划）均仅供食品安全管理体系建设参考。使用企业必须结合本企业生产实际、产品工艺、设备设施、原辅料特性及现行法律法规和标准要求逐份审核、修改、补充与验证，经企业内部审核与最高管理者批准受控后方可实施，不得未经审核修改直接套用。';

const MATERIAL_KINDS = new Set<MaterialKind>(['RAW', 'PACK', 'ADD']);

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function strRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string') out[k] = val;
  }
  return out;
}

function objRecord<T extends object>(v: unknown, clean: (x: Record<string, unknown>) => T): Record<string, T> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, T> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) out[k] = clean(val as Record<string, unknown>);
  }
  return out;
}

/** 宽松但安全地从 facilityProfile（对象或 JSON 字符串）读取 haccpPlanDoc。 */
export function readHaccpPlanDocExtras(profile: unknown): HaccpPlanDocExtras {
  let obj: Record<string, unknown> = {};
  if (typeof profile === 'string' && profile.trim()) {
    try {
      const p = JSON.parse(profile);
      if (p && typeof p === 'object' && !Array.isArray(p)) obj = p as Record<string, unknown>;
    } catch {
      return {};
    }
  } else if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
    obj = profile as Record<string, unknown>;
  }
  const raw = obj.haccpPlanDoc;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  return {
    docNo: str(r.docNo),
    version: str(r.version),
    preparedBy: str(r.preparedBy),
    reviewedBy: str(r.reviewedBy),
    approvedBy: str(r.approvedBy),
    controlledStatus: str(r.controlledStatus),
    issueDate: str(r.issueDate),
    effectiveDate: str(r.effectiveDate),
    generalManager: str(r.generalManager),
    clBasis: strRecord(r.clBasis),
    materialSpecs: objRecord<MaterialSpecFields>(r.materialSpecs, (x) => ({
      kind: typeof x.kind === 'string' && MATERIAL_KINDS.has(x.kind as MaterialKind) ? (x.kind as MaterialKind) : undefined,
      composition: str(x.composition),
      origin: str(x.origin),
      characteristics: str(x.characteristics),
      specialAttribute: str(x.specialAttribute),
      processMethod: str(x.processMethod),
      packagingDelivery: str(x.packagingDelivery),
      storage: str(x.storage),
      shelfLife: str(x.shelfLife),
      pretreatment: str(x.pretreatment),
      acceptanceCriteria: str(x.acceptanceCriteria),
    })),
    productSpecs: objRecord<ProductSpecFields>(r.productSpecs, (x) => ({
      origin: str(x.origin), characteristics: str(x.characteristics), specialAttribute: str(x.specialAttribute),
      productionMethod: str(x.productionMethod), packagingDelivery: str(x.packagingDelivery), distribution: str(x.distribution),
      acceptanceCriteria: str(x.acceptanceCriteria), pretreatment: str(x.pretreatment), safetyNotes: str(x.safetyNotes),
      labelNotes: str(x.labelNotes), storage: str(x.storage), shelfLife: str(x.shelfLife),
    })),
    memberMeta: objRecord<MemberMetaFields>(r.memberMeta, (x) => ({
      adminRole: str(x.adminRole), teamRole: str(x.teamRole), department: str(x.department),
    })),
    excludedPrpKeys: Array.isArray(r.excludedPrpKeys)
      ? r.excludedPrpKeys.filter((x): x is string => typeof x === 'string')
      : [],
  };
}

/**
 * 合并 haccpPlanDoc 扩展信息：标量字段后写覆盖先写（传入 undefined 不改），
 * 字典类字段（clBasis/materialSpecs/productSpecs/memberMeta）按键合并，避免不同区域保存互相清空。
 */
function mergeSubRecord<T>(prev: Record<string, T> | undefined, next: Record<string, T> | undefined): Record<string, T> {
  const out: Record<string, T> = { ...(prev ?? {}) };
  for (const [k, val] of Object.entries(next ?? {})) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const cleanVal = Object.fromEntries(Object.entries(val).filter(([, v]) => v !== undefined));
      const cleanPrev = prev?.[k] && typeof prev[k] === 'object'
        ? Object.fromEntries(Object.entries(prev[k] as Record<string, unknown>).filter(([, v]) => v !== undefined))
        : {};
      out[k] = { ...cleanPrev, ...cleanVal } as T;
    }
  }
  return out;
}

export function mergeHaccpPlanDocExtras(prev: HaccpPlanDocExtras, next: HaccpPlanDocExtras): HaccpPlanDocExtras {
  const pick = (a?: string, b?: string) => (b !== undefined ? b : a);
  return {
    docNo: pick(prev.docNo, next.docNo),
    version: pick(prev.version, next.version),
    preparedBy: pick(prev.preparedBy, next.preparedBy),
    reviewedBy: pick(prev.reviewedBy, next.reviewedBy),
    approvedBy: pick(prev.approvedBy, next.approvedBy),
    controlledStatus: pick(prev.controlledStatus, next.controlledStatus),
    issueDate: pick(prev.issueDate, next.issueDate),
    effectiveDate: pick(prev.effectiveDate, next.effectiveDate),
    generalManager: pick(prev.generalManager, next.generalManager),
    clBasis: { ...(prev.clBasis ?? {}), ...(next.clBasis ?? {}) },
    materialSpecs: mergeSubRecord(prev.materialSpecs, next.materialSpecs),
    productSpecs: mergeSubRecord(prev.productSpecs, next.productSpecs),
    memberMeta: mergeSubRecord(prev.memberMeta, next.memberMeta),
    excludedPrpKeys: next.excludedPrpKeys !== undefined ? next.excludedPrpKeys : prev.excludedPrpKeys,
  };
}

/**
 * 风险等级 A–D 参考分级：严格与 S×L 显著性矩阵保持一致（A/B 仅出现在矩阵 YES 区，C/D 仅出现在 NO 区）。
 * A：极高关注（严重度极高且可能性非罕见，或高严重度且很可能/几乎确定）；
 * B：显著但相对集中（其余矩阵 YES 组合）；
 * C：非显著但需留意边界组合（HIGH 或 ALMOST_CERTAIN 触边）；
 * D：非显著低风险；S 或 L 待评价时返回“待评”。
 */
export function riskLevelGrade(severity: string, likelihood: string): 'A' | 'B' | 'C' | 'D' | '待评' {
  const sig = matrixSignificanceOrPending(severity, likelihood);
  if (sig === 'PENDING') return '待评';
  if (sig === 'YES') {
    if (
      (severity === 'SEVERE' && likelihood !== 'RARE') ||
      (severity === 'HIGH' && (likelihood === 'LIKELY' || likelihood === 'ALMOST_CERTAIN'))
    ) {
      return 'A';
    }
    return 'B';
  }
  if (severity === 'HIGH' || likelihood === 'ALMOST_CERTAIN') return 'C';
  return 'D';
}
