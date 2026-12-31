"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ProductSelector from "@/components/ProductSelector";
import GuidancePanel from "@/components/GuidancePanel";
import V3SuggestionWorkspace from "@/components/V3SuggestionWorkspace";
import type { HazardTypeKey } from '@/domain/hazard/hazardLibrary';
import type { Screening } from '@/modules/professional/professionalEngine';

interface MechanismSuggestionMeta {
  engineVersion?: string;
  ruleCode?: string;
  controlLocation?: 'THIS_STEP' | 'DOWNSTREAM' | 'PRP_BASELINE' | 'REVIEW_REQUIRED';
  suggestedControlMode?: 'CCP' | 'OPRP';
  downstreamControlMode?: 'CCP' | 'OPRP';
  downstreamStepNames?: string[];
}

interface Hazard {
  id: string;
  type: string;
  description: string;
  severity: string;
  likelihood: string;
  isLikelyToOccur: boolean;
  requiresPreventiveControl: boolean;
  significance: string;
  justification: string | null;
  ccpStatus: string;
  updatedAt?: string;
  originFacts?: { mechanismSuggestion?: MechanismSuggestionMeta; sources?: unknown } | null;
}

function placementLabel(ms?: MechanismSuggestionMeta): string {
  if (!ms?.controlLocation) return '';
  if (ms.controlLocation === 'REVIEW_REQUIRED') return '控制位置与分类待企业核实';
  if (ms.controlLocation === 'THIS_STEP') return `本步建议设 ${ms.suggestedControlMode ?? 'OPRP'}`;
  if (ms.controlLocation === 'DOWNSTREAM') {
    const ds = ms.downstreamStepNames?.length ? `（${ms.downstreamStepNames.join('、')}）` : '';
    return `由下游同支路工序${ds}承接，本步不单独设 CCP/OPRP${ms.downstreamControlMode ? `（下游建议 ${ms.downstreamControlMode}）` : ''}`;
  }
  return '基础前提方案（PRP）管理，本步不设 OPRP/CCP';
}

interface Step {
  id: string;
  order: number;
  name: string;
  hazards: Hazard[];
}

interface Ingredient {
  id: string;
  name: string;
  isAllergen: boolean;
  allergenType: string | null;
}

import QualityPanel from '@/components/QualityPanel';
interface ProductData {
  updatedAt:string;
  id: string;
  name: string;
  foodCategory: string | null;
  foodSubcategory: string | null;
  processSteps: Step[];
  ingredients: Ingredient[];
}

const HAZARD_TYPES: HazardTypeKey[] = ["BIOLOGICAL", "CHEMICAL", "PHYSICAL", "RADIOLOGICAL"];
import { severityLabels, likelihoodLabels, significanceLabels, matrixSignificanceOrPending } from '@/domain/screening/planAssessment';
const SEVERITIES = Object.keys(severityLabels);
const LIKELIHOODS = Object.keys(likelihoodLabels);

