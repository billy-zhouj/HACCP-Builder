// V3.0 Stage 2 shared control suggestion engine adapter.
// Read-only bridges to src/lib/controlMatrix.ts, controlMechanisms.ts,
// controlBasis.ts, controlDecisions.ts, controlTerms.ts and hazardPathways.ts.
// None of the locked src/lib files are modified. No CCP/OPRP classification is
// auto-approved and no control effectiveness validation is claimed.

import { matrix, matchControl } from '@/lib/controlMatrix';
import { cards } from '@/lib/controlMechanisms';
import { basisCards, basisDecision } from '@/lib/controlBasis';
import { classDecision, classKeys } from '@/lib/controlDecisions';
import { controlTerms, resolveControl, type ControlCode } from '@/lib/controlTerms';
import { pathways, type PathwayId } from '@/lib/hazardPathways';
import type { EngineCandidate, EngineProduct, EngineSuggestionDraft } from './types';
import { extractConceptCode } from './types';

const matrixHazardSet = new Set(matrix.map((r) => r.hazard));

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

// Explicit bridges to matrix hazard buckets. Never implicit inside matchControl.
const TERM_ID_TO_MATRIX: Record<string, string> = {
  'phys.metalAny': 'phys.metal',
  'phys.metal': 'phys.metal',
  'phys.pack': 'phys.pack',
  'phys.pack.foreign': 'phys.pack',
  'phys.foreign': 'phys.foreign',
  'phys.machine': 'phys.machine',
  'phys.glass': 'phys.glass',
  'phys.plastic': 'phys.plastic',
  'chem.mycotoxin': 'chem.mycotoxin',
  'chem.af': 'chem.mycotoxin',
  'chem.afb1': 'chem.afb1',
  'chem.ot': 'chem.mycotoxin',
  'chem.ota': 'chem.mycotoxin',
  'chem.fum': 'chem.mycotoxin',
  'chem.don': 'chem.mycotoxin',
  'chem.pesticideResidues': 'chem.pesticideResidues',
  'chem.vet': 'chem.vet',
  'chem.aqua': 'chem.vet',
  'chem.pb': 'chem.pb',
  'chem.cd': 'chem.cd',
  'chem.excess': 'chem.excess',
  'chem.curing': 'chem.curing',
  'bio.bacteria': 'bio.bacteria',
  'bio.pathogens': 'bio.pathogens',
  'chem.allergen': 'chem.allergen',
  'chem.milkAllergen': 'chem.milkAllergen',
  'chem.eggAllergen': 'chem.eggAllergen',
  'chem.peanutAllergen': 'chem.peanutAllergen',
  'chem.nutAllergen': 'chem.nutAllergen',
  'chem.soyAllergen': 'chem.soyAllergen',
  'chem.wheatAllergen': 'chem.wheatAllergen',
  'chem.fishAllergen': 'chem.fishAllergen',
  'chem.crustAllergen': 'chem.crustAllergen',
};

const PATHOGEN_TERM_IDS = new Set([
  'bio.salmonella', 'bio.lm', 'bio.stec', 'bio.pathEcoli', 'bio.sa', 'bio.bc',
  'bio.cp', 'bio.brucella', 'bio.campy', 'bio.virus', 'bio.noro', 'bio.hav',
]);

function allergenSpecificCode(text: string): string {
  if (/虾|蟹|甲壳/.test(text)) return 'chem.crustAllergen';
  if (/乳|奶/.test(text)) return 'chem.milkAllergen';
  if (/蛋/.test(text)) return 'chem.eggAllergen';
  if (/花生/.test(text)) return 'chem.peanutAllergen';
  if (/大豆|黄豆|豆/.test(text)) return 'chem.soyAllergen';
  if (/小麦|麸质|面粉/.test(text)) return 'chem.wheatAllergen';
  if (/坚果|杏仁|核桃|腰果/.test(text)) return 'chem.nutAllergen';
  if (/鱼/.test(text)) return 'chem.fishAllergen';
  return 'chem.allergen';
}

export type MatrixHazardResolution = {
  matrixHazard: string | null;
  mappingKind: 'EXACT_MATRIX_HAZARD' | 'BRIDGED_MATRIX_HAZARD' | 'TEXT_KEYWORD_BRIDGE' | 'UNMAPPED';
  termId: string | null;
  mappingNote: string;
};

