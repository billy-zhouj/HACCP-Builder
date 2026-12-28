// Branch-aware process context for mechanism-based significance assessment.
// Pure functions only (no DB, no document-specific rules): infers step roles,
// upstream/downstream steps reachable on the SAME route branch, local material
// inputs and product moisture / intended-use facts. Used so a new plan created
// from scratch gets mechanism-driven assessments without any reference file.

import { quality, type Route } from '@/modules/screening/qualityContext';
import { stepClass, receiptForRecipe } from '@/modules/screening/qKnowledge';
import { semanticStep } from '@/domain/hazard/stepSemantics';

export type StepRole =
  | 'RECEIVING'
  | 'STORAGE'
  | 'WASH'
  | 'CUTTING'
  | 'KILL'
  | 'DRYING'
  | 'COOLING'
  | 'SORTING'
  | 'GRINDING'
  | 'SIEVING'
  | 'METAL_DETECTION'
  | 'PACKAGING'
  | 'MIXING'
  | 'GENERAL';

export type ProductLike = {
  id?: string;
  name?: string | null;
  foodCategory?: string | null;
  foodSubcategory?: string | null;
  productDescription?: string | null;
  intendedUse?: string | null;
  shelfLifeAndStorage?: string | null;
  packagingType?: string | null;
  ingredients?: { id: string; name: string }[];
  processSteps: { id: string; name: string; order?: number }[];
  qualityContext?: unknown;
};

export function classifyStepRole(stepName: string, recipeNames: string[] = []): StepRole {
  const clean = stepName.normalize('NFKC').trim().replace(/\s*\(?CCP[- ]?\d+[A-Z]?\)?$/i, '');
  const bound = receiptForRecipe(clean, recipeNames);
  const cls = stepClass(clean) ?? '';
  const sem = semanticStep(clean);
  const canon = [clean, cls, sem?.name ?? '', sem?.routeName ?? ''].join(' ');

  if (/金属检测|金属探测|金检/.test(canon)) return 'METAL_DETECTION';
  if (bound) return 'RECEIVING';
  if (/蒸青|杀青|杀菌|灭菌|巴氏|热处理|热烫|漂烫/.test(canon) || /^(蒸青|杀菌)$/.test(cls)) return 'KILL';
  if (/干燥|烘干|初烘|复烘|脱水干燥/.test(canon) || cls === '干燥') return 'DRYING';
  if (/冷却|降温|冷却除湿/.test(canon) || cls === '冷却') return 'COOLING';
  if (/碎切|切割|切叶|切丝|切片|切块|切段/.test(canon) || cls === '切割/切片') return 'CUTTING';
  if (/研磨|磨粉|粉碎|超微磨/.test(canon) || cls === '研磨') return 'GRINDING';
  if (/筛分|过筛/.test(canon) || cls === '筛分') return 'SIEVING';
  if (/风选|色选|除梗|除茎|分选|拣选|挑选|去杂|磁选/.test(canon) || sem?.name === '分选') return 'SORTING';
  if (/验收|接收|收货/.test(clean) || cls === '收货（原料接收）' || sem?.name === '收货（原料接收）') return 'RECEIVING';
  if (/包装|灌装|封口|封罐/.test(canon) || cls === '包装' || sem?.name === '包装') return 'PACKAGING';
  if (/储存|贮存|贮藏|暂存|存放|仓储|冷库/.test(clean) || cls === '冷藏储存') return 'STORAGE';
  if (/清洗|漂洗|洗涤/.test(clean) || cls === '清洗/漂洗') return 'WASH';
  if (/混合|调配|配料|称量/.test(canon) || cls === '混合/调配') return 'MIXING';
  return 'GENERAL';
}

export function isLowMoistureMaterialName(name: string): boolean {
  return /干|碾茶|茶叶|绿茶|红茶|乌龙茶|粉|粒|盐|糖|脱水/.test(name) && !/鲜叶|鲜茶|鲜奶|生乳|鲜肉/.test(name);
}

export function isFreshWetMaterialName(name: string): boolean {
  return /鲜叶|鲜茶|生鲜|鲜肉|鲜禽|鲜蛋|鲜奶|生乳|生肉|新鲜果蔬/.test(name);
}

