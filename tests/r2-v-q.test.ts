import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import JSZip from 'jszip';
import {parseEnterpriseFile} from '../src/lib/enterpriseParse';
import {importAdvice} from '../src/modules/imports/importAdvice';
async function sample(id:string){
 const dir=`benchmark/samples/${id}/`,name=readdirSync(dir).find(n=>/\.(docx|pdf)$/i.test(n))!;
 return parseEnterpriseFile(name,readFileSync(dir+name));
}
for(const [id,at,value] of [['FSA01','T2R1C2','Frequency'],['FSIS02','P13L8','Frequency Each fish']])test(id+' 对照原文不套用中文列模型',async()=>{
 const s=await sample(id);assert.ok(s.anchors.find(a=>a.at===at)?.raw.includes(value));
 assert.ok(!s.anchors.some(a=>a.heading.startsWith('坐标复原')));
});
test('多行监控内容可回查，不覆盖物理行',async()=>{
 const s=await sample('CN01');const h=s.anchors.filter(a=>a.heading.startsWith('坐标复原'));
 assert.equal(s.anchors.length,1404);assert.equal(h.length,6);
 for(const v of ['核对','每年一次','称量','每锅次','使用红外测温枪进行验证','每3小时/次'])assert.ok(h.some(a=>a.heading.endsWith('：'+v)),v);
 assert.ok(s.anchors.find(a=>a.at==='P41L14')?.raw.includes('烘烤'));
 assert.ok(importAdvice({...s,sourceFile:s}).reviewed>=6);
});
test('纵横合并、重复表头与监测别称',async()=>{
 const z=new JSZip();z.file('[Content_Types].xml','<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 const c=(s:string,p='')=>`<w:tc><w:tcPr>${p}</w:tcPr><w:p><w:r><w:t>${s}</w:t></w:r></w:p></w:tc>`;
 const row=(...cells:string[])=>`<w:tr>${cells.join('')}</w:tr>`;
 const head=row(c('工序','<w:vMerge w:val="restart"/>'),c('监测','<w:gridSpan w:val="2"/>'))+row(c('','<w:vMerge/>'),c('方式'),c('周期'));
 const body=head+row(c('称量'),c('核对秤示值'),c('每批'))+head+row(c('分装'),c('监控'),c('偶尔'));
 z.file('word/document.xml',`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>${body}</w:tbl></w:body></w:document>`);
 const s=await parseEnterpriseFile('分装.docx',await z.generateAsync({type:'uint8array'}));
 assert.equal(s.anchors.find(a=>a.raw.trim()==='每批')?.field,'monitor.frequency',JSON.stringify([s.issues,s.anchors.slice(4,8)]));
 assert.equal(s.anchors.find(a=>a.at==='T1R6C2')?.field,'monitor.method');
 assert.ok(importAdvice({...s,sourceFile:s}).findings.some(f=>f.at==='T1R6C3'&&f.kind==='建议修订'));
});
