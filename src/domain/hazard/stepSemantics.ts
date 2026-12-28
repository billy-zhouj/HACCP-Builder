import type { HazardSuggestion } from '@/domain/hazard/hazardLibrary';

// General food-process operation semantics for screening candidates only.
// Never product-specific (no tea/matcha/etc. keywords) and never a CCP/CL or
// significance conclusion. Strict aliases live in qKnowledge.stepClass; this
// module only supplements single-operation steps that strict aliases leave
// undefined. Multi-operation compounds and packaging-material logistics are
// intentionally left without auto candidates (clarifying questions only).
export type SemanticStep = {
  name: string;          // internal category used for context/routing lookup
  label: string;         // human-readable operation category shown in basis
  extra?: HazardSuggestion[];
  useBase?: boolean;     // false: do not pull LIBRARY template for name
  routeName?: string;    // override passed to routeHints (default: name)
  questions?: string[];
  matchNote?: string;    // optional custom note replacing default semantic-match question
  basisTag?: string;     // optional provenance prefix for candidate basis strings
};

// Pre-resolved per-step semantic result supplied by an external resolver (e.g. the
// local embedding model). Injected into screenProduct/screenPlan without making
// the synchronous screening engine depend on any model runtime.
export type StepOverride = {
  sem?: SemanticStep;
  questions?: string[];
  suppressUnmatchedHint?: boolean; // true when override supplies its own specific unmatched/ambiguous questions
};
export type StepOverrideMap = ReadonlyMap<string, StepOverride>;

const NEGATIVE = /^(?:不|非|未|无需|禁止)|(?:失败|作废|取消|无效)$/;
const COMPOUND = /[、/／;；]|及|后/;
const PACK_MATERIAL = /(?:包材|包装材料|包装瓶|塑料瓶|瓶盖|纸箱|纸盒|卷膜)/;
const BIO = 'BIOLOGICAL' as const;
const PHYS = 'PHYSICAL' as const;

