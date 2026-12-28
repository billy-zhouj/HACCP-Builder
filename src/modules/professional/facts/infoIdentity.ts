import {createHash} from 'node:crypto';
import {currentEvidence} from '@/modules/professional/facts/objects';
import {initialDraft} from '@/modules/professional/facts/initialDraft';
import {cleanPointLabel,normLabel} from '@/modules/professional/facts/flowAlignment';
import {normalize} from '@/modules/professional/facts/structure';

export type IdentityClass='ENTERPRISE_FACT'|'ENTERPRISE_JUDGMENT'|'SYSTEM_ASSESSMENT';
export interface InfoItem{
  id:string;
  identity:Exclude<IdentityClass,'SYSTEM_ASSESSMENT'>;
  kind:string;
  subject:string;
  value:string;
  locator:string;
  quote:string;
  offset:number;
  basis?:string;
  source:string;
  series:string;
  revision:number;
  sha256:string;
  code?:string;
  adoptable:boolean;
  note:string;
}
export interface AssessmentItem{
  identity:'SYSTEM_ASSESSMENT';
  engine:string;
  inputDigest:string;
  subject:string;
  conclusion:string;
  basedOn:string[];
  comparedWith:string[];
  adopted:false;
  report:Record<string,unknown>;
}
export interface InfoBundle{
  version:1;
  inputDigest:string;
  facts:InfoItem[];
  judgments:InfoItem[];
  assessments:AssessmentItem[];
  boundary:{
    create:string;
    review:string;
    update:string;
  };
}

type FileInput=Parameters<typeof initialDraft>[0][number]&{excluded?:string[]};
const ENGINE='b2-info-identity/1.0';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const shortHash=(s:string)=>sha(s).slice(0,24);
const unique=<T>(a:T[])=>[...new Set(a)];
const clean=(s:string)=>s.trim().replace(/(?<=[一-龥])\s+(?=[一-龥])/g,'');
const factBlocked=/示例|举例|样例|模板|假设|可选|作废|未采用|未使用|不含|不添加|不添加|若采用|待填|\b(?:example|optional|draft)\b/i;
const judgeBlocked=/示例|举例|样表|模板说明|作废计划|此处填写/;
const lastCol=(s:string)=>normalize(s.split(' / ').at(-1)||'');

const extraKind:Record<string,string>={
  '关键限值':'关键限值','显著危害':'显著危害','危害':'危害判断','行动准则':'行动准则',
  '监控项目':'监控项目','监控方法':'监控方法','监控频次':'监控频次','监控人':'监控人',
  '纠正措施':'纠正措施','纠正方法':'纠正措施','记录':'记录要求','验证':'验证要求',
};
const normCode=(s?:string)=>s?.toUpperCase().replace(/\s/g,'');

// Canonical input fingerprint: any fact/judgment content, anchor or source change changes the digest.
export function inputDigestOf(facts:InfoItem[],judgments:InfoItem[]){
  const rows=[...facts,...judgments].map(x=>JSON.stringify([x.identity,x.kind,x.subject,x.value,x.locator,x.offset,x.quote,x.basis||'',x.source,x.sha256,x.code||''])).sort();
  return sha(rows.join('\n'));
}

