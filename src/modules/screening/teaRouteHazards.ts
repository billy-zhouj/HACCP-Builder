import { candidateConceptKey, hazardConceptKey } from '@/modules/screening/hazardConcept';
import { quality, validLinks } from '@/modules/screening/qualityContext';
import { receiptForRecipe } from '@/modules/screening/qKnowledge';

// Tea-specific dual-route screening enrichment for matcha plans that use both
// in-house tencha (from fresh tea leaves) and purchased tencha (干茶).
// Pure post-pass applied ONLY in screeningService (GET display and POST adopt
// share the same result); legacy synchronous screenPlan stays untouched.
//
// Modeling rules (ISO 22000:2018 7.4.2 / 7.4.4, Codex CXC 1-1969):
// - Fresh tea leaves (茶鲜叶) and purchased dry tencha (碾茶) are different
//   matrices with different receiving criteria, microbial physiology and kill
//   paths, and must never be merged into one unseparated receiving row.
// - Material binding comes from receiptForRecipe (exact `<ingredient>验收`) or
//   qualityContext.routes[].inputs, never from loose substring guessing.
// - Mycotoxins are chemical hazards and cannot be destroyed by downstream steam
//   or airflow sterilization once formed; dry tencha pathogens (Salmonella)
//   survive dry conditions and downstream airflow sterilization must be validated
//   (purchased tencha bypasses 蒸汽杀青 and only merges before 碾茶碎切).

type HazardSeed = { type: string; description: string; originFacts?: unknown };
type ProductStepInput = { id: string; name: string; hazards: HazardSeed[] };
type ProductInput = {
  packagingType?: string | null;
  qualityContext?: unknown;
  ingredients: Array<{ id: string; name: string }>;
  processSteps: ProductStepInput[];
};

type Candidate = {
  key?: string;
  type: string;
  description: string;
  basis: string[];
  materialIds: string[];
  existing: boolean;
};

type StepReportIn = {
  stepId: string;
  questions: string[];
  candidates: Candidate[];
};

const PESTICIDE_DESC = '茶叶原料农药残留';
const FOREIGN_RAW_DESC = '原料携带砂石、金属屑、虫体等外来异物';
const MYCOTOXIN_TENCHA_DESC = '碾茶吸潮霉变导致的真菌毒素污染';
const STORAGE_FOREIGN_DESC = '碾茶储存及转运混入异物碎片';

const TEMPLATE_NOISE_PREFIXES = [
  '子类模板提示「谷物/乳粉原料中的霉菌毒素污染」，但本步接收原料未识别到对应原料类别',
  '子类模板提示「未申报过敏原交叉接触（乳、大豆、坚果）」，但本步原料中未识别到相应致敏原料',
];

function isPureTeaName(name: string): boolean {
  const n = name.normalize('NFKC').trim();
  return /^(茶鲜叶|鲜茶叶|碾茶)$/.test(n);
}

