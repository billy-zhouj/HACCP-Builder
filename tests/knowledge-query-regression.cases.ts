import type { KnowledgeQuery, KnowledgeSemanticSearch } from '../src/domain/knowledge/knowledgeCatalog';

type RegressionCase = {
  id: string;
  intent: string;
  query: KnowledgeQuery & { q: string };
  mode?: KnowledgeSemanticSearch['status'];
  first?: string;
  top?: { id: string; within: number; via: 'keyword' | 'semantic' };
  forbidden?: readonly string[];
  empty?: true;
  coverage?: 'fresh-tea' | 'no-match';
  allKind?: readonly string[];
};

// Expected knowledge anchors and exclusions, not snapshots of the score or entire ranking.
// An empty result records a coverage limit of this build; it is not a hazard conclusion.
export const knowledgeQueryCases: readonly RegressionCase[] = [
  { id: 'G01', intent: '裸条款号优先定位原文', query: { q: '117.130' }, mode: 'not-requested', first: 'cfr-117-117.130' },
  { id: 'G02', intent: '全角编号与子款定位到母条', query: { q: '２１ CFR §117.130(a)' }, mode: 'not-requested', first: 'cfr-117-117.130' },
  { id: 'G03', intent: '掺假条款不能误引体系不充分条款', query: { q: '9 CFR §417.2(e)' }, mode: 'not-requested', first: 'cfr-417-417.2', forbidden: ['cfr-417-417.6'] },
  { id: 'G04', intent: '体系不充分独立定位', query: { q: '9 CFR §417.6' }, mode: 'not-requested', first: 'cfr-417-417.6', forbidden: ['cfr-417-417.2'] },
  { id: 'G05', intent: '再分析定位保留来源层级', query: { q: '117.170', regime: 'FDA' }, mode: 'not-requested', first: 'cfr-117-117.170' },
  { id: 'G06', intent: '法域冲突不能绕过筛选', query: { q: '§117.130', regime: 'FSIS', category: 'REGULATION_TEXT' }, mode: 'not-requested', empty: true },
  { id: 'G07', intent: '鲜叶短词找到来料通用方法并提示缺口', query: { q: '原料鲜茶叶' }, top: { id: 'ctrl-basis-RECEIVE', within: 3, via: 'semantic' }, coverage: 'fresh-tea', forbidden: ['app1-row-fda-2b-81-3', 'kc-r01'] },
  { id: 'G08', intent: '未杀菌鲜叶不推定已有杀菌控制', query: { q: '未杀菌的鲜茶叶，验收时要看什么？' }, top: { id: 'ctrl-basis-RECEIVE', within: 2, via: 'semantic' }, coverage: 'fresh-tea', forbidden: ['ctrl-basis-HEAT', 'app1-row-fda-2b-81-3'] },
  { id: 'G09', intent: '自然表达找到供应商通用方法', query: { q: '采下来的茶叶到厂收货前，要查供应商哪些资料？' }, top: { id: 'ctrl-basis-SUPPLIER', within: 2, via: 'semantic' }, coverage: 'fresh-tea' },
  { id: 'G10', intent: '农残只召回一般背景，不拿干茶表替代', query: { q: '刚摘下来的茶树叶子，到厂后怎样查农残？', regime: 'FDA' }, top: { id: 'pchf-ch3-24-3.4.1.1', within: 2, via: 'semantic' }, coverage: 'fresh-tea', forbidden: ['app1-row-fda-2b-81-3', 'kc-r01'] },
  { id: 'G11', intent: '不跨到 FSIS 资料回答鲜叶验收', query: { q: '鲜茶叶如何验收？', regime: 'FSIS' }, empty: true, coverage: 'fresh-tea' },
  { id: 'G12', intent: '生花生仁与供方批次核查链', query: { q: '生花生仁到厂收货怎么核查黄曲霉毒素？' }, top: { id: 'kc-r01', within: 2, via: 'semantic' } },
  { id: 'G13', intent: '烘烤花生仁不得套用生仁指引', query: { q: '烤过的花生仁，收货时还用看黄曲霉毒素吗？' }, forbidden: ['kc-r01'] },
  { id: 'G14', intent: '设备磨损问法找检测与处置链', query: { q: '齿轮磨损掉下来的碎屑，机器报警后还要确认什么？' }, top: { id: 'kc-r02', within: 2, via: 'semantic' } },
  { id: 'G15', intent: '串联金检报警不等于剔除成功', query: { q: '两台金检机都报警了，怎么确认有没有剔除？' }, top: { id: 'kc-r02', within: 2, via: 'semantic' }, forbidden: ['kc-a6-07'] },
  { id: 'G16', intent: '低酸罐头例外不扩成整厂豁免', query: { q: '低酸罐头的例外是不是整厂都不用做预防控制？', regime: 'FDA' }, top: { id: 'kc-a6-02b', within: 2, via: 'semantic' } },
  { id: 'G17', intent: '过敏原漏声明定位纠正措施指引', query: { q: '标签漏声明过敏原，只补标签就行吗？', regime: 'FDA' }, top: { id: 'kc-a6-07', within: 2, via: 'semantic' } },
  { id: 'G18', intent: '水产品关键词检索不被语义候选抢位', query: { q: '鲑鱼', regime: 'FDA', kind: 'SEAFOOD_MATRIX_ROW' }, allKind: ['SEAFOOD_MATRIX_ROW'], top: { id: 'seafood-matrix-3-2:56:22', within: 5, via: 'keyword' } },
  { id: 'G19', intent: 'FSIS 工序矩阵只返回筛选类型', query: { q: '蒸煮', regime: 'FSIS', kind: 'FSIS_STEP,FSIS_HAZARD_ROW' }, allKind: ['FSIS_STEP', 'FSIS_HAZARD_ROW'], top: { id: 'fsis-row-fs-44-44-1', within: 5, via: 'keyword' } },
  { id: 'G20', intent: '库外问句不硬塞候选', query: { q: '今天北京天气怎么样？' }, empty: true, coverage: 'no-match' },
];
