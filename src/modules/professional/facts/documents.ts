import {createHash} from 'node:crypto';
import {parseStudyFile,parsePdf,type StudyParseResult} from '@/lib/studyParsers';
import {renderWordLayout} from '@/modules/imports/legacyDocConverter';
import {bindSource,resolveK0,type EvidenceBatch} from '@/modules/professional/facts/k0';
import {recordLinks} from '@/modules/professional/facts/recordLinks';
import {passages} from '@/modules/professional/facts/passages';
import {structure,position,fieldName,normalize,type ContextLine} from '@/modules/professional/facts/structure';
import {processRows} from '@/modules/professional/facts/layoutCandidates';
import {normLabel} from '@/modules/professional/facts/flowAlignment';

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
  // Provisional cue only; the final kind is re-evaluated after heading/table structure is known.
  let kind:Source['kind'] = /\.dotx$|模板|样表|\btemplate\b|list the final products|请填写/i.test(content)?'template':
    /管理手册|management manual/i.test(content)?'manual':/HACCP\s*(计划|plan)/i.test(content)?'plan':
    /运行记录|监控记录|检查记录|monitoring log/i.test(content)?'record':'declaration';
  let unknown=kind==='declaration'&&!/企业声明|产品声明|企业申报|product declaration/i.test(content);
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
  // B2-3F: document nature is an auxiliary structural cue, never an entry-intent switch.
  const frontParas:typeof anchors=[],allNonTable=anchors.map((a,i)=>({a,l:lines[i]})).filter(({a,l})=>a.locatorKind!=='FOOTNOTE'&&a.raw.trim()&&l.role!=='目录');
  for(const {a} of allNonTable){if(frontParas.length>=30)break;frontParas.push(a);}
  const frontLines=[meta.title,...frontParas.map(a=>a.raw.trim())],frontText=frontLines.join('\n');
  const promptCount=anchors.filter((a,i)=>lines[i].role==='模板字段说明'||/list the final products|请填写|[-–]\s*template\s*$/i.test(a.raw)).length;
  const isTemplate=/\.dotx$|模板|样表|\btemplate\b/i.test(meta.title)||frontParas.some(a=>a.raw.length<=24&&/模板|样表/i.test(a.raw))||
    frontParas.some(a=>/list the final products|请填写|[-–]\s*template\s*$/i.test(a.raw))||promptCount>=2;
  const isManual=/管理手册|management manual/i.test(meta.title)||frontParas.some(a=>a.raw.length<=60&&/管理手册|management manual/i.test(a.raw));
  const sections=lines.filter(l=>l.role==='章节').map(l=>l.section);
  const hasProductDesc=sections.some(s=>/终产品描述|产品描述/.test(s));
  const hasFlow=sections.some(s=>/工艺流程图|工艺(流程|过程)?描述|生产工艺流/.test(s))||[...processRows(anchors,lines).values()].filter(h=>h.label==='工序标题').length>=3;
  const headerTexts=lines.flatMap((l,i)=>l.role==='表头'?[normalize(anchors[i].raw)]:[]);
  const hasHazardTable=headerTexts.some(h=>/^(?:加工步骤|生产步骤|加工工序|生产工序)$/.test(h))||headerTexts.some(h=>/^(?:关键控制点名称|关键控制点|控制点名称)$/.test(h));
  const structScore=[hasProductDesc,hasFlow,hasHazardTable].filter(Boolean).length;
  const planTitle=frontLines.some(s=>/危害控制计划|HACCP\s*计划|HACCP\s*plan/i.test(s));
  kind=isTemplate?'template':isManual?'manual':
    (planTitle&&(structScore>=2||frontLines.some(s=>/HACCP\s*计划|危害控制计划/i.test(s)))||structScore===3)?'plan':
    /运行记录|监控记录|检查记录|monitoring log/i.test(content)?'record':'declaration';
  unknown=kind==='declaration'&&!/企业声明|产品声明|企业申报|product declaration/i.test(content);
  const professional=passages(anchors,lines,kind,left);
  const ambiguous=distinct.size>1||professional.items.some(x=>x.label==='配方行'||x.label==='配方片段'||(x.label==='产品名称'&&x.items.length>1));
  if(ambiguous||professional.truncated)for(const c of claims)c.polarity='uncertain';
  else if(product&&!unknown&&kind!=='template'&&!/示例|举例|样例|草案|作废|\b(?:draft|example)\b/i.test(content)){
    for(const c of recordLinks(anchors,lines,kind,plan,product)){
      claims.push(c);origins.push({method:'同一行编号关联',labelAt:c.locator});
    }
  }
  // Document-scoped review candidates only. Never bind a printed name to the selected product ID.
  const primaryStepValues=new Set(professional.items.filter(p=>['工序行','工序标题','工序'].includes(p.label)).map(p=>p.label==='工序'?p.quote:(p.items[0]||'')));
  if(kind==='plan'||kind==='manual')for(const p of professional.items){
    const recipe=p.label==='配方行'&&p.productLabel&&p.items.length;
    const step=['工序行','工序标题','工序'].includes(p.label);
    const peerLabels=p.label==='流程图同行'?p.items.filter(v=>!primaryStepValues.has(v)):[];
    if(!recipe&&!step&&!peerLabels.length)continue;
    if(p.note.includes('语境待核')&&uncertain.test(p.quote))continue;
    const values=peerLabels.length?peerLabels:[recipe?`${p.productLabel}：${p.items.join('、')}`:p.label==='工序'?p.quote:p.items[0]];
    for(const value of values){
      if(!value||value.length>300||/不使用|未使用|不含|不添加|未添加|示例|可选|作废|取消|禁止|无需|不适用|是否|若采用/.test(value))continue;
      const offset=peerLabels.length?p.offset+p.quote.indexOf(value):p.offset;
      if(offset<p.offset||p.quote.indexOf(value)<0)continue;
      claims.push({locator:p.locator,quote:peerLabels.length?value:p.quote,offset,subject:meta.document,predicate:recipe?'配方候选':'工序候选',value,mode:'multiple',intent:'statement',polarity:'uncertain',range:{},applies:'unknown'});
      origins.push({method:[p.note,...(p.refs||[]).map(x=>x.locator)].join(' · '),labelAt:p.basis||p.locator});
    }
  }
  const batch=bindSource(bytes,{source:{...identity,blocks,kind,status:'current',sha256:createHash('sha256').update(bytes).digest('hex')},claims});
  resolveK0({tenant:meta.tenant,enterprise:meta.enterprise,plan,product},[batch]);
  const count=(role:string)=>contexts.filter(c=>c.role===role).length;
  const stats={prompts:count('模板字段说明'),sections:count('章节'),toc:count('目录'),tables,headers:count('表头'),linked:contexts.filter(c=>c.headerAt).length};
  const issues=[...(ambiguous?['存在多产品或配方行范围歧义，字段仅供参考。']:[]),...(professional.truncated?['专业摘录超过上限，需核对原件']:[]),...result.issues.slice(0,10)];
  return {batch,status:result.status,issues,contexts,origins,stats,professional,drawing:result.drawing,flowPages:result.flowPages};
}
export async function parseEvidence(bytes:Uint8Array,meta:Identity){
  const payload=extractEvidence(bytes,meta,await parseStudyFile(meta.title,bytes,true));
  const {drawing,batch,professional}=payload;
  if(!/\.docx$/i.test(meta.title)||drawing?.charts.length||professional.truncated||bytes.byteLength>8388608)return payload;
  const headings=batch.source.blocks.filter(b=>/工艺流程图[：:]?$/.test(b.text.replace(/\s/g,''))&&!/示例|模板|作废|不适用/.test(b.text));
  const refs=professional.items.filter(p=>p.label==='流程图同行').flatMap(p=>p.items.map(label=>({label:label.replace(/\s/g,''),locator:p.locator})));
  const stepItems=new Map<string,{name:string;locator:string}>();
  for(const p of professional.items){
    if(!['工序标题','工序行','工序'].includes(p.label))continue;
    const name=(p.items[0]||p.quote).trim();
    if(name.length>=2&&name.length<=32&&!stepItems.has(name))stepItems.set(name,{name,locator:p.locator});
  }
  const steps=[...stepItems.values()];
  const canVector=!!drawing?.lines&&headings.length===1&&refs.length>=3&&new Set(refs.map(r=>r.label)).size===refs.length;
  const canRaster=headings.length===1&&steps.length>=3;
  if(!canVector&&!canRaster)return payload;
  try{
    const pdf=await renderWordLayout(bytes);
    if(pdf.ok&&pdf.bytes.length<=16777216){
      const layout=await parsePdf(pdf.bytes,canRaster);
      if(canVector){
        const matches=layout.flowPages?.filter(p=>p.vector&&p.vector.nodes.length===refs.length&&new Set(p.vector.nodes.map(n=>n.label)).size===refs.length&&p.vector.nodes.every(n=>refs.some(r=>r.label===n.label)));
        if(matches?.length===1){
          payload.flowPages=[{...matches[0],derived:{heading:headings[0].locator,refs,sha256:createHash('sha256').update(pdf.bytes).digest('hex')}}];
          return payload;
        }
      }
      if(canRaster){
        const ranked=(layout.flowPages||[]).filter(p=>p.raster?.links.length&&p.ocr?.length).map(p=>{
          const ocr=p.ocr!.map(b=>({b,key:normLabel(b.text.replace(/^\d{1,3}[.．、]/,''))}));
          const matched=steps.flatMap(s=>{const hit=ocr.find(o=>o.key===normLabel(s.name));return hit?[{step:s,box:hit.b}]:[];});
          return {page:p,matched,score:matched.length};
        }).sort((a,b)=>b.score-a.score);
        const best=ranked[0],runner=ranked[1];
        if(best&&best.score>=Math.max(3,Math.ceil(steps.length*0.6))&&(!runner||best.score>runner.score)){
          payload.flowPages=[{...best.page,derived:{heading:headings[0].locator,refs:best.matched.map(m=>({label:m.step.name,locator:m.step.locator})),sha256:createHash('sha256').update(pdf.bytes).digest('hex'),image:true}}];
          payload.issues.push('已生成嵌入流程图版面核对副本（含本地 OCR 候选），仅作图面核对，不替代原图或自动补线。');
          return payload;
        }
      }
    }
  }catch{/* The original text is still usable without a layout witness. */}
  payload.issues.push('Word 版面不可用或图中文字未能唯一对应，未补接浮动箭头。');
  return payload;
}
