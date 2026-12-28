import type {StudyParsedAnchor as Anchor} from '@/lib/studyParsers';
import type {ContextLine} from '@/modules/professional/facts/structure';

type Box={x:number;str:string;width:number;height:number};
export function boxes(a?:Anchor):Box[]{
  const b=a?.locator.items;
  return a?.locatorKind==='PDF_LINE'&&Array.isArray(b)&&b.every(x=>x&&typeof x.str==='string'&&Number.isFinite(x.x)&&x.width>0&&x.height>0)?b:[];
}
function adjacent(a:Anchor,b?:Anchor){
  if(!b||!boxes(a).length||!boxes(b).length||a.locator.page!==b.locator.page)return false;
  const gap=Number(a.locator.y)-Number(b.locator.y);
  return gap>0&&gap<=2.2*Math.max(boxes(a)[0].height,boxes(b)[0].height);
}
const compact=(s:string)=>s.replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'').trim();
// Physical rows only. Never carry a pending fragment across a page or fill a missing cell from another product.
export function recipeRow(a:Anchor[],i:number,header:number){
  const h=boxes(a[header]);if(h.length!==2||!/^原辅料|^配料/.test(h[1].str))return;
  const split=h[1].x;
  function cells(n:number){
    const b=boxes(a[n]);if(!b.length||b.length>2)return;
    const left=b.filter(x=>x.x+x.width<=split+1),right=b.filter(x=>Math.abs(x.x-split)<2);
    if(left.length>1||right.length>1||left.length+right.length!==b.length)return;
    return {name:left[0]?.str.trim()||'',value:right[0]?.str.trim()||'',box:left[0]};
  }
  const one=cells(i);if(!one?.name||!one.box||one.name.length<2)return;
  const two=adjacent(a[i],a[i+1])?cells(i+1):undefined;
  const three=two&&adjacent(a[i+1],a[i+2])?cells(i+2):undefined;
  const centered=(x:Box,y:Box)=>Math.abs(x.x+x.width/2-y.x-y.width/2)<2;
  let {name,value}=one,end=i;
  if(!value&&two&&!two.name&&two.value&&three?.box&&!three.value&&three.name.length<=3&&centered(one.box,three.box)){
    name+=three.name;value=two.value;end+=2;
  }else if(value&&two?.box&&two.name.length===1&&two.value&&centered(one.box,two.box)&&one.box.width>=6*one.box.height&&boxes(a[i])[1].width>Number(a[i].locator.pageWidth)*0.6&&/[、，][^、，]$/.test(value)&&/^[^、，][、，]/.test(two.value)){
    // A single-character suffix in both columns is ambiguous: surface for review, never register.
    name+=two.name;value+=two.value;end++;
  }
  if(!/[、，]/.test(value)||/[：:。]/.test(name+value)||value.length>1200)return;
  return {name:compact(name),value:compact(value),end};
}

export type LayoutHint={label:string;values:string[];header:number;refs:number[];mark?:string};
export function processRows(a:Anchor[],lines:ContextLine[]){
  const found=new Map<number,LayoutHint>();let section='',header=-1,serial=0,split=0,desc=0,descSection='';
  const isDescSection=(s:string)=>/工艺(流程|过程)?描述|生产工艺流程描述|工艺说明/.test(s);
  for(const [i,x] of a.entries()){
    if(lines[i].role==='目录')continue;
    const s=x.raw.trim();if(!s)continue;
    if(x.locatorKind==='PARAGRAPH'){
      if(isDescSection(s)&&lines[i].role==='章节'){section='context-description';header=i;serial=0;descSection=lines[i].section;continue;}
      if(section==='context-description'&&lines[i].section!==descSection){section='';serial=0;}
      if(/(?:工艺流程图|加工流程图|工艺描述|工艺说明)[:：]?$/.test(s)){
        section=/图[:：]?$/.test(s)?'diagram':'description';header=i;serial=0;continue;
      }
      if(section==='diagram'){
        const values=s.split(/\s{3,}|\t+/).map(compact);
        if(values.every(v=>/^[\u3400-\u9fffA-Za-z/（）()、]{2,25}$/.test(v)))found.set(i,{label:'流程图同行',values,header,refs:[]});
        else section='';
      }else if(section==='description'){
        const m=/^(\d{1,3})[.、．](?!\d)\s*([^:：。；，]{2,30})[:：]?$/.exec(s);
        if(m&&Number(m[1])===serial+1){serial++;found.set(i,{label:'工序标题',values:[compact(m[2])],header,refs:[]});}
        else if(/^\d+[.、．](?!\d)/.test(s))section='';
      }else if(section==='context-description'){
        const m=/^(?:[（(](\d{1,3})[）)]|(\d{1,3})[.、．](?!\d))\s*([^:：。；，]{2,32})[:：]?$/u.exec(s);
        if(m&&Number(m[1]||m[2])===serial+1){
          const raw=compact(m[3]).replace(/[。；]$/,''),mark=raw.match(/(?:[（(]\s*CCP\s*\d*\s*[）)]|\s+CCP\s*\d+)\s*$/i)?.[0]?.trim();
          const name=(mark?raw.slice(0,raw.length-mark.length):raw).trim();
          if(name.length>=2&&!/示例|假设|是否|作废|取消|未采用/.test(name)){
            serial++;found.set(i,{label:'工序标题',values:[name],header,refs:[],...(mark?{mark}: {})});
          }
        }else if(/^(?:[（(]\d{1,3}[）)]|\d{1,3}[.、．](?!\d))\s*\S/.test(s)&&!/^\d+\.\d+/.test(s))section='';
      }
      continue;
    }
    if(x.locatorKind!=='PDF_LINE'){section='';continue;}
    const b=boxes(x);
    if(/^序号\s+(?:流程|工序)\s+描述/.test(s)&&b.length===3){
      section='grid';header=i;serial=0;split=(2*(b[0].x+b[0].width)+b[1].x)/3;desc=0;continue;
    }
    if(section!=='grid'||!b.length)continue;
    if(Number(x.locator.page)>Number(a[header].locator.page)+1||i-header>500||/^\d+[.．]\s*[^\d]/.test(s)){section='';continue;}
    if(!desc&&b[0].x>boxes(a[header])[1].x+boxes(a[header])[1].width&&b[0].x<boxes(a[header])[2].x)desc=b[0].x;
    if(!desc||b[0].x>=split||!/^\d{1,3}$/.test(b[0].str))continue;
    if(Number(b[0].str)!==serial+1){section='';continue;}
    serial++;
    const middle=(row:Box[])=>row.filter(z=>z.x>=split&&z.x+z.width<=desc+1).map(z=>z.str).join('');
    let name=middle(b);const refs:number[]=[];
    if(!name&&i>header+1&&adjacent(a[i-1],x)&&adjacent(x,a[i+1])){
      const prev=boxes(a[i-1]),next=boxes(a[i+1]);
      if(prev.length===1&&next.length===1&&middle(prev)&&middle(next)){name=middle(prev)+middle(next);refs.push(i-1,i+1);}
    }
    if(name&&name.length<32)found.set(i,{label:'工序行',values:[compact(name)],header,refs});
  }
  return found;
}
