import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,codexIntact,codex75,guideIntact,fdaIntact,fdaFull,references,suggest,reviewedExpected,type Case} from '../src/lib/hazardKnowledge';
import {assessCoverage} from '../src/lib/hazardCoverage';
import {sources,type Context} from '../src/lib/m0b';
import {guideIndex,reviewGroup} from '../src/lib/guideReview';
import {seafoodReview,seafoodSections,seafoodIndex,seafoodLookup} from '../src/lib/seafoodGuide';
test('Seafood: matrix glyphs, references and page coordinates',()=>{
 const d=seafoodIndex();assert.equal(new Set(d.matrix.map(r=>r.id)).size,1033);
 const marks=d.matrix.flatMap(r=>r.marks);assert.equal(marks.length,1403);assert.equal(marks.filter(m=>m.glyph).length,1296);
 for(const r of d.matrix)for(const m of r.marks)for(const k of m.notes)assert.ok(d.notes[r.table].items[k]);
 assert.equal(d.pages.length,553);assert.match(d.pages[82].tables[0].cells[0][2]!,/CHP 12/);
});
test('Seafood: retrieval is preview only',()=>{
 const result=seafoodLookup('3-2','Kuhlia');assert.ok(result.previewOnly && 'rows' in result && result.rows.length>0);
 assert.throws(()=>seafoodLookup('3-5'));
});
test('Seafood: chapter coverage and page anchors',()=>{
 assert.equal(seafoodSections.length,36);
 assert.deepEqual(seafoodSections.flatMap(s=>Array.from({length:s.last-s.first+1},(_,i)=>s.first+i)),Array.from({length:553},(_,i)=>i+1));
 for(const id of ['3-2','3-3','3-4'])for(const page of seafoodReview(id).pages!)assert.ok(page.text.includes('TABLE '+id));
 assert.equal(seafoodReview('C3').pages?.[0].pdf,32);
});
test('Seafood: unknown source or section cannot be reviewed',()=>{
 assert.throws(()=>seafoodReview('C3','missing-directory'));
 assert.throws(()=>seafoodReview('C22'));
});
test('FDA: all matrix rows, marks and footnote links',()=>{
 const d=guideIndex('FDA');assert.equal(d.pages.length,97);assert.equal(Object.keys(d.groups).length,32);
 assert.equal(new Set(d.rows.map(r=>r.id)).size,218);
 const signals=d.rows.flatMap(r=>Object.entries(r.marks).map(([h,m])=>{
  assert.ok(d.groups[r.group].columns?.includes(h));if(m.mark.length>1)assert.ok(d.groups[r.group].footnotes[m.mark.slice(1)]);return h;
 }));assert.equal(signals.length,499);
 assert.equal(d.rows.filter(r=>!Object.keys(r.marks).length).length,43);
 assert.ok(d.groups['2P'].columns?.includes('Mercury'));
});
test('FDA: ingredient referrals and repeated source numbers retain context',()=>{
 for(const id of ['2A','2F','2M','2N']){const x=reviewGroup('FDA',id);assert.ok(x.key==='FDA');assert.equal(x.group.mode,'ingredients');assert.equal(x.rows.length,0);assert.equal(x.status,'MANUAL');}
 const x=reviewGroup('FDA','2K');assert.ok(x.key==='FDA');assert.equal(x.rows.filter(r=>r.number==='1c').length,2);
 assert.match(x.rows[0].signals.find(s=>s.mark==='X1')!.note!,/aflatoxin/i);
});
test('FSIS: process coverage, shared controls and question continuity',()=>{
 const d=guideIndex('FSIS');assert.equal(d.pages.length,66);assert.equal(d.general.length,11);assert.equal(Object.keys(d.groups).length,47);
 assert.equal(Object.values(d.groups).flatMap(g=>g.questions).length,235);
 assert.equal(new Set(d.rows.map(r=>r.id)).size,145);assert.equal(d.rows.filter(r=>r.shared).length,28);
 for(const k of Object.keys(d.groups))for(const c of ['Biological','Chemical','Physical'])assert.ok(d.rows.some(r=>r.group===k&&r.hazard.startsWith(c)));
 assert.equal(d.groups['FS-41'].scope.length,3);assert.equal(d.rows.filter(r=>r.noCommon).length,62);
});
test('FSIS: receiving spans two pages, no generated assessment',()=>{
 const x=reviewGroup('FSIS','FS-34');assert.ok(x.key==='FSIS');assert.deepEqual(x.pages.map(p=>p.pdf),[34,35]);assert.equal(x.rows.filter(r=>r.pdf===35).length,1);assert.equal(x.status,'MANUAL');assert.ok(!('relevant' in x));
});
test('Guide lookup fails closed',()=>{
 assert.throws(()=>guideIndex('FDA','missing-dir'));assert.throws(()=>reviewGroup('FSIS','FS-35'));assert.throws(()=>reviewGroup('FDA','constructor'));
});
const ev=(value=true)=>({value,verified:true,anchor:'sample:1'});
const base:Case={scope:'plant/product/rev1',route:'main',step:'s2',input:'i1',rule:'HI-04',facts:{人食用低水分食品:[ev()],已核对CXC75修正2018第2点1节范围:[ev()],已过病原降低步骤:[ev()],产品暴露于加工环境:[ev()]}};
const row=(x:Case,id='LM-1')=>suggest(x).rows.find(r=>r.id===id)!;
const vote={digest:row(base).digest,reviewer:'reviewer1',historicalFit:'已比对产品范围，限历史方法试算',rationale:'核实暴露路径',relevant:ev()};
const ctx:Context={scope:base.scope,profile:'CXC',edition:sources.CXC.title,asOf:'2026-09-02',versionEvidence:ev(),applicable:ev(),complete:true,facts:{}};
test('all associations have identifiers, explicit gates and locators',()=>{
 const all=catalog();assert.equal(all.length,27);assert.equal(new Set(all.map(e=>e.id)).size,27);
 for(const e of all){
  assert.ok(e.reason&&e.refs.length&&Object.keys(e.when).length);
  for(const ref of e.refs) assert.ok(references[ref].locator&&references[ref].url.startsWith('https://'));
  const facts=Object.fromEntries(Object.entries(e.when).map(([k,v])=>[k,[ev(v)]]));
  assert.equal(row({...base,facts},e.id).status,'REVIEW');
 }
});
test('historical bytes pinned, missing archive rejected',()=>{assert.ok(codexIntact());assert.equal(codexIntact('absent-dir'),false);});
test('FDA compilation: one local digest, three separate page locators',()=>{
 assert.ok(fdaIntact());assert.equal(fdaIntact('absent-dir'),false);
 for(const [ref,page] of [[references.A1,494],[references.C3,123],[references.METAL,131]] as const){
  assert.equal(ref.sha256,fdaFull.sha256);assert.ok(ref.locator.includes(`PDF ${page}`));
 }
});
test('two passages in one draft are one candidate, not independent confirmations',()=>{
 const x={...base,facts:{原料接收:[ev()],'原料:花生':[ev()]}};
 const hits=suggest(x).rows.filter(r=>r.status==='REVIEW');assert.equal(hits.length,1);assert.equal(hits[0].sources.length,2);
 assert.ok(hits[0].sources.every(s=>s.proof==='PINNED_DRAFT'));
 const d={...vote,digest:hits[0].digest,rationale:'核实花生接收',historicalFit:'仅用草案提示原料关联'};
 assert.throws(()=>reviewedExpected(x,{...d,reviewer:''}));
 assert.equal(reviewedExpected(x,d).hazard,'黄曲霉毒素');
});
test('FSIS receiving is reviewable, not automatically accepted',()=>{
 const x={...base,facts:{原料接收:[ev()],'原料:生禽肉':[ev()]}};
 const hit=row(x,'BIRD-1');assert.equal(hit.status,'REVIEW');
 assert.equal(hit.sources[0].proof,'PINNED_GUIDE');assert.match(hit.sources[0].locator,/PDF 34/);
 assert.throws(()=>reviewedExpected(x,{...vote,digest:hit.digest,reviewer:''}));
 assert.equal(row({...x,facts:{...x.facts,原料接收:[ev(false)]}},'BIRD-1').status,'OUT_OF_SCOPE');
});
test('both supplied files must match their own bytes',()=>{
 for(const s of [references.FS,references.CX]){
  assert.ok(guideIntact(s));assert.equal(guideIntact(s,'absent-dir'),false);
  assert.equal(guideIntact({...s,sha256:codex75.sha256}),false);
 }
});
test('2015 scope cannot qualify a 2018 association',()=>{
 const {已核对CXC75修正2018第2点1节范围:old,...facts}=base.facts;
 assert.equal(row({...base,facts:{...facts,已核对初版第2点1节范围:old}}).status,'NEED_FACTS');
 assert.equal(row(base).sources[0].proof,'PINNED_CODE');
});
test('missing and unverified evidence never count as negative',()=>{
 for(const values of [[],[{...ev(false),verified:false}],[{...ev(),anchor:' '}]] )assert.equal(row({...base,facts:{...base.facts,产品暴露于加工环境:values}}).status,'NEED_FACTS');
});
test('conflicts require resolution',()=>assert.equal(row({...base,facts:{...base.facts,产品暴露于加工环境:[ev(),ev(false)]}}).status,'CONFLICT'));
test('negative gate requires positive evidence of absence',()=>{
 const facts={...base.facts,原料接收:[ev()]};assert.equal(row({...base,facts},'LM-3').status,'NEED_FACTS');
 for(const value of [true,false])assert.equal(row({...base,facts:{...facts,路线含病原降低步骤:[ev(value)]}},'LM-3').status,value?'OUT_OF_SCOPE':'REVIEW');
});
test('same hazard, distinct routes and pathways remain independent',()=>{
 const x={...base,facts:{...base.facts,本步添加配料:[ev()]}};
 assert.equal(suggest(x).rows.filter(r=>r.status==='REVIEW').length,2);
 for(const delta of [{scope:'other/product/rev1'},{scope:'plant/product/rev2'},{scope:'plant/other/rev1'},{route:'rework'},{step:'s3'},{input:'i2'},{rule:'HI-02' as const},{facts:{...base.facts,产品暴露于加工环境:[{...ev(),anchor:'changed'}]}}])assert.throws(()=>reviewedExpected({...base,...delta},vote));
});
test('review must document historical fit and verified relevance',()=>{
 for(const delta of [{reviewer:' '},{historicalFit:''},{rationale:''},{relevant:{...ev(),verified:false}}])assert.throws(()=>reviewedExpected(base,{...vote,...delta}));
 assert.throws(()=>suggest({...base,scope:''}));
});
test('no finding or empty inventory never establishes compliance or omission',()=>{
 const p=reviewedExpected(base,vote);assert.ok(p.previewOnly);
 for(const list of [[],[p]])assert.equal(assessCoverage(ctx,ev(),list,[]).state,'UNKNOWN');
 const finding={...p,disposition:'considered' as const,anchor:'plan:2',verified:true};
 assert.equal(assessCoverage(ctx,ev(false),[p],[finding]).state,'UNKNOWN');
 assert.equal(assessCoverage(ctx,ev(),[p],[finding]).state,'PASS');
});