export type StepContext = {
  stepId: string;
  stepName: string;
  order: number;
  role: StepRole;
  isReceiving: boolean;
  isKill: boolean;
  boundMaterials: string[];
  graphMode: boolean;
  upstreamIds: string[];
  downstreamIds: string[];
  upstreamSteps: { id: string; name: string; role: StepRole }[];
  downstreamSteps: { id: string; name: string; role: StepRole }[];
  downstreamKillNames: string[];
  reliableDownstreamKillIds: string[];
  reliableDownstreamKillNames: string[];
  compromisedDownstreamKillNames: string[];
  exposedStepsBeforeFirstReliableKillCount: number;
  localMaterialIsLowMoisture: boolean | null;
  downstreamSteamLeafNames: string[]; // leaf-steaming steps (蒸青/杀青) on this branch
  downstreamDryNames: string[];
  downstreamSortOrSieveNames: string[];
  downstreamMetalDetectNames: string[];
  upstreamKillNames: string[];
  planKillNamesNotOnBranch: string[]; // kill steps elsewhere in plan NOT reachable downstream from here
  lowMoisture: boolean;
  lowMoistureBasis: string;
  lowMoistureInferred: boolean;
  readyToEat: boolean | null;
  readyToEatBasis: string;
  localMaterialMoisture: 'fresh_wet' | 'dry' | 'unknown';
};

export function stepHasExplicitFact(routes: Route[], stepId: string, key: string): boolean | undefined {
  return routes.find((r) => r.step === stepId)?.facts?.[key as keyof Route['facts']];
}

