import test from 'node:test';
import assert from 'node:assert/strict';
import { intents, taskInput, isIntent } from '../src/domain/plan/planIntent';
import {
  analysisSuggestionSchema,
  canRecordSuggestionDecision,
  decideSuggestionRequestSchema,
  decisionKinds,
  deriveSuggestionStatus,
  enterpriseDecisionSchema,
  evaluateDraftApplication,
  findForbiddenGovernanceFields,
  forbiddenGovernanceFields,
  getV3EntryContract,
  isKnowledgeStale,
  suggestionStatuses,
  suggestionTypes,
  v3EntryContracts,
  validateDecisionPayload,
  type AnalysisSuggestion,
  type DecisionKind,
  type EnterpriseDecision,
} from '../src/domain/plan/suggestionContracts';

function sampleSuggestion(overrides: Record<string, unknown> = {}) {
  return {
    suggestionId: 'sug-1',
    planId: 'plan-1',
    revisionId: 'rev-draft-1',
    entryMode: 'CREATE' as const,
    scope: { type: 'PROCESS_STEP' as const, id: 'step-sterilize', label: '巴氏杀菌' },
    suggestionType: 'CONTROL_RECOMMENDATION' as const,
    inputFacts: { productCategory: '乳制品', stepName: '巴氏杀菌', temperatureC: 85, holdingSeconds: 15 },
    result: { target: '降低致病菌存活风险', controlPosition: '巴氏杀菌工序', controlMethod: '温度/时间组合控制', monitoring: '连续记录温度' },
    rationale: '原料乳存在致病菌来源可能，巴氏杀菌是主要消除步骤。',
    basis: [{ sourceType: 'KNOWLEDGE_CARD' as const, code: 'CCM-THERMAL', title: '热处理控制机理卡', locator: '乳制品巴氏杀菌适用条件' }],
    assumptions: ['产品预期用途包含直接食用'],
    limitations: ['参数尚未经本厂热穿透/杀菌效果验证，不能直接视为已验证关键限值'],
    missingFacts: ['设备冷点位置', '温度探头校准记录'],
    knowledgeVersion: 'KB-2026.12.1',
    ruleVersion: 'RULE-3.0.0',
    generatedAt: '2026-12-29T08:00:00.000Z',
    ...overrides,
  };
}

function sampleDecision(overrides: Record<string, unknown> = {}): EnterpriseDecision {
  return enterpriseDecisionSchema.parse({
    decisionId: 'dec-1',
    suggestionId: 'sug-1',
    decision: 'ACCEPTED',
    reason: '',
    evidenceReferences: [],
    operatorId: 'user-1',
    operatedAt: '2026-12-29T08:05:00.000Z',
    ...overrides,
  });
}

test('V3-S0-01: 三个入口内部代码与路径保持兼容，中文名称统一为新建/审核/修订', () => {
  assert.deepEqual(Object.keys(intents), ['CREATE', 'REVIEW', 'UPDATE']);
  assert.equal(intents.CREATE.label, '新建计划');
  assert.equal(intents.REVIEW.label, '审核计划');
  assert.equal(intents.UPDATE.label, '修订计划');
  assert.equal(intents.CREATE.path, '/plans/new');
  assert.equal(intents.REVIEW.path, '/plans/review');
  assert.equal(intents.UPDATE.path, '/plans/update');
  for (const mode of ['CREATE', 'REVIEW', 'UPDATE'] as const) {
    assert.equal(isIntent(mode), true);
    assert.equal(v3EntryContracts[mode].label, intents[mode].label);
    assert.equal(v3EntryContracts[mode].path, intents[mode].path);
    assert.equal(v3EntryContracts[mode].noInternalApprovalWorkflow, true);
    assert.ok(v3EntryContracts[mode].sharedSuggestionTypes.every((t) => (suggestionTypes as readonly string[]).includes(t)));
  }
});

