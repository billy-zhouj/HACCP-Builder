import {matrix} from '../../src/lib/controlMatrix';
import {cards} from '../../src/lib/controlMechanisms';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sources={I:'extract-ISO/1.md',G:'extract-ISO/100.md',F:'117-2026-12-16.xml',C:'extract-COD/content.txt',A:'extract-FDA/content.txt',S:'extract-FS18/content.txt',W:'extract-Seafood/content.txt'};
// Anchors are evidence of the principle only. Never inherit product validation.
const refs:Record<string,string>={SUPPLIER:'G618',RECEIVE:'G637',HOLD:'',WATER:'G339',ZONE:'I329 I342',HAND:'G828 F441',TOOLS:'I342 F440',CLEAN:'F439 F440',SANITIZE:'F278 F439',LABEL:'I374 F438',PACK_LABEL:'F438',CHANGEOVER:'I348 I350',SEPARATE:'F437 F254',REWORK:'I366 I368 I370',MAINTAIN:'G608',SIEVE:'I382',MAGNET:'I382',METAL:'I384 W58',XRAY:'I384',REJECT:'I384',BRITTLE:'I390',UNPACK:'I529',DOSE:'',CHEM_STORE:'G657',RINSE:'I399',PACK_SPEC:'',CHILL:'F335 W47',HEAT:'F335 W52'};
const context:Record<string,string>={'chem.mycotoxin':'A26730','chem.afb1':'A26730','chem.vet':'S275','chem.pb':'A26353','chem.cd':'A26767','chem.pesticideResidues':'A26771','bio.pathogens':'F325'};
export function auditMatrix(){
 const docs=new Map<string,{hash:string;lines:string[]}>();
 return matrix.map(r=>{
  const {code,pathway,hazard}=r;
  const main=code==='HOLD'?'F526':code==='PACK_SPEC'?'F319':code==='DOSE'?'S1579 S1580 S1581 S1586 S1587':code==='TOOLS'&&pathway==='allergen.contact'?'I348 I358':refs[code];
  if(main===undefined)throw Error(code);
  const extra=pathway==='input.raw'?context[hazard]:pathway==='environment.after'?'C288 C289':pathway==='cross.food'?'I331':'';
  const links=(v:string)=>v.split(' ').filter(Boolean).map(k=>{
   const file=sources[k[0] as keyof typeof sources],line=Number(k.slice(1));
   if(!docs.has(file)){const bytes=readFileSync('benchmark/m0/sources/'+file);docs.set(file,{lines:bytes.toString('utf8').split(/\r?\n/),hash:createHash('sha256').update(bytes).digest('hex')});}
   const d=docs.get(file)!;if(!d.lines[line-1]?.trim())throw Error(k);
   return {file,line,hash:d.hash,lineHash:createHash('sha256').update(d.lines[line-1].trim()).digest('hex')};
  });
  const gap=code==='HOLD'?'阻止流通仅是处置原则，须证明识别、隔离及放行闭环':code==='PACK_SPEC'?'包装适用性原则不证明特定迁移条件':code==='DOSE'?'配方核对不证明特定剂量合法或称量可靠':!main?'缺少直接措施依据':code==='UNPACK'?'原文限返工拆包':code==='RINSE'?'防污染要求未指定漂洗':code==='PACK_LABEL'?'标识义务未指定版本核查方法':pathway==='input.raw'?'危害实例与供应链原则不证明该批次受控':hazard.startsWith('chem.')&&hazard.endsWith('Allergen')?'须另核实致敏物类别与适用法域':cards[code][3];
  return {...r,principle:links(main),context:links(extra),level:!main?'GAP':'PRINCIPLE_ONLY',gap,condition:cards[code][1],approval:'PENDING'};
 });
}
