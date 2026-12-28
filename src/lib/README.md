# `src/lib/` 保留说明

第一阶段目录归位（PR 1.4）后，业务、领域与基础设施代码已迁入：

- `src/domain/`：无外部框架/IO 依赖的纯函数与领域模型（`ccp/`、`hazard/`、`plan/`、`screening/`、`sop/`、`import/`、`imports/`）。
- `src/modules/`：带数据库、Next 运行时、文件解析或本地模型编排的领域服务与导出器（`auth/`、`plans/`、`imports/`、`professional/`、`embedding/`、`screening/`、`reanalysis/`、`export/`）。
- `src/infra/`：数据库连接、认证会话与 API 包装（`db.ts`、`auth.ts`、`session.ts`、`apiHandler.ts`、`stripe.ts`）。
- `src/shared/`：与领域无关的通用工具（`safeJsonParse.ts`、`authRedirect.ts`、`seo.ts`）。

本目录只保留以下三类文件，**不要再把新代码放进 `src/lib/`**：

## 1. 受批准快照哈希锁定的知识文件（27 个，严禁移动或改字节）

`benchmark/m0/knowledgeApproval.ts` 的 `M0B-KNOW-20261221-01` 批次把 26 个文件按 **`src/lib/<name>.ts` 路径字符串 + 文件内容 SHA-256（CRLF 归一为 LF）** 计算进 `knowledgeSnapshot().hash`；`m0b.ts` 同时被 `ruleCards.ts` 的 `logicHash` 按 `src/lib/m0b.ts` 路径读取哈希：

`prpAtoms`、`prpDictionary`、`prpPriority`、`prpReview`、`prpMentions`、`isoPathways`、`controlTerms`、`controlMechanisms`、`controlMatrix`、`controlBasis`、`controlDecisions`、`controlReferral`、`controlReview`、`hazardCoverage`、`hazardKnowledge`、`hazardPathways`、`hazardTerms`、`guideHazards`、`guideReview`、`seafoodGuide`、`fdaMaterials`、`foodMaterials`、`materialExtensions`、`materialGuides`、`materialProcess`、`m0bSources`、`m0b`。

这 27 个文件也**不能改写其内部 `./` import 路径字符串**（否则同样改变文件哈希）。移动它们或修改内容会使 `npm run m0:public` 失败；如确需迁移，必须由项目负责人正式重批基线并同步更新 `baseline-96f1736.json` 与 `knowledgeApproval.ts`（AI 不得私改批准哈希）。

其中 `m0bSources.ts` 的 `archive` 常量指向运行期受控原文目录 `benchmark/m0/sources`（数据目录，非代码 import），其校验只读原文字节，不形成 `src/` 对 `benchmark/` 的代码依赖。

## 2. 被锁定文件直接引用的 `planImport.ts`

受哈希锁定的 `prpMentions.ts` 引用了 `./planImport`，因此 `src/lib/planImport.ts` 保留原路径以满足 `prpMentions.ts` 字节不变。后续若项目负责人重批知识基线，可将其一并迁入 `src/modules/imports/`。

## 3. Study 链路处置（已在第 2B 阶段按 B0 分支完成下线）

第 2B 阶段（0.7 核查确认全部 30 个 `HaccpStudy` 均为 `name='e2e'`、`@example.test` 测试残留并经负责人确认）已执行 B0：

- **已删除**：`/api/studies/**`、`/api/organizations/[orgId]/studies` 路由，`studyFacts.ts`、`studyFiles.ts` 及对应 Study 数据库测试；`HaccpStudy` 等 8 张 Study 表与 `SemanticEvent` 表已离线归档后 drop。`ImportBatch.studyRevisionId` 标量列与值在观察期内保留，仅解除外键。
- **保留并精简**：`studySetup.ts` 仅保留生产线/产品/产品组主数据 CRUD（组织级主数据路由仍在使用）；`studyComparison.ts`、`studyGraph.ts`、`studySemantic.ts` 保留纯回放/比较/语义函数；`snapshotDigest.ts` 承载纯哈希计算。
- **原样不动**：`studyParsers.ts`、`enterpriseParse.ts`、`studyRow.ts`、`studyFragments.ts`、`studyGraphModel.ts`、`studyGraphV3.ts`、`studyRoute.ts`（Plan 导入与专业事实模块仍在复用）。
