import {createHash} from 'node:crypto';
import {parseStudyFile,type StudyParseResult} from '../../studyParsers';
import {bindSource,resolveK0,type EvidenceBatch} from './k0';
import {recordLinks} from './recordLinks';
import {passages} from './passages';
import {structure,position,fieldName,type ContextLine} from './structure';

type Source=EvidenceBatch['source'];
export type Identity=Pick<Source,'tenant'|'enterprise'|'document'|'version'|'title'> & {plan:string;product?:string};
const productFields=new Set(['packagingType','foodCategory','intendedUse','intendedConsumer','shelfLifeAndStorage']);
const uncertain=/示例|举例|可能|例如|是否|可选|如采用|填写说明|若|未|不|无|待|填写|[？?_□]|\b(no|not|optional|example|sample|if applicable)\b/i;
export function extractEvidence(bytes:Uint8Array,meta:Identity,result:StudyParseResult){
  const {plan,product,...identity}=meta;
  const blocks:Source['blocks']=[],claims:EvidenceBatch['claims']=[];
  const anchors=result.anchors;
  const content=[meta.title,...anchors.map(a=>a.raw)].join('\n');
  if(result.status==='FAILED'||content.length>1500000||anchors.length>30000||content.includes('\0'))throw Error('无法安全提取原文');
  const kind:Source['kind'] = /\.dotx$|模板|样表|\btemplate\b|list the final products|请填写/i.test(content)?'template':
    /管理手册|management manual/i.test(content)?'manual':/HACCP\s*(计划|plan)/i.test(content)?'plan':
    /运行记录|监控记录|检查记录|monitoring log/i.test(content)?'record':'declaration';
  const unknown=kind==='declaration'&&!/企业声明|产品声明|企业申报|product declaration/i.test(content);
  const {lines,left,tables}=structure(anchors);
  const contexts:ContextLine[]=[],origins:{method:string;labelAt:string}[]=[];
  const distinct=new Set<string>();
  for(const [i,a] of anchors.entries()){
    const text=a.raw,info=lines[i];
    if(!text.trim())continue;
    const locator=position(a,i);
    blocks.push({locator,text});contexts.push(info);
    if(['目录','其他','表头','章节'].includes(info.role))continue;
    const emit=(key:string,value:string,quote:string,offset:number,method:string,labelIndex?:number)=>{
      const predicate=fieldName(key);
      value=value.trim();
      if(!predicate||!value||value.length>300||fieldName(value)||/^[\s_—.\/\-]+$|^(?:N\/A|null)$/i.test(value))return;
      const label=labelIndex===undefined?undefined:anchors[labelIndex];
      const labelAt=labelIndex!==undefined?position(anchors[labelIndex],labelIndex):method==='列标题'?info.headerAt:locator;
      const held=unknown||info.hold||label?.hold||(labelIndex!==undefined&&lines[labelIndex].hold)||!productFields.has(predicate)||method==='列标题'||method==='相邻段落'||
        uncertain.test([info.section,info.table,info.column,info.row,label?.raw,text].join('\n'));
      if(predicate==='productName')distinct.add(value);
      claims.push({locator,quote,offset,subject:product||meta.enterprise,predicate,value,
        intent:'statement',polarity:held?'uncertain':'positive',mode:'single',applies:product?'listed':'unknown',range:product?{plan,product}:{}});
      origins.push({method,labelAt});
    };
    const start=claims.length;
    for(const line of text.matchAll(/[^\r\n]+/g)){
      const pair=/^\s*([^：:\n]{2,32})[:：]\s*(.+?)\s*$/.exec(line[0]);
      if(pair)emit(pair[1],pair[2],line[0],line.index!,'同行字段');
      else if(kind==='manual'){
        const clause=/公司(特殊过程|外包过程)为([^。\n]+)/.exec(line[0]);
        if(clause)emit(clause[1],clause[2],line[0],line.index!,'制度描述');
      }
    }
    if(claims.length!==start||info.role==='表题或说明')continue;
    const prev=left.get(i);
    if(prev!==undefined&&kind==='template'){
      info.role='模板字段说明';info.row=anchors[prev].raw.trim();continue;
    }
    if(text.includes('\n'))continue;
    if(prev!==undefined)emit(anchors[prev].raw,text,text,0,'相邻单元格',prev);
    else if(info.headerAt)emit(info.column,text,text,0,'列标题');
    else if(info.role==='正文'&&lines[i-1]?.role==='正文'&&lines[i-1].section===info.section&&
      anchors[i-1].locatorKind===a.locatorKind&&a.locator.page===anchors[i-1].locator.page&&
      !/[:：]/.test(text)&&/[:：]\s*$/.test(anchors[i-1].raw))emit(anchors[i-1].raw,text,text,0,'相邻段落',i-1);
  }
  if(!blocks.length)throw Error('未提取到文本');
  const professional=passages(anchors,lines,kind,left);
  const ambiguous=distinct.size>1||professional.items.some(x=>x.label==='配方行'||x.label==='配方片段'||(x.label==='产品名称'&&x.items.length>1));
  if(ambiguous||professional.truncated)for(const c of claims)c.polarity='uncertain';
  else if(product&&!unknown&&kind!=='template'&&!/示例|举例|样例|草案|作废|\b(?:draft|example)\b/i.test(content)){
    for(const c of recordLinks(anchors,lines,kind,plan,product)){
      claims.push(c);origins.push({method:'同一行编号关联',labelAt:c.locator});
    }
  }
  // Document-scoped review candidates only. Never bind a printed name to the selected product ID.
  if(kind==='plan'||kind==='manual')for(const p of professional.items){
    const recipe=p.label==='配方行'&&p.productLabel&&p.items.length;
    const step=['工序行','工序标题','工序'].includes(p.label);
    if(!recipe&&!step)continue;
    if(p.note.includes('语境待核')&&uncertain.test(p.quote))continue;
    const value=recipe?`${p.productLabel}：${p.items.join('、')}`:p.label==='工序'?p.quote:p.items[0];
    if(!value||value.length>300||/不使用|未使用|不含|不添加|未添加|示例|可选|作废|取消|禁止|无需|不适用|是否|若采用/.test(value))continue;
    claims.push({locator:p.locator,quote:p.quote,offset:p.offset,subject:meta.document,predicate:recipe?'配方候选':'工序候选',value,mode:'multiple',intent:'statement',polarity:'uncertain',range:{},applies:'unknown'});
    origins.push({method:[p.note,...(p.refs||[]).map(x=>x.locator)].join(' · '),labelAt:p.basis||p.locator});
  }
  const batch=bindSource(bytes,{source:{...identity,blocks,kind,status:'current',sha256:createHash('sha256').update(bytes).digest('hex')},claims});
  resolveK0({tenant:meta.tenant,enterprise:meta.enterprise,plan,product},[batch]);
  const count=(role:string)=>contexts.filter(c=>c.role===role).length;
  const stats={prompts:count('模板字段说明'),sections:count('章节'),toc:count('目录'),tables,headers:count('表头'),linked:contexts.filter(c=>c.headerAt).length};
  const issues=[...(ambiguous?['存在多产品或配方行范围歧义，字段仅供参考。']:[]),...(professional.truncated?['专业摘录超过上限，需核对原件']:[]),...result.issues.slice(0,10)];
  return {batch,status:result.status,issues,contexts,origins,stats,professional,drawing:kind==='plan'?result.drawing:undefined,flowPages:kind==='plan'?result.flowPages:undefined};
}
export async function parseEvidence(bytes:Uint8Array,meta:Identity){
  return extractEvidence(bytes,meta,await parseStudyFile(meta.title,bytes));
}
