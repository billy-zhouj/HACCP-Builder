import type {StudyParsedAnchor as Anchor} from '@/lib/studyParsers';
import {position,type ContextLine} from '@/modules/professional/facts/structure';
import type {EvidenceBatch} from '@/modules/professional/facts/k0';
import {parts} from '@/modules/professional/facts/passages';

type Claim=EvidenceBatch['claims'][number];
const keys=['程序编号','控制编号','表单编号','记录编号','必填字段','记录字段','程序名称'];
const unsafe=/示例|参考|可能|举例|不适用|无需|未执行|待填|空白|可选|是否|取消|作废|草案|填写说明|[?？□]|^(?:[-—_/]+|N\/A|null|NA)$|\b(?:example|optional|sample|draft)\b/i;
// Only exact identifiers in the same table row can join separate documents.
export function recordLinks(anchors:Anchor[],lines:ContextLine[],kind:string,plan:string,product:string){
  const rows=new Map<string,number[]>(),out:Claim[]=[];
  for(const [i,a] of anchors.entries()){
    if(!lines[i].headerAt)continue;
    const key=a.locatorKind==='SHEET_CELL'?`S${a.locator.sheetIndex}:${a.locator.row}`:a.at.replace(/C\d+$/,'');
    if(!rows.has(key))rows.set(key,[]);rows.get(key)!.push(i);
  }
  for(const [row,indices] of rows){
    const cells=new Map(indices.map(i=>[lines[i].column,i]));
    if(cells.size!==indices.length||indices.some(i=>lines[i].hold||unsafe.test([lines[i].table,lines[i].section,lines[i].column].join(' '))))continue;
    const val=(i:number)=>anchors[i].raw.trim();
    const read=(key:string)=>{const i=cells.get(key);return i===undefined?'':val(i);};
    const code=(key:string)=>{const v=read(key);return !unsafe.test(v)&&/^[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9\u4e00-\u9fff._/-]{0,63}$/.test(v)?v:'';};
    const procedure=code('程序编号'),control=code('控制编号'),form=code('表单编号'),record=code('记录编号');
    function emit(i:number,link:NonNullable<Claim['link']>,value=val(i)){
      const a=anchors[i];if(!value||value.length>300||unsafe.test(value))return;
      out.push({locator:position(a,i),quote:a.raw,offset:0,subject:product,predicate:'link_'+link.type,value,link,mode:'multiple',intent:link.type==='requirement'?'requirement':'statement',polarity:'positive',applies:'listed',range:{plan,product}});
    }
    if(kind!=='record'&&procedure&&read('程序名称'))emit(cells.get('程序名称')!,{type:'procedure',procedure});
    if(!form)continue;
    if(kind!=='record'){
      for(const key of ['必填字段','记录字段']){
        const raw=read(key);if(!raw||unsafe.test(raw)||raw.length>300)continue;
        for(const field of new Set(parts(raw))){
          if(key==='必填字段'&&procedure&&control)emit(cells.get(key)!,{type:'requirement',procedure,control,form,field},field);
          if(key==='记录字段')emit(cells.get(key)!,{type:'column',form,field},field);
        }
      }
    }else if(control&&record){
      for(const [field,i] of cells){
        if(keys.includes(field)||unsafe.test(field))continue;
        emit(i,{type:'entry',form,field,control,record:record+'@'+row});
      }
    }
  }
  return out;
}
