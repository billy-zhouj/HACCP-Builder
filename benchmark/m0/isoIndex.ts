import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {archive} from '../../src/lib/m0bSources';
import {guideIntact} from '../../src/lib/hazardKnowledge';
import {isoCommon,isoManufacturing} from '../../src/lib/isoPathways';
const dir=join(archive,'extract-ISO');
const figure={pdf:6,id:'Figure 1',sectors:{1:['BIII','C','K'],2:['E'],4:['I'],5:['G'],6:['D'],7:['FI']},commonOnly:['FII','H','J'],primaryProductionNote:['A','B'],previewOnly:true};
function build(part:1|100){
 const source=part===1?isoManufacturing:isoCommon;
 if(!guideIntact(source))throw Error(source.title);
 const raw=readFileSync(join(dir,part+'.md'),'utf8');
 const digest=createHash('sha256').update(raw).digest('hex');
 if(digest!==(part===1?'4446672b0dd8ca97bffb7e73cb0e31555820fd9d100f0b23177f78f06dc19ef6':'61fdc03dd4d54e27871686aee4cab1c9c0edfa44f5fc8189754cfe09508e2698'))throw Error('重新核对提取版本 '+part);
 const start=part===1?6:7,last=part===1?14:28;
 let pdf=0,clause='',lead='',note=false;
 const sections=new Map<string,number>();
 const rows:{id:string;pdf:number;line:number;clause:string;text:string;kind:string;heading:boolean;item:string;lead:string;modals:string[]}[]=[];
 const pages:number[]=[];
 function add(text:string,line:number){
  const match=/^((?:\d+|[AB](?=\.))(?:\.\d+)*)\s+/.exec(text);
  const key=match?.[1]||/^### Annex ([AB])$/.exec(text)?.[1]||(text==='## Bibliography'?'REF':'');
  if(key){if(sections.has(key))throw Error('duplicate '+key);sections.set(key,pdf);clause=key;lead='';note=false;}
  if(!clause)return;
  const id=`${part}:${clause}:${rows.length+1}`;
  const item=/^(?:[a-z]\)|—)/.exec(text)?.[0]||'';
  if(!item){note=/^NOTE\b/i.test(text);lead='';}
  // A note interrupts 5.1 b) and c); the list resumes after the note.
  if(part===100&&clause==='5.1'&&item==='c)'){
   note=false;lead=rows.find(r=>r.clause===clause&&r.kind==='SHALL')!.id;
  }
  const modals=text.match(/\b(?:shall(?: not)?|should(?: not)?|may|can)\b/gi)||[];
  const kind=/^[AB]/.test(clause)?'INFORMATIVE':clause==='REF'?'BIBLIOGRAPHY':note?'NOTE':/^3(?:\.|$)/.test(clause)?'TERM':/^The requirements in ISO 22002-100/.test(text)?'REFERENCE':/\bshall\b/i.test(text)?'SHALL':/\bshould\b/i.test(text)?'SHOULD':item?'ITEM':key?'HEADING':'TEXT';
  rows.push({id,pdf,line,clause,text,kind,heading:!!key,item,lead:item?lead:'',modals});
  if(!item&&(text.endsWith(':')||key==='7.2.2'))lead=id;
  if(part===100&&line===647)lead=rows.find(r=>r.line===645)!.id;
 }
 raw.split(/\r?\n/).forEach((s,i)=>{
  const marker=/^<!-- Page (\d+) -->/.exec(s);
  if(marker){pdf=Number(marker[1]);pages.push(pdf);return;}
  if(pdf<start||!s.trim()||/^\d+$/.test(s.trim()))return;
  if(s.includes('\u200b')&&clause==='2'){add('3 Terms and definitions',i+1);add('原页核对：术语同时引用 ISO '+(part===1?'22002-100':'22000')+'；术语数据库说明见原页。',i+1);return;}
  for(const t of s.trim().split(/ (?=Rework containing allergen|NOTE 2 For general rework)/)){
   for(const sentence of t.split(/(?<=\.) (?=[A-Z][a-z]+ )/))add(sentence,i+1);
  }
 });
 if(pages.length!==last||pages.some((v,i)=>v!==i+1))throw Error('page sequence');
 function sequence(prefix:string,n:number){for(let i=1;i<=n;i++)if(!sections.has(prefix+i))throw Error('missing '+part+':'+prefix+i);}
 sequence('',part===1?17:16);sequence('3.',part===1?1:19);
 if(part===100){sequence('A.',10);sequence('B.',8);}
 for(const key of sections.keys())if(key.includes('.')&&!sections.has(key.slice(0,key.lastIndexOf('.'))))throw Error(key);
 const summary={part,pages:last,numbered:[...sections.keys()].filter(k=>/^\d/.test(k)).length,annex:[...sections.keys()].filter(k=>/^[AB]\./.test(k)).length,rows:rows.length,items:rows.filter(r=>r.item).length,shall:rows.filter(r=>r.kind==='SHALL').length,references:rows.filter(r=>r.kind==='REFERENCE').length};
 return {source,digest,summary,figure:part===100?figure:undefined,sections:Object.fromEntries(sections),rows};
}
export function verifiedIso(){
const docs=[build(1),build(100)];
const relations=docs[0].rows.filter(r=>r.kind==='REFERENCE').map(r=>{
 const target=r.clause==='12.1'?'12':r.clause;
 if(!docs[1].sections[target])throw Error(target);
 return {id:r.id,target,commonPdf:docs[1].sections[target],supplement:docs[0].rows.some(x=>x.clause===r.clause&&x.kind==='SHALL')};
});
return {docs,relations};
}
if(/isoIndex\.[tj]s$/.test(process.argv[1]||'')){
const {docs,relations}=verifiedIso();
const [p,q]=process.argv.slice(2);
if(p==='--build')writeFileSync(join(dir,'index.json'),JSON.stringify({previewOnly:true,docs,relations},null,2));
console.log(JSON.stringify(q?docs.find(d=>String(d.summary.part)===p)?.rows.filter(r=>r.clause===q||r.clause.startsWith(q+'.')):{summary:docs.map(d=>d.summary),links:relations.length,supplements:relations.filter(r=>r.supplement).length},null,2));
}
