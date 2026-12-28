'use client';
import {useState,useEffect} from 'react';

import type {ContextLine} from '@/modules/professional/facts/structure';
type Block={locator:string;text:string;context?:ContextLine};
function describe(c?:ContextLine){return c?[c.role,c.section,c.table,c.row&&`行：${c.row}`,c.column&&`列：${c.column}`,c.headerAt,c.hold].filter(Boolean).join(' · '):'';}
type Claim={context?:ContextLine;origin?:{method:string;labelAt:string};predicate:string;value:string;quote:string;locator:string;decision?:string;reference:boolean};
import type {Passage} from '@/modules/professional/facts/passages';
type Item={excerpts?:number;stats?:{prompts:number;sections:number;toc:number;tables:number;headers:number;linked:number};id:string;series:string;revision:number;product:string|null;current:boolean;eligible:boolean;count:number;claims:Claim[];source:{title:string;kind:string;sha256:string};status:string;issues:string[]};
import type {buildObjects} from '@/modules/professional/facts/objects';
import type {initialDraft} from '@/modules/professional/facts/initialDraft';
import type {InfoBundle,InfoItem,AssessmentItem} from '@/modules/professional/facts/infoIdentity';
type Draft=ReturnType<typeof initialDraft>;
type SavedRow={id:string;subject:string;conclusion:string;inputDigest:string;createdAt:string;stale:boolean;engine:string};
function InfoPanel({info,mode,writable,planId,run}:{info:InfoBundle;mode:Intent;writable:boolean;planId:string;run:(fn:()=>Promise<void>)=>Promise<void>}){
 const [saved,setSaved]=useState<SavedRow[]>([]),[openKind,setOpenKind]=useState<string>('');
 const url=`/api/plans/${planId}/assessments`;
 useEffect(()=>{let alive=true;fetch(url,{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{if(alive&&d?.saved)setSaved(d.saved);}).catch(()=>{});return()=>{alive=false;};},[url,info.inputDigest]);
 const countBy=(list:InfoItem[],kind:string)=>list.filter(x=>x.kind===kind).length;
 const group=(title:string,list:InfoItem[],judgment:boolean)=><section className="rounded-xl border border-slate-200 p-4 space-y-2">
  <h3 className="font-semibold">{title} · {list.length} 条</h3>
  <div className="flex flex-wrap gap-2 text-xs">{[...new Set(list.map(x=>x.kind))].map(k=><button key={k} className="rounded bg-slate-100 px-2 py-1 text-teal-800" onClick={()=>setOpenKind(openKind===judgment+'-'+k?'':judgment+'-'+k)}>{k} {list.filter(x=>x.kind===k).length}</button>)}</div>
  {list.slice(0,60).filter(x=>!openKind||openKind===judgment+'-'+x.kind).map(x=><div key={x.id} className="border-t py-2">
   <p><b>{x.kind}</b>{x.code?` · ${x.code}`:''} · {x.subject}{judgment&&mode==='UPDATE'&&<span className="ml-2 rounded bg-amber-100 px-1 text-xs text-amber-900">需重评</span>}{!judgment&&<span className="ml-2 text-xs text-teal-700">事实候选</span>}</p>
   <p className="text-slate-700">{x.value.length>200?x.value.slice(0,200)+'…':x.value}</p>
   <p className="text-xs text-slate-500">{x.locator} · {x.series} V{x.revision} · {x.note}</p>
  </div>)}
  {list.length>60&&<p className="text-xs text-slate-500">共 {list.length} 条，此处显示前 60 条；可点击上方类别筛选或按原文定位核查。</p>}
 </section>;
 return <section className="space-y-4 rounded-xl border border-indigo-200 p-4">
  <div><h2 className="font-semibold">三类信息身份分离 · B2-4</h2><p className="text-xs text-slate-600">客观事实、企业原有判断与系统专业判断分开建模与展示。系统判断不含企业采纳标记，输入变化会标记旧快照过期。</p></div>
  {group('客观事实（ENTERPRISE_FACT）',info.facts,false)}
  <section className="space-y-2 rounded-xl border border-amber-200 p-4">
   <p className="text-sm font-medium text-amber-900">{mode==='CREATE'?'原资料原有判定 · 新建不继承（只读参考，不进入草稿或导出批次）':mode==='REVIEW'?'原判断还原 · 供独立审查对照（不修改原计划）':'基准原判断 · 保留对照并标识需重评（不覆盖原版）'}</p>
   <p className="text-xs text-slate-600">CCP 判定 {countBy(info.judgments,'CCP判定')} · OPRP 判定 {countBy(info.judgments,'OPRP判定')} · 关键限值 {countBy(info.judgments,'关键限值')} · 工序 CCP 标注 {countBy(info.judgments,'工序CCP标注')}</p>
  </section>
  {group('企业原有判断明细（ENTERPRISE_JUDGMENT · adoptable=false）',info.judgments,true)}
  <section className="space-y-3 rounded-xl border border-teal-200 p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">系统专业判断（SYSTEM_ASSESSMENT） · {info.assessments.length} 项</h3>
    {writable&&<button className="rounded bg-teal-800 px-3 py-1 text-xs text-white" onClick={()=>run(async()=>{await request(url,{method:'POST',body:'{}',headers:{'content-type':'application/json','x-evidence':'C5'}});const d=await request(url);setSaved(d.saved);})}>保存当前系统核对快照</button>}
   </div>
   {info.assessments.map((a:AssessmentItem,i:number)=><div key={i} className="rounded border p-3">
    <p className="font-medium">{a.subject} <span className="text-xs font-normal text-teal-800">adopted=false · 引擎 {a.engine}</span></p>
    <p className="my-1">{a.conclusion}</p>
    <p className="text-xs text-slate-500">输入摘要 {a.inputDigest.slice(0,16)}… · 依据事实 {a.basedOn.length} 项 · 对照原判断 {a.comparedWith.length} 项</p>
    <details><summary className="cursor-pointer text-xs text-teal-800">查看核对明细（含原文定位）</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap bg-slate-50 p-2 text-xs">{JSON.stringify(a.report,null,2).slice(0,12000)}</pre></details>
   </div>)}
   {!!saved.length&&<details><summary className="cursor-pointer font-medium">已保存的系统核对快照（{saved.length}）</summary>{saved.slice(0,10).map(s=><div key={s.id} className="border-t py-2 text-xs"><b>{s.subject}</b> · {new Date(s.createdAt).toLocaleString()} · {s.stale?<span className="text-amber-800">输入已变化，此快照已过期</span>:<span className="text-teal-800">与当前输入一致</span>}<p>{s.conclusion}</p></div>)}</details>}
  </section>
 </section>;
}
function FlowCheck({review:r}:{review:Draft['documents'][number]['drawing']['textReview']}){
 if(!r.components)return null;
 return <div className="my-2 border-l-2 border-teal-600 pl-3">
  <p>独立片段 {r.components} · {r.cycle?'存在回路，请核实返工或箭头方向':'未检出回路'} · 孤立项：{r.isolated.join('、')||'无'}</p>
  <p>分流：{r.splits.join('、')||'未识别'} · 汇合：{r.joins.join('、')||'未识别'}</p>
  {r.routes.map((v,i)=><div key={i}><p>{v.material?`同名物料线索：${v.material}`:'起点路径'} · {v.path.join(' → ')} · {v.stop}</p>
   {!!v.downstream.length&&<details><summary>后续图示去向（最多80段，不代表物料身份延续）</summary>{v.downstream.map((e,j)=><p key={j}>{e.from} → {e.to} · {e.refs.join(' / ')}</p>)}</details>}</div>)}
 </div>;
}
function DraftPanel({draft}:{draft:Draft}){
 const [selected,select]=useState<string[]>([]);
 const chosen=draft.batch.filter(x=>selected.includes(x.key));
 function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:draft.version,plan:draft.plan,status:draft.status,batch:chosen},null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='计划初始化草稿.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <section className="space-y-3 rounded-xl border border-teal-300 p-4">
  <h2 className="font-semibold">从资料建立草稿 · {draft.products.length} 个产品候选</h2>
  <p>只读取未指定产品的现行资料。勾选仅用于导出名称、规格、配方和出处，不写入计划。参数不是关键限值。</p>
  {(draft.materials.length>0||draft.packagingMaterials.length>0)&&<p>非配方物料候选：原料 {draft.materials.length} 项（{draft.materials.join('、')||'无'}）；包装材料 {draft.packagingMaterials.length} 项（{draft.packagingMaterials.join('、')||'无'}）。仅作候选，未经核实不进入导出批次。</p>}
  <div className="flex gap-4"><button onClick={()=>select(draft.batch.map(x=>x.key))}>全选可导出项（{draft.batch.length}）</button><button onClick={()=>select([])}>清空选择</button><button className="text-teal-800 disabled:opacity-50" disabled={!chosen.length} onClick={download}>导出所选草稿 JSON（{chosen.length}）</button></div>
  {draft.products.map(p=><div key={p.key} className="border-t pt-2">
   <label><input type="checkbox" disabled={!!p.holds.length} checked={!p.holds.length&&selected.includes(p.key)} onChange={e=>select(e.target.checked?[...selected,p.key]:selected.filter(k=>k!==p.key))}/> {p.name} · {p.spec||'规格未绑定'}</label>
   <span className="text-amber-800"> {p.holds.join('；')}</span>
   {p.recipes.map((r,i)=><details key={i}><summary>{r.items.length} 项 · {r.series} V{r.revision} · {r.locator}</summary>{r.items.join('、')}<p>原文：{r.quote}</p>{r.refs.map(x=><p key={x.locator}>{x.locator} {x.quote}</p>)}</details>)}
   {p.aliases.map((a,i)=><p key={i}>名称线索：{a.name} · {a.locator}（未合并）</p>)}
   {p.parameters.map((x,i)=><p key={i}>{x.quote} · {x.series} V{x.revision} · {x.locator}</p>)}
  </div>)}
  {draft.directionDifferences.map((v,i)=><p key={i}>同范围主线方向待核：{v.from} → {v.to}（{v.here.source} {v.here.locator}），另一文件方向相反（{v.other.source} {v.other.locator}）。</p>)}
  {draft.documents.map(d=><details key={d.source}><summary>{d.title} · {d.range.level} · {d.steps.length} 道工序 · {d.management.length} 条管理摘录</summary>
   {d.referenceOnly&&<p>资料性质待核，仅展示独立线索，不并入其他文件的产品或导出批次。</p>}
   {d.clues.map(x=><p key={x.locator}>{x.locator} · {x.quote}</p>)}
   <p>{d.owner?'参数归属候选':'未分配参数或共用工艺'}；制度不代表执行。</p>
   <details><summary>原文与管理摘录</summary>{[...d.range.places,...d.range.production,...d.range.general,...d.specs,...d.steps,...d.peers,...d.flow.edges,...d.parameters,...d.management].map((x,i)=><p key={i}>{x.locator} · {x.quote}</p>)}</details>
   <details><summary>工艺图与描述核对 · 连接候选 {d.drawing.charts.reduce((sum,c)=>sum+c.edges.length,0)+d.drawing.pages.reduce((s,p)=>s+(p.vector?.edges.length||0)+(p.image?.edges.length||0),0)} 条</summary>
   {!!d.drawing.sheets.length&&<details><summary>图示、工艺描述与表格同名对照</summary><p>按文件逐项核对，仅提取已识别的 Word 表头首列。未匹配不代表遗漏或不是关键控制点。</p>{d.drawing.sheets.map(x=><div className="border-t py-1" key={x.label}><b>{x.label}</b> · {x.onDiagram?'图中有':'图中无同名项'} · 描述：{x.descriptions.join('、')||'未匹配'}{x.cells.map(c=><p key={c.locator}>{c.kind} · {c.quote} · {c.locator}（表头 {c.header}）</p>)}</div>)}</details>}
   <FlowCheck review={d.drawing.textReview}/>
   {d.drawing.pages.map(p=><div key={p.page}><p>{p.derived?'Word 自动还原版面':'PDF'} 第{p.page}页：图片 {p.images}，绘图路径 {p.paths}。请与原图核对。</p>
   {p.derived&&<details><summary>原件定位 · {p.derived.heading}</summary>{p.derived.refs.map(x=><p key={x.label}>{x.label} · {x.locator}</p>)}<p className="break-all">版面副本 SHA-256：{p.derived.sha256}</p></details>}
   {p.image&&<><FlowCheck review={p.image.review}/><p>文字识别仅供核对，不导入控制参数。隔离 {p.image.held.length} 条非工序或不确定连接。</p>
   {p.image.edges.map(e=><p key={e.locator}>{e.from} → {e.to} · {e.aligned?'两端有同名描述':'端点名称待核'} · {e.locator}</p>)}
   {p.image.nodes.filter(n=>n.related.length).map(n=><p key={n.id}>{n.id} · {n.label}：可能对应 {n.related.join('、')}（仅名称线索，未合并）</p>)}
   <details><summary>查看全部识别框及隔离关系</summary>{p.image.nodes.map(n=><p key={n.id}>{n.id} · {n.role} · {n.text} · 最低字符分 {n.score} · ({n.x},{n.y})</p>)}{p.image.held.map(a=><p key={a.id}>未纳入路径：{a.from} → {a.to} · {a.id}</p>)}</details></>}
   {p.review&&<FlowCheck review={p.review}/>}
   {p.vector?.edges.map((e,i)=><p key={i}>{e.from} → {e.to} · {e.junction?'横线交汇推测，需确认 · ':''}{e.path.join(' / ')}</p>)}
   {!!p.vector?.unresolved.length&&<p>未归属线段：{p.vector.unresolved.join('、')}</p>}
   {p.raster&&<details><summary>图片框线 {p.raster.boxes.length} 个，箭头候选 {p.raster.links.length} 条。{p.image?'查看原始几何定位':'未识别框内文字，不作为工序。'}</summary>
   <p>原图 {p.raster.width} × {p.raster.height} 像素，坐标从左上角起算。</p>
   {p.raster.links.map(a=><p key={a.id}>{a.from} → {a.to} · {a.id}（{'tip' in a&&'direction' in a?`${a.direction} · 横坐标 ${a.x}–${a.tip}`:`向下 · 横坐标 ${a.x}`}，纵坐标 {a.y}–{a.bottom}）</p>)}</details>}</div>)}
   {!!d.drawing.lines&&<p>Word 直线对象 {d.drawing.lines} 个；未匹配的线段不推断流向。</p>}
   {d.drawing.charts.map(c=><div key={c.prefix}><b>{c.prefix} · 汇合 {c.joins.join('、')||'待核'} · 分流 {c.splits.join('、')||'待核'}</b>
   <FlowCheck review={c.review}/>
   {c.edges.map(e=><p key={e.locator}>{e.from} → {e.to} · {e.path.join(' / ')}（{e.start} → {e.end}）</p>)}
   <p>未连接线段：{c.unresolved.join('、')||'无'}</p><p>图中有、描述未找到同名项：{c.diagramOnly.join('、')||'无'}；描述有、图中未找到同名项：{c.descriptionOnly.join('、')||'无'}。请检查简称和拆分工序。</p></div>)}
   {d.actions.map((a,i)=><p key={i}>{a.name} · {a.parts.length>1?'分项待核：'+a.parts.map(v=>v.label+'（'+v.kinds.join('、')+'）').join('；'):a.kinds.join('、')} · {a.locator}</p>)}
   {d.inputs.map((e,i)=><p key={i}>投入：{e.from} → {e.to} · {e.matched?'文件内有同名配料':'物料待核'} · {e.locator}</p>)}
   {d.parameters.map((p,i)=><p key={i}>{p.step} · {p.device||'设备待核'} · {p.role} · {p.value} · {p.locator}</p>)}</details>
   <p>原计划设置参数对照（不导入）：{d.settings.length} 项；待核 {d.pending.length} 行</p>
   {d.settings.map((x,i)=><p key={i}>{x.product} · {x.spec||'规格未明示'} · {x.value} · {x.locator}</p>)}
   {d.pending.map(x=><p className="text-amber-800" key={x.locator}>{x.reason} · {x.locator} · {x.quote}</p>)}
   <p>分流：{d.flow.splits.join('、')||'未确定'}；汇合：{d.flow.joins.join('、')||'未确定'}；待核流向 {d.flow.unresolved.length} 处</p>
  </details>)}
 </section>;
}
import {intents,type Intent} from '@/domain/plan/planIntent';
type Data={sources:{source:string;role:string;groups:string[];series:string;revision:number}[];mode:Intent;baseline:null|{name?:string;at?:string;changed?:boolean;products?:number;unavailable?:boolean};draft:Draft|null;info?:InfoBundle;files:Item[];objects:ReturnType<typeof buildObjects>;writable:boolean;checks:{id:string;name:string;questions:string[];suggestions:{field:string;value:string}[]}[]};
const labels:Record<string,string>={formula:'产品名称及成分',packDescription:'包装描述',labeling:'标签说明',site:'生产地址',departments:'部门范围',productScope:'产品范围',externalProcess:'外部过程',duty:'岗位职责',compound:'复合配料',equipment:'设备设施',flow:'工艺流程',step:'工序',packMaterial:'包装材料',material:'原料名称',link_entry:'运行记录值',link_column:'表单字段',link_requirement:'必填要求',link_procedure:'程序名称',company:'企业名称',documentCode:'文件编号',effectiveDate:'生效日期',controlled:'受控状态',edition:'版本号',address:'企业地址',productName:'产品名称',description:'产品描述',shelfLife:'保质期',storage:'贮存条件',standard:'执行标准',scope:'适用范围',ingredients:'配料描述',manual:'管理手册',template:'参考模板',record:'记录',declaration:'声明候选',plan:'计划',foodCategory:'食品类别',packagingType:'包装方式',intendedConsumer:'消费人群',intendedUse:'预期用途',shelfLifeAndStorage:'保质期及贮存条件',process:'特殊过程',outsourcing:'外包过程',confirm:'已核对原文',dismiss:'已排除',pending:'待核实'};
function translate(s:string){return s.replace(/foodCategory|packagingType|intendedConsumer|intendedUse|shelfLifeAndStorage/g,k=>labels[k]);}
async function request(url:string,init?:RequestInit){
  const res=await fetch(url,{cache:'no-store',...init});
  const json=await res.json().catch(()=>null);
  if(!res.ok||!json)throw Error(json?.error||'读取失败，请检查登录状态和服务');
  return json;
}
export default function Evidence({params:{id}}:{params:{id:string}}){
  const base=`/plans/${id}`,url=`/api${base}/evidence`;
  const [data,set]=useState<Data>(),[message,msg]=useState('正在读取…'),[busy,lock]=useState(false);
  const [picked,pick]=useState<{id:string;items:Passage[]}>();
  const [filter,change]=useState('');
  const [replace,choose]=useState<Item>(),[view,open]=useState<{id:string;blocks:Block[]}>(),[query,search]=useState('');
  useEffect(()=>{let alive=true;set(undefined);choose(undefined);open(undefined);request(url).then(d=>{if(alive){set(d);msg('');}}).catch(e=>{if(alive)msg(e.message);});return()=>{alive=false;};},[url]);
  async function run(action:()=>Promise<void>){lock(true);msg('处理中…');try{await action();msg('');}catch(e){msg(e instanceof Error?e.message:'操作失败');}finally{lock(false);}}
  async function save(body:FormData|string){
    await request(url,{method:'POST',body,headers:{'x-evidence':'C5',...(typeof body==='string'?{'content-type':'application/json'}:{})}});
    set(await request(url));
  }
  const matches=view?.blocks.filter(b=>b.text.includes(query)||b.locator.includes(query)||describe(b.context).toLowerCase().includes(query.toLowerCase()))||[];
  return <section className="space-y-5 text-sm text-slate-800">
    {data&&<><h1 className="text-2xl font-semibold">{intents[data.mode].label} · {intents[data.mode].purpose}</h1>
      <p>{intents[data.mode].input}</p>
      {data.mode!=='CREATE'&&<p className="rounded-lg bg-teal-50 p-3">下方按三类信息身份分别还原事实、原有判断与系统核对；未识别不等于缺失，尚未生成{intents[data.mode].output}。</p>}
      {data.baseline&&(data.baseline.unavailable?<p>原计划不可访问，请核实权限。</p>:<p>基准引用：{data.baseline.name} · 当前 {data.baseline.products} 个产品 · 关联版本时间 {data.baseline.at}。仅引用，未复制快照。{data.baseline.changed?'原计划时间已变化，请复核。':''}</p>)}</>}
    <p>保存提取文本、原件摘要及核实历史，不保存原文件。核对仅表示原文相符，不代表已执行，也不改写正式计划。</p>
    {data?.mode==='CREATE'&&<nav className="flex gap-4 text-teal-800 underline"><a href={base+'/facility'}>填写企业信息</a><a href={base+'/products'}>编制产品描述</a><a href="/dashboard">返回工作台</a></nav>}
    <p role="status" className="text-amber-800">{message}</p>
    {data?.writable&&<form key={replace?.id||'new'} className="rounded-xl border bg-slate-50 p-4" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const body=new FormData(form);if(!String(body.get('series')||'').trim())body.set('series',`D-${Date.now()}`);run(async()=>{await save(body);form.reset();choose(undefined);});}}>
      <fieldset disabled={busy} className="grid gap-3">
        <legend className="mb-3 font-semibold">{replace?`上传第 ${replace.revision+1} 版 · 保留历史，不继承核实结果`:'登记资料 · DOCX、XLSX 或文本型 PDF，最多 8 MB'}</legend>
        <input type="hidden" name="previous" value={replace?.id||''}/>
        <label>资料编号 <input name="series" className="rounded border p-2" maxLength={80} defaultValue={replace?.series} readOnly={!!replace} placeholder="留空自动分配"/></label>
        <label>适用范围 <select className="rounded border p-2" name="product" defaultValue={replace?.product||''}>
          <option value="" disabled={!!replace?.product}>范围未定，仅供参考</option>{data.checks.map(p=><option key={p.id} value={p.id} disabled={!!replace&&replace.product!==p.id}>{p.name}</option>)}
        </select></label>
        <p>仅当整份资料适用于同一产品时选择产品。多产品文件请保留“范围未定”。</p>
        <input name="file" type="file" required accept=".docx,.xlsx,.pdf"/>
        <div><button className="rounded bg-teal-800 px-4 py-2 text-white">解析并保存</button> {replace&&<button type="button" onClick={()=>choose(undefined)}>取消换版</button>}</div>
      </fieldset>
    </form>}
    {data&&!data.writable&&<p>当前账号仅可查看。</p>}
    {data?.checks.map(p=>(p.questions.length+p.suggestions.length)>0&&<aside className="rounded border border-amber-300 p-4" key={p.id}><b>{p.name} · 现行资料对照</b>{p.questions.map(q=><p key={q}>{translate(q)}</p>)}{p.suggestions.map(s=><p key={s.field}>待核实建议：{translate(s.field)} · {s.value}</p>)}</aside>)}
    {data?.objects.map(o=><details key={o.id} className="rounded-xl border border-teal-200 p-4"><summary className="font-semibold">{o.name} · 跨文件业务对象（只读候选）</summary><p>{o.scope} · {o.sources.length} 份资料；不更新正式计划。</p>
      {o.aliases.map((a,i)=><details key={i} className="text-amber-800"><summary>名称线索（未合并）：{a.name} · {a.series} V{a.revision} · {a.locator}</summary><p>{a.quote}</p>{a.refs.map(r=><p key={r.locator}>{r.locator}：{r.quote}</p>)}</details>)}
      {o.controls.map((c,i)=><details key={i}><summary>程序 {c.procedure} / 控制 {c.control} / 表单 {c.form} · 关联记录行 {c.records}</summary><p>要求字段：{c.fields.join('、')}</p><p>{c.origins.join('；')}</p>{c.gaps.map((g,j)=><p key={j}>{g}</p>)}</details>)}<div className="grid gap-3 md:grid-cols-3"><section><b>配方候选</b><p>与当前已登记原料精确重合 {o.ingredients.exactNameOverlap}/{o.ingredients.registered.length} 项；不自动合并简称或不同配方。</p>{o.ingredients.extracted.map((x,i)=><div key={i} className="border-t py-2">{x.product}：{x.items.join('、')}<p>{x.series} V{x.revision} · {x.locator} {x.basis}</p><p>{x.quote}</p>{x.refs.map(r=><p key={r.locator}>{r.locator}：{r.quote}</p>)}</div>)}</section><section><b>工艺候选</b><p>{o.process.topology}</p>{o.process.candidates.map((x,i)=><div key={i} className="border-t py-2">{x.label}：{x.values.join('、')}<p>{x.series} V{x.revision} · {x.locator} {x.basis}</p><p>{x.quote}</p>{x.refs.map(r=><p key={r.locator}>{r.locator}：{r.quote}</p>)}</div>)}</section><section><b>其他事实及冲突</b>{o.declarations.map((x,i)=><p key={i} className="border-t py-2">{labels[x.predicate]||x.predicate}：{x.value}（{x.series} V{x.revision} · {x.locator}）</p>)}{o.conflicts.map((x,i)=><p key={i} className="text-amber-800">待核实：{x}</p>)}</section></div><p className="mt-3 text-xs text-slate-600">{o.decisionBoundary}</p></details>)}
    {data?.draft&&data.draft.documents.length>0&&<DraftPanel key={data.draft.plan+JSON.stringify(data.files.map(f=>[f.id,f.claims.map(c=>c.decision)]))} draft={data.draft}/>}
    {data?.info&&<InfoPanel info={data.info} mode={data.mode} writable={data.writable} planId={id} run={run}/>}
    {data?.sources.map(s=><p key={s.source}>{s.role} · {s.series} V{s.revision} · 识别内容：{s.groups.join('、')||'待人工核对'}</p>)}
    {data?.files.length===0&&!data.baseline&&<p>暂无资料。登记后可按原文位置核实候选。</p>}
    {data?.files.map(f=><article key={f.id} className="space-y-3 break-words rounded-xl border p-4">
      <h2 className="font-semibold">{f.series} · V{f.revision} · {f.current?'现行':'历史'} · {labels[f.source.kind]} · {data.checks.find(p=>p.id===f.product)?.name||'未匹配产品'}</h2>
      <p>{f.source.title} · {f.count} 个非空位置 · {f.status==='PARSED'?'解析完成':'部分解析，请核对原件'}</p>
      {f.stats&&<p className="rounded bg-teal-50 p-3 text-teal-900">识别到 {f.stats.sections} 个章节位置 · {f.stats.toc} 条目录 · {f.stats.tables} 张表或工作表 · {f.stats.headers} 个表头单元格 · {f.stats.linked} 个列关联位置 · {f.stats.prompts} 条模板说明 · {f.claims.length} 条字段摘录（含参考项）</p>}
      {!!f.excerpts&&<button className="text-teal-800 underline" disabled={busy} onClick={()=>run(async()=>{change('');pick(picked?.id===f.id?undefined:{id:f.id,items:await request(url+'?passages=1&source='+encodeURIComponent(f.id))});})}>{picked?.id===f.id?'收起':'查看'}专业摘录（{f.excerpts}）</button>}
      {picked?.id===f.id&&<section className="space-y-2 rounded bg-slate-50 p-3">
        <p>按原文归类，仅供核查。分项不是完整配方，制度和表单不能证明实际执行。</p>
        <input className="rounded border p-2" placeholder="查找字段、原文或位置" value={filter} onChange={e=>change(e.target.value)}/>
        {['组织','产品','工艺','管理','记录','控制判断'].map(group=>{
          const rows=picked.items.filter(x=>x.group===group&&[x.label,x.locator,x.quote,x.basis,x.productLabel,...x.items,...(x.refs||[]).flatMap(r=>[r.locator,r.quote])].join(' ').includes(filter));
          return <details key={group}><summary>{group} · {rows.length}</summary><div className="max-h-80 overflow-auto">{rows.map((x,i)=><div key={i} className="border-t py-2"><b>{x.label}</b> · {x.note} · {x.locator} {x.basis&&`关联 ${x.basis}`}{x.productLabel&&<p>产品候选：{x.productLabel}（未绑定）</p>}<p>{x.quote}</p>{x.refs?.map(r=><p key={r.locator}>关联原行 {r.locator}：{r.quote}</p>)}{!!x.items.length&&<p className="text-teal-800">分项：{x.items.join(' ｜ ')}</p>}</div>)}</div></details>;
        })}
      </section>}
      <details><summary>摘要及解析提示</summary><p className="break-all">SHA-256：{f.source.sha256}</p>{f.issues.map((s,i)=><p key={i}>{s}</p>)}</details>
      <div className="flex gap-4 text-teal-800 underline"><button disabled={busy} onClick={()=>run(async()=>{search('');open(view?.id===f.id?undefined:{id:f.id,blocks:await request(url+'?source='+encodeURIComponent(f.id))});})}>{view?.id===f.id?'收起':'检索提取原文'}</button>
      {data.writable&&f.eligible&&<button disabled={busy} onClick={()=>{choose(f);window.scrollTo(0,0);}}>上传新版</button>}</div>
      {view?.id===f.id&&<div className="max-h-72 overflow-auto bg-slate-50 p-3"><input className="border p-2" placeholder="搜索文字或位置" value={query} onChange={e=>search(e.target.value)}/> {matches.length} 个匹配，显示前 50 个{matches.slice(0,50).map(b=><p className="my-2 whitespace-pre-wrap" key={b.locator}><span className="block text-xs text-teal-800">{describe(b.context)}</span><b>{b.locator}</b> {b.text}</p>)}</div>}
      {!f.claims.length&&<p>未提取到支持的字段，不代表文件未规定。</p>}
      {f.claims.map((c,i)=><div key={i} className="space-y-2 border-t pt-3">
        <p className="text-xs text-teal-800">{describe(c.context)} {c.origin&&`${c.origin.method} · 标签位置 ${c.origin.labelAt}`}</p><b>{labels[c.predicate]||c.predicate} · {c.value}</b><blockquote className="whitespace-pre-wrap text-slate-600">{c.locator} ｜ {c.quote}</blockquote>
        {c.reference?'仅供参考':labels[c.decision||'pending']}
        {data.writable&&f.eligible&&!c.reference&&<div className="flex gap-3 text-teal-800 underline">{['confirm','dismiss','pending'].map(decision=><button key={decision} disabled={busy} onClick={()=>run(()=>save(JSON.stringify({source:f.id,position:i,decision})))}>{decision==='confirm'?'核对相符':decision==='dismiss'?'排除':'恢复待核实'}</button>)}</div>}
      </div>)}
    </article>)}
  </section>;
}
