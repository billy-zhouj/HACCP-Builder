import type { Intent } from '@/domain/plan/planIntent';
import type { AnalysisSuggestionInput, SuggestionType } from '@/domain/plan/suggestionContracts';
import type { SuggestedAssessment } from '@/modules/screening/significanceEngine';
import type { PlanScreeningReport } from '@/modules/screening/screeningService';

export type EngineCandidate = {
  key: string;
  type: string;
  description: string;
  basis: string[];
  materialIds: string[];
  existing: boolean;
  assessment?: SuggestedAssessment;
};

export type EngineStepReport = {
  stepId: string;
  questions: string[];
  candidates: EngineCandidate[];
};

export type EngineProduct = {
  id: string;
  name?: string;
  foodCategory: string | null;
  foodSubcategory: string | null;
  intendedUse?: string | null;
  intendedConsumer?: string | null;
  shelfLifeAndStorage?: string | null;
  packagingType?: string | null;
  qualityContext?: unknown;
  ingredients: Array<{
    id: string;
    name: string;
    isAllergen?: boolean | null;
    allergenType?: string | null;
  }>;
  processSteps: Array<{
    id: string;
    name: string;
    order?: number;
    description?: string | null;
    hazards: Array<{
      id: string;
      type: string;
      description: string;
      originFacts?: unknown;
      severity?: string;
      likelihood?: string;
      significance?: string;
      controlMethod?: string | null;
    }>;
  }>;
};

/**
 * An engine-produced suggestion before persistence assigns fresh suggestionId /
 * generatedAt / planId / revisionId / supersedesSuggestionId.
 * logicalKey is carried in inputFacts.logicalKey for immutable supersede linking.
 */
export type EngineSuggestionDraft = Omit<
  AnalysisSuggestionInput,
  'suggestionId' | 'generatedAt' | 'planId' | 'revisionId' | 'supersedesSuggestionId'
> & {
  suggestionType: SuggestionType;
  assumptions: string[];
  missingFacts: string[];
};

export type EngineAnalysisInput = {
  report: PlanScreeningReport;
  product: EngineProduct;
  entryMode: Intent;
  knowledgeVersion: string;
  ruleVersion: string;
  maxControlCodesPerHazard?: number;
};

export function extractConceptCode(candidateKey: string): string {
  const idx = candidateKey.indexOf('|');
  return idx >= 0 ? candidateKey.slice(idx + 1) : candidateKey;
}

export function logicalKeyOf(inputFacts: unknown): string | null {
  if (!inputFacts || typeof inputFacts !== 'object' || Array.isArray(inputFacts)) return null;
  const lk = (inputFacts as Record<string, unknown>).logicalKey;
  return typeof lk === 'string' && lk.trim() ? lk : null;
}
