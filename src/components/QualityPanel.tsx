'use client';
import {useState} from 'react';
import {conditions,quality,subject,validLinks,type Quality,type Proof,type Route} from '@/modules/screening/qualityContext';
import {scopeOptions,scopeOptionLabel,type ScreenScope} from '@/domain/screening/screenContext';
import {pathways} from '@/lib/hazardPathways';

type Item={id:string;name:string};
type Product={id:string;updatedAt:string;qualityContext?:unknown;ingredients:Item[];processSteps:(Item&{hazards:(Parameters<typeof subject>[0]&{id:string})[]})[]};
const field='block w-full rounded border p-1.5';
function Pick({label,list,values,onChange}:{label:string;list:Item[];values:string[];onChange:(v:string[])=>void}){
 return <details><summary>{label}：{values.length} 项</summary>{list.map(x=><label key={x.id} className="block"><input type="checkbox" checked={values.includes(x.id)} onChange={e=>onChange(e.target.checked?[...values,x.id]:values.filter(id=>id!==x.id))}/> {x.name}</label>)}</details>;
}
export default function QualityPanel({product:p,url,reload}:{product:Product;url:string;reload:()=>Promise<void>}){
 const [q,set]=useState(()=>quality(p.qualityContext));
 const [version]=useState(p.updatedAt);
 const [msg,message]=useState('');const [busy,lock]=useState(false);
 const [step,select]=useState(p.processSteps[0]?.id??'');
 const s=p.processSteps.find(x=>x.id===step);
 const other=p.processSteps.map((x,i)=>({...x,name:`${i+1}. ${x.name}`})).filter(x=>x.id!==step);
 const route:Route=q.routes.find(r=>r.step===step)??{step,previous:[],inputs:[],rework:[],line:'',equipment:''};
 function change(patch:Partial<Route>){set({...q,routes:[...q.routes.filter(x=>x.step!==step),{...route,...patch}]});}
 async function save(){lock(true);try{
  const r=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,qualityContext:q})});
  if(!r.ok){message((await r.json()).error||'未保存');return;}
  await reload();message('已保存');
 }catch{message('未确认保存结果，请刷新核对。');}finally{lock(false);}}
 return <details className="mb-4 rounded border bg-white p-4 text-sm"><summary className="cursor-pointer font-medium">产品适用范围、实际路线与控制证据（选填）</summary>
 <fieldset disabled={busy} className="mt-3 space-y-3"><p>按产品保存下列所有工序，请在切换产品或修改原计划前保存。证据填写文件编号、批次或记录位置，不代表核验通过。</p>
 <label>实际用途<select className={field} value={q.use??''} onChange={e=>set({...q,use:e.target.value as Quality['use']})}><option value="">参考产品描述</option><option>即食</option><option>非即食</option></select></label>
 <label><input type="checkbox" checked={!!q.scope} onChange={e=>set({...q,scope:e.target.checked?{}:undefined})}/> 单独设置本产品监管范围（不继承企业默认值）</label>
 {q.scope&&<div className="grid gap-2 sm:grid-cols-2">{Object.entries(scopeOptions).map(([k,[name,...opts]])=><label key={k}>{name}<select className={field} value={q.scope?.[k as keyof ScreenScope]??''} onChange={e=>set({...q,scope:{...q.scope,[k]:e.target.value}})}><option value="">待核实</option>{opts.map(v=><option key={v} value={v}>{scopeOptionLabel(k as keyof typeof scopeOptions,v)}</option>)}</select></label>)}
 <label>评价日期<input className={field} type="date" value={q.scope.asOf??''} onChange={e=>set({...q,scope:{...q.scope,asOf:e.target.value}})}/></label>
 <label>适用依据及版本<input className={field} maxLength={1000} value={q.scope.basis??''} onChange={e=>set({...q,scope:{...q.scope,basis:e.target.value}})}/></label></div>}
 <label>当前工序<select className={field} value={step} onChange={e=>select(e.target.value)}>{p.processSteps.map((x,i)=><option key={x.id} value={x.id}>{i+1}. {x.name}</option>)}</select></label>
 {s&&<><Pick label="实际接收或投料（留空表示待核）" list={p.ingredients} values={route.inputs} onChange={inputs=>change({inputs})}/>
 <Pick label="直接上游（可多选）" list={other} values={route.previous} onChange={previous=>change({previous})}/>
 <Pick label="返工来源" list={other} values={route.rework} onChange={rework=>change({rework})}/>
 <label>生产线编号<input className={field} maxLength={500} value={route.line} onChange={e=>change({line:e.target.value})}/></label>
 <label>共用设备编号<input className={field} maxLength={500} value={route.equipment} onChange={e=>change({equipment:e.target.value})}/></label>
 <details><summary>专项工艺条件（未知请留空）</summary>{conditions.map(k=><label key={k} className="block">{k}<select className={field} value={route.facts?.[k]===undefined?'':String(route.facts[k])} onChange={e=>{const facts={...route.facts};if(e.target.value==='')delete facts[k];else facts[k]=e.target.value==='true';change({facts});}}><option value="">未核实</option><option value="true">是</option><option value="false">否</option></select></label>)}</details>
 {s.hazards.map(h=>{
  const proof:Proof=q.evidence.find(x=>x.hazard===h.id)??{hazard:h.id,pathway:'',procedure:'',execution:'',effect:'',validation:'',result:'',subject:subject(h)};
  function update(patch:Partial<Proof>){set({...q,evidence:[...q.evidence.filter(x=>x.hazard!==h.id),{...proof,...patch}]});}
  return <details key={h.id}><summary>控制证据 · {h.description}</summary>
  {proof.subject!==subject(h)&&<button type="button" onClick={()=>update({subject:subject(h),result:''})}>条件已变化，核对后重新关联并清空结果</button>}
  <label>发生途径<select className={field} value={proof.pathway} onChange={e=>update({pathway:e.target.value})}><option value="">待核</option>{pathways.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
  {(['procedure','execution','validation','effect'] as const).map((k,i)=><label key={k}>{['程序及适用范围','执行记录','能力确认依据','效果验证记录'][i]}<input className={field} maxLength={500} value={proof[k]} onChange={e=>update({[k]:e.target.value})}/></label>)}
  <label>企业自评<select className={field} value={proof.result} onChange={e=>update({result:e.target.value as Proof['result']})}><option value="">待核实</option><option>符合预期</option><option>异常</option><option>冲突</option></select></label></details>;
 })}</>}
 {!validLinks(q,p)&&<p>请核对已删除条目、重复路线或循环；回流请单列为返工。<button type="button" onClick={()=>set({...q,routes:q.routes.filter(r=>validLinks({...q,routes:[r],evidence:[]},p)),evidence:q.evidence.filter(e=>validLinks({...q,routes:[],evidence:[e]},p))})}>从草稿移除无效关联</button></p>}
 <button type="button" className="rounded bg-brand-700 px-3 py-2 text-white" onClick={save}>保存本产品设置</button><span role="status">{msg}</span></fieldset></details>;
}
