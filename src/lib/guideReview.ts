import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {archive} from './m0bSources';
import {fdaFull, references, guideIntact} from './hazardKnowledge';

const pins={
 FDA:{source:fdaFull,dir:'extract-FDA',hash:'a77617c1b6cebb81a44eec3bafa3088609d9315c8ae8580da7fe590a0fd60286'},
 FSIS:{source:references.FS,dir:'extract-FS18',hash:'827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd'}
};
type Row={id:string;pdf:number;group:string;bbox:number[]};
type Note={pdf:number;text:string};
type Index<R,G>={source:string;sha256:string;pages:Note[];rows:R[];groups:Record<string,G>};
type Guides={
 FDA:Index<Row & {category:string;number:string;subcategory:string;storage:string;comments:string;marks:Record<string,{mark:string;bbox:number[]}>},
 {food:string;mode:'matrix'|'ingredients';first:number;last:number;columns?:string[];footnotes:Record<string,string>;notes:Note[]}>;
 FSIS:Index<Row & {hazard:string;controls:string;controlBox:number[];shared:boolean;noCommon:boolean},
 {section:string;step:string;first:number;last:number;questions:string[];scope:{scope:string|null;categories:string[]}[];notes?:Note[]}> & {general:string[]};
};
// Local, read-only evidence. A group is a lookup key, not a verified facility match.
export function guideIndex<K extends keyof Guides>(key:K,dir=archive):Guides[K]{
 const pin=pins[key];
 if(!guideIntact(pin.source,dir))throw Error('指南原件缺失或变动');
 const bytes=readFileSync(join(dir,pin.dir,'index.json'));
 if(createHash('sha256').update(bytes).digest('hex')!==pin.hash)throw Error('索引已变动，需重新核对');
 const data=JSON.parse(bytes.toString('utf8'));
 if(data.sha256!==pin.source.sha256||data.source!==pin.source.file)throw Error('原件不匹配');
 return data;
}
export function reviewGroup(key:keyof Guides,id:string){
 const base={previewOnly:true,status:'MANUAL',indexHash:pins[key].hash,source:pins[key].source,
 limit:'仅供原文复核；空白、未列及无常见危害不等于排除。不得据此判定显著性、控制要求或符合性。'} as const;
 if(key==='FDA'){
  const d=guideIndex(key),group=d.groups[id];
  if(!/^[12][A-P]$/.test(id)||!group)throw Error('食品组不存在');
  const rows=d.rows.filter(r=>r.group===id).map(r=>({...r,signals:Object.entries(r.marks).map(([name,m])=>({name,...m,note:group.footnotes[m.mark.slice(1)]??null}))}));
  return {...base,key,group,rows,check:['食品类别、子类及储存状态','配料、用途及加工条件','整表注释、行备注与脚注','另查工艺、设施和企业历史'],pages:d.pages.filter(p=>p.pdf>=group.first&&p.pdf<=group.last)};
 }
 const d=guideIndex(key),group=d.groups[id];
 if(!/^FS-\d+$/.test(id)||!group)throw Error('工序组不存在');
 return {...base,key,group,general:d.general,rows:d.rows.filter(r=>r.group===id),check:['屠宰种属或加工类别','具体工序及适用产品','共享控制栏不得逐项强制套用','通用与专项核查问题'],pages:d.pages.filter(p=>p.pdf>=group.first&&p.pdf<=group.last)};
}