test('V3-S0-02: 任务模式与基线校验保持向后兼容，非法入口不生成契约', () => {
  assert.deepEqual(taskInput('CREATE', undefined), { mode: 'CREATE', base: null });
  assert.deepEqual(taskInput('UPDATE', 'plan-base'), { mode: 'UPDATE', base: 'plan-base' });
  assert.equal(taskInput('UPDATE', ''), null);
  assert.equal(taskInput('REVIEW', 'plan-base'), null);
  assert.equal(taskInput('APPROVE', undefined), null);
  assert.equal(getV3EntryContract('APPROVE'), null);
  assert.equal(getV3EntryContract(null), null);
});

test('V3-S0-03: 有效系统建议通过 schema，完整记录依据、假设、限制与知识版本', () => {
  const parsed = analysisSuggestionSchema.safeParse(sampleSuggestion());
  assert.equal(parsed.success, true);
});

test('V3-S0-04: 系统建议必须至少给出一条依据和一条限制，禁止无边界建议', () => {
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ basis: [] })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ limitations: [] })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ rationale: '' })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ knowledgeVersion: '' })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ ruleVersion: '   ' })).success, false);
});

test('V3-S0-05: 系统建议 schema 拒绝未声明字段及企业复核/批准字段', () => {
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ reviewerId: 'u-rev' })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ approvalStatus: 'APPROVED' })).success, false);
  assert.equal(analysisSuggestionSchema.safeParse(sampleSuggestion({ unknownField: 1 })).success, false);
  assert.equal(analysisSuggestionSchema.parse(sampleSuggestion()).suggestionId, 'sug-1');
});

test('V3-S0-06: findForbiddenGovernanceFields 检出全部企业管理类字段', () => {
  const probe = Object.fromEntries(forbiddenGovernanceFields.map((key) => [key, 'x']));
  assert.deepEqual(findForbiddenGovernanceFields(probe).sort(), [...forbiddenGovernanceFields].sort());
  assert.deepEqual(findForbiddenGovernanceFields({ operatorId: 'u1', reason: '用户判断' }), []);
  assert.deepEqual(findForbiddenGovernanceFields(null), []);
});

test('V3-S0-07: 采纳可不填理由，但允许附理由；PENDING 不可作为提交的决策动作', () => {
  const r1 = validateDecisionPayload({ decision: 'ACCEPTED' });
  assert.equal(r1.ok, true);
  if (r1.ok) {
    assert.equal(r1.data.reason, '');
    assert.deepEqual(r1.data.evidenceReferences, []);
  }
  assert.equal(validateDecisionPayload({ decision: 'ACCEPTED', reason: '已有本厂验证记录' }).ok, true);
  assert.equal((decisionKinds as readonly string[]).includes('PENDING'), false);
  assert.equal((suggestionStatuses as readonly string[]).includes('PENDING'), true);
  assert.equal(validateDecisionPayload({ decision: 'PENDING' }).ok, false);
  assert.equal(validateDecisionPayload({ decision: 'APPROVED' }).ok, false);
});

test('V3-S0-08: 不采纳、修改后采纳、暂缓、需补充信息必须填写具体理由', () => {
  const cases: DecisionKind[] = ['REJECTED', 'ACCEPTED_WITH_MODIFICATION', 'DEFERRED', 'NEEDS_MORE_INFORMATION'];
  for (const decision of cases) {
    for (const reason of ['', '   ', 'x']) {
      const input: Record<string, unknown> = { decision, reason };
      if (decision === 'ACCEPTED_WITH_MODIFICATION') input.modifiedContent = { controlMethod: '增加在线金属检测' };
      const result = validateDecisionPayload(input);
      assert.equal(result.ok, false, `${decision} with reason "${reason}" should fail`);
      if (!result.ok) assert.equal(result.code, 'REASON_REQUIRED');
    }
  }
});

