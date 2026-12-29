// B2-0: intent belongs to a workspace, never to an uploaded document.
// V3.0 Stage 0: canonical entry codes stay CREATE / REVIEW / UPDATE for DB and URL compatibility.
// Chinese product names are 新建计划 / 审核计划 / 修订计划; none of the three implies an internal approval workflow.
export const intents = {
  CREATE: {label:'新建计划', path:'/plans/new', input:'从空白开始或上传辅助资料。系统提供危害与控制建议，由企业决定是否采纳。', purpose:'建立新计划的基础事实与专业草稿', output:'新计划草稿与建议处理记录'},
  REVIEW: {label:'审核计划', path:'/plans/review', input:'上传已有 HACCP 计划，保留原文定位，识别遗漏、矛盾与证据不足。', purpose:'检查现有计划并形成可追溯发现', output:'审核发现清单、处理记录与审核报告'},
  UPDATE: {label:'修订计划', path:'/plans/update', input:'上传现行计划或选择已有计划作为基线，登记变化并分析影响范围。', purpose:'识别变化影响并辅助复评', output:'修订草稿、变化影响与建议处理记录'},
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
