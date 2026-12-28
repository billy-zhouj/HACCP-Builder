import type { HazardSuggestion } from '@/domain/hazard/hazardLibrary';
import { candidateConceptKey, conceptCode, hazardConceptKey } from '@/modules/screening/hazardConcept';
import { stepClass } from '@/modules/screening/qKnowledge';

// Packaging-material (包材) hazard enrichment for the live screening service.
// Kept as a pure post-pass over screenProduct reports and applied ONLY in
// screeningService (shared by GET display and POST candidate adoption), so the
// legacy synchronous screenPlan signature and frozen F01-F06 snapshots stay
// byte-identical.
//
// Principles implemented here (from HACCP / PRP expert review):
// - Inner food-contact material hazards are emitted at packaging-material
//   receiving (standalone or combined "原料、包材验收"), driven by actual inner
//   contact material composition (packagingType + material qualifiers in the
//   step name), never indiscriminately across plastic / metal / glass / paper.
// - Outer packaging (纸箱 / 外包装材料 / 礼盒) does NOT receive inner migration
//   candidates.
// - At inner packaging (包装/定量包装/内包装), chemical migration from the same
//   upstream packaging source is linked to upstream receiving control (OPRP/PRP)
//   instead of being re-proposed as a conflicting non-significant duplicate —
//   unless the product has no packaging receiving step at all, in which case a
//   general migration candidate is surfaced here. Emphasis at inner packaging
//   is placed on seal integrity, post-pack (no subsequent kill step) exposure
//   and process-specific physical debris.
// - Sanitizer residue is only proposed when a chemical sanitizing agent is
//   actually indicated in the step name. UV / ozone / ethanol questions explain
//   their real-world limits and never label surface wiping as "sterilization".

type PackHazard = { type: string; description: string; originFacts?: unknown };
export type PackStepInput = { id: string; name: string; hazards: PackHazard[] };
export type PackProductInput = {
  id: string;
  packagingType?: string | null;
  processSteps: PackStepInput[];
};

type Candidate = HazardSuggestion & {
  key: string;
  basis: string[];
  materialIds: string[];
  existing: boolean;
};

type StepReportLike = {
  stepId: string;
  questions: string[];
  candidates: Candidate[];
};

type StepReportOut<T> = Omit<T, 'questions' | 'candidates'> & {
  questions: string[];
  candidates: Candidate[];
};

const GEN_MIGRATION_DESC = '食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）';

type MaterialProfile = {
  filmPlastic: boolean;
  laminated: boolean;
  metalCan: boolean;
  glass: boolean;
  paperInner: boolean;
  hasInnerContactText: boolean;
};

function detectMaterials(packagingType: string, stepName: string): MaterialProfile {
  // Strip outer-packaging-only tokens so 纸箱/外包装 does not masquerade as an
  // inner paperboard contact material.
  const raw = `${packagingType}；${stepName}`;
  const innerText = raw.replace(/外包装(?:材料)?|纸箱|外箱|礼盒|封箱胶带/g, ' ');
  const filmPlastic = /复合膜|卷膜|复合袋|铝箔袋|铝塑|塑料袋|真空袋|塑料膜|内膜袋|塑料瓶|PE膜|PP膜|PET/i.test(innerText);
  const laminated = /复合膜|复合袋|卷膜|铝箔|铝塑|复合纸|纸塑|复合罐|纸罐/.test(innerText);
  const metalCan = /马口铁|金属罐|铁罐|铝罐/.test(innerText);
  const glass = /玻璃/.test(innerText);
  const paperInner = /纸基|纸罐|纸杯|淋膜纸|复合纸/.test(innerText);
  const hasInnerContactText =
    filmPlastic || laminated || metalCan || glass || paperInner ||
    /内包材|内包装材料|食品接触材料|内袋|瓶盖/.test(raw);
  return { filmPlastic, laminated, metalCan, glass, paperInner, hasInnerContactText };
}

function isOuterPackStep(stepName: string): boolean {
  const s = stepName.normalize('NFKC');
  if (!/外包装材料|外包材|外包装验收|纸箱|外箱|礼盒|封箱/.test(s)) return false;
  return !/内包材|内包装材料|复合膜|塑料瓶|玻璃瓶|马口铁|铝罐/.test(s);
}

