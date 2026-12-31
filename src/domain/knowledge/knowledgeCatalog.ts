// Pure domain model and search helpers for the standalone Knowledge & Reference Center.
// No fs, database, or network access here so unit tests stay fast and environment-independent.

export type KnowledgeCategory =
  | 'REGULATION_TEXT'
  | 'STANDARD_METHOD'
  | 'PRP_REVIEW'
  | 'GUIDE_HAZARD'
  | 'CONTROL_BASIS';

export type KnowledgeRegime = 'FDA' | 'FSIS' | 'CN_GB' | 'CODEX_ISO' | 'INTERNAL';

export const knowledgeCategoryLabels: Record<KnowledgeCategory, string> = {
  REGULATION_TEXT: '法规原文全文',
  STANDARD_METHOD: '国标与国际方法依据',
  PRP_REVIEW: '前提方案 PRP 审核要点',
  GUIDE_HAZARD: '指南危害参考（非约束性）',
  CONTROL_BASIS: '控制措施与依据卡',
};

export const knowledgeRegimeLabels: Record<KnowledgeRegime, string> = {
  FDA: '美国 FDA',
  FSIS: '美国 USDA FSIS',
  CN_GB: '中国 GB 国家标准',
  CODEX_ISO: '国际 Codex / ISO / FSSC',
  INTERNAL: '方法与控制工具卡',
};

export const CONTENT_NATURE_LABELS = {
  OFFICIAL_ECFR_TEXT: '法规原文 · eCFR 官方时点快照',
  CLAUSE_LOCATOR_METHOD: '标准条款定位与方法规则 · 不含标准原文全文',
  AUDIT_PROMPT_CARD: '内部审核提示卡 · 非标准原文翻译',
  NON_BINDING_GUIDE: '非约束性参考指南 · 非法规正文',
  CONTROL_BASIS_CARD: '控制机理与依据方法卡 · 复核提示定位',
  PRACTICE_RELATION: '专业关系 · 核查指引，非法规原文',
} as const;

export type ContentNature = keyof typeof CONTENT_NATURE_LABELS;

/** A reference chain, not a facility assessment or a record of control execution. */
export type PracticeChain = {
  subject: { kind: 'MATERIAL_VARIANT'; id: string; label: string } | { kind: 'CONDITIONAL_PRODUCT'; label: string };
  process: { id: string; label: string; precondition: string };
  hazard: { id: string; label: string; basisIds: string[] };
  scope: { kind: 'FDA_REFERENCE' | 'PROJECT_METHOD'; exclusions: string[] };
  links: { id: string; control: string; evidence: string; basisIds: string[] }[];
};

export interface KnowledgeItem {
  id: string;
  category: KnowledgeCategory;
  regimes: KnowledgeRegime[];
  regimeLabel: string;
  /** Regulation part number for REGULATION_TEXT items (e.g. '117', '123'). */
  part?: string;
  citation: string;
  title: string;
  subtitle: string;
  authority: string;
  /** Applicability scope and boundary note (who/product/market it applies to). */
  scopeNote: string;
  contentNature: ContentNature;
  natureLabel: string;
  /** True only for official regulation full-text entries; false for cards/guides/prompts. */
  isRegulationText: boolean;
  summary: string;
  locator?: string;
  sourceUrl?: string;
  sourceLabel?: string;
  version?: string;
  sha256?: string;
  snapshotDates?: string[];
  hasFullText: boolean;
  paragraphsCount?: number;
  /** Search keywords (also returned so cards can show tags). */
  keywords: string[];
  /** Full official English paragraphs — server-side only, stripped from list responses. */
  paragraphs?: string[];
  meta: Record<string, unknown>;
}

export type KnowledgeListItem = Omit<KnowledgeItem, 'paragraphs'>;

export interface KnowledgeQuery {
  category?: string | null;
  regime?: string | null;
  part?: string | null;
  /** Comma-separated meta.kind values (e.g. 'SEAFOOD_MATRIX_ROW' or 'GUIDE_OVERVIEW'). */
  kind?: string | null;
  q?: string | null;
  offset?: number;
  limit?: number;
}

export type KnowledgeSemanticSearch =
  | { status: 'not-requested' | 'fallback' }
  | { status: 'hybrid'; scores: ReadonlyMap<string, number>; maxHits: number; scoreWindow: number };

