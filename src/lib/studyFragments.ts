// Interpretations are review hints, never new facts or evidence for individual links.
function record(t:string){
  const tags=[
    [/纠偏|纠正|corrective/i,'CORRECTION'],[/校准|检定|calibrat/i,'CALIBRATION'],
    [/验证|verification/i,'VERIFICATION'],[/供应商|资质|证书|出厂检验报告|型式检验报告|第三方|certificate/i,'EXTERNAL'],
    [/点检|维护|maintenance/i,'MAINTENANCE']
  ] as const;
  const hits=tags.filter(([r])=>r.test(t));
  if(hits.length>1||/金探验证|验证记录$/.test(t)&&!/体系验证|内部验证/.test(t))return 'UNRESOLVED';
  if(hits.length)return hits[0][1];
  return /监控|监测|验收记录|工序记录|检测记录|快检结果|过滤记录|溶胶记录|灭菌记录|monitoring/i.test(t)?'MONITORING':'UNRESOLVED';
}
function activity(t:string){
  if(/报告|certificate|report/i.test(t))return /审查|审核|核对|review/i.test(t)?'REPORT_REVIEW':'REPORT_REFERENCE';
  if(/审查|审核|核对|review/i.test(t))return 'RESULT_REVIEW';
  if(/现场检测|现场测试|on.site test/i.test(t))return 'ON_SITE_TEST';
  if(/快检|rapid test/i.test(t))return 'RAPID_SCREEN';
  if(/时间|温度|水分|压力|仪表|temperature|duration|pressure/i.test(t))return 'PARAMETER';
  if(/目数|完好性|外观|密封性/.test(t))return 'INSPECTION';
  return 'UNRESOLVED';
}
export function fragments(anchorId:string,raw:string,role:string){
  if(role!=='FORM'&&role!=='MONITOR'&&role!=='METHOD')return [];
  const out=[];
  // Keep shared modifiers and alternatives intact, e.g. 农残、重金属检测报告.
  const parts=raw.matchAll(role==='FORM'?/[^；;\r\n，,、]+/gu:/(?:[^；;\r\n，,、]{1,16}、){1,6}[^；;\r\n，,、]*(?:检测|检验)报告(?:审核|审查)?|[^；;\r\n，,、]+/gu);
  for(const m of parts){
    const text=m[0].trim().replace(/^\d+[.．)]\s*/, '');
    if(!text)continue;
    const start=m.index!+m[0].lastIndexOf(text);
    out.push({anchorId,role,start,end:start+text.length,text,kind:role==='FORM'?record(text):activity(text),reviewRequired:true as const});
  }
  return out;
}
