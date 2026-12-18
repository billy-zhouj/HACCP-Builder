import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {archive} from './m0bSources';
import {guideIntact} from './hazardKnowledge';

export const seafood={
 title:'FDA Fish and Fishery Products Hazards and Controls Guidance, June 2022',
 originalName:'SeafoodHazardsGuide-CompleteDocument-June2022.pdf',
 file:'guide-Seafood-202206.pdf',sha256:'28d166877548f821004ef76cdc5dcd139402c4ced9f9f1bd4407ba3dc301765c',
 textHash:'733ea4bc57bd504217799b3096fd37e7791656214f25d81d3ab3823f4dedc8b3'
} as const;
function sections(prefix:string,starts:number[],labels:string){
 const names=labels.split('|');
 if(names.length!==starts.length)throw Error('章节数量异常');
 return starts.map((first,i)=>({id:prefix+(i+1),first,label:names[i]}));
}
const starts=[{id:'INTRO',first:1,label:'封面、目录、导言及修订说明'},
 ...sections('C',[22,24,32,88,104,112,132,172,174,212,214,260,296,344,360,366,382,396,406,424,434],
 '一般信息|危害分析和HACCP计划|物种及加工相关潜在危害|捕捞或采收水域病原体|寄生虫|天然毒素|组胺形成|其他腐败相关危害|环境化学污染物及农药|甲基汞|水产养殖用药|时间温度失控|肉毒毒素形成|干燥不足|水合面糊中金黄色葡萄球菌毒素形成|蒸煮或巴氏杀菌后病原菌存活|保持生鲜特性加工后病原菌存活|处理后病原菌引入|未声明主要致敏物质及不耐受相关物质|金属异物|玻璃异物'),
 ...sections('A',[444,450,453,457,479,493,501,505,506,513,521,529],
 '表单|流程图示例|CCP判断树|细菌性病原体生长及灭活|FDA与EPA安全水平参考|生食鱼类俗名|水产品病原体公共卫生影响|加工及进口卫生程序|致敏物质交叉接触预防|致敏物质清洁卫生|养殖用药批准清单（历史）|未批准养殖用药（历史）'),
 ...sections('AD',[533,545],'21 CFR 123及1240.60（历史）|cGMP（历史）')];
export const seafoodSections=starts.map((s,i)=>({...s,last:(starts[i+1]?.first??554)-1}));
const tables=[{id:'3-1',first:33,last:33,label:'物种替代与错误标识'},
 {id:'3-2',first:34,last:70,label:'脊椎动物物种相关危害'},
 {id:'3-3',first:71,last:82,label:'无脊椎动物物种相关危害'},
 {id:'3-4',first:83,last:86,label:'加工过程相关危害'}];
type SeafoodIndex={source:string;pages:{pdf:number;blocks:{lines:string[]}[];topics:Record<string,number[]>;tables:{cells:(string|null)[][]}[]}[];
 matrix:{table:string;id:string;pdf:number;fields:string[];comparison?:string[];marks:{chapter:string;glyph:unknown;notes:string[]}[]}[];
 notes:Record<string,{pdf:number;items:Record<string,string>}>};
export function seafoodIndex(dir=archive){
 if(!guideIntact(seafood,dir))throw Error('水产品指南原件缺失或变化');
 const bytes=readFileSync(join(dir,'extract-Seafood','index.json'));
 if(createHash('sha256').update(bytes).digest('hex')!=='122e058dbfb94fa0a6c4f0205707260041fd8537bf612b0c6a4564509bb10932')throw Error('水产品索引变化，请核对原件及生成环境');
 const data=JSON.parse(bytes.toString('utf8')) as SeafoodIndex;
 if(data.source!==seafood.sha256 || data.pages.length!==553 || data.pages.some((p,i)=>p.pdf!==i+1))throw Error('索引来源或分页异常');
 return data;
}
export function seafoodLookup(id:string,query=''){
 const section=[...tables,...seafoodSections].find(s=>s.id===id);
 if(!section)throw Error('未知水产品指南章节或表号');
 const data=seafoodIndex(),term=query.trim().toLowerCase();
 const meta={source:seafood,section,previewOnly:true,limit:'仅供原文复核。空白不排除危害，需核对表头、脚注、物种及加工条件。示例不是强制要求。'};
 if(id.startsWith('3-')){
  const rows=data.matrix.filter(r=>r.table===id && [r.id,...r.fields,...(r.comparison??[])].some(v=>v.toLowerCase().includes(term)));
  return {...meta,rows,notes:data.notes[id],headers:[...new Set(rows.map(r=>r.pdf))].map(pdf=>({pdf,fields:data.pages[pdf-1].tables[0].cells[0]}))};
 }
 const pages=data.pages.slice(section.first-1,section.last).filter(p=>!term||Object.prototype.hasOwnProperty.call(p.topics,term)||p.blocks.some(b=>b.lines.join(' ').toLowerCase().includes(term))||p.tables.some(t=>t.cells.flat().some(c=>c?.toLowerCase().includes(term))));
 return {...meta,pages,...(id==='C3'?{matrix:data.matrix,notes:data.notes}:{})};
}
export function seafoodReview(id?:string,dir=archive){
 if(!guideIntact(seafood,dir))throw Error('水产品指南原件缺失或变化');
 const data=readFileSync(join(dir,'extract-Seafood','content.txt'));
 if(createHash('sha256').update(data).digest('hex')!==seafood.textHash)throw Error('水产品指南文本摘要变化，请重新核对');
 const pages=data.toString('utf8').split('\f');
 if(pages.length!==553)throw Error('分页异常');
 const index=[...seafoodSections,...tables];
 if(!id)return {index};
 const section=index.find(s=>s.id===id);
 if(!section)throw Error('未知水产品指南章节或表号');
 return {source:seafood,section,previewOnly:true,limit:'分页检索，不按纯文本推断表格行列；须核对原表、脚注和企业条件，不代表现行法规或显著性判断',
 pages:pages.slice(section.first-1,section.last).map((text,i)=>({pdf:section.first+i,text}))};
}
