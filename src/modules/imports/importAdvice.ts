import {hasPracticalRule,practicalIssue} from '@/domain/screening/practicalReview';
import {guard} from '@/lib/planImport';
import {leaf,norm,rowId,reviewRelations,type Evidence,type Finding} from '@/domain/screening/reviewRelations';

type Cell={at:string;raw:string;field?:string|null;hold?:string|null;heading:string};
const labels=new Map(Object.entries({关键限值:'criterion.value',行动准则:'criterion.value',适用判据:'criterion.value',监控方法:'monitor.method',监控频率:'monitor.frequency',监控频次:'monitor.frequency',监控人:'monitor.owner',记录:'monitor.forms',验证活动:'verification.task',纠正措施:'deviation.action',纠偏措施:'deviation.action',验证:'verification.task',监控者:'monitor.owner',监控岗位:'monitor.owner',监测频率:'monitor.frequency',监测方法:'monitor.method'}));
const checks:[RegExp,string][]=[
  [/金属检测|金检机|金属探测/,'对照金检记录核实检测与实际剔除是否分别验证；若未规定失效处理，补充追溯起点、隔离与恢复确认。'],
  [/过敏原|致敏物|漏标/,'将配方、返工和标签版本逐项比对；如仅检查标签，另核实共线交叉接触的控制与记录。'],
  [/黄曲霉毒素/,'核实物料规格、抽样与供方检测依据是否覆盖接收批次；不能仅凭供方承诺确认受控。'],
  [/总迁移量|包材迁移/,'核对包材试验条件和实际接触条件，必要时补充适用食品、接触时间和温度依据。'],
  [/营养强化剂|食品添加剂/,'对照实际配方、使用范围及复配带入量；核对称量复核与偏差记录。'],
  [/烘烤|热加工|热处理/,'对照工艺确认资料、监控记录与偏离处理；核查处理后暴露和再污染是否另行评价。']
];
export function importAdvice(batch:{anchors:Cell[];issues:string[];sourceFile:{template:boolean;example?:boolean}}){
  const findings:Finding[]=[];
  const checked=new Set<number>();
  const rows=new Map<string,Evidence[]>();
  const excluded=new Map<number,string>();
  const headers=new Set<number>();
  const headerMatches=new Map<string,number>();
  for(const a of batch.anchors){
    const id=rowId(a.at);
    if(id&&a.raw.trim()&&norm(a.raw)===leaf(a.heading))headerMatches.set(id,(headerMatches.get(id)??0)+1);
  }
  const mixedPages=new Set<string>();
  let pending:{page:string;line:number;field:string;label:Evidence}|undefined;
  const topics=new Set<string>();
  const uncertain=new Set(batch.issues.flatMap(i=>i.match(/T\d+R\d+(?=\s*列位待核)/g)??[]));
  const blocked=batch.sourceFile.template||batch.sourceFile.example;
  batch.anchors.forEach((a,index)=>{
    const prev=pending;pending=undefined;
    const row=rowId(a.at),raw=a.raw.trim(),name=leaf(a.heading);
    const cell={index,at:a.at,raw:a.raw,heading:a.heading};
    const reason=blocked?'模板或示例':uncertain.has(row??'')?'列位待核':a.hold||guard(raw,false);
    if(reason==='表头（不评价）'||(!reason&&row&&norm(raw)===name&&((headerMatches.get(row)??0)>=2||(!a.field&&/^(?:S\d+![A-Z]+1|T\d+R1C\d+)$/.test(a.at))))){headers.add(index);return;}
    if(reason){excluded.set(index,reason);return;}
    if(row){const list=rows.get(row)??[];list.push(cell);rows.set(row,list);}
    const pdf=/^(P\d+)L(\d+)$/.exec(a.at);
    const hint=pdf&&/^坐标复原（待核） P\d+L\d+ [PL\d,]+ (监控方法|监控频率)：(.{1,80})$/.exec(a.heading);
    if(hint&&!guard(hint[2],false)){
      checked.add(index);
      const issue=practicalIssue(labels.get(hint[1])!,hint[2]);
      findings.push({...cell,kind:'待核实',message:`${a.heading}。请先对照原表确认列位与断行。${issue?'若复原无误，'+issue:'仅对该列执行文字检查，不代表整行已核实。'}`});
    }
    const inline=/^([^:：\n]{1,20})[:：]\s*([^\n]*)$/.exec(raw);
    const direct=inline?labels.get(norm(inline[1])):undefined;
    if(pdf&&direct&&!inline?.[2]){
      pending={page:pdf[1],line:Number(pdf[2]),field:direct,label:cell};headers.add(index);return;
    }
    const continuation=pdf&&prev&&prev.page===pdf[1]&&prev.line+1===Number(pdf[2])&&!inline&&raw.length<=48&&!/\s{2,}|[|｜]|^(?:CCP|OPRP)\d/i.test(raw)?prev:undefined;
    const heading=row?labels.get(name):undefined;
    const field=direct??continuation?.field??a.field??heading;
    const value=direct?inline![2]:raw;
    if(field&&hasPracticalRule(field)&&value){
      checked.add(index);
      const message=practicalIssue(field,value);
      if(field==='criterion.value'&&/^(?:管理方式|控制类别)待判定[。.]?$/.test(value.trim()))
        findings.push({...cell,kind:'待核实',message:'管理方式尚未判定。请先核对显著性评价和控制措施分类，再确认需要哪类判据及其依据。'});
      else if(message)findings.push({...cell,kind:'建议修订',message,related:continuation?.label});
      else if(field==='verification.task'&&/(?:^|[；;。\n])\s*(?:\d+[.、])?定期[^；;。\n]{0,32}(?:校验|复核|测试|抽查)/.test(value)&&!/详见|依据|按.*规程/.test(value))
        findings.push({...cell,kind:'待核实',message:'验证中有“定期”安排。核对该项周期、职责或程序索引，不以其他监控频次代替。'});
    }
    if(pdf&&!mixedPages.has(pdf[1])&&/^(OPRP|CCP)\s*\d/i.test(raw)&&raw.split(/\s+/).length>=4){
      mixedPages.add(pdf[1]);findings.push({...cell,kind:'待核实',message:'疑似多列混排，不能确认整行列位。请对照本页控制表，核实监控周期、偏离产品处置和验证安排。'});
    }
    for(const [pattern,check] of checks){
      if(topics.has(check)||!pattern.test(raw))continue;
      topics.add(check);
      findings.push({index,at:a.at,raw,kind:'对照核实',message:check});
    }
  });
  reviewRelations(rows,findings,checked);
  const rank=(kind:string)=>kind==='建议修订'?0:kind==='待核实'?1:2;
  findings.sort((a,b)=>rank(a.kind)-rank(b.kind));
  const flagged=new Set(findings.filter(f=>f.kind==='建议修订').map(f=>f.index));
  const uncertainItems=new Set(findings.filter(f=>f.kind==='待核实').map(f=>f.index));
  const statuses=batch.anchors.map((_,i)=>headers.has(i)?'标题':excluded.has(i)?'暂缓':flagged.has(i)?'建议修订':uncertainItems.has(i)?'待核实':checked.has(i)?'已查未命中':'未作专项检查');
  const counts=(label:string)=>statuses.filter(v=>v===label).length;
  return {findings,held:excluded.size,reviewed:checked.size,blocked,statuses,excluded,
    summary:['建议修订','待核实','已查未命中','未作专项检查','暂缓','标题'].map(label=>({label,count:counts(label)})),
    coverage:blocked?'模板或示例不作企业评价。':!batch.anchors.length?'无可用原文，请补录或提供可解析版本。':!checked.size?'未能执行字段或关联检查，请对照原件核实。':'仅检查可识别的字段及部分对应关系。未命中不等于合格。'};
}
