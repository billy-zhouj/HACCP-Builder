// Mechanism-based significance assessment engine (pure, deterministic).
//
// Source of judgments: food-safety mechanisms + general statutory standards
// (GB 2761/2762/2763, GB 4806 series, GB 9685, GB 14881-2025, GB 29921) + facts of the
// product's OWN process graph (same-branch reachability, unsterilized-merge
// topology, low-moisture aw, local material inputs). Never references any
// external sample/reference plan document.
//
// Unified Codex 2022 / ISO 22000 alignment (D2: inherent risk vs control placement):
//   severity, likelihood  = inherent severity and likelihood AT THIS STEP (not
//                           discounted by downstream kill/drying/CD removal).
//   significance          = matrixSignificance(severity, likelihood) — pure inherent
//                           significance at this step.
//   controlLocation       = WHERE preventive control is placed, decided separately
//                           by decision-tree logic and route topology (Q1 PRP ->
//                           PRP_BASELINE; Q3 later reliable kill/interception ->
//                           DOWNSTREAM; Q4 this step's specific control -> THIS_STEP).
//   So a hazard can be significant (YES) at receiving yet be controlled downstream
//   (controlLocation='DOWNSTREAM', requiresPreventiveControl=true).

import { severityLabels, likelihoodLabels, matrixSignificance, type SeverityKey, type LikelihoodKey } from '@/domain/screening/planAssessment';
import { buildStepContexts, type StepContext, type ProductLike } from '@/modules/screening/significanceContext';

export { SIGNIFICANCE_MATRIX, matrixSignificance } from '@/domain/screening/planAssessment';
export type { SeverityKey, LikelihoodKey } from '@/domain/screening/planAssessment';

export const MECHANISM_ENGINE_VERSION = 'SIG.M2';

export type ControlLocation = 'THIS_STEP' | 'DOWNSTREAM' | 'PRP_BASELINE' | 'REVIEW_REQUIRED';

export type SuggestedAssessment = {
  engineVersion: string;
  ruleCode: string;
  severity: SeverityKey;
  likelihood: LikelihoodKey;
  significance: 'YES' | 'NO';
  inherentSignificance: 'YES' | 'NO'; // kept equal to significance under D2 for backward compatibility
  controlLocation: ControlLocation;
  suggestedControlMode?: 'CCP' | 'OPRP'; // control mode AT THIS STEP (only when controlLocation === 'THIS_STEP')
  downstreamControlMode?: 'CCP' | 'OPRP'; // suggested mode AT downstream step(s) when controlLocation === 'DOWNSTREAM'
  downstreamStepIds: string[];
  downstreamStepNames: string[];
  justification: string;
};

export const SEVERITY_RANK: Record<SeverityKey, number> = { LOW: 1, MODERATE: 2, HIGH: 3, SEVERE: 4 };
export const LIKELIHOOD_RANK: Record<LikelihoodKey, number> = {
  RARE: 1,
  POSSIBLE: 2,
  LIKELY: 3,
  ALMOST_CERTAIN: 4,
};

const PRELIM_NOTE =
  '注：上述可能性为本步骤固有发生可能性的初步定性估计（未扣减下游杀菌或拦截效果），需结合企业历史检测数据、供应商表现确认；下游承接以该承接工序完成控制分类确认、参数经验证且承接后不再发生交叉再污染为前提。若实际水分活度、暴露方式或卫生条件与上述事实不符，应重新评估。';

function names(list: string[]): string {
  return [...new Set(list)].map((n) => `「${n}」`).join('、');
}

function slTag(severity: SeverityKey, likelihood: LikelihoodKey, sig: 'YES' | 'NO'): string {
  return `按本步骤固有严重度×固有发生可能性矩阵评估（固有严重性：${severityLabels[severity]}、固有发生可能性：${likelihoodLabels[likelihood]}）→ 本步${sig === 'YES' ? '显著危害' : '非显著危害'}`;
}

export type HazardLikeInput = {
  type: string;
  description: string;
  conceptKey?: string;
};

type RuleDraft = {
  ruleCode: string;
  severity: SeverityKey;
  likelihood: LikelihoodKey; // inherent likelihood at this step (before downstream elimination/interception)
  preferredMode?: 'CCP' | 'OPRP'; // fallback control mode at this step
  downstreamIds?: string[]; // downstream step ids carrying the control when placement.location === 'DOWNSTREAM'
  // Explicit control placement decided by decision-tree direction + topology,
  // independent of inherent matrix significance.
  placement?: {
    location: ControlLocation;
    mode?: 'CCP' | 'OPRP'; // this-step mode when location === 'THIS_STEP'
    downstreamMode?: 'CCP' | 'OPRP'; // informational downstream mode when location === 'DOWNSTREAM'
    why: string; // decision-tree placement rationale (avoid 后续/后道/下道 wording)
  };
  reasons: string[]; // ordered mechanism sentences (without slTag and prelim note)
};

function isKillDownstream(ctx: StepContext): boolean {
  return ctx.reliableDownstreamKillNames.length > 0;
}

function classifyFamily(input: HazardLikeInput, ctx: StepContext): string {
  const d = input.description;
  const k = input.conceptKey ?? '';
  if (/过敏|致敏/.test(d)) return 'ALLERGEN';
  if (/组胺/.test(d)) return 'HISTAMINE';
  if (input.type === 'CHEMICAL') {
    if (/真菌毒素|霉菌毒素|黄曲霉|赭曲霉|展青霉素|呕吐毒素|玉米赤霉|chem\.tencha\.mycotoxin/.test(d + k)) return 'MYCOTOXIN';
    // Packaging-contact migration must be matched before generic heavy-metal/pesticide words inside parenthetical notes.
    if (k === 'chem.pack.migration' || /食品接触材料中有害物质迁移/.test(d)) return 'PACK_MIGRATION_UMBRELLA';
    if (k === 'chem.pack.solvent' || /溶剂残留/.test(d)) return 'PACK_SOLVENT';
    if (k === 'chem.pack.coating' || /内涂层|密封胶/.test(d)) return 'PACK_COATING';
    if (/迁移|双酚|食品接触材料/.test(d)) return 'PACK_MIGRATION_OTHER';
    if (/农药残留|农残|receipt\.pesticide/.test(d)) return 'PESTICIDE';
    if (/重金属|铅、镉|铅污染|镉、|无机砷|汞污染/.test(d)) return 'HEAVY_METAL';
    if (/清洗剂|消毒剂残留|清洁化学品|洗涤剂/.test(d)) return 'CLEANER';
    if (/添加剂|防腐剂|着色剂|甜味剂|亚硝酸盐|漂白剂/.test(d)) return 'ADDITIVE';
    return 'CHEM_GENERIC';
  }
  if (input.type === 'BIOLOGICAL') {
    if (/生物性危害[:：]?无|^无$/.test(d.trim())) return 'NONE_PLACEHOLDER';
    if (k === 'bio.pack.surface' || /包材.*(表面)?微生物|内包材.*微生物|包装材料.*微生物/.test(d)) return 'PACK_MICRO';
    // Toxin-related biological wording (e.g. 霉变及潜在毒素风险) is assessed as mycotoxin-producing risk.
    if (/毒素|霉变/.test(d) && ctx.role === 'DRYING') return 'DRYING_MOLD_TOXIN';
    if (/毒素/.test(d)) return 'MYCOTOXIN';
    if (/霉变|霉菌/.test(d)) return 'MOLD_VEGETATIVE';
    if (/增殖|生长/.test(d) && !/再污染/.test(d)) return 'MICRO_GROWTH';
    if (ctx.role === 'KILL') return 'KILL_SURVIVAL';
    if (/沙门|致病菌|病原体|病原菌|李斯特|金黄色葡萄|大肠埃希|志贺|副溶血|蜡样芽孢|肉毒|产气荚膜|弯曲菌|致病性/.test(d)) return 'PATHOGEN';
    return 'CROSS_CONTAM'; // covers 交叉污染/再污染/generic biological exposure
  }
  if (input.type === 'PHYSICAL') {
    if (ctx.role === 'METAL_DETECTION') {
      const target = d.replace(/[（(]另核检测能力、剔除和失效处置[）)]/g, '').normalize('NFKC');
      const nonMetal = /非\s*金属|玻璃|砂石|石块|石子|虫体|塑料|橡胶|木屑|骨片|陶瓷|纸屑|薄膜|non[- ]?metal|glass|plastic|rubber|stone/i;
      const metal = /金属\s*(?:异物|碎片|碎屑|屑|丝|断片|残留)|铁屑|铁丝|不锈钢\s*(?:屑|丝|碎片)|\bmetal\s+(?:fragments?|shards?|particles?)\b/i;
      if (!nonMetal.test(target) && !/不含|未检出|无金属|无金属异物|no\s+metal/i.test(target) && (metal.test(target) || (k === 'phys.metal' || k === 'phys.metalAny') && !/异物|碎片/.test(target))) return 'METAL_AT_CD';
      return 'FOREIGN_AT_CD_REVIEW';
    }
    if (/玻璃/.test(d)) return 'PHYS_GLASS';
    if (/筛网/.test(d)) return 'MESH_FRAGMENT';
    if (k === 'phys.raw.foreign' || /外来异物/.test(d) || (/砂石|虫体/.test(d) && /金属屑|金属/.test(d))) return 'RAW_FOREIGN';
    if (/刀片|刀具|磨件|金属碎片|金属屑|磨损.*金属/.test(d)) return 'METAL_WEAR';
    if (/包材|包装材料|切边|薄膜|纸基/.test(d) && /碎片|破损/.test(d)) return 'PACK_FRAG';
    if (ctx.role === 'SORTING' || ctx.role === 'SIEVING') return 'PHYS_AT_SORT';
    if (/砂石|虫体/.test(d) && ctx.isReceiving) return 'RAW_FOREIGN';
    return 'PHYS_GENERIC';
  }
  if (input.type === 'RADIOLOGICAL') return 'RADIOLOGICAL';
  return 'GENERIC';
}

