import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { seafood, seafoodIndex, seafoodSections } from '@/lib/seafoodGuide';
import { candidateConceptKey, hazardConceptKey } from '@/modules/screening/hazardConcept';
import { stepClass, receiptForRecipe } from '@/modules/screening/qKnowledge';
import { formatFoodCategory } from '@/domain/hazard/foodCategories';
import matrixSnapshot from './data/seafoodGuideMatrix.json';

/**
 * FDA 2022 年 6 月版《Fish and Fishery Products Hazards and Controls Guidance》
 * 水产品危害候选后处理（方案 A：非锁定 post-pass）。
 *
 * 边界与原则：
 * - 只读取已哈希锁定并经完整性校验的指南索引（src/lib/seafoodGuide.ts 一行不改）；
 *   在 screeningService 后处理层挂载，同步 screenPlan 与冻结金样快照完全不变。
 * - 本指南是 FDA 非约束性参考指南，不是 21 CFR 123 法规正文。表中标记仅作为
 *   “潜在危害线索候选”呈现，候选 basis 与入库 originFacts.sources 均写明出处、
 *   PDF 页码、表号与适用脚注，以及非约束性参考性质。
 * - 指南不提供企业特定步骤的固有严重度/发生可能性（S/L）分值，因此本来源新增
 *   候选一律不带 assessment，不预填 S/L 与显著性；是否采纳由企业决定。
 * - 物种相关危害（表 3-2 / 3-3）只挂到原料验收类工序（无验收工序时暂挂首道工序
 *   并明确说明）；表 3-4 加工/包装相关危害按成品类别+包装方式匹配，再按章节语义
 *   挂接到相关工序，未匹配到工序的章节以核对问题列出而不硬塞工序。
 */

export const SEAFOOD_GUIDE_PROFILE_ID = 'FDA_SEAFOOD_GUIDE_2022';

export const seafoodGuideSourceMeta = {
  profileId: SEAFOOD_GUIDE_PROFILE_ID,
  title: seafood.title,
  titleZh: 'FDA 鱼类与渔业产品危害与控制指南（2022 年 6 月版）',
  originalName: seafood.originalName,
  sha256: seafood.sha256,
  url: 'https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-fish-and-fishery-products-hazards-and-controls',
  level: '非约束性参考指南（非法规正文）',
  citationTag: 'FDA 水产品指南 2022',
  disclaimer:
    '非约束性参考性质：本指南是 FDA 行业指导文件，不是 21 CFR 123 法规正文，也不是强制合规要求。表中标记仅代表物种或成品类别的潜在危害线索，不等于本企业已存在该危害或属于显著危害；空白格或指南未提及也不排除危害。须结合物种拉丁学名、捕捞海域/养殖方式与饵料、是否去内脏、预期消费方式（生食/熟制）及包装形式核实，是否列入计划由企业自行决定。',
} as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type MatrixMark = { chapter: string; notes: string[]; token?: string };
type MatrixRow = {
  id: string;
  table: string;
  pdf: number;
  fields: [string, string];
  fieldNotes: string[];
  marks: MatrixMark[];
};

type CandidateIn = {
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
  candidates: CandidateIn[];
};

type ProductHazardIn = {
  type: string;
  description: string;
  originFacts?: unknown;
};

export type SeafoodGuideProductInput = {
  name?: string | null;
  foodCategory?: string | null;
  foodSubcategory?: string | null;
  productDescription?: string | null;
  intendedUse?: string | null;
  packagingType?: string | null;
  ingredients?: Array<{ id?: string; name: string }>;
  processSteps: Array<{
    id: string;
    name: string;
    order?: number;
    hazards?: ProductHazardIn[];
  }>;
};

export type SeafoodGuideProfile = {
  id: string;
  title: string;
  url: string;
  level: string;
  relevant: boolean;
  checks: string[];
};

export type SeafoodSpeciesGroupMatch = {
  key: string;
  labelZh: string;
  tableIds: string[];
  rows: MatrixRow[];
  matchedBy: string;
};

export type SeafoodGuideMatchResult = {
  available: boolean;
  unavailableReason?: string;
  aquaticContext: boolean;
  speciesGroups: SeafoodSpeciesGroupMatch[];
  processRows: MatrixRow[];
  reducedOxygen: boolean;
  packageModeInferred: boolean;
};

// ---------------------------------------------------------------------------
// Chapter -> hazard term / category mapping (aligned with guideHazards.ts intent,
// plus explicit Table 3-4 mechanism labels so distinct process mechanisms are
// not collapsed into a single generic "致病菌" candidate).
// ---------------------------------------------------------------------------

type HazardTypeCode = 'BIOLOGICAL' | 'CHEMICAL' | 'PHYSICAL';

type ChapterSpec = {
  termId: string;
  name: string;
  type: HazardTypeCode;
};

const CHAPTER_TERM: Record<string, ChapterSpec> = {
  C4: { termId: 'bio.pathogens', name: '病原体', type: 'BIOLOGICAL' },
  C5: { termId: 'bio.parasite', name: '寄生虫', type: 'BIOLOGICAL' },
  C6: { termId: 'chem.natural', name: '天然毒素', type: 'CHEMICAL' },
  C7: { termId: 'chem.histamine', name: '组胺', type: 'CHEMICAL' },
  C9: { termId: 'chem.environment', name: '环境化学污染物', type: 'CHEMICAL' },
  C11: { termId: 'chem.aqua', name: '水产养殖用药相关危害', type: 'CHEMICAL' },
};

type ToxinTokenSpec = {
  label: string;
  termId?: string;
  name?: string;
};

const TOXIN_TOKENS: Record<string, ToxinTokenSpec> = {
  CFP: { label: '西加鱼毒中毒 CFP（Ciguatera Fish Poisoning）', termId: 'chem.ctx', name: '西加毒素' },
  ASP: { label: '记忆缺失性贝类中毒 ASP（Amnesic Shellfish Poisoning）', termId: 'chem.da', name: '软骨藻酸' },
  PSP: { label: '麻痹性贝类中毒 PSP（Paralytic Shellfish Poisoning）', termId: 'chem.stxGroup', name: '石房蛤毒素类' },
  PFP: { label: '河豚毒素中毒 PFP（Pufferfish Poisoning）', termId: 'chem.ttx', name: '河豚毒素' },
  GFP: { label: '蛇鲭中毒 GFP（Gempylid Fish Poisoning，归入天然毒素）' },
  IHT: { label: '鱼类血毒素相关 IHT（Ichthyohemotoxic fish，归入天然毒素）' },
};

