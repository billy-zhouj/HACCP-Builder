import {sampleReviews} from './prpSamples';
import {runVariants} from './variants';
import {evaluateControls} from '../../src/lib/controlReview';
import {demo} from './controls';
import {readFileSync,existsSync} from 'node:fs';
import {controlTerms} from '../../src/lib/controlTerms';
import assert from 'node:assert/strict';

export function screenSamples(){
 return sampleReviews().map(({id,hash,line,status,note,screened})=>{
  const base=`${__dirname}/../samples/${id}/text.`;
  const lines=readFileSync(base+(existsSync(base+'txt')?'txt':'md'),'utf8').split(/\r?\n/);
  const rows=lines.flatMap((raw,i)=>{
   const codes=controlTerms.filter(t=>[t.name,t.en,...t.aliases].some(a=>raw.toLowerCase().includes(a.toLowerCase()))).map(t=>t.code);
   if(!codes.length&&!screened.some(([at])=>+at===i+1)&&line!==i+1)return [];
   // Unreviewed text is not a boolean decision fact.
   return [{line:i+1,codes,screen:screened.find(([at])=>+at===i+1)?.[1]??'MANUAL',verified:false}];
  });
  return {id,hash,line,status,note,rows,decision:'MANUAL',reason:'原文线索未经独立核实，不能推定执行或有效性'};
 });
}
export function simulations(){
 const cases=[['baselineIndependent','FAIL'],['populationReviewed','UNKNOWN'],['exposure','UNKNOWN'],['failureReviewed','UNKNOWN'],['timely','UNKNOWN'],['operationalCriterion','UNKNOWN'],['science','FAIL'],['changeReview','FAIL'],['transfer','FAIL'],['verification','FAIL']] as const;
 return cases.map(([key,expected])=>{
  const x=demo(),b=x.bundles[0],m=b.measures[0];
  const e=[...b.proofs,...m.proofs].find(e=>e.key===key)!;assert.equal(e.value,true);e.value=false;
  const result=evaluateControls(x);assert.equal(result.state,expected,key);
  return {key,expected,actual:result.state,simulation:true};
 });
}
if(/controlSamples\.[tj]s$/.test(process.argv[1]||'')){
 const samples=screenSamples();const id=process.argv[2];
 if(id&&!samples.some(s=>s.id===id))throw Error('Unknown reference');
 console.log(JSON.stringify(id?samples.find(s=>s.id===id):{samples:samples.map(s=>({id:s.id,lines:s.rows.length,decision:s.decision})),legacy:runVariants().variants.length,simulations:simulations()},null,2));
}
