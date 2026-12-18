import {readFileSync} from 'node:fs';
import {evaluateControls,scopeKey,targetKey,type ControlInput} from '../../src/lib/controlReview';
import {riskKeys,classKeys} from '../../src/lib/controlDecisions';
import {sources} from '../../src/lib/m0b';
import {atomicCatalog} from './prp';
import {reviewPlan} from '../../src/lib/prpReview';

export function demo(kind:'OPRP'|'CCP'|'PRP'='OPRP'):ControlInput{
 const scope={organization:'模拟组织',site:'A',line:'L1',product:'模拟预包装食品',revision:'R1',period:'2026-09'};
 const p={scope:scopeKey(scope),rule:'HI-04' as const,route:'main',step:'配方审核',input:'配料表',hazard:'chem.allergen',pathway:'allergen.omission'};
 const m={id:'核对标签版本',step:'包装',mechanism:'LABEL' as const,kind,anchor:'模拟计划/措施1'};
 const e=(anchor:string)=>({anchor:'模拟/'+anchor,verified:true,value:true});
 const ref=(key:string)=>({...e(key),target:targetKey(p),reason:'模拟复核：'+key});
 return {scope,context:{scope:p.scope,profile:'CXC',edition:sources.CXC.title,asOf:'2026-09-02',complete:true,applicable:e('适用范围'),versionEvidence:e('版本'),facts:{}},inventory:e('清单'),
 expected:[{...p,relevant:e('配方'),rationale:'模拟配方包含须声明的过敏原'}],findings:[{...p,disposition:'considered',verified:true,anchor:'模拟/分析表1',rationale:'核对配料与声明'}],
 bundles:[{...p,significant:ref('企业判断'),independent:ref('独立判断'),proofs:['severity','likelihood','intendedUse','decision','coverage',...riskKeys].map(key=>({...ref(key),key})),
 measures:[{...m,proofs:['fit','boundary','position','classification',...(kind==='PRP'?[]:[kind==='CCP'?'limit':'action','monitor','correction']),'validation','transfer','execution','verification','science','changeReview',...classKeys].map(key=>({...ref(key),value:!['laterSufficient',...(kind==='PRP'?['specific','essential','criticalBoundary','operationalCriterion']:kind==='CCP'?['operationalCriterion']:['criticalBoundary'])].includes(key),target:targetKey(p,m),key}))}]}]};
}
if(/controls\.[tj]s$/.test(process.argv[1]||'')){
 const arg=process.argv[2];
 if(arg==='--example')console.log(JSON.stringify(demo(),null,2));
 else {
  const data=arg?JSON.parse(readFileSync(arg,'utf8').replace(/^\uFEFF/,'')):demo();
  let catalog:Map<string,ReturnType<typeof reviewPlan>>|undefined;
  const result=evaluateControls(data,id=>{
   catalog??=new Map(atomicCatalog().atoms.map(a=>[a.id,reviewPlan(a)]));
   return catalog.get(id);
  });
  console.log(JSON.stringify({simulation:!arg,...result},null,2));
 }
}