export interface KnowledgeSearchResult {
  items: KnowledgeListItem[];
  /** Only present when the caller requests hybrid search. IDs are limited to this page. */
  retrieval?: { mode: KnowledgeSemanticSearch['status']; semanticOnlyIds: string[] };
  total: number;
  offset: number;
  limit: number;
  hasNext: boolean;
  byCategory: Record<KnowledgeCategory, number>;
  effectiveCategory: KnowledgeCategory | 'ALL';
  effectiveRegime: KnowledgeRegime | 'ALL';
  tokens: string[];
}

export const KNOWLEDGE_CATEGORIES: KnowledgeCategory[] = [
  'REGULATION_TEXT',
  'STANDARD_METHOD',
  'PRP_REVIEW',
  'GUIDE_HAZARD',
  'CONTROL_BASIS',
];

export const KNOWLEDGE_REGIMES: KnowledgeRegime[] = [
  'FDA',
  'FSIS',
  'CN_GB',
  'CODEX_ISO',
  'INTERNAL',
];

export function parseKnowledgeTokens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .slice(0, 160)
    .toLowerCase()
    .split(/[\s,，、;；|]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);
}

// Small bilingual synonym groups for common seafood/food terms so Chinese queries match
// English market/scientific names in guide matrices. Semantics: OR within a group, AND across groups.
const SYNONYM_MAP: Record<string, string[]> = {
  三文鱼: ['salmon'],
  鲑鱼: ['salmon'],
  鳟鱼: ['trout'],
  金枪鱼: ['tuna'],
  吞拿鱼: ['tuna'],
  鳕鱼: ['cod'],
  虾: ['shrimp'],
  对虾: ['shrimp'],
  蟹: ['crab'],
  牡蛎: ['oyster'],
  生蚝: ['oyster'],
  扇贝: ['scallop'],
  蛤蜊: ['clam'],
  罗非鱼: ['tilapia'],
  鲶鱼: ['catfish'],
  鳗鱼: ['eel'],
  海藻: ['seaweed'],
  海带: ['kelp'],
  // Food-group & hazard cross-language groups for Appendix 1 / FSIS structured matrices (non-binding guides).
  生乳: ['raw milk'],
  生牛乳: ['raw milk'],
  牛奶: ['milk'],
  牛乳: ['milk'],
  奶酪: ['cheese'],
  干酪: ['cheese'],
  酸奶: ['yogurt'],
  黄油: ['butter'],
  奶油: ['cream'],
  奶粉: ['milk powder'],
  鸡蛋: ['egg'],
  蛋制品: ['egg'],
  烘焙: ['bakery'],
  面包: ['bread'],
  面粉: ['flour'],
  谷物: ['grains'],
  大米: ['rice'],
  豆类: ['pulses'],
  淀粉: ['starches'],
  坚果: ['nuts'],
  花生: ['peanuts'],
  芝麻: ['sesame'],
  大豆: ['soybean'],
  水果: ['fruits'],
  蔬菜: ['vegetables'],
  菠菜: ['spinach'],
  番茄: ['tomato'],
  苹果: ['apple'],
  巧克力: ['chocolate'],
  糖果: ['candy'],
  蜂蜜: ['honey'],
  饮料: ['beverage'],
  咖啡: ['coffee'],
  茶: ['tea'],
  果汁: ['juice'],
  香辛料: ['spices'],
  香草: ['herbs'],
  调味品: ['condiments'],
  油脂: ['oils'],
  汤: ['soups'],
  酱汁: ['sauces'],
  零食: ['snack'],
  甜味剂: ['sweeteners'],
  即食: ['ready-to-eat'],
  致病菌: ['pathogens', 'pathogenic'],
  沙门氏菌: ['salmonella'],
  李斯特菌: ['listeria'],
  单增李斯特菌: ['listeria'],
  大肠杆菌: ['e. coli'],
  肉毒梭菌: ['clostridium botulinum'],
  蜡样芽孢杆菌: ['bacillus cereus'],
  产气荚膜梭菌: ['perfringens'],
  弯曲菌: ['campylobacter'],
  布鲁氏菌: ['brucella'],
  金黄色葡萄球菌: ['s. aureus'],
  黄曲霉毒素: ['aflatoxin'],
  霉菌毒素: ['mycotoxins'],
  农药残留: ['pesticides'],
  兽药残留: ['drug residues'],
  重金属: ['heavy metals'],
  旋毛虫: ['trichinella'],
  弓形虫: ['toxoplasma'],
  过敏原: ['allergens', 'allergen'],
};

