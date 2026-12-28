import { z } from 'zod';
import { evaluateDecisionTree, toAnswers, type StoredAnswers } from '@/domain/ccp/ccpDecisionTree';

export const modes = ['AUTO','PENDING','CCP','OPRP','PRP','PRW','OTHER'] as const;
export const modeNames = {AUTO:'参考判定树', PENDING:'待判定', CCP:'关键控制点 CCP', OPRP:'操作性前提方案 OPRP', PRP:'前提方案 PRP', PRW:'工艺预防控制 PRW', OTHER:'其他管理方式'};
import {practicalIssue} from '@/domain/screening/practicalReview';
export const taskNames = {target:'监控对象',method:'监控方法',frequency:'频率',owner:'责任岗位',record:'监控记录'};
const text = z.string().max(2000);
export const tasksSchema = z.array(z.object({target:text,method:text,frequency:text,owner:text,record:text}).strict()).max(30);
export type MonitoringTask = z.infer<typeof tasksSchema>[number];
export const controlSchema = z.object({managementMode:z.enum(modes),controlMethod:text,criticalLimit:text,actionCriterion:text,otherCriterion:text,monitoringTasks:tasksSchema}).partial();
export type ControlFields = StoredAnswers & {
  managementMode?:string; ccpStatus:string; significance?:string;
  severity?:string; likelihood?:string; justification?:string|null;
  controlMethod?:string|null; criticalLimit?:string|null; actionCriterion?:string|null; otherCriterion?:string|null;
  correctionAction?:string|null; verificationProcedure?:string|null;
  monitoringTasks?:unknown; monitoringProcedure?:string|null; monitoringFrequency?:string|null;
  responsibleParty?:string|null; recordkeepingProcedure?:string|null;
};
export function modeFor(h:ControlFields):Exclude<typeof modes[number],'AUTO'> {
  const explicit = z.enum(modes).safeParse(h.managementMode ?? 'AUTO');
  if (!explicit.success) return 'PENDING';
  if (explicit.data !== 'AUTO') return explicit.data;
  const tree = evaluateDecisionTree(toAnswers(h)).controlStatus;
  if (tree==='CCP' || tree==='PRP') return tree;
  return tree==='NOT_EVALUATED' && h.ccpStatus==='PRW' ? 'PRW' : 'PENDING';
}
export function criterionFor(h:ControlFields) {
  const mode=modeFor(h);
  if(mode==='CCP') return '关键限值：'+(h.criticalLimit?.trim() || '待补充');
  if(mode==='OPRP') return '行动准则：'+(h.actionCriterion?.trim() || '待补充');
  if(mode==='PENDING') return '管理方式待判定';
  return '管理要求：'+(h.otherCriterion?.trim() || '未填写');
}
export function tasksFor(h:ControlFields): MonitoringTask[] {
  const result=tasksSchema.safeParse(h.monitoringTasks);
  return result.success ? result.data : [];
}
export function legacyMonitoring(h:ControlFields) {
  if(h.monitoringTasks!=null) return '';
  return [h.monitoringProcedure,h.monitoringFrequency,h.responsibleParty,h.recordkeepingProcedure].some(v=>v?.trim())
    ? `旧版待拆分｜程序：${h.monitoringProcedure||'—'}；频率：${h.monitoringFrequency||'—'}；责任人：${h.responsibleParty||'—'}；记录：${h.recordkeepingProcedure||'—'}` : '';
}
export function includeControl(h:ControlFields) {
  return modeFor(h)!=='PENDING' || !!(h.controlMethod?.trim() || tasksFor(h).length || legacyMonitoring(h) || h.significance==='YES' || h.correctionAction || h.verificationProcedure || h.criticalLimit || h.actionCriterion || h.otherCriterion);
}
export function controlWarnings(h:ControlFields):string[] {
  const mode=modeFor(h), tree=evaluateDecisionTree(toAnswers(h)).controlStatus;
  const warnings:string[]=[];
  if(h.significance!=='YES' && h.significance!=='NO') warnings.push('显著性待核对');
  if(h.significance==='YES' || h.significance==='NO') {
    if(!h.justification?.trim()) warnings.push('显著性判定依据待补充');
    if(h.severity==='PENDING'||h.likelihood==='PENDING') warnings.push('风险分级尚未完成');
  }
  if(h.significance==='NO' && (mode==='CCP'||mode==='OPRP')) warnings.push('非显著结论与管理方式需核对');
  if((tree==='CCP' || tree==='PRP') && tree!==mode) warnings.push(`企业选择与判断树 ${tree} 不同`);
  if(h.significance==='YES' && mode==='PENDING') warnings.push('控制方式待核对');
  if(mode!=='PENDING' && !h.controlMethod?.trim()) warnings.push('控制措施待补充');
  if(mode==='CCP' && !h.criticalLimit?.trim()) warnings.push('关键限值待补充');
  if(mode==='OPRP' && !h.actionCriterion?.trim()) warnings.push('行动准则待补充');
  if(mode!=='CCP' && h.criticalLimit?.trim()) warnings.push('另存关键限值，未作为当前判据');
  if(mode!=='OPRP' && h.actionCriterion?.trim()) warnings.push('另存行动准则，未作为当前判据');
  const tasks=tasksFor(h);
  if((['CCP','OPRP'].includes(mode) && !tasks.length) || tasks.some(t=>Object.values(t).some(v=>!v.trim()))) warnings.push('监控要素待补充');
  if(legacyMonitoring(h)) warnings.push('旧版监控原文待拆分');
  const criterion=mode==='CCP'?h.criticalLimit:mode==='OPRP'?h.actionCriterion:null;
  const issue=practicalIssue('criterion.value',criterion);
  if(issue)warnings.push(`${mode==='CCP'?'关键限值':'行动准则'}：${issue}`);
  tasks.forEach((task,index)=>{
    for(const key of ['method','frequency','owner','record'] as const){
      const message=practicalIssue('monitor.'+(key==='record'?'forms':key),task[key]);
      if(message)warnings.push(`监控活动 ${index+1} · ${taskNames[key]}：${message}`);
    }
  });
  for(const message of [practicalIssue('deviation.action',h.correctionAction),practicalIssue('verification.task',h.verificationProcedure)])if(message)warnings.push(message);
  return warnings;
}
