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
} as const;

export type ContentNature = keyof typeof CONTENT_NATURE_LABELS;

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
  q?: string | null;
  offset?: number;
  limit?: number;
}

export interface KnowledgeSearchResult {
  items: KnowledgeListItem[];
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
};

function tokenGroupsOf(tokens: string[]): string[][] {
  return tokens.map((t) => [t, ...(SYNONYM_MAP[t] ?? [])]);
}

function itemHaystack(item: KnowledgeItem): string {
  return [
    item.citation,
    item.part ?? '',
    item.title,
    item.subtitle,
    item.authority,
    item.summary,
    item.locator ?? '',
    item.regimeLabel,
    item.keywords.join(' '),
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

export function searchKnowledgeCatalog(items: KnowledgeItem[], query: KnowledgeQuery): KnowledgeSearchResult {
  const rawQ = (query.q ?? '').trim().toLowerCase();
  const tokens = parseKnowledgeTokens(rawQ);
  const effectiveCategory: KnowledgeCategory | 'ALL' = KNOWLEDGE_CATEGORIES.includes(query.category as KnowledgeCategory)
    ? (query.category as KnowledgeCategory)
    : 'ALL';
  const effectiveRegime: KnowledgeRegime | 'ALL' = KNOWLEDGE_REGIMES.includes(query.regime as KnowledgeRegime)
    ? (query.regime as KnowledgeRegime)
    : 'ALL';
  const partFilter = (query.part ?? '').trim();

  const groups = tokenGroupsOf(tokens);
  // Base filter applies query + regime + part (so category tabs show counts consistent with current search).
  const baseFiltered: { item: KnowledgeItem; score: number }[] = [];
  for (const item of items) {
    if (effectiveRegime !== 'ALL' && !item.regimes.includes(effectiveRegime)) continue;
    if (partFilter && item.part !== partFilter) continue;
    const haystack = itemHaystack(item);
    const matches = groups.every((g) => g.some((alt) => haystack.includes(alt)));
    if (!matches) continue;
    baseFiltered.push({ item, score: scoreItem(item, haystack, groups, rawQ) });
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
    if (b.score !== a.score) return b.score - a.score;
    return a.item.id.localeCompare(b.item.id);
  });

  const rawOffset = Number.isFinite(query.offset) ? Number(query.offset) : 0;
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(rawOffset)));
  const rawLimit = Number.isFinite(query.limit) ? Number(query.limit) : 20;
  const limit = Math.max(1, Math.min(50, Math.floor(rawLimit)));
  const page = categoryFiltered.slice(offset, offset + limit);

  return {
    items: page.map(({ item }) => toListItem(item)),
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
