import {fragments} from '@/lib/studyFragments';
// Header paths come from the parser, not from submitted graph commands.
export type Source = { anchorId:string; fileVersionId:string|null; at:string; raw:string; heading?:string|null; locator?:unknown; batchId?:string; hold?:string|null; contentRole?:string|null };
export type RowFact = {value:string; context?:{condition?:string;period?:string}; sources:Source[]};
export function columnRole(header:string) {
  const h=header.toLowerCase().replace(/\s+/g,"").replace(/^(监控计划|monitoringplan|危害分析|hazardanalysis)\//,"");
  if(/行动准则|行动标准|actioncriteri/.test(h))return 'ACTION_CRITERION';
  if(/限值|critical.*limit/.test(h))return 'CRITICAL_LIMIT';
  if(/纠偏|纠正|corrective|8\)corrective/.test(h)) return "CORRECTION";
  if(/验证|确认活动|verification|validation|9\)verification/.test(h)) return "VERIFY";
  if(/监控方法$/.test(h)) return "METHOD";
  if(/^(.*\/)?监控\/(方法|how)$/.test(h)) return "METHOD";
  if(/^(.*\/)?控\/监控项目$/.test(h)) return "MONITOR";
  if(/^(.*\/)?控\/监控项目$/.test(h)) return "MONITOR";
  if(/^(.*\/)?监控\/(项目|内容)$/.test(h)) return "MONITOR";
  if(/^(.*\/)?监控\/(内容|项目|what|项目.*)$/.test(h)) return "MONITOR";
  if(/^(.*\/)?监控\/(.+)?内容$/.test(h)) return "MONITOR";
  if(/^(.*\/)?monitoring\/\(5\)how$/.test(h)) return "METHOD";
  if(/^(.*\/)?monitoring\/(how|方法)$/.test(h)) return "METHOD";
  if(/^(.*\/)?monitoring\/\(4\)what$/.test(h)) return "MONITOR";
  if(/^(.*\/)?monitoring\/(what|内容|项目)$/.test(h)) return "MONITOR";
  if(/记录|表单|records?|logbook|10\)record/.test(h)) return "FORM";
  if(/频率|频次|frequency|howoften|6\)frequency/.test(h)) return "FREQUENCY";
  if(/责任|人员|监控人|监控者|responsib|7\)who|who$/.test(h)) return "OWNER";
  if(/监控|监测|monitoring|procedures?$/.test(h)) return "MONITOR";
  if(/严重性|可能性|风险等级|是否显著|判断依据|severity|likelihood/.test(h)) return "ASSESSMENT";
  if(/措施.*危害|controlmeasures?/.test(h)) return "CONTROL";
  if(/危害|hazard/.test(h)) return "HAZARD";
  if(/criticalcontrolpoint/.test(h)) return "POINT";
  if(/keycontrolpoint|controlpoint/.test(h)) return "POINT";
  if(/^(步骤|工序|step|product(name)?)$/.test(h)) return "UNKNOWN";
  if(/^(产品|product(name)?)$/.test(h)) return "PRODUCT";
  if(/控制点|ccp|oprp/.test(h)) return "POINT";
  if(/控制措施|controlmeasure/.test(h)) return "CONTROL";
  if(/工序|步骤|processstep/.test(h)) return "STEP";
  if(/原料|物料|material|ingredient/.test(h)) return "MATERIAL";
  return "UNKNOWN";
}
export function cell(s:Source) {
  let data=s.locator;
  if(typeof data==="string") { try {data=JSON.parse(data);} catch {data=null;} }
  const loc=data as {sheet?:string;row?:number;col?:number;merge?:unknown;headerPath?:string[];headerRows?:number[]}|undefined;
  const m=/^T(\d+)R(\d+)C(\d+)$/.exec(s.at);
  const table=m?`T${m[1]}`:loc?.sheet?`S:${loc.sheet}`:null;
  const row=m?Number(m[2]):loc?.row, col=m?Number(m[3]):loc?.col;
  const header=Array.isArray(loc?.headerPath)?loc.headerPath.join("/"):s.heading??"";
  const role=columnRole(header);
  // Never propagate a merged data value to neighbouring rows. A merged header
  // is already represented by the parser's per-column header path.
  const multiple=/\b(?:per batch|each lot|each batch|daily|weekly|monthly|every\s+\d+|each\s+(?:shift|line))\b|每批|每班|每日|每周|每月|每年|每\d+\s*(?:小时|分钟)/i.test(s.raw);
  const blocked=!!s.hold || /TEMPLATE|EXAMPLE/.test(s.contentRole??"") || /示例|样例|模板|例：|例如|填写|请填/.test(`${s.raw} ${header}`) ||
    !!loc?.merge || !!(row && Array.isArray(loc?.headerRows) && loc.headerRows.includes(row)) || !s.raw.trim();
  const key=table && row && col && s.fileVersionId && !blocked ? JSON.stringify([s.fileVersionId,s.batchId??null,table,row]):null;
  return {role,key,col,table,blocked,multiple};
}
export function tableFamily(roles:string[]) {
  if(roles.includes("MONITOR") || roles.includes("POINT")) return "CONTROL_PLAN";
  if(roles.includes("HAZARD")) return "HAZARD_ANALYSIS";
  if(roles.includes("MATERIAL")) return "MATERIAL_LIST";
  return "OTHER";
}
function fits(kind:string,role:string) {
  return role===kind || (role==="POINT" && (kind==="STEP"||kind==="MATERIAL"));
}
export function compatible(a:RowFact,b:RowFact) {
  return (["condition","period"] as const).every(k=>a.context?.[k]===b.context?.[k]);
}
function reviewFragments(s:Source,role:string){
  const parts=fragments(s.anchorId,s.raw,role);
  const saved=(s.locator as {reviewParts?:unknown})?.reviewParts;
  if(!Array.isArray(saved)||role!=='MONITOR')return parts;
  return parts.map(p=>{
    if(p.kind!=='REPORT_REFERENCE')return p;
    const hint=saved.find(x=>x?.at===s.at&&x.start===p.start&&x.text===p.text&&x.kind==='REPORT_REVIEW'&&typeof x.methodAt==='string');
    return hint?{...p,kind:'REPORT_REVIEW',methodAt:hint.methodAt}:p;
  });
}
export function matchPair(left:RowFact[],right:RowFact[],fromKind:string,toKind:string,to:string,proof?:Set<string>) {
  for(const a of left) for(const b of right) {
    if(!compatible(a,b)) continue;
    for(const x of a.sources) for(const y of b.sources) {
      if(proof && (!proof.has(x.anchorId)||!proof.has(y.anchorId))) continue;
      if(!x.raw.trim()||!y.raw.trim()) continue;
      const u=cell(x),v=cell(y);
      if(u.blocked||v.blocked||u.multiple||v.multiple||[u.role,v.role].some(r=>["CRITICAL_LIMIT","ACTION_CRITERION","CORRECTION","VERIFY","FREQUENCY","OWNER","ASSESSMENT","METHOD"].includes(r))) continue;
      const ids=[...new Set([x.anchorId,y.anchorId])];
      if(proof && proof.size!==ids.length) continue;
      if(x.anchorId===y.anchorId) {
        if(u.table || v.table || x.fileVersionId!==y.fileVersionId || x.batchId!==y.batchId || x.at!==y.at || x.raw!==y.raw) continue;
        // Layout-less PDF lines can join several independent actions. Do not infer a link from co-occurrence.
        if(/^P\d+L\d+$/.test(x.at)) continue;
        return {basis:"SHARED_ANCHOR",reference:x.anchorId,proof:ids};
      }
      if(u.key && u.key===v.key && u.col!==v.col && fits(fromKind,u.role) && fits(toKind,v.role))
        return {basis:"BUSINESS_ROW",reference:u.key,proof:ids,family:tableFamily([u.role,v.role]),roles:[u.role,v.role],
          reviewFragments:[...reviewFragments(x,u.role),...reviewFragments(y,v.role)]};
      if(!u.table && !v.table && (u.role==="UNKNOWN" || fits(fromKind,u.role)) && (v.role==="UNKNOWN" || fits(toKind,v.role)) && x.fileVersionId && y.fileVersionId && x.fileVersionId!==y.fileVersionId &&
        a.value.trim()===b.value.trim() && a.value===to && (u.role==="UNKNOWN" || fits(fromKind,u.role)) && (v.role==="UNKNOWN" || fits(toKind,v.role)))
        return {basis:"EXACT_KEY_REFERENCE",reference:to,proof:ids};
    }
  }
}
