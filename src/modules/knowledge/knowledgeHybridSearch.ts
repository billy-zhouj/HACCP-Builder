import type { KnowledgeItem, KnowledgeQuery, KnowledgeSemanticSearch } from '@/domain/knowledge/knowledgeCatalog';
import { embedStepPhrases, isLocalSemanticModelAvailable } from '@/modules/embedding/stepEmbeddingEngine';
import { foodMaterialVariants } from './foodMaterialTaxonomy';
import { embedKnowledgeQuery, knowledgeEmbeddingProfile } from './knowledgeSemanticEmbedding';

// Pilot: reviewed practice cards and selected general method/guidance cards.
// Off-scope or unreviewed matrix rows are not indexed wholesale.
const GENERAL_IDS = new Set([
  'ctrl-basis-SUPPLIER', 'ctrl-basis-RECEIVE',
  'pchf-ch3-24-3.4.1.1', 'pchf-ch3-43-3.5',
]);
const FRESH_TEA_REFERENCE_IDS = new Set([
  'ctrl-basis-RECEIVE', 'ctrl-basis-SUPPLIER', 'pchf-ch3-24-3.4.1.1', 'kc-a6-05', 'kc-a6-06',
]);
const FRESH_TEA = foodMaterialVariants.find(item => item.id === 'tea.fresh-leaf')!;
const RAW_PEANUT = foodMaterialVariants.find(item => item.id === 'peanut.raw-kernel')!;
const REVIEWED_SEARCH_CONTEXT: Record<string, string> = {
  'ctrl-basis-RECEIVE': '鲜茶叶等进厂原料，收货验收方法；批次验收、拒收和记录。仅通用方法，不是鲜茶叶专项指引。',
  'ctrl-basis-SUPPLIER': '鲜茶叶等外购原料，供应商准入和供货资料。仅通用方法。',
  'pchf-ch3-24-3.4.1.1': '农作物（例如鲜茶叶）的农药残留：FDA 草案的一般危害识别背景，不提供该物料的限量或验收要求。',
};
const MIN_SCORE = 0.52;
const MAX_SEMANTIC_HITS = 6;

type Options = {
  isAvailable?: typeof isLocalSemanticModelAvailable;
  embed?: typeof embedStepPhrases;
};
function textFor(item: KnowledgeItem): string {
  return [item.title, REVIEWED_SEARCH_CONTEXT[item.id], item.subtitle, item.keywords.join('、'), item.summary].filter(Boolean).join('。').normalize('NFKC');
}
function mentionsVariant(text: string, aliases: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return aliases.some(alias => lower.includes(alias.toLowerCase()));
}
export function mentionsFreshTea(text: string): boolean {
  const normalized = text.normalize('NFKC');
  return mentionsVariant(normalized, FRESH_TEA.aliases)
    || /(?:摘|采(?!购))(?:(?![，。！？]|干茶|速溶|即饮).){0,10}(?:茶叶|茶树叶[子]?)/u.test(normalized);
}

export function isLocatorQuery(text: string): boolean {
  const q = text.normalize('NFKC').trim();
  return /§|\bCFR\s+(?:Part\s+)?\d|\bPart\s+\d|\b(?:GB(?:\/T)?|ISO|CXC)\s*\d|^\d+(?:\.\d+[a-z]?)+(?:\s*\([\da-z]+\))*$|\b(?:Table|表)\s*\d+[a-z]?\b/i.test(q);
}

export function createKnowledgeSemanticSearch(options: Options = {}) {
  const isAvailable = options.isAvailable ?? isLocalSemanticModelAvailable;
  const embed = options.embed ?? embedStepPhrases;
  let index: Promise<{ id: string; vector: Float32Array }[]> | undefined;
  const pending = new Map<string, ReturnType<typeof embedKnowledgeQuery>>();

  function getIndex(items: readonly KnowledgeItem[]) {
    if (!index) {
      const rows = items.filter(item => item.meta.kind === 'PRACTICE_RELATION' || GENERAL_IDS.has(item.id))
        .map(item => ({ id: item.id, text: textFor(item) }));
      for (const [id, text] of Object.entries(REVIEWED_SEARCH_CONTEXT)) {
        if (rows.some(row => row.id === id)) rows.push({ id, text });
      }
      index = embed(rows.map(row => row.text)).then(vectors => rows.map(row => {
        const vector = vectors.get(row.text);
        if (!vector || vector.length !== knowledgeEmbeddingProfile.dimensions || !vector.every(Number.isFinite)
          || Math.abs(vector.reduce((sum, x) => sum + x * x, 0) - 1) > 0.01) {
          throw new Error('Invalid knowledge index vector');
        }
        return { id: row.id, vector: new Float32Array(vector) };
      })).catch(error => { index = undefined; throw error; });
    }
    return index;
  }

  // The instance belongs to one immutable catalog snapshot (one per server process).
  return async (items: readonly KnowledgeItem[], query: KnowledgeQuery): Promise<KnowledgeSemanticSearch> => {
    const text = (query.q ?? '').normalize('NFKC').trim();
    if (!text || text.length > 512 || isLocatorQuery(text)) return { status: 'not-requested' };
    try {
      if (!isAvailable()) return { status: 'fallback' };
      const rows = await getIndex(items);
      let request = pending.get(text);
      if (!request) {
        if (pending.size >= 4) return { status: 'fallback' };
        request = embedKnowledgeQuery(text, { isAvailable, embed }).finally(() => pending.delete(text));
        pending.set(text, request);
      }
      const encoded = await request;
      if (encoded.status !== 'ready') return { status: 'fallback' };
      const freshTea = mentionsFreshTea(text);
      const rawPeanut = mentionsVariant(text, RAW_PEANUT.aliases);
      const scores = new Map<string, number>();
      for (const row of rows) {
        // No direct fresh-leaf entry exists. Only general references are eligible;
        // this explicit mention is a retrieval constraint, not a facility fact.
        if (freshTea && !FRESH_TEA_REFERENCE_IDS.has(row.id)) continue;
        if (row.id === 'kc-r01' && !rawPeanut) continue;
        let score = 0;
        for (let i = 0; i < row.vector.length; i++) score += row.vector[i] * encoded.vector[i];
        if (score >= MIN_SCORE) scores.set(row.id, score);
      }
      return { status: 'hybrid', scores, maxHits: MAX_SEMANTIC_HITS, scoreWindow: freshTea ? 0.11 : 0.075 };
    } catch {
      return { status: 'fallback' };
    }
  };
}

export const retrieveKnowledgeSemantics = createKnowledgeSemanticSearch();
