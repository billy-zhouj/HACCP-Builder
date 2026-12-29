import { isKnowledgeStale } from './suggestionContracts';

/**
 * V3.0 Stage 2 knowledge-version format governance (Stage 0 §6 deferred format check).
 * Pure module: safe to import from client components and unit tests (no fs/db access).
 */
export const KNOWLEDGE_VERSION_PATTERN = /^KB-\d{4}\.(0[1-9]|1[0-2])\.[1-9]\d*$/;
export const RULE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export type KnowledgeVersionFormatIssue = {
  field: 'knowledgeVersion' | 'ruleVersion';
  value: string;
  expected: string;
};

export function isKnowledgeVersionFormat(value: unknown): value is string {
  return typeof value === 'string' && KNOWLEDGE_VERSION_PATTERN.test(value.trim());
}

export function isRuleVersionFormat(value: unknown): value is string {
  return typeof value === 'string' && RULE_VERSION_PATTERN.test(value.trim());
}

export function validateKnowledgeVersionFormat(input: {
  knowledgeVersion: unknown;
  ruleVersion: unknown;
}): { ok: true; issues: [] } | { ok: false; issues: KnowledgeVersionFormatIssue[] } {
  const issues: KnowledgeVersionFormatIssue[] = [];
  if (!isKnowledgeVersionFormat(input.knowledgeVersion)) {
    issues.push({
      field: 'knowledgeVersion',
      value: String(input.knowledgeVersion ?? ''),
      expected: 'KB-YYYY.MM.N（MM 为 01-12，N 为正整数，如 KB-2026.12.2）',
    });
  }
  if (!isRuleVersionFormat(input.ruleVersion)) {
    issues.push({
      field: 'ruleVersion',
      value: String(input.ruleVersion ?? ''),
      expected: '语义化版本 x.y.z（如 3.2.0）',
    });
  }
  return issues.length ? { ok: false, issues } : { ok: true, issues: [] };
}

export { isKnowledgeStale };

/** Deep guard used by engine outputs so nested JSON never carries governance fields. */
export function findForbiddenFieldsDeep(
  value: unknown,
  forbidden: readonly string[],
  maxDepth = 12,
): string[] {
  const found = new Set<string>();
  const visit = (v: unknown, depth: number) => {
    if (depth > maxDepth || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1);
      return;
    }
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (forbidden.includes(k)) found.add(k);
      visit(val, depth + 1);
    }
  };
  visit(value, 0);
  return [...found];
}