function reachFrom(routes: Route[], start: string, forward: boolean): string[] {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop()!;
    const next = forward
      ? routes.filter((r) => r.previous.includes(cur)).map((r) => r.step)
      : (routes.find((r) => r.step === cur)?.previous ?? []);
    for (const n of next) {
      if (n !== start && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return [...seen];
}

function linksUsable(routes: Route[], stepIds: Set<string>, inputIds: Set<string>): boolean {
  const routeSteps = new Set<string>();
  for (const r of routes) {
    if (!stepIds.has(r.step) || routeSteps.has(r.step)) return false;
    routeSteps.add(r.step);
    if (r.inputs.some((i) => !inputIds.has(i))) return false;
    if ([...r.previous, ...r.rework].some((p) => !stepIds.has(p) || p === r.step)) return false;
    if (r.previous.some((p) => r.rework.includes(p))) return false;
    if (reachFrom(routes, r.step, false).includes(r.step)) return false;
  }
  return true;
}

export function buildStepContexts(product: ProductLike): Map<string, StepContext> {
  const recipeNames = (product.ingredients ?? []).map((m) => m.name);
  const ordered = [...product.processSteps].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const stepById = new Map(ordered.map((s) => [s.id, s]));
  const roleOf = new Map(ordered.map((s) => [s.id, classifyStepRole(s.name, recipeNames)]));
  const q = quality(product.qualityContext);
  const linksOk = linksUsable(
    q.routes,
    new Set(ordered.map((s) => s.id)),
    new Set((product.ingredients ?? []).map((m) => m.id)),
  );
  const graphMode = linksOk && q.routes.some((r) => r.previous.length || r.rework.length);

  const descCache = new Map<string, string[]>();
  const ancCache = new Map<string, string[]>();
  const downstreamIdsFor = (id: string, idx: number) => {
    if (!descCache.has(id)) {
      descCache.set(
        id,
        graphMode
          ? reachFrom(q.routes, id, true)
          : ordered.slice(idx + 1).map((s) => s.id),
      );
    }
    return descCache.get(id)!;
  };
  const upstreamIdsFor = (id: string, idx: number) => {
    if (!ancCache.has(id)) {
      ancCache.set(
        id,
        graphMode ? reachFrom(q.routes, id, false) : ordered.slice(0, idx).map((s) => s.id),
      );
    }
    return ancCache.get(id)!;
  };

  const allKillSteps = ordered
    .filter((s) => roleOf.get(s.id) === 'KILL')
    .map((s) => ({ id: s.id, name: s.name }));
  const explicitLowMoistureTrue = q.routes.some((r) => r.facts?.人食用低水分食品 === true);
  const uniq = (arr: string[]) => [...new Set(arr)];

  // Merges downstream of a kill step that mix its output with a branch that
  // never passed a kill step before packaging. Such merges re-contaminate the
  // already-killed stream, so pre-merge kills cannot back upstream steps' L.
  const packIds = new Set(ordered.filter((s) => roleOf.get(s.id) === 'PACKAGING').map((s) => s.id));
  const beforePackagingOrNoPack = (mId: string) => {
    if (!packIds.size) return true;
    for (const pId of packIds) {
      if (pId === mId || reachFrom(q.routes, mId, true).includes(pId)) return true;
    }
    return false;
  };
  const unsterilizedMergeIds = new Set<string>();
  if (graphMode) {
    for (const r of q.routes) {
      if (r.previous.length < 2 || !beforePackagingOrNoPack(r.step)) continue;
      const hasUnkilledBranch = r.previous.some((pred) => {
        const anc = new Set([pred, ...reachFrom(q.routes, pred, false)]);
        return ![...anc].some((id) => roleOf.get(id) === 'KILL');
      });
      if (hasUnkilledBranch) unsterilizedMergeIds.add(r.step);
    }
  }
  const compromisedKillIds = new Set<string>();
  for (const k of allKillSteps) {
    const afterK = new Set(reachFrom(q.routes, k.id, true));
    if ([...unsterilizedMergeIds].some((m) => afterK.has(m))) compromisedKillIds.add(k.id);
  }

  const profileText = [product.name, product.foodSubcategory, product.productDescription, product.shelfLifeAndStorage]
    .filter(Boolean)
    .join(' ');
  const subCode = String(product.foodSubcategory ?? '').split('.').slice(0, 2).join('.');
  const looksDrySubcategory = subCode === '14.06';
  const looksDryName = /固体饮料|茶粉|奶粉|蛋白粉|豆粉|米粉|面粉|淀粉|脱水|果干|肉干|饼干|膨化|粉体/.test(profileText) &&
    !/鲜叶|鲜奶|生乳/.test(product.name ?? '');

  const qUse = q.use ?? '';
  const useText = `${qUse} ${product.intendedUse ?? ''}`;
  const readyToEat = /即食|直接食用|开袋即食/.test(useText)
    ? true
    : /非即食|需加热|烹饪后食用|煮熟后食用/.test(useText)
      ? false
      : null;

  const out = new Map<string, StepContext>();
  ordered.forEach((s, idx) => {
    const role = roleOf.get(s.id)!;
    const dsIds = downstreamIdsFor(s.id, idx);
    const usIds = upstreamIdsFor(s.id, idx);
    const dsSteps = dsIds
      .map((id) => stepById.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .map((x) => ({ id: x.id, name: x.name, role: roleOf.get(x.id)! }));
    const usSteps = usIds
      .map((id) => stepById.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .map((x) => ({ id: x.id, name: x.name, role: roleOf.get(x.id)! }));

    const downstreamKill = dsSteps.filter((x) => x.role === 'KILL');
    const downstreamSteamLeaf = downstreamKill.filter((x) => /蒸青|杀青/.test(x.name));
    const route = q.routes.find((r) => r.step === s.id);

    let boundMaterials: string[] = [];
    if (route?.inputs.length) {
      const ids = new Set(route.inputs);
      boundMaterials = (product.ingredients ?? []).filter((m) => ids.has(m.id)).map((m) => m.name);
    } else if (role === 'RECEIVING') {
      const named = receiptForRecipe(s.name, recipeNames);
      boundMaterials = named
        ? (product.ingredients ?? []).filter((m) => m.name === named).map((m) => m.name)
        : recipeNames;
    }

    let lowMoisture: boolean;
    let lowMoistureBasis: string;
    let lowMoistureInferred = false;
    const ownFact = route?.facts?.人食用低水分食品;
    if (typeof ownFact === 'boolean') {
      lowMoisture = ownFact;
      lowMoistureBasis = `路线事实「人食用低水分食品」在本工序标记为「${ownFact ? '是' : '否'}」`;
    } else if (explicitLowMoistureTrue) {
      lowMoisture = true;
      lowMoistureBasis = '路线事实「人食用低水分食品」在流程中已标记为「是」';
    } else if (looksDrySubcategory || looksDryName) {
      lowMoisture = true;
      lowMoistureInferred = true;
      lowMoistureBasis = looksDrySubcategory
        ? `食品子类编码（${product.foodSubcategory}）属固体饮料/粉体类食品`
        : '产品名称或形态特征指向粉体/干制类食品';
    } else {
      lowMoisture = false;
      lowMoistureInferred = true;
      lowMoistureBasis = '未标记低水分路线事实且产品形态非典型低水分粉体/干制品，按一般水分条件评估';
    }

    let localMaterialMoisture: StepContext['localMaterialMoisture'] = 'unknown';
    if (boundMaterials.length) {
      const freshCount = boundMaterials.filter(isFreshWetMaterialName).length;
      const dryCount = boundMaterials.filter(isLowMoistureMaterialName).length;
      if (freshCount > 0 && freshCount >= dryCount) localMaterialMoisture = 'fresh_wet';
      else if (dryCount > 0) localMaterialMoisture = 'dry';
    }
    const localMaterialIsLowMoisture =
      localMaterialMoisture === 'dry' ? true : localMaterialMoisture === 'fresh_wet' ? false : null;

    const reliableDsKills = dsSteps.filter((x) => x.role === 'KILL' && !compromisedKillIds.has(x.id));
    const firstReliable = reliableDsKills[0];
    let exposedStepsBeforeFirstReliableKillCount = 0;
    if (firstReliable) {
      const relSteps = new Set(dsSteps.map((x) => x.id));
      for (const x of dsSteps) {
        if (x.id === firstReliable.id) continue;
        if (!relSteps.has(x.id)) continue;
        const posOfX = ordered.findIndex((o) => o.id === x.id);
        const fromX = new Set(graphMode ? reachFrom(q.routes, x.id, true) : ordered.slice(posOfX + 1).map((o) => o.id));
        if (fromX.has(firstReliable.id) && (x.role === 'CUTTING' || x.role === 'SORTING' || x.role === 'GRINDING' || x.role === 'SIEVING' || x.role === 'MIXING' || x.role === 'WASH' || x.role === 'COOLING')) {
          exposedStepsBeforeFirstReliableKillCount++;
        }
      }
    }

    out.set(s.id, {
      stepId: s.id,
      stepName: s.name,
      order: s.order ?? idx + 1,
      role,
      isReceiving: role === 'RECEIVING',
      isKill: role === 'KILL',
      boundMaterials,
      graphMode,
      upstreamIds: usIds,
      downstreamIds: dsIds,
      upstreamSteps: usSteps,
      downstreamSteps: dsSteps,
      downstreamKillNames: uniq(downstreamKill.map((x) => x.name)),
      reliableDownstreamKillIds: reliableDsKills.map((x) => x.id),
      reliableDownstreamKillNames: uniq(reliableDsKills.map((x) => x.name)),
      compromisedDownstreamKillNames: uniq(
        dsSteps.filter((x) => x.role === 'KILL' && compromisedKillIds.has(x.id)).map((x) => x.name),
      ),
      exposedStepsBeforeFirstReliableKillCount,
      localMaterialIsLowMoisture,
      downstreamSteamLeafNames: uniq(downstreamSteamLeaf.map((x) => x.name)),
      downstreamDryNames: uniq(dsSteps.filter((x) => x.role === 'DRYING').map((x) => x.name)),
      downstreamSortOrSieveNames: uniq(dsSteps.filter((x) => x.role === 'SORTING' || x.role === 'SIEVING').map((x) => x.name)),
      downstreamMetalDetectNames: uniq(dsSteps.filter((x) => x.role === 'METAL_DETECTION').map((x) => x.name)),
      upstreamKillNames: uniq(usSteps.filter((x) => x.role === 'KILL').map((x) => x.name)),
      planKillNamesNotOnBranch: uniq(
        allKillSteps
          .filter((k) => k.id !== s.id && !dsIds.includes(k.id) && !usIds.includes(k.id))
          .map((k) => k.name),
      ),
      lowMoisture,
      lowMoistureBasis,
      lowMoistureInferred,
      readyToEat,
      readyToEatBasis: qUse ? `路线预期用途为「${qUse}」` : readyToEat === true ? '预期用途指向直接食用' : readyToEat === false ? '预期用途要求加热后食用' : '预期用途尚未明确，对致病菌风险按直接食用从严初判',
      localMaterialMoisture,
    });
  });
  return out;
}
