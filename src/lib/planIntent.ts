// B2-0: intent belongs to a workspace, never to an uploaded document.
export const intents = {
  CREATE: {label:'新建计划', path:'/plans/new', input:'上传相关资料，或从空白开始。只整理建档线索，不继承原专业结论。', purpose:'基础事实候选', output:'新计划草稿'},
  REVIEW: {label:'审查计划', path:'/plans/review', input:'上传完整待审计划。对照原文与原有判断，不修改原计划。', purpose:'待审原文', output:'审查报告'},
  UPDATE: {label:'计划更新', path:'/plans/update', input:'上传完整现行计划，或选择已有计划作为基准。修订不覆盖原版。', purpose:'现行基准', output:'修订草稿与变更记录'},
} as const;
export type Intent = keyof typeof intents;
export function isIntent(value:unknown):value is Intent {
  return typeof value==='string' && Object.prototype.hasOwnProperty.call(intents,value);
}
export function taskInput(mode:unknown,base:unknown) {
  if(mode===undefined && base===undefined)return {mode:null,base:null}; // legacy client
  if(!isIntent(mode))return null;
  if(base!==undefined && (mode!=='UPDATE'||typeof base!=='string'||!base.trim()||base.length>100))return null;
  return {mode,base:typeof base==='string'?base:null};
}
