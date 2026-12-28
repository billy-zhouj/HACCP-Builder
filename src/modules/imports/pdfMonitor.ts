import type {StudyParsedAnchor} from '@/lib/studyParsers';
import {guard} from '@/lib/planImport';

type Item={x:number;width:number;str:string};
function items(a:StudyParsedAnchor){
  return ((a.locator.items??[]) as Item[]).filter(t=>t.str.trim()).sort((a,b)=>a.x-b.x);
}
const mid=(t:Item)=>t.x+t.width/2;
// Preserve every source line; annotate one contributing line per recovered column.
export function monitorHints(anchors:StudyParsedAnchor[]){
  const hints=new Map<string,string>();
  const pages=new Map<string,StudyParsedAnchor[]>();
  for(const a of anchors){
    if(a.locatorKind!=='PDF_LINE')continue;
    const page=a.at.split('L')[0],lines=pages.get(page)??[];
    lines.push(a);pages.set(page,lines);
  }
  for(const lines of pages.values()){
    const heads=lines.filter(a=>/^(对象|项目)(方法|方式)(频率|频次)(人员|责任人)$/.test(a.raw.replace(/\s/g,'')));
    if(heads.length!==1)continue;
    const i=lines.indexOf(heads[0]),cols=items(heads[0]);
    if(i<2||cols.length!==4||!/^监[控测]$/.test(lines[i-2].raw.trim())||!/编号.*(?:步骤|工序).*危害/.test(lines[i-1].raw))continue;
    const x=cols.map(mid),gap=(x[3]-x[0])/3;
    if(!(gap>12)||x.slice(1).some((v,k)=>Math.abs(v-x[k]-gap)>gap*.25))continue;
    const body=lines.slice(i+1);
    const end=body.findIndex(a=>/^\s*\d+(?:\.\d+)*\s+(?:[\u4e00-\u9fff]|HACCP)|^\s*\d+\s*$/.test(a.raw));
    if(end>=0)body.length=end;
    const codes=body.flatMap((a,j)=>/^(?:CCP|OPRP)(?:[-－]?\d+)?(?:\s|$)/i.test(a.raw.trim())&&mid(items(a)[0])<x[0]-gap?[j]:[]);
    if(!codes.length||codes.some((j,k)=>k>0&&j-codes[k-1]<3))continue;
    for(let k=0;k<codes.length;k++){
      const center=codes[k];
      const start=Math.max(0,center-4);
      const row=body.slice(start,center+5).filter((_,offset)=>{
        const j=start+offset;
        return (k===0||2*j>codes[k-1]+center)&&(k===codes.length-1||2*j<center+codes[k+1]);
      });
      for(const c of [1,2]){
        const left=(x[c-1]+x[c])/2,right=(x[c]+x[c+1])/2;
        const parts:{at:string;text:string}[]=[];
        let unsafe=false;
        for(const a of row){
          const tokens=items(a).filter(t=>mid(t)>=left&&mid(t)<right);
          if(!tokens.length)continue;
          if(a.hold||guard(a.raw,false)||tokens.some(t=>t.x<left-2||t.x+t.width>right+2))unsafe=true;
          parts.push({at:a.at,text:tokens.map(t=>t.str).join('')});
        }
        const value=parts.map(p=>p.text).join('').replace(/\s/g,'');
        const target=parts.find(p=>!hints.has(p.at));
        if(unsafe||!target||value.length>80||guard(value,false)||!(parts.some(p=>p.at===body[center].at)||(parts.some(p=>p.at===body[center-1]?.at)&&parts.some(p=>p.at===body[center+1]?.at))))continue;
        const label=c===1?'监控方法':'监控频率';
        hints.set(target.at,`坐标复原（待核） ${body[center].at} ${parts.map(p=>p.at).join(',')} ${label}：${value}`);
      }
    }
  }
  return hints;
}
