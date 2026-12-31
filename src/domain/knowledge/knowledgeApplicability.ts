import type { KnowledgeListItem, PracticeChain } from './knowledgeCatalog';

export type Condition = { id: string; label: string; options: readonly { value: string; label: string }[]; expected: string };
const yesNo = [{ value: 'yes', label: '已确认：是' }, { value: 'no', label: '已确认：否' }] as const;
const condition = (id: string, label: string): Condition => ({ id, label, options: yesNo, expected: 'yes' });
const rules: Record<string, readonly Condition[]> = {
  'kc-r01': [
    condition('fda-scope', '已核对本次活动的 FDA 适用范围，并确认可用这条 FDA 草案作场景参考？'),
    { id: 'material', label: '实际交付物料', expected: 'raw-kernel', options: [
      { value: 'raw-kernel', label: '生花生仁' }, { value: 'other', label: '其他（如烘烤仁、花生粉或花生酱）' },
    ] },
    { id: 'storage', label: '该批交付物料的实际储存状态', expected: 'ambient', options: [
      { value: 'ambient', label: '常温' }, { value: 'other', label: '非常温' },
    ] },
    condition('receiving', '厂内确有该物料的原料接收步骤？'),
  ],
  'kc-r02': [
    condition('wear-path', '已核实有设备磨损碎片进入该产品的暴露路径？'),
    { id: 'target', label: '目标碎片的材质', expected: 'metal', options: [
      { value: 'metal', label: '已确认金属' }, { value: 'other', label: '已确认含非金属目标（含混合目标，须拆开核查）' },
    ] },
    condition('detector', '已确认该批实际经过当前核查的检测点，且拟用此点控制该目标？'),
  ],
};

export type EvidenceState = 'unreviewed' | 'missing' | 'provided';
export type ApplicabilityInput = { facts?: Readonly<Record<string, string>>; evidence?: Readonly<Record<string, EvidenceState>> };
export type ApplicabilityResult = {
  status: 'unassessed' | 'out-of-scope' | 'needs-facts' | 'needs-evidence' | 'ready-for-review';
  conflicts: Condition[];
  factGaps: Condition[];
  evidenceGaps: { id: string; state: Exclude<EvidenceState, 'provided'> }[];
  suppliedEvidence: string[];
};
const empty = () => ({ conflicts: [], factGaps: [], evidenceGaps: [], suppliedEvidence: [] });

export function applicabilityConditions(id: string): readonly Condition[] | undefined {
  return Object.prototype.hasOwnProperty.call(rules, id) ? rules[id] : undefined;
}

/** Search text, similarity scores and UI regime filters are never facility facts. */
export function assessKnowledgeApplicability(id: string, chain: PracticeChain | undefined, input: ApplicabilityInput = {}): ApplicabilityResult {
  const conditions = applicabilityConditions(id);
  if (!conditions || !chain) return { ...empty(), status: 'unassessed' };
  const conflicts: Condition[] = [];
  const factGaps: Condition[] = [];
  for (const row of conditions) {
    const value = input.facts?.[row.id];
    if (!row.options.some(option => option.value === value)) factGaps.push(row);
    else if (value !== row.expected) conflicts.push(row);
  }
  if (conflicts.length) return { ...empty(), conflicts, factGaps, status: 'out-of-scope' };
  if (factGaps.length) return { ...empty(), factGaps, status: 'needs-facts' };
  const evidenceGaps: ApplicabilityResult['evidenceGaps'] = [];
  const suppliedEvidence: string[] = [];
  for (const link of chain.links) {
    const state = input.evidence?.[link.id];
    if (state === 'provided') suppliedEvidence.push(link.id);
    else evidenceGaps.push({ id: link.id, state: state === 'missing' ? 'missing' : 'unreviewed' });
  }
  return { ...empty(), evidenceGaps, suppliedEvidence, status: evidenceGaps.length ? 'needs-evidence' : 'ready-for-review' };
}

export function getPracticeChain(item: Pick<KnowledgeListItem, 'meta'>): PracticeChain | undefined {
  return item.meta.kind === 'PRACTICE_RELATION' ? item.meta.practiceChain as PracticeChain | undefined : undefined;
}

export function knowledgeCoverageNotice(input: { total: number; freshTea: boolean }) {
  if (input.freshTea) return '当前知识中心没有鲜茶叶专项核查指引。通用验收方法或农药残留背景不能替代鲜叶适用依据；勿用干茶、速溶茶或即饮茶条目代替。可补核交付状态、实际工序、目标市场及对应依据。';
  if (input.total === 0) return '在当前查询及筛选范围内未找到条目。未召回不等于没有危害或没有法规要求；可补充物料形态、实际工序或目标法域后重查。';
  return undefined;
}
