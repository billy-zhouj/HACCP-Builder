// Offline scorer only. Do not import rules, samples, development labels or predictions into reviewer packets.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {z} from 'zod';
import manifest from '../samples/manifest.json';
const text=z.string().trim().min(1),digest=z.string().regex(/^[a-f0-9]{64}$/);
const answer=z.enum(['REFER','CLEAR','UNKNOWN']);
const annotation=z.object({answer,reason:text,anchor:text}).strict();
const source=z.object({id:text,original:digest,family:text,unseen:z.literal(true),enterprise:z.literal(true),authorized:z.literal(true)}).strict();
const panel=z.object({reviewer:text,independent:z.literal(true),signedRecord:text,answers:z.record(annotation)}).strict();
const design=z.object({version:text,developerIds:z.array(text).min(1),sources:z.array(source).min(1),units:z.array(z.object({id:text,source:text,anchor:text}).strict()).min(1),custodian:text,splitRecord:text}).strict();
const key=z.object({designHash:digest,first:panel,second:panel,arbitration:panel.optional()}).strict();
const run=z.object({version:text,designHash:digest,answers:z.record(answer)}).strict();
export const fingerprint=(data:string)=>createHash('sha256').update(data).digest('hex');
function ensure(value:boolean,label:string){if(!value)throw Error(label);}
export function scoreBlind(designText:string,keyText:string,predictionText:string,lockedKeyHash:string){
 ensure(fingerprint(keyText)===lockedKeyHash,'参考答案与外部冻结摘要不一致');
 const d=design.parse(JSON.parse(designText)),k=key.parse(JSON.parse(keyText)),pred=run.parse(JSON.parse(predictionText));
 ensure(k.designHash===fingerprint(designText)&&pred.designHash===k.designHash&&d.version===pred.version,'批次或版本不符');
 const seen=new Set(manifest.samples.flatMap(x=>Object.values(x.sha256)));
 const old=new Set(manifest.samples.map(x=>x.id.toLowerCase()));
 const ids=new Set<string>();
 for(const s of d.sources){ensure(!seen.has(s.original)&&![s.id,s.family].some(x=>old.has(x.toLowerCase()))&&!ids.has(s.id),'开发集或重复样本');seen.add(s.original);ids.add(s.id);}
 const units=d.units.map(u=>u.id);
 ensure(new Set(units).size===units.length&&d.units.every(u=>ids.has(u.source))&&d.sources.every(s=>d.units.some(u=>u.source===s.id)),'评价单位或来源异常');
 const reviewers=[k.first.reviewer,k.second.reviewer,...(k.arbitration?[k.arbitration.reviewer]:[])].map(s=>s.toLowerCase());
 ensure(new Set(reviewers).size===reviewers.length&&reviewers.every(x=>![d.custodian,...d.developerIds].some(y=>x===y.toLowerCase())),'评审角色未隔离');
 for(const map of [k.first.answers,k.second.answers,pred.answers])ensure(Object.keys(map).length===units.length&&units.every(id=>Object.prototype.hasOwnProperty.call(map,id)),'评价单位不完整');
 const counts={tp:0,fp:0,tn:0,fn:0,abstain:0,unresolved:0,disagreements:0};
 for(const id of units){const a=k.first.answers[id].answer,b=k.second.answers[id].answer,p=pred.answers[id];
  if(a!==b)counts.disagreements++;
  const ref=a===b?a:k.arbitration?.answers[id]?.answer;
  if(!ref||ref==='UNKNOWN')counts.unresolved++;
  else if(p==='UNKNOWN')counts.abstain++;
  else if(ref==='REFER')p==='REFER'?counts.tp++:counts.fn++;
  else p==='REFER'?counts.fp++:counts.tn++;
 }
 return {version:d.version,units:units.length,...counts,scope:'送审判断；独立性、签核及未见声明须由外部保管人核验'};
}
if(/blindControl\.ts$/.test(process.argv[1]||'')){
 const [designFile,keyFile,predFile,lock]=process.argv.slice(2);
 if(!lock)throw Error('需提供冻结设计、独立双评答案、预测文件、外部冻结答案SHA256');
 console.log(JSON.stringify(scoreBlind(readFileSync(designFile,'utf8'),readFileSync(keyFile,'utf8'),readFileSync(predFile,'utf8'),lock)));
}