export function resolveMatrixHazard(candidate: { key: string; description: string }): MatrixHazardResolution {
  const conceptCode = extractConceptCode(candidate.key);
  const termId = conceptCode.startsWith('id:') ? conceptCode.slice(3) : null;
  const lookupCode = termId ?? conceptCode;

  if (matrixHazardSet.has(lookupCode)) {
    return {
      matrixHazard: lookupCode,
      mappingKind: 'EXACT_MATRIX_HAZARD',
      termId: termId ?? lookupCode,
      mappingNote: `危害编码 ${lookupCode} 直接命中控制矩阵 hazard 列。`,
    };
  }
  if (TERM_ID_TO_MATRIX[lookupCode]) {
    const target = TERM_ID_TO_MATRIX[lookupCode];
    return {
      matrixHazard: target,
      mappingKind: 'BRIDGED_MATRIX_HAZARD',
      termId: termId ?? lookupCode,
      mappingNote: `由显式桥接表将 ${lookupCode} 映射到控制矩阵危害编码 ${target}（非在 matchControl 内自动沿父类扩展）。`,
    };
  }
  if (PATHOGEN_TERM_IDS.has(lookupCode)) {
    return {
      matrixHazard: 'bio.pathogens',
      mappingKind: 'BRIDGED_MATRIX_HAZARD',
      termId: lookupCode,
      mappingNote: `控制矩阵未单列菌种 ${lookupCode}，显式桥接到生物性病原体通用矩阵编码 bio.pathogens；热杀灭等工艺参数需另行验证。`,
    };
  }

  const d = candidate.description;
  let byKeyword: string | null = null;
  if (/金属异物|金属碎片|金属残留|金属检测|金属屑/.test(d)) byKeyword = 'phys.metal';
  else if (/玻璃/.test(d)) byKeyword = 'phys.glass';
  else if (/过敏|致敏/.test(d)) byKeyword = allergenSpecificCode(d);
  else if (/农药残留|农残/.test(d)) byKeyword = 'chem.pesticideResidues';
  else if (/兽药残留|水产养殖用药|兽药/.test(d)) byKeyword = 'chem.vet';
  else if (/黄曲霉毒素B1/i.test(d)) byKeyword = 'chem.afb1';
  else if (/真菌毒素|霉菌毒素|黄曲霉/.test(d)) byKeyword = 'chem.mycotoxin';
  else if (/生长繁殖|增殖|时间温度失控|杀菌|存活/.test(d) && /菌|微生物/.test(d)) byKeyword = 'bio.bacteria';
  else if (/病原体|致病菌/.test(d)) byKeyword = 'bio.pathogens';
  else if (/添加剂|超范围或超量/.test(d)) byKeyword = 'chem.excess';
  else if (/铅污染|铅残留/.test(d)) byKeyword = 'chem.pb';
  else if (/镉污染|镉残留/.test(d)) byKeyword = 'chem.cd';

  if (byKeyword && matrixHazardSet.has(byKeyword)) {
    return {
      matrixHazard: byKeyword,
      mappingKind: 'TEXT_KEYWORD_BRIDGE',
      termId,
      mappingNote: `候选概念未直接给出矩阵危害编码，按危害描述关键词显式桥接到 ${byKeyword}；须企业核实桥接是否与危害实质一致。`,
    };
  }

  return {
    matrixHazard: null,
    mappingKind: 'UNMAPPED',
    termId,
    mappingNote: `未找到危害编码（conceptCode=${lookupCode}）到控制矩阵的显式映射，控制矩阵仅收录 25 个明确危害桶，未强行套用其他危害桶。`,
  };
}

function pathwayName(id: string): string {
  return pathways.find((p) => p.id === id)?.name ?? id;
}

function pathwayCheck(id: string): string {
  return pathways.find((p) => p.id === id)?.check ?? '核实现场发生途径';
}

