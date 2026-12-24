type Edge={from:string;to:string;start?:string;end?:string;locator?:string;path?:string[];kind?:string};
export function reviewFlow(nodes:{label:string;locator:string}[],edges:Edge[],materials:string[]=[]){
 const labels=new Map(nodes.map(n=>[n.locator,n.label]));
 const next=new Map<string,Set<string>>(),prev=new Map<string,Set<string>>();
 const witnesses=new Map<string,Edge>();
 const link=(map:typeof next,a:string,b:string)=>{if(!map.has(a))map.set(a,new Set());map.get(a)!.add(b);};
 for(const e of edges){
  const a=e.start??e.from,b=e.end??e.to;
  witnesses.set(JSON.stringify([a,b]),e);
  labels.set(a,e.from);labels.set(b,e.to);link(next,a,b);link(prev,b,a);
 }
 const ids=[...labels.keys()],counts=new Map<string,number>();
 for(const s of labels.values())counts.set(s,(counts.get(s)||0)+1);
 const name=(id:string)=>{const n=labels.get(id)!;return counts.get(n)!>1?`${n} (${id})`:n;};
 const select=(fn:(s:string)=>boolean)=>ids.filter(fn).map(name);
 const seen=new Set<string>();let components=0;
 for(const id of ids){
  if(seen.has(id))continue;
  const stack=[id];components++;
  while(stack.length){const u=stack.pop()!;if(seen.has(u))continue;seen.add(u);stack.push(...next.get(u)||[],...prev.get(u)||[]);}
 }
 const degree=new Map(ids.map(k=>[k,prev.get(k)?.size||0])),queue=ids.filter(k=>!degree.get(k));
 for(const id of queue)for(const to of next.get(id)||[]){const n=degree.get(to)!-1;degree.set(to,n);if(!n)queue.push(to);}
 const routes=ids.filter(id=>!prev.has(id)&&next.has(id)).slice(0,80).map(id=>{
  const path=[id];let stop='图示终点';
  while(next.has(path.at(-1)!)){
   const out=next.get(path.at(-1)!)!;
   if(out.size!==1){stop='分流，分别核实去向';break;}
   const dest=[...out][0];if(path.includes(dest)){stop='回路待核';break;}
   if(path.length>=80){stop='路径截断';break;}
   path.push(dest);if(prev.get(dest)!.size>1){stop='汇合，核实后续物料身份';break;}
  }
  const label=labels.get(id)!,input=edges.some(e=>e.kind==='投入'&&(e.start??e.from)===id);
  const material=materials.find(v=>v===label&&(input||!!nodes.length)||v+'验收'===label)||'';
  // Continue by segment, not as an assertion that the input survives mixing.
  const downstream:{from:string;to:string;refs:string[]}[]=[];
  const visited=new Set(path.slice(0,-1)),pending=[path.at(-1)!];
  while(pending.length&&downstream.length<80){
   const u=pending.shift()!;if(visited.has(u))continue;visited.add(u);
   for(const v of next.get(u)||[]){
    if(downstream.length>=80)break;
    const witness=witnesses.get(JSON.stringify([u,v]));
    downstream.push({from:name(u),to:name(v),refs:witness?.path||[witness?.locator||'']});
    if(!visited.has(v))pending.push(v);
   }
  }
  return {material,path:path.map(name),ids:path,stop,downstream};
 });
 return {components,cycle:queue.length!==ids.length,isolated:select(id=>!prev.has(id)&&!next.has(id)),splits:select(id=>(next.get(id)?.size||0)>1),joins:select(id=>(prev.get(id)?.size||0)>1),routes};
}
export function compareDirections(docs:{source:string;owner:string|null;needsReview:boolean;flow:{edges:Edge[]}}[]){
 const seen=new Map<string,{source:string;locator:string}>(),differences=[];
 for(const d of docs){
  if(!d.owner||d.needsReview)continue;
  for(const e of d.flow.edges){
   if(!e.locator||e.from===e.to||!['主线','工艺流程','生产流程','加工流程'].includes(e.kind||''))continue;
   const key=(a:string,b:string)=>JSON.stringify([d.owner,a,b]);
   const other=seen.get(key(e.to,e.from)),here={source:d.source,locator:e.locator};
   if(other&&other.source!==d.source&&differences.length<100)differences.push({other,here,from:e.from,to:e.to});
   if(!seen.has(key(e.from,e.to)))seen.set(key(e.from,e.to),here);
  }
 }
 return differences;
}
