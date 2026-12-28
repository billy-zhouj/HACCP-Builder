import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {importAdvice} from '../src/modules/imports/importAdvice';
import {parseEnterpriseFile} from '../src/lib/enterpriseParse';
const check=(anchors:{at:string;raw:string;heading:string}[],issues:string[]=[])=>importAdvice({anchors,issues,sourceFile:{template:false}});
for(const [heading,bad,good] of [
 ['监控方法','认真核查','核对物料编号与领料单'],['监控频次','不定期巡查','每次交接班'],['纠偏措施','立即妥善处置','冻结本批并按 QP-11 评估处置'],['验证活动','按时复查','每周由组长抽查领料记录'],['关键限值','应符合相关要求','按 QP-99 第3条判定'],['行动准则','状态良好','无破损且封签编号一致']]){
 for(const [raw,expected] of [[bad,1],[good,0]] as const)test(heading+raw,()=>{
 const r=check([{at:'T2R3C1',heading,raw}]);assert.equal(r.reviewed,1);assert.equal(r.findings.filter(f=>f.kind==='建议修订').length,expected);
 });
}
async function sheets(product:string,code:string,duplicate=false){
 const book=new ExcelJS.Workbook();for(const [i,name] of ['危害分析','控制计划'].entries()){
 const s=book.addWorksheet(name);s.addRow(['产品名称','工序名称','危害名称',i?'控制点编号':'CCP编号']);s.addRow([i?product:'甲','封装','异物',i?code:'CCP 02']);if(!i&&duplicate)s.addRow(['甲','封装','异物','CCP-4']);}
 const r=await parseEnterpriseFile('核验.xlsx',new Uint8Array(await book.xlsx.writeBuffer()));return importAdvice({...r,sourceFile:r});
}
test('双表同产品同工序同危害才比对，编号格式归一',async()=>{
 const r=await sheets('甲','CCP-3');assert.ok(r.findings.some(f=>f.at==='S2!D2'&&f.message.includes('S1!D2')&&f.kind==='建议修订'));
 for(const z of [await sheets('乙','CCP-3'),await sheets('甲','CCP-2'),await sheets('甲','CCP-3',true)])assert.ok(!z.findings.some(f=>f.kind==='建议修订'));
});
test('同页拆行可追溯，绝不跨页拼接',()=>{
 const cells=[{at:'P8L3',heading:'',raw:'监 控 频 次：'},{at:'P8L4',heading:'',raw:'偶尔'}];assert.equal(check(cells).findings[0]?.at,'P8L4');assert.equal(check([cells[0],{...cells[1],at:'P9L1'}]).findings.length,0);
});
test('同名数据不是表头，明确观察对象时不机械否定观察法',()=>{
 const r=check([{at:'T2R4C1',heading:'验证',raw:'验证'},{at:'T2R4C2',heading:'监控对象',raw:'外箱封签完整性'},{at:'T2R4C3',heading:'监控方法',raw:'观察'}]);
 assert.equal(r.reviewed,2);assert.deepEqual(r.findings.map(f=>f.at),['T2R4C1']);
 assert.equal(r.summary.reduce((n,v)=>n+v.count,0),3);
});
test('未识别或已引用的依据不推定为缺项',()=>{
 const cells=[{at:'T3R4C1',heading:'显著危害',raw:'重金属、农药残留'},{at:'T3R4C2',heading:'关键限值',raw:'铅等指标详见附件三'}];
 assert.equal(check(cells).findings.length,0);
 const r=check([cells[0],{...cells[1],raw:'铅、汞限值见 **'}]);assert.equal(r.held,1);assert.equal(r.findings.length,0);
});
test('不把标题算检查，不将待核行带入关联',()=>{
 const r=check([{at:'S1!B1',heading:'监控方法',raw:'监控方法'},{at:'T2R2C1',heading:'完整工艺流程',raw:'入库→挑选→出库'},{at:'T2R2C2',heading:'危害分析覆盖工序',raw:'入库、出库'}],['T2R2 列位待核']);assert.equal(r.reviewed,0);assert.equal(r.held,2);assert.equal(r.findings.length,0);
});