export function selectPrimaryPathway(
  matrixHazard: string,
  candidate: EngineCandidate,
  stepName: string,
): { primary: string; alternatives: string[]; rationale: string } {
  const available: string[] = [...new Set<string>(matrix.filter((r) => r.hazard === matrixHazard).map((r) => r.pathway as string))];
  const text = `${stepName} ${candidate.description}`;
  const receiving = /验收|接收|收货|来料/.test(stepName);
  const pref: string[] = [];

  if (matrixHazard === 'chem.allergen' || matrixHazard.endsWith('Allergen')) {
    if (/错用|版本/.test(text)) pref.push('allergen.wrongLabel', 'allergen.omission');
    else if (/标签|漏标|声明/.test(text)) pref.push('allergen.omission', 'allergen.wrongLabel');
    else if (/交叉接触|交叉污染|共线/.test(text)) pref.push('allergen.contact', 'allergen.omission');
    else pref.push('allergen.omission', 'allergen.contact', 'allergen.wrongLabel');
  } else if (matrixHazard === 'bio.bacteria') {
    if (/杀菌|热处理|蒸煮|灭菌|存活|加热/.test(text)) pref.push('survival.general', 'growth.general');
    else pref.push('growth.general', 'survival.general');
  } else if (matrixHazard === 'bio.pathogens') {
    if (receiving) pref.push('input.raw');
    if (/清洗|漂洗|用水|冰/.test(text)) pref.push('process.medium');
    if (/包装|内包|冷却|即食/.test(text)) pref.push('environment.after');
    if (/人员|手/.test(text)) pref.push('cross.person');
    if (/器具|刀具|设备/.test(text)) pref.push('cross.tool');
    pref.push('input.raw', 'environment.site', 'process.medium');
  } else {
    if (receiving) pref.push('input.raw');
  }

  const primary = pref.find((p) => available.includes(p)) ?? available[0] ?? '';
  return {
    primary,
    alternatives: available.filter((p) => p !== primary).slice(0, 6),
    rationale: primary
      ? `在控制矩阵已收录的 ${available.length} 条候选途径中，结合工序「${stepName}」与危害描述优先级选定 ${primary}（${pathwayName(primary)}）。`
      : '控制矩阵未收录该危害编码的途径。',
  };
}

function scoreCodeForContext(code: string, stepName: string, pathwayId: string): number {
  let score = 0;
  if (/金属检测|金检/.test(stepName)) {
    if (code === 'METAL') score += 50;
    if (code === 'REJECT') score += 35;
    if (code === 'HOLD') score += 30;
  }
  if (/X射线|X光/.test(stepName) && code === 'XRAY') score += 50;
  if (/磁选/.test(stepName) && code === 'MAGNET') score += 45;
  if (/筛分|过筛/.test(stepName) && code === 'SIEVE') score += 45;
  if ((pathwayId === 'survival.general' || /杀菌|热处理|蒸煮|灭菌/.test(stepName)) && code === 'HEAT') score += 45;
  if (pathwayId === 'growth.general' && code === 'CHILL') score += 35;
  if (receivingLike(stepName) && code === 'RECEIVE') score += 35;
  if (receivingLike(stepName) && code === 'SUPPLIER') score += 30;
  if (/标签|贴标/.test(stepName) && (code === 'LABEL' || code === 'PACK_LABEL')) score += 40;
  if (/清洗|清洁/.test(stepName) && code === 'CLEAN') score += 35;
  if (/消毒/.test(stepName) && code === 'SANITIZE') score += 35;
  if (pathwayId === 'input.raw' && code === 'RECEIVE') score += 15;
  return score;
}

function receivingLike(stepName: string) {
  return /验收|接收|收货/.test(stepName);
}

const PARTNER_CODES: Record<string, string[]> = {
  METAL: ['REJECT', 'HOLD'],
  XRAY: ['REJECT', 'HOLD'],
  REJECT: ['METAL', 'XRAY'],
  HOLD: ['RECEIVE', 'METAL', 'XRAY'],
};

const BASIS_KEY_ZH: Record<string, string> = {
  science: '控制作用机理的科学依据资料',
  validation: '控制能力确认（validation）报告或文献依据',
  transfer: '将外部确认参数转化到本厂设备/产品条件的适用性证据',
  execution: '现场按程序实际执行的记录',
  verification: '独立于确认与执行的持续监控/验证证据（不得复用同一锚点）',
  changeReview: '工艺、配方、设备或法规变更后的复评依据',
};

