import {sampleFacts} from './controlFacts';
import {replay} from './replay';
import {auditMatrix} from './controlAudit';
import {references,decisionReferences} from './controlReference';
import {riskDecision,classDecision} from '../../src/lib/controlDecisions';
import {refer} from '../../src/lib/controlReferral';
import {screenPrpRow} from '../../src/lib/prpMentions';
export function reliability(){
 const samples=sampleFacts().map(s=>({...s,rows:s.rows.map(r=>({...r,referral:r.status==='MANUAL'?null:refer(r)}))})),rows=samples.flatMap(s=>s.rows);
 const labels=references.map(([id,line,token,expected,reason])=>{
  const r=samples.find(s=>s.id===id)?.rows.find(r=>r.line===line);
  if(!r?.hazard.includes(token))throw Error(`anchor drift ${id}:${line}`);
  const old=screenPrpRow(r.raw),baseline=old==='MANUAL'?null:old==='MISMATCH';
  return {id,line,expected,reason,baseline,actual:r.status==='MANUAL'?null:refer(r).flag};
 });
 const decisions=decisionReferences.map(([type,bits,expected])=>{
  const keys=type==='risk'?['serious','foreseeable','vulnerable','exposure','baselineIndependent','populationReviewed']:['specific','essential','failureReviewed','timely','criticalBoundary','operationalCriterion','laterSufficient'];
  const facts=keys.map((key,i)=>({key,value:bits[i]==='1',verified:true,reason:'synthetic',anchor:`fixture:${bits}:${key}`}));
  const actual=type==='risk'?riskDecision(facts,true).state:classDecision(facts,'OPRP').candidate;
  return {type,bits,expected,actual};
 });
 const audit=replay(auditMatrix);
 const count=(expected:boolean,actual:boolean)=>labels.filter(r=>r.expected===expected&&r.actual===actual).length;
 return {summary:{files:samples.length,hits:rows.filter(r=>r.hit).length,lines:rows.length,flagged:rows.filter(r=>r.referral?.flag===true).length,insufficient:rows.filter(r=>r.referral?.flag===null).length,drafts:rows.filter(r=>r.status==='DRAFT').length,manual:rows.filter(r=>r.status==='MANUAL').length,noInherit:rows.filter(r=>r.status==='NO_INHERIT').length,principles:audit.filter(r=>r.principle.length).length,gaps:audit.filter(r=>!r.principle.length).length,tp:count(true,true),fp:count(false,true),fn:count(true,false),tn:count(false,false),abstain:labels.filter(r=>r.actual===null).length,decisionMatches:decisions.filter(r=>r.actual===r.expected).length},labels,decisions,samples,audit,blindEligible:false,approval:'PENDING'};
}
if(/reliability\.[tj]s$/.test(process.argv[1]||'')){
 const result=reliability(),arg=process.argv[2];
 console.log(JSON.stringify(arg==='--full'?result:arg==='--audit'?result.audit:arg?result.samples.find(s=>s.id===arg)??null:result.summary,null,2));
}
