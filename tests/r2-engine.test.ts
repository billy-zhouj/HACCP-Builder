import {test} from 'node:test';
import assert from 'node:assert/strict';
import {screenProduct,reviewEvidence} from '../src/modules/professional/professionalEngine';
import type {Context} from '../src/lib/m0b';
const product={id:'p',foodCategory:null,foodSubcategory:null,ingredients:[{id:'i',name:'花生',isAllergen:true}],processSteps:[{id:'s',name:'原料验收',hazards:[]}]};
const report=screenProduct(product);
const first=report.steps[0];
test('R2 物料候选附原料依据，不默认采纳或认定适用',()=>{
  const c=first.candidates.find(c=>c.description.startsWith('黄曲霉毒素'))!;
  assert.match(c.basis[0],/AF-1.*花生.*原件未核.*草案/);
  assert.equal(report.applicability.state,'UNKNOWN');
  assert.equal(product.processSteps[0].hazards.length,0);
  assert.equal(report.profiles.length,4);
  assert.equal(report.missing.length,3);
});
test('R2 产品间隔离，苹果不继承花生专项候选',()=>{
  const other=screenProduct({...product,id:'p2',ingredients:[{id:'j',name:'苹果',isAllergen:false}]}).steps[0];
  assert.ok(other.candidates.some(c=>c.description.includes('展青霉素')));
  assert.ok(!other.candidates.some(c=>c.basis.join().includes('AF-1')));
});
test('R2 不按子串误配工序或继承原料',()=>{
  for(const name of ['包材验收','不包装','包装后冷藏','constructor']) {
    const s=screenProduct({...product,processSteps:[{id:'x',name,hazards:[]}]}).steps[0];
    assert.equal(s.candidates.length,0); assert.ok(s.questions.length);
  }
});
test('R2 过敏原漏标和交叉接触分别提示',()=>{
  const s=screenProduct({...product,processSteps:[{id:'x',name:'包装',hazards:[]}]}).steps[0];
  assert.match(s.questions.join(),/交叉接触.*漏标/);
  assert.ok(!s.candidates.some(c=>c.basis.join().includes('AF-1')));
});
const h={...first.candidates[0],id:'h',ccpStatus:'NOT_EVALUATED',ccpQ1CanBeControlledByPrp:null,ccpQ2HasSpecificControlMeasures:null,ccpQ3WillLaterStepPreventOrEliminate:null,ccpQ4CanStepPreventOrEliminate:null};
function check(managementMode:string){return screenProduct({...product,processSteps:[{...product.processSteps[0],hazards:[{...h,managementMode}]}]}).steps[0];}
test('R2 PRP 不推定有效，重复候选标记已列入',()=>{
  const s=check('PRP'); assert.ok(s.candidates[0].existing); assert.match(s.reviews[0].messages.join(),/执行记录和效果验证/);
});
test('R2 CCP 与 OPRP 判据分开',()=>{
  assert.match(check('CCP').reviews[0].messages.join(),/关键限值/);
  assert.match(check('OPRP').reviews[0].messages.join(),/行动准则/);
  assert.doesNotMatch(check('OPRP').reviews[0].messages.join(),/关键限值/);
});
const ctx:Context={scope:'p',profile:'GB',edition:'',asOf:'',complete:false,applicable:{value:true,verified:false,anchor:''},facts:{}};
const point={scope:'p',route:'r',step:'s',input:'i',rule:'HI-02' as const,facts:{}};
test('R2 无版本和适用证据不作符合性结论',()=>{
  const result=reviewEvidence(ctx,point);assert.equal(result.regulation.state,'UNKNOWN');assert.equal(result.controls,null);
  assert.ok(result.knowledge.rows.every(r=>r.status==='NEED_FACTS'));
});
test('R2 拒绝跨范围及错用法规',()=>{
  assert.throws(()=>reviewEvidence(ctx,{...point,scope:'p2'}),/范围/);
  assert.throws(()=>reviewEvidence(ctx,{...point,rule:'HI-08'}),/依据/);
});