const CLASS_KEY_ZH: Record<string, string> = {
  specific: '控制措施的专属性（是否针对该特定危害）',
  essential: '该步骤对预防/消除/降低危害的必要性',
  failureReviewed: '控制失效后果的严重程度评估记录',
  timely: '偏离发生时能否被及时发现并纠正的说明',
  criticalBoundary: '是否存在可测量的关键限值（区别于行动准则）',
  operationalCriterion: '是否适用可测量的行动准则（OPRP 方向）',
  laterSufficient: '下游是否存在充分且可靠的后续替代控制步骤',
};

function existingStepControlCodes(step: EngineProduct['processSteps'][number]): string[] {
  const codes = new Set<string>();
  for (const h of step.hazards) {
    for (const piece of String(h.controlMethod ?? '').split(/[;；、\n]/)) {
      const r = resolveControl(piece);
      if (r.status === 'EXACT') codes.add(r.ids[0]);
    }
  }
  return [...codes];
}

function placementNote(candidate: EngineCandidate): string {
  const loc = candidate.assessment?.controlLocation;
  if (loc === 'REVIEW_REQUIRED') return '控制位置与分类待核；候选措施不代表机理匹配或现场有效性已确认。';
  if (loc === 'THIS_STEP') return '与机理分级建议一致：机理建议本步控制，措施仍须确认参数与分类。';
  if (loc === 'DOWNSTREAM') return '注意交叉核对：机理分级建议由下游工序承接主要控制，本卡措施不应被误读为本步必须另设 CCP。';
  if (loc === 'PRP_BASELINE') return '注意交叉核对：机理分级建议本步按 PRP 基础前提管理，本卡措施属于候选管理活动而非强制 CCP/OPRP。';
  return '该候选未附带机理控制位置评估，控制落位需结合全流程拓扑人工确认。';
}

