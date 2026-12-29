import { pathwayVersion } from '@/lib/hazardPathways';
import { seafood } from '@/lib/seafoodGuide';
import { cfrKnowledgeMeta } from '@/modules/screening/cfrHaccpRules';
import { MECHANISM_ENGINE_VERSION } from '@/modules/screening/significanceEngine';
import seafoodMatrixSnapshot from '@/modules/screening/data/seafoodGuideMatrix.json';

/**
 * Current knowledge release manifest bound to engine-generated suggestions.
 * knowledgeVersion follows KB-YYYY.MM.N; ruleVersion follows semantic x.y.z.
 * Component versions are recorded verbatim in basis/inputFacts so upgrades can be audited.
 */
export const V3_KNOWLEDGE_RELEASE = {
  knowledgeVersion: 'KB-2026.12.2',
  ruleVersion: '3.2.0',
  components: {
    cfrHaccpKnowledge: cfrKnowledgeMeta.version,
    seafoodGuideMatrixSnapshot: seafoodMatrixSnapshot.version,
    seafoodGuidePdfSha256: seafood.sha256,
    hazardPathwayVersion: pathwayVersion,
    significanceEngineVersion: MECHANISM_ENGINE_VERSION,
    screeningVersion: 'R2.V4-FIX',
  },
} as const;

export const CURRENT_KNOWLEDGE_VERSION = V3_KNOWLEDGE_RELEASE.knowledgeVersion;
export const CURRENT_RULE_VERSION = V3_KNOWLEDGE_RELEASE.ruleVersion;
