// Candidate checks only. Evaluate one reviewed product/activity/hazard/revision at a time.
import { intact, provenance, snapshotAt, snapshots } from './m0bSources';
export const sources = {
  GB:{title:'GB 14881—2025',level:'国内标准正文',url:snapshots.find(s=>s.key==='GB')!.url,published:'2025-09-02',from:'2026-09-02'},
  CXC:{title:'CXC 1-1969 (2022)',level:'国际方法对标',url:'https://doi.org/10.4060/cc6125en'},
  FDA:{title:'21 CFR Part 117 Subpart C',level:'美国法规·适用活动',url:'https://www.ecfr.gov/current/title-21/part-117/subpart-C'},
  FSIS:{title:'9 CFR Parts 416/417',level:'美国法规·适用官方企业',url:'https://www.ecfr.gov/current/title-9/chapter-III/subchapter-E'}
} as const;
type Profile=keyof typeof sources;
function rule(id:string,profile:Profile,clause:string,when:Record<string,boolean>,need:string[],hit:string,exception:string){
  return {id,profile,clause,when,need,hit,exception};
}
export const identification = [
 rule('HI-01','GB','附录A.3.4.2–3、A.3.6.1.1',{},['对象已纳入分析'],'返工投入未纳入分析','受控附件已覆盖返工路线'),
 rule('HI-02','GB','附录A.3.6.1.1',{},['潜在危害及来源已考虑'],'仅查引入，漏掉已确认可能增强的危害','同一分析可同时覆盖多个机制'),
 rule('HI-03','CXC','19.4、19.6',{},['步骤及投入已考虑'],'共用流程漏掉某产品专用配料','适用的共享原料分析可引用'),
 rule('HI-04','CXC','19.6',{},['具体危害及来源已考虑'],'只有物理性大类，确认未分析具体异物来源','关联设备分析已明确具体危害及来源'),
 rule('HI-05','FDA','§117.130(a)(1)、(b)(1)',{},['可预见危害已考虑'],'确认漏评适用的食品致敏物质','无合理可预见性的有据排除不是遗漏'),
 rule('HI-06','FDA','§117.130(b)(2)',{},['引入情形已考虑'],'仅审查无意引入，遗漏有依据的牟利引入情形','不涉及安全危害的商业欺诈不列入'),
 rule('HI-07','FSIS','§417.2(a)(1)',{'适用417':true},['阶段危害已考虑'],'只分析厂内，遗漏适用的入厂前危害','供应商资料已纳入企业分析'),
 rule('HI-08','FSIS','§417.2(a)(1)、(3)',{'适用417':true},['适用危害已考虑'],'有适用证据的药物残留被遗漏','十类为提示，不要求每种产品均有十类危害'),
];
export const checks=[
 ...identification,
 rule('GB-01','GB','6.1.1（6.1.2、6.1.3仅作说明）',{},['实施危害分析','明确关键控制点判定','建立对应控制措施'],'生产过程未开展危害分析','未取得HACCP认证本身不触发；零CCP需复核判定理由'),
 rule('GB-02','GB','8.1.1.3',{},['实施清洁消毒制度','及时验证效果','如实记录'],'有制度但证实从未验证效果','仅缺上传的验证附件不能断言未执行'),
 rule('GB-03','GB','8.4.1',{},['生产人员致敏物质培训','食品安全管理人员致敏物质培训'],'培训明确遗漏管理人员','同一场培训可覆盖两类人员'),
 rule('GB-04','GB','8.4.2',{'不同致敏谱共线':true,'共线难以避免':true},['共线清洁措施'],'不同致敏谱不可避免共线且未清洁','分线生产不触发此清洁分支；可避免共线另评'),
 rule('GB-05','GB','8.1.1.3',{'清洁消毒发现问题':true},['及时纠正清洁消毒问题','如实记录纠正情况'],'发现问题但确认未纠正','未发现问题不要求生成虚构纠正记录'),
 rule('GB-06','GB','8.4.2',{'不同致敏谱共线':true},['共线难以避免'],'有可行分线条件仍共线生产','难以避免时仍须按GB-04检查清洁；包括含与不含致敏物质的组合'),
 rule('CX-01','CXC','步骤5',{},['现场核实流程与实际操作一致'],'现场已改线但未重新核实','原图受控且现场已确认一致'),
 rule('CX-02','CXC','步骤6–7',{'显著危害':true},['控制组合覆盖所有适用路径'],'有支路绕过唯一必要控制','本步非CCP但后续有效控制覆盖所有路线'),
 rule('CX-03','CXC','步骤8–9',{'CCP':true},['关键限值已确认','监控能及时识别偏离'],'仅凭经验设限且无适用依据','有依据的可观察判据不必强转数值'),
 rule('CX-04','CXC','步骤10',{'CCP':true},['纠偏恢复控制','受影响产品处置安排'],'只调整设备不处理受影响产品','另有明确关联的处置程序'),
 rule('CX-05','CXC','原则6、7',{},['计划有效性确认','持续验证程序','文件及记录安排'],'只做记录复核而未确认计划有效性','确认与验证可在不同受控文件中'),
 rule('PC-01','FDA','§117.130(a)(1)–(2)',{},['识别并评价已知或合理可预见危害','书面危害分析'],'以无需预防控制为由不做书面分析','无须预防控制的书面结论也可满足书面性'),
 rule('PC-02','FDA','§117.130(c)(1)(i)',{'已识别危害':true},['严重性评价','无预防控制时发生概率评价'],'仅按已有控制后的残余概率评价','定性评价有支撑无需固定打分表'),
 rule('PC-03','FDA','§117.130(c)(1)(ii)',{'即食':true,'包装前环境暴露':true,'包装后处理或其他措施显著降低该病原风险':false},['环境病原体评价'],'满足触发条件却明确未评价','有效配方等其他措施可排除此特定触发；不等于免除一般分析'),
 rule('PC-04','FDA','§117.130(b)(2)(iii)',{},['考虑经济利益驱动的故意引入危害'],'明确排除全部牟利引入的安全危害','非安全性的商业欺诈不自动判需控'),
 rule('FS-01','FSIS','§417.2(a)(2)',{'适用417':true},['工序与产品流向图','标识预期用途或消费者'],'完整体系无产品流向图','预期用途或消费者可在产品说明中标识'),
 rule('FS-02','FSIS','§417.2(c)(3)–(7)',{'适用417':true,'CCP':true},['关键限值','监控程序','监控频率','预设纠偏','记录实际值及观察','验证程序','验证频率'],'有监控频率无验证频率','频率可在受控引用文件内明确'),
 rule('FS-03','FSIS','§417.3(a)',{'适用417':true,'计划已覆盖的关键限值偏离':true},['明确纠偏责任','识别并消除原因','恢复CCP受控','防止再发','防止不安全或掺假产品流通'],'只恢复参数而未评估受影响产品','未预见偏离转§417.3(b)单独审查'),
 rule('FS-04','FSIS','§416.13(c)、§416.16(a)',{'适用416':true,'生产日':true},['当日监控SSOP实施','当日实施及监控记录','责任人认证及日期'],'生产日未监控SSOP实施','不把检查员任务频次当企业频次'),
 rule('FS-05','FSIS','§416.15(a)–(b)',{'适用416':true,'企业或FSIS判定SSOP可能未防止直接污染或掺假':true},['妥善处置可能污染产品','恢复卫生条件','预防再发'],'仅重洗未处置可能污染产品','不要求已证实污染；尚不明确是否作出失效判定时待核')
];
export type Evidence={value:boolean;anchor:string;verified:boolean};
export type Context={scope:string;asOf:string;profile:Profile;edition:string;versionEvidence?:Evidence;applicable:Evidence;complete:boolean;facts:Partial<Record<string,Evidence>>};
type State='PASS'|'FAIL'|'UNKNOWN'|'NOT_APPLICABLE';
const valid=(e?:Evidence)=>e?.verified===true&&e.anchor?.trim()&&typeof e.value==='boolean'?e.value:undefined;
export function preview(id:string,x:Context){
 const r=checks.find(c=>c.id===id);
 if(!r)throw Error(`未知规则 ${id}`);
 const basis=sources[r.profile];
 const snapshot=snapshotAt(id,x.asOf);
 const verified=!!snapshot && intact(snapshot);
 const {locator,authority,interpretation,effects}=provenance(id);
 const result=(state:State,reason:string,fields:string[]=[])=>({id,state,reason,fields,basis,clause:r.clause,scope:x.scope,asOf:x.asOf,edition:x.edition,previewOnly:true,
   source:{snapshot,verified,locator,authority,interpretation,effects},
   anchors:[x.applicable,x.versionEvidence,...[...Object.keys(r.when),...r.need].map(k=>x.facts[k])].filter(e=>valid(e)!==undefined).map(e=>e!.anchor)});
 const date=new Date(x.asOf);
 if(valid(x.versionEvidence)!==true||!x.scope.trim()||!x.edition.trim()||x.profile!==r.profile||!/^\d{4}-\d{2}-\d{2}$/.test(x.asOf)||!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==x.asOf||
   (r.profile==='GB'&&(x.asOf<sources.GB.from||x.edition!==sources.GB.title))||
   (r.profile==='CXC'&&x.edition!==sources.CXC.title)||
   ((r.profile==='FDA'||r.profile==='FSIS')&&x.edition!==`${basis.title} @ ${x.asOf}`)||valid(x.applicable)===undefined)return result('UNKNOWN','RG-01：核定范围、版本、时点及豁免');
 if(!verified)return result('UNKNOWN',snapshot?'RG-02：原件缺失或摘要不匹配':'RG-02：评价日期无对应依据快照');
 if(valid(x.applicable)===false)return result('NOT_APPLICABLE','已核实范围排除');
 const get=(key:string)=>Object.prototype.hasOwnProperty.call(x.facts,key)?valid(x.facts[key]):undefined;
 const guards=Object.entries(r.when);
 const excluded=guards.filter(([key,v])=>get(key)!==undefined&&get(key)!==v);
 if(excluded.length)return result('NOT_APPLICABLE','不触发本分支，不排除其他义务',excluded.map(([k])=>k));
 const pending=guards.filter(([key])=>get(key)===undefined).map(([key])=>key);
 if(pending.length)return result('UNKNOWN','触发条件待核',pending);
 const absent=r.need.filter(k=>get(k)===false);
 const missing=r.need.filter(k=>get(k)===undefined);
 if(x.complete!==true)return result('UNKNOWN','资料范围未核全',[...absent,...missing]);
 if(absent.length)return {...result('FAIL','仅限已核实的否定项',absent),pending:missing};
 if(missing.length)return {...result('UNKNOWN','补充证据',missing),missingEvidence:true};
 return result('PASS','仅限所列核查项');
}