export function semanticStep(raw: string): SemanticStep | undefined {
  const s = raw
    .normalize('NFKC')
    .trim()
    .replace(/\s*\(?CCP[- ]?\d+[A-Z]?\)?$/i, '')
    .replace(/\s+/g, '');
  // Step labels are concise phrases: reject narrative sentences / clauses.
  if (!s || s.length > 24 || /[，。；：！？,.;:!?]/.test(s) || NEGATIVE.test(s)) return undefined;

  // Standard combined receiving of raw materials (optionally with packaging
  // materials). Pure packaging-material acceptance stays strict/manual.
  if (/^(?:原料|原辅料)(?:[、和](?:包材|包装材料))?(?:的)?(?:验收|接收|收货)$/.test(s)) {
    return { name: '收货（原料接收）', label: '原料接收' };
  }

  // Exclude multi-operation / multi-target compounds (e.g. 杀菌、冷却, 包装/分装).
  if (COMPOUND.test(s)) return undefined;
  // Exclude packaging-material storage/disinfection/receiving logistics.
  if (PACK_MATERIAL.test(s) && /验收|接收|储存|存放|消毒|杀菌|灭菌/.test(s)) return undefined;

  // 1. Metal detection by operation semantics.
  if (/金属(?:异物)?(?:检测|探测|检验)|金检|金探/.test(s) && !/失败|不/.test(s)) {
    return { name: '金属检测', label: '金属检测' };
  }

  // 2. Sterilization / pasteurization-like killing operations (method not assumed).
  if (/灭菌|杀菌/.test(s)) {
    return {
      name: '杀菌',
      label: '杀菌/灭菌处理',
      extra: [
        { type: BIO, description: '杀菌/灭菌强度或处理覆盖不足导致目标微生物存活' },
      ],
      questions: ['请核实杀菌/灭菌方式（热、蒸汽、气流、辐照、紫外等）、对象微生物与确认参数；不同方式杀灭机制不同，不能仅按名称推定效果。'],
    };
  }

  // 3. Drying / dehydration.
  if (/干燥|烘干|初烘|复烘|焙干|脱水|烘焙|焙火/.test(s) && !/贮存|储存|存放/.test(s)) {
    return {
      name: '干燥',
      label: '干燥/脱水',
      useBase: false,
      extra: [
        { type: BIO, description: '水分活度控制不足时病原体增殖风险（抑制生长不等于杀灭）' },
      ],
      questions: ['请核实干燥终点的实际水分或水分活度、冷却方式与防潮包装状态；抑制生长不等于杀灭已有微生物。'],
    };
  }

  // 4. Cooling / cooling-dehumidifying. Avoids the meat-oriented Clostridium
  // cooling template; offers generic recontamination/moisture clues instead.
  if (/冷却除湿|冷却|降温|摊凉/.test(s)) {
    return {
      name: '冷却除湿',
      routeName: '',
      label: '冷却/除湿',
      useBase: false,
      extra: [
        { type: BIO, description: '冷却/降温过程中接触环境、冷凝水或设备表面引起再污染' },
        { type: BIO, description: '降温或除湿不充分导致后续存放吸潮霉变' },
      ],
      questions: ['请核实冷却除湿的时间、温度、湿度、物料水分活度及环境/接触面卫生，不直接套用熟食冷却增菌模板。'],
    };
  }

  // 5. Only explicitly ambient/dry storage maps to the dry-storage template.
  if (/常温(?:储存|贮存|存放)|干储|干货储存/.test(s)) {
    return {
      name: '干储存',
      label: '常温干藏',
      questions: ['请核实库房温湿度记录、包装密封性与虫害管理；如实际为低温或气调储存，请改按相应条件识别。'],
    };
  }

  // 6. Cutting / chopping / comminuting into pieces (grinding handled below).
  if (/切(?:叶|片|丝|丁|段|块|碎|条)|碎切|切碎|破碎|斩切|切段/.test(s) && !/磨|粉碎/.test(s)) {
    return { name: '切割/切片', label: '切分/碎切' };
  }

  // 7. Grinding / milling.
  if (/粉碎|研磨|碾磨|细磨|磨粉|超微磨/.test(s)) {
    return { name: '研磨', label: '粉碎/研磨' };
  }

  // 8. Mechanical separation / sorting / de-stemming.
  if (/分离|去梗|除梗|除茎|去杂|除杂|风选|色选|分级/.test(s)) {
    return {
      name: '分选',
      label: '机械分选/去杂',
      useBase: false,
      extra: [
        { type: PHYS, description: '分选/去杂设备磨损或脱落部件混入金属等硬质异物' },
      ],
      questions: ['分选/去杂主要去除夹杂物或调整规格，通常不构成病原杀灭步骤；请核实除杂效率与设备维护。'],
    };
  }

  // 9. Washing / rinsing of food material.
  if (/清洗|漂洗|冲洗/.test(s) && !/设备清洗|车间清洗|消毒/.test(s)) {
    return { name: '清洗/漂洗', label: '清洗/漂洗' };
  }

  // 10. Mixing / blending.
  if (/混合|调配|拼配|拌匀|匀堆/.test(s)) {
    return { name: '混合/调配', label: '混合/调配' };
  }

  // 11. Inner packaging / portion packaging (exclude disinfection, outer carton).
  if (/包装/.test(s) && !/材料|外包|装箱|封箱|包材|礼盒|消毒/.test(s)) {
    return { name: '包装', label: '内包装/定量包装' };
  }
  if (/灌装|充填/.test(s) && !/消毒/.test(s)) {
    return { name: '灌装', label: '灌装/充填' };
  }

  return undefined;
}

// Non-candidate guidance for steps intentionally left without candidates.
export function semanticStepQuestions(raw: string): string[] {
  const s = raw.normalize('NFKC').replace(/\s+/g, '');
  if (!s || NEGATIVE.test(s) || s.length > 24 || /[。；：]/.test(s)) return [];
  if (COMPOUND.test(s) && /验收|杀菌|灭菌|冷却|包装|干燥|入库|储存|切|分/.test(s)) {
    return [`工序「${raw}」包含多个操作或对象，未自动套用单一工序候选；建议拆分工序，或分别按各子操作的作业方式、投入物和接触面识别危害。`];
  }
  if (PACK_MATERIAL.test(s) && /验收|接收|储存|存放|消毒/.test(s)) {
    return [`工序「${raw}」属于包装材料验收/贮存/消毒环节，请按食品接触材料标准与材质特性核对迁移、污染和清洁消毒残留风险，不套用食品原料候选。`];
  }
  if (/贮存|储存|贮青|储青|存放|入库|暂存|仓储|储藏/.test(s) && !/冷藏|冷冻|冷链|常温|干储/.test(s)) {
    return [`工序「${raw}」未指明温湿度条件，未自动套用常温干藏模板；请先核实实际储存温度、湿度与包装密封状态（干藏、冷藏、冷冻对应的微生物风险不同）。`];
  }
  if (/装箱|外包装/.test(s)) {
    return [`工序「${raw}」属于外包装/装箱环节，请核对外包装标识与内包装标签/批次一致性、纸箱与封箱材料卫生，不自动套用内包装候选。`];
  }
  return [];
}