function tokenGroupsOf(tokens: string[]): string[][] {
  return tokens.map((t) => [t, ...(SYNONYM_MAP[t] ?? [])]);
}

function itemHaystack(item: KnowledgeItem): string {
  const fullText = item.meta?.fullTextSearch === true && item.paragraphs ? item.paragraphs.join(' ') : '';
  const metaSearchText = typeof item.meta?.searchText === 'string' ? item.meta.searchText : '';
  return [
    metaSearchText,
    item.citation,
    item.part ?? '',
    item.title,
    item.subtitle,
    item.authority,
    item.summary,
    item.locator ?? '',
    item.regimeLabel,
    item.keywords.join(' '),
    fullText,
  ]
    .join(' ')
    .toLowerCase();
}

function scoreItem(item: KnowledgeItem, haystack: string, groups: string[][], rawQuery: string): number {
  let score = 0;
  const titleLower = `${item.citation} ${item.title}`.toLowerCase();
  for (const group of groups) {
    const t = group.find((g) => haystack.includes(g));
    if (!t) continue;
    const cleanToken = t.replace(/^§/, '');
    if (
      item.citation.toLowerCase() === t ||
      item.citation.toLowerCase() === `§${cleanToken}` ||
      (item.part && (item.title.startsWith(`§${cleanToken} `) || item.title === cleanToken))
    ) {
      score += 120;
    } else if (titleLower.includes(t)) {
      score += 25;
    } else {
      score += 8;
    }
  }
  if (rawQuery && haystack.includes(rawQuery)) score += 40;
  return score;
}

function toListItem(item: KnowledgeItem): KnowledgeListItem {
  const { paragraphs: _paragraphs, ...rest } = item;
  void _paragraphs;
  return rest;
}

function compareNumStrings(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number(x) || 0);
  const pb = b.split('.').map((x) => Number(x) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return a.localeCompare(b);
}

export function compareRegulationNums(a: string, b: string): number {
  return compareNumStrings(a, b);
}

export function sectionNumOf(item: Pick<KnowledgeItem, 'citation'>): string {
  const m = item.citation.match(/^§(\d+\.\d+)/);
  return m ? m[1] : '';
}

/** Natural default ordering: regulations by numeric section number, everything else numeric-aware by id. */
export function compareCatalogDefault(a: KnowledgeItem, b: KnowledgeItem): number {
  if (a.meta?.kind === 'FDA_PCHF_SECTION' && b.meta?.kind === 'FDA_PCHF_SECTION') {
    const uo = Number(a.meta.unitOrder ?? 0) - Number(b.meta.unitOrder ?? 0);
    if (uo !== 0) return uo;
    const so = Number(a.meta.sectionOrder ?? 0) - Number(b.meta.sectionOrder ?? 0);
    if (so !== 0) return so;
  }
  if (a.meta?.kind === 'FDA_SEAFOOD_GUIDE_SECTION' && b.meta?.kind === 'FDA_SEAFOOD_GUIDE_SECTION') {
    const uo = Number(a.meta.unitOrder ?? 0) - Number(b.meta.unitOrder ?? 0);
    if (uo !== 0) return uo;
  }
  if (a.meta?.kind === 'FSIS_GUIDE_SECTION' && b.meta?.kind === 'FSIS_GUIDE_SECTION') {
    const uo = Number(a.meta.unitOrder ?? 0) - Number(b.meta.unitOrder ?? 0);
    if (uo !== 0) return uo;
  }
  const na = sectionNumOf(a);
  const nb = sectionNumOf(b);
  if (na && nb) {
    const partA = Number(a.part || 0);
    const partB = Number(b.part || 0);
    if (partA !== partB) return partA - partB;
    const d = compareNumStrings(na, nb);
    if (d !== 0) return d;
  }
  // Structured hazard matrix rows/groups follow document order via meta.matrixOrder.
  if (typeof a.meta?.matrixOrder === 'number' && typeof b.meta?.matrixOrder === 'number'
    && a.meta.kind === b.meta.kind) {
    const d = (a.meta.matrixOrder as number) - (b.meta.matrixOrder as number);
    if (d !== 0) return d;
  }
  return a.id.localeCompare(b.id, 'zh-CN', { numeric: true });
}

