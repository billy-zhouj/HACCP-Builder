import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {reliability} from '../benchmark/m0/reliability';
import {refer} from '../src/lib/controlReferral';
import {classDecision,riskDecision} from '../src/lib/controlDecisions';
import {rulings} from '../benchmark/m0/controlRulings';
import {gradeMatrix} from '../benchmark/m0/gradeControl';
import {fingerprint,scoreBlind} from '../benchmark/m0/blindControl';
import type {manualCheck} from '../benchmark/m0/manualCheck';
test('development decisions remain separate from blind ratings',()=>{
 const a=rulings();assert.equal(a.filter(r=>r.flag).length,43);assert.equal(a.filter(r=>r.flag===null).length,6);
 assert.equal(new Set(a.map(r=>r.id+':'+r.line)).size,49);assert.ok(a.every(r=>!r.blindEligible&&r.request&&r.reason));
 assert.equal(a.find(r=>r.id==='CN02'&&r.line===358)?.verdict,'MISMATCH');
 assert.equal(a.find(r=>r.id==='AFDO01'&&r.line===126)?.verdict,'SHARED');
});
test('blind scorer rejects leaks and separates unresolved judgments from abstentions',()=>{
 const fixture=(id:string,second='B')=>{
 const d=JSON.stringify({version:'fixture',developerIds:['dev'],custodian:'owner',splitRecord:'test',sources:[{id,original:fingerprint('fiction'),family:'unit',authorized:true,enterprise:true,unseen:true}],units:['x','y','z'].map(key=>({id:key,anchor:key,source:id}))});
 const ann=(answer:string)=>({answer,reason:'unit',anchor:'unit'});
 const panel=(reviewer:string)=>({reviewer,independent:true,signedRecord:'test',answers:{x:ann('REFER'),y:ann('CLEAR'),z:ann(reviewer==='A'?'CLEAR':'REFER')}});
 const designHash=fingerprint(d),k=JSON.stringify({designHash,first:panel('A'),second:panel(second)});
 const p=JSON.stringify({version:'fixture',designHash,answers:{x:'REFER',y:'UNKNOWN',z:'CLEAR'}});return scoreBlind(d,k,p,fingerprint(k));};
 assert.throws(()=>fixture('CN04'));assert.throws(()=>fixture('unit','A'));
 const r=fixture('unit');assert.equal(r.tp,1);assert.equal(r.unresolved,1);assert.equal(r.abstain,1);
});
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
test('missing facts and empty hazard cannot clear review',()=>{
 assert.equal(classDecision([],'PRP').state,'UNKNOWN');assert.equal(riskDecision([],false).state,'UNKNOWN');
 const row={hazard:'',assessment:[],measure:'',basis:'',classification:''};assert.equal(refer(row).flag,null);
 assert.equal(refer({...row,hazard:'P: None identified',measure:'later step'}).flag,false);
 assert.equal(refer({...row,hazard:'异物',measure:'后道过滤'}).flag,true);
});
import {replay} from '../benchmark/m0/replay';
import {markdownCells} from '../benchmark/m0/controlFacts';
test('R3: escaped table delimiters preserve columns; incomplete rows are rejected',()=>{
 assert.deepEqual(markdownCells(String.raw`|A\|B||C|`),['A|B','','C']);
 assert.deepEqual(markdownCells(String.raw`|A\\|X|`),['A\\\\','X']);
 assert.deepEqual(markdownCells(String.raw`|A\|`),[]);
 assert.deepEqual(markdownCells('A|B'),[]);
});
test('R2: audit replay restores caller directory on failure',()=>{
 const before=process.cwd();assert.throws(()=>replay(()=>{throw Error('halt');}));assert.equal(process.cwd(),before);
});
test('source-linked development set: fixed anchors, no promotion of shared controls or synthetic evidence',{skip:!existsSync(__dirname+'/../benchmark/m0/sources/extract-ISO/1.md')},()=>{
 const {samples,audit,summary,labels,decisions}=reliability();
 assert.equal(summary.files,19);assert.equal(summary.hits,250);
 assert.equal(hash(samples.map(s=>[s.id,s.rows.map(r=>[r.line,r.raw])])),'d72fc79d345a90eed0d28c187062707d5149b93f3b0ed0d3c38cdb78b321f9b8');
 assert.ok(samples.every(s=>s.rows.every(r=>!r.verified&&(r.status!=='NO_INHERIT'||!r.codes.length))));
 const grades=replay(gradeMatrix);assert.deepEqual(['DIRECT','INDIRECT','CONDITIONAL','INSUFFICIENT'].map(g=>grades.filter(r=>r.gradeLevel===g&&!r.validated).length),[11,37,61,3]);
 assert.equal(summary.principles,112);assert.ok(audit.every(r=>r.approval==='PENDING'&&r.gap));
 assert.equal(hash(audit.flatMap(x=>[...x.principle,...x.context]).map(x=>x.lineHash)),'e76a47d20b0ee8dd47964d31a67159487877631e9bfcd39369ff4adeb2e24508');
 assert.equal(labels.length,15);assert.equal(decisions.length,12);
 for(const r of [...labels,...decisions])assert.equal(r.actual,r.expected,JSON.stringify(r));
});