function draftFor(family: string, input: HazardLikeInput, ctx: StepContext, peers: string[]): RuleDraft {
  const freshRaw = ctx.localMaterialMoisture === 'fresh_wet';
  const dryRaw = ctx.localMaterialMoisture === 'dry' || (ctx.localMaterialIsLowMoisture === null && ctx.lowMoisture);
  const reliableKills = ctx.reliableDownstreamKillNames;
  const compromisedKills = ctx.compromisedDownstreamKillNames;

  // Shared topology explanation: why some kill steps elsewhere in the plan or on
  // this branch cannot serve as elimination evidence for this hazard.
  const killTopologyNote = (): string => {
    const parts: string[] = [];
    if (reliableKills.length) {
      parts.push(`沿本步所属支路正向可达且不受下游未杀菌支路汇流抵消的热杀菌工序为${names(reliableKills)}`);
    } else if (ctx.downstreamKillNames.length) {
      parts.push(`本支路下游虽有杀菌相关工序（${names(ctx.downstreamKillNames)}），但其后至内包装密封前存在与未经杀菌支路汇合的节点，汇合交叉再污染会抵消前段杀菌效果，故不能作为本步降低可能性至低水平的充分依据`);
    } else {
      parts.push('本步所属支路下游未识别到热杀菌/灭菌工序');
    }
    if (compromisedKills.length && reliableKills.length) {
      parts.push(`（支路上的「${compromisedKills.join('」、「')}」位于与未杀菌支路汇合点之前，汇合后仍可能交叉带菌，因此本结论仅以汇合后的共同杀菌工序为依据）`);
    } else if (ctx.planKillNamesNotOnBranch.length) {
      parts.push(`（流程中的${names(ctx.planKillNamesNotOnBranch)}位于其他支路，不在本步所属支路的下游路径上，不能借作本支路的削减保障）`);
    }
    return parts.join('') + '。';
  };

  switch (family) {
    case 'PESTICIDE':
      return {
        ruleCode: 'CHEM.PESTICIDE.RAW',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '植物性原料在种植环节使用的农药可形成残留（含内吸性、热稳定性农药），慢性或神经毒性等健康损害后果严重，对应 GB 2763 农药最大残留限量要求。',
          `农药残留不能依靠干燥脱水去除（脱水反而使单位重量的干制品残留浓度相对升高），下游热处理/杀菌（${reliableKills.length ? names(reliableKills) : '本支路杀菌参数亦不可视作去毒参数'}）对内吸性与热稳定农药的作用有限且程度不可控，因此本支路下游杀菌或干燥均不能降低本项发生可能性。`,
          '本步须设食品化学类 OPRP 进行源头拦截：行动准则为 GB 2763 对应产品类别的限量要求，监控方式为供方产地用药与合格证明审核、批次检测报告查验及基于风险的定期第三方抽样检测，偏离处置为拒收、退货或隔离评估。',
        ],
      };

    case 'HEAVY_METAL':
      return {
        ruleCode: 'CHEM.HEAVY_METAL.RAW',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '原料受土壤、灌溉水或环境污染可引入铅、镉、砷、汞等重金属元素，具有肝肾毒性及蓄积性，对应 GB 2762 污染物限量要求。',
          '重金属属于元素性污染物，在化学上不可降解：蒸青、杀菌等热加工不能将其去除，脱水干燥还可能使单位重量的干制品重金属含量相对升高，故本支路下游任何杀菌或干燥工序均不能降低其可能性。',
          '不同原料产地或供应商的土壤本底相互独立，须在本验收步单独把关：设 OPRP（行动准则为 GB 2762 对应类别限量及企业内控要求；监控为供方产地环境/批次检验合格证明查验与基于风险的定期抽样送检；偏离处置为拒收并追溯同批产品）。',
        ],
      };

    case 'MYCOTOXIN': {
      if (ctx.role === 'STORAGE') {
        return {
          ruleCode: 'CHEM.MYCOTOXIN.STORAGE',
          severity: 'HIGH',
          likelihood: 'RARE',
          preferredMode: 'OPRP',
          downstreamIds: [],
          reasons: [
            '真菌毒素是产毒霉菌已合成的化学性次级代谢产物，常规热杀菌仅能杀灭霉菌活菌而难以破坏耐热毒素分子的结构，因此一旦在储存期产生毒素，后段热杀菌不能作为补救手段。',
            ctx.lowMoisture
              ? '在物料自身保持低水分活度（产毒霉菌产毒通常需 aw>0.80，低水分食品正常 aw 远低于此）、包装密封完好且库房无渗湿/结露的常规条件下，霉菌处于休眠不产毒状态，本步发生可能性评定为罕见（RARE）。'
              : '储存物料未明确处于低水分密封状态，但常规库房防潮、离墙离地及包装完整性基础管理下霉变产毒仍属偶发条件触发情形，本步可能性初评为罕见（RARE）。',
            `非显著结论依赖基础仓储防潮 PRP（GB 14881-2025 卫生与储存要求：温湿度记录、离墙离地、包装密封性检查、防结露）有效执行；若现场存在敞口存放、库房高湿无主动除湿或明显温差结露风险，可能性须上调至 POSSIBLE 并改判显著（设防潮 OPRP）。本结论不引用下游杀菌或干燥作为消除毒素的理由。`,
          ],
        };
      }
      return {
        ruleCode: ctx.isReceiving ? 'CHEM.MYCOTOXIN.RECEIVING' : 'CHEM.MYCOTOXIN.STEP',
        severity: 'HIGH',
        likelihood: /已明显霉变|霉味明显/.test(input.description) ? 'LIKELY' : 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '原料或物料若因田间、初加工干燥不良或储运吸潮发生霉变，可能产生真菌毒素（对应 GB 2761 真菌毒素限量要求），具有慢性肝肾毒性或致癌风险，严重度为 HIGH。',
          '真菌毒素为耐热性代谢产物，本支路下游的杀菌/灭菌（' + (reliableKills.length ? names(reliableKills) : '若有') + '）只能杀灭产毒霉菌活菌而不能分解已合成的毒素分子；干燥亦不能消除已形成毒素，故本支路下游任何杀菌或干燥步骤均不能降低本项 L 值。',
          ctx.isReceiving
            ? '必须在原料验收环节源头拦截（OPRP）：行动准则为 GB 2761 适用限量及内控水分/霉变感官准则，监控为供方干燥与仓储记录核查、霉变结块感官拒收、批次合格报告及基于风险的毒素抽检，偏离处置为拒收（明显霉变结块批次直接拒收，不得指望下游加工挽救）。'
            : '需在本环节实施毒素预防控制（OPRP）：以物料水分/水分活度内控限值与霉变感官准则为行动准则，监控水分与外观并及时隔离异常批次，不得将杀菌参数当作去毒素限值。',
        ],
      };
    }

    case 'PACK_MIGRATION_UMBRELLA':
    case 'PACK_SOLVENT':
    case 'PACK_COATING':
    case 'PACK_MIGRATION_OTHER': {
      const detail =
        family === 'PACK_SOLVENT'
          ? '复合膜/复合软包材中的溶剂型油墨与聚氨酯粘合剂若固化不充分或残留控制不当，可迁移有机溶剂及芳香族胺类物质，对应 GB 4806.7（塑料类食品接触材料）及溶剂残留、油墨粘合剂相关食品安全要求。'
          : family === 'PACK_COATING'
            ? '金属罐内壁涂层或密封胶配方与固化不当可导致游离酚、甲醛、环氧衍生物（如双酚 A 类，视涂层体系）或重金属迁移，须特别注意标准适用区分：金属基材对应 GB 4806.9，而内涂层/涂料应核对 GB 4806.10 及 GB 9685 添加剂使用规定，仅核对基材标准不充分。'
            : family === 'PACK_MIGRATION_UMBRELLA'
              ? '内包装食品接触材料（塑料薄膜、复合膜、金属罐涂层或密封件等）中的重金属、单体、添加剂或有机小分子在成品储存接触期内可向食品迁移，对应 GB 4806 系列相应材质食品安全国家标准与 GB 9685 添加剂使用标准。'
              : '食品接触材料特定迁移物或非食品级回收料成分可向食品迁移造成化学性健康损害，须符合 GB 4806 系列对应材质标准、GB 9685 及预期使用温度/接触时间条件。';
      const umbrellaNote =
        family === 'PACK_MIGRATION_UMBRELLA' &&
        peers.some((p) => p !== input.description && (/溶剂残留/.test(p) || /内涂层/.test(p)))
          ? '本步同时列出的溶剂残留、金属内涂层等专项条目与本项机理同源、控制措施相同（供方食品接触材料符合性声明+专项迁移/残留检测报告），可在同一个包材验收 OPRP 下共享监控记录、分别核对专项指标，避免重复建立监控体系。'
          : '';
      return {
        ruleCode: `CHEM.${family}`,
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          detail,
          '化学迁移在包材与食品接触储存期间持续发生，且内包装通常位于杀菌工序之后，无论本支路上游或下游的热杀菌、干燥均无法去除已迁移进食品的化学物质。',
          '在原料/包材验收步将供方合格证明查验本身设为 OPRP（ISO 22000 中 OPRP 的行动准则与监控允许文件核查、符合性声明与实验室检测，不要求逐件在线测量）：行动准则为符合 GB 4806 对应材质标准及 GB 9685（或涂层/溶剂专项标准）的迁移与残留限量；监控为逐批符合性声明与批次报告核对加定期送检；偏离处置为拒收、停用并追溯隔离已包装产品。' + umbrellaNote,
        ],
      };
    }

    case 'PACK_MICRO':
      return {
        ruleCode: 'BIO.PACK.SURFACE',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '内包材表面携带的微生物（包括耐干燥致病菌与产毒霉菌孢子）会随拆包、套袋/灌装直接接触食品，致病菌在成品中持续存活的健康后果严重度为 HIGH。',
          `本步属内包材接收/验收范畴：下游内包装位于产品杀菌（${ctx.downstreamKillNames.length ? names(ctx.downstreamKillNames) : ctx.upstreamKillNames.length ? names(ctx.upstreamKillNames) : '前段杀菌'}）之后，内包装后无杀菌工序，因此前段产品杀菌不能消除内包材表面微生物；低水分环境仅抑制微生物增殖，并不能杀灭包材表面已存在的致病菌。`,
          '考虑包材生产、储运与拆包过程的客观沾染机会且不预置验收措施效果，可能性评定为 POSSIBLE，设包材微生物 OPRP：行动准则为内包材微生物内控限量或供方卫生规格；监控为逐批供方微生物合格证明查验加定期包材表面微生物抽检（必要时监控包材消毒参数）；偏离处置为拒收或停用并评估在库产品。若能确认包材本身经灭菌处理并全程无菌密闭供给，可将可能性下调至 RARE 后重新评估。',
        ],
      };

    case 'KILL_SURVIVAL': {
      const hasDownstreamReliable = ctx.reliableDownstreamKillNames.length > 0;
      return {
        ruleCode: hasDownstreamReliable ? 'BIO.KILL.SURVIVAL.BACKUP' : 'BIO.KILL.SURVIVAL.FINAL',
        severity: 'HIGH',
        likelihood: 'POSSIBLE', // inherent: if this step's kill fails, survival probability is POSSIBLE
        preferredMode: 'CCP',
        downstreamIds: ctx.reliableDownstreamKillIds,
        placement: hasDownstreamReliable
          ? {
              location: 'DOWNSTREAM',
              downstreamMode: 'CCP',
              why: `按判定树 Q3 方向（下游杀菌承接）：同一支路下游仍有可靠热杀菌工序${names(reliableKills)}可对同一危害的残留微生物起最终消除作用，故本步不单独设 CCP，保留温度时间等一般工艺监控以维持稳定的预处理水平，并将前段初始菌数负荷纳入末端杀菌验证输入。若企业指定本步为主要杀菌屏障或下游杀菌不再用于该危害，应改为本步 CCP。`,
            }
          : {
              location: 'THIS_STEP',
              mode: 'CCP',
              why: `按判定树 Q4：本步为支路最后热杀菌防线，本步具备预防消除致病菌的控制能力且下游无其他杀菌工序${ctx.upstreamKillNames.length ? '（上游杀菌发生在本步之前，不能弥补本步的杀灭不足）' : ''}，故本步应设 CCP。`,
            },
        reasons: [
          `本工序承担热力杀菌/杀灭微生物职能，若温度、时间、蒸汽穿透或处理覆盖强度不足，目标致病菌与霉菌可存活并进入成品（病原菌食源性疾病后果严重，严重度 HIGH；若涉及低水分食品，微生物热耐受性增强，更依赖已验证的杀菌工艺）；不预置本步杀菌参数 100% 达标，固有发生可能性评为 POSSIBLE。`,
          killTopologyNote(),
          hasDownstreamReliable
            ? `本步虽承担重要杀菌职能，但其下游（同一支路、未被未杀菌支路汇流交叉污染抵消）还存在末端热杀菌工序${names(reliableKills)}，可按判定树下游杀菌承接关系（Q3）将主要杀灭屏障统一落在末端杀菌上。末端杀菌关键限值（温度、保持时间、流量/装料厚度或蒸汽压力等）须经热分布/热穿透或杀菌验证确定，证明对目标菌达到预期 log 减少值，并确认前段杀菌后至末端杀菌之间的再污染受控。`
            : `本步下游已无其他可依赖的杀菌工序承接微生物削减，属于微生物控制的最后热杀菌防线，应设 CCP：以经验证的温度、保持时间、流量/装料厚度或蒸汽压力等参数为关键限值（须证明对目标菌包括低水分耐热菌达到预期 log 减少值），配在线连续监控、偏离即停机隔离评估产品，并定期进行效果验证。`,
        ],
      };
    }

    case 'PATHOGEN': {
      if (ctx.isReceiving) {
        if (freshRaw) {
          const reliable = isKillDownstream(ctx);
          return {
            ruleCode: reliable ? 'BIO.PATHOGEN.RAW.WET.DS' : 'BIO.PATHOGEN.RAW.WET.NODS',
            severity: 'HIGH',
            likelihood: 'POSSIBLE',
            preferredMode: 'OPRP',
            downstreamIds: reliable ? ctx.reliableDownstreamKillIds : [],
            placement: reliable
              ? {
                  location: 'DOWNSTREAM',
                  downstreamMode: 'CCP',
                  why: '按判定树 Q1~Q3：本步验收无杀灭致病菌的特定工艺（Q1、Q2 不通过），而下游热杀菌可消除该危害（Q3 成立），故交由下游杀菌工序承担主要杀灭控制（其杀菌参数与累积杀菌效果须经确认有效）。',
                }
              : {
                  location: 'THIS_STEP',
                  mode: 'OPRP',
                  why: '本步及下游均无可靠消除屏障（判定树 Q4 未能由下游承接），须设源头验收 OPRP 并与工艺缺口联动处置。',
                },
            reasons: [
              '本步接收的鲜叶/生鲜类高水分原料在田间种植、灌溉、采收与运输中客观存在沾染沙门氏菌等致病菌的机会，且高水分状态下病原菌可存活甚至繁殖，食源性疾病后果严重（固有严重度 HIGH、固有发生可能性 POSSIBLE）；感官查验无法识别或去除致病菌。',
              killTopologyNote(),
              reliable
                ? '危害在本步为固有显著危害，但“固有显著”不等于必须在本步另设关键限值——控制归属由判定树决定。本步日常配合基础收购与储运管理：控制采后至杀菌的滞留时间与温度、剔除腐烂原料、防止运输交叉污染，避免初始菌数超出下游杀菌验证的设计边界。'
                : '由于本支路下游缺乏可靠且不受汇流再污染抵消的杀菌屏障，致病菌一旦随原料进入并存活至即食成品将造成直接暴露风险，本步判为显著危害且控制落在本步，须设验收 OPRP 并与工艺缺口联动处置（评估增设杀菌工序或改用经杀菌处理的原料；仅靠感官与索证不足以保证微生物安全）。',
            ],
          };
        }
        // Low-moisture / dry ingredient receiving (or moisture not known on a dry-line product)
        const hasAnyDsKill = ctx.downstreamKillNames.length > 0;
        const remoteOnlyKill = hasAnyDsKill && ctx.exposedStepsBeforeFirstReliableKillCount > 0;
        const noKillAtAll = ctx.downstreamKillNames.length === 0;
        const thisStepControl = noKillAtAll || remoteOnlyKill;
        const downstreamForThis = thisStepControl ? [] : ctx.reliableDownstreamKillIds;
        return {
          ruleCode: noKillAtAll ? 'BIO.PATHOGEN.RAW.DRY.NOKILL' : remoteOnlyKill ? 'BIO.PATHOGEN.RAW.DRY.REMOTEKILL' : 'BIO.PATHOGEN.RAW.DRY.CLOSEKILL',
          severity: 'HIGH',
          likelihood: 'POSSIBLE',
          preferredMode: 'OPRP',
          downstreamIds: downstreamForThis,
          placement: thisStepControl
            ? { location: 'THIS_STEP', mode: 'OPRP', why: '本步验收承担源头致病菌负荷控制（结合判定树 Q4 缺口与源头 OPRP 分类），并须与下游杀菌验证能力核对一致。' }
            : {
                location: 'DOWNSTREAM',
                downstreamMode: 'CCP',
                why: `按判定树 Q3：本步验收本身不能消除致病菌，下游紧邻的热杀菌工序${names(reliableKills)}能将其消除或降至可接受水平，故本步不单独设 CCP/OPRP，由下游杀菌 CCP 统一承接。`,
              },
          reasons: [
            '低水分干料中的致病菌（尤以沙门氏菌为代表）在干燥基质内虽不繁殖但长期存活，且低水分状态下的耐热性显著增强，食源性疾病后果严重（固有严重度 HIGH、固有发生可能性 POSSIBLE）；干料验收阶段的感官或水分合格不能排除致病菌污染，本项固有可能性不因下游存在杀菌而下调。',
            killTopologyNote(),
            noKillAtAll
              ? '本支路下游没有任何热杀菌屏障，原料带入的致病菌将原样留存至成品，因此必须在验收步设微生物 OPRP（供方杀菌/卫生保证与批次微生物合格证明查验、致病菌/指示菌抽检，行动准则参考 GB 29921 及适用产品标准致病菌限量）；并提示工艺缺口：若索证与抽检不足以证明风险降至可接受水平，应增设杀菌工序或采购经验证杀菌的原料。'
              : remoteOnlyKill
                ? `虽然下游存在热杀菌工序${names(reliableKills)}，但从本验收步到杀菌之间还存在 ${ctx.exposedStepsBeforeFirstReliableKillCount} 个碎切/分选/筛分/输送等敞口或机械处理环节：粉尘扩散、局部菌数富集不均与交叉污染可能使实际到达杀菌机的菌数负荷超出杀菌验证范围。故本步在固有 POSSIBLE 基础上同时设源头微生物 OPRP（供方微生物规格、批次合格证明与基于风险的抽检）控制初始负荷，并与下游杀菌 CCP 协同；若经证实末端杀菌最大负荷验证完全覆盖且中段粉尘受控，可复评改为由下游杀菌单独承接。`
                : `本步下游紧邻本支路杀菌工序${names(reliableKills)}，中间机械暴露环节少，热杀菌承接条件明确。危害在本步虽为固有显著危害，但按判定树 Q3 交由下游杀菌工序（杀菌 CCP）统一控制；本步做好供方资质审核与运输卫生即可。`,
          ],
        };
      }
      // Pathogen named at non-receiving, non-kill processing step -> fall through to cross-contamination logic
      return crossContamDraft(input, ctx, 'BIO.PATHOGEN.STEP', killTopologyNote());
    }

    case 'CROSS_CONTAM':
      return crossContamDraft(input, ctx, 'BIO.CROSS_CONTAM', killTopologyNote());

    case 'DRYING_MOLD_TOXIN': {
      // Drying reduces aw (suppresses further mold growth/toxin production) but does NOT kill all pathogens or destroy preformed toxin.
      const otherDry = ctx.downstreamDryNames.filter((n) => n !== ctx.stepName);
      // Check if other drying steps actually lie downstream on this branch:
      const downstreamDryIds = ctx.downstreamSteps.filter((s) => s.role === 'DRYING').map((s) => s.id);
      const hasFurtherDrying = downstreamDryIds.length > 0 && otherDry.length > 0;
      return {
        ruleCode: hasFurtherDrying ? 'BIO.DRYING.MOLD_TOXIN.INTERIM' : 'BIO.DRYING.MOLD_TOXIN.FINAL',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        downstreamIds: hasFurtherDrying ? downstreamDryIds : [],
        placement: hasFurtherDrying
          ? {
              location: 'DOWNSTREAM',
              why: `按连续干燥终点承接逻辑：本步为干燥前段，物料随后在本支路进入干燥工序${names(otherDry)}进一步脱水至目标水分，由末端干燥工序统一承担水分终点控制，本步配合干燥段过程参数监控与防滞留 PRP，不单独设重复的水分 OPRP。特别强调：下游干燥只能抑制继续产毒、不能消除已经形成的毒素，因此末端干燥的水分终点必须严格控制。`,
            }
          : {
              location: 'THIS_STEP',
              mode: 'OPRP',
              why: '本步为将物料水分降至目标低水分水平的末端干燥工序，其后无进一步干燥可将水分拉回安全线以下，属判定树 Q4 本步关键控制位置，须设水分/aw 控制 OPRP。',
            },
        reasons: [
          '干燥不足或干后回潮使物料水分活度回升至霉菌生长产毒区间，既造成霉变腐败，更可能在下游存放中产生产热杀菌无法分解的真菌毒素（对应 GB 2761 要求），故固有严重度按潜在毒素后果定为 HIGH；干燥波动客观可能发生，固有发生可能性评为 POSSIBLE。',
          `本步属脱水干燥过程：干燥的核心作用是降低 aw 抑制霉菌活性与产毒，而非彻底杀灭全部微生物；且杀菌只能杀霉菌活菌不能分解已产毒素，因此${reliableKills.length ? names(reliableKills) + '等下游杀菌工序' : '任何下游杀菌工序'}不能消除霉变产毒风险。`,
          hasFurtherDrying
            ? `危害在本步固有可能性为 POSSIBLE（显著），但连续干燥链中水分终点统一由本支路下游干燥工序${names(otherDry)}收敛并控制，本步不单独设重复的水分限值监控点。特别强调：下游杀菌即使能杀霉菌活菌，也不能消除已经形成的毒素，下游干燥亦不能挽回已产毒素，所以末端干燥终点水分必须严格受控。`
            : '本步为支路上将物料水分降至目标低水分水平的末端干燥工序，其后无进一步干燥工步可将水分拉回安全线以下；若干燥温度/风量/时间或排湿不匹配导致终水分或局部水分超标，储存期产毒风险即被触发且不可逆（下游杀菌即使能杀霉菌活菌，也不能消除已经形成的毒素），故判为显著并设 OPRP：行动准则为产品水分或水分活度内控限值（结合产品实测 aw 与防霉验证确定，而非套用固定经验值），监控为每批/定时水分快速检测与烘干曲线核查，偏离处置为延长干燥、复烘或隔离评估受潮产品。',
        ],
      };
    }

    case 'MOLD_VEGETATIVE':
      return {
        ruleCode: 'BIO.MOLD.VEGETATIVE',
        severity: 'MODERATE',
        likelihood: ctx.lowMoisture ? 'RARE' : 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '霉菌及腐败菌营养体污染主要造成食品腐败变质、风味劣变等品质损害，直接急性健康损害后果有限（严重度 MODERATE）；由霉变进一步引发的真菌毒素风险已在化学性真菌毒素项单独评估，不在此重复设点。',
          ctx.lowMoisture
            ? '低水分食品正常状态下 aw 低于多数霉菌生长下限（一般 aw≤0.75~0.80 时霉菌停止生长），残存孢子须待吸潮条件形成后才可能萌发繁殖，本环节发生可能性为 RARE。'
            : '高水分物料虽为霉菌生长提供水分条件，但在本环节较短的工艺停留与下游加工管理下，一般腐败霉变后果仍属 MODERATE × POSSIBLE 的非显著区间。',
          `按矩阵 MODERATE×${likelihoodLabels[ctx.lowMoisture ? 'RARE' : 'POSSIBLE']} 本步判非显著，由原料感官验收、环境卫生与物料周转时间控制等基础 PRP 管理${ctx.downstreamDryNames.length ? `（本支路下游干燥工序${names(ctx.downstreamDryNames)}进一步降低水分抑制下游霉变）` : ''}。`,
        ],
      };

    case 'MICRO_GROWTH': {
      const lowAwBlocks = ctx.lowMoisture;
      const coveredByKill = !lowAwBlocks && isKillDownstream(ctx);
      const l: LikelihoodKey = lowAwBlocks ? 'RARE' : 'POSSIBLE';
      return {
        ruleCode: lowAwBlocks ? 'BIO.MICRO_GROWTH.AW_LOW' : coveredByKill ? 'BIO.MICRO_GROWTH.DSKILL' : 'BIO.MICRO_GROWTH.RISK',
        severity: 'HIGH',
        likelihood: l,
        preferredMode: 'OPRP',
        downstreamIds: coveredByKill ? ctx.reliableDownstreamKillIds : [],
        placement: lowAwBlocks
          ? { location: 'PRP_BASELINE', why: '低水分物理条件直接抑制增殖（非下游工序作用），本步按基础 PRP 与干燥/水分终点统一管理，不为同一水分条件重复设点。' }
          : coveredByKill
            ? { location: 'DOWNSTREAM', downstreamMode: 'CCP', why: `按判定树 Q3 方向：增殖出的病原营养体可由本支路下游热杀菌工序${names(reliableKills)}削减，本步不单独设 OPRP/CCP，以缩短湿热停留时间、及时转入下游工序作配合。` }
            : { location: 'THIS_STEP', mode: 'OPRP', why: '本步下游无可靠热杀菌承接，且水分条件不能抑制增殖（判定树 Q4 缺口），须设时间-温度控制 OPRP。' },
        reasons: [
          '若微生物发生增殖，致病菌数量增长将提高食源性疾病风险（后果严重度 HIGH），但可能性取决于本环节物料环境水分活度而非单纯温度。',
          lowAwBlocks
            ? `按${ctx.lowMoistureBasis}评估为低水分食品：多数致病菌生长繁殖需要 aw≥0.85（沙门氏菌通常需 aw≥0.94），低水分产品正常 aw 远低于此下限，物理水分条件直接阻断病原菌代谢增殖；微生物在此状态下“可存活但不生长”（存活风险已由致病菌存活危害项覆盖）。故本项固有发生可能性评为 RARE、判非显著，水分控制要求统一归并到干燥/水分终点控制项管理。若出现冷凝水回滴、局部积水、加水润湿或湿清洁后未干即投料等增湿事实，须上调可能性并重新评估。`
            : coveredByKill
              ? `当前物料/环境未满足低水分抑制条件（${ctx.lowMoistureBasis}），温度与时间控制不当时微生物存在繁殖机会，本步固有发生可能性评为 POSSIBLE（本步固有显著）；本支路下游存在热杀菌工序${names(reliableKills)}可对增殖后的病原营养体细胞起削减作用，故控制位置交由下游杀菌承接，本步以缩短湿热停留时间、及时转入下游工序等过程管理作配合。`
              : `当前物料/环境未满足低水分抑制条件（${ctx.lowMoistureBasis}），且本支路下游无可靠热杀菌承接工序，温度与时间控制不当存在微生物繁殖并留存至成品的风险，固有可能性评为 POSSIBLE，须设时间-温度控制 OPRP（行动准则为最大允许停留时间与温度上限；监控为批次计时与温度记录；偏离处置为隔离评估受影响产品）。`,
        ],
      };
    }

    case 'ALLERGEN':
      return {
        ruleCode: 'ALLERGEN.CROSS_CONTACT',
        severity: 'SEVERE',
        likelihood: /标签|漏标|错用/.test(input.description) ? 'RARE' : 'POSSIBLE',
        preferredMode: 'OPRP',
        reasons: [
          '致敏原未申报或交叉接触可导致敏感个体发生严重过敏反应甚至过敏性休克，后果严重度为 SEVERE。',
          '过敏原蛋白不会被热杀菌或干燥破坏，也不能靠感官或普通金属/异物设备去除，预防完全依赖源头配方标签核对与生产加工隔离。',
          '本步设过敏原控制 OPRP：行动准则为配方与标签一致、清场验证合格及供方无交叉接触声明；监控为包材标签版本核对、换产清场记录复核与定期过敏原残留验证测试；偏离处置为隔离产品并启动标签返工或召回评估。',
        ],
      };

    case 'HISTAMINE':
      return {
        ruleCode: 'CHEM.HISTAMINE',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'CCP',
        reasons: ['特定鱼类（如鲭鱼、金枪鱼等）捕捞后温度失控会使组胺酸脱羧形成组胺，引起过敏性中毒（严重度 HIGH）。', '组胺一旦形成对热高度稳定，下游加热杀菌不能破坏已形成的组胺。', '须在捕捞/接收或冷链储存关键节点以温度与时间为关键限值控制（CCP 方向），偏离批次不得靠加热放行。'],
      };

    case 'CLEANER':
      return {
        ruleCode: 'CHEM.CLEANER.RINSE',
        severity: 'MODERATE',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['设备及环境清洗消毒使用的化学药剂若冲洗不彻底可残留并混入食品，造成刺激或毒性反应（严重度 MODERATE）。', '正常生产按 GB 14881-2025 清洗消毒程序配制规定浓度并执行清水冲洗与末次冲洗水核查，基础卫生 PRP 可将残留可能性控制在罕见水平。', '管理归口于清洗消毒 PRP（浓度配比记录、冲洗确认、感官无异味）；若换用高腐蚀性药剂、无自动配比或无冲洗验证，应上调可能性并设置清洗参数 OPRP。'],
      };

    case 'ADDITIVE':
      return {
        ruleCode: 'CHEM.ADDITIVE.EXCESS',
        severity: 'HIGH',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['食品添加剂超范围、超限量使用或非食用物质误投可能产生急慢性毒性作用（严重度 HIGH）。', '添加剂安全性取决于配方称量准确性与合规性，属于配料称量复核与配方管理 PRP/OPRP 范畴，不能被下游杀菌或干燥消除。', '正常配方锁定、双人复核称量及电子秤校准维护（基础计量管理）下错配可能性初评为 RARE，本步判非显著（PRP 管理）；若配方含多种外观近似高限量添加剂或手工称量环节复杂，应升级为配方称量 OPRP（显著）。'],
      };

    case 'CHEM_GENERIC':
      return {
        ruleCode: 'CHEM.GENERIC',
        severity: 'HIGH',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['化学性污染物可能对人体健康产生急性或慢性损害（按一般化学毒理后果初评严重度 HIGH）。', `当前危害名称未指向具体农残/重金属/迁移物专项机理，且${ctx.role === 'RECEIVING' ? '在本步验收基础索证与来源审核条件下' : '在封闭或常规加工与卫生管理条件下'}，其进入产品的具体途径尚需结合物料清单核实。`, '本步暂按非显著（基础 PRP 管理）给出初评，但强调“未匹配专项不等于无化学风险”：使用方须核实具体化学物质名称、最大允许限量（食品添加剂对应 GB 2760-2024，真菌毒素对应 GB 2761、污染物对应 GB 2762、农残对应 GB 2763）与引入环节，一旦明确具体化学暴露途径应重新运行机理判定。'],
      };

    case 'FOREIGN_AT_CD_REVIEW':
      return {
        ruleCode: 'PHYS.FOREIGN.CD_SCOPE_REVIEW',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        placement: { location: 'REVIEW_REQUIRED', why: '先核实异物材质、尺寸、来源和暴露；混合异物应按机理拆分。不得将非金属或材质未明异物交由金检承接。' },
        reasons: ['暂按可能存在致伤性硬质异物作保守筛查，不代表已确认异物材质或现场显著性。'],
      };

    case 'METAL_AT_CD': {
      const downstream = ctx.downstreamMetalDetectNames;
      return {
        ruleCode: downstream.length ? 'PHYS.METAL.CD_MULTIPLE_REVIEW' : 'PHYS.METAL.CD_SCOPE_REVIEW',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        placement: {
          location: 'REVIEW_REQUIRED',
          why: downstream.length
            ? `沿当前路线还识别到金检${names(downstream)}；逐点核对覆盖范围和有效性，不能假定本步是最后一道或由下游自动承接。`
            : '当前路线未识别出下游金检，但不能据此确认本步是最后一道有效控制。',
        },
        reasons: [
          '锐利金属碎片可能造成严重机械性损伤；初筛不预扣本步或下游设备的拦截效果。',
          '核实目标金属、尺寸与形状、产品及包装条件、各支路覆盖、检出能力确认、剔除或停线功能及隔离追溯证据，再确定控制位置和分类。不得由设备名称或排列顺序直接判为 CCP/OPRP。',
        ],
      };
    }

    case 'METAL_WEAR': {
      const hasCd = ctx.downstreamMetalDetectNames.length > 0;
      return {
        ruleCode: hasCd ? 'PHYS.METAL_WEAR.WITH_CD' : 'PHYS.METAL_WEAR.NO_CD',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        downstreamIds: hasCd ? ctx.downstreamSteps.filter((s) => s.role === 'METAL_DETECTION').map((s) => s.id) : [],
        placement: hasCd
          ? { location: 'DOWNSTREAM', why: `按判定树 Q3 同类拦截承接：金属碎片与本支路下游金属检测${names(ctx.downstreamMetalDetectNames)}机理匹配，由下游金属检测统一拦截，本步不设 OPRP/CCP，以预防性维护与磨损点检 PRP 作基础保障。` }
          : { location: 'THIS_STEP', mode: 'OPRP', why: '下游无金属检测拦截（判定树无下游承接），本步须设刀具/磨件完整性控制 OPRP 或增设匹配拦截设备。' },
        reasons: [
          '刀具崩刃、磨件疲劳断裂或部件磨损脱落的金属碎片具有锐利边缘，可造成切割刺伤等机械性损伤，固有严重度 HIGH；高速运转磨损源客观存在，不预置下游拦截效果时本步固有发生可能性为 POSSIBLE。',
          hasCd
            ? `本支路下游存在金属检测工序${names(ctx.downstreamMetalDetectNames)}，金属类危害与其检测机理匹配，可对到达该工序的金属碎片进行拦截；同时本步执行基础预防性维护 PRP（刀具/磨件磨损点检、定期更换与紧固记录）降低大块碎片脱落强度，故控制位置由下游金属检测（CCP）承接。`
            : '本支路下游未识别到金属检测工序承接金属异物，高速运转摩擦与疲劳磨损源持续存在，金属碎片一旦混入将直接流向成品，固有发生可能性为 POSSIBLE。',
          hasCd
            ? '边界提示：金属检测对低于灵敏度的细磨屑及部分非铁金属检出率可能下降（筛分也只能去除大于筛孔的较大断片）。若现场发现磨件异常磨损加剧、金检灵敏度不足以覆盖目标碎片或剔除频繁，应将本步控制位置上调改为本步设备磨损控制 OPRP。'
            : '须在本步或其后增设针对性控制（OPRP 方向：刀具/磨件完整性定期检查更换准则与更换记录、磁选或增设金属检测设备）；未落实前属于显著危害未受控缺口。',
        ],
      };
    }

    case 'MESH_FRAGMENT': {
      const hasCd = ctx.downstreamMetalDetectNames.length > 0;
      return {
        ruleCode: hasCd ? 'PHYS.MESH.WITH_CD' : 'PHYS.MESH.NO_CD',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        downstreamIds: hasCd ? ctx.downstreamSteps.filter((s) => s.role === 'METAL_DETECTION').map((s) => s.id) : [],
        placement: hasCd
          ? { location: 'DOWNSTREAM', why: `按判定树 Q3 同类拦截承接：筛网断丝属金属材质，与下游金属检测${names(ctx.downstreamMetalDetectNames)}机理匹配，由下游金检统一承接，本步以筛网点检 PRP 配合而不单独设 OPRP/CCP。` }
          : { location: 'THIS_STEP', mode: 'OPRP', why: '下游无金属检测拦截，本步须设筛网完整性检查 OPRP。' },
        reasons: [
          '筛网破损脱落的金属丝断片具有硬度和锐边，可造成机械刺伤，固有严重度 HIGH；筛网长期机械受力存在断丝可能，本步固有发生可能性初评为 POSSIBLE（不预扣下游金检拦截效果）。',
          hasCd
            ? `筛网断丝与本支路下游金属检测工序${names(ctx.downstreamMetalDetectNames)}的拦截机理匹配，配合筛网张紧度与完好状态开机/班次点检、破损即停机隔离批次的基础维护 PRP，控制位置由下游金属检测统一承接。`
            : '本支路下游无金属检测工序对筛网断丝进行拦截，磨损或松脱断丝可直接混入过筛产品，固有发生可能性为 POSSIBLE，须设筛网完整性检查 OPRP 并建立断丝“找齐回收”制度。',
        ],
      };
    }

    case 'RAW_FOREIGN': {
      const mdIds = ctx.downstreamSteps.filter((s) => s.role === 'METAL_DETECTION').map((s) => s.id);
      const sieveSteps = ctx.downstreamSteps.filter((s) => s.role === 'SIEVING');
      const sortSteps = ctx.downstreamSteps.filter((s) => s.role === 'SORTING');
      const isPureMetal = /金属屑|金属碎片|金属异物/.test(input.description) && !/砂石|虫体|杂草/.test(input.description);
      const hasNonMetal = /砂石|虫体|杂草|石子|泥土|玻璃|木/.test(input.description) || (!isPureMetal && /异物/.test(input.description));
      // Mechanism-matched interception: metal detection only covers metal;
      // sorting/sieving partially cover size/density/color-differing non-metal debris.
      // Downstream coverage decides controlLocation ONLY; inherent L stays POSSIBLE.
      let enoughCoverage = false;
      if (isPureMetal && mdIds.length) {
        enoughCoverage = true;
      } else if (hasNonMetal) {
        // Combined non-metal + metal raw debris: downstream coverage requires BOTH non-metal separation and metal interception.
        enoughCoverage = sieveSteps.length > 0 && mdIds.length > 0;
      }
      const dsIds = [...sieveSteps, ...sortSteps, ...ctx.downstreamSteps.filter((s) => s.role === 'METAL_DETECTION')].map((s) => s.id);
      const matchDetail = [
        mdIds.length ? `金属检测${names(mdIds.map((id) => ctx.downstreamSteps.find((s) => s.id === id)!.name))}仅能拦截达到灵敏度的金属类异物` : '下游无金属检测拦截金属屑',
        sieveSteps.length ? `筛分${names(sieveSteps.map((s) => s.name))}按粒径截留尺寸差异明显的颗粒杂质` : '下游无筛分工序',
        sortSteps.length ? `分选/除杂工序${names(sortSteps.map((s) => s.name))}按密度、色泽或形状辅助去除轻质、异色或梗茎类杂质` : '',
      ].filter(Boolean).join('；');

      return {
        ruleCode: enoughCoverage ? 'PHYS.RAW_FOREIGN.COVERED' : 'PHYS.RAW_FOREIGN.UNCOMPLETE',
        severity: 'HIGH',
        likelihood: 'POSSIBLE',
        preferredMode: 'OPRP',
        downstreamIds: enoughCoverage ? dsIds : [],
        placement: enoughCoverage
          ? {
              location: 'DOWNSTREAM',
              why: `按判定树 Q3 下游拦截承接：沿本支路下游同时具备与异物类型匹配的分选/筛分/金属拦截组合，由下游匹配除杂与金检工序统一承担拦截控制；本步常规杂质抽查用于避免分选设备超负荷（基础保障而非主要安全控制），本步不另设 OPRP/CCP。`,
            }
          : {
              location: 'THIS_STEP',
              mode: 'OPRP',
              why: '下游去除组合不能覆盖全部异物形态（或缺乏匹配拦截），无充分下游承接，须在本步设原料外来异物验收 OPRP。',
            },
        reasons: [
          '农业原料中夹带的砂石、金属屑、虫体或硬质杂质可造成牙齿崩损、消化道机械损伤或局部不适，固有严重度 HIGH；原料夹带异物客观可能发生，本步固有发生可能性为 POSSIBLE（不预扣下游除杂拦截效果）。',
          `物理异物不能靠杀菌或干燥消除，其下游承接必须按去除机理逐项匹配，不能笼统认为“有杀菌/有设备就没事”：${matchDetail}。`,
          enoughCoverage
            ? `沿本支路下游具备与异物类型匹配的拦截组合（${names(dsIds.map((id) => ctx.downstreamSteps.find((s) => s.id === id)!.name))}），控制位置可交由下游除杂/金检工序承接。`
            : '由于本支路下游缺乏覆盖全部异物形态的匹配去除组合（例如仅有金属检测而无有效非金属筛分/分选，金属检测对砂石、虫体不构成承接），非金属硬质异物残留风险不能被下游充分消除，控制须落在本步。本步设原料外来异物验收 OPRP（行动准则为原料杂质/异物限量标准；监控为每批感官杂质检查与抽样过筛核查；偏离处置为退货、挑选处理或降级拒收），并与下游分选设备配置核对。',
        ],
      };
    }

    case 'PHYS_AT_SORT': {
      const hasCd = ctx.downstreamMetalDetectNames.length > 0;
      return {
        ruleCode: 'PHYS.AT_SORTING',
        severity: 'MODERATE',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        downstreamIds: [],
        reasons: [
          '分选/去杂设备运行中部件松动脱落混入的一般非金属硬质碎屑或小型杂质，其典型致伤程度以轻中度局部损伤为主（严重度 MODERATE）。',
          `本步本身为物理分选工序，按设备预防性维护与紧固件点检（GB 14881-2025 设备维护 PRP）保持结构完整${hasCd ? `，且下游还有金属检测${names(ctx.downstreamMetalDetectNames)}对金属脱落件作补充拦截` : ''}，基础管理下外来碎片混入的可能性为 RARE。`,
          '按矩阵 MODERATE×RARE 本步判非显著，归设备维护保养与日常点检 PRP 管理；若本步使用易碎筛网、塑料尼龙分选件且无完好检查记录，应提高点检频次而非直接设为 CCP。',
        ],
      };
    }

    case 'PHYS_GLASS':
      return {
        ruleCode: 'PHYS.GLASS.PRP',
        severity: 'HIGH',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: [
          '玻璃碎片边缘锐利，可造成严重割伤、口腔或消化道穿孔出血，严重度 HIGH。',
          '基础玻璃与脆硬材料管理制度（GB 14881-2025 相关要求：玻璃包材搬运防撞保护、破损后划定隔离区彻底清理并检查相邻产品、避免敞口上方玻璃作业）可将正常破损混入的概率压至 RARE。',
          '本步默认判非显著（玻璃管理 PRP）。重要提醒：玻璃碎片不能被金属检测拦截，且粉体过筛对不规则扁平玻璃片的效果有限；若现场存在敞口人工高频碰撞输瓶、无防碰撞隔离或明显热震破损等情况，可能性应上调至 POSSIBLE 并设 OPRP（灯检/视觉检查或经验证适用的 X 射线检测及破损批次隔离监控）。',
        ],
      };

    case 'PACK_FRAG':
      return {
        ruleCode: 'PHYS.PACK_FRAGMENT',
        severity: 'MODERATE',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['包装膜、纸基包材破损或切边产生的细小碎片混入食品，通常引起局部刺激、噎塞不适或品质异物投诉（典型严重度 MODERATE；若包材含金属或玻璃硬质部件破损则另按金属/玻璃规则评估）。', '换卷清场、裁切刀具完好检查及包材外观完整性抽查等包装卫生操作 PRP（GB 14881-2025）可将碎片混入可能性维持在罕见水平，且包装碎片无法靠上游杀菌去除也不需靠杀菌去除。', '按 MODERATE×RARE 矩阵本步判非显著，由包装换料清场与刀具/模具点检 PRP 管理。'],
      };

    case 'PHYS_GENERIC':
      return {
        ruleCode: 'PHYS.GENERIC',
        severity: 'MODERATE',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['一般物理性杂质混入可能造成异物感不适或轻度局部损伤（按常见非锐利小异物初评严重度 MODERATE）。', `本步处于常规加工与设备防护条件下（${ctx.downstreamSortOrSieveNames.length ? `本支路下游另有分选/筛分工序${names(ctx.downstreamSortOrSieveNames)}` : '按基础异物防控 PRP 管理'}），基础设备维护、工器具完好管理与清洁检查可将外来异物混入可能性控制在 RARE。`, '本步初判非显著，由工器具完整性检查与日常清洁异物防控 PRP 管理；若明确为玻璃、大锐角金属片或硬质石块等高危异物，应改用对应专项危害名称重新评估。'],
      };

    case 'RADIOLOGICAL':
      return {
        ruleCode: 'RAD.GENERIC',
        severity: 'HIGH',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['放射性核素污染若存在可造成内照射累积健康损害（严重度 HIGH）。', '放射性污染取决于原料产地环境本底或特定污染事件，常规热加工、干燥与普通清洗均不能去除放射性核素。', '在未识别核污染来源产区或异常预警的前提下可能性初评为 RARE（非显著，源头产地合规与法规通报跟踪 PRP）；若原料来自放射性监测关注地区，须升级为批次放射性核素检测 OPRP。'],
      };

    case 'NONE_PLACEHOLDER':
      return {
        ruleCode: 'PLACEHOLDER.NONE',
        severity: 'LOW',
        likelihood: 'RARE',
        reasons: ['该行描述为“无”，属于占位记录而非具体危害，不参与显著性分级与控制点设置。'],
      };

    default:
      return {
        ruleCode: 'GENERIC.FALLBACK',
        severity: 'MODERATE',
        likelihood: 'RARE',
        preferredMode: 'OPRP',
        reasons: ['该危害描述未匹配到特定专项机理条目，按一般食品安全影响初评严重度 MODERATE。', '在基础卫生与设备管理（GB 14881-2025 前提方案）有效运行的前提下，非特定高后果危害在本环节造成终产品超标的概率初评为 RARE。', '本步初判非显著（基础 PRP 管理）；建议细化危害描述（明确具体致病因素或异物种类）以获得更精确的机理评估。'],
      };
  }
}

