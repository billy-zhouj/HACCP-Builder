type TextRun={str:string;x:number;y:number;width:number;height:number};
type Point=[number,number];
type Segment={a:Point;b:Point;id:string;tip?:Point;head?:string};
const dist=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const middle=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
// Only untransformed straight strokes followed by a matching filled triangle.
export function vectorFlow(page:number,runs:TextRun[],paths:{id:string;ops:number[];v:number[]}[]){
 if(paths.length>400||runs.length>1000)return;
 const heading=runs.find((r,i)=>runs.slice(i,i+8).filter(t=>Math.abs(t.y-r.y)<1).map(t=>t.str).join('').replace(/\s/g,'').includes('工艺流程图'));
 if(!heading)return;
 const nodes:{label:string;x:number;y:number;right:number;locator:string}[]=[];
 for(const r of runs.filter(r=>r.y<heading.y-12).sort((a,b)=>Math.abs(a.y-b.y)<1?a.x-b.x:b.y-a.y)){
  const prev=nodes[nodes.length-1],s=r.str.replace(/\s/g,'');
  if(prev&&Math.abs(prev.y-r.y)<1&&r.x-prev.right<Math.max(3,r.height*1.2)){
   prev.right=r.x+r.width;prev.label+=s;
  }else nodes.push({label:s,x:r.x,right:r.x+r.width,y:r.y,locator:`P${page}:T${nodes.length+1}`});
 }
 if(nodes.length<3||nodes.length>100||nodes.some(n=>n.label.length>24||/示例|假设|可选|不适用|模板|取消|未采用|[?？]/.test(n.label)))return;
 const lines:Segment[]=[];
 for(const {id,ops,v} of paths){
  if(v.length===4&&ops.join()==='13,14'&&Math.max(v[1],v[3])<heading.y)lines.push({id,a:[v[0],v[1]],b:[v[2],v[3]]});
  if(ops.join()!=='13,14,14,14,18'||v.length!==8)continue;
  const last=lines.at(-1),tip:Point=[v[0],v[1]],base=middle([v[2],v[3]],[v[4],v[5]]);
  if(!last||last.tip||dist(tip,[v[6],v[7]])>0.2||dist(last.b,base)>1||dist(tip,base)<2||dist(tip,base)>12)continue;
  const [x,y]=last.b,dx=x-last.a[0],dy=y-last.a[1];
  if((tip[0]-x)*dx+(tip[1]-y)*dy<0.94*dist(last.a,last.b)*dist(tip,last.b))continue;
  last.tip=tip;last.head=id;
 }
 const edges:{from:string;to:string;start:string;end:string;path:string[];junction:boolean}[]=[];
 const vertical=(s:Segment)=>Math.abs(s.a[0]-s.b[0])<2;
 const above=([x,y]:Point)=>nodes.filter(n=>x>=n.x-3&&x<=n.right+3&&n.y-y>=-7&&n.y-y<=16);
 const below=([x,y]:Point)=>nodes.filter(n=>x>=n.x-3&&x<=n.right+3&&y-n.y>=4&&y-n.y<=36);
 const bars=lines.filter(s=>!s.tip&&Math.abs(s.a[1]-s.b[1])<1&&dist(s.a,s.b)>20);
 const emit=(src:typeof nodes,dst:typeof nodes,parts:Segment[],junction=false)=>{
  if(src.length!==1||dst.length!==1||src[0]===dst[0])return;
  edges.push({from:src[0].label,to:dst[0].label,start:src[0].locator,end:dst[0].locator,path:parts.flatMap(s=>s.head?[s.id,s.head]:[s.id]),junction});
 };
 for(const s of lines){
  if(!s.tip)continue;
  const [x,y]=s.tip;
  if(!vertical(s)){
   if(x>=s.a[0]||Math.abs(y-s.a[1])>1)continue;
   const stems=lines.filter(t=>!t.tip&&vertical(t)&&dist(t.a,s.a)<2&&t.b[1]>t.a[1]);
   if(stems.length===1)emit(above(stems[0].b),nodes.filter(n=>Math.abs(n.y+5-y)<7&&x>=n.right-1&&x-n.right<17),[stems[0],s]);
   continue;
  }
  if(y>=s.a[1])continue;
  const dst=below(s.tip),src=above(s.a);
  if(src.length&&dst.length){emit(src,dst,[s]);continue;}
  for(const bar of bars){
   const ends=[bar.a,bar.b],mid=middle(bar.a,bar.b);
   if(!src.length&&ends.some(e=>dist(e,s.a)<1)){
    const feeds=lines.filter(t=>t.tip&&vertical(t)&&t.a[1]>mid[1]&&dist(t.tip,mid)<10);
    if(feeds.length===1)emit(above(feeds[0].a),dst,[feeds[0],bar,s],true);
   }
   if(!src.length&&dist(s.a,mid)<5){
    const stems=ends.map(e=>lines.filter(t=>!t.tip&&vertical(t)&&dist(t.a,e)<1&&t.b[1]>e[1]));
    if(stems.every(a=>a.length===1))for(const [t] of stems)emit(above(t.b),dst,[t,bar,s],true);
   }
  }
 }
 if(edges.length)return {nodes,edges,unresolved:lines.filter(l=>!edges.some(e=>e.path.includes(l.id))).map(l=>l.id)};
}
// Convert grayscale, RGB or unpremultiplied RGBA (possibly transparent) to RGB on white.
export function toRgb(image:{width:number;height:number;data:Uint8Array;kind:number}){
 const {width:w,height:h,data,kind}=image,N=w*h,stride=kind===2?3:kind===3?4:kind===1?1:0;
 if(!stride||N<10000||N>6000000||data.length!==N*stride)return;
 const out=new Uint8Array(3*N);
 for(let i=0;i<N;i++){
  if(stride===1){const v=data[i];out[i*3]=out[i*3+1]=out[i*3+2]=v;continue;}
  const a=stride===4?data[i*4+3]/255:1;
  out[i*3]=Math.round(data[i*stride]*a+255*(1-a));
  out[i*3+1]=Math.round(data[i*stride+1]*a+255*(1-a));
  out[i*3+2]=Math.round(data[i*stride+2]*a+255*(1-a));
 }
 return out;
}
type BoxGeo={x:number;y:number;right:number;bottom:number;id:string};
type HSeg={x0:number;x1:number;y0:number;y1:number};
function collectLines(ink:Uint8Array,w:number,h:number,horiz:boolean,minLen:number,maxThick:number){
 const finished:HSeg[]=[],active:HSeg[]=[];
 const lines=horiz?h:w,len=horiz?w:h;
 for(let r=0;r<=lines;r++){
  const runs:HSeg[]=[];
  if(r<lines){
   let start=-1;
   for(let p=0;p<=len;p++){
    const on=p<len&&(horiz?ink[r*w+p]:ink[p*w+r]);
    if(on&&start<0)start=p;
    if(!on&&start>=0){if(p-start>=minLen){if(horiz)runs.push({x0:start,x1:p-1,y0:r,y1:r});else runs.push({x0:r,x1:r,y0:start,y1:p-1});}start=-1;}
   }
  }
  const next:HSeg[]=[];
  for(const run of runs){
   const r0=horiz?run.x0:run.y0,r1=horiz?run.x1:run.y1,ra=horiz?run.y0:run.x0;
   const hit=active.find(s=>{
    const s0=horiz?s.x0:s.y0,s1=horiz?s.x1:s.y1,sb=horiz?s.y1:s.x1;
    return ra-sb<=2&&Math.min(s1,r1)-Math.max(s0,r0)+1>=Math.min(s1-s0+1,r1-r0+1)*0.6;
   });
   if(hit){if(horiz){hit.y1=run.y1;hit.x0=Math.min(hit.x0,run.x0);hit.x1=Math.max(hit.x1,run.x1);}else{hit.x1=run.x1;hit.y0=Math.min(hit.y0,run.y0);hit.y1=Math.max(hit.y1,run.y1);}next.push(hit);}
   else next.push(run);
  }
  for(const s of active)if(!next.includes(s)&&(horiz?s.y1-s.y0<=maxThick:s.x1-s.x0<=maxThick))finished.push(s);
  active.length=0;active.push(...next);
 }
 return finished;
}
function borderBoxes(ink:Uint8Array,w:number,h:number,page:number){
 const hs=collectLines(ink,w,h,true,24,6),vs=collectLines(ink,w,h,false,14,6),found:BoxGeo[]=[];
 for(let i=0;i<hs.length;i++)for(let j=i+1;j<hs.length;j++){
  const t=hs[i],b=hs[j],dy=b.y0-t.y0,dx=Math.max(t.x1,b.x1)-Math.min(t.x0,b.x0);
  if(dy<20||dy>Math.min(400,h*0.5)||dx<dy*0.8||dx>w*0.92||Math.abs(t.x0-b.x0)>6||Math.abs(t.x1-b.x1)>6)continue;
  const x0=Math.round((t.x0+b.x0)/2),x1=Math.round((t.x1+b.x1)/2);
  const ok=[x0,x1].every(xx=>vs.some(v=>Math.abs((v.x0+v.x1)/2-xx)<=6&&v.y0<=t.y0+5&&v.y1>=b.y1-5));
  if(!ok)continue;
  let top=0,bot=0,cols=0;
  for(let x=x0+2;x<=x1-2;x++){cols++;if(ink[t.y0*w+x]||ink[(t.y0+1)*w+x])top++;if(ink[b.y0*w+x]||ink[(b.y0-1)*w+x])bot++;}
  if(cols>0&&top/cols>=0.85&&bot/cols>=0.85)found.push({x:x0,y:t.y0,right:x1,bottom:b.y0,id:''});
 }
 const uniq:BoxGeo[]=[];
 for(const bx of found.sort((a,b)=>(b.right-b.x)*(b.bottom-b.y)-(a.right-a.x)*(a.bottom-a.y)||a.y-b.y||a.x-b.x)){
  const area=(bx.right-bx.x)*(bx.bottom-bx.y);
  const medianArea=[...found].map(f=>(f.right-f.x)*(f.bottom-f.y)).sort((a,b)=>a-b)[Math.floor(found.length/2)]||area;
  if(area<medianArea*0.15)continue;
  if(uniq.some(u=>bx.x>u.x&&bx.right<u.right&&bx.y>u.y&&bx.bottom<u.bottom))continue;
  uniq.push(bx);
 }
 uniq.sort((a,b)=>a.y-b.y||a.x-b.x);
 return uniq.map((b,i)=>({...b,id:`P${page}:B${i+1}`}));
}
// Corridor thickness profile: widened arrowhead end points into its destination.
function corridorLinks(ink:Uint8Array,w:number,h:number,boxes:BoxGeo[],page:number){
 const out:{x:number;y:number;bottom:number;tip:number;tail:number;direction:string;id:string;from:string;to:string}[]=[];
 const colCount=(x:number,y0:number,y1:number)=>{let n=0;for(let y=Math.max(0,y0);y<=Math.min(h-1,y1);y++)if(ink[y*w+x])n++;return n;};
 const rowCount=(y:number,x0:number,x1:number)=>{let n=0;for(let x=Math.max(0,x0);x<=Math.min(w-1,x1);x++)if(ink[y*w+x])n++;return n;};
 const push=(src:BoxGeo,dst:BoxGeo,direction:string,x:number,y:number,bottom:number,tip:number,tail:number)=>{
  if(out.some(e=>e.from===src.id&&e.to===dst.id))return;
  out.push({from:src.id,to:dst.id,direction,x,y,bottom,tip,tail,id:`P${page}:R${out.length+1}`});
 };
 for(const A of boxes)for(const B of boxes){
  if(A===B)continue;
  const cxA=(A.x+A.right)/2,cxB=(B.x+B.right)/2,cyA=(A.y+A.bottom)/2,cyB=(B.y+B.bottom)/2;
  if(cxA<cxB){
   const gap=B.x-A.right;
   if(gap>=8&&gap<=260&&Math.abs(cyA-cyB)<=Math.max(18,Math.min(A.bottom-A.y,B.bottom-B.y)*0.22)){
    const yc=Math.round((A.y+A.bottom+B.y+B.bottom)/4),win=Math.max(6,Math.min(26,gap-4));
    let L=0,R=0,hits=0,cols=0;
    for(let x=A.right+2;x<=B.x-3;x++){cols++;if(ink[yc*w+x]||colCount(x,yc-4,yc+4)>0)hits++;if(x<A.right+2+win)L=Math.max(L,colCount(x,yc-20,yc+20));if(x>B.x-3-win)R=Math.max(R,colCount(x,yc-20,yc+20));}
    if(cols>0&&hits/cols>=0.45){
     if(R>=11&&L<=6)push(A,B,'向右',Math.round(A.right),yc,R,A.right+win,B.x-3);
     else if(L>=11&&R<=6)push(B,A,'向左',B.x,yc,L,A.right+2,B.x-win);
    }
   }
  }
  if(cyA<cyB){
   const gap=B.y-A.bottom;
   if(gap>=8&&gap<=260&&Math.abs(cxA-cxB)<=Math.max(18,Math.min(A.right-A.x,B.right-B.x)*0.22)){
    const xc=Math.round((A.x+A.right+B.x+B.right)/4),win=Math.max(6,Math.min(26,gap-4));
    let T=0,D=0,hits=0,rows=0;
    for(let y=A.bottom+2;y<=B.y-3;y++){rows++;if(ink[y*w+xc]||rowCount(y,xc-4,xc+4)>0)hits++;if(y<A.bottom+2+win)T=Math.max(T,rowCount(y,xc-20,xc+20));if(y>B.y-3-win)D=Math.max(D,rowCount(y,xc-20,xc+20));}
    if(rows>0&&hits/rows>=0.35){
     if(D>=11&&T<=7)push(A,B,'向下',xc,Math.round(A.bottom),B.y,Math.min(A.bottom+2+win,B.y-3),B.y);
     else if(T>=11&&D<=7)push(B,A,'向上',xc,B.y,A.bottom,A.bottom+2,A.bottom+2+win);
    }
   }
  }
 }
 return out;
}
// Single-bend connectors: verify continuous thin lines, clear interiors, and arrow wings.
function lShapeLinks(ink:Uint8Array,w:number,h:number,boxes:BoxGeo[],existing:{from:string;to:string}[]){
 const out:{x:number;y:number;bottom:number;tip:number;tail:number;direction:string;id:string;from:string;to:string}[]=[];
 const has=(x:number,y:number,dx:number,dy:number)=>{
  for(let a=-3;a<=3;a++)if(ink[(y+dy*a)*w+(x+dx*a)])return true;return false;
 };
 const clear=(x0:number,y0:number,x1:number,y1:number,self:string,other:string)=>{
  const steps=Math.max(Math.abs(x1-x0),Math.abs(y1-y0),1);
  for(let s=0;s<=steps;s+=2){
   const x=Math.round(x0+(x1-x0)*s/steps),y=Math.round(y0+(y1-y0)*s/steps);
   if(!has(x,y,x1===x0?1:0,y1===y0?1:0))return false;
   for(const b of boxes){if(b.id===self||b.id===other)continue;if(x>b.x+2&&x<b.right-2&&y>b.y+2&&y<b.bottom-2)return false;}
  }
  return true;
 };
 const rowMax=(y:number,x0:number,x1:number)=>{let m=0;for(let x=x0;x<=x1;x++){let c=0;for(let yy=Math.max(0,y-20);yy<=Math.min(h-1,y+20);yy++)if(ink[yy*w+x])c++;m=Math.max(m,c);}return m;};
 const wingAt=(x:number,y0:number,y1:number)=>{let m=0;for(let y=y0;y<=y1;y++){let c=0;for(let xx=Math.max(0,x-20);xx<=Math.min(w-1,x+20);xx++)if(ink[y*w+xx])c++;m=Math.max(m,c);}return m;};
 for(const A of boxes)for(const B of boxes){
  if(A===B||existing.some(e=>e.from===A.id&&e.to===B.id))continue;
  const above=Math.round((A.y+A.bottom)/2)<B.y;
  if(above){
   // Vertical leg down from A bottom (or up from A top handled symmetrically), then horizontal into B side.
   const ya=A.bottom+4;
   for(let xt=Math.round(B.x-(B.right-B.x)*0.1);xt<=B.right+(B.right-B.x)*0.1;xt+=6){
    if(xt<A.right+8)continue;
    const gap=B.x-xt;if(gap<10||gap>400)continue;
    if(clear(A.right+4,ya,xt,ya,A.id,B.id)&&clear(xt,ya,xt,B.bottom+2,A.id,B.id)&&wingAt(xt,B.bottom-26,B.bottom)>=11){
     if(!out.some(e=>e.from===A.id&&e.to===B.id))out.push({from:A.id,to:B.id,direction:'向下折线',x:A.right,y:ya,bottom:B.bottom,tip:xt,tail:A.right+4,id:`P${w}:L${out.length+1}`});
    }
   }
  }
  // Upward elbow from right side of A into bottom of B (A below-left of B).
  const cy=Math.round((A.y+A.bottom)/2),cxB=Math.round((B.x+B.right)/2);
  if(B.bottom<A.y){
   const span=Math.round((B.right-B.x)*0.3);
   for(let xt=cxB-span;xt<=cxB+span;xt+=5){
    if(xt<=A.right+12||xt-A.right>600)continue;
    if(clear(A.right+3,cy,xt,cy,A.id,B.id)&&clear(xt,cy,xt,B.bottom+2,A.id,B.id)){
     const wings=wingAt(xt,B.bottom+2,B.bottom+28);
     if(wings>=11&&!out.some(e=>e.from===A.id&&e.to===B.id))
      out.push({from:A.id,to:B.id,direction:'向右折向上',x:Math.round(A.right),y:cy,bottom:B.bottom,tip:xt,tail:B.bottom+2,id:`P${w}:L${out.length+1}`});
    }
   }
  }
 }
 return out;
}
// Connected components for legacy red arrows plus solid border rectangles.
export function rasterFlow(page:number,image:{width:number;height:number;data:Uint8Array;kind:number}){
 const {width:w,height:h}=image,N=w*h;
 const data=toRgb(image);if(!data)return;
 const ink=new Uint8Array(N),mask=new Uint8Array(N),queue=new Int32Array(N);
 for(let i=0;i<N;i++){
  const r=data[i*3],g=data[i*3+1],b=data[i*3+2];
  if((299*r+587*g+114*b)/1000<155)ink[i]=1;
  if(r>160&&g<140&&b<140)mask[i]=2;
 }
 const sides:{x:number;y:number;bottom:number;tip:number;tail:number;direction:string;id:string}[]=[];
 const arrows:{x:number;y:number;bottom:number;id:string}[]=[];
 for(let i=0;i<N;i++){
  const k=mask[i];if(!k)continue;
  let left=w,right=0,top=h,bottom=0,n=1;queue[0]=i;mask[i]=0;
  for(let j=0;j<n;j++){
   const p=queue[j],x=p%w,y=Math.floor(p/w);
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
    const q=yy*w+xx;if(mask[q]===k){mask[q]=0;queue[n++]=q;}
   }
  }
  const dx=right-left,dy=bottom-top;
  if(k===2&&dx>=6&&dy>dx*1.25&&dy<dx*4){
   let wings=0,bad=0;for(let j=0;j<n;j++){const x=queue[j]%w,y=Math.floor(queue[j]/w);if(Math.abs(x-(left+right)/2)>dx*0.3){if(y>top+dy*0.40)wings++;else bad++;}}
   if(wings>=4&&!bad)arrows.push({x:(left+right)/2,y:top,bottom,id:`P${page}:A${arrows.length+1}`});
  }
  if(k===2&&dx>=16&&dy>=6&&dx<=1200&&n<dx*dy*0.55){
   for(const sign of [1,-1]){
    const tip=sign===1?right:left,tail=sign===1?left:right;
    const lo=new Int32Array(dx+1).fill(h),hi=new Int32Array(dx+1).fill(-1);
    for(let j=0;j<n;j++){
     const d=Math.abs(queue[j]%w-tip),y=Math.floor(queue[j]/w);
     lo[d]=Math.min(lo[d],y);hi[d]=Math.max(hi[d],y);
    }
    const y=(lo[0]+hi[0])/2;
    if(hi[0]-lo[0]>5)continue;
    let wings=0,invalid=false;
    for(let d=1;d<=dx;d++){
     if(d<=Math.min(20,dx*0.6)&&lo[d]<=y-3&&hi[d]>=y+3)wings++;
     if(d<dx-4&&(lo[d]>y+3||hi[d]<y-3||Math.max(y-lo[d],hi[d]-y)>Math.min(18,d+4)))invalid=true;
     if(d>Math.min(20,dx*0.6)&&d<dx-4&&hi[d]-lo[d]>5)invalid=true;
    }
    if(invalid||wings<2)continue;
    const startY=top<y-18?top:bottom>y+18?bottom:y;
    if(startY!==y){
     if(top<y-18&&bottom>y+18)continue;
     const rows=new Set<number>();
     for(let j=0;j<n;j++)if(Math.abs(queue[j]%w-tail)<=4)rows.add(Math.floor(queue[j]/w));
     if(rows.size<Math.abs(startY-y))continue;
    }
    sides.push({tip,tail,x:tail,y:startY,bottom:y,direction:sign===1?'向右':'向左',id:`P${page}:H${sides.length+1}`});
   }
  }
  if(arrows.length+sides.length>120)return;
 }
 const boxes=borderBoxes(ink,w,h,page);
 const links=arrows.flatMap(a=>{
  const col=boxes.filter(b=>Math.abs((b.x+b.right)/2-a.x)<(b.right-b.x)*0.25);
  const src=col.filter(b=>a.y-b.bottom>=-2&&a.y-b.bottom<=6),dst=col.filter(b=>b.y-a.bottom>=-2&&b.y-a.bottom<=6);
  return src.length===1&&dst.length===1?[{...a,from:src[0].id,to:dst[0].id}]:[];
 });
 const lateral=sides.flatMap(a=>{
  const right=a.tip>a.tail,near=(gap:number)=>gap>=-2&&gap<=6;
  const inside=(y:number,b:BoxGeo)=>y>b.y+3&&y<b.bottom-3;
  const dst=boxes.filter(b=>inside(a.bottom,b)&&near(right?b.x-a.tip:a.tip-b.right));
  const src=boxes.filter(b=>a.y===a.bottom?inside(a.y,b)&&near(right?a.tail-b.right:b.x-a.tail):
   a.tail>b.x+3&&a.tail<b.right-3&&near(a.y<a.bottom?a.y-b.bottom:b.y-a.y));
  if(src.length!==1||dst.length!==1||src[0]===dst[0])return [];
  if(boxes.some(b=>b!==src[0]&&b!==dst[0]&&((a.bottom>=b.y&&a.bottom<=b.bottom&&b.x<Math.max(a.tip,a.tail)&&b.right>Math.min(a.tip,a.tail))||(a.tail>=b.x&&a.tail<=b.right&&b.y<Math.max(a.y,a.bottom)&&b.bottom>Math.min(a.y,a.bottom)))))return [];
  return [{...a,from:src[0].id,to:dst[0].id}];
 });
 const merged=[...links,...lateral];
 for(const c of corridorLinks(ink,w,h,boxes,page))if(!merged.some(e=>e.from===c.from&&e.to===c.to))merged.push(c);
 for(const l of lShapeLinks(ink,w,h,boxes,merged).slice(0,20))if(!merged.some(e=>e.from===l.from&&e.to===l.to))merged.push({...l,id:`P${page}:L${merged.length+1}`});
 if(merged.length||boxes.length>=6)return {width:w,height:h,boxes,links:merged};
}
