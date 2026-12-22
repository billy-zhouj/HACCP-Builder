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
export function assessmentLabel(h:{significance?:string; requiresPreventiveControl:boolean}) {
  if (!h.significance || h.significance==='LEGACY') return h.requiresPreventiveControl ? '历史标记为需控制，显著性待核对' : '历史记录待评价';
  return significanceLabels[h.significance] ?? '待评价';
}
