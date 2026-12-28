import test from 'node:test';
import assert from 'node:assert/strict';
import { cards, packet, reviewStatus, designHash, type Review, reviewedRules, reviewBatch, authorizedRules, authorization } from '../../benchmark/m0/ruleCards';

test('正式批准仅覆盖原批次，张工程师仅复核双审项',()=>{
 const rows=authorizedRules();
 assert.equal(rows.length,67);
 assert.equal(rows.filter(r=>r.votes.length===2).length,52);
 for(const r of rows){
  assert.equal(r.gate,'APPROVED');
  assert.equal(r.authorizationId,authorization.id);
  assert.deepEqual(r.votes.map(v=>v.reviewer),r.mode==='双审'?['李工程师','张工程师']:['李工程师']);
  assert.ok(r.votes.every(v=>v.scope===r.votes[0].scope&&v.hash===r.votes[0].hash&&v.decision==='accept'));
 }
});

test('M0-B 20261221 individual review is scoped, version-bound and not approval',()=>{
 const rows=reviewedRules();
 assert.equal(rows.length,67);
 assert.equal(rows.filter(r=>r.gate==='PENDING').length,52);
 assert.equal(rows.filter(r=>r.gate==='AWAITING_AUTHORIZATION').length,15);
 assert.equal(reviewBatch.date,'2026-12-21');
 for(const {id,vote} of rows){
  assert.equal(vote.reviewer,'李工程师');
  assert.equal(vote.decision,'accept');
  assert.equal(reviewStatus(id,vote.scope,[vote,vote]),'INVALID');
  assert.equal(reviewStatus(id,vote.scope,[{...vote,hash:'old'}]),'INVALID');
  assert.equal(reviewStatus(id,vote.scope+'变更',[vote]),'INVALID');
 }
});
import { checks, preview, sources, type Context } from '../../src/lib/m0b';

import { snapshots, intact, provenance, snapshotAt, gbEffects } from '../../src/lib/m0bSources';

test('Regulatory lock: exact bytes and sections; no implicit date ranges', () => {
  assert.equal(snapshots.length,8);
  for(const s of snapshots){
    assert.ok(intact(s), `${s.file}: npm run m0:sources -- --restore`);
    assert.equal(intact({...s,sha256:'0'.repeat(64)}),false);
    assert.equal(intact({...s,file:'missing-source'}),false);
  }
  for(const r of checks){
    const p=provenance(r.id);
    const key=r.profile==='FDA'?117:r.profile==='FSIS'?(['FS-04','FS-05'].includes(r.id)?416:417):r.profile;
    assert.ok(p.locator && p.interpretation && p.authority);
    assert.equal(snapshotAt(r.id,'2026-12-16')?.key,key);
    const x=context(r.id);
    const day='2026-12-16';
    const out=preview(r.id,{...x,asOf:day,edition:x.edition.replace(x.asOf,day)});
    assert.equal(out.state,'PASS');
    assert.equal(out.source.verified,true);
    if(typeof key==='number') for(const d of ['2026-09-03','2026-12-18']) {
      const absent=preview(r.id,{...x,asOf:d,edition:x.edition.replace(x.asOf,d)});
      assert.equal(absent.state,'UNKNOWN');
      assert.match(absent.reason,/RG-02/);
    }
  }
  assert.match(gbEffects['6.1.2'],/鼓励/);
  assert.match(gbEffects['6.1.3'],/资料性/);
  assert.match(gbEffects['8.4.2'],/鼓励.*宜.*应/);
});

test('FSIS 416.15: potential failure determination suffices without confirmed contamination',()=>{
  const x=context('FS-05');
  x.facts['已确认产品污染']=evidence(false);
  x.facts['恢复卫生条件']=evidence(false);
  assert.equal(preview('FS-05',x).state,'FAIL');
  delete x.facts['企业或FSIS判定SSOP可能未防止直接污染或掺假'];
  assert.equal(preview('FS-05',x).state,'UNKNOWN');
});

