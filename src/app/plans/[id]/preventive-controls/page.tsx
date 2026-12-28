"use client";

import { useEffect, useState } from 'react';
import ProductSelector from '@/components/ProductSelector';
import { controlWarnings, legacyMonitoring, modeFor, modeNames, modes, taskNames, tasksFor, type ControlFields, type MonitoringTask } from '@/domain/screening/planControls';
import { controlLabels, evaluateDecisionTree, toAnswers } from '@/domain/ccp/ccpDecisionTree';

type Hazard = ControlFields & { id:string; description:string; correctionAction:string|null; verificationProcedure:string|null };
type Product = {id:string;name:string;processSteps:{id:string;order:number;name:string;hazards:Hazard[]}[]};
const empty = ():MonitoringTask => ({target:'',method:'',frequency:'',owner:'',record:''});
const fields = {controlMethod:'控制措施', criticalLimit:'关键限值', actionCriterion:'行动准则', otherCriterion:'管理要求', correctionAction:'纠正措施及受影响产品处置', verificationProcedure:'验证活动'};
const input = 'mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm';

function ControlEditor({hazard,url}:{hazard:Hazard;url:string}) {
  const [draft,setDraft]=useState(hazard);
  const [tasks,setTasks]=useState(()=>tasksFor(hazard));
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [converted,setConverted]=useState(false);
  const old=legacyMonitoring(draft);
  const preview={...draft,monitoringTasks:old && !converted ? null : tasks};
  const mode=modeFor(draft);
  const tree=evaluateDecisionTree(toAnswers(draft)).controlStatus;
  const criterion=mode==='CCP'?'criticalLimit':mode==='OPRP'?'actionCriterion':mode==='PENDING'?null:'otherCriterion';
  async function save(){
    setBusy(true);
    try {
      const patch={managementMode:draft.managementMode, ...Object.fromEntries((Object.keys(fields) as (keyof typeof fields)[]).map(k=>[k,draft[k]??''])),
        ...(old && !converted ? {} : {monitoringTasks:tasks})};
      const res=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});
      if(!res.ok) throw new Error((await res.json()).error || '请重试');
      if (converted) setDraft({...draft,monitoringTasks:tasks});
      setMessage('已保存');
    } catch(error){setMessage('未保存：'+(error instanceof Error?error.message:'请重试'));}
    finally {setBusy(false);}
  }
  return <fieldset disabled={busy} className="my-4 rounded-lg border bg-white p-4 text-sm" onChange={()=>setMessage('修改尚未保存')}>
    <legend className="px-2 font-semibold">{hazard.description}</legend>
    <p>判断树提示：{controlLabels[tree]}</p>
    <label>管理方式（企业选择）<select className={input} value={draft.managementMode??'AUTO'} onChange={e=>setDraft({...draft,managementMode:e.target.value})}>
      {modes.map(k=><option key={k} value={k}>{modeNames[k]}</option>)}
    </select></label>
    <p className="my-2 text-slate-600">当前：{modeNames[mode]}。切换分类会保留原判据，但不将其用于其他分类。</p>
    <div className="grid gap-3 sm:grid-cols-2">{(Object.keys(fields) as (keyof typeof fields)[]).map(k=>{
      if(['criticalLimit','actionCriterion','otherCriterion'].includes(k) && k!==criterion) return draft[k] ? <p key={k}>非当前判据 · {fields[k]}：{draft[k]}</p>:null;
      return <label key={k}>{fields[k]}<textarea className={input} value={draft[k]??''} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>;
    })}</div>
    {old && <div className="my-2 bg-amber-50 p-2">{old}<p>核对后再录入活动。切换后新活动替代旧版展示，不自动猜测原文含义。</p>
      <label><input type="checkbox" checked={converted} onChange={e=>{setConverted(e.target.checked);if(e.target.checked&&!tasks.length)setTasks([empty()]);}}/> 使用结构化活动</label></div>}
    {(!old||converted) && <>{tasks.map((t,i)=><div key={i} className="my-2 grid gap-2 rounded bg-slate-50 p-3 sm:grid-cols-3">
      {(Object.keys(taskNames) as (keyof MonitoringTask)[]).map(k=><label key={k}>活动 {i+1} · {taskNames[k]}<input className={input} maxLength={2000} value={t[k]} onChange={e=>setTasks(tasks.map((v,j)=>j===i?{...v,[k]:e.target.value}:v))}/></label>)}
      <button onClick={()=>{setTasks(tasks.filter((_,j)=>j!==i));setMessage('修改尚未保存');}}>移除此活动</button>
    </div>)}<button className="my-3 text-brand-700" disabled={tasks.length>=30} onClick={()=>{setTasks([...tasks,empty()]);setMessage('修改尚未保存');}}>＋ 添加监控活动</button></>}
    <p className="text-amber-800">{controlWarnings(preview).join('；')}</p>
    <button className="mr-3 mt-3 rounded bg-slate-800 px-4 py-2 text-white" onClick={save}>保存本项</button><span role="status">{busy?'正在保存…':message}</span>
  </fieldset>;
}

export default function PreventiveControlsPage({params}:{params:{id:string}}){
  const [products,setProducts]=useState<Product[]>([]);
  const [id,setId]=useState<string|null>(null);
  const [notice,setNotice]=useState('加载中…');
  useEffect(()=>{fetch(`/api/plans/${params.id}`).then(r=>{if(!r.ok)throw Error();return r.json();}).then(p=>{setProducts(p.products);setId(p.products[0]?.id??null);setNotice('');}).catch(()=>setNotice('读取失败，请刷新重试'));},[params.id]);
  if(notice)return <p>{notice}</p>;
  return <div><h1 className="text-2xl font-bold">控制措施与监控计划</h1>
    <p className="my-3 text-sm">可直接填写，不必先完成判断树。传统 HACCP 使用 CCP，适用 ISO 22000 时可选 OPRP，工艺预防控制单独列示。切换产品或离开前请保存本项。</p>
    <ProductSelector products={products} activeProductId={id} onSelect={setId}/>
    {products.filter(p=>p.id===id).map(p=>p.processSteps.map(s=><section key={s.id}><h2 className="mt-4 font-semibold">{s.order}. {s.name}</h2>
      {!s.hazards.length && <p>尚无危害记录，可在危害分析中添加。</p>}
      {s.hazards.map(h=><ControlEditor key={h.id} hazard={h} url={`/api/plans/${params.id}/products/${p.id}/process-steps/${s.id}/hazards/${h.id}`}/>)}</section>))}
  </div>;
}
