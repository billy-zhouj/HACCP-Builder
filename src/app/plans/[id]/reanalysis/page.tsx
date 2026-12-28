'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {analyzeEvent,compareRecord,changeAreas,causes,fields,triggers,visibleFields,type ReanalysisInput,type EventReport} from '@/modules/reanalysis/reanalysis';

type Products=Parameters<typeof analyzeEvent>[1];
type Entry={id:string;createdAt:string;input:ReanalysisInput;report:EventReport};
const empty:ReanalysisInput={kinds:[],summary:'',date:'',productId:'',stepId:'',hazardId:'',details:{}};
const pages:Record<string,string>={vendors:'供应商',products:'产品描述',formulations:'配方','process-flow':'工艺流程','hazard-analysis':'危害分析','ccp-determination':'CCP 判定','preventive-controls':'预防控制措施',gmp:'配套模板库（原前提方案）',sops:'配套模板库（原运行 SOP）',recall:'召回计划'};
const box='mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm';
function Guidance({report,id}:{report:EventReport;id:string}){
  return <section className="my-4 rounded-lg bg-slate-50 p-4 text-sm leading-6">
    <h2 className="font-semibold">再分析建议 · {report.scope}</h2>
    {report.impacts && <section className="my-3 space-y-2">
      <h3 className="font-medium">原计划复核范围 · {report.impacts.length} 处</h3>
      {report.impacts.map(item=><article key={item.stepId} className="rounded border bg-white p-3">
        <strong>{item.direct?'直接复核':'关联待核'} · {item.step}</strong>
        <p>{item.reason}</p>
        <p className="text-slate-600">{item.hazards.length?'建议复核的原危害（非失控认定）：'+item.hazards.map(h=>h.description).join('、'):'仅定位工序，尚需逐条确认危害及控制措施。'}</p>
        <p>建议：{item.revision}</p>
      </article>)}
      <p className="text-sm text-slate-600">未列出的工序不等于不受影响。复核共线、返工和未记录的路径后，再决定保留、补证或修订。</p>
    </section>}
    <ol className="ml-5 list-decimal space-y-1">{report.advice.filter(a=>!report.impacts?.length||!a.startsWith('范围复核｜')).map((a,i)=><li key={i} className={i===0&&report.urgent?'font-medium text-red-800':''}>{a}</li>)}</ol>
    {!!report.gaps.length&&<p className="mt-3 text-amber-800">建议补充：{report.gaps.join('、')}</p>}
    <p className="mt-3">前往原计划核对（新窗口）：</p>
    <div className="flex flex-wrap gap-x-4">{report.links.map(slug=><Link key={slug} target="_blank" rel="noopener" className="text-brand-700 underline" href={`/plans/${id}/${slug}${slug==='hazard-analysis'&&report.productId?'?product='+encodeURIComponent(report.productId):''}`}>{pages[slug]}</Link>)}</div>
  </section>;
}
export default function Reanalysis({params}:{params:{id:string}}){
  return <Form key={params.id} id={params.id}/>;
}
function Form({id}:{id:string}){
  const url=`/api/plans/${id}`;
  const [products,setProducts]=useState<Products>([]);
  const [entries,setEntries]=useState<Entry[]>([]);
  const [writable,setWritable]=useState<boolean|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [e,set]=useState(empty);
  useEffect(()=>{
    let current=true;
    Promise.all([url,url+'/reanalysis'].map(async path=>{const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error();return r.json();}))
      .then(([plan,data])=>{if(current){setProducts(plan.products);setEntries(data.records);setWritable(data.writable);}})
      .catch(()=>{if(current)setMessage('未能读取计划或历史记录，请确认访问权限并刷新。');});
    return ()=>{current=false;};
  },[url]);
  if(writable===null)return <p>{message||'加载中…'}</p>;
  const p=products.find(x=>x.id===e.productId),s=p?.processSteps.find(x=>x.id===e.stepId);
  const report=e.kinds.length?analyzeEvent(e,products):null;
  const names=visibleFields(e.kinds);
  async function save(){
    setBusy(true);setMessage('');
    try{
      const details=Object.fromEntries(names.map(k=>[k,e.details[k]]));
      const change=e.kinds.includes('change');
      const payload={...e,details,area:change?e.area:undefined,stage:change?e.stage:undefined,term:e.kinds.includes('information')?e.term:undefined,cause:report?.urgent?e.cause:undefined};
      const r=await fetch(url+'/reanalysis',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const row=await r.json();
      if(!r.ok){setMessage(row.error||'保存失败');return;}
      setEntries(old=>[row,...old]);set(empty);setMessage('已保存至下方历史记录，原计划未改写。');
    }catch{setMessage('未能确认保存结果，请刷新核对历史记录。');}finally{setBusy(false);}
  }
  return <div className="space-y-4 text-sm text-slate-800">
    <h1 className="text-2xl font-bold">变更与再分析</h1>
    <p>选择触发情形即可预览建议。建议根据所选情形及当前计划生成，文字资料供团队研判，不自动认定原因或产品安全性。</p>
    <form onSubmit={ev=>{ev.preventDefault();void save();}}><fieldset disabled={busy} className="space-y-4">
      <legend className="font-semibold">发生了什么？（可多选）</legend>
      <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(triggers) as (keyof typeof triggers)[]).map(k=><label key={k} className="rounded border p-3"><input type="checkbox" checked={e.kinds.includes(k)} onChange={ev=>set({...e,kinds:ev.target.checked?[...e.kinds,k]:e.kinds.filter(x=>x!==k)})}/> {triggers[k]}</label>)}</div>
      {report?.urgent&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{report.advice[0]}</p>}
      <label className="block">事件摘要<input className={box} required maxLength={2000} value={e.summary} onChange={ev=>set({...e,summary:ev.target.value})}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>发生、获知或拟实施日期<input type="date" className={box} value={e.date} onChange={ev=>set({...e,date:ev.target.value})}/></label>
        <label>受影响产品<select className={box} value={e.productId} onChange={ev=>set({...e,productId:ev.target.value,stepId:'',hazardId:''})}><option value="">全计划 / 范围待界定</option>{products.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        {p&&<label>工序<select className={box} value={e.stepId} onChange={ev=>set({...e,stepId:ev.target.value,hazardId:''})}><option value="">不限工序</option>{p.processSteps.map((x,i)=><option key={x.id} value={x.id}>{i+1}. {x.name}</option>)}</select></label>}
        {s&&<label>原计划危害<select className={box} value={e.hazardId} onChange={ev=>set({...e,hazardId:ev.target.value})}><option value="">全部或新发现的危害</option>{s.hazards.map(x=><option key={x.id} value={x.id}>{x.description}</option>)}</select></label>}
      </div>
      {e.kinds.includes('change')&&<div className="grid gap-3 sm:grid-cols-2">
        <label>变更对象<select className={box} value={e.area??''} onChange={ev=>set({...e,area:(ev.target.value||undefined) as ReanalysisInput['area']})}><option value="">其他 / 待界定</option>{Object.keys(changeAreas).map(a=><option key={a}>{a}</option>)}</select></label>
        <label>实施状态<select className={box} value={e.stage??''} onChange={ev=>set({...e,stage:(ev.target.value||undefined) as ReanalysisInput['stage']})}><option value="">待确定</option><option>拟变更</option><option>已实施</option></select></label>
      </div>}
      {e.kinds.includes('information')&&<label className="block">单项危害名称（未选产品时检索全计划，不继承控制结论）<input className={box} maxLength={120} value={e.term??''} onChange={ev=>set({...e,term:ev.target.value})}/></label>}
      {report?.urgent&&<label className="block">初步原因假设<select className={box} value={e.cause??'尚未确定'} onChange={ev=>set({...e,cause:ev.target.value as ReanalysisInput['cause']})}>{Object.keys(causes).map(a=><option key={a}>{a}</option>)}</select></label>}
      {report&&names.map(k=><div key={k}>{k==='decision'&&<Guidance report={report} id={id}/>}<label>{fields[k]}<textarea rows={2} maxLength={2000} className={box} value={e.details[k]??''} onChange={ev=>set({...e,details:{...e.details,[k]:ev.target.value}})}/></label></div>)}
      {writable?<button disabled={!report||!e.summary.trim()} className="rounded bg-brand-600 px-4 py-2 text-white disabled:opacity-50">{busy?'保存中…':'保存再分析记录'}</button>:<p>当前账号可预览建议和查看历史，不能保存。</p>}
    </fieldset></form>
    <p role="status">{message}</p>
    <h2 className="border-t pt-4 text-lg font-semibold">历史记录（{entries.length}）</h2>
    {entries.map(row=><details className="rounded border p-3" key={row.id}>
      <summary className="cursor-pointer">{row.input.date||row.createdAt.slice(0,10)} · {row.input.summary} · {row.report.scope}</summary>
      <p className="my-2">{row.input.kinds.map(k=>triggers[k]).join('、')} · 保存于 {new Date(row.createdAt).toLocaleString('zh-CN')}</p>
      {visibleFields(row.input.kinds).map(k=>row.input.details[k]&&<p key={k} className="whitespace-pre-wrap break-words"><strong>{fields[k]}：</strong>{row.input.details[k]}</p>)}
      <p>{[row.input.area,row.input.stage,row.input.term,row.input.cause].filter(Boolean).join(' · ')}</p>
      <Guidance report={row.report} id={id}/>
      <section className="mb-3 rounded border p-3">
        <strong>保存时 → 本次页面加载时（所选范围，关联产品另核）</strong>
        {(()=>{const lines=compareRecord(row.report,row.input,products);return lines.length?lines.map((line,i)=><p key={i} className="whitespace-pre-wrap break-words">{line}</p>):<p>已比对字段未变化。修改计划后请刷新查看。</p>;})()}
      </section>
      <button type="button" disabled={busy} className="text-brand-700" onClick={()=>{if(e!==empty&&!window.confirm('替换当前未保存的输入？'))return; set(analyzeEvent(row.input,products)?row.input:{...row.input,productId:'',stepId:'',hazardId:''});setMessage('已载入历史内容，请核对当前范围。再次保存将追加记录。');window.scrollTo(0,0);}}>基于此记录补充再分析</button>
    </details>)}
  </div>;
}