export interface SectionTreeLeaf {
  id: string;
  num: string;
  citation: string;
  headingZh: string;
  headingEn: string;
}

export interface SectionTreeGroup {
  groupLabel: string;
  items: SectionTreeLeaf[];
}

export interface RegulationTreeNode {
  part: string;
  titleZh: string;
  shortLabel: string;
  authority: string;
  groups: SectionTreeGroup[];
  totalCount: number;
}

export interface PchfSectionNavItem {
  id: string;
  secNum: string;
  headingEn: string;
  pdfPageStart: number;
  pdfPageEnd: number;
}

export interface PchfUnitSummary {
  code: string;
  key: string;
  order: number;
  num: number | null;
  titleEn: string;
  titleZh: string;
  shortLabelZh: string;
  url: string;
  frNoticeUrl: string | null;
  sha256: string;
  bytes: number;
  pageCount: number;
  isDraft: boolean;
  statusLabel: string;
  methodNoteZh: string;
  cfrAnchors: string[];
  sectionCount: number;
  sections: PchfSectionNavItem[];
}

export interface PchfGuideTreePayload {
  version: string;
  snapshotDate: string;
  docketNumber: string;
  landingUrl: string;
  overallDraftNotice: string;
  units: PchfUnitSummary[];
  comingSoon: { num: number; titleEn: string; titleZh: string }[];
  totalSections: number;
  totalPdfPages: number;
}

/* -------- FDA Seafood Guide (2022-06) full-text navigation payload -------- */

export interface SeafoodSectionNavItem {
  id: string;
  secNum: string;
  headingEn: string;
  headingZh: string;
  pdfPageStart: number;
  pdfPageEnd: number;
}

export interface SeafoodUnitSummary {
  unitId: string;
  code: string;
  order: number;
  kind: string;
  num: number | null;
  titleEn: string;
  titleZh: string;
  shortLabelZh: string;
  firstPage: number;
  lastPage: number;
  pageCount: number;
  paragraphCount: number;
  methodNoteZh: string;
  keywordsZh: string[];
  cfrAnchors: string[];
  itemId: string;
  citation: string;
  sections: SeafoodSectionNavItem[];
}

export interface SeafoodGuideTreePayload {
  version: string;
  snapshotDate: string;
  sourceTitle: string;
  originalPdfName: string;
  pdfFile: string;
  pdfSha256: string;
  textSha256: string;
  pageCount: number;
  guideUrl: string;
  copyrightPolicy: string;
  noticeZh: string;
  units: SeafoodUnitSummary[];
  totalSections: number;
  totalPdfPages: number;
  totalParagraphs: number;
}

/* -------- USDA FSIS Meat and Poultry Hazards and Controls Guide (2018-03) full-text navigation -------- */

export interface FsisGuideSectionNavItem {
  id: string;
  secNum: string;
  headingEn: string;
  headingZh: string;
  pdfPageStart: number;
  pdfPageEnd: number;
}

export interface FsisGuideUnitSummary {
  unitId: string;
  code: string;
  order: number;
  kind: string;
  num: number | null;
  titleEn: string;
  titleZh: string;
  shortLabelZh: string;
  firstPage: number;
  lastPage: number;
  pageCount: number;
  paragraphCount: number;
  methodNoteZh: string;
  keywordsZh: string[];
  cfrAnchors: string[];
  itemId: string;
  citation: string;
  sections: FsisGuideSectionNavItem[];
}

export interface FsisGuideTreePayload {
  version: string;
  snapshotDate: string;
  sourceTitle: string;
  originalPdfName: string;
  pdfFile: string;
  pdfSha256: string;
  textSha256: string;
  indexSha256: string;
  pageCount: number;
  guideUrl: string;
  copyrightPolicy: string;
  noticeZh: string;
  units: FsisGuideUnitSummary[];
  totalSections: number;
  totalPdfPages: number;
  totalParagraphs: number;
}

