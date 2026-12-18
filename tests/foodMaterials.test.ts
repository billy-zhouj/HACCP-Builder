import test from 'node:test';
import {reviewProcess,processFor} from '../src/lib/materialProcess';
test('全部218行均关联真实编码；根茎全粉与淀粉隔离',()=>{
 for(const row of foodScopes.values())assert.ok(row.examples.length&&row.examples.every(id=>materials.some(m=>m.id===id)));
 assert.ok(foodScopes.get('560-3')?.examples.includes('grain.potatoFlour'));
 assert.ok(!foodScopes.get('560-3')?.examples.includes('grain.potatoStarch'));
 assert.ok(!foodScopes.get('560-4')?.examples.includes('grain.potatoFlour'));
});
test('加工条件与储存、名称分离，保留未知事实和冲突',()=>{
 assert.deepEqual(lookup('冻虾仁').process.codes,[]);
 assert.equal(lookup('花生',{process:['生制','水煮']}).status,'CONFLICT');
 assert.equal(reviewProcess(processFor('K1b'),['水煮']).status,'MANUAL');
 assert.equal(reviewProcess(processFor('K1b'),['生制']).status,'PROCESS_MISMATCH');
 assert.equal(reviewProcess(processFor('A2b'),['完全烘烤']).status,'NEED_FACTS');
 assert.equal(reviewProcess(processFor('A2b'),['完全烘烤','烤后加馅']).status,'MANUAL');
 assert.equal(reviewProcess(processFor('563-1'),['冷榨']).status,'NEED_FACTS');
 assert.equal(reviewProcess(processFor('563-1'),['非高度精炼']).status,'PROCESS_MISMATCH');
 assert.deepEqual(reviewProcess([],['特殊处理']).unknown,['特殊处理']);
});
import {foodScopes,reviewStorage} from '../src/lib/fdaMaterials';
test('储存状态不能单独确认适用，常温脚注仅在常温提示',()=>{
  const item={storage:['常温','冷藏'] as ('常温'|'冷藏')[],ambientNotes:[{n:'3',text:'scope'}]};
  assert.equal(reviewStorage(item),'NEED_FACTS');
  assert.equal(reviewStorage(item,'常温'),'CHECK_FOOTNOTE');
  assert.equal(reviewStorage(item,'冷藏'),'MANUAL');
  assert.equal(reviewStorage(item,'冷冻'),'STORAGE_MISMATCH');
});
test('FDA逐行范围唯一，食盐不归香草，豆类不归谷物',()=>{
  assert.equal(foodScopes.size,218);
  assert.deepEqual(foodScopes.get('O4')?.examples,['seasoning.salt']);
  assert.deepEqual(foodScopes.get('J6a')?.families,['pulse']);
  assert.notEqual(foodScopes.get('A2a')?.check,foodScopes.get('A2b')?.check);
});
test('FDA化学表同号记录不合并，不将葵花籽示例泛化至南瓜籽',()=>{
  assert.ok(foodScopes.get('562-4')?.examples.includes('nut.pumpkin'));
  assert.deepEqual(foodScopes.get('562-5')?.examples,['nut.sunflower']);
  assert.notEqual(foodScopes.get('560-3')?.check,foodScopes.get('560-4')?.check);
});
import assert from 'node:assert/strict';
import {classifyMaterial as lookup,materials} from '../src/lib/foodMaterials';
import {catalog,suggest} from '../src/lib/hazardKnowledge';

test('编码唯一，标准名称可逆，所有已有原料条件可达',()=>{
  assert.equal(new Set(materials.map(m=>m.id)).size,materials.length);
  for(const m of materials)assert.deepEqual(lookup(m.name).candidates,[m]);
  for(const e of catalog())for(const k of Object.keys(e.when))if(k.startsWith('原料:'))assert.equal(lookup(k.slice(3)).status,'REVIEW');
});
test('名称只产生候选，不对子串和派生物自动继承',()=>{
  assert.equal(lookup(' ＰＥＡＮＵＴ ').candidates[0].id,'nut.peanut');
  assert.equal(lookup('花生油').candidates[0].id,'oil.peanut');
  assert.equal(lookup('花生风味饮料').status,'UNKNOWN');
  assert.equal(lookup('瓜子').status,'AMBIGUOUS');
  assert.equal(lookup('冻虾仁',{storage:'冷藏'}).status,'CONFLICT');
  assert.equal(lookup('冷冻牛肉').candidates[0].id,'meat.beef');
});
test('新旧物料证据合并但不掩盖冲突，名称不作证据',()=>{
  const yes={anchor:'P2',verified:true,value:true};
  const row=(facts:Record<string,typeof yes[]>)=>suggest({rule:'HI-02',scope:'A',step:'B',route:'C',input:'花生',facts:{原料接收:[yes],...facts}}).rows.find(r=>r.id==='AF-1')!;
  assert.equal(row({}).status,'NEED_FACTS');
  assert.equal(row({'material:nut.peanut':[{...yes,verified:false}]}).status,'NEED_FACTS');
  assert.equal(row({'material:nut.peanut':[yes]}).conditions[1].status,'YES');
  assert.equal(row({'material:nut.peanut':[yes],'原料:花生':[{...yes,value:false}]}).status,'CONFLICT');
});
