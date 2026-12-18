import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {archive} from './m0bSources';
import type {Point,Expected} from './hazardCoverage';
import type {Evidence} from './m0b';

export const codex75 = {
  file:'guide-COD.pdf', url:'https://www.fao.org/input/download/standards/13921/CXP_075e_2015.pdf',
  sha256:'762e7ab7f55d10b4660263098d5eba751db310ee6bb4e33b9fb0995db221d33b',
  title:'CAC/RCP 75-2015 低水分食品卫生操作规范，2015初版（历史参考）', locator:'p.2 Introduction、§2.1'
};
// The digest covers the supplied compilation, NOT the individual chapter URLs.
export const fdaFull={
  file:'guide-FDA-202401.pdf',sha256:'4d196e126b61e947b64517fdcd22590727e3a67faca87ecd4f64308cc4701f0e',
  origin:'用户提供的 FDA PCHF 2024-01 合订草案，非强制，未经官网文件比对',
  originalName:'Draft-Guidance-for-Industry-Hazard-Analysis-and-Risk-Based-Preventive-Controls-for-Human-Food-Full-Guidance-01292024.pdf'
};
export const fdaIntact=(dir=archive)=>guideIntact(fdaFull,dir);
export function guideIntact(source:{file:string;sha256:string},dir=archive){
  try{return createHash('sha256').update(readFileSync(join(dir,source.file))).digest('hex')===source.sha256;}
  catch{return false;}
}
const chapter={...fdaFull,title:'FDA PCHF Ch.3 Potential Hazards（2024-01 合订草案）',url:'https://www.fda.gov/media/99558/download'};
export const references={
  A1:{...fdaFull,title:'FDA PCHF Appendix 1 2024-01 草案',url:'https://www.fda.gov/media/99581/download',locator:'A1.6.2.6 p.23 (PDF 494)'},
  C3:{...chapter,locator:'§3.4.1.5 Table 3-7 p.25 (PDF 123)'},
  METAL:{...chapter,locator:'§3.5 Metal p.33 (PDF 131)'},
  FS:{title:'FSIS Meat and Poultry Hazards and Controls Guide 2018-03',
    originalName:'FSIS. Meat and Poultry Hazards and Controls Guide.pdf',file:'guide-FSIS-201803.pdf',
    sha256:'5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39',
    origin:'用户提供，检查人员核查参考，不作为企业法规义务，未与官网逐字节比对',
    url:'https://www.fsis.usda.gov/sites/default/files/import/Meat_and_Poultry_Hazards_Controls_Guide_10042005.pdf',
    locator:'Processing → Receiving raw meat/poultry materials → Potential Hazards p.32 (PDF 34)'},
  CX:{title:'CXC 75-2015 低水分食品卫生操作规范（2016修订、2018修正）',
    originalName:'CXC_075e.pdf',file:'guide-CXC75-2018.pdf',
    sha256:'fad300b36322a4e684b82cbb781eb2e66d778abe65edf799e36ef7ece60bbe48',
    origin:'用户提供，国际方法参考，未与官网逐字节比对',
    url:'https://www.fao.org/fao-who-codexalimentarius/sh-proxy/pt/?lnk=1&url=https%253A%252F%252Fworkspace.fao.org%252Fsites%252Fcodex%252FStandards%252FCXC%2B75-2015%252FCXC_075e.pdf',
    locator:'Introduction、§2.1、§2.2 (PDF 2–3)'}
};
export const localGuides=[fdaFull,references.CX,references.FS] as const;
export const codexIntact=(dir=archive)=>guideIntact(codex75,dir);
type Ref=keyof typeof references;
type Entry={id:string;category:'生物'|'化学'|'物理';hazard:string;pathway:string;when:Record<string,boolean>;refs:Ref[];reason:string};
const entries:Entry[]=[];
function toxin(code:string,hazard:string,inputs:string[],both=true){
  inputs.forEach((name,i)=>entries.push({id:`${code}-${i+1}`,category:'化学',hazard,pathway:'原料带入真菌毒素',
    when:{原料接收:true,[`原料:${name}`]:true},refs:both?['A1','C3']:['A1'],reason:`${name}与${hazard}有关联，核对产地、收获和储存资料。`}));
}
toxin('AF','黄曲霉毒素',['花生','干玉米','树坚果']);
toxin('AFS','黄曲霉毒素',['食用甜瓜籽','食用南瓜籽','食用葵花籽'],false);
toxin('OT','赭曲霉毒素',['咖啡','葡萄干','谷物籽粒']);
toxin('OTX','赭曲霉毒素',['可可','无花果干'],false);
toxin('FUM','伏马毒素',['干玉米']);
toxin('DON','脱氧雪腐镰刀菌烯醇',['小麦','大麦']);
toxin('PAT','展青霉素',['苹果']);
function meat(code:string,name:string,hazards:string[]){
  hazards.forEach((hazard,i)=>entries.push({id:`${code}-${i+1}`,category:'生物',hazard,pathway:'生肉禽原料带入',
    when:{原料接收:true,[`原料:${name}`]:true},refs:['FS'],reason:`接收${name}时核对上游来源与供应商证据。`+(code==='PORK'&&i>0?'特别关注野生或非圈养来源，不据饲养方式直接排除。':'')}));
}
meat('BEEF','生牛肉含犊牛肉',['沙门氏菌','产志贺毒素大肠埃希氏菌']);
meat('BIRD','生禽肉',['沙门氏菌','弯曲菌']);
meat('PORK','生猪肉',['沙门氏菌','旋毛虫（Trichinella spiralis）','刚地弓形虫']);
meat('SHEEP','生绵羊肉或山羊肉',['沙门氏菌']);
entries.push({id:'PHY-1',category:'物理',hazard:'金属碎片',pathway:'加工设备金属接触',when:{加工步骤:true,存在金属对金属接触:true},refs:['METAL'],reason:'核对切割、混合等设备部件磨损或脱落路径。'});
// Deliberately narrower than the code. False excludes this pathway only.
const dry={人食用低水分食品:true,已核对CXC75修正2018第2点1节范围:true};
for(const [id,pathway,conditions] of [
  ['LM-1','处理后环境再污染',{已过病原降低步骤:true,产品暴露于加工环境:true}],
  ['LM-2','处理后添加配料带入',{已过病原降低步骤:true,本步添加配料:true}],
  ['LM-3','未经降低处理的原料带入',{原料接收:true,路线含病原降低步骤:false}]
] as const) entries.push({id,category:'生物',hazard:'沙门氏菌',pathway,when:{...dry,...conditions},refs:['CX'],reason:`核对${pathway}，不能以低水分为由直接排除。`});
import {bindHazard} from './hazardTerms';
import {bindPathway} from './hazardPathways';
export const catalog=()=> (JSON.parse(JSON.stringify(entries)) as Entry[]).map(e=>({...e,...bindHazard(e.hazard,e.category),...bindPathway(e.pathway)}));
const rules=['HI-02','HI-04','HI-05','HI-08'] as const;
type Site=Pick<Point,'scope'|'route'|'step'|'input'>;
export type Case=Site & {rule:typeof rules[number];facts:Record<string,Evidence[]>};
const text=(x:unknown)=>typeof x==='string'&&!!x.trim();
import {materials} from './foodMaterials';
// Only explicit coded evidence, never a name suggestion, can enter evaluation.
const materialKeys=new Map(materials.map(m=>[`原料:${m.name}`,`material:${m.id}`]));
function materialFactKeys(key:string){
  const code=materialKeys.get(key);
  return code?[key,code]:[key];
}
function condition(x:Case,key:string,required:boolean){
  const evidence=materialFactKeys(key).flatMap(k=>Object.prototype.hasOwnProperty.call(x.facts,k)?x.facts[k]:[]);
  const values=new Set(evidence.filter(v=>v?.verified===true&&text(v.anchor)&&typeof v.value==='boolean').map(v=>v.value));
  const status=values.size>1?'CONFLICT':!values.size?'MISSING':values.has(required)?'YES':'NO';
  return {key,required,status,evidence};
}
export function suggest(x:Case){
  const {scope,route,step,input,rule}=x;
  if(!rules.includes(rule)||![scope,route,step,input].every(text))throw Error('核查维度或实例不完整');
  const pinned=new Set(localGuides.filter(s=>guideIntact(s)).map(s=>JSON.stringify([s.file,s.sha256])));
  const rows=entries.map(entry=>{
    const conditions=Object.entries(entry.when).map(([k,v])=>condition(x,k,v));
    const sources=entry.refs.map(ref=>{
      const source=references[ref];
      const proof=!pinned.has(JSON.stringify([source.file,source.sha256]))?'MISSING_OR_CHANGED':
        ref==='CX'?'PINNED_CODE':ref==='FS'?'PINNED_GUIDE':'PINNED_DRAFT';
      return {...source,ref,proof};
    });
    const has=(s:string)=>conditions.some(c=>c.status===s);
    const status=has('CONFLICT')?'CONFLICT':has('NO')?'OUT_OF_SCOPE':has('MISSING')?'NEED_FACTS':sources.length>0&&sources.every(s=>['PINNED_CODE','PINNED_GUIDE','PINNED_DRAFT'].includes(s.proof))?'REVIEW':'NEED_SOURCE';
    const point:Point={scope,route,step,input,rule,hazard:entry.hazard,pathway:entry.pathway};
    const row={version:'HK-3',...bindPathway(entry.pathway),...bindHazard(entry.hazard,entry.category),id:entry.id,category:entry.category,point,reason:entry.reason,conditions,sources,status};
    return {...row,digest:createHash('sha256').update(JSON.stringify(row)).digest('hex')};
  });
  return {rows,previewOnly:true,limit:'仅提示候选；不证明存在、遗漏、显著性、控制有效性或法规符合性。清单完整性须另审。'};
}
export type Decision={digest:string;reviewer:string;rationale:string;relevant:Evidence;historicalFit:string};
// Recompute rather than trusting an edited prompt. No inventory or Finding is synthesized.
export function reviewedExpected(x:Case,d:Decision):Expected & {review:Decision;knowledgeId:string;previewOnly:true}{
  const row=suggest(x).rows.find(r=>r.digest===d.digest);
  if(row?.status!=='REVIEW'||![d.reviewer,d.rationale,d.historicalFit,d.relevant?.anchor].every(text)||d.relevant?.verified!==true||typeof d.relevant.value!=='boolean')throw Error('依据、适用性或复核记录未核实');
  return {...row.point,relevant:{...d.relevant},rationale:d.rationale,review:{...d,relevant:{...d.relevant}},knowledgeId:row.id,previewOnly:true};
}
