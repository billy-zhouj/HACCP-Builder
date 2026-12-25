import { z } from 'zod';

export const significanceLabels: Record<string,string> = {
  PENDING:'待评价', INSUFFICIENT:'资料不足，待补充', YES:'是（显著）', NO:'否（非显著）', LEGACY:'历史评价待核对',
};
export const severityLabels: Record<string,string> = {PENDING:'待评价',LOW:'低',MODERATE:'中等',HIGH:'高',SEVERE:'严重'};
export const likelihoodLabels: Record<string,string> = {PENDING:'待评价',RARE:'罕见',POSSIBLE:'可能',LIKELY:'很可能',ALMOST_CERTAIN:'几乎确定'};
export const assessmentSchema = z.object({
  significance:z.enum(['PENDING','INSUFFICIENT','YES','NO']).optional(),
  severity:z.enum(['PENDING','LOW','MODERATE','HIGH','SEVERE']).optional(),
  likelihood:z.enum(['PENDING','RARE','POSSIBLE','LIKELY','ALMOST_CERTAIN']).optional(),
});

export type SeverityKey = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE';
export type LikelihoodKey = 'RARE' | 'POSSIBLE' | 'LIKELY' | 'ALMOST_CERTAIN';
export const SIGNIFICANCE_MATRIX: Record<SeverityKey, Record<LikelihoodKey, boolean>> = {
  SEVERE: { RARE: true, POSSIBLE: true, LIKELY: true, ALMOST_CERTAIN: true },
  HIGH: { RARE: false, POSSIBLE: true, LIKELY: true, ALMOST_CERTAIN: true },
  MODERATE: { RARE: false, POSSIBLE: false, LIKELY: false, ALMOST_CERTAIN: true },
  LOW: { RARE: false, POSSIBLE: false, LIKELY: false, ALMOST_CERTAIN: false },
};
export function matrixSignificance(severity: SeverityKey, likelihood: LikelihoodKey): 'YES' | 'NO' {
  return SIGNIFICANCE_MATRIX[severity][likelihood] ? 'YES' : 'NO';
}
export function matrixSignificanceOrPending(severity: string, likelihood: string): 'YES' | 'NO' | 'PENDING' {
  if (severity === 'PENDING' || likelihood === 'PENDING') return 'PENDING';
  if (!(severity in SIGNIFICANCE_MATRIX)) return 'PENDING';
  const row = SIGNIFICANCE_MATRIX[severity as SeverityKey];
  if (!(likelihood in row)) return 'PENDING';
  return matrixSignificance(severity as SeverityKey, likelihood as LikelihoodKey);
}

const SL_RECHECK_TAG = /【人工 S\/L 矩阵复核】/;
// Pure helper for manual S/L edits (or explicit recalcSignificance): recompute significance
// from the user's chosen S and L via the matrix, never overwrite S/L with rule presets.
export function manualSlAssessmentPatch(
  owned: { severity: string; likelihood: string; justification?: string | null },
  input: { severity?: string; likelihood?: string; recalcSignificance?: boolean },
) {
  const slTouched = typeof input.severity === 'string' || typeof input.likelihood === 'string';
  if (!slTouched && input.recalcSignificance !== true) return null;
  const S = input.severity ?? owned.severity;
  const L = input.likelihood ?? owned.likelihood;
  const sig = matrixSignificanceOrPending(S, L);
  const conclusion = sig === 'PENDING'
    ? '显著性待评价（待补齐严重性/可能性）'
    : sig === 'YES' ? '显著危害（需预防控制）' : '非显著危害（由基础/前提方案管理）';
  const tag = `【人工 S/L 矩阵复核】严重性：${severityLabels[S] ?? S} × 可能性：${likelihoodLabels[L] ?? L} → ${conclusion}（按所选 S×L 重算，未改 S/L）。`;
  const base = (owned.justification ?? '').split('\n').filter((line) => !SL_RECHECK_TAG.test(line)).join('\n').trimEnd();
  return {
    significance: sig,
    requiresPreventiveControl: sig === 'YES',
    isLikelyToOccur: sig === 'PENDING' ? undefined : L !== 'RARE',
    justification: base ? `${base}\n${tag}` : tag,
  };
}
export function assessmentLabel(h:{significance?:string; requiresPreventiveControl:boolean}) {
  if (!h.significance || h.significance==='LEGACY') return h.requiresPreventiveControl ? '历史标记为需控制，显著性待核对' : '历史记录待评价';
  return significanceLabels[h.significance] ?? '待评价';
}
