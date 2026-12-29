import { getV3EntryContract } from '@/domain/plan/suggestionContracts';
import type { SuggestionType } from '@/domain/plan/suggestionContracts';
import type { EngineAnalysisInput, EngineSuggestionDraft } from './types';
import { buildHazardCandidateDraft } from './hazardCandidateEngine';
import { wrapAssessmentAsSuggestion } from './significanceEngine';
import { buildControlSuggestionsForCandidate } from './controlSuggestionEngine';

/**
 * Unified entry for the Stage 2 shared engines (hazard candidate + significance
 * wrapper + control recommendation bridge). Only suggestion types allowed by
 * the frozen Stage 0 entry contract for entryMode are returned.
 */
export function runProfessionalAnalysis(input: EngineAnalysisInput): EngineSuggestionDraft[] {
  const { report, product, entryMode, knowledgeVersion, ruleVersion } = input;
  const contract = getV3EntryContract(entryMode);
  const allowed = new Set<SuggestionType>(contract ? contract.sharedSuggestionTypes : []);
  const pushIfAllowed = (target: EngineSuggestionDraft[], draft: EngineSuggestionDraft) => {
    if (allowed.has(draft.suggestionType)) target.push(draft);
  };

  const out: EngineSuggestionDraft[] = [];
  for (const stepReport of report.steps) {
    const stepModel = product.processSteps.find((s) => s.id === stepReport.stepId);
    if (!stepModel) continue;
    for (const candidate of stepReport.candidates) {
      pushIfAllowed(
        out,
        buildHazardCandidateDraft({
          candidate,
          stepReport,
          product,
          entryMode,
          knowledgeVersion,
          ruleVersion,
        }),
      );

      // SIGNIFICANCE_ASSESSMENT is only emitted where screening already carries
      // an assessment, so non-binding guideline reference candidates keep S/L
      // un-prefilled by default (per product boundary rule).
      if (candidate.assessment) {
        pushIfAllowed(
          out,
          wrapAssessmentAsSuggestion({
            assessment: candidate.assessment,
            candidate,
            product,
            stepId: stepReport.stepId,
            stepName: stepModel.name,
            entryMode,
            knowledgeVersion,
            ruleVersion,
            sourceMode: 'CANDIDATE_ASSESSMENT',
          }),
        );
      }

      const controlDrafts = buildControlSuggestionsForCandidate({
        candidate,
        product,
        step: stepModel,
        stepName: stepModel.name,
        entryMode,
        knowledgeVersion,
        ruleVersion,
        maxCodesPerHazard: input.maxControlCodesPerHazard,
      });
      for (const d of controlDrafts) pushIfAllowed(out, d);
    }
  }
  return out;
}