import { assessCoverage, prompts, type Expected, type Finding } from '../../src/lib/hazardCoverage';

import {checkEvidenceContract} from '../../benchmark/m0/ruleCards';
import {secondRows} from '../../benchmark/m0/baseline';
import {verifyBaseline} from '../../benchmark/m0/knowledgeApproval';
test('R1: changed second review, approver or decision invalidates the batch',()=>{
 assert.throws(()=>secondRows(authorization,'changed'));
 for(const change of [{second:'其他人'},{decision:'reject'},{approver:'其他人'}])assert.throws(()=>secondRows({...authorization,...change}));
 const status=verifyBaseline(false);
 assert.equal(status.sourceCheck,'PUBLIC_XML_ONLY');assert.equal(status.production,'NOT_RELEASED');assert.equal(status.enterpriseValidation,'DEFERRED');
});
test('R3: unsupported evidence cardinality blocks approval; global evidence cannot cover a missing point',()=>{
 for(const need of [[],['a','b'],[' ']])assert.throws(()=>checkEvidenceContract([{id:'HI-05',need}]));
 const {x,p,row}=fixture('HI-05');x.facts['可预见危害已考虑']=evidence();
 assert.equal(assessCoverage(x,evidence(),[p],[]).state,'UNKNOWN');
 assert.equal(assessCoverage(x,evidence(),[p],[row]).state,'PASS');
 assert.equal(assessCoverage(x,evidence(),[p],[row,{...row,disposition:'omitted'}]).state,'UNKNOWN');
});
function fixture(rule: Expected['rule']='HI-04') {
  const x=context(rule);
  const point={rule,scope:x.scope,route:'main',step:'cut-1',input:'blade-1',hazard:'metal',pathway:'wear'};
  const p:Expected={...point,relevant:evidence(),rationale:'现场流程和设备清单'};
  const row:Finding={...point,verified:true,anchor:'计划表3/行4',disposition:'considered',rationale:'说明具体异物来源'};
  return {x,p,row};
}

test('HI: each review family binds its source and requires an independent inventory',()=>{
  for(const rule of Object.keys(prompts) as Expected['rule'][]){
    const {x,p,row}=fixture(rule);
    const run=(records:Finding[])=>assessCoverage(x,evidence(),[p],records);
    assert.equal(run([]).state,'UNKNOWN');
    assert.equal(run([row]).state,'PASS');
    assert.equal(run([{...row,disposition:'omitted'}]).state,'FAIL');
    assert.equal(run([{...row,disposition:'excluded',rationale:'明确分析后有依据排除'}]).state,'PASS');
    assert.equal(run([{...row,disposition:'excluded',rationale:' '}]).state,'UNKNOWN');
    assert.equal(run([{...row,verified:false,disposition:'omitted'}]).state,'UNKNOWN');
    assert.equal(run([row,{...row,disposition:'omitted'}]).state,'UNKNOWN');
    assert.equal(assessCoverage(x,evidence(false),[p],[row]).state,'UNKNOWN');
    assert.equal(assessCoverage(x,evidence(),[],[]).state,'UNKNOWN');
    if(rule==='HI-01'||rule==='HI-02')assert.match(run([row]).rows[0].source.authority,/资料性/);
  }
});

test('HI: no cross-route, input, hazard, revision or mechanism substitution',()=>{
  const {x,p,row}=fixture();
  for(const k of ['route','step','input','hazard','scope','pathway']){
    assert.equal(assessCoverage(x,evidence(),[p],[{...row,[k]:'other'}]).state,'UNKNOWN');
  }
  const rework={...p,route:'rework'};
  const other={...p,step:'cut-2'};
  const out=assessCoverage(x,evidence(),[p,rework,other],[row,{...row,route:'rework',disposition:'omitted',rationale:'核全附件后确认未考虑'}]);
  assert.deepEqual(out.counts,{pass:1,fail:1,unknown:1,excluded:0});
  assert.equal(out.state,'FAIL');
  assert.equal(out.rows[1].expected.route,'rework');
  assert.equal(out.rows[2].state,'UNKNOWN');
});