function isPackReceivingStep(raw: string): boolean {
  if (isOuterPackStep(raw)) return false;
  if (stepClass(raw) === '内包材验收') return true;
  return /包材|包装材料/.test(raw) && /验收|接收|收货/.test(raw);
}

function isPackStorageStep(raw: string): boolean {
  return !isOuterPackStep(raw) && /包材|包装材料/.test(raw) && /储存|存放|贮存/.test(raw) && !/验收/.test(raw);
}

function isPackDisinfectStep(raw: string): boolean {
  return !isOuterPackStep(raw) && /包材|包装材料/.test(raw) && /消毒|清洁/.test(raw) && !/验收/.test(raw);
}

function isChemicalSanitizerStep(raw: string): boolean {
  return /酒精|乙醇|含氯|消毒剂|次氯酸|过氧乙酸/.test(raw);
}

function makeItem(
  type: HazardSuggestion['type'],
  description: string,
  basis: string,
): HazardSuggestion & { basisLine: string } {
  return { type, description, basisLine: basis };
}

// Build packaging-specific candidate items for a given step.
function buildPackagingCandidates(
  rawStepName: string,
  mat: MaterialProfile,
  role: 'receiving' | 'storage' | 'disinfect' | 'inner_pack',
  hasPackReceivingInProduct: boolean,
): { items: Array<HazardSuggestion & { basisLine: string }>; questions: string[] } {
  const questions: string[] = [];
  const items: Array<HazardSuggestion & { basisLine: string }> = [];

  if (role === 'receiving') {
    items.push(makeItem(
      'CHEMICAL',
      GEN_MIGRATION_DESC,
      '包材补充 · 内包材化学迁移：供方食品接触材料符合性声明、第三方型式检验报告（频次按风险定，常见做法每年至少1次）与批批随货合格证明；材质限量参照 GB 4806.1 及对应材质标准（GB 4806.7 塑料、GB 4806.9 金属等）与 GB 9685，版本以现行有效文本核实。',
    ));
    if (mat.laminated) {
      items.push(makeItem(
        'CHEMICAL',
        '复合包材溶剂残留或油墨、粘合剂迁移污染',
        '包材补充 · 复合/印刷包材：干法复合溶剂残留、油墨或粘合剂迁移污染内装食品；油墨印刷面不得直接接触食品，复合膜袋可参照 GB/T 28118 并核实其适用范围，溶剂/残留项目按材质标准核实。',
      ));
    }
    if (mat.metalCan) {
      items.push(makeItem(
        'CHEMICAL',
        '金属罐内涂层或密封胶迁移、脱落污染',
        '包材补充 · 金属容器内涂层与密封胶：基材按 GB 4806.9、内涂层应按 GB 4806.10 涂料及涂层标准核对（注意区分：金属基材标准不能替代涂层标准），密封胶相关标准需核实；关注涂层附着力与破损脱落。',
      ));
    }
    items.push(makeItem(
      'BIOLOGICAL',
      '内包材表面微生物污染（供方储运或防护不当沾染）',
      '包材补充 · 包材表面微生物：供方生产/储运防护不当可致内表面沾染微生物；低水分食品中通常不繁殖，但耐干燥霉菌酵母可存活。内包装后无杀菌工序时，包材微生物卫生即为关键防线（粉料气流灭菌不能消除内包材携菌）。',
    ));
    items.push(makeItem(
      'PHYSICAL',
      '包材异物附着、针孔破损或碎片混入',
      '包材补充 · 包材物理缺陷：针孔、折裂、破损、异物附着或分切毛边/碎屑随包材进入内包装；到货目视验收与包装完整性（针孔/密封）抽检。',
    ));
    questions.push(
      '内包材验收控制要点：合格供方准入、食品接触材料符合性声明/型式检验报告是否覆盖本批材质与接触食品类型、批批随货报告查验、针孔/破损/异味判退准则。',
    );
    if (mat.laminated || mat.metalCan) {
      questions.push('双酚A 适用边界核实：双酚A 主要与聚碳酸酯或环氧涂层相关，普通 PE/PP 复合膜不直接推定双酚A；如本包材含环氧内涂或相关涂层，再按材质标准核对该项目。');
    }
    questions.push('核实内包材与外包装纸箱是否分区验收和存放；外包装材料不直接套用内包材迁移候选。');
  }

  if (role === 'storage') {
    items.push(makeItem(
      'BIOLOGICAL',
      '包材储存防护不当引起受潮霉变或表面微生物污染',
      '包材补充 · 包材储存卫生：受潮、雨淋或存放环境不洁可致包材外表面/内表面污染或纸基材质霉变；离地离墙、阴凉干燥、避光防潮、防虫防鼠为 PRP 基础控制。',
    ));
    questions.push(
      '包材储存 PRP 要点：离地离墙与清洁隔离、防虫鼠与外来异物侵入、与有异味/油污/有毒有害物料分储、原包装防护完好及不合格包材隔离标识。',
    );
  }

  if (role === 'disinfect') {
    items.push(makeItem(
      'BIOLOGICAL',
      '内包材消毒不彻底或清洁后污染导致微生物残留',
      '包材补充 · 包材使用前处理：内包材微生物控制依赖经验证的处理方式与清洁传入流程；低水分产品内包装后无杀菌工序，不能依赖粉料杀菌消除包材携菌。',
    ));
    if (isChemicalSanitizerStep(rawStepName)) {
      items.push(makeItem(
        'CHEMICAL',
        '包材化学消毒剂残留污染产品',
        '包材补充 · 化学消毒残留（仅在本工序明确使用化学消毒剂时提出）：核实消毒剂食品接触适用性、配制浓度、作用时间、沥干/挥发或去残留措施及残留限值依据。',
      ));
      questions.push('化学消毒剂处理包材须验证浓度、接触时间和残留控制，避免药剂直接污染低水分粉体。');
    }
    questions.push(
      '包材表面消毒方式的局限核实：紫外线对铝箔复合膜褶皱/内袋叠压处有遮挡死角；臭氧受浓度、湿度、作用时间影响且须控残留与职业暴露；乙醇对袋内褶皱覆盖有限且有易燃和残留风险——上述方式均不宜简单称为“灭菌”，需有验证数据支撑。',
    );
    questions.push('脱外包进入清洁/内包装区流程是否与包材消毒衔接，避免脱包后二次污染；内面接触消毒须确认包材耐受性（如复合膜油墨层损伤）。');
  }

  if (role === 'inner_pack') {
    items.push(makeItem(
      'BIOLOGICAL',
      '内包装封口密封不良导致外界污染与吸潮霉变',
      '包材补充 · 内包装后无杀菌防线：热封温度/压力/时间不当或封口夹粉、针孔使阻隔失效，外界微生物或湿气进入包装；对低水分粉体，吸潮可致水分活度上升和储藏期霉变。',
    ));
    if (!hasPackReceivingInProduct) {
      items.push(makeItem(
        'CHEMICAL',
        GEN_MIGRATION_DESC,
        '包材补充 · 内包装食品接触迁移（本产品流程未识别到独立内包材验收工序，故在本步提示）：核实包材供方型检报告与迁移项目控制。',
      ));
    } else {
      questions.push(
        '迁移危害上下游衔接：内包材化学迁移（塑化剂/溶剂/涂层等）若已由上游包材验收或供应商准入控制（如 OPRP/PRP），本步作为同一来源危害的延续确认，不重复另设控制点；请核实本步热封温度是否显著促进迁移，若是则重新评估显著性。',
      );
    }
    if (mat.glass) {
      items.push(makeItem(
        'PHYSICAL',
        '玻璃包装破损或玻璃碎片混入',
        '包材补充 · 玻璃容器物理危害：玻璃罐/瓶碰撞、磕口或机械冲击产生玻璃碎片混入；核实空瓶检查、输送防碰撞与破损清场程序。',
      ));
    }
    questions.push(
      '内包装包材控制要点：包材脱外包与洁净传入隔离、内包材清洁/消毒效果验证（不得以未验证方式替代控制）、热封参数与封口完整性抽检记录、油墨/粘合剂/溶剂符合性报告与当前材质核对。',
    );
  }

  return { items, questions };
}

