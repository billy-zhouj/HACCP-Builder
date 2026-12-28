import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {archive} from '../../src/lib/m0bSources';
import {demo} from '../../benchmark/m0/controls';
import {evaluateControls,targetKey} from '../../src/lib/controlReview';
import {atomicCatalog} from '../../benchmark/m0/prp';
import {reviewPlan} from '../../src/lib/prpReview';
import {controlTerms,resolveControl} from '../../src/lib/controlTerms';
import {matchControl,matrix} from '../../src/lib/controlMatrix';
import {terms} from '../../src/lib/hazardTerms';
import {pathways} from '../../src/lib/hazardPathways';
test('dictionary, matrix and boundary integrity',()=>{
 assert.equal(resolveControl('清洗').status,'AMBIGUOUS');assert.equal(resolveControl('标签核对').status,'AMBIGUOUS');
 assert.equal(resolveControl('不明措施').status,'UNKNOWN');
 assert.equal(new Set(matrix.map(r=>JSON.stringify(r))).size,matrix.length);
 for(const t of controlTerms){assert.deepEqual(resolveControl(t.en).ids,[t.code]);assert.ok(matrix.some(r=>r.code===t.code));}
 for(const r of matrix){assert.ok(terms.some(t=>t.id===r.hazard)&&pathways.some(p=>p.id===r.pathway));const m=matchControl(r.hazard,r.pathway,r.code,controlTerms.map(t=>t.code));assert.equal(m.status,'CANDIDATE');assert.ok('locator' in m&&m.locator&&m.condition&&m.limit&&m.evidence);}
});
test('no implied transfer, detection needs disposition',()=>{
 assert.equal(matchControl('chem.allergen','allergen.contact','LABEL').status,'MISMATCH');
 assert.equal(matchControl('phys.metal','foreign.machine','METAL').status,'NEED_LINK');
 assert.equal(matchControl('phys.metal','foreign.machine','METAL',['REJECT']).status,'CANDIDATE');
 assert.equal(matchControl('phys.foreign','foreign.machine','METAL').status,'UNMAPPED');
});
import {screenSamples,simulations} from '../../benchmark/m0/controlSamples';
import {basisCards} from '../../src/lib/controlBasis';
test('19 public references stay separate from synthetic evidence',()=>{
 const rows=screenSamples();assert.equal(rows.length,19);assert.ok(rows.every(s=>s.rows.length&&s.rows.every(r=>!r.verified)));
 assert.equal(basisCards.length,28);assert.ok(basisCards.every(c=>c.locator&&c.verification&&c.validation));
});
import {sources as profiles} from '../../src/lib/m0b';
// Public synthetic fixture uses a versioned XML source. It is not an enterprise case.
function publicCase(){
 const x=demo();x.context.profile='FDA';x.context.asOf='2026-12-16';x.context.edition=`${profiles.FDA.title} @ ${x.context.asOf}`;
 for(const p of [...x.expected,...x.findings,...x.bundles])p.rule='HI-05';
 const b=x.bundles[0];
 for(const e of [...b.proofs,b.significant!,b.independent!])e.target=targetKey(b);
 for(const m of b.measures)for(const e of m.proofs)e.target=targetKey(b,m);
 return x;
}
test('R3: public XML downstream control and six independent scope boundaries',()=>{
 assert.equal(evaluateControls(publicCase()).state,'PASS');
 for(const k of ['organization','site','line','product','revision','period'] as const){
  const x=publicCase();x.scope[k]+='-other';assert.equal(evaluateControls(x).state,'UNKNOWN',k);
 }
});
test('R3: public XML joint evidence, bypass and misbound measures',()=>{
 const x=publicCase(),b=x.bundles[0],m=structuredClone(b.measures[0]);m.id='second';
 for(const e of m.proofs)e.target=targetKey(b,m);b.measures.push(m);
 assert.equal(evaluateControls(x).state,'UNKNOWN');b.proofs.push({...b.proofs[0],key:'joint'});
 assert.equal(evaluateControls(x).state,'PASS');b.proofs.find(p=>p.key==='coverage')!.value=false;
 assert.equal(evaluateControls(x).state,'FAIL');m.step='other';assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('R3: public XML distinguishes absent, adverse, conflicting and unverified evidence',()=>{
 const x=publicCase(),m=x.bundles[0].measures[0],e=m.proofs.find(p=>p.key==='execution')!;
 e.value=false;assert.equal(evaluateControls(x).state,'FAIL');m.proofs.push({...e,value:true});
 assert.equal(evaluateControls(x).state,'UNKNOWN');m.proofs.pop();e.verified=false;
 assert.equal(evaluateControls(x).state,'UNKNOWN');m.proofs=m.proofs.filter(p=>p!==e);assert.equal(evaluateControls(x).state,'UNKNOWN');
});
const local={skip:!existsSync(join(archive,'CXC.pdf'))};
test('V3 controlled variants and independent verification',local,()=>{
 assert.equal(simulations().length,10);
 const x=demo();const rows=x.bundles[0].measures[0].proofs;
 rows.find(e=>e.key==='verification')!.anchor=rows.find(e=>e.key==='execution')!.anchor;
 assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('invalid input rejected and missing inventory cannot pass',()=>{
 assert.throws(()=>evaluateControls({}));const x=demo();x.inventory.verified=false;assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('downstream OPRP or CCP may support control, each needs its own criteria',local,()=>{
 for(const kind of ['OPRP','CCP'] as const){const x=demo(kind);assert.equal(evaluateControls(x).state,'PASS');
 const m=x.bundles[0].measures[0];m.proofs=m.proofs.filter(e=>e.key!==(kind==='CCP'?'limit':'action'));
 assert.equal(evaluateControls(x).rows[0].dimensions.classification,'UNKNOWN');}
});
test('a candidate match is not evidence and an unmapped code cannot pass',local,()=>{
 const x=demo();const b=x.bundles[0],m=b.measures[0];
 const e=m.proofs.find(v=>v.key==='boundary')!;e.verified=false;assert.equal(evaluateControls(x).state,'UNKNOWN');
 e.verified=true;e.value=false;assert.equal(evaluateControls(x).state,'FAIL');e.value=true;
 for(const code of ['CHANGEOVER','OTHER','REMOVE_FOREIGN']){m.mechanism=code;for(const v of m.proofs)v.target=targetKey(b,m);assert.equal(evaluateControls(x).state,'UNKNOWN');}
});
test('absence is not omission; explicit omission fails',local,()=>{
 const x=demo();x.findings[0].disposition='omitted';assert.equal(evaluateControls(x).state,'FAIL');x.findings=[];assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('conflicting assessments and misbound evidence require review',local,()=>{
 const x=demo();const b=x.bundles[0];b.independent!.value=false;assert.equal(evaluateControls(x).state,'UNKNOWN');b.independent!.value=true;
 b.measures[0].step='other';assert.equal(evaluateControls(x).state,'UNKNOWN');x.scope.period='other';assert.ok(evaluateControls(x).issues.length>=2);
});
test('no measures is not an automatic failure; non-significance needs evidence',local,()=>{
 const x=demo();const b=x.bundles[0];b.measures=[];assert.equal(evaluateControls(x).state,'UNKNOWN');
 b.independent!.value=b.significant!.value=false;for(const e of b.proofs)if(['serious','vulnerable','foreseeable','exposure'].includes(e.key))e.value=false;assert.equal(evaluateControls(x).rows[0].dimensions.matching,'NOT_APPLICABLE');
 b.proofs.shift();assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('confirmed adverse evidence, conflict and unverified evidence are distinct',local,()=>{
 const x=demo();const m=x.bundles[0].measures[0];const e=m.proofs.find(e=>e.key==='execution')!;e.value=false;assert.equal(evaluateControls(x).state,'FAIL');
 m.proofs.push({...e,value:true});assert.equal(evaluateControls(x).state,'UNKNOWN');m.proofs.pop();e.verified=false;assert.equal(evaluateControls(x).state,'UNKNOWN');
});
test('combination requires joint evidence; bypass disproves coverage',local,()=>{
 const x=demo();const b=x.bundles[0];const m=structuredClone(b.measures[0]);m.id='second';for(const e of m.proofs)e.target=targetKey(b,m);b.measures.push(m);
 assert.equal(evaluateControls(x).state,'UNKNOWN');b.proofs.push({...b.proofs[0],key:'joint'});assert.equal(evaluateControls(x).state,'PASS');b.proofs.find(e=>e.key==='coverage')!.value=false;assert.equal(evaluateControls(x).state,'FAIL');
});
test('PRP requires independently matched atom and current proofs',{skip:local.skip||!existsSync(join(archive,'extract-ISO','100.md'))},()=>{
 const x=demo('PRP');assert.equal(evaluateControls(x).state,'UNKNOWN');
 const plan=reviewPlan(atomicCatalog().atoms.find(a=>a.id.endsWith(':117:117.1')&&a.id.includes(':12.3:'))!);
 const proofs=['applicable',...plan.triggers,...plan.required].map(key=>({key,reason:'模拟',anchor:key,verified:true,value:true,version:plan.version,scope:{...x.scope},atom:plan.atom}));
 x.bundles[0].measures[0].dependency={atom:plan.atom,anchor:'模拟/依赖',verified:true,proofs};
 assert.equal(evaluateControls(x,()=>plan).state,'PASS');proofs[0].scope.site='other';assert.equal(evaluateControls(x,()=>plan).state,'UNKNOWN');
});