test('HI: local exclusions cannot bypass version, applicability or incomplete evidence',()=>{
  const {x,p,row}=fixture('HI-08');
  const skip={...p,relevant:evidence(false)};
  assert.equal(assessCoverage(x,evidence(),[skip],[]).state,'NOT_APPLICABLE');
  assert.equal(assessCoverage({...x,edition:'wrong'},evidence(),[skip],[]).state,'UNKNOWN');
  assert.equal(assessCoverage({...x,complete:false},evidence(),[p],[{...row,disposition:'omitted'}]).state,'UNKNOWN');
  assert.equal(assessCoverage({...x,facts:{}},evidence(),[skip],[]).state,'UNKNOWN');
  assert.equal(assessCoverage(x,evidence(),[p,p],[row]).state,'UNKNOWN');
  assert.equal(prompts['HI-08'].length,10);
});

const evidence = (value = true) => ({ value, verified: true, anchor: 'fixture:1' });
function context(id: string): Context {
  const r = checks.find(c => c.id === id)!;
  const asOf = '2026-09-02';
  const title = sources[r.profile].title;
  return {
    scope: 'site-A/product-B/rev-C', asOf, profile: r.profile,
    edition: ['FDA', 'FSIS'].includes(r.profile) ? `${title} @ ${asOf}` : title,
    versionEvidence: evidence(), applicable: evidence(), complete: true,
    facts: Object.fromEntries([
      ...Object.entries(r.when).map(([k,v]) => [k,evidence(v)]),
      ...r.need.map(k => [k,evidence()]),
    ]),
  };
}

test('M0-B: V2.1 baseline and distinct cards', () => {
  assert.equal(designHash, '685685360032fd37913f15ed89ce9c91edfc83767226397ef81c2ff64f1da443');
  assert.equal(cards.length, 39);
  assert.equal(checks.length, 28);
  assert.equal(new Set(packet.map(p => p.card.id)).size, 67);
  assert.equal(new Set(packet.map(p => p.hash)).size, 67);
  for (const {card,hash} of packet) {
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.ok(card.hit && card.exception && card.basis);
    if ('need' in card) assert.ok(card.need.length && card.clause && card.mode === '双审');
    else assert.ok(card.action && card.condition && card.evidence);
  }
});

for (const r of checks) test(`M0-B ${r.id}: evidence and scope boundaries`, () => {
  const x = context(r.id);
  const run = (patch: Partial<Context> = {}) => preview(r.id, {...x, ...patch});
  assert.equal(run().state, 'PASS');
  assert.equal(run().previewOnly, true);
  assert.equal(run({edition:'wrong'}).state, 'UNKNOWN');
  assert.equal(run({versionEvidence:undefined}).state, 'UNKNOWN');
  assert.equal(run({applicable:evidence(false)}).state, 'NOT_APPLICABLE');
  assert.equal(run({applicable:{...evidence(false),verified:false}}).state, 'UNKNOWN');
  for (const [k,v] of Object.entries(r.when)) {
    assert.equal(run({facts:{...x.facts,[k]:undefined}}).state,'UNKNOWN');
    assert.equal(run({facts:{...x.facts,[k]:evidence(!v)}}).state,'NOT_APPLICABLE');
  }
  for (const k of r.need) {
    const facts = {...x.facts,[k]:evidence(false)};
    assert.equal(run({facts}).state,'FAIL');
    assert.deepEqual(run({facts}).fields,[k]);
    assert.equal(run({facts,complete:false}).state,'UNKNOWN');
    for (const e of [undefined,{...evidence(false),anchor:' '},{...evidence(),verified:false}]) {
      assert.equal(run({facts:{...facts,[k]:e}}).state,'UNKNOWN');
    }
  }
});