/* -------- Structured hazard matrix payloads (non-binding guide snapshots) -------- */

export interface App1MatrixRowData {
  id: string;
  group: string;
  pdfPage: number;
  categoryEn: string;
  number: string;
  subcategoryEn: string;
  storageEn: string;
  commentsEn: string;
  marks: Record<string, string>;
}

export interface App1MatrixGroupData {
  code: string;
  order: number;
  groupNo: number;
  letter: string;
  hazardKind: 'biological' | 'chemical';
  hazardKindZh: string;
  mode: 'matrix' | 'narrative';
  tableLabel: string;
  tableTitleEn: string;
  foodGroupEn: string;
  foodGroupZh: string;
  titleFootnoteRefs: string[];
  pdfFirst: number;
  pdfLast: number;
  columns: string[];
  columnZh: Record<string, string>;
  footnotes: Record<string, string>;
  narrativeEn: string[];
  relatedTableCodes: string[];
  rowIds: string[];
  rowCount: number;
  markCount: number;
}

export interface App1MatrixPayload {
  version: string;
  sourceTitle: string;
  sourceUrl: string;
  sourcePdfSha256: string;
  sourcePdfBytes: number;
  sourcePdfPages: number;
  snapshotDate: string;
  frNoticeUrl: string;
  note: string;
  hazardZhDictionary: Record<string, string>;
  groupCount: number;
  rowCount: number;
  markCount: number;
  footnoteCount: number;
  groups: App1MatrixGroupData[];
  rows: App1MatrixRowData[];
}

export interface FsisMatrixGroupData {
  id: string;
  section: string;
  sectionZh: string;
  sectionEn: string;
  sectionOrder: number;
  pdfFirst: number;
  pdfLast: number;
  stepEn: string;
  stepZh: string;
  scopeEntries: { pdfPage: number; labelEn: string | null; categoriesEn: string[] }[];
  questionsEn: string[];
  notes: { pdfPage: number; textEn: string }[];
}

export interface FsisMatrixRowData {
  id: string;
  group: string;
  section: string;
  pdfPage: number;
  hazardType: string;
  hazardTypeZh: string;
  hazardEn: string;
  hazardCoreEn: string;
  controlsBulletsEn: string[];
  hasControlsText: boolean;
  sharedRow: boolean;
  noCommonHazard: boolean;
  controlsSharedSpan: boolean;
}

export interface FsisMatrixPayload {
  version: string;
  sourceTitle: string;
  sourceUrl: string;
  sourcePdfSha256: string;
  sourceIndexSha256: string;
  originNote: string;
  note: string;
  generalQuestionsEn: string[];
  productCategoriesEn: string[];
  groupCount: number;
  rowCount: number;
  questionCount: number;
  groups: FsisMatrixGroupData[];
  rows: FsisMatrixRowData[];
}

/** PCHF topic shortcuts for process / facility / physical / chemical hazard identification. */
export interface HazardTopicLink {
  label: string;
  unitKey: string;
  sectionId: string;
  hint: string;
}

export const PROCESS_HAZARD_TOPIC_LINKS: HazardTopicLink[] = [
  { label: 'PCHF §3.3.4 过程相关生物性危害', unitKey: 'ch3', sectionId: 'pchf-ch3-7-3.3.4', hint: '加热后存活、时间/温度失控、冷却不足、配方控制不足、减氧包装、杀菌后配料、包装完整性等路径' },
  { label: 'PCHF §3.3.5 设施相关生物性危害', unitKey: 'ch3', sectionId: 'pchf-ch3-15-3.3.5', hint: '设施环境污染来源、暂时性与常驻性环境病原体、湿式/干式车间环境与李斯特菌等' },
  { label: 'PCHF 附录 1 · A1.7 过程与设施相关危害', unitKey: 'app1', sectionId: 'pchf-app1-27-a1.7', hint: '附录 1 对过程相关与设施相关生物/化学/物理危害的总体定位' },
  { label: 'PCHF §3.4.2.3 加热产生的工艺污染物', unitKey: 'ch3', sectionId: 'pchf-ch3-40-3.4.2.3', hint: '加热/加工过程中产生的化学性工艺污染物（3.4.2.3）；配料/过程其他化学危害背景（3.4.2）可在全文阅读器中继续查看' },
  { label: 'PCHF §3.5 物理性危害', unitKey: 'ch3', sectionId: 'pchf-ch3-43-3.5', hint: '玻璃、金属等常见物理性危害与来源讨论' },
];

