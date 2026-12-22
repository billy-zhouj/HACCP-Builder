import {hasPracticalRule,practicalIssue} from './practicalReview';
import {guard} from './planImport';

type Cell={at:string;raw:string;field?:string|null;hold?:string|null;heading:string};
const labels=new Map(Object.entries({关键限值:'criterion.value',行动准则:'criterion.value',适用判据:'criterion.value',监控方法:'monitor.method',监控频率:'monitor.frequency',监控频次:'monitor.frequency',监控人:'monitor.owner',记录:'monitor.forms',验证活动:'verification.task',纠正措施:'deviation.action'}));
const checks:[RegExp,string][]=[
  [/金属检测|金检机|金属探测/,'对照金检记录核实检测与实际剔除是否分别验证；若未规定失效处理，补充追溯起点、隔离与恢复确认。'],
  [/过敏原|致敏物|漏标/,'将配方、返工和标签版本逐项比对；如仅检查标签，另核实共线交叉接触的控制与记录。'],
  [/黄曲霉毒素/,'核实物料规格、抽样与供方检测依据是否覆盖接收批次；不能仅凭供方承诺确认受控。'],
  [/总迁移量|包材迁移/,'核对包材试验条件和实际接触条件，必要时补充适用食品、接触时间和温度依据。'],
  [/营养强化剂|食品添加剂/,'对照实际配方、使用范围及复配带入量；核对称量复核与偏差记录。'],
  [/烘烤|热加工|热处理/,'对照工艺确认资料、监控记录与偏离处理；核查处理后暴露和再污染是否另行评价。']
];
export function importAdvice(batch:{anchors:Cell[];issues:string[];sourceFile:{template:boolean;example?:boolean}}){
  const findings:{at:string;raw:string;kind:string;message:string;index:number}[]=[];
  const topics=new Set<string>();
  const uncertain=new Set(batch.issues.flatMap(i=>i.match(/T\d+R\d+(?=\s*列位待核)/g)??[]));
  const blocked=batch.sourceFile.template||batch.sourceFile.example;
  let reviewed=0,held=0;
  batch.anchors.forEach((a,index)=>{
    if(blocked||a.hold||guard(a.raw,false)||uncertain.has(a.at.match(/^T\d+R\d+/)?.[0]??'')){held++;return;}
    const raw=a.raw.trim();
    const inline=/^(关键限值|行动准则|适用判据|监控方法|监控频率|监控频次|监控人|纠正措施|验证活动|记录)\s*[:：]\s*([^\n]+)$/.exec(raw);
    const heading=/^S\d+!/.test(a.at)?labels.get(a.heading.split(' / ').at(-1)?.trim()??''):undefined;
    const field=inline?labels.get(inline[1]):a.field??heading;
    const message=field?practicalIssue(field,inline?.[2]??raw):undefined;
    if(field&&hasPracticalRule(field))reviewed++;
    if(message)findings.push({index,at:a.at,raw,kind:'建议修订',message});
    for(const [pattern,check] of checks){
      if(topics.has(check)||!pattern.test(raw))continue;
      topics.add(check);
      findings.push({index,at:a.at,raw,kind:'对照核实',message:check});
    }
  });
  findings.sort((a,b)=>Number(b.kind==='建议修订')-Number(a.kind==='建议修订'));
  return {findings,held,reviewed,blocked,coverage:blocked?'模板或示例不作企业评价。':!batch.anchors.length?'无可用原文，请补录或提供可解析版本。':!reviewed?'未定位结构化字段，仅做主题提示；请补充清晰表格或带字段名称的原文。':'仅检查识别到的字段和主题；未命中不代表无缺陷。'};
}
