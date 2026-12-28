import test from 'node:test';
import {terms} from '../../src/lib/hazardTerms';
import {assessPrp,checkReliance,reviewPlan,reviewVersion,Proof} from '../../src/lib/prpReview';
import {sampleReviews} from '../../benchmark/m0/prpSamples';
test('sample probes remain unverified and separate shared cells from claims',()=>{
 const rows=sampleReviews();assert.equal(new Set(rows.map(r=>r.id)).size,19);
 assert.ok(rows.every(r=>!r.verified&&r.previewOnly&&r.hash.length===64));
 assert.equal(rows.filter(r=>r.status==='CANDIDATE').length,4);
 assert.equal(rows.filter(r=>r.counts[17]).length,4);
 for(const id of ['AFDO02','AFDO03','AFDO04','AFDO06','CN02']){const r=rows.find(x=>x.id===id)!;assert.equal(r.screen,r.status,id);}
});
const scope={organization:'O',site:'S',line:'L',product:'P',revision:'V',period:'T'};
const sample=reviewPlan({id:'PRP-2025:1:17.3:192:192.1',label:'拆包时移除包装',object:'拆包返工',scope:'拆包',mode:'REQUIREMENT',anchor:{id:'1:17.3:192'},lead:{id:'1:17.3:192'},options:[],evidenceExamples:{document:'规程',execution:'观察',effectiveness:'复核'}});
const fact=(key:string,value=true):Proof=>({atom:sample.atom,scope,version:reviewVersion,key,value,verified:true,anchor:'A',reason:'人工逐项核实'});
const ready=['applicable',...sample.triggers].map(k=>fact(k));
test('PRP evidence boundaries and dependency scope',()=>{
 const run=(...proofs:Proof[])=>assessPrp(sample,scope,proofs).state;
 assert.equal(sample.triggers.length,2);assert.equal(run(),'UNKNOWN');assert.equal(run(fact('applicable',false)),'NOT_APPLICABLE');
 assert.equal(run(...ready,fact('document')),'UNKNOWN');assert.equal(run(...ready,fact('execution',false)),'FAIL');
 assert.equal(run(...ready,fact('execution'),fact('execution',false)),'UNKNOWN');
 for(const patch of [{verified:false},{scope:{...scope,line:'other'}},{anchor:' '},{reason:''},{version:'old'},{atom:'other'}])assert.equal(run(...ready,{...fact('execution'),...patch}),'UNKNOWN');
 const claim={scope,step:'拆包',control:'移除包装',atom:sample.atom,hazard:'phys.foreign',pathway:'foreign.pack' as const,verified:true,anchor:'B'};
 const ok=[...ready,fact('execution')];assert.equal(run(...ok),'PASS');
 assert.equal(checkReliance(sample,scope,ok,claim).status,'PRP_SUPPORTED');
 assert.equal(checkReliance(sample,scope,ok,{...claim,scope:{...scope,product:'Q'}}).status,'MANUAL');
});
test('PRP alternatives require all routes disproved before failure',()=>{
 const p={...sample,mode:'ANY_OF',options:['a','b']};const run=(...e:Proof[])=>assessPrp(p,scope,[...ready,...e]).state;
 assert.equal(run(fact('a',false)),'UNKNOWN');assert.equal(run(fact('b')),'PASS');assert.equal(run(fact('a',false),fact('b',false)),'FAIL');
});
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {archive} from '../../src/lib/m0bSources';
import {prpProfiles} from '../../src/lib/prpDictionary';
import {atomicCatalog,prpCatalog} from '../../benchmark/m0/prp';
import {approvedKnowledge} from '../../benchmark/m0/knowledgeApproval';
test('知识批准绑定当前版本，不替代验证或补证',{skip:!existsSync(join(archive,'extract-ISO','100.md'))},()=>{
 const x=approvedKnowledge();
 assert.equal(x.prp.length,523);assert.equal(x.controls.length,112);
 assert.equal(x.modules.length,35);
 assert.ok([...x.prp,...x.controls,...x.modules].every(r=>r.knowledgeApproval==='APPROVED'&&r.previewOnly));
 assert.equal(x.controls.filter(r=>r.usage==='EVIDENCE_REQUEST_ONLY').length,3);
 assert.ok(x.controls.every(r=>!r.validated&&(r.grade==='INSUFFICIENT')===(r.usage==='EVIDENCE_REQUEST_ONLY')));
});
test('PRP profile completeness',()=>{
 const names=prpProfiles.flatMap(p=>p.names);assert.equal(names.length,196);assert.ok(names.every(n=>n.trim()));
});
test('PRP source trace and review boundaries',{skip:!existsSync(join(archive,'extract-ISO','100.md'))},()=>{
 const {atoms,coverage}=atomicCatalog();
 for(const a of atoms){const p=reviewPlan(a);assert.equal(assessPrp(p,scope,[]).state,'UNKNOWN');assert.ok(p.mode!=='ANY_OF'||p.options.length>0);}
 assert.equal(atoms.length,523);assert.equal(coverage.length,196);
 const plans=atoms.map(reviewPlan);
 assert.deepEqual(prpCatalog().dispositions.map(d=>d.decision),[...Array(4).fill('ADVISORY_EXAMPLE'),'MANUAL_SUBJECT']);
 for(const p of plans){
  assert.ok(p.criterion.trim()&&p.required.length&&p.previewOnly&&p.approval==='PENDING');
  for(const pair of p.pairs)assert.ok(terms.some(t=>t.id===pair.hazard)&&p.pathways.includes(pair.pathway));
  const keys=['applicable',...p.triggers,...(p.options.length?p.options:p.required)];
  const all=keys.map(k=>({...fact(k),atom:p.atom}));
  assert.equal(assessPrp(p,scope,all).state,'PASS',p.atom);
  assert.equal(assessPrp(p,scope,all.slice(1)).state,'UNKNOWN',p.atom);
  assert.equal(assessPrp(p,scope,all.map(e=>({...e,value:e.key==='applicable'||p.triggers.includes(e.key)}))).state,'FAIL',p.atom);
  if(!p.options.length)assert.equal(assessPrp(p,scope,all.slice(0,-1)).state,'UNKNOWN',p.atom);
 }
 const label=plans.find(p=>p.atom.includes('1:12.3:117:'))!;
 const evidence=['applicable',...label.triggers,'document','execution'].map(k=>({...fact(k),atom:label.atom}));
 assert.equal(assessPrp(label,scope,evidence.slice(0,-1)).state,'UNKNOWN');
 assert.equal(assessPrp(label,scope,evidence).state,'PASS');
 assert.deepEqual(plans.find(p=>p.atom.endsWith(':299.1'))?.required,['effectiveness']);
 const by=(id:string)=>atoms.filter(a=>a.lead.id===id);
 assert.equal(by('1:12.3:112')[0].options.length,2);
 assert.equal(by('100:8.2:184').length,0);
 assert.equal(coverage.find(c=>c.parent.endsWith(':8.2:184'))?.children.length,4);
 assert.ok(by('100:5.1:63').some(a=>a.anchor.item==='c)'));
 assert.equal(by('100:16.1:378')[0].examples.length,3);
 assert.equal(by('100:6.4:108').length,3);
 const {units,pendingItems}=prpCatalog();assert.equal(pendingItems.length,5);
 assert.ok(units.every(u=>u.previewOnly&&u.approval==='PENDING'&&u.requirement.kind==='SHALL'&&u.items.every(i=>i.lead===u.requirement.id)));
 const get=(id:string)=>units.find(u=>u.requirement.id===id)!;
 assert.equal(get('1:12.3:112').relation,'ANY_OF');assert.equal(get('1:12.3:112').items.length,2);
 assert.equal(get('100:11.1:250').items.length,2);assert.equal(get('100:6.2:97').references.length,1);
 assert.match(get('100:6.4:108').checks[1],/建议/);assert.equal(get('1:17.3:192').object,'拆包材料移除与分隔');
});
