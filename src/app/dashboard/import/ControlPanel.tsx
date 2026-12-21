'use client';
import {useState} from 'react';
import {refer} from '../../../lib/controlReferral';
import {matchControl,matrix} from '../../../lib/controlMatrix';
import {controlTerms} from '../../../lib/controlTerms';
import {terms} from '../../../lib/hazardTerms';

type Cell={at:string;raw:string;heading:string;hold:string|null};
const labels=['危害','显著性或发生可能性','理由','措施','控制点标识'];
const options=[Array.from(new Set(matrix.map(r=>r.hazard))).map(id=>[id,terms.find(t=>t.id===id)?.name??id]),Array.from(new Set(matrix.map(r=>r.pathway))).map(p=>[p,p]),controlTerms.map(t=>[t.code,t.name])];
export default function ControlPanel({cells,blocked}:{cells:Cell[];blocked:boolean}){
 const [values,set]=useState<string[]>(Array(8).fill(''));
 const [hazard,assessment,basis,measure,classification]=values.slice(0,5).map(at=>cells.find(c=>c.at===at)?.raw??'');
 const [h,p,m]=values.slice(5);
 const used=values.slice(0,5).filter(Boolean);
 const duplicate=new Set(used).size!==used.length;
 const r=refer({hazard,assessment:[assessment],basis,measure,classification});
 const match=h&&p&&m&&measure&&hazard&&r.flag!==null&&!r.noInheritance?matchControl(h,p,m):null;
 const message=[...r.reasons,match?`${h} / ${p} / ${m}：${match.status} · ${match.reason}`:''].filter(Boolean).join('；');
 return <details className="rounded-lg border border-teal-200 p-3">
  <summary className="cursor-pointer font-semibold text-teal-800">专业复核 · 同行送审与措施匹配</summary>
  <p>历史授权：M0-B 规则及知识基线已批准，仅限原适用范围。当前为辅助预览，未完成企业盲测，未放行自动判定。</p>
  {blocked?<p>模板、示例或受限原文不参与试算。</p>:<>
   <p className="my-2">先选同一行的原文列，再手动指定候选编码。仅作复核提示，不判定合规或有效。切换原文后重置。</p>
   <div className="grid gap-2 sm:grid-cols-2">{[...labels,'危害编码','途径编码','措施编码'].map((label,i)=><label key={label}>{label}
    <select className="w-full rounded border p-1" value={values[i]} onChange={e=>{const value=e.target.value;set(prev=>prev.map((v,j)=>j===i?value:i<5&&j>=5?'':v));}}>
     <option value="">未指定</option>
     {i<5?cells.map(c=><option key={c.at} value={c.at} disabled={!!c.hold||!c.raw.trim()}>{c.at} · {c.heading} · {c.raw.slice(0,55)}</option>):options[i-5].map(([id,name])=><option value={id} key={id}>{name}</option>)}
    </select></label>)}</div>
   <p aria-live="polite" className="my-2 break-words">{duplicate?'不同字段不能重复使用同一列':`${r.flag===null?'待补证':r.flag?'建议送审':'未触发专项送审'} · ${message}`}</p>
   {!duplicate&&message&&hazard&&<button type="button" className="rounded border px-2 py-1" onClick={e=>{
    const field=e.currentTarget.form?.elements.namedItem('reason');
    if(field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement){const note=`[待复核 ${values.slice(0,5).map((v,i)=>v?labels[i]+':'+v:'').filter(Boolean).join(' ')}] ${message}`;
     if(!field.value.includes(note))field.value=[field.value,note].filter(Boolean).join('\n');field.focus();}
   }}>追加至核对理由（需人工保存）</button>}
  </>}
 </details>;
}