function crossContamDraft(input: HazardLikeInput, ctx: StepContext, code: string, killTopologyNote: string): RuleDraft {
  const reliable = isKillDownstream(ctx);
  const afterUpstreamKill = ctx.upstreamKillNames.length > 0;
  const lowMoisture = ctx.lowMoisture;

  if (reliable) {
    return {
      ruleCode: code + '.DSKILL',
      severity: 'HIGH',
      likelihood: 'POSSIBLE',
      preferredMode: 'OPRP',
      downstreamIds: ctx.reliableDownstreamKillIds,
      placement: {
        location: 'DOWNSTREAM',
        downstreamMode: 'CCP',
        why: `按判定树 Q3 方向：本步敞口作业的交叉再污染可由同一支路下游可靠热杀菌工序${names(ctx.reliableDownstreamKillNames)}杀灭（营养体致病菌对经验证的热杀菌敏感），故本步不单独设 OPRP/CCP，由下游杀菌 CCP 承接，本步执行 GB 14881-2025 清洁消毒、人员卫生与工器具分区等基础卫生 PRP 以降低引入强度、减轻下游杀菌负荷。`,
      },
      reasons: [
        `人员、设备接触面或加工环境可在本步对产品造成致病菌交叉再污染，若最终存活进入即食食品其健康后果严重（固有严重度 HIGH）；敞口或接触作业在缺乏杀菌的情况下存在再污染机会，本步固有发生可能性评为 POSSIBLE（基础卫生 PRP 用于控制引入强度，但不能将敞口作业固有概率直接写成极低）。`,
        killTopologyNote,
        '按判定树逻辑，本步不是主要杀灭点，其引入的致病菌由下游同支路热杀菌工序承担消除控制；本步基础卫生 PRP 与下游杀菌 CCP 共同构成完整防线，但两者角色不同、互不替代。',
      ],
    };
  }
  if (afterUpstreamKill && lowMoisture) {
    return {
      ruleCode: code + '.POSTKILL_DRY_PRP',
      severity: 'HIGH',
      likelihood: 'RARE',
      preferredMode: 'OPRP',
      downstreamIds: [],
      placement: { location: 'PRP_BASELINE', why: '上游已杀菌且本步物料为低水分（抑制繁殖），按判定树 Q1 方向由 GB 14881-2025 基础卫生 PRP 控制，不设 OPRP/CCP。' },
      reasons: [
        `上游产品已经过杀菌工序${names(ctx.upstreamKillNames)}处理，而本支路下游已无杀菌步骤，本步若发生致病菌再污染，细菌将留存至成品（致病菌在食品中存活的健康后果严重度 HIGH）。`,
        `同时本步物料按低水分食品评估（${ctx.lowMoistureBasis}）：低水分活度可抑制微生物繁殖但不杀死已沾染的致病菌，因此本步固有发生可能性评定为罕见（RARE）是基于本环节执行 GB 14881-2025 基础卫生 PRP（环境清洁消毒、人员手卫生、空气过滤与正压、洁污分区）将引入概率维持在低水平，而非依赖“干燥杀菌”。`,
        '按 HIGH×RARE 矩阵本步判非显著（基础卫生 PRP 管理）。升级为显著的客观触发条件包括：杀菌后长时间大敞口暴露或密集人工接触、湿式清洁不当或冷凝水滴落造成局部水分活度升高、无洁净分区与压差梯度等——一旦出现这些事实，可能性应上调至 POSSIBLE 并改判显著、设置包装/冷却环境微生物或暴露时间 OPRP。',
      ],
    };
  }
  return {
    ruleCode: code + '.NOBARRIER',
    severity: 'HIGH',
    likelihood: 'POSSIBLE',
    preferredMode: 'OPRP',
    downstreamIds: [],
    placement: { location: 'THIS_STEP', mode: 'OPRP', why: '本步存在交叉污染风险且下游无热杀菌承接，须在本步设卫生暴露控制 OPRP。' },
    reasons: [
      '加工环境、设备接触面或人员卫生失控可引起致病菌交叉污染（健康后果严重度 HIGH），且本步污染后本支路下游既无热杀菌屏障抵消，上游杀菌保护亦不完整。',
      '基础一般清扫在交叉污染源活跃（如生熟交叉、地面污水飞溅或连续运转接触面积垢）条件下不足以保证污染概率极低，初评发生可能性为 POSSIBLE。',
      '本步须设针对性卫生控制 OPRP（行动准则：接触面清洁消毒频率与微生物涂抹警戒限、暴露停留时间上限或洁污隔离要求；监控为清洁消毒记录与定期环境/产品接触面微生物抽检；偏离处置为立即重新清洗消毒并隔离评估受影响时段产品）。',
    ],
  };
}