test('V3-S0-09: 修改后采纳必须提供修改内容，其他决定禁止夹带修改内容', () => {
  const noMod = validateDecisionPayload({ decision: 'ACCEPTED_WITH_MODIFICATION', reason: '调整温度范围' });
  assert.equal(noMod.ok, false);
  if (!noMod.ok) assert.equal(noMod.code, 'MODIFIED_CONTENT_REQUIRED');

  const emptyMod = validateDecisionPayload({ decision: 'ACCEPTED_WITH_MODIFICATION', reason: '调整温度范围', modifiedContent: {} });
  assert.equal(emptyMod.ok, false);

  const strayMod = validateDecisionPayload({ decision: 'REJECTED', reason: '已有供应商控制', modifiedContent: { x: 1 } });
  assert.equal(strayMod.ok, false);
  if (!strayMod.ok) assert.equal(strayMod.code, 'MODIFIED_CONTENT_REQUIRED');

  const validMod = validateDecisionPayload({
    decision: 'ACCEPTED_WITH_MODIFICATION',
    reason: '结合本厂连续记录能力调整监控频次',
    modifiedContent: { frequency: '每 30 分钟记录一次' },
  });
  assert.equal(validMod.ok, true);
});

test('V3-S0-10: 决策接口拒绝 reviewerId / approverId / approvalStatus 等内部复核批准字段', () => {
  const probes = [
    { reviewerId: 'u1' },
    { reviewerName: '张三' },
    { approverId: 'u2' },
    { approvedBy: 'u2' },
    { approvedAt: '2026-12-29' },
    { reviewStatus: 'PASSED' },
    { approvalStatus: 'APPROVED' },
    { approvalWorkflow: 'wf-1' },
    { approvalDeadline: '2027-01-01' },
  ];
  for (const extra of probes) {
    const result = validateDecisionPayload({ decision: 'ACCEPTED', ...extra });
    assert.equal(result.ok, false, JSON.stringify(extra));
    if (!result.ok) assert.equal(result.code, 'FORBIDDEN_GOVERNANCE_FIELD');
  }
});

test('V3-S0-11: API 请求不允许客户端伪造 decisionId / operatorId / operatedAt', () => {
  const validRequest = decideSuggestionRequestSchema.safeParse({ decision: 'ACCEPTED', expectedLatestDecisionId: null });
  assert.equal(validRequest.success, true);
  assert.equal(decideSuggestionRequestSchema.safeParse({ decision: 'ACCEPTED', operatorId: 'other-user' }).success, false);
  assert.equal(decideSuggestionRequestSchema.safeParse({ decision: 'ACCEPTED', operatedAt: '2020-01-01T00:00:00.000Z' }).success, false);
  assert.equal(decideSuggestionRequestSchema.safeParse({ decision: 'ACCEPTED', decisionId: 'fake-id' }).success, false);
  assert.equal(decideSuggestionRequestSchema.safeParse({ decision: 'REJECTED', reason: '客户规格另有约定' }).success, true);
});

test('V3-S0-12: 存储层 EnterpriseDecision schema 同样拒绝复核/批准字段，强制 operatorId 与操作时间', () => {
  const stored = sampleDecision({ decision: 'REJECTED', reason: '供应商已控制且有批次证明' });
  assert.equal(stored.operatorId, 'user-1');
  assert.equal(enterpriseDecisionSchema.safeParse({ ...stored, reviewerId: 'u9' }).success, false);
  assert.equal(enterpriseDecisionSchema.safeParse({ ...stored, operatorId: '' }).success, false);
});

test('V3-S0-13: 只有 DRAFT 修订允许记录新的建议决策，冻结和非草稿版本只读', () => {
  assert.equal(canRecordSuggestionDecision('DRAFT'), true);
  for (const status of ['IN_REVIEW', 'FROZEN', 'APPROVED', 'SUPERSEDED', 'WITHDRAWN', '', undefined]) {
    assert.equal(canRecordSuggestionDecision(status), false, String(status));
  }
});

test('V3-S0-14: 建议状态由最新决策派生，无决策即 PENDING', () => {
  assert.equal(deriveSuggestionStatus(null), 'PENDING');
  assert.equal(deriveSuggestionStatus(undefined), 'PENDING');
  assert.equal(deriveSuggestionStatus(sampleDecision({ decision: 'REJECTED', reason: '已有控制' })), 'REJECTED');
  assert.equal(deriveSuggestionStatus(sampleDecision({ decision: 'DEFERRED', reason: '等待检测报告' })), 'DEFERRED');
});