export function separateInformation(mode:string,files:FileInput[],scope:Parameters<typeof initialDraft>[1]):InfoBundle{
  if(!['CREATE','REVIEW','UPDATE'].includes(mode))throw Error('未知业务入口');
  const inPlan=files.filter(f=>f.planId===scope.plan);
  const ev=currentEvidence(inPlan,scope),draft=initialDraft(inPlan,scope);
  const evById=new Map(ev.map(x=>[x.f.id,x]));
  const fullById=new Map(files.map(f=>[f.id,f]));
  const facts:InfoItem[]=[],judgments:InfoItem[]=[];

  for(const d of draft.documents){
    const prep=evById.get(d.source);
    const full=fullById.get(d.source);
    if(!prep||!full)continue;
    const {source}=prep,f=prep.f;
    const excluded=new Set(full.excluded||[]);
    const blocks=new Map(source.blocks.map(b=>[b.locator,b.text]));
    const ctxAligned=(full.payload.contexts?.length||0)===source.blocks.length?full.payload.contexts:undefined;
    const contextByLoc=new Map<string,NonNullable<typeof ctxAligned>[number]>();
    if(ctxAligned)source.blocks.forEach((b,i)=>contextByLoc.set(b.locator,ctxAligned[i]));
    const common={source:f.id,series:f.series,revision:f.revision,sha256:source.sha256};
    const anchorOk=(locator:string,quote:string,offset:number)=>offset>=0&&!!quote&&quote.length<=1200&&blocks.get(locator)?.slice(offset,offset+quote.length)===quote;

    const addItem=(identity:InfoItem['identity'],kind:string,subject:string,value:string,locator:string,quote:string,offset:number,note:string,extra:{basis?:string;code?:string}={})=>{
      if(!anchorOk(locator,quote,offset))return;
      if(excluded.has(locator)||(extra.basis&&excluded.has(extra.basis)))return;
      const ctx=contextByLoc.get(locator);
      if(ctx&&(['目录','模板字段说明','表头','表题或说明'].includes(ctx.role)||/示例|举例|样例/.test(ctx.section)))return;
      const id=shortHash([identity,f.id,kind,subject,value,locator,offset,quote,extra.code||''].join('|'));
      const item:InfoItem={id,identity,kind,subject,value,locator,quote,offset,...common,adoptable:identity==='ENTERPRISE_FACT',note,...(extra.basis?{basis:extra.basis}:{}),...(extra.code?{code:extra.code}:{})};
      const list=identity==='ENTERPRISE_FACT'?facts:judgments;
      if(!list.some(x=>x.id===id))list.push(item);
    };

    // 1. Objective facts: verified text only; no original CCP/OPRP/CL decision enters here.
    for(const name of d.tableNames){
      if(!factBlocked.test(name.value))addItem('ENTERPRISE_FACT','产品名称',name.value,name.value,name.locator,name.quote,0,'产品描述表键值名称，未绑定正式产品 ID');
    }
    for(const b of source.blocks){
      const m=/^产品名称[：:]\s*(.{2,40})$/.exec(b.text.trim());
      if(!m||factBlocked.test(m[1]))continue;
      const quote=b.text.slice(b.text.indexOf(m[1])),offset=b.text.indexOf(quote);
      addItem('ENTERPRISE_FACT','产品名称',clean(m[1]),clean(m[1]),b.locator,quote,offset,'段首产品名称表述；与产品描述表表述差异另行提示');
    }
    for(const m of d.materialItems){
      if(!factBlocked.test(m.name))addItem('ENTERPRISE_FACT',m.category,m.name,m.name,m.locator,m.quote,0,m.formatHold?'键值表物料候选（合并格式待核），需核实':'键值表物料候选，未要求配方表');
    }
    for(const p of prep.rows){
      if(p.label==='配方行'){
        for(const v of p.items)if(!factBlocked.test(v))addItem('ENTERPRISE_FACT','配方成分',p.productLabel||'',v,p.locator,p.quote,p.offset,'原配方行成分候选，非完整配料证明',{basis:p.basis||undefined});
      }else if(['工序标题','工序行','工序'].includes(p.label)){
        const value=clean(p.items[0]||p.quote);
        if(value&&!factBlocked.test(value))addItem('ENTERPRISE_FACT','工序',value,value,p.locator,p.quote,p.offset,'工序事实候选；同行原 CCP 标注已分离',{basis:p.basis||undefined});
      }
    }
    for(const e of d.flow.edges){
      if(!factBlocked.test(e.from)&&!factBlocked.test(e.to))addItem('ENTERPRISE_FACT','原文明示流向',`${e.from}→${e.to}`,`${e.from}→${e.to}`,e.locator,e.quote,0,`原文 ${e.kind} 箭头关系`);
    }

    // 2. Enterprise judgments: explicit separation, adoptable=false in every entry.
    const stepByLoc=new Map(prep.rows.filter(p=>['工序标题','工序行','工序'].includes(p.label)).map(p=>[p.locator,clean(p.items[0]||p.quote)]));
    for(const p of prep.rows){
      if(p.label==='工序CCP标注'&&p.items[0]){
        const code=normCode(p.items[0].replace(/[（）()\s]/g,''));
        const subject=stepByLoc.get(p.locator)||clean(p.quote.replace(p.items[0],'').replace(/^[（(]?\d+[）)]\s*/,''));
        addItem('ENTERPRISE_JUDGMENT','工序CCP标注',subject,code||p.items[0],p.locator,p.quote,p.offset,'仅还原原资料工序 CCP 标注；新建不继承，更新需重评',{...(code?{code}:{}),basis:p.basis});
      }
    }
    for(const [i,b] of source.blocks.entries()){
      const ctx=ctxAligned?.[i]||contextByLoc.get(b.locator);
      const s=b.text.trim();
      if(ctx&&/关键限值.*依据|CL.*依据/.test(ctx.section)&&ctx.role==='正文'&&s.length>=8&&s.length<=1200&&!judgeBlocked.test(s)){
        addItem('ENTERPRISE_JUDGMENT','CL制定依据',ctx.section,s,b.locator,b.text,0,'原文关键限值制定依据摘录，非系统独立验证结论');
      }
    }

    // Table-based judgment restoration using structure contexts and physical row cells.
    const tables=new Map<string,Map<number,{col:number;i:number;colName:string;role:string}[]>>();
    source.blocks.forEach((b,i)=>{
      const m=/^(T\d+)R(\d+)C(\d+) #\d+$/.exec(b.locator);
      if(!m)return;
      const ctx=ctxAligned?.[i]||contextByLoc.get(b.locator);
      if(!tables.has(m[1]))tables.set(m[1],new Map());
      const rows=tables.get(m[1])!;
      if(!rows.has(+m[2]))rows.set(+m[2],[]);
      rows.get(+m[2])!.push({col:+m[3],i,colName:ctx?lastCol(ctx.column):'',role:ctx?.role||''});
    });
    const textOf=(row:{i:number})=>source.blocks[row.i].text.trim();
    const locOf=(row:{i:number})=>source.blocks[row.i].locator;
    for(const [t,rows] of tables){
      const sorted=[...rows.entries()].sort((a,b)=>a[0]-b[0]);
      const allCells=sorted.flatMap(([,cs])=>cs);
      const headCells=allCells.filter(c=>c.role==='表头'||normalize(textOf(c))==='关键控制点名称'||normalize(textOf(c))==='控制点名称');
      const findCol=(re:RegExp)=>{const hit=headCells.find(c=>re.test(lastCol(textOf(c))||normalize(textOf(c))));return hit?.col;};
      const ccpCol=findCol(/^关键控制点(?:名称)?$/),oprpCol=ccpCol?undefined:findCol(/^控制点名称$/),stepCol=findCol(/^(?:加工步骤|生产步骤|加工工序|生产工序)$/);
      const colNames=new Map<number,string>();
      for(const c of allCells)if(c.colName&&!colNames.has(c.col))colNames.set(c.col,c.colName);
      if(!ccpCol&&!oprpCol&&!stepCol)continue;
      const codeCol=ccpCol||oprpCol||0;
      const measureCol=allCells.find(c=>c.colName==='控制措施')?.col;
      let lastStep:{label:string;locator:string}|undefined;
      for(const [r,cs] of sorted){
        const data=cs.filter(c=>c.role!=='表头'&&c.role!=='表题或说明'&&c.role!=='目录'&&textOf(c));
        if(!data.length)continue;
        if(ccpCol||oprpCol){
          const keyCell=data.find(c=>c.col===codeCol);
          if(!keyCell||r<2)continue;
          // Skip secondary header rows such as 监控项目/监控方法.
          if(data.every(c=>/^(监控项目|监控方法|监控频次|监控人)$/.test(lastCol(c.colName)||normalize(textOf(c))))&&!/(?:CCP|OPRP)/i.test(textOf(keyCell)))continue;
          const raw=textOf(keyCell),code=normCode(raw.match(/(?:CCP|OPRP)\s*[-－:：]?\s*\d+/i)?.[0]);
          const subject=cleanPointLabel(raw);
          if(subject.length<2||subject.length>40||judgeBlocked.test(raw))continue;
          const kind=ccpCol?'CCP判定':'OPRP判定',basis=keyCell?locOf(keyCell):undefined;
          addItem('ENTERPRISE_JUDGMENT',kind,subject,raw,locOf(keyCell),source.blocks[keyCell.i].text,0,ccpCol?'企业原资料 CCP 判定，新建不继承':'企业原资料 OPRP 判定，新建不继承；更新保留并标识重评',{...(code?{code}:{}),...(basis?{basis}:{})});
          for(const c of data){
            if(c.col===codeCol)continue;
            const kindKey=extraKind[c.colName||colNames.get(c.col)||''];
            if(!kindKey||judgeBlocked.test(textOf(c)))continue;
            addItem('ENTERPRISE_JUDGMENT',kindKey,subject,textOf(c),locOf(c),source.blocks[c.i].text,0,`随${ccpCol?'CCP':'OPRP'}行 ${raw.slice(0,30)} 还原的原有判断`,{...(code?{code}:{}),...(basis?{basis}:{})});
          }
        }else if(stepCol){
          const stepCell=data.find(c=>c.col===stepCol);
          if(stepCell){
            const label=stepCell?textOf(stepCell).replace(/\s*CCP\s*\d+\s*$/i,''):'';
            lastStep={label:clean(label).slice(0,40),locator:locOf(stepCell)};
          }
          const measureCell=measureCol?data.find(c=>c.col===measureCol):undefined;
          if(measureCell){
            const v=textOf(measureCell),code=normCode(v.match(/(?:CCP|OPRP)\s*[-－]?\s*\d+/i)?.[0])||(/OPRP/i.test(v)?'OPRP':/CCP/i.test(v)?'CCP':undefined);
            if(code&&lastStep)addItem('ENTERPRISE_JUDGMENT','危害表控制措施',lastStep.label,v,locOf(measureCell),source.blocks[measureCell.i].text,0,`危害分析表控制措施判定（归属首列 ${lastStep.label}）`,{code,basis:lastStep.locator});
          }
        }
      }
    }
  }

  const inputDigest=inputDigestOf(facts,judgments);
  const assessments:AssessmentItem[]=buildAssessments(mode,facts,judgments,initialDraft(inPlan,scope),inputDigest);
  return {
    version:1,inputDigest,facts,judgments,assessments,
    boundary:{
      create:'ENTERPRISE_FACT 仅作建档事实候选；ENTERPRISE_JUDGMENT 不进入新建草稿或导出批次；SYSTEM_ASSESSMENT 仅供核对，adopted=false。',
      review:'还原 ENTERPRISE_JUDGMENT 供原计划审查对照；系统核对独立出具，不修改原计划。',
      update:'保留基准 ENTERPRISE_JUDGMENT 并标识需重评；SYSTEM_ASSESSMENT 不覆盖原版本结论。',
    },
  };
}