export function assessHazardSignificance(
  input: HazardLikeInput,
  ctx: StepContext,
  peers: string[] = [],
): SuggestedAssessment {
  const family = classifyFamily(input, ctx);
  const draft = draftFor(family, input, ctx, peers);
  // D2: significance is strictly inherent severity x inherent likelihood at THIS step.
  const significance = matrixSignificance(draft.severity, draft.likelihood);
  const inherentSignificance = significance;

  const downstreamStepIds = draft.downstreamIds ?? [];
  const downstreamStepNames = ctx.downstreamSteps
    .filter((s) => downstreamStepIds.includes(s.id))
    .map((s) => s.name);

  // Placement (WHERE control is placed) is decided independently via explicit
  // decision-tree placement hints; safe defaults never force YES -> THIS_STEP.
  let controlLocation: ControlLocation;
  let suggestedControlMode: 'CCP' | 'OPRP' | undefined;
  let downstreamControlMode: 'CCP' | 'OPRP' | undefined;
  let placementWhy: string;

  if (draft.placement) {
    controlLocation = draft.placement.location;
    if (controlLocation === 'THIS_STEP') {
      suggestedControlMode = draft.placement.mode ?? draft.preferredMode ?? 'OPRP';
    } else if (controlLocation === 'DOWNSTREAM') {
      downstreamControlMode = draft.placement.downstreamMode;
    }
    placementWhy = draft.placement.why;
  } else if (significance === 'YES') {
    controlLocation = 'THIS_STEP';
    suggestedControlMode = draft.preferredMode ?? 'OPRP';
    placementWhy = '按判定树 Q4 方向，本步具备针对该危害的特定控制与拦截/消除能力，故控制落在本步（具体 CCP/OPRP 分类及限值/准则在控制措施分类阶段确认）。';
  } else {
    controlLocation = 'PRP_BASELINE';
    placementWhy = '按判定树 Q1 方向，本步固有显著性为非显著，由基础前提方案（PRP）控制并保留复核触发条件。';
  }

  const baseTag = slTag(draft.severity, draft.likelihood, significance);
  const tail =
    controlLocation === 'REVIEW_REQUIRED'
      ? `控制位置与分类待企业核实。${placementWhy}`
      : controlLocation === 'DOWNSTREAM'
      ? `控制位置建议（判定树定落位）：本步不单独设 CCP/OPRP，由同一支路下游工序（${names(downstreamStepNames)}）承接对该危害的主要预防控制${downstreamControlMode ? `（下游建议按 ${downstreamControlMode} 配置关键限值/行动准则）` : ''}。${placementWhy}`
      : controlLocation === 'THIS_STEP'
        ? `控制位置建议（判定树定落位）：本步建议设 ${suggestedControlMode}。${placementWhy}`
        : `控制位置建议（判定树定落位）：本步不设 OPRP 或 CCP，按基础前提方案（PRP）管理。${placementWhy}`;

  const justification = `${draft.reasons.join('')} ${baseTag}。${tail} ${PRELIM_NOTE}`;

  return {
    engineVersion: MECHANISM_ENGINE_VERSION,
    ruleCode: draft.ruleCode,
    severity: draft.severity,
    likelihood: draft.likelihood,
    significance,
    inherentSignificance,
    controlLocation,
    ...(suggestedControlMode ? { suggestedControlMode } : {}),
    ...(downstreamControlMode ? { downstreamControlMode } : {}),
    downstreamStepIds: controlLocation === 'DOWNSTREAM' ? downstreamStepIds : [],
    downstreamStepNames: controlLocation === 'DOWNSTREAM' ? downstreamStepNames : [],
    justification,
  };
}

// Post-pass attaching assessment suggestions to every screening candidate.
// Runs ONLY in screeningService (never in synchronous screenPlan), so frozen
// snapshots stay unchanged and GET preview matches POST adoption verification.
type ProductForSignificance = Omit<ProductLike, 'processSteps'> & {
  processSteps: Array<{ id: string; name: string; order?: number; hazards?: Array<{ description: string }> }>;
};

export function applySignificanceSuggestions<T extends { steps: Array<{ stepId: string; candidates: Array<{ key: string; type: string; description: string }> }> }>(
  report: T,
  product: ProductForSignificance,
): T {
  const contexts = buildStepContexts(product);
  return {
    ...report,
    steps: report.steps.map((s) => {
      const ctx = contexts.get(s.stepId);
      if (!ctx) return s;
      const stepModel = product.processSteps.find((p) => p.id === s.stepId);
      const peers = [
        ...(stepModel?.hazards ?? []).map((h) => h.description),
        ...s.candidates.map((c) => c.description),
      ];
      return {
        ...s,
        candidates: s.candidates.map((c) => ({
          ...c,
          assessment: assessHazardSignificance({ type: c.type, description: c.description, conceptKey: c.key }, ctx, peers),
        })),
      };
    }),
  };
}

