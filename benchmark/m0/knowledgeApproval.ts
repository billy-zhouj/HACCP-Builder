import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {atomicCatalog} from './prp';
import {reviewPlan} from '../../src/lib/prpReview';
import {replay} from './replay';
import {gradeMatrix} from './gradeControl';

const files=[...('prpAtoms prpDictionary prpPriority prpReview prpMentions isoPathways controlTerms controlMechanisms controlMatrix controlBasis controlDecisions controlReferral controlReview hazardCoverage hazardKnowledge hazardPathways hazardTerms guideHazards guideReview seafoodGuide fdaMaterials foodMaterials materialExtensions materialGuides materialProcess m0bSources'.split(' ').map(n=>'src/lib/'+n+'.ts')),
 ...'isoIndex prp controlAudit gradeControl materials fdaMaterials guideHazards pathways verifySources'.split(' ').map(n=>'benchmark/m0/'+n+'.ts')];
const digest=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function knowledgeSnapshot(){
 const modules=files.map(file=>({file,hash:digest(readFileSync(join(__dirname,'../..',file),'utf8').replace(/\r\n/g,'\n'))}));
 const prp=atomicCatalog().atoms.map(reviewPlan).map(p=>({id:p.atom,hash:digest(p)}));
 const controls=replay(gradeMatrix).map(r=>({id:[r.hazard,r.pathway,r.code].join('/'),grade:r.gradeLevel,hash:digest(r)}));
 for(const [rows,n] of [[prp,523],[controls,112]] as const){
  if(rows.length!==n||new Set(rows.map(r=>r.id)).size!==n)throw Error('知识清单缺项或重复');
 }
 const data={modules,prp,controls};
 return {...data,hash:digest(data)};
}
export const batch={id:'M0B-KNOW-20261221-01',date:'2026-12-21',approver:'项目负责人（本人）',source:'对话明确批量批准，非电子签名',scope:'M0-B 项目专业知识，按原适用条件用于辅助评价',hash:'1a5d53452d1e6b7b8a9c2d171a9f80bc53216a1546e617c2606a8603d51ac96b'} as const;
import {baseline,verifyInputs} from './baseline';
export function verifyBaseline(full:boolean){
 const {hash,...data}=baseline.snapshot;
 if(hash!==batch.hash||digest(data)!==hash||digest(batch)!==digest(baseline.knowledge))throw Error('批准快照不一致');
 const changed=data.modules.filter(({file,hash})=>digest(readFileSync(join(__dirname,'../..',file),'utf8').replace(/\r\n/g,'\n'))!==hash);
 if(changed.length)throw Error('模块变化，禁止沿用批准：'+changed.map(x=>x.file).join(','));
 verifyInputs(full);
 return {historicalKnowledge:'APPROVED',historicalRules:'APPROVED',enterpriseValidation:'DEFERRED',production:'NOT_RELEASED',sourceCheck:full?'VERIFIED':'PUBLIC_XML_ONLY',previewOnly:true} as const;
}
export function approvedKnowledge(){
 const governance=verifyBaseline(true);
 const snapshot=knowledgeSnapshot();
 if(snapshot.hash!==batch.hash)throw Error(`知识版本不符，禁止沿用批准：${snapshot.hash}`);
 const stamp={knowledgeApproval:'APPROVED',batch:batch.id,previewOnly:true} as const;
 return {batch,governance,modules:snapshot.modules.map(r=>({...r,...stamp})),prp:snapshot.prp.map(r=>({...r,...stamp})),controls:snapshot.controls.map(r=>({...r,...stamp,validated:false,usage:r.grade==='INSUFFICIENT'?'EVIDENCE_REQUEST_ONLY':'REVIEW_ONLY'}))};
}
if(require.main===module){
 if(process.argv.includes('--public'))console.log(verifyBaseline(false));
 else {
 const x=approvedKnowledge();
 console.log(JSON.stringify(process.argv.includes('--details')?x:{batch,governance:x.governance,modules:x.modules.length,prp:x.prp.length,controls:x.controls.length,grades:x.controls.reduce<Record<string,number>>((a,r)=>{a[r.grade]=(a[r.grade]??0)+1;return a},{})},null,2));
 }
}