// Table 3-4 chapter definitions: column CHP number in header -> chapter id,
// mechanism description and placement semantics for steps.
const TABLE34_SPECS: Record<string, { description: string; type: HazardTypeCode; stepRe: RegExp }> = {
  C12: { description: '致病菌生长繁殖（时间温度失控）', type: 'BIOLOGICAL', stepRe: /冷却|降温|速冻|冷藏|冷冻|储存|贮藏|暂存|运输|配送|恒温|腌制|盐渍|发酵/ },
  C13: { description: '肉毒毒素', type: 'BIOLOGICAL', stepRe: /烟熏|熏制|盐渍|腌制|发酵|干燥|脱水|真空|气调|包装|罐装|储存/ },
  C14: { description: '金黄色葡萄球菌毒素（干燥不足）', type: 'BIOLOGICAL', stepRe: /干燥|烘干|脱水/ },
  C15: { description: '金黄色葡萄球菌毒素（水合面糊）', type: 'BIOLOGICAL', stepRe: /挂糊|裹粉|上浆|裹浆|调浆|面糊|面衣/ },
  C16: { description: '致病菌耐热存活（蒸煮或巴氏杀菌后）', type: 'BIOLOGICAL', stepRe: /蒸煮|熟制|加热|杀菌|巴氏|烹制|烤|烘|炸/ },
  C17: { description: '致病菌存活（保持生鲜特性工艺后）', type: 'BIOLOGICAL', stepRe: /超高压|高压处理|冷杀菌|腌制|盐渍|酸渍|生食|刺身|即食|包装/ },
  C18: { description: '致病菌再污染（巴氏杀菌或专用加热处理后）', type: 'BIOLOGICAL', stepRe: /包装|内包|封口|冷却|降温|分装/ },
  C19: { description: '过敏原及不耐受相关物质', type: 'CHEMICAL', stepRe: /配料|称量|混合|调配|投料|拌料|包装|贴标|验收/ },
  C20: { description: '金属异物', type: 'PHYSICAL', stepRe: /金属|金探|探测|包装|装箱|成品包装/ },
  C21: { description: '玻璃异物', type: 'PHYSICAL', stepRe: /玻璃|瓶装|灌装|包装|贴标|装箱/ },
};

// Official table footnotes translated from verified English text in index.json
// (Table 3-2 footnotes on PDF p.70; Table 3-3 on PDF p.82; Table 3-4 on PDF p.86).
const FOOTNOTES_ZH: Record<string, Record<string, string>> = {
  '3-2': {
    '1': '该危害不适用于离岸捕捞（如不受岸边污染物排入影响的海域）（表3-2 注1）。',
    '2': '西加鱼毒危害仅在该物种的热带太平洋种群中确认相关（表3-2 注2）。',
    '3': '当加工者已知或有理由知道鱼将在未经足以杀灭寄生虫的加工后被食用，或企业作此标示、宣传/预期时，寄生虫危害适用（表3-2 寄生虫列表头注3）。',
    '4': '通常因摄食受感染饵料而具有寄生虫危害的物种，在养殖全程仅投喂颗粒饲料时可能不具有同等寄生虫危害，详见第5章（表3-2 注4）。',
    '5': '该危害仅在产品未去内脏（uneviscerated）销售时适用（表3-2 注5）。',
    '6': '琥珀鱼/黄尾鰤、西班牙鲭、king mackerel 等产组胺鱼类有时被误标为 kingfish 销售（表3-2 注6）。',
    '7': '自上一版指南以来该物种拉丁学名已变更（表3-2 注7）。',
    '8': '自上一版指南以来该物种市场名称已变更（表3-2 注8）。',
    '9': '该危害不适用于动物饲料或鱼油产品，但适用于直接供人食用的肌肉及水溶性部分（表3-2 注9）。',
    '10': '该危害仅适用于供人食用的产品（如膳食成分用油提取物）（表3-2 注10）。',
    '11': '河豚 PFP 地域与进口限制说明：关联美国佛州东海岸特定县报告、部分物种截至 2018-05 未见 PFP 致病报告、美日协议仅限特定种进口（表3-2 注11，详见原文）。',
    '12': '其他海洋天然毒素也可能适用于该物种，需参阅指南第6章进一步判断（表3-2 注12）。',
    '13': '表中许多鱼类/鱼科因既往致病事件或研究证据被确认关联特定海洋天然毒素，各毒素详情见指南第6章（表3-2 天然毒素列头注13）。',
    '14': '该毒素经 FDA 研究项目确认，但检出水平未超过既定指南参考水平且/或未关联致病事件（表3-2 注14）。',
    '15': '其他鲽鱼也称 sole，可另查“Sole or Flounder”条目（表3-2 注15）。',
    '16': 'FDA 建议仅适量食用这些鱼类（表3-2 注16）。',
    '17': '表3-2 表题注17：若已知或有理由知道鱼将不经足以杀灭病原体的加工即被食用（或作此标示/宣传），还应识别捕捞/采收水域病原体（CHP 4，见第4章，原文见 PDF 第70页）。',
  },
  '3-3': {
    '1': '当加工者已知或有理由知道产品将在未经足以杀灭寄生虫的加工后被食用（或作此标示/宣传）时，寄生虫危害适用（表3-3 注1）。',
    '2': '该危害仅在产品未去内脏（uneviscerated）销售时适用（表3-3 注2）。',
    '3': '该危害仅在龙虾暂养于暂养池（pounds）中时适用（表3-3 注3）。',
    '4': '自上一版指南以来该物种拉丁学名已变更（表3-3 注4）。',
    '5': '表3-3 注5：若已知或有理由知道产品将不经足以杀灭病原体的加工即被食用（或作此标示），应识别捕捞/采收水域病原体（见第4章，PDF 第82页）。',
  },
  '3-4': {
    '1': '若产品同时符合多个成品食品类别描述，应同时纳入多个类别的潜在危害（表3-4 注1，PDF 第86页）。',
    '2': '对货架稳定的酸化食品和低酸罐头（LACF），HACCP 计划无需纳入本项控制，其强制控制适用 21 CFR Part 113 与 21 CFR Part 114（表3-4 注2，PDF 第86页）。',
    '3': '该危害不适用于高度精炼鱼油（表3-4 注3，PDF 第86页）。',
    '4': '按 FALCPA（2004），过敏原列强制范围适用于鱼类和甲壳类；软体贝类（牡蛎/蛤/扇贝/贻贝等）不在 FALCPA 强制主要过敏原范围，但不代表无过敏风险或无需核实客户/进口国要求（表3-4 注4，PDF 第86页）。',
    '5': '该危害适用于热熏鱼（hot smoked fish）（表3-4 注5，PDF 第86页）。',
    '6': '该危害适用于任何包装的干燥未去内脏鱼，以及采用低氧包装防止复水的其他干燥水产品（表3-4 注6，PDF 第86页）。',
  },
};

function cleanMarketName(raw: string): string {
  return raw.replace(/\.\s*\d[\d,\s]*/g, '').replace(/\s+/g, ' ').trim();
}