test('GB: effective date and no cross-profile conclusions', () => {
  const x = context('GB-01');
  for (const asOf of ['2026-09-01','2027-02-29','2026-9-2'])
    assert.equal(preview('GB-01',{...x,asOf}).state,'UNKNOWN');
  assert.equal(preview('GB-01',{...x,profile:'FDA'}).state,'UNKNOWN');
  assert.equal(preview('GB-01',{...x,facts:{'实施危害分析':evidence(),'明确关键控制点判定':evidence(),'建立对应控制措施':evidence(),'取得HACCP认证':evidence(false)}}).state,'PASS');
});

test('GB: avoidable sharing and unavoidable sharing require different checks', () => {
  const x = context('GB-04');
  x.facts['共线难以避免'] = evidence(false);
  assert.equal(preview('GB-06',x).state,'FAIL');
  assert.equal(preview('GB-04',x).state,'NOT_APPLICABLE');
  x.facts['共线难以避免'] = evidence();
  x.facts['共线清洁措施'] = evidence(false);
  assert.equal(preview('GB-06',x).state,'PASS');
  assert.equal(preview('GB-04',x).state,'FAIL');
});

test('FDA: exclusion is local to the environmental pathogen branch', () => {
  const x = context('PC-03');
  x.facts = {'即食':evidence(),'包装前环境暴露':evidence(),'环境病原体评价':evidence(false)};
  assert.equal(preview('PC-03',x).state,'UNKNOWN');
  x.facts['包装后处理或其他措施显著降低该病原风险'] = evidence(false);
  assert.equal(preview('PC-03',x).state,'FAIL');
  x.facts['包装后处理或其他措施显著降低该病原风险'] = evidence();
  assert.equal(preview('PC-03',x).state,'NOT_APPLICABLE');
  x.facts['书面危害分析'] = evidence(false);
  assert.equal(preview('PC-01',x).state,'FAIL');
});

test('FSIS: restoring sanitation alone does not resolve product disposition', () => {
  const x = context('FS-05');
  x.facts['妥善处置可能污染产品'] = evidence(false);
  delete x.facts['预防再发'];
  const out = preview('FS-05',x);
  assert.equal(out.state,'FAIL');
  assert.deepEqual(out.fields,['妥善处置可能污染产品']);
  assert.deepEqual('pending' in out && out.pending,['预防再发']);
});

test('Codex: non-CCP step with downstream coverage is not a control gap', () => {
  const x = context('CX-02');
  x.facts = {'CCP':evidence(false),'显著危害':evidence(),'控制组合覆盖所有适用路径':evidence()};
  assert.equal(preview('CX-02',x).state,'PASS');
  assert.equal(preview('CX-03',x).state,'NOT_APPLICABLE');
});

test('Review ballots bind scope and digest; agreement never authorizes release', () => {
  const scope = 'site-A/rev-1';
  const hash = packet.find(p => p.card.id === 'CT-01')!.hash;
  const a: Review = {scope,hash,reviewer:'A',reason:'fixture',decision:'accept'};
  const b = {...a,reviewer:'B'};
  const c = {...a,reviewer:'C'};
  const no: Review = {...b,decision:'reject'};
  const status = (...votes:Review[]) => reviewStatus('CT-01',scope,votes);
  assert.equal(status(a),'PENDING');
  assert.equal(status(a,b),'AWAITING_AUTHORIZATION');
  assert.equal(status(a,no),'ARBITRATION');
  assert.equal(status(a,no,c),'AWAITING_AUTHORIZATION');
  assert.equal(status(a,no,{...c,decision:'reject'}),'REJECTED');
  assert.equal(status(a,b,c),'INVALID');
  assert.equal(status(a,no,a),'INVALID');
  for (const patch of [{hash:'old'},{scope:'wrong'},{reason:' '},{reviewer:' ａ '}])
    assert.equal(status(a,{...b,...patch}),'INVALID');
  const auto = packet.find(p => p.card.id === 'IM-01')!;
  assert.equal(reviewStatus('IM-01',scope,[{...a,hash:auto.hash}]),'AWAITING_AUTHORIZATION');
});