/** Build left-sidebar regulation tree grouped by Subpart and sorted numerically by section number. */
export function buildRegulationSectionTree(
  items: Pick<KnowledgeItem, 'id' | 'part' | 'citation' | 'title' | 'subtitle' | 'meta' | 'locator'>[],
  partsMeta: { part: string; titleZh: string }[],
): RegulationTreeNode[] {
  const shortLabels: Record<string, string> = {
    '117': '人类食品 PCHF / cGMP',
    '120': '果汁 HACCP',
    '123': '水产品 HACCP',
    '416': '肉禽卫生 SSOP',
    '417': '肉禽 HACCP',
  };
  const order = ['117', '120', '123', '416', '417'];
  const nodes: RegulationTreeNode[] = [];
  for (const part of order) {
    const secs = items
      .filter((i) => i.part === part)
      .sort((a, b) => compareNumStrings(sectionNumOf(a), sectionNumOf(b)));
    const groupMap = new Map<string, SectionTreeLeaf[]>();
    for (const s of secs) {
      const num = sectionNumOf(s);
      const groupLabel =
        (typeof s.meta?.subpart === 'string' && s.meta.subpart
          ? (s.locator?.match(/（([\s\S]+)）$/)?.[1] || `Subpart ${s.meta.subpart}`)
          : s.part === '416'
            ? Number(num) < 416.11
              ? '卫生基本要求（§§416.1–416.6）'
              : '卫生标准操作程序 SSOP（§§416.11–416.17）'
            : '正文条款');
      const headingZh = s.title.replace(/^§\d+\.\d+[a-z]?\s*/, '').trim();
      const leaf: SectionTreeLeaf = {
        id: s.id,
        num,
        citation: s.citation,
        headingZh,
        headingEn: s.subtitle,
      };
      const arr = groupMap.get(groupLabel) ?? [];
      arr.push(leaf);
      groupMap.set(groupLabel, arr);
    }
    const meta = partsMeta.find((p) => p.part === part);
    nodes.push({
      part,
      titleZh: meta?.titleZh ?? `Part ${part}`,
      shortLabel: shortLabels[part] ?? '',
      authority: part === '117' || part === '120' || part === '123' ? 'FDA' : 'FSIS',
      groups: [...groupMap.entries()].map(([groupLabel, gItems]) => ({ groupLabel, items: gItems })),
      totalCount: secs.length,
    });
  }
  return nodes;
}

/** Short applicability label shown inline on list cards (full scopeNote is only shown on expand/reader). */
export function shortScopeLabel(item: Pick<KnowledgeItem, 'part' | 'citation' | 'title' | 'regimes' | 'contentNature' | 'scopeNote'>): string {
  if (item.citation.startsWith('PCHF ') && item.citation.includes('·')) return 'FDA 草案指南（非约束全文）';
  if (item.citation.startsWith('FDA 水产品指南 2022 · ')) return 'FDA 水产品指南（非约束）';
  if (item.citation.startsWith('FSIS 肉禽指南 2018 · ')) return 'FSIS 肉禽指南（非约束）';
  if (item.part === '117') return '人类食品（FDA，豁免情形须核对）';
  if (item.part === '120') return '果汁加工（FDA）';
  if (item.part === '123') return '水产品加工（FDA）';
  if (item.part === '416' || item.part === '417') return 'FSIS 官方肉禽企业';
  if (item.regimes.includes('CN_GB')) return '中国食品生产（GB 标准）';
  if (item.contentNature === 'NON_BINDING_GUIDE') return '非约束性指南参考';
  if (item.regimes.includes('CODEX_ISO')) return '国际方法参考（非强制条文原文）';
  return '控制方法复核提示';
}