export function applyPackagingScreening<T extends { steps: StepReportLike[] }>(
  report: T,
  product: PackProductInput,
): T {
  const packType = product.packagingType ?? '';
  // Whether any inner-pack receiving step exists in the product flow.
  const hasPackReceiving = product.processSteps.some((s) => isPackReceivingStep(s.name));

  const nextSteps = report.steps.map((st) => {
    const ps = product.processSteps.find((s) => s.id === st.stepId);
    if (!ps) return st;
    const raw = ps.name;

    const role: 'receiving' | 'storage' | 'disinfect' | 'inner_pack' | null = isPackReceivingStep(raw)
      ? 'receiving'
      : isPackStorageStep(raw)
        ? 'storage'
        : isPackDisinfectStep(raw)
          ? 'disinfect'
          : isInnerPackRole(raw, st)
            ? 'inner_pack'
            : null;
    if (!role) return st;

    // For inner-pack role, only add inner-pack items if the packaging material
    // is actually inner-contact (packagingType could list only outer cartons).
    const mat = detectMaterials(packType, raw);
    if (role !== 'inner_pack' && isOuterPackStep(raw)) return st;

    const built = buildPackagingCandidates(raw, mat, role, hasPackReceiving);
    // Filter role-candidates for outer-only packagingType on generic combined steps:
    // when packagingType explicitly exists and has NO inner-contact indicators, skip
    // inner migration candidates and ask instead.
    const skipInnerItems =
      packType.trim().length > 0 && !mat.hasInnerContactText && role === 'receiving';

    const candidates = st.candidates.map((c) => ({ ...c, basis: [...c.basis], materialIds: [...c.materialIds] }));
    let addedCount = 0;
    for (const item of built.items) {
      if (skipInnerItems) continue;
      const key = candidateConceptKey(item.type, item.description);
      const prev = candidates.find((c) => (c.key ?? candidateConceptKey(c.type, c.description)) === key);
      if (prev) {
        prev.key = prev.key ?? key;
        if (!prev.basis.includes(item.basisLine)) prev.basis.push(item.basisLine);
        prev.existing = prev.existing || product.processSteps
          .find((s) => s.id === st.stepId)!
          .hazards.some((h) => h.type === item.type && hazardConceptKey(h.type, h.description, h.originFacts) === key);
        continue;
      }
      const stepHazards = ps.hazards ?? [];
      candidates.push({
        type: item.type,
        description: item.description,
        key,
        basis: [item.basisLine],
        materialIds: [],
        existing: stepHazards.some(
          (h) => h.type === item.type && hazardConceptKey(h.type, h.description, h.originFacts) === key,
        ),
      });
      addedCount++;
    }

    // Clean up stale "no candidates" / "packaging excluded" questions once we
    // provide packaging candidates on this step; preserve all other questions.
    const nowHasPackCandidates = !skipInnerItems &&
      (addedCount > 0 || (role === 'receiving' && candidates.some((c) => conceptCode(c.description) === 'chem.pack.migration')) ||
        (role === 'inner_pack' && candidates.some((c) => conceptCode(c.description) === 'bio.pack.seal')));
    const questions = [...new Set([...st.questions, ...(nowHasPackCandidates ? built.questions : [])])].filter((q) => {
      if (!nowHasPackCandidates) return true;
      if (q.startsWith('未生成候选，不代表无危害。')) return false;
      if (q.includes('此处仅对原辅料提示原料接收候选')) return false;
      if (q.includes('不套用食品原料候选。') && /包材|包装材料/.test(q)) return false;
      return true;
    });
    if (role === 'receiving' && /包材|包装材料/.test(raw) && /原料|原辅料/.test(raw)) {
      questions.push('本步同时接收食品原料与包材：上述“包材补充”候选针对内包装材料部分，原辅料候选针对食品原料部分；请分别核对适用对象、判退准则与是否拆分验收管理。');
    }
    if (skipInnerItems) {
      questions.push(`产品包装描述「${packType}」未识别到明确内接触食品包材特征，未硬套内包材迁移候选；请补充内包材具体材质（如复合膜/塑料瓶/金属罐/玻璃罐）后再核对。`);
    }

    return {
      ...st,
      questions: [...new Set(questions)],
      candidates,
    } as StepReportOut<typeof st>;
  });

  return { ...report, steps: nextSteps };
}

function isInnerPackRole(raw: string, st: StepReportLike): boolean {
  if (/外包|装箱|封箱|包材|材料|消毒/.test(raw)) return false;
  if (stepClass(raw) === '包装') return true;
  return st.candidates.some((c) => {
    const code = conceptCode(c.description);
    return code === 'bio.pack.recontam' || code === 'phys.pack.foreign';
  });
}