function buildAssessments(mode:string,facts:InfoItem[],judgments:InfoItem[],draft:ReturnType<typeof initialDraft>,inputDigest:string):AssessmentItem[]{
  const out:AssessmentItem[]=[];
  const uniqueBy=(items:InfoItem[],key:(x:InfoItem)=>string)=>{const m=new Map<string,InfoItem>();for(const x of items)if(!m.has(key(x)))m.set(key(x),x);return [...m.values()];};

  const stepFacts=uniqueBy(facts.filter(x=>x.kind==='工序'),x=>normLabel(x.value));
  const descLabels=stepFacts.map(x=>x.value);
  const diagramLoc=new Map<string,string[]>();
  const addDiag=(label:string,loc:string)=>{if(!label)return;diagramLoc.set(label,unique([...(diagramLoc.get(label)||[]),loc]));};
  for(const d of draft.documents){
    for(const c of d.drawing.charts)for(const n of c.nodes)addDiag(n.label,n.locator||c.prefix);
    for(const p of d.drawing.pages){
      if(p.vector)for(const n of p.vector.nodes)addDiag(n.label,n.locator);
      if(p.image)for(const n of p.image.nodes)if(['工序候选','检验'].includes(n.role))addDiag(n.stepName||n.label,`${p.derived?'版面副本':'PDF'} P${p.page} ${n.id}`);
    }
  }
  const diagramLabels=[...diagramLoc.keys()];
  const descSet=new Set(descLabels.map(normLabel)),diagSet=new Set(diagramLabels.map(normLabel));
  const diagramOnly=diagramLabels.filter(l=>!descSet.has(normLabel(l)));
  const descriptionOnly=descLabels.filter(l=>!diagSet.has(normLabel(l)));

  const hazardCells=new Map<string,{label:string;locator:string;quote:string}>();
  const controlCells=new Map<string,{kind:string;label:string;locator:string;quote:string}>();
  for(const d of draft.documents)for(const row of d.drawing.sheets)for(const c of row.cells){
    if(c.kind==='危害表工序列'&&!hazardCells.has(c.locator))hazardCells.set(c.locator,{label:c.label,locator:c.locator,quote:c.quote});
    if(c.kind!=='危害表工序列'&&!controlCells.has(c.locator))controlCells.set(c.locator,{kind:c.kind,label:c.label,locator:c.locator,quote:c.quote});
  }
  const hazNorm=new Set([...hazardCells.values()].map(c=>normLabel(c.label)));
  const baseName=(s:string)=>normLabel(s).replace(/（[^）]*）/g,'').split(/[：:]/)[0];
  const hintsFor=(label:string,pool:string[])=>{
    const base=baseName(label);
    return pool.filter(p=>{const pb=baseName(p);return pb.length>=2&&(pb===base||base.startsWith(pb)||base.endsWith(pb)||pb.startsWith(base));}).slice(0,4);
  };
  const hazardLabels=[...hazardCells.values()].map(c=>c.label);
  const missingInHazard=descLabels.filter(l=>!hazNorm.has(normLabel(l))).map(label=>({label,hints:hintsFor(label,hazardLabels),locators:facts.filter(x=>x.kind==='工序'&&normLabel(x.value)===normLabel(label)).map(x=>x.locator)}));

  const marks=judgments.filter(x=>x.kind==='工序CCP标注');
  const ccpJudgments=judgments.filter(x=>x.kind==='CCP判定');
  const oprpJudgments=judgments.filter(x=>x.kind==='OPRP判定');
  const codes=unique([...marks,...ccpJudgments].map(x=>x.code).filter((x):x is string=>!!x)).sort();
  const ccpPairs=codes.map(code=>{
    const m=marks.filter(x=>x.code===code),t=ccpJudgments.filter(x=>x.code===code);
    return {code,stepNames:unique(m.map(x=>x.subject)),controlTableNames:unique(t.map(x=>x.subject)),nameSame:m.length===1&&t.length===1?normLabel(m[0].subject)===normLabel(t[0].subject):false,stepLocators:m.map(x=>x.locator),controlLocators:t.map(x=>x.locator)};
  });

  const crossReport={
    counts:{descriptionSteps:descLabels.length,diagramStepLabels:diagramLabels.length,hazardFirstColLabels:hazardLabels.length,controlPlanLabels:controlCells.size},
    diagramOnly:diagramOnly.map(label=>({label,diagramLocators:diagramLoc.get(label)||[],relatedDescriptionHints:hintsFor(label,descLabels)})),
    descriptionOnly:descriptionOnly.map(label=>({label,descriptionLocators:facts.filter(x=>x.kind==='工序'&&x.value===label).map(x=>x.locator),relatedDiagramHints:hintsFor(label,diagramLabels)})),
    missingInHazardFirstColumn:missingInHazard,
    ccpCodeComparison:ccpPairs,
    oprp:{count:oprpJudgments.length,rows:uniqueBy(oprpJudgments,x=>x.code||x.locator).map(x=>({code:x.code,subject:x.subject,locator:x.locator})),note:'OPRP 按原资料表还原；与 CCP 或危害表分类的差异不自动调整'},
    controlPlanCells:[...controlCells.values()],
    note:'按规范化括号/空白后精确同名统计；hints 仅为相似字样线索，未合并。未同名不等于遗漏，不自动补线、补工序或改写控制分类。',
  };
  const sameCodeDiffName=ccpPairs.filter(p=>!p.nameSame&&p.stepNames.length&&p.controlTableNames.length).length;
  out.push({
    identity:'SYSTEM_ASSESSMENT',engine:ENGINE,inputDigest,
    subject:'工艺图、工艺描述、危害分析表与控制计划表交叉核对',
    conclusion:`工艺描述 ${descLabels.length} 步、图示工序/检验标签 ${diagramLabels.length} 个；规范化后图有而描述无同名 ${diagramOnly.length} 项、描述有而图无同名 ${descriptionOnly.length} 项、危害表首列未同名 ${missingInHazard.length} 项（其中 ${missingInHazard.filter(x=>x.hints.length).length} 项存在相似字样线索）。原资料 CCP 编号对照 ${ccpPairs.length} 组（${sameCodeDiffName} 组编号对应但名称表述不同），OPRP 表识别 ${oprpJudgments.length} 行。`,
    basedOn:stepFacts.map(x=>x.id),comparedWith:[...marks,...ccpJudgments,...oprpJudgments].map(x=>x.id),adopted:false,report:crossReport,
  });

  // Product naming consistency from facts only.
  const names=uniqueBy(facts.filter(x=>x.kind==='产品名称'),x=>x.value);
  if(names.length>1){
    out.push({
      identity:'SYSTEM_ASSESSMENT',engine:ENGINE,inputDigest,
      subject:'原文产品名称表述一致性核对',
      conclusion:`同一任务资料出现 ${names.length} 种产品名称表述（${names.map(n=>n.value).join('、')}）；按原文位置分别保留，未自动判定为同一产品或别名。`,
      basedOn:names.map(x=>x.id),comparedWith:[],adopted:false,
      report:{names:names.map(n=>({value:n.value,locator:n.locator,quote:n.quote,note:n.note})),mode,note:'仅核对名称文本一致性，不决定产品登记或合并'},
    });
  }

  // Critical-limit text check: never a scientific validity proof.
  const cls=judgments.filter(x=>x.kind==='关键限值');
  if(cls.length){
    const checks=cls.map(cl=>{
      const ccpJud=ccpJudgments.find(c=>c.code&&c.code===cl.code);
      const stepFact=marks.find(m=>m.code&&m.code===cl.code);
      const linkedFact=stepFact?facts.find(f=>f.kind==='工序'&&normLabel(f.value)===normLabel(stepFact.subject)):undefined;
      return {locator:cl.locator,code:cl.code,subject:cl.subject,hasNumber:/\d/.test(cl.value),hasUnitOrSymbol:/℃|°C|mm|cm|秒|分钟|\bS\b|MPa|kPa|%|CFU|mg|Fe|SUS/i.test(cl.value),hasLimitRelation:/[-~～至<>≥≤]|不超过|不低于|范围/.test(cl.value),linkedCcpLocator:ccpJud?.locator,linkedFactLocator:linkedFact?.locator};
    });
    out.push({
      identity:'SYSTEM_ASSESSMENT',engine:ENGINE,inputDigest,
      subject:'原关键限值文本要素核对',
      conclusion:`对 ${cls.length} 项原关键限值文本做了数值、单位/符号与范围关系字符核对；该核对仅检查文本要素和编号引用一致性，不构成关键限值科学有效性、确认报告或监控有效性证明。`,
      basedOn:unique(facts.filter(f=>f.kind==='工序').map(f=>f.id)),comparedWith:cls.map(x=>x.id),adopted:false,
      report:{checks,disclaimer:'文本一致性核对，非关键限值科学有效性证明；企业须以现行法规、验证与确认证据独立判断'},
    });
  }
  return out;
}
