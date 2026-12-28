'use client';
import {useState} from 'react';
import {projectFamily} from '@/modules/professional/facts/family';
import type {Part} from '@/modules/professional/facts/composition';

function Children({part}:{part:Part}){
 if(!part.children.length)return null;
 return <ul className="ml-3 border-l pl-3 text-xs">{part.children.map((c,i)=><li key={i}>{c.name} · {c.identity??'待核实'}{c.allergen&&` · ${c.allergen}候选`}<Children part={c}/></li>)}</ul>;
}
export function FamilyPreview({products,plan,tenant}:{products:Input[];plan:string;tenant:string}){
 const [open,setOpen]=useState(false);
 if(process.env.NEXT_PUBLIC_R3_FACTS!=='1'||products.length<2)return null;
 return <section className="my-3 rounded border bg-white p-3 text-sm">
  <button type="button" aria-expanded={open} className="font-semibold text-teal-800" onClick={()=>setOpen(!open)}>产品族核对 · 配方致敏来源与共性问题 {open?'收起':'展开'}</button>
  {open&&<FamilyTable key={JSON.stringify([tenant,plan,products])} products={products} plan={plan} tenant={tenant}/>}
 </section>;
}
function FamilyTable({products,plan,tenant}:{products:Input[];plan:string;tenant:string}){
 const [excluded,setExcluded]=useState<string[]>([]),[packagingType,setPackaging]=useState('');
 let family;
 try{family=projectFamily(products.filter(p=>!excluded.includes(p.id)),{plan,tenant,scenario:'base'},'screen-v2',{packagingType});}
 catch{return <p role="alert">请核实产品和工艺路线引用后重试。</p>;}
 const {rows,groups,queue}=family;
 return <div className="mt-3 space-y-3">
  <p>勾选本次对照产品。仅作临时核对，不保存、不默认共线。空白或“—”不证明不含，交叉接触需另查设备和转产记录。</p>
  <div className="flex flex-wrap gap-3">{products.map(p=><label key={p.id}><input type="checkbox" checked={!excluded.includes(p.id)} onChange={e=>setExcluded(e.target.checked?excluded.filter(id=>id!==p.id):[...excluded,p.id])}/> {p.name}</label>)}</div>
  <label>共用包装建议（仅供未填产品核实） <input className="rounded border p-1" value={packagingType} onChange={e=>setPackaging(e.target.value)}/></label>
  <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs"><thead><tr>{['产品名称','包装选项','企业登记',...groups.map(g=>g+'候选')].map(g=><th className="p-2" key={g}>{g}</th>)}</tr></thead>
   <tbody>{rows.map(r=><tr className="border-t" key={r.id}><td>{r.name}{r.missingRecipe?' · 缺配方':''}</td><td>{r.packaging.join('、')||(r.proposed.packagingType?'建议：'+r.proposed.packagingType:'待核实')}</td><td>{r.declared.map(x=>x.name+'：'+x.type).join('、')||'—'}</td>{groups.map(g=><td className="p-2" key={g}>{[...new Set(r.allergens.filter(a=>a.group===g).map(a=>a.origin+(a.conflict?'待核实':'')))].join('/')||'—'}</td>)}</tr>)}</tbody></table></div>
  <details><summary className="cursor-pointer">合并核对清单 · {queue.length} 组（逐产品 {rows.reduce((n,r)=>n+r.questions,0)} 项）</summary>{queue.map(q=><div className="border-t py-2" key={q.text}>{q.text}<div className="text-xs text-slate-600">{q.ids.length===rows.length?'全部所选产品':rows.filter(r=>q.ids.includes(r.id)).map(r=>r.name).join('、')}</div></div>)}</details>
 </div>;
}
import {project,type Input,type Projection} from '@/modules/professional/facts';
import {previewReview,type Mark,type Marks} from '@/modules/professional/facts/review';