export function buildControlSuggestionsForCandidate(params: {
  candidate: EngineCandidate;
  product: EngineProduct;
  step: EngineProduct['processSteps'][number];
  stepName: string;
  entryMode: EngineSuggestionDraft['entryMode'];
  knowledgeVersion: string;
  ruleVersion: string;
  maxCodesPerHazard?: number;
}): EngineSuggestionDraft[] {
  const { candidate, product, step, stepName, entryMode, knowledgeVersion, ruleVersion } = params;
  const conceptKey = extractConceptCode(candidate.key);
  const resolution = resolveMatrixHazard(candidate);

  const scopePending = candidate.assessment?.ruleCode === 'PHYS.FOREIGN.CD_SCOPE_REVIEW';
  if (scopePending || !resolution.matrixHazard) {
    const gap: EngineSuggestionDraft = {
      entryMode,
      scope: { type: 'PROCESS_STEP', id: step.id, label: clip(`${stepName} · 控制建议缺证`, 200) },
      suggestionType: 'EVIDENCE_GAP',
      inputFacts: {
        logicalKey: `CONTROL_GAP|${step.id}|${candidate.key}`,
        productId: product.id,
        stepId: step.id,
        stepName,
        candidateKey: candidate.key,
        conceptKey,
        description: candidate.description,
        resolution: { mappingKind: resolution.mappingKind, termId: resolution.termId },
      },
      result: {
        kind: 'EVIDENCE_GAP',
        gapType: 'CONTROL_MATRIX_UNMAPPED',
        candidateKey: candidate.key,
        conceptKey,
        description: candidate.description,
        targetStepId: step.id,
        targetStepName: step.name,
        reason: scopePending ? '金检仅针对与机理匹配的金属；先明确异物材质，混合异物需拆分。' : resolution.mappingNote,
        manualReviewPrompts: [
          '确认该危害的主要发生/引入途径（原料带入、交叉污染、环境再污染、过程增殖或包装迁移等）。',
          '按机理检索适用的预防控制活动（前提方案 PRP、OPRP 或 CCP 候选）及配套确认/验证文献。',
          '若补充了企业经验证的措施与途径证据，可结合质量证据模块重新核对。',
        ],
        applicationBoundary: '缺证提示本身不要求写入具体控制措施；采纳仅表示将“需人工补充控制分析”这一待办记入本修订草稿建议采纳项。',
      },
      rationale: `系统未为「${candidate.description}」生成具体控制措施卡，原因：${resolution.mappingNote} 为避免跨危害桶误配，改产出缺证提示供企业补充分析。`,
      basis: [
        {
          sourceType: 'INTERNAL_RULE',
          code: 'controlMatrix',
          title: '显式控制措施映射矩阵（controlMatrix）覆盖边界',
          locator: 'src/lib/controlMatrix.ts：仅收录显式危害-途径-措施组合，matchControl 不沿父类术语扩展',
        },
      ],
      assumptions: ['当前危害描述与分类未能在已收录控制矩阵桶中精确定位。'],
      limitations: [
        '控制矩阵未映射不等于该危害不存在或不需要控制，仅代表系统显式措施表无对应自动建议。',
        '不得以相近名称的其他危害桶措施直接替代目标危害的控制分析，也不得以本缺证提示代替现场工艺评估。',
      ],
      missingFacts: [
        '该危害在本工艺中的实际发生途径与物料流向',
        '企业拟采用的具体控制活动、工艺参数及适用依据文献',
        '目标危害与候选控制活动之间作用机理的对应证明',
      ],
      knowledgeVersion,
      ruleVersion,
    };
    return [gap];
  }

  const matrixHazard = resolution.matrixHazard;
  const pathPick = selectPrimaryPathway(matrixHazard, candidate, stepName);
  const pathwayId = pathPick.primary;
  const rows = matrix.filter((r) => r.hazard === matrixHazard && r.pathway === pathwayId);
  const allCodes = [...new Set(rows.map((r) => r.code))];
  const maxCodes = Math.max(1, Math.min(params.maxCodesPerHazard ?? 3, 5));

  const orderedCodes = allCodes
    .map((code, idx) => ({ code, idx, score: scoreCodeForContext(code, stepName, pathwayId) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((x) => x.code);
  const chosenCodes = orderedCodes.slice(0, maxCodes);
  const otherCodes = orderedCodes.slice(maxCodes);
  const groupCodes = existingStepControlCodes(step);

  return chosenCodes.flatMap((code): EngineSuggestionDraft[] => {
    const term = controlTerms.find((t) => t.code === code);
    if (!term) return [];
    const typedCode: ControlCode = term.code;
    const [effect, condition, evidence, limit, locator] = cards[typedCode];
    const match = matchControl(matrixHazard, pathwayId, code, groupCodes);
    const bCard = basisCards.find((b) => b.code === code);
    const basisEval = basisDecision(code, []);
    const classEval = classDecision([], 'CCP');
    const partnerCodes = PARTNER_CODES[code] ?? [];

    const limitations = [
      `措施作用局限（机理卡原文）：${limit}`,
      '措施描述的是管理活动，不自动决定其 HACCP 管理类别；CCP/OPRP/PRP 分类须由企业补齐判定树事实后确认。',
      '控制建议未经本企业确认与验证不得作为已验证有效的关键限值或行动准则；采纳建议不等于批准或验证。',
      `措施组合匹配状态为 ${match.status}：${match.reason}`,
      placementNote(candidate),
    ];
    if (resolution.mappingKind !== 'EXACT_MATRIX_HAZARD') {
      limitations.push(`危害桶桥接限制：${resolution.mappingNote}`);
    }
    if (pathPick.alternatives.length > 0) {
      limitations.push(
        `途径选择限制：当前主途径为 ${pathwayId}（${pathwayName(pathwayId)}），该危害在矩阵中还有其他途径（${pathPick.alternatives.map(pathwayName).join('、')}）未逐一展开，请结合现场核实后重分析。`,
      );
    }
    if (locator.startsWith('ISO')) {
      limitations.push(`定位号说明：${locator} 为复核提示定位（ISO 编码指 ISO 22002:2025 相关参考定位），不是该标准强制规定企业必须采用本措施的宣称。`);
    }

    const missingFacts = [
      ...basisEval.missing.map((k) => BASIS_KEY_ZH[k] ?? k),
      ...classEval.missing.map((k) => CLASS_KEY_ZH[k] ?? k),
    ];

    return [{
      entryMode,
      scope: { type: 'PROCESS_STEP', id: step.id, label: clip(`${stepName} · ${term.name}（针对：${candidate.description}）`, 200) },
      suggestionType: 'CONTROL_RECOMMENDATION',
      inputFacts: {
        logicalKey: `CONTROL_RECOMMENDATION|${step.id}|${candidate.key}|${code}|${pathwayId}`,
        productId: product.id,
        stepId: step.id,
        stepName,
        candidateKey: candidate.key,
        conceptKey,
        description: candidate.description,
        matrixHazard,
        mappingKind: resolution.mappingKind,
        pathwayId,
        controlCode: code,
      },
      result: {
        kind: 'CONTROL_RECOMMENDATION',
        candidateKey: candidate.key,
        conceptKey,
        targetHazardDescription: candidate.description,
        targetStepId: step.id,
        targetStepName: step.name,
        controlCode: code,
        controlName: term.name,
        controlGroup: term.group,
        controlEnglishName: term.en,
        matrixHazard,
        mappingKind: resolution.mappingKind,
        mappingNote: resolution.mappingNote,
        pathwayId,
        pathwayName: pathwayName(pathwayId),
        pathwayCheckPrompt: pathwayCheck(pathwayId),
        alternativePathwayIds: pathPick.alternatives,
        effect,
        applicableCondition: condition,
        evidenceToCheck: evidence,
        limit,
        reviewLocator: locator,
        verificationPrompt: bCard?.verification ?? '',
        validationPrompt: bCard?.validation ?? '',
        methodCardCode: bCard?.method ?? 'CX-05',
        matchStatus: match.status,
        matchReason: match.reason,
        existingStepControlCodes: groupCodes,
        partnerCodes,
        otherCandidateControlCodes: otherCodes,
        assessmentControlLocation: candidate.assessment?.controlLocation ?? null,
        placementNote: placementNote(candidate),
        managementClassHint: 'PENDING_CLASSIFICATION',
        classificationCheck: {
          candidate: classEval.candidate,
          state: classEval.state,
          missing: classEval.missing,
          missingLabels: classEval.missing.map((k) => CLASS_KEY_ZH[k] ?? k),
        },
        basisCheck: {
          state: basisEval.state,
          missing: basisEval.missing,
          missingLabels: basisEval.missing.map((k) => BASIS_KEY_ZH[k] ?? k),
          reason: basisEval.reason,
        },
        applicationBoundary: '采纳后写入本修订草稿的建议采纳项（v3.suggestion FieldFact），不自动写入 Hazard.controlMethod，不直接判定 CCP/OPRP，也不表示控制已验证有效。',
      },
      rationale: clip(
        `针对「${stepName}」的「${candidate.description}」，桥接控制矩阵编码 ${matrixHazard} / ${pathwayId} 得到候选措施「${term.name}」（${code}）：${effect}。适用条件：${condition}；匹配状态 ${match.status}（${match.reason}）。${placementNote(candidate)}`,
        4000,
      ),
      basis: [
        {
          sourceType: 'KNOWLEDGE_CARD',
          code: clip(`CM-${code}`, 120),
          title: clip(`控制机理卡与控制活动词表：${term.name}（${code}）`, 300),
          locator: clip(`${locator}（复核提示定位，非标准强制要求本措施）`, 500),
        },
        {
          sourceType: 'INTERNAL_RULE',
          code: 'controlMatrix',
          title: '显式控制措施映射矩阵与机理匹配规则',
          locator: clip(`matchControl(hazard=${matrixHazard}, pathway=${pathwayId}, code=${code}) → ${match.status}`, 500),
        },
        {
          sourceType: 'KNOWLEDGE_CARD',
          code: clip(bCard?.method ?? 'CX-05', 120),
          title: clip(`控制依据卡 ${bCard?.method ?? 'CX-05'}：目标、适用范围、确认与持续验证要求`, 300),
          locator: clip(`goal=${bCard?.goal ?? effect}；verification=${bCard?.verification ?? ''}`, 500),
        },
      ],
      assumptions: [
        `危害桶映射说明：${resolution.mappingNote}`,
        `途径选择说明：${pathPick.rationale}`,
        '控制活动尚视为候选方案，未假定其参数已经确认或现场已持续执行。',
      ],
      limitations: limitations.map((s) => clip(s, 500)),
      missingFacts: missingFacts.map((s) => clip(s, 500)),
      knowledgeVersion,
      ruleVersion,
    } satisfies EngineSuggestionDraft];
  });
}

export type { PathwayId };
