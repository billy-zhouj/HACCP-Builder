import {cards} from './controlMechanisms';
import {controlTerms} from './controlTerms';
import type {Fact} from './controlDecisions';
const verification:Record<string,string>={采购:'供货表现、拒收和异常复评',公用设施:'使用点质量及偏差趋势',隔离:'分区巡查和跨区事件复查',卫生:'卫生效果趋势及异常闭环',过敏原:'换产复核及交叉接触异常调查',标识:'批次声明抽核及错版调查',异物:'完整性、检出或处置记录复核',化学品:'用量、残留或误用偏差复核',包装:'材料变更与接触条件复评',过程:'过程偏差与效果趋势复核',放行:'冻结和放行权限追溯'};
export const basisCards=controlTerms.map(({code,group})=>{
 const [goal,scope,validation,limit,locator]=cards[code];
 return {code,goal,scope,validation,verification:verification[group],limit,locator,method:'CX-05',approval:'PENDING'};
});
export function basisDecision(code:string,rows:Fact[]){
 const card=basisCards.find(c=>c.code===code);
 const keys=['science','validation','transfer','execution','verification','changeReview'];
 const groups=keys.map(k=>rows.filter(e=>e.key===k&&e.verified&&e.anchor.trim()&&e.reason.trim()));
 const anchors=groups.flat().map(e=>e.anchor.trim());
 const missing=keys.filter((_,i)=>!groups[i].length);
 const conflict=groups.some(g=>new Set(g.map(e=>e.value)).size>1);
 const reused=groups[4].some(e=>[...groups[0],...groups[1],...groups[3]].some(v=>e.anchor.trim()===v.anchor.trim()));
 const state=!card||conflict||reused?'UNKNOWN':groups.some(g=>g.some(e=>!e.value))?'FAIL':missing.length?'UNKNOWN':'PASS';
 return {key:'basis',state:state as 'UNKNOWN'|'PASS'|'FAIL',card,anchors,missing,reason:!card?'无对应依据卡':conflict?'依据冲突':reused?'持续验证不能只重复引用确认或执行锚点':missing.length?'待补依据：'+missing.join(','):state==='FAIL'?'已核实依据不满足':'确认、适用性、执行、持续验证与变更复评均有依据'};
}