export function applyTeaRouteScreening<T extends { steps: StepReportIn[] }>(
  report: T,
  product: ProductInput,
): T {
  const freshLeafIds = new Set(
    product.ingredients.filter((i) => /^(茶鲜叶|鲜茶叶)$/.test(i.name.trim())).map((i) => i.id),
  );
  const tenchaIds = new Set(
    product.ingredients.filter((i) => i.name.trim() === '碾茶').map((i) => i.id),
  );
  if (!freshLeafIds.size && !tenchaIds.size) return report;

  const recipeNames = product.ingredients.map((i) => i.name);
  const q = quality(product.qualityContext);
  const pForLinks = {
    ingredients: product.ingredients.map((i) => ({ id: i.id })),
    processSteps: product.processSteps.map((s) => ({ id: s.id, hazards: [] })),
  };
  // qualityContext.validLinks only checks step/ingredient ids, previous/rework
  // references and cycle-freedom; hazard ids are irrelevant when evidence is [].
  const qLinks = { routes: q.routes, evidence: [] };
  const graphValid = validLinks(qLinks, pForLinks);

  const nextSteps = report.steps.map((st) => {
    const ps = product.processSteps.find((s) => s.id === st.stepId);
    if (!ps) return st;
    const raw = ps.name.normalize('NFKC').trim();
    const route = graphValid ? q.routes.find((r) => r.step === ps.id) : undefined;
    const routeInputs = route?.inputs ?? [];
    const namedReceipt = receiptForRecipe(raw, recipeNames);
    const isReceivingName = /验收|接收|收货/.test(raw) && !/包材储存|包材消毒/.test(raw);

    const boundToFresh =
      namedReceipt === '茶鲜叶' ||
      namedReceipt === '鲜茶叶' ||
      (routeInputs.length > 0 && routeInputs.some((id) => freshLeafIds.has(id)));

    const boundToTenchaOnly =
      !boundToFresh &&
      (namedReceipt === '碾茶' ||
        (routeInputs.length > 0 && routeInputs.every((id) => tenchaIds.has(id))));

    // Effective ingredient names handled by this step for noise-question pruning:
    const effectiveMatNames = routeInputs.length
      ? product.ingredients.filter((i) => routeInputs.includes(i.id)).map((i) => i.name)
      : namedReceipt
        ? product.ingredients.filter((i) => i.name.trim() === namedReceipt).map((i) => i.name)
        : product.ingredients.map((i) => i.name);
    const onlyTeaBound = effectiveMatNames.length > 0 && effectiveMatNames.every(isPureTeaName);
    const boundHasNoTencha = !effectiveMatNames.some((n) => n.trim() === '碾茶');

    const isTenchaStorage = /碾茶.*(储存|贮存|存放)/.test(raw) && !/验收/.test(raw);

    if (!isReceivingName && !isTenchaStorage) return st;
    if (isReceivingName && !boundToFresh && !boundToTenchaOnly && !/包材/.test(raw)) {
      // Unbound generic receiving steps keep engine default behavior.
      if (!onlyTeaBound) return st;
    }

    const candidates = st.candidates.map((c) => ({
      ...c,
      key: c.key ?? candidateConceptKey(c.type, c.description),
      basis: [...c.basis],
      materialIds: [...c.materialIds],
    }));

    const addCandidate = (type: string, description: string, basisLine: string) => {
      const key = candidateConceptKey(type, description);
      const prev = candidates.find((c) => c.key === key);
      if (prev) {
        if (!prev.basis.includes(basisLine)) prev.basis.push(basisLine);
        return;
      }
      candidates.push({
        type,
        description,
        key,
        basis: [basisLine],
        materialIds: [],
        existing: ps.hazards.some(
          (h) => h.type === type && hazardConceptKey(h.type, h.description, h.originFacts) === key,
        ),
      });
    };

    let questions = [...st.questions];

    if (isReceivingName && boundToFresh) {
      // Fresh tea leaf receiving (may also be a combined raw-material + packaging step).
      addCandidate(
        'PHYSICAL',
        FOREIGN_RAW_DESC,
        '茶原料补充 · 鲜叶物理异物：采摘与运输环节易混入砂石、金属屑、杂草、虫体、毛发或塑料碎片（CN04 物理危害项）；以来料感官验收与供应商异物管控为源头措施，后续除梗、风选、色选、筛分和金属检测分级拦截。',
      );
      addCandidate(
        'CHEMICAL',
        PESTICIDE_DESC,
        '茶原料补充 · 鲜叶农残源头控制：农药残留不能靠蒸汽杀青或气流灭菌消除，须依靠茶园基地备案/合格供方、用药记录、GB 2763 及出口目标国限量与批批/定期检测报告验收。',
      );
      questions.push(
        '鲜叶支路专项（高水分原料）：茶鲜叶水分高、呼吸旺盛，重点核对采摘后至杀青时限（资料要求 ≤8h，超时禁投）、薄摊散热与到货新鲜度（发热红变、腐烂霉变判退）；致病菌主要来自田间/灌溉水/运输污染，由后续蒸汽杀青与气流灭菌承接削减。',
      );
      questions.push(
        '模板文案说明：候选中“低水分原料中的沙门氏菌污染”来自 14.06 子类通用模板，与已存“沙门氏菌”属同一概念；鲜叶本身并非低水分基质，制定依据与控制说明时请按鲜叶田间污染及贮青滞留风险表述。',
      );
    }

    if (isReceivingName && boundToTenchaOnly) {
      addCandidate(
        'CHEMICAL',
        PESTICIDE_DESC,
        '茶原料补充 · 外购碾茶农残：干茶同样受 GB 2763 及出口目标国农残限量约束（浓缩干燥后单位重量残留可能更高），后续灭菌不能降解农药残留；核对供方型式检验与批批合格证明。',
      );
      addCandidate(
        'CHEMICAL',
        MYCOTOXIN_TENCHA_DESC,
        '茶原料补充 · 外购碾茶真菌毒素（化学危害）：供方干燥不良或储运吸潮霉变可能已产生真菌毒素，后续气流灭菌杀灭微生物但不能消除毒素；靠供方准入、水分（≤5.0%）与包装密封验收及 <10℃ 低温储存控制。',
      );
      addCandidate(
        'PHYSICAL',
        FOREIGN_RAW_DESC,
        '茶原料补充 · 外购碾茶物理异物：片状干茶易混入石子、木屑、金属屑、虫体、毛发或外包装编织袋碎片；到货感官与杂质抽检，后续碎切、风选、色选、筛分和金属检测拦截。',
      );
      questions.push(
        '外购碾茶支路边界：本步仅对应外购碾茶（干茶），与茶鲜叶分开验收、分开记录；验收后 <10℃ 密封避光暂存、脱除编织袋/纸箱等外包装后汇入「碾茶碎切」，不经贮青、切叶、蒸汽杀青、初烘/复烘。',
      );
      questions.push(
        '微生物控制路径核实：外购碾茶投料点位于蒸汽杀青之后、气流灭菌之前，CN04 原表“后续蒸青可消除此危害”对外购碾茶不成立；低水分干茶中沙门氏菌等耐干燥致病菌耐热性增强，须验证气流灭菌（如 125–140℃、3–5 s）对目标菌的杀灭效果（log 减少值）并据此评估显著性与 CCP/OPRP。',
      );
      questions.push(
        '供方与包装核查：执行 GB/T 14456.6《绿茶 第6部分 蒸青茶》（或约定碾茶内控标准）、GB 2762、GB 2763；核查铝箔袋/内衬食品级塑料袋密封完好、无破损受潮结块与异味、供方内包装符合 GB 4806 相应标准的证明，以及 <10℃ 低温储存、先进先出与 24 个月保质期（以标签核实为准）。',
      );
      questions.push(
        '食品欺诈衔接提示：资料物料描述要求“不着色、无任何添加剂、严防掺假”，但原危害表欺诈风险填“无”，两者矛盾；建议将外购碾茶等级混淆、非法着色或非茶物质掺入纳入食品欺诈脆弱性评估，并在供方审核与验收中落实防掺假措施。',
      );
    }

    if (isTenchaStorage) {
      addCandidate(
        'CHEMICAL',
        MYCOTOXIN_TENCHA_DESC,
        '茶原料补充 · 碾茶储存吸潮风险：碾茶水分 ≤5% 且 <10℃ 密封储存时微生物一般不增殖，但密封破损、包装结露或环境湿度失控导致吸潮霉变时可引发真菌毒素风险；后续气流灭菌不能消除已产生的毒素（修正原资料“生物性危害：无”的漏判）。',
      );
      addCandidate(
        'PHYSICAL',
        STORAGE_FOREIGN_DESC,
        '茶原料补充 · 碾茶储存物理异物：储存容器或密封袋破损、脱外包/搬运操作可引入金属、塑料、纸箱碎屑等异物，或虫鼠侵入污染；依靠离地离墙、容器完好检查与防虫防鼠管理。',
      );
      questions.push(
        '碾茶储存控制要点：按资料 <10℃ 低温、避光、密封、防潮防异味储存并监测温湿度与密封状态；本步在气流灭菌之前，一般微生物再污染可由后续灭菌承接（须验证杀灭能力），但吸潮产毒与异物须在本步及储运防护控制。外购碾茶若同库暂存，须脱除纸箱/编织袋等外包装并分区标识、防串味。',
      );
    }

    // Prune misleading noise questions now that scope/binding is explicit.
    questions = questions.filter((q) => {
      if (q.startsWith('未生成候选，不代表无危害。') && candidates.length > 0) return false;
      if (boundHasNoTencha && q === '请核对「碾茶」的具体物料和状态，暂不按名称推断。') return false;
      if (boundToTenchaOnly && q === '请核对「碾茶」的具体物料和状态，暂不按名称推断。') return false;
      if (isTenchaStorage && q.startsWith('本步为储存/暂存但未明确温湿度条件')) return false;
      if (onlyTeaBound && TEMPLATE_NOISE_PREFIXES.some((p) => q.startsWith(p))) return false;
      return true;
    });

    return {
      ...st,
      questions: [...new Set(questions)],
      candidates,
    };
  });

  return { ...report, steps: nextSteps };
}
