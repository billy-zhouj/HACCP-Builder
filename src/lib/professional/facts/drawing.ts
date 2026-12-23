import type {Element} from 'xml-js';
const child=(e:Element|undefined,name:string)=>e?.elements?.find(x=>x.name===name);
function all(e:Element,name:string){
 const stack=[e],out:Element[]=[];
 while(stack.length){const x=stack.pop()!;if(x.name===name)out.push(x);else if(x.elements)for(let i=x.elements.length-1;i>=0;i--)stack.push(x.elements[i]);}
 return out;
}
const flag=(v:unknown)=>v==='1'||v==='true';
// DrawingML group coordinates (EMU). Never compare offsets from separate floating anchors.
export function drawingEvidence(body:Element){
 const groups=all(body,'wpg:wgp');
 const lines=all(body,'wps:wsp').filter(x=>/^(line|straightConnector1)$/.test(String(child(child(x,'wps:spPr'),'a:prstGeom')?.attributes?.prst))).length;
 const charts=groups.slice(0,40).flatMap((g,i)=>{
  const shapes=(g.elements||[]).filter(x=>x.name==='wps:wsp');
  if(shapes.length>400||child(g,'wpg:wgp'))return [];
  const prefix=`word/document.xml:G${i+1}`;
  const parts=shapes.flatMap((s,j)=>{
   const prop=child(s,'wps:spPr'),tr=child(prop,'a:xfrm'),off=child(tr,'a:off')?.attributes,ext=child(tr,'a:ext')?.attributes;
   const x=Number(off?.x),y=Number(off?.y),w=Number(ext?.cx),h=Number(ext?.cy);
   if(![x,y,w,h].every(Number.isFinite)||w<0||h<0||Number(tr?.attributes?.rot||0)!==0)return [];
   const raw=all(s,'w:t').map(t=>t.elements?.map(v=>v.text||'').join('')).join('');
   const label=raw.replace(/[★☆\s]/g,''),line=child(prop,'a:ln');
   const arrow=(end:string)=>String(child(line,end)?.attributes?.type||'none');
   return [{locator:`${prefix}:S${j+1}`,raw,label,x,y,w,h,shape:String(child(prop,'a:prstGeom')?.attributes?.prst),flipX:flag(tr?.attributes?.flipH),flipY:flag(tr?.attributes?.flipV),head:arrow('a:headEnd'),tail:arrow('a:tailEnd')}];
  });
  if(parts.length!==shapes.length||parts.some(p=>p.raw.length>80||/示例|模板|可选|假设|不适用|取消|未采用|[?？]/.test(p.raw)))return [];
  const nodes=parts.filter(p=>p.label&&p.shape==='rect'&&p.w&&p.h);
  const connectors=parts.filter(p=>['line','straightConnector1'].includes(p.shape));
  if(nodes.length<2||!connectors.length)return [];
  const endpoint=(x:number,y:number)=>{
   const matches=nodes.filter(n=>{
    const t=Math.min(38000,n.w/6,n.h/6);
    return x>=n.x-t&&x<=n.x+n.w+t&&y>=n.y-t&&y<=n.y+n.h+t&&Math.min(Math.abs(x-n.x),Math.abs(x-n.x-n.w),Math.abs(y-n.y),Math.abs(y-n.y-n.h))<=t;
   });
   return matches.length===1?matches[0]:null;
  };
  type Point=[number,number];
  const ends=(c:typeof connectors[number]):Point[]=>[[c.x+(c.flipX?c.w:0),c.y+(c.flipY?c.h:0)],[c.x+(c.flipX?0:c.w),c.y+(c.flipY?0:c.h)]];
  // Walk backwards from the arrow. A branch, second arrow or cycle stops the walk.
  const edges=connectors.flatMap(c=>{
   if((c.head==='none')===(c.tail==='none')||!['triangle','arrow','stealth'].includes(c.head==='none'?c.tail:c.head))return [];
   const [origin,tip]=c.head==='none'?ends(c):ends(c).reverse();
   const to=endpoint(...tip);if(!to)return [];
   let point=origin,from=endpoint(...point),last=c;
   const path=[c.locator];
   while(!from&&path.length<12){
    const near=connectors.filter(v=>v!==last).flatMap(v=>ends(v).flatMap(([x,y],i)=>Math.hypot(x-point[0],y-point[1])<=7200?[{v,i}]:[]));
    if(near.length!==1)return [];
    const {v,i}=near[0];if(v.head!=='none'||v.tail!=='none'||path.includes(v.locator))return [];
    point=ends(v)[1-i];last=v;path.unshift(v.locator);from=endpoint(...point);
   }
   if(!from||from===to)return [];
   return [{from:from.label,to:to.label,start:from.locator,end:to.locator,locator:c.locator,path}];
  });
  const multiple=(k:'start'|'end')=>nodes.filter(n=>new Set(edges.filter(e=>e[k]===n.locator).map(e=>e[k==='start'?'end':'start'])).size>1).map(n=>n.label);
  return [{prefix,nodes,connectors,edges,splits:multiple('start'),joins:multiple('end')}];
 });
 return {lines,charts};
}
export type DrawingEvidence=ReturnType<typeof drawingEvidence>;
export function behavior(name:string){
 const rules:[string,RegExp][]=[['称量',/称料|称量|计量/],['检查',/检验|检查|验收|挑选|检测/],['存放',/储存|贮存|入库|冷藏/],['转移',/输送|运输|转运/],['等待',/等待|静置|暂存/],['包装',/灌装|包装|封口|装瓶|分装/],['加工',/处理|调配|烘烤|杀菌|冷却|混合|干燥|溶胶|配液|加热|制丸/],['清洁消毒',/清洗|消毒/]];
 const kinds=rules.filter(([,re])=>re.test(name)).map(([k])=>k);
 return kinds.length?kinds:['行为待核'];
}
