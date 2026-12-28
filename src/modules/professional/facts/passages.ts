import type {StudyParsedAnchor as Anchor} from '@/lib/studyParsers';
import {normalize,position,type ContextLine} from '@/modules/professional/facts/structure';

// A passage is a search aid, never an assertion about a registered product.
import {processRows,recipeRow} from '@/modules/professional/facts/layoutCandidates';
export type Passage={productLabel?:string;refs?:{locator:string;quote:string;offset:number}[];group:string;label:string;locator:string;offset:number;quote:string;items:string[];note:string;basis:string};
const fields:Record<string,[string,string]>={};
function register(group:string,labels:string){
  for(const set of labels.split(';')){
    const names=set.split('|');for(const n of names)fields[n.toLowerCase()]=[group,names[0]];
  }
}
register('组织','企业名称|公司名称|company name;生产地址|生产场所|厂址|企业地址|公司地址|site address;部门|部门范围|责任部门|department;职责|岗位职责|职责权限|responsibilities;产品范围|生产范围|认证范围|适用范围|product scope');
register('产品','产品名称|品名|product name;原辅料|配料|配料表|原料名称|物料名称|原辅料描述|原辅料、配料|原材料|配方|ingredients;主要原料及辅料;复合配料|复配配料|子配料;包装方式|包装形式|包装材料|内包装材料|包装规格|packaging;预期用途|食用方法|预期使用方式|intended use;消费人群|预期消费者|适宜人群;贮存条件|储存条件;保质期');
register('产品','原辅料|原辅料名称|成分;包装方式|包装|包材名称;产品名称及成分;贮存条件和保质期;标签说明');
register('工艺','工艺流程|加工流程|生产流程|工艺流程图|process flow;工序|流程|工序名称|工艺步骤|process step;特殊过程;外部过程|外包过程|外包项目|外包服务;设备设施|设备|设施|主要设备|设备名称|设备清单|equipment');
register('管理','程序文件|程序名称|程序编号|procedure;控制措施|预防措施|control measure;监控要求|监控对象|监控频率|监控方法|监控人员|monitoring;验证要求|验证方法|验证频率|验证活动|verification;纠偏措施|纠正措施');
register('记录','表单名称|记录名称|表单编号|记录表名称;记录字段|必填字段|记录项目|记录内容|记录要求');
export function parts(s:string){
  const stack:string[]=[],out:string[]=[];let start=0;
  const pairs:Record<string,string>={'（':'）','(':')','【':'】','[':']','《':'》'};
  for(let i=0;i<s.length;i++){
    const c=s[i];if(Object.hasOwn(pairs,c))stack.push(pairs[c]);
    else if('）)】]》'.includes(c)){if(stack.pop()!==c)return [];}
    else if(!stack.length&&'、，,；;→'.includes(c)){out.push(s.slice(start,i).trim());start=i+1;}
  }
  out.push(s.slice(start).trim());return stack.length||out.some(x=>!x)?[]:out;
}
const uncertain=/不使用|未使用|未添加|不含|不得|禁止|未采用|无需|不适用|可能|可选|举例|示例|例如|若|如采用|是否|待填|[?？□_]|\b(?:sample|example|optional|not|if applicable)\b/i;
export function passages(anchors:Anchor[],lines:ContextLine[],kind:string,left:Map<number,number>){
  const flow=processRows(anchors,lines);let header=-1,consumed=-1;const recipeNames=new Set<string>();
  const dated=new Set(lines.flatMap((l,i)=>l.role==='表头'&&/^(date|time|日期|检查时间)$/i.test(anchors[i].raw.trim())?[l.table]:[]));
  const forms=new Set<string>();
  lines.forEach((l,i)=>{if(l.role==='表头'&&/^(?:verified by|initials|corrective action taken|检查结果|签名|记录人|复核人)/i.test(anchors[i].raw.trim()))forms.add(l.table);});
  const items:Passage[]=[];let grid='',page:unknown,basis='';let truncated=false;
  for(const [i,a] of anchors.entries()){
    const l=lines[i],s=a.raw.trim(),locator=position(a,i);
    if(a.locatorKind!=='PDF_LINE'||page!==a.locator.page){grid='';page=a.locator.page;}
    if(!s||['目录','其他','模板字段说明'].includes(l.role))continue;
    const headingProduct=/^(?:\d+[.、．]\s*)?产品名称[：:]\s*(.+)$/.exec(s);
    if(headingProduct&&!uncertain.test(headingProduct[1]))recipeNames.add(headingProduct[1].trim().replace(/\s+/g,''));
    const note=kind==='template'?'模板参考':l.hold||uncertain.test([s,l.section,l.row,l.column].join(' '))?'语境待核':kind==='manual'?'制度描述':kind==='plan'?'计划描述':'原文待核';
    function add(group:string,label:string,quote:string,value='',source='',warning='',start=0,productLabel='',refs:number[]=[],values?:string[]){
      if(items.length>=3000){truncated=true;return;}
      const offset=a.raw.indexOf(quote,start);if(offset<0||quote.length>1200)return;
      const pieces=parts(value);
      items.push({group,label,quote,locator,offset,basis:source,note:[note,warning].filter(Boolean).join(' · '),items:values??(pieces.length>1?pieces:[]),...(productLabel?{productLabel}:{}),...(refs.length?{refs:refs.map(j=>({locator:position(anchors[j],j),quote:anchors[j].raw,offset:0}))}:{})});
    }
    const hint=flow.get(i);
    if(hint){
      add('工艺',hint.label,s,'',position(anchors[hint.header],hint.header),hint.label==='流程图同行'?'按原图同行保留，不推定连接关系':'工序候选，非生产顺序',0,'',hint.refs,hint.values);
      if(hint.mark)items.push({group:'控制判断',label:'工序CCP标注',locator,offset:a.raw.indexOf(s),quote:s,items:[hint.mark],basis:position(anchors[hint.header],hint.header),note:note+' · 仅还原原资料标注，不代表新计划判定'});
      continue;
    }
    const formContext=(forms.has(l.table)&&dated.has(l.table))||/(?:记录表|检查表|登记表|运行记录|监控记录|检查记录|\blog\b)/i.test(l.table+' '+l.section);
    if(l.role==='表头'){
      if(formContext||kind==='record')add('记录','表头字段',s);
      continue;
    }
    if(l.role==='表题或说明'&&formContext)add('记录','表单标题',s);
    if(l.headerAt&&(formContext||kind==='record')&&kind!=='template')add('记录','填报摘录',s,'',l.headerAt,'不代表已验证');
    if(a.locatorKind==='PDF_LINE'){
      if(/^产品名称\s+(?:原辅料|配料)/.test(s)){grid='recipe';basis=locator;header=i;continue;}
      if(/^序号\s+(?:流程|工序)\s+描述/.test(s)){grid='steps';basis=locator;continue;}
      if(/^以上|[:：]|^\d+\.\d+\s/.test(s))grid='';
      if(grid==='recipe'){
        if(i<=consumed)continue;
        const hit=recipeRow(anchors,i,header);
        if(hit&&s.length<=1200&&parts(hit.value).length){
          const refs=Array.from({length:hit.end-i},(_,k)=>i+k+1);
          if(refs.every(j=>!lines[j].hold&&!uncertain.test(anchors[j].raw)&&anchors[j].raw.length<=1200)){
            const exact=recipeNames.has(hit.name);
            add('产品','配方行',s,hit.value,basis,refs.length?'坐标重建，续行待核':exact?'同行产品名相符':'同列对齐，产品待核',0,hit.name,refs);
            consumed=hit.end;continue;
          }
        }
        const row=/^(\S{2,35})\s+(.+[、，].+)$/.exec(s);
        if(row&&parts(row[2]).length)add('产品','配方行',s,row[2],basis,'列边界及续行待核',0,row[1]);
        else add('产品','配方片段',s,'',basis,'疑似折行，未合并');
        continue;
      }
      if(grid==='steps'&&/^\d{1,3}\s+[^，。、；\s]{2,16}(?:\s|$)/.test(s))add('工艺','工序行',s,'',basis,'核对上下行');
    }
    const prev=left.get(i),key=prev===undefined?l.column:anchors[prev].raw;
    const column=fields[normalize(key)];
    if(prev!==undefined&&normalize(key)==='成分'){
      const rows=[...a.raw.matchAll(/[^\r\n]+/g)];
      if(rows.length&&rows.every(x=>/^\s*\d+[.、]\s*[^：:]{1,60}[:：].+/.test(x[0]))){
        for(const x of rows)add('产品','配方行',x[0],x[0].replace(/^[^：:]+[:：]/,'').replace(/[；。;]\s*$/,''),position(anchors[prev],prev),'行内产品待核',x.index,x[0].split(/[:：]/)[0].replace(/^\s*\d+[.、]\s*/,'').trim());
        continue;
      }
    }
    if(prev!==undefined&&normalize(key)==='产品名称及成分'){
      const prefix=s.split(/[:：]/,1)[0];
      const m=/^[^（(]+[（(](.+)[）)]$/.exec(prefix);
      if(m&&parts(m[1]).length>1){
        const source=position(anchors[prev],prev);
        add('产品','配方行',prefix,m[1],source,'行内产品待核',0,prefix.split(/[（(]/)[0].trim());
        const flow=/经([^，。；]{2,160})制成/.exec(s.slice(prefix.length));
        if(flow)add('工艺','流程描述',flow[0],flow[1],source);
        continue;
      }
    }
    if(Array.isArray(column)&&l.role==='表格')add(...column,s,s,prev===undefined?l.headerAt:position(anchors[prev],prev));
    for(const line of a.raw.matchAll(/[^\r\n]+/g)){
      const q=line[0].trim();if(!q||q.length>1200)continue;
      for(const m of q.matchAll(/《[^《》\n]{1,65}(?:程序|制度|规范|规程|指导书|记录表|检查表|登记表)》/g)){
        const form=/表》$/.test(m[0]);add(form?'记录':'管理',form?'表单引用':'程序引用',m[0],'','','仅表示引用',line.index!+line[0].indexOf(q)+m.index!);
      }
      // A named instruction is only a lead. It cannot create a record, establish version validity or satisfy a control.
      if((kind==='manual'||kind==='plan')&&!l.hold&&!uncertain.test([q,l.section,l.table].join(' '))&&!/无需|不必|未|不再|作废|取消|草案|样例|仅供|参考|不得|禁止|不应|不要|暂缓/.test(q)){
        const ref=/^([^。；《》]{2,90}?)(?:应当|必须|应|须)([^。；《》]{0,75}?)(?:填写|填入|记录于|记录在|记入)《([^《》]{2,55}(?:记录表|检查表|登记表|记录))》[。；]?$/.exec(q);
        if(ref&&/检查|监控|复核|测量|测定|查验|检验|监测|核对|检测/.test(ref[1]+ref[2])){
          add('记录','表单关联候选',q,'','','仅为制度引用，核实对象、目的及有效版本',line.index,'',[],[(ref[1]+ref[2]).trim(),ref[3]]);
        }
      }
      if(/应|必须|须|要求|定期|每次|每批|规定|负责|shall|must/i.test(q)){
        const tag=/记录(?:内容|包括|在|并|于)|填写|留存|保存.{0,8}记录/.test(q)?'记录要求':/验证|复核|校准/.test(q)?'验证要求':/监控|监视|监测/.test(q)?'监控要求':/控制措施|防止|避免|控制程序/.test(q)?'控制要求':'';
        if(tag&&!/^(?:监控要求|验证要求|记录要求)[:：]/.test(q))add(tag==='记录要求'?'记录':'管理',tag,q,'','','',line.index);
      }
      const pair=/^(?:\d+(?:\.\d+)*\s+)?([^：:\s]{2,20}|[a-z ]{3,30})(?:\s*[:：]\s*|\s+)(.+)$/i.exec(q);
      const field=pair&&fields[pair[1].toLowerCase()];
      if(pair&&Array.isArray(field))add(...field,q,pair[2],'','',line.index);
      else if(/(?:部|小组|中心|主管|经理|车间|组长)(?:应|主要)?负责(?!人)/.test(q))add('组织','职责描述',q);
      else if(/(?:本手册覆盖|本公司生产的产品包括)/.test(q))add('组织','范围描述',q);
      else if(/(?:特殊过程|外包过程|外部过程)(?:为|包括|有)/.test(q))add('工艺','过程声明',q,q.split(/(?:特殊过程|外包过程|外部过程)(?:为|包括|有)/)[1]);
      else if(/→.+→|等工序[。；]?$/.test(q))add('工艺','流程描述',q,q);
      else if(/(?:配备|使用|采用).{1,35}(?:设备|设施|机|仪|罐|炉)[。；，、]/.test(q))add('工艺','设备描述',q);
      else if(/(?:本产品|产品)(?:采用|使用|适用于|由).*(?:包装|食用|制成)/.test(q))add('产品','用途或组成描述',q);
    }
  }
  return {items,truncated};
}
