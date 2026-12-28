# `src/lib/` 保留说明

第一阶段目录归位（PR 1.4）后，业务、领域与基础设施代码已迁入：

- `src/domain/`：无外部框架/IO 依赖的纯函数与领域模型（`ccp/`、`hazard/`、`plan/`、`screening/`、`sop/`、`import/`、`imports/`）。
- `src/modules/`：带数据库、Next 运行时、文件解析或本地模型编排的领域服务（`auth/`、`plans/`、`imports/`、`professional/`、`embedding/`、`screening/`、`reanalysis/`，导出器在 PR 1.5 迁入 `export/`）。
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

## 3. Study 遗留链路（13 个，留待第 2B 阶段处置）

`studyComparison`、`studyFacts`、`studyFiles`、`studyFragments`、`studyGraph`、`studyGraphModel`、`studyGraphV3`、`studyParsers`、`studyRoute`、`studyRow`、`studySemantic`、`studySetup`、`enterpriseParse`。

这些文件仍被现有 Study API 路由及测试使用（`studyGraph` 由 `/api/studies/[studyId]/revisions/[revisionId]/graph` 引用），在 2B 统一决定下线或迁移，不在 1.4 删除。