export default function HazardAnalysisPage({ params }: { params: { id: string } }) {
  const [products, setProducts] = useState<ProductData[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveError,setSaveError]=useState('');

  const [reports,setReports]=useState<Screening[]>([]);
  const [taskMode,setTaskMode]=useState<string|null>(null);
  const [focusCandidateKey,setFocusCandidateKey]=useState<string|null>(null);
  const [adding,setAdding]=useState(false);
  const report=reports.find(r=>r.productId===activeId);
  const guideProfile=report?.profiles.find(p=>p.id==='FDA_SEAFOOD_GUIDE_2022' && p.relevant);
  async function load(keepActive = true) {
    const plan=await fetch(`/api/plans/${params.id}?include=screening`).then(r=>r.ok?r.json():null).catch(()=>null);
    if(!plan) {setLoading(false); setReports([]); setSaveError('未能刷新计划，请重新加载核对。'); return;}
    setReports(plan.screening??[]);
    setTaskMode(typeof plan.taskMode === 'string' ? plan.taskMode : null);
    setProducts(plan.products ?? []);
    if (!keepActive || !activeId) {
      const target=new URLSearchParams(window.location.search).get('product');
      setActiveId(plan.products?.find((p:ProductData)=>p.id===target)?.id??plan.products?.[0]?.id??null);
    }
    setLoading(false);
  }

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const active = products.find((p) => p.id === activeId) ?? null;

  async function addHazard(stepId: string, type: HazardTypeKey, description: string, candidateKey?: string) {
    if (!active) return;
    if(adding) return;
    setAdding(true);
    try {
      const result=await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards`, {
        method: 'POST', headers: {'Content-Type':'application/json'}, body:JSON.stringify({type,description,candidateKey,candidate:description!=='新危害'}),
      });
      if(!result.ok) throw Error();
      await load();
    } catch {setSaveError('未能确认新增结果，请刷新核对后再试。');}
    finally {setAdding(false);}
  }

  async function updateHazard(stepId: string, hazardId: string, patch: Partial<Hazard>) {
    if (!active) return;
    const response=await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(()=>null);
    if(!response?.ok) {
      setSaveError('有修改未保存，请检查连接并刷新核对后重试。');
      return;
    }
    await load();
  }

  async function applyMechanism(stepId: string, hazardId: string) {
    if (!active || adding) return;
    setAdding(true);
    setSaveError('');
    try {
      const response = await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applyMechanismSuggestion: true }),
      });
      if (!response.ok) throw new Error('apply failed');
      await load();
    } catch {
      setSaveError('机理重评未成功，请检查连接后重试。');
    } finally {
      setAdding(false);
    }
  }

  async function recalcMatrix(stepId: string, hazardId: string) {
    if (!active || adding) return;
    setAdding(true);
    setSaveError('');
    try {
      const response = await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recalcSignificance: true }),
      });
      if (!response.ok) throw new Error('recalc failed');
      await load();
    } catch {
      setSaveError('按当前 S/L 重算未成功，请检查连接后重试。');
    } finally {
      setAdding(false);
    }
  }

  async function removeHazard(stepId: string, hazardId: string) {
    if (!active) return;
    await fetch(`/api/plans/${params.id}/products/${active.id}/process-steps/${stepId}/hazards/${hazardId}`, {
      method: "DELETE",
    });
    load();
  }

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">危害分析（原则 1）</h1>
      <p className="mt-1 text-sm text-slate-600">
        识别每个工艺步骤上的生物性、化学性、物理性和放射性危害。
      </p>

      {saveError && <p role="alert" className="text-red-700">{saveError}</p>}
      <GuidancePanel title="候选危害与核对提示">
        {taskMode==='CREATE' && <span className="mb-2 block rounded bg-teal-50 p-2 font-medium text-teal-900">新建计划入口已启用 V3「系统建议—企业决策」全流程闭环：系统候选先在 V3 面板作出采纳、修改后采纳、不采纳、暂缓或需补充信息决定；未采纳不写入草稿。采纳先写入当前草稿修订的建议采纳项（不自动改动下方危害表），再通过 V3 面板或顶部「草稿闭环」的同步按钮显式物化到产品危害草稿，供 CCP 判定、预防控制与导出读取。</span>}
        显著性按危害在<strong>本步骤的固有严重度×固有发生可能性</strong>评定（不预扣下游杀菌或拦截效果）；由哪一步控制则按判定树方向与本支路拓扑单独给出。点击“加入计划”时：带机理分级建议（assessment）的候选会写入建议的固有分级与理由，水产品指南参考候选（标有“指南参考”徽标）仅写入出处与核对依据、S/L 保持待评价；入库后手动修改严重性/可能性会自动按矩阵重算显著性（保留您选的 S/L），也可点“按当前 S/L 重算”同步；只有“按机理重评”会由规则库重新给出并覆盖 S/L。未匹配也不代表没有危害。
        {report && <details className="mt-2"><summary>适用范围与参考依据 · {report.version}</summary>
          <p>{report.applicability.reason}</p>
          {report.profiles.filter(p=>p.relevant).map(p=>(
            <div key={p.id} className="mt-2">
              <p><a href={p.url} target="_blank" rel="noopener noreferrer" className="underline">{p.title}</a>（{p.level}）</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-600">{p.checks.map((c,i)=><li key={i}>{c}</li>)}</ul>
            </div>
          ))}
        </details>}
        {!!report?.missing.length && <p>建议补充：{report.missing.join('、')}</p>}
      </GuidancePanel>

      <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-600">
        需要核对法规原文、国家标准/国际方法条款定位或指南出处？请前往独立的
        <Link href="/knowledge" className="mx-1 font-medium text-brand-700 underline hover:text-brand-800">
          知识库与法规资料中心
        </Link>
        检索（内容按来源性质与适用范围标注，不会自动写入本计划草稿）。
      </p>

      <ProductSelector products={products} activeProductId={activeId} onSelect={setActiveId} />

      {active&&<QualityPanel key={active.id+active.updatedAt} product={active} url={`/api/plans/${params.id}/products/${active.id}`} reload={()=>load()}/>}
      {active && guideProfile && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">水产品指南危害参考（2022 年 6 月版）</h2>
            <span className="rounded bg-amber-200 px-2 py-0.5 text-xs font-medium text-amber-950">非约束性参考指南 · 非 21 CFR 123 法规正文</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed">
            <strong>指南出处：</strong>
            <a href={guideProfile.url} target="_blank" rel="noopener noreferrer" className="underline">{guideProfile.title}</a>
            （中文参考译名：FDA 鱼类与渔业产品危害与控制指南，2022 年 6 月版），原件 SeafoodHazardsGuide-CompleteDocument-June2022.pdf（候选页码对应此官方 PDF；当前运行环境是否已核验本地原件见下方匹配明细首项）。
          </p>
          <p className="mt-1.5 rounded bg-white/80 p-2 text-xs leading-relaxed text-slate-700">
            <strong>参考性质：</strong>本指南为 FDA 非约束性行业指导文件，不是 21 CFR 123 法规正文，也不替代法定强制要求。表 3-2/3-3 物种相关标记只挂到原料验收类工序（无独立验收工序时暂挂首步并注明），表 3-4 加工/包装相关标记按成品类别、包装方式与工序语义挂接。标记仅代表潜在危害线索：有标记不等于已存在或显著，空白格也不排除危害；指南不提供本企业特定步骤的 S/L 分值，新增候选不预填严重度/可能性，是否采纳列入及如何定级完全由企业决定。
          </p>
          {guideProfile.checks.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer font-medium text-amber-900">查看本产品的指南匹配明细与判读边界（{guideProfile.checks.length} 项）</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-700">
                {guideProfile.checks.map((c,i)=><li key={i}>{c}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
      {taskMode === 'CREATE' && (
        <V3SuggestionWorkspace
          planId={params.id}
          activeProduct={active ? { id: active.id, name: active.name, processSteps: active.processSteps } : null}
          focusCandidateKey={focusCandidateKey}
          onClearFocus={() => setFocusCandidateKey(null)}
          onDraftMaterialized={() => load(true)}
        />
      )}
      {taskMode !== 'CREATE' && (
        <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          {taskMode === null
            ? '当前为历史兼容工作区（未绑定新建/审核/修订入口模式），下方候选危害“加入计划”保留原有直接写入产品危害表的方式；V3「系统建议—企业决策」危害分析闭环请通过“新建计划”入口使用。'
            : '当前页面不是新建计划（CREATE）模式，下方候选保留原有直接加入危害表方式；审核/修订入口的完整建议闭环将在后续阶段展开。'}
        </p>
      )}
      {active &&
        [...active.processSteps].sort((a, b) => a.order - b.order).map((step) => (
          <div key={step.id} className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800">
                步骤 {step.order}：{step.name}
              </h2>
            </div>
            {report?.steps.filter(s=>s.stepId===step.id).map(s=>(
              <details key={s.stepId} className="mt-2 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
                <summary className="cursor-pointer text-brand-700">{s.candidates.length ? `查看候选危害（${s.candidates.length}）与核对提示` : '未生成候选，不代表无危害 · 请人工核查本工序'}</summary>
                {s.questions.map(q=><p key={q} className="mt-2">{q}</p>)}
                {s.candidates.map(c=>{
                  const isGuide = c.basis.some(b=>b.includes('FDA 水产品指南'));
                  return (
                <div key={c.type+c.description} className="mt-3 border-t pt-2">
                  {taskMode === 'CREATE' ? (
                    <button
                      type="button"
                      onClick={()=>{
                        setFocusCandidateKey(c.key);
                        document.getElementById('v3-suggestion-workspace')?.scrollIntoView({behavior:'smooth',block:'start'});
                      }}
                      title="跳转到上方 V3 建议面板对该候选作出处理决策；未生成建议时先在上方点击生成"
                      className="float-right ml-3 text-teal-700 hover:underline"
                    >
                      {c.existing?'已列入 · 去 V3 面板核对':'在上方 V3 面板决策'}
                    </button>
                  ) : (
                    <button disabled={adding||c.existing} onClick={()=>addHazard(step.id,c.type,c.description,c.key)} className="float-right ml-3 text-brand-700 disabled:text-slate-500">{c.existing?'已列入':'加入计划'}</button>
                  )}
                  <strong>{c.description}</strong>
                  {isGuide && <span className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[11px] font-medium text-amber-900">指南参考 · 非约束性</span>}
                  {isGuide && !c.assessment && (
                    <p className="mt-1 text-xs text-slate-500">指南不预填 S/L：无论通过草稿建议采纳还是人工列入危害表，严重度/可能性/显著性均须由企业结合现场证据评价（危害表直接列入时默认“待评价”），系统不代填分值。</p>
                  )}
                  {c.assessment && (
                    <div className="mt-1 rounded bg-emerald-50 p-2 text-xs text-slate-700">
                      <p className="font-medium text-emerald-900">
                        本步固有显著性：{c.assessment.significance === 'YES' ? '显著' : '非显著'}
                        {' · '}固有严重性：{severityLabels[c.assessment.severity] ?? c.assessment.severity}
                        {' · '}固有发生可能性：{likelihoodLabels[c.assessment.likelihood] ?? c.assessment.likelihood}
                      </p>
                      <p className="mt-1 font-medium text-slate-800">
                        控制位置：{placementLabel(c.assessment)}
                      </p>
                      <p className="mt-1 text-slate-600">{c.assessment.justification}</p>
                    </div>
                  )}
                  {c.basis.map(b=><p key={b} className="mt-1 text-xs text-slate-600">{b}</p>)}
                </div>
                  );
                })}
              </details>
            ))}

            <div className="mt-3 space-y-3">
              {step.hazards.map((h) => {
                const ms = h.originFacts?.mechanismSuggestion;
                const oldEngine = ms?.engineVersion && ms.engineVersion !== 'SIG.M2';
                const matrixPreview = matrixSignificanceOrPending(h.severity, h.likelihood);
                const slOutOfSync = matrixPreview !== 'PENDING' && h.significance !== matrixPreview;
                const rawSources = Array.isArray(h.originFacts?.sources) ? h.originFacts!.sources as unknown[] : [];
                const guideSources = rawSources.filter((s): s is string => typeof s === 'string' && (s.includes('FDA 水产品指南') || s.includes('表3-') || s.includes('指南'))).slice(0, 8);
                return (
                <div key={`${h.id}-${h.severity}-${h.likelihood}-${h.significance}-${h.updatedAt ?? ''}`} className="rounded-md border border-slate-100 bg-slate-50 p-3">
                  <p className="mb-2 text-xs text-amber-800">{report?.steps.find(s=>s.stepId===step.id)?.reviews.find(r=>r.id===h.id)?.messages.join('；')}</p>
                  {guideSources.length > 0 && (
                    <details className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-950">
                      <summary className="cursor-pointer font-medium">指南参考出处与参考性质（非约束性，点击查看页码与条件）</summary>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                        {guideSources.map((s,i)=><li key={i}>{s}</li>)}
                      </ul>
                      <p className="mt-1 font-medium text-amber-950">参考性质：该候选源自 FDA 2022 年 6 月版水产品危害与控制指南（非约束性参考指南，非 21 CFR 123 法规正文），由企业决定采纳列入；入库后分级与结论由企业自行评价确定。</p>
                    </details>
                  )}
                  {ms && (
                    <p className={`mb-2 text-xs ${oldEngine ? 'text-amber-700' : 'text-emerald-800'}`}>
                      机理控制位置建议：{placementLabel(ms)}
                      {oldEngine
                        ? `（当前记录为旧口径 ${ms.engineVersion} 结果，可能性可能已折入下游承接效果；点击右侧“按机理重评”更新为固有显著性口径 SIG.M2）`
                        : `（固有显著性口径 ${ms.engineVersion}）`}
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      defaultValue={h.type}
                      onChange={(e) => updateHazard(step.id, h.id, { type: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                    >
                      {HAZARD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      defaultValue={h.description}
                      onBlur={(e) => updateHazard(step.id, h.id, { description: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                    />
                    <select
                      defaultValue={h.severity}
                      onChange={(e) => updateHazard(step.id, h.id, { severity: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                    >
                      {SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                          严重性：{severityLabels[s]}
                        </option>
                      ))}
                    </select>
                    <select
                      defaultValue={h.likelihood}
                      onChange={(e) => updateHazard(step.id, h.id, { likelihood: e.target.value })}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                    >
                      {LIKELIHOODS.map((l) => (
                        <option key={l} value={l}>
                          可能性：{likelihoodLabels[l]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className={`mt-1.5 text-xs ${slOutOfSync ? 'text-amber-700' : 'text-slate-500'}`}>
                    当前所选 S×L 矩阵结果：{matrixPreview === 'PENDING' ? '待评价（需补齐 S 和 L）' : matrixPreview === 'YES' ? '显著危害' : '非显著危害'}
                    {slOutOfSync ? `；与当前显著性「${significanceLabels[h.significance] ?? h.significance}」不一致（可能曾手动改显著性或旧记录未同步），点“按当前 S/L 重算”即可按所选 S/L 更新。` : '（改 S 或 L 会自动按矩阵同步显著性，不改您选的 S/L）'}
                  </p>
                  <textarea
                    defaultValue={h.justification ?? ""}
                    onBlur={(e) => updateHazard(step.id, h.id, { justification: e.target.value })}
                    placeholder="重要性判定依据"
                    rows={1}
                    className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
                  />
                  <div className="mt-2 flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      显著危害
                      <select className="rounded border p-1" defaultValue={h.significance}
                        onChange={e => updateHazard(step.id,h.id,{significance:e.target.value})}>
                        {Object.entries(significanceLabels).map(([k,v]) => k==='LEGACY' && h.significance!==k ? null : <option key={k} value={k} disabled={k==='LEGACY'}>{v}</option>)}
                      </select>
                      {h.significance==='LEGACY' && <span>原分级可能来自默认值；原需控制标记：{h.requiresPreventiveControl?'是':'未勾选'}。请核对。</span>}
                    </label>
                    <div className="flex items-center gap-3">
                      <button
                        disabled={adding}
                        onClick={() => recalcMatrix(step.id, h.id)}
                        title="按上方所选严重性和可能性依 S×L 矩阵重算显著性，保留您选的 S 和 L（不改判断树与管理方式）"
                        className="text-xs font-medium text-emerald-700 hover:underline disabled:text-slate-400"
                      >
                        按当前 S/L 重算
                      </button>
                      <button
                        disabled={adding}
                        onClick={() => applyMechanism(step.id, h.id)}
                        title="由机理规则库重新给出并覆盖严重性和可能性（会重置人工修改的 S/L；不改 CCP 判断树与管理方式）"
                        className="text-xs font-medium text-brand-700 hover:underline disabled:text-slate-400"
                      >
                        按机理重评（重置 S/L）
                      </button>
                      <button
                        onClick={() => removeHazard(step.id, h.id)}
                        className="text-xs font-medium text-red-600 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
              );
              })}
              <button
                onClick={() => addHazard(step.id, "BIOLOGICAL", "新危害")}
                className="text-xs font-medium text-brand-700 hover:underline"
              >
                + 手动添加危害
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}
