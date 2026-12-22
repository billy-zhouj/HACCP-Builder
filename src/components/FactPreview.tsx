'use client';
import {useState} from 'react';
import {project,type Input,type Projection} from '@/lib/professional/facts';
import {previewReview,type Mark,type Marks} from '@/lib/professional/facts/review';

type Props={product:Input;tenant:string;plan:string};
export default function FactPreview(props:Props){
 if(process.env.NEXT_PUBLIC_R3_FACTS!=='1')return null;
 return <Preview {...props}/>;
}
function Preview({product,tenant,plan}:Props){
 const [open,setOpen]=useState(false);
 let report:Projection|undefined;
 if(open)try{
  report=project(product,{tenant,plan,product:product.id,scenario:'base'},'screen-v1');
 }catch{ /* Keep the R2 editor available when historic route references are invalid. */ }
 return <section className="my-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-slate-800">
  <button type="button" aria-expanded={open} className="font-semibold text-teal-800" onClick={()=>setOpen(!open)}>{open?'收起':'展开'}产品与物料核对 · 试用</button>
  {open&&(report?<Review key={JSON.stringify([report.scope,report.facts,report.edges])} report={report}/>:<p role="alert">未执行核对，请检查产品归属和工艺路线中的物料引用。原有编辑不受影响。</p>)}
 </section>;
}
function Review({report:r}:{report:Projection}){
 const [marks,setMarks]=useState<Marks>({});
 const result=previewReview(r,marks);
 const conflicts=new Set(r.facts.filter(f=>f.state==='conflict').map(f=>f.predicate.replace('矛盾','')+f.value));
 function picker(id:string,label:string){
  return <select aria-label={'核对'+label} className="rounded border bg-white p-1 text-xs" value={marks[id]??'defer'} onChange={e=>setMarks({...marks,[id]:e.target.value as Mark})}>
   <option value="defer">待核实</option><option value="accept">本次确认</option><option value="decline">不采纳</option>
  </select>;
 }
 return <div className="mt-2 space-y-3">
  <p className="text-xs">仅核对当前页面，不保存、不改变计划或危害分析。收起、切换产品、资料变化或刷新后重置。</p>
  <p>包装选项：{r.packaging.join(' / ')||'待核实'}　用途：{r.uses.join(' / ')||'待核实'}</p>
  <details><summary className="cursor-pointer">产品属性与原文来源</summary>
   {r.facts.filter(f=>f.subject===r.scope.product).map(f=>{
    const label=`${f.predicate}：${f.value??'待补充'}`;
    return <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1"><span>{label} <small>· {f.sources[0].locator}</small></span>
     {f.polarity==='positive'&&f.state==='inferred'&&!conflicts.has(f.predicate+f.value)?picker(f.id,label):f.state==='explicit'?'登记原文':f.polarity==='negative'?'否定表述':'待澄清'}</div>;
   })}
  </details>
  {r.materials.map(m=><div key={m.id} className="rounded bg-white p-2">
   <strong>{m.name}</strong> · {m.registered?'配方已登记':'非配方候选'} · {m.identity} / {m.role}
   {m.registered&&r.facts.filter(f=>f.subject===m.id&&f.predicate==='角色'&&f.state==='inferred').map(f=><div key={f.id} className="mt-1 flex justify-between gap-2"><span>按名称推测角色</span>{picker(f.id,m.name+'角色')}</div>)}
   {r.edges.filter(e=>e.from===m.id).map(e=><div key={e.id} className="mt-1 flex flex-wrap items-center justify-between gap-2">
    <span>{e.kind==='contact'?'接触':'投入或接收'} → {r.entities[e.to]}</span>{e.confirmed?'路线已登记':picker(e.id,m.name+r.entities[e.to])}</div>)}
  </div>)}
  <details><summary className="cursor-pointer">核对清单（{r.questions.length}）</summary><ul className="list-disc pl-5">{r.questions.map(q=><li key={q}>{q}</li>)}</ul></details>
  <p role="status" className="text-xs">本次确认 {result.decisions.filter(d=>d.choice==='accept').length} 项，不采纳 {result.decisions.filter(d=>d.choice==='decline').length} 项。推断不是已保存的企业结论。</p>
 </div>;
}