function cleanLatinName(raw: string): string {
  return raw.replace(/(\D)\d+(?:,\s*\d+)*$/, '$1').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Curated species aliases -> official Table 3-2 / 3-3 market-name patterns.
// Kept conservative: never match bare generic "鱼" alone; basis always lists
// actual matched market & Latin names so enterprise can confirm Latin species.
// ---------------------------------------------------------------------------

type SpeciesAlias = {
  key: string;
  labelZh: string;
  zh: string[];
  marketSource: string;
};

const SPECIES_ALIASES: SpeciesAlias[] = [
  { key: 'salmon', labelZh: '三文鱼/鲑鱼', zh: ['三文鱼', '鲑鱼'], marketSource: '\\bSALMON\\b' },
  { key: 'trout', labelZh: '鳟鱼', zh: ['虹鳟', '鳟鱼'], marketSource: '\\bTROUT\\b' },
  { key: 'tuna', labelZh: '金枪鱼', zh: ['金枪鱼', '吞拿鱼', '鲔鱼'], marketSource: '\\bTUNA\\b' },
  { key: 'bonito', labelZh: '鲣鱼/鲣类', zh: ['鲣鱼', '柴鱼', '正鲣'], marketSource: '\\bBONITO\\b' },
  { key: 'cod', labelZh: '鳕鱼（COD 市场名组）', zh: ['鳕鱼'], marketSource: '\\bCOD\\b' },
  { key: 'pollock', labelZh: '狭鳕/绿青鳕（POLLOCK 组）', zh: ['明太鱼', '狭鳕', '绿青鳕'], marketSource: '\\bPOLLOCK\\b' },
  { key: 'tilapia', labelZh: '罗非鱼', zh: ['罗非鱼', '非洲鲫鱼'], marketSource: '\\bTILAPIA\\b' },
  { key: 'basa', labelZh: '巴沙鱼', zh: ['巴沙鱼', '巴沙'], marketSource: '\\bBASA\\b' },
  { key: 'catfish', labelZh: '鲶鱼/鮰鱼（CATFISH 组）', zh: ['鲶鱼', '鲇鱼', '鮰鱼'], marketSource: '\\bCATFISH\\b' },
  { key: 'mackerel', labelZh: '鲭鱼/马鲛鱼（MACKEREL 组）', zh: ['鲭鱼', '青花鱼', '花鲭', '马鲛鱼', '鲐鱼'], marketSource: '\\bMACKEREL\\b' },
  { key: 'sardine', labelZh: '沙丁鱼', zh: ['沙丁鱼'], marketSource: '(?:\\bSARDINE\\b|\\bPILCHARD\\b)' },
  { key: 'anchovy', labelZh: '鳀鱼', zh: ['鳀鱼', '鯷鱼', '凤尾鱼'], marketSource: '\\bANCHOVY\\b' },
  { key: 'herring', labelZh: '鲱鱼', zh: ['鲱鱼'], marketSource: '\\bHERRING\\b' },
  { key: 'saury', labelZh: '秋刀鱼', zh: ['秋刀鱼'], marketSource: '\\bSAURY\\b' },
  { key: 'eel', labelZh: '鳗鱼', zh: ['鳗鱼', '鳗鲡', '鳗苗'], marketSource: '\\bEEL\\b' },
  { key: 'flounder', labelZh: '比目鱼/鲽鱼（FLOUNDER 组）', zh: ['比目鱼', '鲽鱼', '偏口鱼', '左口鱼', '牙鲆'], marketSource: '\\bFLOUNDER\\b' },
  { key: 'turbot', labelZh: '大菱鲆/多宝鱼（TURBOT 组）', zh: ['多宝鱼', '大菱鲆'], marketSource: '\\bTURBOT\\b' },
  { key: 'sole', labelZh: '鳎目鱼/舌鳎（SOLE 组）', zh: ['鳎目鱼', '龙利鱼', '舌鳎', '牛舌鱼'], marketSource: '\\bSOLE\\b' },
  { key: 'halibut', labelZh: '大比目鱼（HALIBUT 组）', zh: ['大比目鱼', '庸鲽'], marketSource: '\\bHALIBUT\\b' },
  { key: 'cutlassfish', labelZh: '带鱼（CUTLASSFISH 组）', zh: ['带鱼', '白带鱼'], marketSource: '\\bCUTLASSFISH\\b' },
  { key: 'croaker', labelZh: '黄鱼/石首鱼科（CROAKER 组）', zh: ['大黄鱼', '小黄鱼', '黄花鱼', '黄鱼', '石首鱼', '白姑鱼', '鮸鱼'], marketSource: '\\bCROAKER\\b' },
  { key: 'carp', labelZh: '鲤科鱼类（CARP 组）', zh: ['鲤鱼', '草鱼', '鲫鱼', '鲢鱼', '鳙鱼', '青鱼'], marketSource: '\\bCARP\\b' },
  { key: 'snakehead', labelZh: '黑鱼/乌鳢', zh: ['黑鱼', '乌鳢'], marketSource: '\\bSNAKEHEAD\\b' },
  { key: 'grouper', labelZh: '石斑鱼', zh: ['石斑鱼', '石斑'], marketSource: '\\bGROUPER\\b' },
  { key: 'bass', labelZh: '鲈鱼（BASS/SEABASS 组）', zh: ['鲈鱼', '海鲈', '加州鲈', '淡水鲈'], marketSource: '(?:\\bBASS\\b|\\bSEABASS\\b)' },
  { key: 'bream', labelZh: '鲷类（PORGY/BREAM 组）', zh: ['鲷鱼', '真鲷', '加吉鱼'], marketSource: '(?:\\bPORGY\\b|\\bBREAM\\b)' },
  { key: 'pompano', labelZh: '鲳鲹/鲳鱼（POMPANO 组）', zh: ['金鲳', '鲳鱼'], marketSource: '\\bPOMPANO\\b' },
  { key: 'mullet', labelZh: '鲻鱼', zh: ['鲻鱼'], marketSource: '\\bMULLET\\b' },
  { key: 'amberjack', labelZh: '鰤鱼/琥珀鱼（AMBERJACK/YELLOWTAIL 组）', zh: ['鰤鱼', '油甘鱼', '黄尾鰤', '章红鱼'], marketSource: '(?:\\bYELLOWTAIL\\b|\\bAMBERJACK\\b)' },
  { key: 'shrimp', labelZh: '虾/对虾（SHRIMP 组）', zh: ['虾'], marketSource: '\\bSHRIMP\\b' },
  { key: 'crab', labelZh: '蟹（CRAB 组）', zh: ['蟹'], marketSource: '\\bCRAB\\b' },
  { key: 'lobster', labelZh: '龙虾', zh: ['龙虾', '澳龙', '波龙'], marketSource: '\\bLOBSTER\\b' },
  { key: 'crayfish', labelZh: '小龙虾（CRAWFISH 组）', zh: ['小龙虾', '克氏原螯虾', '螯虾'], marketSource: '\\bCRAWFISH\\b' },
  { key: 'oyster', labelZh: '牡蛎', zh: ['牡蛎', '生蚝', '海蛎'], marketSource: '\\bOYSTER\\b' },
  { key: 'clam', labelZh: '蛤/蛤蜊/贝类（CLAM 组）', zh: ['蛤蜊', '文蛤', '花蛤', '蛤', '蚬', '蛏'], marketSource: '\\bCLAM\\b' },
  { key: 'mussel', labelZh: '贻贝/青口', zh: ['贻贝', '青口', '海虹', '淡菜'], marketSource: '\\bMUSSEL\\b' },
  { key: 'scallop', labelZh: '扇贝', zh: ['扇贝', '瑶柱', '干贝'], marketSource: '\\bSCALLOP\\b' },
  { key: 'abalone', labelZh: '鲍鱼', zh: ['鲍鱼'], marketSource: '\\bABALONE\\b' },
  { key: 'squid', labelZh: '鱿鱼', zh: ['鱿鱼', '枪乌贼'], marketSource: '(?:\\bSQUID\\b|\\bCALAMARI\\b)' },
  { key: 'octopus', labelZh: '章鱼/八爪鱼', zh: ['章鱼', '八爪鱼', '八带'], marketSource: '\\bOCTOPUS\\b' },
  { key: 'cuttlefish', labelZh: '墨鱼/乌贼', zh: ['墨鱼', '乌贼'], marketSource: '\\bCUTTLEFISH\\b' },
  { key: 'seacucumber', labelZh: '海参', zh: ['海参'], marketSource: '\\bSEA CUCUMBER\\b' },
  { key: 'jellyfish', labelZh: '海蜇', zh: ['海蜇'], marketSource: '\\bJELLYFISH\\b' },
  { key: 'puffer', labelZh: '河豚', zh: ['河豚', '河鲀'], marketSource: '\\bPUFFER\\b' },
  { key: 'frog', labelZh: '牛蛙（FROG 组）', zh: ['牛蛙', '田鸡'], marketSource: '\\bFROG\\b' },
];

// ---------------------------------------------------------------------------
// Matrix-mark snapshot loading (bundled JSON; works even where the local-only
// PDF / full page index is not present, e.g. CI public mode or external deploy).
// Optional local archive verification is checked separately and reported
// truthfully in candidate basis — never required to compute candidates.
// ---------------------------------------------------------------------------

let cachedRows: MatrixRow[] | null | undefined;
let cachedArchiveVerified: boolean | undefined;

function getMatrixRows(): MatrixRow[] | null {
  if (cachedRows !== undefined) return cachedRows;
  if (matrixSnapshot.sourcePdfSha256 !== seafood.sha256 || matrixSnapshot.rowCount !== matrixSnapshot.rows.length) {
    cachedRows = null;
    return cachedRows;
  }
  cachedRows = matrixSnapshot.rows.map((r) => ({
    id: r.id,
    table: r.table,
    pdf: r.pdf,
    fields: [r.market, r.latin],
    fieldNotes: [...r.fieldNotes],
    marks: r.marks.map((m) => ({ chapter: m.chapter, notes: [...m.notes], ...(m.token ? { token: m.token } : {}) })),
  }));
  return cachedRows;
}

function isLocalArchiveVerified(): boolean {
  if (cachedArchiveVerified !== undefined) return cachedArchiveVerified;
  try {
    const cwdDir = join(process.cwd(), 'benchmark', 'm0', 'sources');
    const d = existsSync(join(cwdDir, 'extract-Seafood', 'index.json')) ? seafoodIndex(cwdDir) : seafoodIndex();
    // Also confirm the matrix source hash matches the live verified archive.
    cachedArchiveVerified = d.source === matrixSnapshot.sourcePdfSha256 && d.source === seafood.sha256;
  } catch {
    cachedArchiveVerified = false;
  }
  return cachedArchiveVerified;
}

function archiveStatusText(archiveVerified: boolean): string {
  return archiveVerified
    ? '本地 PDF 原件与提取索引 SHA-256 校验通过'
    : '候选取自随代码锁定的原表标记快照；当前环境未检出可核验的本地 PDF 原件（PDF 属本地参考件未随库分发），请对照 FDA 官方原文复核';
}

// Test hook: clear in-memory cache (does not touch any archive file).
export function resetSeafoodGuideCacheForTests(): void {
  cachedRows = undefined;
  cachedArchiveVerified = undefined;
}

// ---------------------------------------------------------------------------
// Product-level species & Table 3-4 matching
// ---------------------------------------------------------------------------

type Table34FoodRule = {
  key: string;
  test: RegExp;
};

const T34_FOOD_RULES: Table34FoodRule[] = [
  { key: 'battered', test: /裹粉|挂糊|上浆|裹浆|面衣|面糊|面包糠|天妇罗|batter|breaded/i },
  { key: 'dried', test: /鱼干|干鱼|鱼松|烘干鱼|干燥鱼|风干鱼/ },
  { key: 'fermented', test: /发酵|酸化|腌渍|盐渍|咸鱼|鱼罐头|水产品罐头|LACF/i },
  { key: 'fish_oil', test: /鱼油|fish oil/i },
  { key: 'salads', test: /沙拉|三明治|蘸酱|酱泥|海鲜酱|salad|sandwich|dip/i },
  { key: 'smoked', test: /烟熏|熏鱼|熏制|smoked/i },
  { key: 'stuffed', test: /酿蟹|酿虾|酿鱼|填馅|夹心鱼|stuffed/i },
  { key: 'raw_bivalve', test: /牡蛎|生蚝|蛤蜊|文蛤|花蛤|贻贝|青口|海蛎|oyster|clam|mussel/i },
  { key: 'pasteurized', test: /巴氏杀菌.*(?:蟹|鱼|虾)|巴杀.*(?:蟹|鱼|虾)|pasteurized/i },
  { key: 'fully_cooked', test: /全熟|熟制水产品|熟虾|熟蟹|熟食鱼|即食.*(?:鱼|虾|蟹)|鱼糜|鱼丸|蟹棒|蟹柳|鱼糕|surimi|fully cooked/i },
  { key: 'uncooked_prepared', test: /预制水产品|预制鱼|调理鱼|调味鱼|生制预制|uncooked prepared/i },
];

function cleanMatchText(raw: string): string {
  return raw.normalize('NFKC').replace(/蟹棒|蟹柳|模拟蟹/g, ' ');
}

function textMatchesSpecies(cfg: SpeciesAlias, text: string): string | null {
  const cleaned = cleanMatchText(text);
  const zh = cfg.zh.find((w) => cleaned.includes(w));
  if (zh) return `中文词「${zh}」`;
  const re = new RegExp(cfg.marketSource, 'i');
  const m = re.exec(cleaned);
  if (m) return `英文词「${m[0]}」`;
  return null;
}

function buildCategoryText(foodCategory?: string | null, foodSubcategory?: string | null): string {
  const formatted = formatFoodCategory(foodCategory, foodSubcategory);
  return [foodCategory ?? '', foodSubcategory ?? '', formatted === '未设置' ? '' : formatted].join(' ');
}

export function matchSeafoodGuide(product: SeafoodGuideProductInput): SeafoodGuideMatchResult {
  const matrixRows = getMatrixRows();
  const ingredients = product.ingredients ?? [];
  const ingNames = ingredients.map((i) => i.name);
  const catText = buildCategoryText(product.foodCategory, product.foodSubcategory);
  const nameAndIngText = [product.name ?? '', ...ingNames].join(' ');
  const fullText = [
    nameAndIngText,
    catText,
    product.productDescription ?? '',
    product.intendedUse ?? '',
  ].join(' ');

  const empty = {
    available: !!matrixRows,
    aquaticContext: false,
    speciesGroups: [] as SeafoodSpeciesGroupMatch[],
    processRows: [] as MatrixRow[],
    reducedOxygen: false,
    packageModeInferred: true,
  };
  if (!matrixRows) {
    return { ...empty, available: false, unavailableReason: '随代码锁定的水产品指南矩阵快照缺失或来源哈希不符' };
  }

  // 1. Species-related matching (Tables 3-2 and 3-3 only).
  const speciesRowsAll = matrixRows.filter((r) => r.table === '3-2' || r.table === '3-3');
  const speciesGroups: SeafoodSpeciesGroupMatch[] = [];
  for (const cfg of SPECIES_ALIASES) {
    const hitBy = textMatchesSpecies(cfg, nameAndIngText) ?? textMatchesSpecies(cfg, catText);
    if (!hitBy) continue;
    const mktRe = new RegExp(cfg.marketSource);
    const rows = speciesRowsAll.filter((r) => mktRe.test(cleanMarketName(r.fields[0]).toUpperCase()));
    if (rows.length) {
      speciesGroups.push({
        key: cfg.key,
        labelZh: cfg.labelZh,
        tableIds: [...new Set(rows.map((r) => r.table))],
        rows: rows.slice(0, 120),
        matchedBy: hitBy,
      });
    }
  }

  // Aquatic context: species hit OR aquatic category/keywords.
  const aquaticContext =
    speciesGroups.length > 0 ||
    /水产|水产品|海鲜|鱼类|鱼肉|甲壳|贝类|鱼虾|aquatic|fish|seafood/i.test(catText) ||
    /水产|海鲜|鱼片|鱼柳|鱼肉|虾|蟹|牡蛎|扇贝|鱿鱼/.test(fullText);

  // 2. Table 3-4 process + package matching (only for aquatic-context products).
  const t34All = matrixRows.filter((r) => r.table === '3-4');
  // Package oxygen mode priority: explicit product.packagingType first; only
  // fall back to packaging step names / description when packagingType is blank.
  const packText = product.packagingType?.trim()
    ? product.packagingType
    : [...product.processSteps.filter((s) => /包|罐|封/.test(s.name)).map((s) => s.name), product.productDescription ?? ''].join(' ');
  const reducedOxygen = /真空|气调|贴体|MAP\b|CAP\b|热灌装|hot fill|浸油|油浸|低氧|packed in oil/i.test(packText) &&
    !/非真空|非气调|非低氧/.test(packText);
  const packageModeInferred = !/真空|气调|贴体|MAP\b|CAP\b|热灌装|hot fill|浸油|油浸|低氧|非真空|非气调|非低氧|普通包装|常压包装/i.test(packText);

  const processRows: MatrixRow[] = [];
  if (aquaticContext) {
    const matchedRuleKeys = new Set<string>();
    for (const rule of T34_FOOD_RULES) {
      if (rule.test.test(fullText)) matchedRuleKeys.add(rule.key);
    }
    // Fallback to raw fish when aquatic product is fresh/chilled/frozen or has no
    // matched prepared/dried/fermented/oil/salad/smoked/etc. category and is not
    // specifically a raw bivalve product.
    const nonRawKeys = [...matchedRuleKeys].filter((k) => k !== 'raw_bivalve');
    if (
      !nonRawKeys.length &&
      !matchedRuleKeys.has('raw_bivalve') &&
      /生鲜|冰鲜|冷冻|冷藏|鲜鱼|鱼片|鱼柳|鱼段|虾仁|刺身|生食|水产|raw|frozen/i.test(fullText)
    ) {
      matchedRuleKeys.add('raw_fish');
    }

    for (const key of matchedRuleKeys) {
      for (const r of t34All) {
        if (!r.fields[0].startsWith(categoryPrefixForKey(key))) continue;
        if (!packageMatches(r.fields[1], reducedOxygen)) continue;
        if (!processRows.some((p) => p.id === r.id)) processRows.push(r);
      }
    }
  }

  return {
    available: true,
    aquaticContext,
    speciesGroups,
    processRows,
    reducedOxygen,
    packageModeInferred,
  };
}

function categoryPrefixForKey(key: string): string {
  switch (key) {
    case 'battered': return 'Battered or breaded';
    case 'dried': return 'Dried fish';
    case 'fermented': return 'Fermented, acidified';
    case 'fish_oil': return 'Fish oil';
    case 'salads': return 'Salads, sandwiches';
    case 'smoked': return 'Smoked fish';
    case 'stuffed': return 'Stuffed crab';
    case 'raw_bivalve': return 'Raw oysters, clams';
    case 'pasteurized': return 'Pasteurized crab';
    case 'fully_cooked': return 'Fully cooked prepared';
    case 'uncooked_prepared': return 'Uncooked prepared food';
    case 'raw_fish': return 'Raw fish other than oysters';
    default: return '__NONE__';
  }
}

function packageMatches(packageEn: string, reducedOxygen: boolean): boolean {
  const p = packageEn.trim();
  if (p === 'All.' || p === 'All') return true;
  return reducedOxygen ? p.startsWith('Reduced oxygen') : p.startsWith('Other than reduced oxygen');
}

// ---------------------------------------------------------------------------
// Candidate construction from guide marks
// ---------------------------------------------------------------------------

type NoteRef = { table: string; key: string };

type SpeciesAggItem = {
  groupKey: string;
  chapter: string;
  termId: string;
  name: string;
  type: HazardTypeCode;
  markedRows: MatrixRow[];
  tokens: string[];
  noteRefs: NoteRef[];
};

function hasNoteRef(item: SpeciesAggItem, table: string, key: string): boolean {
  return item.noteRefs.some((r) => r.table === table && r.key === key);
}

function collectFieldAndMarkNotes(row: MatrixRow, chapter: string): string[] {
  const tableNotes = FOOTNOTES_ZH[row.table];
  if (!tableNotes) return [];
  const keys = new Set<string>();
  // Header-level notes that qualify an entire column.
  if (row.table === '3-2' && chapter === 'C5') keys.add('3');
  if (row.table === '3-2' && chapter === 'C6') keys.add('13');
  // Field-level trailing footnote numbers on the market name.
  for (const k of row.fieldNotes) {
    // Only attach hazard-relevant field footnotes (skip pure taxonomic rename 7/8 and label-only notes).
    if (['1', '2', '3', '4', '5', '6', '9', '10', '11', '12', '14', '16', '17'].includes(k)) keys.add(k);
  }
  return [...keys].map((k) => tableNotes[k]).filter((v): v is string => !!v);
}

function sectionCitation(chapterId: string): string {
  const sec = seafoodSections.find((s) => s.id === chapterId);
  return sec ? `第3章 ${sec.id}「${sec.label}」（指南 PDF 第 ${sec.first}-${sec.last} 页）` : `指南 ${chapterId} 对应章节`;
}

function pdfPageSummary(pdfs: number[]): string {
  const uniq = [...new Set(pdfs)].sort((a, b) => a - b);
  if (!uniq.length) return '页码见原表';
  const head = uniq.slice(0, 5).join('、');
  return `PDF 第 ${head} 页${uniq.length > 5 ? ` 等 ${uniq.length} 页` : ''}`;
}

function buildSpeciesAgg(
  match: SeafoodSpeciesGroupMatch,
): SpeciesAggItem[] {
  const map = new Map<string, SpeciesAggItem>();
  for (const row of match.rows) {
    for (const m of row.marks) {
      const chSpec = CHAPTER_TERM[m.chapter];
      if (!chSpec) continue;
      let termId = chSpec.termId;
      let name = chSpec.name;
      // index.json marks also carry optional text token (e.g. CFP/ASP/PSP); the
      // local type alias in seafoodGuide.ts narrows marks, so narrow safely here.
      const rawToken = (m as { token?: unknown }).token;
      const token = typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : '';
      if (token && TOXIN_TOKENS[token]?.termId && TOXIN_TOKENS[token]?.name) {
        termId = TOXIN_TOKENS[token].termId!;
        name = TOXIN_TOKENS[token].name!;
      }
      const key = `${m.chapter}|${termId}`;
      let item = map.get(key);
      if (!item) {
        item = { groupKey: match.key, chapter: m.chapter, termId, name, type: chSpec.type, markedRows: [], tokens: [], noteRefs: [] };
        map.set(key, item);
      }
      if (!item.markedRows.some((r) => r.id === row.id)) item.markedRows.push(row);
      if (token && !item.tokens.includes(token)) item.tokens.push(token);
      for (const n of m.notes) {
        if (FOOTNOTES_ZH[row.table]?.[n] && !item.noteRefs.some((r) => r.table === row.table && r.key === n)) {
          item.noteRefs.push({ table: row.table, key: n });
        }
      }
    }
  }
  return [...map.values()];
}

function speciesBasisLines(match: SeafoodSpeciesGroupMatch, item: SpeciesAggItem, fallbackStep: boolean, archiveVerified: boolean): string[] {
  const tableLabel = match.tableIds.includes('3-3') && match.tableIds.length === 1
    ? '表3-3 无脊椎动物物种相关潜在危害'
    : match.tableIds.includes('3-2') && match.tableIds.length === 1
      ? '表3-2 脊椎动物（鱼类）物种相关潜在危害'
      : '表3-2/表3-3 物种相关潜在危害';
  const sampleRows = item.markedRows.slice(0, 3).map((r) => `${cleanMarketName(r.fields[0])} / ${cleanLatinName(r.fields[1])}`).join('；');
  const tokenDesc = item.tokens.length
    ? `原表代码：${item.tokens.map((t) => `${t}=${TOXIN_TOKENS[t]?.label ?? t}`).join('；')}。`
    : '';
  const specificNotes = item.noteRefs
    .map((ref) => FOOTNOTES_ZH[ref.table]?.[ref.key])
    .filter((v): v is string => !!v)
    .slice(0, 3);
  const fieldNotes = [...new Set(item.markedRows.flatMap((r) => collectFieldAndMarkNotes(r, item.chapter)))].slice(0, 4);
  const noteSet = [...new Set([...specificNotes, ...fieldNotes])].slice(0, 5);

  return [
    `【${seafoodGuideSourceMeta.citationTag}·非约束性参考】出处：${seafood.title}（原件 ${seafood.originalName}，SHA-256 ${seafood.sha256.slice(0, 16)}…；${archiveStatusText(archiveVerified)}）。${seafoodGuideSourceMeta.disclaimer}`,
    `匹配依据：${tableLabel}，按${match.matchedBy}匹配物种组「${match.labelZh}」，共匹配 ${match.rows.length} 个物种行，其中 ${item.markedRows.length} 行在 ${item.chapter} 危害列有标记（${pdfPageSummary(item.markedRows.map((r) => r.pdf))}；示例行：${sampleRows}）。`,
    `位置说明：本项为物种/原料固有潜在危害参考，挂接到原料验收类工序供核对${fallbackStep ? '（未识别到独立原料验收工序，暂挂本步，请确认后移至实际验收或控制步骤）' : ''}；对应指南章节：${sectionCitation(item.chapter)}。${tokenDesc}`,
    ...(noteSet.length ? [`适用脚注提示：${noteSet.join(' ')}`] : []),
    '局限提醒：物种行按中英文名称线索匹配，未做拉丁学名逐条鉴定，也未排除物种替代/误标（另参见指南表3-1，PDF 第33页）；空白或未匹配行均不排除危害。',
  ];
}

function processBasisLines(rows: MatrixRow[], chapter: string, archiveVerified: boolean): string[] {
  const spec = TABLE34_SPECS[chapter];
  const foodNames = [...new Set(rows.map((r) => r.fields[0].replace(/\s+/g, ' ').trim()))].slice(0, 3);
  const noteKeys = [...new Set(rows.flatMap((r) => {
    const ks: string[] = [];
    for (const m of r.marks) if (m.chapter === chapter) ks.push(...m.notes);
    if (chapter === 'C19') ks.push('4');
    return ks;
  }))];
  const notes = noteKeys.map((n) => FOOTNOTES_ZH['3-4'][n]).filter((v): v is string => !!v).slice(0, 3);

  return [
    `【${seafoodGuideSourceMeta.citationTag}·非约束性参考】出处：${seafood.title}（表3-4 加工过程相关危害，原件 ${seafood.originalName}，SHA-256 ${seafood.sha256.slice(0, 16)}…；${archiveStatusText(archiveVerified)}）。${seafoodGuideSourceMeta.disclaimer}`,
    `匹配依据：表3-4 成品类别「${foodNames.join('；')}」匹配包装方式行（${rows.map((r) => r.fields[1]).slice(0, 2).join(' / ')}，${pdfPageSummary(rows.map((r) => r.pdf))}，行号示例 ${rows.slice(0, 2).map((r) => r.id).join('、')}），对应列 ${chapter} 有标记（${spec?.description ?? ''}）。`,
    `位置说明：挂接到本工序是系统按工序名称语义给出的建议位置（非指南指定 CCP 或步骤位置）；对应指南章节：${sectionCitation(chapter)}。`,
    ...(notes.length ? [`适用脚注提示：${notes.join(' ')}`] : []),
  ];
}

// ---------------------------------------------------------------------------
// Step placement & merging
// ---------------------------------------------------------------------------

function isSpeciesReceivingStep(name: string): boolean {
  if (stepClass(name) === '收货（原料接收）') return true;
  if (/包材|纸箱|外箱|外包装/.test(name) && !/原料|鱼|虾|蟹|水产/.test(name)) return false;
  return /验收|接收|收货|到厂|入厂/.test(name);
}

function groupsRelevantToStepText(
  groups: SeafoodSpeciesGroupMatch[],
  text: string,
  recipeNames: string[],
): SeafoodSpeciesGroupMatch[] {
  const matched = groups.filter((g) => {
    const cfg = SPECIES_ALIASES.find((c) => c.key === g.key);
    if (!cfg) return false;
    return !!textMatchesSpecies(cfg, text) || cfg.zh.some((z) => recipeNames.some((rn) => rn.includes(z) && text.includes(z)));
  });
  return matched.length ? matched : groups;
}

export function applySeafoodGuideScreening<T extends { steps: StepReportIn[] }>(
  report: T,
  product: SeafoodGuideProductInput,
  opts?: { archiveVerifiedOverride?: boolean },
): { report: T; profiles: SeafoodGuideProfile[] } {
  const match = matchSeafoodGuide(product);
  const archiveVerified = opts?.archiveVerifiedOverride ?? isLocalArchiveVerified();
  const baseProfile = {
    id: SEAFOOD_GUIDE_PROFILE_ID,
    title: seafood.title,
    url: seafoodGuideSourceMeta.url,
    level: seafoodGuideSourceMeta.level,
  };

  if (!match.available) {
    return {
      report,
      profiles: [{
        ...baseProfile,
        relevant: false,
        checks: [`未生成水产品指南候选：${match.unavailableReason}（不影响其他初筛候选）。`],
      }],
    };
  }

  if (!match.aquaticContext && !match.speciesGroups.length) {
    return {
      report,
      profiles: [{ ...baseProfile, relevant: false, checks: [] }],
    };
  }

  const ingredientNames = (product.ingredients ?? []).map((i) => i.name);
  const recipeNames = ingredientNames;
  const sortedSteps = [...product.processSteps].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const firstStepId = sortedSteps[0]?.id ?? report.steps[0]?.stepId;
  const receivingStepIds = sortedSteps.filter((s) => isSpeciesReceivingStep(s.name)).map((s) => s.id);
  const speciesStepIds = receivingStepIds.length ? receivingStepIds : firstStepId ? [firstStepId] : [];
  const speciesFallback = receivingStepIds.length === 0;

  // Prebuild per-group species aggregations.
  const speciesAggs = match.speciesGroups.map((g) => ({ group: g, items: buildSpeciesAgg(g) }));

  // Table 3-4 chapter -> contributing rows (for chapters actually marked).
  const t34ByChapter = new Map<string, MatrixRow[]>();
  for (const row of match.processRows) {
    const chapters = [...new Set(row.marks.map((m) => m.chapter))];
    for (const ch of chapters) {
      if (!TABLE34_SPECS[ch]) continue;
      if (!t34ByChapter.has(ch)) t34ByChapter.set(ch, []);
      t34ByChapter.get(ch)!.push(row);
    }
  }

  const matchedSpeciesChecks = speciesAggs.slice(0, 8).map(({ group }) => {
    const hazardCount = buildSpeciesAgg(group).length;
    const samples = [...new Set(group.rows.map((r) => cleanMarketName(r.fields[0])))].slice(0, 3).join('、');
    return `表${group.tableIds.join('/')} 物种匹配「${group.labelZh}」（${group.matchedBy}）：命中 ${group.rows.length} 个物种行（市场名示例 ${samples}，${pdfPageSummary(group.rows.map((r) => r.pdf))}），提取 ${hazardCount} 类标记危害参考。`;
  });
  if (speciesAggs.length > 8) matchedSpeciesChecks.push(`另有 ${speciesAggs.length - 8} 个匹配物种组已在对应验收工序候选中列出。`);

  const profileChecks = [
    `出处与参考性质：${seafood.title}（中文参考译名：${seafoodGuideSourceMeta.titleZh}），原件 ${seafood.originalName}，${archiveStatusText(archiveVerified)}。本指南为 FDA 非约束性参考文件，不是 21 CFR 123 法规正文，不替代 21 CFR 123 强制要求。`,
    ...matchedSpeciesChecks,
    match.processRows.length
      ? `表3-4 加工过程参考：按包装方式（${match.reducedOxygen ? '低氧包装（真空/气调/浸油等）' : '非低氧包装'}${match.packageModeInferred ? '，由缺省推断' : ''}）匹配 ${match.processRows.length} 个成品+包装行（${[...new Set(match.processRows.map((r) => r.fields[0].split(',')[0]))].slice(0, 5).join('、')}），标记危害已按工序语义挂接到相关步骤候选。`
      : '',
    match.aquaticContext && !match.speciesGroups.length
      ? '未匹配到具体物种英文/中文别名，因此未按“水产”泛称硬套表3-2/3-3物种危害；补充具体鱼种/虾种名称或拉丁学名后可细化物种候选（表3-1/3-2/3-3 空白不排除危害）。'
      : '',
    'S/L 与采纳说明：指南不给出企业特定步骤的固有 S×L 分值，本指南来源的新增候选均不预填严重度/可能性/显著性（入库后为“待评价 PENDING”），也不自动判定 CCP/OPRP；点击“加入计划”仅代表企业选择纳入草稿继续评价，不代表判定为显著危害。',
  ].filter(Boolean);

  const nextSteps = report.steps.map((st) => {
    const ps = product.processSteps.find((s) => s.id === st.stepId);
    if (!ps) return st;

    const candidates = st.candidates.map((c) => ({ ...c, basis: [...c.basis], materialIds: [...c.materialIds] }));
    const extraQuestions: string[] = [];
    let guideCountOnStep = 0;
    const stepMaterialIds = (product.ingredients ?? []).map((i) => i.id).filter((id): id is string => typeof id === 'string');

    const mergeItem = (type: string, description: string, basis: string[], materialIds: string[]) => {
      const key = candidateConceptKey(type, description);
      const stepHazards = ps.hazards ?? [];
      const existingFlag = stepHazards.some((h) => h.type === type && hazardConceptKey(h.type, h.description, h.originFacts) === key);
      const prev = candidates.find((c) => (c.key ?? candidateConceptKey(c.type, c.description)) === key);
      if (prev) {
        prev.key = prev.key ?? key;
        for (const b of basis) if (!prev.basis.includes(b)) prev.basis.push(b);
        for (const m of materialIds) if (!prev.materialIds.includes(m)) prev.materialIds.push(m);
        prev.existing = prev.existing || existingFlag;
        guideCountOnStep++;
        return;
      }
      candidates.push({
        type,
        description,
        key,
        basis,
        materialIds,
        existing: existingFlag,
      });
      guideCountOnStep++;
    };

    // A. Species-related hazards -> receiving steps (filtered by named material when specific).
    if (speciesStepIds.includes(ps.id) && speciesAggs.length) {
      const named = receiptForRecipe(ps.name, recipeNames);
      let groupsHere = match.speciesGroups;
      if (named) groupsHere = groupsRelevantToStepText(groupsHere, named, recipeNames);
      else {
        // Only narrow by step name when the step name explicitly names a species
        // (e.g. "虾仁验收"), otherwise keep all matched groups for generic receiving.
        const explicit = speciesAggs.filter(({ group }) => {
          const cfg = SPECIES_ALIASES.find((c) => c.key === group.key);
          return cfg ? !!textMatchesSpecies(cfg, ps.name) : false;
        }).map((x) => x.group);
        if (explicit.length) groupsHere = explicit;
      }
      const groupSet = new Set(groupsHere.map((g) => g.key));

      for (const { group, items } of speciesAggs) {
        if (!groupSet.has(group.key)) continue;
        for (const item of items) {
          mergeItem(item.type, item.name, speciesBasisLines(group, item, speciesFallback, archiveVerified), stepMaterialIds);
          // Specific footnote-driven follow-up questions.
          if (item.chapter === 'C5') {
            extraQuestions.push('表3-2 寄生虫列头注3 / 表3-3 注1：寄生虫危害适用与否取决于预期消费方式（是否生食、半生食或未经足以杀灭寄生虫的处理即食，或作此标示/宣传）；请在预期用途与企业控制策略中明确。');
          }
          if (hasNoteRef(item, '3-2', '4')) {
            extraQuestions.push('表3-2 注4（仅颗粒饲料养殖条件）：匹配物种行提示全程颗粒饲料养殖可能改变寄生虫风险——请核实原料实际养殖方式、饵料与供方证明，不能直接照搬野生鱼或养殖鱼结论。');
          }
          if (hasNoteRef(item, '3-2', '5') || hasNoteRef(item, '3-3', '2')) {
            extraQuestions.push('表3-2 注5 / 表3-3 注2（未去内脏销售条件）：匹配行存在“仅在未去内脏销售时适用”脚注——请确认本批原料/成品是否带内脏，避免扩大或漏判该危害。');
          }
          if (item.tokens.length) {
            extraQuestions.push(`指南原表毒素代码核对（${item.tokens.join('、')}）：请结合指南第6章确认具体毒素种类、地域来源（如热带太平洋西加鱼毒注2）及参考限量/检测方法。`);
          }
        }
      }
      // Table 3-2 note 17 (harvest-area pathogens are not a marked column in Table 3-2).
      if (groupsHere.some((g) => g.tableIds.includes('3-2'))) {
        extraQuestions.push(FOOTNOTES_ZH['3-2']['17']);
      }
      if (speciesFallback) {
        extraQuestions.push('未识别到独立的原料验收/接收工序，水产品指南物种相关候选暂挂在首道工序；请确认实际验收或原料危害控制步骤后再决定是否采纳及放置位置。');
      }
    }

    // B. Process-related hazards from Table 3-4 -> chapter-relevant steps.
    for (const [ch, rows] of t34ByChapter.entries()) {
      const spec = TABLE34_SPECS[ch];
      if (spec.stepRe.test(ps.name)) {
        mergeItem(spec.type, spec.description, processBasisLines(rows, ch, archiveVerified), []);
        if (ch === 'C13' && rows.some((r) => r.fields[0].startsWith('Fermented') || r.fields[1].startsWith('Reduced oxygen'))) {
          extraQuestions.push('表3-4 低氧包装/发酵盐渍行与肉毒毒素（CHP 13）：低氧包装（真空、气调、贴体等）易利于肉毒梭菌产毒，请核实时间温度、盐度/水分活度/酸度及货架期依据；罐头/酸化食品另核 21 CFR 113/114。');
        }
        if (ch === 'C19') {
          extraQuestions.push(FOOTNOTES_ZH['3-4']['4']);
        }
      }
    }

    // Unmatched Table 3-4 chapters: surface as question on first step instead of dropping silently.
    if (ps.id === firstStepId && t34ByChapter.size) {
      const unmatchedList = [...t34ByChapter.keys()].filter((ch) => {
        const spec = TABLE34_SPECS[ch];
        return spec ? !product.processSteps.some((s) => spec.stepRe.test(s.name)) : false;
      });
      if (unmatchedList.length) {
        extraQuestions.push(`表3-4 标记但按当前工序名称未找到明确挂接位置的章节：${unmatchedList.map((ch) => `${ch}（${TABLE34_SPECS[ch]?.description}）`).join('、')}——请结合工艺流图人工判断应由哪道工序承接，不因本系统未自动挂接而排除。`);
      }
    }

    if (ps.id === firstStepId && match.packageModeInferred) {
      extraQuestions.push('表3-4 包装类型暂按“非低氧包装”匹配：未在产品包装方式中识别到真空/气调/贴体等明确描述；若实际采用低氧包装，请补充包装方式后重新核对低氧行及肉毒毒素危害。');
    }
    if (ps.id === firstStepId && match.aquaticContext && !match.speciesGroups.length) {
      extraQuestions.push('产品属水产相关但未匹配到具体物种名称：表3-2/3-3 物种相关危害未自动展开；建议在产品名称或配方原料中写明具体鱼种/虾种（如三文鱼、南美白对虾）或拉丁学名后重新查看候选。');
    }

    if (!guideCountOnStep && !extraQuestions.length) return st;

    const questions = [...new Set([...st.questions, ...extraQuestions])].filter((q) => {
      if (guideCountOnStep > 0 && q.startsWith('未生成候选，不代表无危害。')) return false;
      return true;
    });

    return {
      ...st,
      questions,
      candidates,
    };
  });

  return { report: { ...report, steps: nextSteps }, profiles: [{ ...baseProfile, relevant: true, checks: profileChecks }] };
}