test('V3-S0-15: 只有采纳或修改后采纳影响草稿内容，且不覆盖或修改原建议对象', () => {
  const original = sampleSuggestion().result;
  const snapshot = JSON.stringify(original);

  assert.equal(evaluateDraftApplication(original, null).appliesToDraft, false);

  for (const [decision, reason] of [
    ['REJECTED', '供应商已控制'],
    ['DEFERRED', '等待验证报告'],
    ['NEEDS_MORE_INFORMATION', '缺少冷点位置'],
  ] as const) {
    const d = sampleDecision({ decisionId: `dec-${decision}`, decision, reason });
    const applied = evaluateDraftApplication(original, d);
    assert.equal(applied.appliesToDraft, false);
    assert.equal(JSON.stringify(original), snapshot);
  }

  const accepted = evaluateDraftApplication(original, sampleDecision());
  assert.equal(accepted.appliesToDraft, true);
  if (accepted.appliesToDraft) {
    assert.deepEqual(accepted.content, original);
    assert.equal(accepted.source, 'ORIGINAL_SUGGESTION');
  }

  const modifiedContent = { controlMethod: '杀菌温度 ≥ 85℃，保持 15 秒并连续记录', limitBasis: '待本厂验证确认' };
  const modified = evaluateDraftApplication(
    original,
    sampleDecision({ decisionId: 'dec-mod', decision: 'ACCEPTED_WITH_MODIFICATION', reason: '匹配本厂设备能力', modifiedContent }),
  );
  assert.equal(modified.appliesToDraft, true);
  if (modified.appliesToDraft) {
    assert.deepEqual(modified.content, modifiedContent);
    assert.equal(modified.source, 'USER_MODIFIED');
  }
  assert.deepEqual(modified.originalResult, original);
  assert.equal(JSON.stringify(original), snapshot);
});

test('V3-S0-16: 决策历史只追加不删除，重新决定后最新记录生效且历史记录仍保留', () => {
  const history: EnterpriseDecision[] = [];
  history.push(sampleDecision({ decisionId: 'd1', decision: 'REJECTED', reason: '初判不需单独控制', operatedAt: '2026-12-29T08:01:00.000Z' }));
  history.push(sampleDecision({ decisionId: 'd2', decision: 'DEFERRED', reason: '补充检测报告后再判断', operatedAt: '2026-12-29T08:10:00.000Z' }));
  history.push(sampleDecision({ decisionId: 'd3', decision: 'ACCEPTED', operatedAt: '2026-12-29T08:20:00.000Z' }));

  assert.equal(history.length, 3);
  assert.equal(history[0].decision, 'REJECTED');
  assert.equal(history[0].reason, '初判不需单独控制');
  const latest = history[history.length - 1];
  assert.equal(deriveSuggestionStatus(latest), 'ACCEPTED');
});

test('V3-S0-17: 知识库版本变化只标记建议过期，不改写历史建议对象', () => {
  const s = analysisSuggestionSchema.parse(sampleSuggestion());
  assert.equal(isKnowledgeStale(s, 'KB-2026.12.1'), false);
  assert.equal(isKnowledgeStale(s, 'KB-2027.01.1'), true);
  assert.equal(s.knowledgeVersion, 'KB-2026.12.1');
});

test('V3-S0-18: 输入事实与建议结果类型完整可序列化，字段名与类型契约匹配', () => {
  const parsed: AnalysisSuggestion = analysisSuggestionSchema.parse(
    sampleSuggestion({ suggestionType: 'HAZARD_CANDIDATE', supersedesSuggestionId: null }),
  );
  assert.equal(parsed.suggestionType, 'HAZARD_CANDIDATE');
  assert.equal(parsed.entryMode, 'CREATE');
  assert.doesNotThrow(() => JSON.stringify(parsed));
});
