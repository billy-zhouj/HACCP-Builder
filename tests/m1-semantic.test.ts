import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticView} from '../src/lib/studySemantic';
import {columnRole,type Source,matchPair} from '../src/lib/studyRow';
import {projectGraph} from '../src/lib/studyGraphModel';
const scope={product:'A',route:'main',period:'current',condition:'normal'};
const ref=(key:string)=>({key,version:1});
const sources=new Map<string,Source>();
const events:{actor:string,body:unknown}[]=[];
function cycle(key:string,value:unknown){const base={...ref(key),reason:'document'};return [{actor:'a',body:{...base,action:'PROPOSE',value}},{actor:'b',body:{...base,action:'REVIEW',approve:true}},{actor:'c',body:{...base,action:'FREEZE'}}];}
for(const [i,[role,heading,text,stage]] of [
 ['MONITOR','监控项目','温度','B'],['METHOD','监控方法','仪表','B'],['FREQUENCY','监控频率','每批','B'],['OWNER','责任人','员工','B'],['FORM','记录','监控记录','B'],['HAZARD','危害','异物','A'],['CONTROL','控制措施','过滤','B'],['POINT','控制点','过滤点','B'],['CRITICAL_LIMIT','关键限值','限值','B'],['ACTION_CRITERION','行动准则','准则','B'],['CONTROL','控制措施','筛选','C'],['POINT','控制点','筛选点','C'],['FORM','记录','纠偏记录','B']
].entries()){
 const key=String(i);sources.set(key,{anchorId:key,fileVersionId:'v',batchId:'b',at:`T1R3C${i+1}`,raw:text,heading});
 events.push(...cycle(key,{kind:'PART',scope,stage,role,text,anchor:key,start:0,end:text.length,...(i===0?{activity:'PARAMETER'}:role==='FORM'?{purpose:i===4?'MONITORING':'CORRECTION'}:{})}));
}
const bind={kind:'BIND',scope,subject:ref('0'),method:ref('1'),frequency:ref('2'),owner:ref('3'),record:ref('4')};
const member={measure:ref('6'),point:ref('7'),criterion:ref('8'),classification:'CCP',stage:'B'};
const chain={kind:'CHAIN',scope,origin:'A',hazard:ref('5'),routeProof:'route',stages:['A','B','C'],mode:'DOWNSTREAM',members:[member]};
for(const key of ['route','necessity','validation'])sources.set(key,{anchorId:key,fileVersionId:'v',at:key,raw:key});
const evaluate=(x:unknown)=>semanticView([...events,...cycle('target',x)],sources,true).target;
test('five frozen references: scope, purpose, role and version gates',()=>{
 assert.equal(evaluate(bind).status,'FROZEN');
 for(const change of [{owner:undefined},{owner:bind.method},{record:ref('12')},{subject:{key:'0',version:2}},{scope:{...scope,condition:'other'}}])assert.throws(()=>evaluate({...bind,...change}));
 const other=new Map(sources);other.set('4',{...sources.get('4')!,at:'T1R4C5'});
 assert.throws(()=>semanticView([...events,...cycle('target',bind)],other),/row/);
});
test('downstream stage, criterion and applicability',()=>{
 assert.equal(evaluate(chain).status,'FROZEN');
 assert.throws(()=>evaluate({...chain,stages:['B','A']}));
 assert.throws(()=>evaluate({...chain,members:[{...member,criterion:ref('9')}]}));
 assert.throws(()=>evaluate({...chain,members:[{...member,stage:'C'}]}));
 assert.equal(evaluate({...chain,members:[{...member,classification:'OPRP',criterion:ref('9')}]}).status,'FROZEN');
});
test('joint necessity and effectiveness require separate evidence',()=>{
 const joint={...chain,mode:'ALL',members:[member,{measure:ref('10'),point:ref('11'),classification:'OTHER',stage:'C'}]};
 const effectiveness={evidence:'validation',applicability:'A main',conclusion:'SUPPORTED'};
 assert.throws(()=>evaluate(joint));assert.throws(()=>evaluate({...joint,mode:'UNDETERMINED',effectiveness}));
 assert.equal(evaluate({...joint,necessityProof:'necessity',effectiveness}).status,'FROZEN');
});
test('actual control column remains eligible; criteria cannot freeze as measures',()=>{
 assert.equal(columnRole('Critical limits'),'CRITICAL_LIMIT');assert.equal(columnRole('Action criteria'),'ACTION_CRITERION');
 const f=(id:string)=>({id,value:id,status:'CONFIRMED',field:id,scope:'A',sources:[sources.get(id)!]});
 assert.ok(matchPair([f('5')],[f('6')],'HAZARD','CONTROL','6'));
 assert.ok(matchPair([f('6')],[f('7')],'CONTROL','POINT','7'));
 for(const id of ['8','9']){
 const event={actor:'user',reason:'source',at:'2026-01-01T00:00:00Z',command:{action:'OBJECT',kind:'CONTROL',key:id,label:id,factIds:[id]}};
 assert.throws(()=>projectGraph([event],[f(id)],true),{code:'CRITERION_NOT_CONTROL'});
 }
});
