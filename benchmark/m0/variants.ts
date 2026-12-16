import { deepStrictEqual, ok } from 'node:assert';
import { digest, position, refs, type Ref } from './annotations';
import { triage } from './labels';
import * as probe from './probes';
import { usable } from './scope';
import catalog from './catalog.json';

// Anonymous one-factor counterexamples: the expected result is NOT an input to inspect().
const clean = {
  role:'enterprise', raw:'value', identity:true, parsed:true, resolved:true,
  path:true, adapter:true, graph:{q:['done'],done:[] as string[]} as Record<string,string[]>,
  bands:[[1,2],[3,4]] as [number,number][], score:3, marked:true, exception:false,
  terminals:['s2'], verifiedRoute:true, members:['m1','m2'], basis:true,
  pointIds:['P1','P1','P2'], start:'origin', scope:'inside' as 'inside'|'outside'|'unknown',
  owners:['operator','checker'], sampleUnit:'part', units:2, observed:'target', linked:false,
  forms:[{binding:'A',fields:['start']},{binding:'A',fields:['end']}],
  read:'product' as 'product'|'calibration'|'setpoint', substitution:false,
  release:'authorized-role', complete:true, applicable:true,
};
type Input = typeof clean;
type Outcome = 'PASS'|'FAIL'|'UNKNOWN'|'TECHNICAL'|'NOT_APPLICABLE'|'MANUAL';
const result=(state:Outcome,rule:string|null=null,block:string|null=null)=>({state,hit:rule?[rule]:[],block});
export function inspect(x:Input) {
  const gap=(rule:string,block:string)=>result(x.complete?'FAIL':'UNKNOWN',rule,block);
  if (!x.parsed) return result('TECHNICAL','IM-04','field');
  if (!probe.methodTerminates(x.graph,'q')) return result('TECHNICAL','DM-03','configuration');
  if (!x.identity) return result('UNKNOWN','IM-05','document');
  if (!x.applicable) return result('NOT_APPLICABLE');
  if (!usable(x.role,x.raw,true)) return result('UNKNOWN','IM-03','field');
  if (!x.resolved) return result('UNKNOWN','XC-03','reference');
  const route=probe.route(x.path,x.adapter);
  if(route==='DM-01') return result('UNKNOWN','DM-01','method');
  if(route==='MANUAL') return result('MANUAL',null,'method');
  const issues=probe.bands([1,2,3,4],x.bands);
  if(issues.rule) return result('FAIL',issues.rule,'matrix');
  if(probe.significance(x.marked,x.score>=3,x.exception).rule) return result('FAIL','RS-02','classification');
  if(!x.terminals.length) return x.complete?result('FAIL','CT-01','route'):result('UNKNOWN','CT-02','route');
  if(x.terminals.some(id=>!['s2','s3'].includes(id))) return result('FAIL','CT-03','route');
  if(!x.verifiedRoute) return result('UNKNOWN','CT-02','route');
  if(!['m1','m2'].every(m=>x.members.includes(m))) return gap('CT-05','group');
  if(!x.basis) return result('UNKNOWN','CT-05','group');
  if(x.pointIds[0]!==x.pointIds[1] || x.pointIds[1]===x.pointIds[2]) return result('TECHNICAL','CT-06','mapping');
  if(probe.checkRequirement('staged',x.start,'',x.complete)!=='PRESENT') return gap('CL-01','criterion');
  const evidence=probe.evidence(true,x.scope);
  if(evidence.use) return result('FAIL','EV-02','citation');
  if(evidence.claim==='UNKNOWN') return result('UNKNOWN','EV-01','claim');
  if(probe.missingOwners(x.owners.map((owner,i)=>({owner,activity:String(i)}))).length) return gap('MO-01','activity');
  if(!x.sampleUnit || x.units<=0) return gap('CP-01','sampling');
  const object=probe.compareObjects('target',x.observed,x.linked);
  if(object==='UNKNOWN') return result('UNKNOWN','MO-02','comparison');
  if(object==='REVIEW_LINK') return result('MANUAL',null,'comparison');
  if(probe.formCoverage(['start','end'],x.forms,'A',x.complete).state!=='PASS') return gap('RF-01','form');
  if(!probe.readRole(x.read,'original').accepted) return result(x.substitution?'FAIL':'UNKNOWN','RF-02','reading');
  if(x.release!=='authorized-role') return gap('AP-01','release');
  return result('PASS');
}
// Specific source positions are educational cues, not assertions of a defect in those files.
type Spec = [Ref,string,Partial<Input>,Outcome,string|null,string|null,string[],('critical'|'limited')?];
const specs:Spec[] = [
  ['prompt','提示语不可进入企业事实',{role:'prompt'},'UNKNOWN','IM-03','field',['CP-01']],
  ['fresh','脱敏内容不补值',{raw:'XXXX'},'UNKNOWN','IM-03','field',['HA-01']],
  ['cutoff','比较符解析冲突',{parsed:false},'TECHNICAL','IM-04','field',['CL-01','CT-01']],
  ['edition','版本身份未决',{identity:false},'UNKNOWN','IM-05','document',['CT-01']],
  ['profile','跨表引用多解',{resolved:false},'UNKNOWN','XC-03','reference',['HA-02']],
  ['method','问题未完整',{path:false},'UNKNOWN','DM-01','method',['DM-02']],
  ['method','仅无适配器',{adapter:false},'MANUAL',null,'method',['DM-01','DM-02']],
  ['method','无出口的配置',{graph:{q:['q']}},'TECHNICAL','DM-03','configuration',['DM-02']],
  ['risk','可达评分重叠阻止下推',{bands:[[1,3],[3,4]]},'FAIL','RS-01','matrix',['RS-02'],'critical'],
  ['severity','可达评分空档',{bands:[[1,2],[4,4]]},'FAIL','RS-01','matrix',['RS-02'],'critical'],
  ['riskAlt','等级可复算但标记不一致',{marked:false},'FAIL','RS-02','classification',['RS-01'],'critical'],
  ['sevAlt','有合法例外不误报',{marked:false,exception:true},'PASS',null,null,['RS-02']],
  ['origin','已确认无必要终点',{terminals:[]},'FAIL','CT-01','route',['CT-02'],'critical'],
  ['origin','未取到终点资料',{terminals:[],complete:false},'UNKNOWN','CT-02','route',['CT-01']],
  ['filter','自引不是终点',{terminals:['s1']},'FAIL','CT-03','route',['CT-02'],'critical'],
  ['filterSpec','有终点但路线待证',{verifiedRoute:false},'UNKNOWN','CT-02','route',['CT-01']],
  ['group','已确认必需的联合成员缺失',{members:['m1']},'FAIL','CT-05','group',['CT-01'],'critical'],
  ['group','组合能力待证',{basis:false},'UNKNOWN','CT-05','group',['CT-01']],
  ['acid2','同一点两行误拆',{pointIds:['P1','P3','P2']},'TECHNICAL','CT-06','mapping',['CT-01']],
  ['accept','不同点被合并',{pointIds:['P1','P1','P1']},'TECHNICAL','CT-06','mapping',['CT-01']],
  ['cool','完整时序判据无起点',{start:''},'FAIL','CL-01','criterion',['RF-01'],'critical'],
  ['cool','未提供计时附件',{start:'',complete:false},'UNKNOWN','CL-01','criterion',['CP-01']],
  ['fresh','超出引用适用范围',{scope:'outside'},'FAIL','EV-02','citation',['CT-01']],
  ['fresh','适用资料待补',{scope:'unknown'},'UNKNOWN','EV-01','claim',['EV-02']],
  ['screen','不得借用相邻活动岗位',{owners:['operator','']},'FAIL','MO-01','activity',['CT-01'],'limited'],
  ['docCheck','岗位资料缺页',{owners:['operator',''],complete:false},'UNKNOWN','MO-01','activity',['CP-01']],
  ['sampling','已确认缺抽样单位',{sampleUnit:''},'FAIL','CP-01','sampling',['AU-01'],'limited'],
  ['sampling2','计划抽样量非正',{units:0},'FAIL','CP-01','sampling',['AU-01']],
  ['detector','判据与读数对象不同',{observed:'indirect'},'UNKNOWN','MO-02','comparison',['CT-01']],
  ['detectorLog','有桥接证据仍须审查',{observed:'indirect',linked:true},'MANUAL',null,'comparison',['MO-02']],
  ['cool','跨版表单不得拼栏',{forms:[{binding:'B',fields:['start']},{binding:'A',fields:['end']}]},'FAIL','RF-01','form',['OE-01'],'critical'],
  ['date','表单未集齐',{forms:[],complete:false},'UNKNOWN','RF-01','form',['OE-01']],
  ['acidLog','校准值不能当产品值',{read:'calibration'},'UNKNOWN','RF-02','reading',['OE-02']],
  ['stageC','核实表单设计用设定代实测',{read:'setpoint',substitution:true},'FAIL','RF-02','reading',['OE-02'],'critical'],
  ['release','用处置批准角色替代放行授权',{release:'disposal-only'},'FAIL','AP-01','release',['CP-01'],'critical'],
  ['releaseTitle','授权附件未提供',{release:'',complete:false},'UNKNOWN','AP-01','release',['OE-02']],
  ['profile','已证实范围排除',{applicable:false},'NOT_APPLICABLE',null,null,['HA-02','CT-01']]
];
export function runVariants() {
  const before=inspect(clean);
  deepStrictEqual(before,{state:'PASS',hit:[],block:null});
  const variants=specs.map(([ref,change,patch,state,rule,block,forbid,impact],i)=>{
    const id=`V${String(i+1).padStart(2,'0')}`;
    const source=refs[ref].source;
    const family=catalog.references.find(row=>row[0]===source)![1];
    const input={...structuredClone(clean),...structuredClone(patch)};
    const expected={state,hit:rule?[rule]:[],block};
    const actual=inspect(input);
    deepStrictEqual(actual,expected,id);
    ok(!actual.hit.some(k=>forbid.includes(k)),id);
    const level=state==='MANUAL'?'人工处理':triage(state,input.complete?'confirmed':'partial',impact??'undetermined');
    return {id,source,family,ref,anchor:position(ref),change,patch,inputSha256:digest(JSON.stringify(input)),
      expected,forbid,actual,level,signature:null,kind:'synthetic',blindEligible:false};
  });
  return {version:'m0.3',baseline:clean,baselineResult:before,variants};
}
