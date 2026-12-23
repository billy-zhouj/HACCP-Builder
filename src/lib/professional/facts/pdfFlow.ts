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
// Connected components in the embedded RGB image; no OCR, no guessed step names.
export function rasterFlow(page:number,image:{width:number;height:number;data:Uint8Array;kind:number}){
 const {width:w,height:h,data,kind}=image,N=w*h;
 if(kind!==2||N>2000000||N<10000||data.length!==3*N)return;
 const mask=new Uint8Array(N),queue=new Int32Array(N);
 for(let i=0;i<N;i++){
  const r=data[i*3],g=data[i*3+1],b=data[i*3+2];
  mask[i]=Math.max(r,g,b)<140?1:r>160&&g<140&&b<140?2:0;
 }
 const boxes:{x:number;y:number;right:number;bottom:number;id:string}[]=[],arrows:{x:number;y:number;bottom:number;id:string}[]=[];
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
  if(k===1&&dx>=35&&dy>=15&&dx>dy&&n<dx*dy*0.4){
   let border=0;for(let j=0;j<n;j++){const x=queue[j]%w,y=Math.floor(queue[j]/w);if(Math.min(x-left,right-x,y-top,bottom-y)<=3)border++;}
   if(border>n*0.92&&n>=1.65*(dx+dy))boxes.push({x:left,y:top,right,bottom,id:`P${page}:B${boxes.length+1}`});
  }
  if(k===2&&dx>=6&&dy>dx*1.25&&dy<dx*4){
   let wings=0,bad=0;for(let j=0;j<n;j++){const x=queue[j]%w,y=Math.floor(queue[j]/w);if(Math.abs(x-(left+right)/2)>dx*0.3){if(y>top+dy*0.40)wings++;else bad++;}}
   if(wings>=4&&!bad)arrows.push({x:(left+right)/2,y:top,bottom,id:`P${page}:A${arrows.length+1}`});
  }
  if(boxes.length>120||arrows.length>120)return;
 }
 const links=arrows.flatMap(a=>{
  const col=boxes.filter(b=>Math.abs((b.x+b.right)/2-a.x)<(b.right-b.x)*0.25);
  const src=col.filter(b=>a.y-b.bottom>=-2&&a.y-b.bottom<=6),dst=col.filter(b=>b.y-a.bottom>=-2&&b.y-a.bottom<=6);
  return src.length===1&&dst.length===1?[{...a,from:src[0].id,to:dst[0].id}]:[];
 });
 if(links.length)return {width:w,height:h,boxes,links};
}