export function searchKnowledgeCatalog(
  items: KnowledgeItem[], query: KnowledgeQuery, semantic?: KnowledgeSemanticSearch,
): KnowledgeSearchResult {
  const rawQ = (query.q ?? '').trim().toLowerCase();
  const tokens = parseKnowledgeTokens(rawQ);
  const sectionQuery = /^(?:(21|9)\s*cfr\s*)?§?\s*(\d+\.\d+[a-z]?)(?:\s*\([\da-z]+\))*$/i.exec(rawQ.normalize('NFKC'));
  const effectiveCategory: KnowledgeCategory | 'ALL' = KNOWLEDGE_CATEGORIES.includes(query.category as KnowledgeCategory)
    ? (query.category as KnowledgeCategory)
    : 'ALL';
  const effectiveRegime: KnowledgeRegime | 'ALL' = KNOWLEDGE_REGIMES.includes(query.regime as KnowledgeRegime)
    ? (query.regime as KnowledgeRegime)
    : 'ALL';
  const partFilter = (query.part ?? '').trim();
  const kinds = (query.kind ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  const groups = tokenGroupsOf(tokens);
  // Base filter applies query + regime + part + kind (so category tabs show counts consistent with current search).
  const baseFiltered: { item: KnowledgeItem; score: number; semanticOnly?: boolean }[] = [];
  const semanticOnly: typeof baseFiltered = [];
  for (const item of items) {
    if (effectiveRegime !== 'ALL' && !item.regimes.includes(effectiveRegime)) continue;
    if (partFilter && item.part !== partFilter) continue;
    if (kinds.length > 0 && !kinds.includes(String(item.meta?.kind ?? ''))) continue;
    const haystack = itemHaystack(item);
    const exactSection = sectionQuery && item.isRegulationText
      && item.citation.toLowerCase() === `§${sectionQuery[2]}`
      && (!sectionQuery[1] || item.regimes.includes(sectionQuery[1] === '21' ? 'FDA' : 'FSIS'));
    if (sectionQuery?.[1] && !item.regimes.includes(sectionQuery[1] === '21' ? 'FDA' : 'FSIS')) continue;
    if (exactSection || groups.every((g) => g.some((alt) => haystack.includes(alt)))) {
      baseFiltered.push({ item, score: exactSection ? 10_000 : scoreItem(item, haystack, groups, rawQ) });
    } else if (!sectionQuery && semantic?.status === 'hybrid') {
      const score = semantic.scores.get(item.id);
      if (score !== undefined && Number.isFinite(score)) semanticOnly.push({ item, score, semanticOnly: true });
    }
  }
  if (semantic?.status === 'hybrid') {
    semanticOnly.sort((a, b) => b.score - a.score || compareCatalogDefault(a.item, b.item));
    // Keep only near-leading semantic references after hard filters; never relax the floor.
    const floor = (semanticOnly[0]?.score ?? 0) - semantic.scoreWindow;
    baseFiltered.push(...semanticOnly.filter(hit => hit.score >= floor).slice(0, semantic.maxHits));
  }

  const byCategory: Record<KnowledgeCategory, number> = {
    REGULATION_TEXT: 0,
    STANDARD_METHOD: 0,
    PRP_REVIEW: 0,
    GUIDE_HAZARD: 0,
    CONTROL_BASIS: 0,
  };
  for (const { item } of baseFiltered) byCategory[item.category] += 1;

  const categoryFiltered = baseFiltered.filter(
    ({ item }) => effectiveCategory === 'ALL' || item.category === effectiveCategory,
  );
  categoryFiltered.sort((a, b) => {
    // Preserve lexical ordering; semantic-only references extend, not displace it.
    if (!!a.semanticOnly !== !!b.semanticOnly) return a.semanticOnly ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return compareCatalogDefault(a.item, b.item);
  });

  const rawOffset = Number.isFinite(query.offset) ? Number(query.offset) : 0;
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(rawOffset)));
  const rawLimit = Number.isFinite(query.limit) ? Number(query.limit) : 20;
  const limit = Math.max(1, Math.min(50, Math.floor(rawLimit)));
  const page = categoryFiltered.slice(offset, offset + limit);

  return {
    items: page.map(({ item }) => toListItem(item)),
    ...(semantic ? { retrieval: { mode: semantic.status, semanticOnlyIds: page.filter(hit => hit.semanticOnly).map(hit => hit.item.id) } } : {}),
    total: categoryFiltered.length,
    offset,
    limit,
    hasNext: offset + limit < categoryFiltered.length,
    byCategory,
    effectiveCategory,
    effectiveRegime,
    tokens,
  };
}