type Props={product:Input;tenant:string;plan:string};
export default function FactPreview(props:Props){
 if(process.env.NEXT_PUBLIC_R3_FACTS!=='1')return null;
 return <Preview key={JSON.stringify([props.plan,props.tenant,props.product])} {...props}/>;
}
function Preview({product,tenant,plan}:Props){
 const [open,setOpen]=useState(false);
 const [extra,setExtra]=useState({indicators:'',analysisConsumer:'',serving:'',packageDetails:''});
 let report:Projection|undefined;
 if(open)try{
  report=project({...product,...Object.fromEntries(Object.entries(extra).filter(([,v])=>v.trim()))},{tenant,plan,product:product.id,scenario:'base'},'screen-v3');
 }catch{ /* Keep the R2 editor available when historic route references are invalid. */ }
 return <section className="my-3 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-slate-800">
  <button type="button" aria-expanded={open} className="font-semibold text-teal-800" onClick={()=>setOpen(!open)}>{open?'收起':'展开'}产品与物料核对 · 试用</button>
  {open&&<details><summary>补充核对依据（临时输入，刷新或切换后清空）</summary>{(['indicators','analysisConsumer','serving','packageDetails'] as const).map((k,i)=><label className="block py-1" key={k}>{['营养及标志性成分指标','危害分析采用的人群','食用量原文','包装组件清单'][i]} <input className="rounded border p-1" value={extra[k]} onChange={e=>setExtra({...extra,[k]:e.target.value})}/></label>)}</details>}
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
  {r.components.length>0&&<p>组件候选：{r.components.map(x=>x.type+' · '+x.role).join('；')}</p>}
  {r.issues.map(x=><p className="rounded border border-amber-300 bg-white p-2" key={x.text}>{x.text}</p>)}
  <details><summary className="cursor-pointer">产品属性与原文来源</summary>
   {r.facts.filter(f=>f.subject===r.scope.product).map(f=>{
    const label=`${f.predicate}：${f.value??'待补充'}`;
    return <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1"><span>{label} <small>· {f.sources[0].locator}</small></span>
     {f.polarity==='positive'&&f.state==='inferred'&&!conflicts.has(f.predicate+f.value)?picker(f.id,label):f.state==='explicit'?'登记原文':f.polarity==='negative'?'否定表述':'待澄清'}</div>;
   })}
  </details>
  {r.materials.map(m=><div key={m.id} className="rounded bg-white p-2">
   <strong>{m.name}</strong> · {m.registered?'配方已登记':'非配方候选'} · {m.identity} / {m.role}
   {r.profilesByMaterial.filter(x=>x.id===m.id).map(x=><div className="text-xs text-slate-600" key={x.id}>{x.path.join(' / ')} {x.states.join('、')} {x.species} {x.functions.length>0&&`· 功能候选：${x.functions.join('、')}`} {x.conflict&&' · 登记与推断冲突'}</div>)}
   {r.constituents.filter(x=>x.material===m.id).map((x,i)=><p key={i}>成分线索：{x.component} · {x.indirect?'复合带入':'一级物料'}，含量待核实</p>)}
   {r.composition.filter(c=>c.id===m.id&&c.part.children.length>0).map(c=><div key={c.id}>括注子成分候选（不等于直接投料）<Children part={c.part}/></div>)}
   {r.allergens.filter(a=>a.material===m.id).map(a=><p key={a.source}>致敏来源候选：{a.group} · {a.origin}{a.conflict?' · 登记未勾选，请核实':''}</p>)}
   {m.registered&&r.facts.filter(f=>f.subject===m.id&&f.predicate==='角色'&&f.state==='inferred').map(f=><div key={f.id} className="mt-1 flex justify-between gap-2"><span>按名称推测角色</span>{picker(f.id,m.name+'角色')}</div>)}
   {r.edges.filter(e=>e.from===m.id).map(e=><div key={e.id} className="mt-1 flex flex-wrap items-center justify-between gap-2">
    <span>{e.kind==='contact'?'接触':'投入或接收'} → {r.entities[e.to]}</span>{e.confirmed?'路线已登记':picker(e.id,m.name+r.entities[e.to])}</div>)}
  </div>)}
  <details><summary className="cursor-pointer">核对清单（{r.questions.length}）</summary><ul className="list-disc pl-5">{r.questions.map(q=><li key={q}>{q}</li>)}</ul></details>
  <p role="status" className="text-xs">本次确认 {result.decisions.filter(d=>d.choice==='accept').length} 项，不采纳 {result.decisions.filter(d=>d.choice==='decline').length} 项。推断不是已保存的企业结论。</p>
 </div>;
}
