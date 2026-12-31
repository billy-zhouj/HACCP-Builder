import { ARCHETYPE_DIM, ARCHETYPE_MODEL, ARCHETYPE_POOLING } from '@/domain/hazard/semanticArchetypes';
import { embedStepPhrases, isLocalSemanticModelAvailable } from '@/modules/embedding/stepEmbeddingEngine';

export const knowledgeEmbeddingProfile = Object.freeze({
  model: ARCHETYPE_MODEL, dimensions: ARCHETYPE_DIM, pooling: ARCHETYPE_POOLING,
  dtype: 'q8', normalized: true, runtime: 'local-only',
} as const);

const MAX_QUERY_LENGTH = 512;
export type KnowledgeQueryEmbedding =
  | { status: 'ready'; vector: Float32Array; profile: typeof knowledgeEmbeddingProfile }
  | { status: 'skipped'; reason: 'empty' | 'too-long' }
  | { status: 'unavailable'; reason: 'model-missing' | 'inference-failed' | 'invalid-vector' };

type EmbeddingDeps = {
  isAvailable?: typeof isLocalSemanticModelAvailable;
  embed?: typeof embedStepPhrases;
};

/** Whole-question embedding only: no step guards, ranking, or applicability decisions. */
export async function embedKnowledgeQuery(raw: string, deps: EmbeddingDeps = {}): Promise<KnowledgeQueryEmbedding> {
  const text = raw.normalize('NFKC').trim();
  if (!text) return { status: 'skipped', reason: 'empty' };
  if (text.length > MAX_QUERY_LENGTH) return { status: 'skipped', reason: 'too-long' };
  try {
    if (!(deps.isAvailable ?? isLocalSemanticModelAvailable)()) {
      return { status: 'unavailable', reason: 'model-missing' };
    }
    const vector = (await (deps.embed ?? embedStepPhrases)([text])).get(text);
    if (!vector || vector.length !== ARCHETYPE_DIM || !vector.every(Number.isFinite)) {
      return { status: 'unavailable', reason: 'invalid-vector' };
    }
    const squaredNorm = vector.reduce((sum, value) => sum + value * value, 0);
    if (Math.abs(squaredNorm - 1) > 0.01) return { status: 'unavailable', reason: 'invalid-vector' };
    // Do not allow knowledge consumers to mutate the shared process-step cache.
    return { status: 'ready', vector: new Float32Array(vector), profile: knowledgeEmbeddingProfile };
  } catch {
    return { status: 'unavailable', reason: 'inference-failed' };
  }
}
