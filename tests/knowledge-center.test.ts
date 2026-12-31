import test from 'node:test';
import { knowledgeQueryCases } from './knowledge-query-regression.cases';
import { classifyFoodMaterial, foodMaterialFamilies, foodMaterialVariants } from '../src/modules/knowledge/foodMaterialTaxonomy';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getApp1HazardMatrix,
  getFsisHazardMatrix,
  getKnowledgeCatalog,
  getKnowledgeItemDetail,
  getPchfGuideTree,
  getSeafoodGuideTree,
  getFsisGuideTree,
  getRegulationSectionTree,
  queryKnowledgeCenter,
} from '../src/modules/knowledge/knowledgeCatalog';
import {
  searchKnowledgeCatalog,
  knowledgeCategoryLabels,
  compareRegulationNums,
  shortScopeLabel,
  PROCESS_HAZARD_TOPIC_LINKS,
  type KnowledgeItem,
} from '../src/domain/knowledge/knowledgeCatalog';
import { findForbiddenFieldsDeep } from '../src/domain/plan/knowledgeVersion';
import { forbiddenGovernanceFields } from '../src/domain/plan/suggestionContracts';

test('KC-00B 茶物料按交付形态分开，泛称不冒充细类', () => {
  const names = ['鲜茶叶', '碾茶', '干茶', '抹茶粉', '速溶茶粉', '即饮茶'];
  const rows = names.map(name => classifyFoodMaterial(name).candidates[0]);
  assert.equal(new Set(rows.map(r => r.id)).size, names.length);
  assert.ok(rows.every(r => r.sourceGroupId === 'drink.tea'));
  assert.deepEqual(rows.map(r => r.form), ['leaf', 'leaf', 'leaf', 'powder', 'powder', 'liquid']);
  assert.equal(classifyFoodMaterial('茶叶').candidates[0].id, 'drink.tea');
  assert.equal(classifyFoodMaterial('茶叶').hints.state, undefined);
  assert.equal(classifyFoodMaterial('速溶茶').hints.form, undefined);
  for (const name of ['鲜叶', '非抹茶', '抹茶或碾茶', '鲜茶叶农残怎么查']) assert.equal(classifyFoodMaterial(name).status, 'UNKNOWN');
});

test('KC-00B 角色、用途、储存和物理形态独立，提示不等于证据', () => {
  const received = classifyFoodMaterial('冷藏外购碾茶', { role: '主料', use: '非即食' });
  const inProcess = classifyFoodMaterial('碾茶', { role: '半成品' });
  assert.deepEqual(received.candidates, inProcess.candidates);
  assert.equal(received.hints.storage, '冷藏');
  assert.equal(inProcess.hints.storage, undefined);
  assert.equal(received.supplied.storage, undefined);
  assert.equal(classifyFoodMaterial('抹茶粉').supplied.use, undefined);
  assert.equal(received.previewOnly, true);
  const conflict = classifyFoodMaterial('冷藏碾茶', { storage: '常温', form: 'liquid', state: '鲜态' });
  assert.equal(conflict.status, 'CONFLICT');
  assert.deepEqual(conflict.conflicts, ['storage', 'form', 'state']);
});

test('KC-00B 区分花生制品、海产种属和歧义，不输出安全判断', () => {
  const rows = ['花生', '生花生仁', '烘烤花生仁', '花生粉', '花生酱', '花生油'].map(name => classifyFoodMaterial(name).candidates[0]);
  assert.equal(new Set(rows.map(r => r.id)).size, 6);
  assert.ok(rows.every(r => r.sourceGroupId === 'nut.peanut'));
  assert.deepEqual(rows.map(r => r.state), [undefined, '生制', '熟制', undefined, undefined, undefined]);
  const shrimp = classifyFoodMaterial('速冻虾仁');
  assert.equal(shrimp.candidates[0].id, 'aquatic.shrimp');
  assert.equal(shrimp.hints.storage, '冷冻');
  assert.equal(shrimp.supplied.species, undefined);
  assert.equal(classifyFoodMaterial('冷冻海产').status, 'UNKNOWN');
  assert.notEqual(classifyFoodMaterial('鲭鱼').candidates[0]?.id, classifyFoodMaterial('牡蛎').candidates[0]?.id);
  assert.equal(classifyFoodMaterial('杏仁').status, 'AMBIGUOUS');
  assert.equal(classifyFoodMaterial('杏仁').candidates.length, 2);
  assert.equal(findForbiddenFieldsDeep(shrimp, forbiddenGovernanceFields).length, 0);
  assert.equal(Object.keys(foodMaterialFamilies).length, 21);
  assert.equal(new Set(foodMaterialVariants.map(v => v.id)).size, foodMaterialVariants.length);
});

function decodeXml(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&sect;/g, '§')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseXmlOracle(xml: string) {
  return [...xml.matchAll(/<DIV8[^>]*\bN="([^"]+)"[^>]*>([\s\S]*?)<\/DIV8>/g)].map((m) => {
    const headingRaw = decodeXml(m[2].match(/<HEAD>([\s\S]*?)<\/HEAD>/)?.[1] ?? '');
    const headingEn = headingRaw.replace(/^§\s*\d+\.\d+[a-z]?\s*/, '').trim();
    const paragraphs = [...m[2].matchAll(/<P>([\s\S]*?)<\/P>/g)].map((p) => decodeXml(p[1]));
    return { num: m[1], headingEn, paragraphs };
  });
}

test('KC-01：五部法规部元数据与 110 个全文条款数量正确，XML 快照 SHA-256 与两个时点一致', () => {
  const { partsMeta } = getKnowledgeCatalog();
  const partNumbers = partsMeta.map((p) => p.part).sort();
  assert.deepEqual(partNumbers, ['117', '120', '123', '416', '417']);
  const counts: Record<string, number> = { '117': 61, '120': 15, '123': 13, '416': 13, '417': 8 };
  for (const p of partsMeta) {
    assert.equal(p.sectionCount, counts[p.part], p.cfrTitle);
    assert.ok(p.scopeZh.length > 20);
    assert.deepEqual(p.snapshotDates, ['2026-09-02', '2026-12-16']);
    for (const date of p.snapshotDates) {
      const bytes = fs.readFileSync(path.join(process.cwd(), 'benchmark/m0/sources', `${p.part}-${date}.xml`));
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), p.sha256);
    }
  }
  const { items } = getKnowledgeCatalog();
  const sections = items.filter((i) => i.hasFullText && i.isRegulationText);
  assert.equal(sections.length, 110);
  assert.equal(sections.reduce((n, s) => n + (s.paragraphs?.length ?? 0), 0) > 800, true);
});

test('KC-02：新增 21 CFR 117（61 节）与 9 CFR 416（13 节）英文标题与逐段正文和官方 XML 零差异', () => {
  const { items } = getKnowledgeCatalog();
  for (const part of ['117', '416']) {
    const xml = fs.readFileSync(path.join(process.cwd(), 'benchmark/m0/sources', `${part}-2026-12-16.xml`), 'utf8');
    const oracle = parseXmlOracle(xml);
    assert.equal(oracle.length, part === '117' ? 61 : 13);
    for (const row of oracle) {
      const item = items.find((i) => i.id === `cfr-${part}-${row.num}`);
      assert.ok(item, `缺少 cfr-${part}-${row.num}`);
      assert.equal(item.hasFullText, true);
      assert.equal(item.isRegulationText, true);
      assert.equal(item.contentNature, 'OFFICIAL_ECFR_TEXT');
      assert.equal(item.paragraphs?.length, row.paragraphs.length, `§${row.num} 段落数`);
      assert.deepEqual(item.paragraphs, row.paragraphs, `§${row.num} 正文逐字一致`);
      assert.equal(item.subtitle, row.headingEn, `§${row.num} 英文标题`);
      assert.ok(item.summary.length >= 10);
    }
  }
});

test('KC-03：目录分类计数闭合；列表接口结果绝不携带全文 paragraphs', () => {
  const { items } = getKnowledgeCatalog();
  const r = queryKnowledgeCenter({ limit: 50 });
  const sumByCat = Object.values(r.byCategory).reduce((a, b) => a + b, 0);
  assert.equal(sumByCat, items.length);
  assert.equal(r.byCategory.REGULATION_TEXT, 115);
  assert.equal(knowledgeCategoryLabels.GUIDE_HAZARD.length > 0, true);
  for (const it of r.items) {
    assert.equal('paragraphs' in it, false);
  }
});

test('KC-04：类别、法域与法规部过滤生效；part=117 恰好返回 61 个全文条款', () => {
  const part117 = queryKnowledgeCenter({ category: 'REGULATION_TEXT', part: '117', limit: 50 });
  assert.equal(part117.total, 61);
  assert.equal(part117.byCategory.REGULATION_TEXT, 61);
  assert.ok(part117.items.every((i) => i.part === '117' && i.hasFullText));

  const part416 = queryKnowledgeCenter({ category: 'REGULATION_TEXT', part: '416', limit: 50 });
  assert.equal(part416.total, 13);
  assert.ok(part416.items.every((i) => i.part === '416'));

  const fsis = queryKnowledgeCenter({ regime: 'FSIS', limit: 50 });
  assert.ok(fsis.total > 0);
  assert.ok(fsis.items.every((i) => i.regimes.includes('FSIS')));
  assert.equal(fsis.byCategory.GUIDE_HAZARD >= 1, true);

  // Category tabs keep counts consistent with current query + regime filter.
  const switchCat = queryKnowledgeCenter({ q: '沙门氏菌', category: 'CONTROL_BASIS', limit: 10 });
  const refTotal = queryKnowledgeCenter({ q: '沙门氏菌', category: 'GUIDE_HAZARD', limit: 10 }).total;
  assert.equal(switchCat.byCategory.GUIDE_HAZARD, refTotal);
});

test('KC-05：典型法规与方法检索命中准确（条款号精确优先）', () => {
  const r117 = queryKnowledgeCenter({ q: '117.130', limit: 10 });
  assert.equal(r117.items[0]?.id, 'cfr-117-117.130');
  assert.equal(r117.items[0]?.title.includes('危害分析'), true);

  const juice = queryKnowledgeCenter({ q: '5-log' });
  assert.ok(juice.items.some((i) => i.id === 'cfr-120-120.24'));

  const gb = queryKnowledgeCenter({ q: 'GB 14881-2025' });
  assert.ok(gb.total >= 5);
  assert.ok(gb.items.every((i) => i.category === 'STANDARD_METHOD' && i.contentNature === 'CLAUSE_LOCATOR_METHOD'));

  const prp = queryKnowledgeCenter({ q: 'ISO 22002-1 12.3' });
  assert.ok(prp.items.some((i) => i.category === 'PRP_REVIEW' && i.citation.includes('12.3')));
});

test('KC-06：中英物种同义词组（组内 OR、组间 AND）使中文物种词可检索水产品英文矩阵', () => {
  const salmonRows = queryKnowledgeCenter({ q: '三文鱼', category: 'GUIDE_HAZARD', limit: 50 });
  assert.ok(
    salmonRows.items.some((i) => i.id.startsWith('seafood-matrix-') && i.title.toUpperCase().includes('SALMON')),
    '三文鱼 synonym should match SALMON matrix rows',
  );
  // Histamine-forming chapter C7 is genuinely marked for tuna rows in the pinned guide matrix.
  const r = queryKnowledgeCenter({ q: '金枪鱼 组胺', category: 'GUIDE_HAZARD', limit: 50 });
  assert.ok(r.total > 0, 'expected tuna + histamine (C7) matches');
  assert.ok(
    r.items.some(
      (i) =>
        i.id.startsWith('seafood-matrix-') &&
        i.title.toUpperCase().includes('TUNA') &&
        JSON.stringify(i.meta.marks).includes('"chapter":"C7"'),
    ),
  );
  const noMatch = queryKnowledgeCenter({ q: '金枪鱼 组胺 绝对不存在的词XYZ123' });
  assert.equal(noMatch.total, 0);
});

test('KC-07：分页与 limit/offset 边界钳制正确且稳定可复现', () => {
  const all = getKnowledgeCatalog().items;
  const p1 = searchKnowledgeCatalog(all, { limit: 7, offset: 0 });
  const p2 = searchKnowledgeCatalog(all, { limit: 7, offset: 7 });
  assert.equal(p1.items.length, 7);
  assert.equal(p2.items.length, 7);
  assert.equal(p1.items[0].id === p2.items[0].id, false);
  assert.equal(p1.hasNext, true);
  assert.equal(p1.byCategory.REGULATION_TEXT, searchKnowledgeCatalog(all, { limit: 50 }).byCategory.REGULATION_TEXT);

  const maxL = searchKnowledgeCatalog(all, { limit: 9999, offset: 0 });
  assert.equal(maxL.items.length, 50);
  const minL = searchKnowledgeCatalog(all, { limit: 0, offset: -10 });
  assert.equal(minL.items.length, 1);
  assert.equal(minL.offset, 0);
});

test('KC-08：单条详情按需返回英文全文段落，并关联正确的候选核查规则', () => {
  const detail = getKnowledgeItemDetail('cfr-117-117.130');
  assert.ok(detail && detail.hasFullText);
  assert.equal(detail.paragraphs?.length, 24);
  const rules = detail.meta.relatedRules as { id: string }[];
  assert.ok(rules.some((r) => r.id === 'PC-01' || r.id === 'HI-05'));

  const haccpDetail = getKnowledgeItemDetail('cfr-123-123.6');
  const haccpRules = (haccpDetail?.meta.relatedRules as { id: string }[]) || [];
  assert.ok(haccpRules.some((r) => r.id === 'SH-01'));

  assert.equal(getKnowledgeItemDetail('does-not-exist'), null);
});

test('KC-09：受版权保护标准无全文；指南均标非约束且非法规正文；ISO 版本卡含关键边界提示', () => {
  const { items } = getKnowledgeCatalog();
  for (const i of items) {
    if (i.category === 'STANDARD_METHOD' || i.category === 'PRP_REVIEW') {
      assert.equal(i.hasFullText, false, i.id);
      assert.equal(i.isRegulationText, false, i.id);
      assert.equal(i.paragraphs, undefined, i.id);
    }
    if (i.category === 'GUIDE_HAZARD') {
      assert.equal(i.isRegulationText, false, i.id);
      if (i.meta?.kind === 'FDA_PCHF_SECTION' || i.meta?.kind === 'FDA_SEAFOOD_GUIDE_SECTION' || i.meta?.kind === 'FSIS_GUIDE_SECTION') {
        // FDA website content is public domain; full-text snapshot is allowed ONLY with non-binding draft/guide status flagged.
        assert.equal(i.hasFullText, true, i.id);
        assert.ok(Array.isArray(i.paragraphs) && i.paragraphs.length > 0, i.id);
        assert.ok(i.authority.includes('非约束'), i.id);
      } else {
        assert.equal(i.hasFullText, false, i.id);
        assert.equal(i.paragraphs, undefined, i.id);
      }
    }
    if (i.category === 'GUIDE_HAZARD') {
      assert.equal(i.contentNature, 'NON_BINDING_GUIDE');
      assert.ok(i.scopeNote.includes('非约束性') || i.authority.includes('非约束性') || i.scopeNote.includes('非企业法规义务') || i.scopeNote.includes('不等同于'), i.id);
    }
  }
  const isoCard = items.find((i) => i.id === 'std-iso-22000-fssc-roadmap')!;
  for (const phrase of ['ISO 22000:2018', 'Amd 1:2024', 'DIS 草案不得作为审核依据', '2027-04-30', '2027-05', '2028-04']) {
    assert.ok(isoCard.summary.includes(phrase), `ISO card missing phrase: ${phrase}`);
  }
  const stdItems = items.filter((i) => i.category === 'STANDARD_METHOD');
  assert.ok(stdItems.some((i) => i.citation.includes('GB 2760-2024')));
  assert.ok(stdItems.some((i) => i.citation.includes('GB 5749-2022')));
  assert.ok(stdItems.some((i) => i.citation.includes('GB 7718-2025')));
});

test('KC-10：全目录对外条目零内部复核/批准治理字段', () => {
  const { items } = getKnowledgeCatalog();
  const found = findForbiddenFieldsDeep(items, forbiddenGovernanceFields);
  assert.deepEqual(found, []);
});

test('KC-11：原则 1 危害分析页不再内嵌速查框，而是跳转独立 /knowledge 入口；全站导航挂载', () => {
  const hazPage = fs.readFileSync(path.join(process.cwd(), 'src/app/plans/[id]/hazard-analysis/page.tsx'), 'utf8');
  assert.equal(hazPage.includes('CfrKnowledgeBrowser'), false);
  assert.ok(hazPage.includes('/knowledge'));
  assert.equal(fs.existsSync(path.join(process.cwd(), 'src/components/CfrKnowledgeBrowser.tsx')), false);

  const header = fs.readFileSync(path.join(process.cwd(), 'src/components/SiteHeader.tsx'), 'utf8');
  assert.ok(header.includes('href="/knowledge"'));
  assert.ok(fs.existsSync(path.join(process.cwd(), 'src/app/knowledge/page.tsx')));

  const apiRoute = fs.readFileSync(path.join(process.cwd(), 'src/app/api/knowledge/catalog/route.ts'), 'utf8');
  assert.ok(apiRoute.includes('getCurrentUser()'));
  assert.ok(apiRoute.includes('401'));
});

test('KC-12：知识构建脚本确定性可复现（脚本包含哈希断言与章节数一致性校验）', () => {
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts/build-cfr-extra-knowledge.mjs'), 'utf8');
  assert.ok(script.includes('038d298d6659d35f1eb6106dc0c8cfe217396672b841a4969e58a910530a0b87'));
  assert.ok(script.includes('d64477071695e58ea078b728b7e8f3850a639243285148e93f29a00267d366c1'));
  assert.ok(script.includes('中文配置数'));
  // extra JSON file itself is byte-stable JSON with expected version
  const raw = fs.readFileSync(path.join(process.cwd(), 'src/modules/knowledge/data/cfrExtraKnowledge.json'), 'utf8');
  const parsed = JSON.parse(raw) as { version: string; sections: unknown[] };
  assert.equal(parsed.version, '2026-12-30.1');
  assert.equal(parsed.sections.length, 74);
});

test('KC-13：无关键词浏览与默认排序按节号数值排列，字典序倒挂已修复', () => {
  assert.ok(compareRegulationNums('117.1', '117.2') < 0);
  assert.ok(compareRegulationNums('117.2', '117.10') < 0);
  assert.ok(compareRegulationNums('117.10', '117.110') < 0);
  const { items } = getKnowledgeCatalog();
  const r1 = searchKnowledgeCatalog(items, { part: '117', category: 'REGULATION_TEXT', limit: 50, offset: 0 });
  const r2 = searchKnowledgeCatalog(items, { part: '117', category: 'REGULATION_TEXT', limit: 50, offset: 50 });
  const all = [...r1.items, ...r2.items];
  const nums = all.map((i) => i.citation.match(/§\s*([\d.]+)/)?.[1] || '');
  assert.equal(r1.total, 61);
  assert.equal(nums.length, 61);
  assert.equal(nums[0], '117.1');
  assert.ok(nums.indexOf('117.3') < nums.indexOf('117.10'), `unexpected order: ${nums.join(',')}`);
  assert.ok(nums.indexOf('117.10') < nums.indexOf('117.110'), `unexpected order: ${nums.join(',')}`);
  // 列表接口不携带大段 paragraphs 全文
  assert.ok(all.every((i) => !('paragraphs' in i)));
});

test('KC-14：法规目录树覆盖 5 部共 110 节，Subpart 分组完整且组内按节号数值升序', () => {
  const { regulationTree } = getRegulationSectionTree();
  assert.deepEqual(regulationTree.map((n) => n.part), ['117', '120', '123', '416', '417']);
  const counts: Record<string, number> = { '117': 61, '120': 15, '123': 13, '416': 13, '417': 8 };
  let total = 0;
  for (const node of regulationTree) {
    assert.equal(node.totalCount, counts[node.part]);
    total += node.totalCount;
    const leafNums: string[] = [];
    for (const g of node.groups) {
      assert.ok(!g.groupLabel.includes('（（') && !g.groupLabel.endsWith('））'), `broken group label: ${g.groupLabel}`);
      assert.ok(g.items.length > 0);
      for (let k = 0; k < g.items.length; k++) {
        const cur = g.items[k].num;
        leafNums.push(cur);
        if (k > 0) assert.ok(compareRegulationNums(g.items[k - 1].num, cur) < 0, `${g.items[k - 1].num} !< ${cur}`);
      }
    }
    assert.equal(leafNums.length, counts[node.part]);
  }
  assert.equal(total, 110);
});

test('KC-15：kind 过滤支持精确拆分水产品矩阵与参考卡，逗号多 kind 与计数口径一致', () => {
  const matrix = queryKnowledgeCenter({ kind: 'SEAFOOD_MATRIX_ROW', limit: 20, offset: 0 });
  assert.equal(matrix.total, 1028);
  assert.equal(matrix.items.length, 20);
  assert.ok(matrix.items.every((i) => i.meta?.kind === 'SEAFOOD_MATRIX_ROW'));
  const m0 = matrix.items[0];
  assert.ok(Array.isArray(m0.meta?.markLabels), 'matrix row should carry Chinese markLabels');

  const refs = queryKnowledgeCenter({ kind: 'GUIDE_HAZARD_REF', limit: 50, offset: 0 });
  assert.equal(refs.total, 27);

  const multi = queryKnowledgeCenter({ kind: 'SEAFOOD_MATRIX_ROW,GUIDE_HAZARD_REF', limit: 1, offset: 0 });
  assert.equal(multi.total, 1028 + 27);
  assert.equal(multi.byCategory.GUIDE_HAZARD, 1028 + 27);
});

test('KC-16：短适用范围标签简洁非空，前端工作台用可读视图替代原始 JSON dump', () => {
  const { items } = getKnowledgeCatalog();
  for (const sample of items.filter((_, idx) => idx % 97 === 0)) {
    const label = shortScopeLabel(sample);
    assert.ok(label.length > 0 && label.length <= 20, `bad short label: ${label}`);
  }
  const comp = fs.readFileSync(path.join(process.cwd(), 'src/components/KnowledgeCenter.tsx'), 'utf8');
  assert.ok(!comp.includes('JSON.stringify(meta'), 'must not render raw meta JSON dump');
  assert.ok(comp.includes('ReadableMeta'));
  const page = fs.readFileSync(path.join(process.cwd(), 'src/app/knowledge/page.tsx'), 'utf8');
  assert.ok(page.includes('<details'), 'boundary notes should be collapsed by default');
});

test('KC-17：PCHF 官方快照 JSON 来源真实锁定（15 个已发布草案单元 + 6 章官网 Coming Soon）', () => {
  const raw = fs.readFileSync(path.join(process.cwd(), 'src/modules/knowledge/data/fdaPchfGuideKnowledge.json'), 'utf8');
  const data = JSON.parse(raw) as {
    snapshotDate: string;
    landingUrl: string;
    units: { code: string; url: string; sha256: string; isDraft: boolean; pageCount: number; sectionCount: number }[];
    comingSoon: { num: number }[];
    sections: { unitCode: string; pdfPageStart: number; pdfPageEnd: number; paragraphs: string[] }[];
  };
  assert.equal(data.snapshotDate, '2026-12-30');
  assert.ok(data.landingUrl.startsWith('https://www.fda.gov/'), 'landing URL must be official fda.gov');
  assert.equal(data.units.length, 15);
  assert.equal(data.comingSoon.length, 6);
  assert.deepEqual(data.comingSoon.map((c) => c.num), [7, 8, 9, 10, 13, 17]);
  for (const u of data.units) {
    assert.ok(u.url.startsWith('https://www.fda.gov/media/'), `unit ${u.code} url not official media URL`);
    assert.match(u.sha256, /^[0-9a-f]{64}$/);
    assert.equal(u.isDraft, true, `${u.code} must be marked draft per official header`);
  }
  assert.equal(data.units.reduce((a, u) => a + u.pageCount, 0), 652);
  assert.equal(data.sections.length, 528);
  for (const s of data.sections) {
    assert.ok(s.paragraphs.length > 0, `empty paragraphs in ${s.unitCode}`);
    assert.ok(s.paragraphs.every((p) => p.startsWith('[PDF p.')), 'every paragraph block must carry PDF page tag');
    assert.ok(s.pdfPageStart >= 1 && s.pdfPageEnd >= s.pdfPageStart);
  }
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts/build-pchf-guide-knowledge.mjs'), 'utf8');
  assert.ok(script.includes('expectedSha256'));
  assert.ok(script.includes('SHA-256 mismatch'));
});

test('KC-18：PCHF 全文条目接入主目录且列表剥离正文、详情单条返回带页码全文', () => {
  const tree = getPchfGuideTree();
  assert.equal(tree.units.length, 15);
  assert.equal(tree.totalSections, 528);
  assert.equal(tree.totalPdfPages, 652);

  const list = queryKnowledgeCenter({ kind: 'FDA_PCHF_SECTION', limit: 50, offset: 0 });
  assert.equal(list.total, 528);
  assert.equal(list.items.length, 50);
  assert.ok(list.items.every((i) => !('paragraphs' in i)));
  assert.ok(list.items.every((i) => i.hasFullText && i.contentNature === 'NON_BINDING_GUIDE' && !i.isRegulationText));
  // Default tie-break order: unitOrder then sectionOrder
  assert.equal(list.items[0].meta?.unitOrder, 1);
  assert.ok(Number(list.items[0].meta?.sectionOrder) <= Number(list.items[1].meta?.sectionOrder) || Number(list.items[0].meta?.unitOrder) < Number(list.items[1].meta?.unitOrder));

  const firstId = list.items[0].id;
  const det = getKnowledgeItemDetail(firstId);
  assert.ok(det && det.paragraphs && det.paragraphs.length > 0);
  assert.ok(det!.paragraphs![0].startsWith('[PDF p.'));
});

test('KC-19：PCHF 跨章正文全文检索可命中仅出现在英文正文深处的小节', () => {
  const ch12 = getPchfGuideTree().units.find((u) => u.key === 'ch12')!;
  const navSec = ch12.sections.find((s) => s.secNum.includes('.')) ?? ch12.sections[5];
  const full = getKnowledgeItemDetail(navSec.id)!;
  assert.ok(full, 'CH12 detail exists');
  const secMeta = full!;
  const joined = full.paragraphs!.map((p) => p.replace(/^\[PDF p\.\d+\]\s*/, '')).join(' ').toLowerCase();
  const candidates = joined.match(/[a-z][a-z-]{4,}(?: [a-z][a-z-]{4,}){3}/g) ?? [];
  assert.ok(candidates.length > 0, 'expected body phrase candidates');
  let foundByBodyOnly = false;
  for (const phrase of candidates.slice(0, 60)) {
    if (secMeta!.title.toLowerCase().includes(phrase)) continue;
    const hits = queryKnowledgeCenter({ q: phrase, kind: 'FDA_PCHF_SECTION', limit: 50, offset: 0 });
    if (hits.total > 0 && hits.items.some((i) => i.id === full.id)) {
      foundByBodyOnly = true;
      break;
    }
  }
  assert.ok(foundByBodyOnly, 'expected at least one body-only phrase to retrieve this exact PCHF section via full-text search');
});

test('KC-20：PCHF 草案指南与 21 CFR 强制法规严格隔离，计数与既有参考卡口径清晰', () => {
  const r117 = queryKnowledgeCenter({ part: '117', category: 'REGULATION_TEXT', limit: 50, offset: 0 });
  assert.equal(r117.total, 61, 'PCHF guide must not leak into 21 CFR 117 part filter');
  const refs = queryKnowledgeCenter({ kind: 'GUIDE_HAZARD_REF', limit: 50, offset: 0 });
  assert.equal(refs.total, 27);
  const ov = queryKnowledgeCenter({ kind: 'GUIDE_OVERVIEW', limit: 10, offset: 0 });
  assert.equal(ov.total, 4);
  const pchfCard = getKnowledgeItemDetail('guide-pchf-overview');
  assert.equal(pchfCard?.meta?.pchfGuideReader, true);
  assert.ok(pchfCard?.sourceUrl?.startsWith('https://www.fda.gov/'));

  const comp = fs.readFileSync(path.join(process.cwd(), 'src/components/PchfGuideViews.tsx'), 'utf8');
  assert.ok(comp.includes('复制日期') && comp.includes('Coming Soon') && comp.includes('非约束'));
  assert.ok(!comp.includes('JSON.stringify(meta'));
});

test('KC-21：附录 1 结构化矩阵 JSON 计数、页码与官方 PDF SHA-256 锁定', () => {
  const m = getApp1HazardMatrix();
  assert.equal(m.sourcePdfSha256, '901dbd904b5f88dca2a703bc2c8bb6faf1d8df5718e8a6becaebd1845393ac35');
  assert.equal(m.sourceUrl, 'https://www.fda.gov/media/99581/download');
  assert.equal(m.snapshotDate, '2026-12-30');
  assert.equal(m.groupCount, 32);
  assert.equal(m.groups.length, 32);
  assert.equal(m.groups.filter((g) => g.mode === 'matrix').length, 28);
  assert.deepEqual(m.groups.filter((g) => g.mode === 'narrative').map((g) => g.code).sort(), ['2A', '2F', '2M', '2N']);
  assert.equal(m.rowCount, 218);
  assert.equal(m.rows.length, 218);
  const groupByCode = new Map(m.groups.map((g) => [g.code, g]));
  assert.equal(m.rows.filter((r) => groupByCode.get(r.group)!.hazardKind === 'biological').length, 183);
  assert.equal(m.rows.filter((r) => groupByCode.get(r.group)!.hazardKind === 'chemical').length, 35);
  assert.equal(m.markCount, 499);
  assert.equal(Object.values(m.rows.reduce<Record<string, number>>((acc, r) => {
    for (const k of Object.keys(r.marks)) acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {})).reduce((a, b) => a + b, 0), 499);
  assert.equal(m.footnoteCount, 65);
  assert.equal(m.groups.reduce((n, g) => n + Object.keys(g.footnotes).length, 0), 65);

  for (const r of m.rows) {
    const g = groupByCode.get(r.group)!;
    assert.ok(r.pdfPage >= g.pdfFirst && r.pdfPage <= g.pdfLast, `${r.id} pdfPage out of group span`);
    for (const col of Object.keys(r.marks)) {
      assert.ok(g.columns.includes(col), `${r.id} mark column ${col} not in group header columns`);
      assert.match(r.marks[col], /^X\d*$/, `${r.id} invalid mark token`);
    }
  }
  const firstRow = m.rows.find((r) => r.id === 'FDA-1A-31-1')!;
  assert.equal(firstRow.pdfPage, 31);
  assert.equal(firstRow.marks['Salmonella spp.'], 'X');
  assert.equal(firstRow.marks['Pathogenic E. coli'], 'X');
  assert.equal(firstRow.marks['L. monocytogenes'], 'X');
  assert.equal(groupByCode.get('2P')!.columns.length, 7);
  assert.ok(groupByCode.get('2P')!.columns.includes('Mercury'));
  const rowIds = new Set(m.rows.map((r) => r.id));
  for (const g of m.groups) {
    if (g.mode === 'matrix') for (const id of g.rowIds) assert.ok(rowIds.has(id), `missing row ${id}`);
    else assert.ok(g.narrativeEn.length > 0, `narrative group ${g.code} has no text`);
  }
});

test('KC-22：FSIS 工序矩阵 JSON 145 行/47 组计数与来源状态如实标注', () => {
  const m = getFsisHazardMatrix();
  assert.equal(m.sourcePdfSha256, '5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39');
  assert.equal(m.sourceIndexSha256, '827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd');
  assert.ok(m.originNote.includes('用户提供'));
  assert.ok(m.originNote.includes('不作为企业法规义务'));
  assert.ok(m.originNote.includes('未与官网逐字节比对'));
  assert.equal(m.groupCount, 47);
  assert.equal(m.groups.length, 47);
  assert.equal(m.rowCount, 145);
  assert.equal(m.rows.length, 145);
  assert.equal(m.questionCount, 235);
  assert.equal(m.generalQuestionsEn.length, 11);
  assert.equal(m.productCategoriesEn.length, 8);
  const groupById = new Map(m.groups.map((g) => [g.id, g]));
  for (const g of m.groups) {
    assert.ok(g.stepZh && g.stepZh.length > 1, `${g.id} missing Chinese step name`);
    if (g.section === 'processing') assert.ok(g.scopeEntries.length > 0, `${g.id} processing group missing scope`);
  }
  for (const r of m.rows) {
    const g = groupById.get(r.group)!;
    assert.ok(g, `row ${r.id} unknown group`);
    assert.ok(r.pdfPage >= g.pdfFirst && r.pdfPage <= g.pdfLast, `${r.id} pdfPage outside group pages`);
    assert.ok(['Biological', 'Chemical', 'Physical', ''].includes(r.hazardType));
  }
});

test('KC-23：两个矩阵构建脚本锁定源文件 SHA-256 且输出不含运行时日期', () => {
  const py = fs.readFileSync(path.join(process.cwd(), 'scripts/build-app1-hazard-matrix.py'), 'utf8');
  assert.ok(py.includes('901dbd904b5f88dca2a703bc2c8bb6faf1d8df5718e8a6becaebd1845393ac35'));
  assert.ok(py.includes('app1HazardMatrix.json'));
  assert.ok(py.includes('SHA-256') || py.includes('sha256'));
  assert.ok(!py.includes('datetime.now'), 'reproducible script must not embed runtime datetime');

  const mjs = fs.readFileSync(path.join(process.cwd(), 'scripts/build-fsis-hazard-matrix.mjs'), 'utf8');
  assert.ok(mjs.includes('5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39'));
  assert.ok(mjs.includes('827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd'));
  assert.ok(mjs.includes('SHA-256 mismatch'));
  assert.ok(!mjs.includes('new Date('), 'reproducible script must not embed new Date()');
});

test('KC-24：新矩阵条目接入主目录且保持原有计数与非约束/非全文边界不变', () => {
  const { items } = getKnowledgeCatalog();
  for (const [kind, expected] of [
    ['APP1_FOOD_GROUP', 32],
    ['APP1_MATRIX_ROW', 218],
    ['FSIS_STEP', 47],
    ['FSIS_HAZARD_ROW', 145],
  ] as const) {
    const r = queryKnowledgeCenter({ kind, limit: 50, offset: 0 });
    assert.equal(r.total, expected, `kind ${kind} count`);
    const sample = getKnowledgeItemDetail(r.items[0].id)!;
    assert.ok(sample);
    assert.equal(sample.hasFullText, false);
    assert.equal(sample.paragraphs, undefined);
    assert.equal(sample.isRegulationText, false);
    assert.equal(sample.contentNature, 'NON_BINDING_GUIDE');
    assert.ok(sample.scopeNote.includes('非约束性'), `${sample.id} scopeNote non-binding`);
    assert.equal(shortScopeLabel(sample), '非约束性指南参考');
    assert.ok(sample.meta.searchText, `${sample.id} searchText present`);
  }
  assert.equal(items.filter((i) => i.meta?.kind === 'APP1_FOOD_GROUP').length, 32);
  assert.equal(queryKnowledgeCenter({ part: '117', limit: 1 }).total, 61, 'part=117 must not absorb matrix items');
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_HAZARD_REF', limit: 1 }).total, 27);
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_OVERVIEW', limit: 1 }).total, 4);
  assert.equal(queryKnowledgeCenter({ kind: 'SEAFOOD_MATRIX_ROW', limit: 1 }).total, 1028);
});

test('KC-26：首批专业关系可检索并复用现有来源，不增加法规或指南原文', () => {
  const { items } = getKnowledgeCatalog();
  const cases = [
    ['kc-r01', '花生 黄曲霉毒素', 3],
    ['kc-r02', '金检 剔除 隔离', 4],
    ['kc-r03', '设备变更 再分析', 1],
  ] as const;
  assert.equal(items.filter((item) => /^kc-r\d+$/.test(item.id) && item.contentNature === 'PRACTICE_RELATION').length, 3);
  for (const [id, q, count] of cases) {
    const item = getKnowledgeItemDetail(id)!;
    assert.ok(queryKnowledgeCenter({ q, kind: 'PRACTICE_RELATION' }).items.some((row) => row.id === id));
    assert.equal(item.isRegulationText, false);
    assert.equal(item.hasFullText, false);
    const sources = item.meta.relatedItems as { id: string; nature: string }[];
    assert.equal(sources.length, count);
    for (const source of sources) assert.equal(getKnowledgeItemDetail(source.id)?.contentNature, source.nature);
  }
  assert.equal(queryKnowledgeCenter({ q: '鲜茶叶 黄曲霉毒素', kind: 'PRACTICE_RELATION' }).total, 0);
});

test('KC-00D：知识整句编码不套工序闸门，保护共享向量，并显式返回降级状态', async () => {
  const { embedKnowledgeQuery, knowledgeEmbeddingProfile } = await import('../src/modules/knowledge/knowledgeSemanticEmbedding');
  const vector = new Float32Array(knowledgeEmbeddingProfile.dimensions);
  vector[0] = 1;
  const inputs: string[][] = [];
  const deps = {
    isAvailable: () => true,
    embed: async (texts: string[]) => {
      inputs.push(texts);
      return new Map(texts.map((text) => [text, vector]));
    },
  };
  assert.deepEqual(await embedKnowledgeQuery('　', deps), { status: 'skipped', reason: 'empty' });
  assert.deepEqual(await embedKnowledgeQuery('茶'.repeat(513), deps), { status: 'skipped', reason: 'too-long' });
  assert.deepEqual(await embedKnowledgeQuery('鲜茶叶', { ...deps, isAvailable: () => false }), { status: 'unavailable', reason: 'model-missing' });
  assert.equal(inputs.length, 0);
  const q = '未杀菌的鲜茶叶，验收时要看什么？';
  const result = await embedKnowledgeQuery(`　${q}　`, deps);
  assert.deepEqual(inputs, [[q.normalize('NFKC')]]);
  assert.equal(result.status, 'ready');
  if (result.status !== 'ready') throw new Error('Expected a knowledge vector');
  assert.equal(result.profile.runtime, 'local-only');
  result.vector[0] = 0;
  assert.equal(vector[0], 1);
  assert.deepEqual(await embedKnowledgeQuery(q, { ...deps, embed: async () => { throw new Error('ONNX'); } }), { status: 'unavailable', reason: 'inference-failed' });
  for (const values of [new Float32Array(1), new Float32Array(knowledgeEmbeddingProfile.dimensions), new Float32Array(vector).fill(NaN)]) {
    assert.deepEqual(await embedKnowledgeQuery(q, { ...deps, embed: async ([text]) => new Map([[text, values]]) }), { status: 'unavailable', reason: 'invalid-vector' });
  }
});

test('KC-00D：真实本地模型对完整问句复用同一向量编码', async () => {
  const engine = await import('../src/modules/embedding/stepEmbeddingEngine');
  const { embedKnowledgeQuery } = await import('../src/modules/knowledge/knowledgeSemanticEmbedding');
  assert.ok(engine.isLocalSemanticModelAvailable(), '请先运行 npm run model:semantic');
  const question = '未杀菌的鲜茶叶，验收时要看什么？';
  assert.equal(engine.checkSemanticGuard(question).ok, false);
  const result = await embedKnowledgeQuery(question);
  assert.equal(result.status, 'ready');
  if (result.status !== 'ready') throw new Error('Expected local knowledge embedding');
  const shared = (await engine.embedStepPhrases([question])).get(question);
  assert.deepEqual(result.vector, shared);
  assert.notEqual(result.vector, shared);
});

test('KC-00C：复用原条目分开对象、工序、危害、控制与待核证据', () => {
  const { items } = getKnowledgeCatalog();
  const linked = items.filter((item) => item.meta.practiceChain);
  assert.deepEqual(linked.map((item) => item.id), ['kc-r01', 'kc-r02']);
  for (const item of linked) {
    const chain = item.meta.practiceChain as import('../src/domain/knowledge/knowledgeCatalog').PracticeChain;
    const sources = item.meta.relatedItems as { id: string }[];
    assert.equal(item.isRegulationText, false);
    assert.deepEqual(item.regimes, ['INTERNAL']);
    assert.ok(chain.process.precondition);
    assert.ok(chain.scope.exclusions.length);
    assert.equal(new Set(chain.links.map((link) => link.id)).size, chain.links.length);
    for (const link of [chain.hazard, ...chain.links]) {
      assert.ok(link.basisIds.length);
      assert.ok(link.basisIds.every((id) => sources.some((source) => source.id === id) && !!getKnowledgeItemDetail(id)));
    }
  }
  const peanut = getKnowledgeItemDetail('kc-r01')!.meta.practiceChain as import('../src/domain/knowledge/knowledgeCatalog').PracticeChain;
  assert.deepEqual(peanut.subject, { kind: 'MATERIAL_VARIANT', id: 'peanut.raw-kernel', label: '生花生仁' });
  assert.equal(peanut.scope.kind, 'FDA_REFERENCE');
  assert.match(peanut.scope.exclusions.join(' '), /不自动套用花生粉.+不推定每批必检/);
  assert.match(peanut.links[0].evidence, /批次.+缺证则待核/);
  const metal = getKnowledgeItemDetail('kc-r02')!.meta.practiceChain as import('../src/domain/knowledge/knowledgeCatalog').PracticeChain;
  assert.equal(metal.subject.kind, 'CONDITIONAL_PRODUCT');
  assert.equal(metal.scope.kind, 'PROJECT_METHOD');
  assert.match(metal.process.precondition, /串联设备.+不按先后推定/);
  assert.match(metal.scope.exclusions.join(' '), /玻璃、非金属或材质不明.+CCP／OPRP/);
  assert.deepEqual(metal.links.map((link) => [link.id, ...link.basisIds]), [
    ['detection', 'ctrl-basis-METAL'], ['reject-or-stop', 'ctrl-basis-REJECT'], ['hold-and-trace', 'ctrl-basis-HOLD'],
  ]);
  assert.match(metal.links[1].evidence, /仅有报警记录不够/);
  for (const regime of ['FDA', 'FSIS'] as const) {
    const found = queryKnowledgeCenter({ regime, kind: 'PRACTICE_RELATION' }).items;
    assert.ok(found.every((item) => item.id !== 'kc-r01' && item.id !== 'kc-r02'));
  }
});

test('KC-A6：获准新增及修订条目按监管范围检索，依据不混入正文目录', () => {
  const { items, partsMeta } = getKnowledgeCatalog();
  const cases = [
    ['A6-01b', 'FDA', ['FSVP 进口商', '接收设施 入境申报'], ['cfr-117-117.405'], 5, /法规条款定位/],
    ['A6-03a', 'FSIS', ['HACCP 初始验证', '初始验证 厂内证据'], ['cfr-417-417.4', 'cfr-417-417.5'], 1, /非约束性指南/],
    ['A6-04b', 'FSIS', ['开工前卫生 自查', '开工前清洁 选点'], ['cfr-416-416.13'], 1, /检查员工作指令/],
    ['A6-02b', 'FDA', ['低酸罐头 豁免', '酸化食品 PCHF'], ['cfr-117-117.5', 'cfr-117-117.130'], 2, /法规条款定位/],
    ['A6-05', 'FDA', ['危害识别 发生概率', 'PCHF 环境病原体'], ['cfr-117-117.130', 'cfr-117-117.135'], 0, /./],
    ['A6-06', 'FDA', ['化学危害 供应链控制', '婴幼儿食品 毒性元素'], ['cfr-117-117.130', 'cfr-117-117.135', 'cfr-117-117.405', 'pchf-ch12-7-12.3.5', 'pchf-ch12-20-12.3.13'], 0, /./],
    ['A6-07', 'FDA', ['过敏原 纠正措施', '错标 及时纠正'], ['cfr-117-117.150', 'cfr-117-117.135'], 0, /./],
    ['A6-08', 'FSIS', ['HACCP 体系不充分', 'FSIS 掺假'], ['cfr-417-417.6', 'cfr-417-417.2'], 0, /./],
  ] as const;
  assert.deepEqual(items.filter((i) => i.id.startsWith('kc-a6-')).map((i) => i.meta.decisionId).sort(), cases.map(([decisionId]) => decisionId).sort());
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.equal(partsMeta.some((part) => part.part === '1'), false);
  for (const [decisionId, regime, queries, anchors, count, label] of cases) {
    const id = `kc-${decisionId.toLowerCase()}`;
    const item = getKnowledgeItemDetail(id)!;
    assert.equal(item.contentNature, 'PRACTICE_RELATION');
    assert.equal(item.isRegulationText, false);
    assert.equal(item.hasFullText, false);
    assert.equal(item.part, undefined);
    assert.equal(item.paragraphs, undefined);
    const sources = item.meta.relatedItems as { id: string; nature: string }[];
    assert.deepEqual(sources.map((source) => source.id), [...anchors]);
    for (const source of sources) {
      const isRegulation = source.id.startsWith('cfr-');
      assert.equal(source.nature, isRegulation ? 'OFFICIAL_ECFR_TEXT' : 'NON_BINDING_GUIDE');
      assert.equal(getKnowledgeItemDetail(source.id)?.isRegulationText, isRegulation);
    }
    const external = (item.meta.externalBasis ?? []) as { url: string; locator: string; natureLabel: string }[];
    assert.equal(external.length, count);
    for (const source of external) {
      assert.match(source.url, /^https:\/\/www\.(ecfr\.gov|fsis\.usda\.gov)\//);
      assert.ok(source.locator);
      assert.match(source.natureLabel, label);
    }
    for (const q of queries) {
      assert.ok(queryKnowledgeCenter({ q, regime, kind: 'PRACTICE_RELATION' }).items.some((row) => row.id === id), q);
      assert.ok(!queryKnowledgeCenter({ q, regime: regime === 'FDA' ? 'FSIS' : 'FDA' }).items.some((row) => row.id === id), q);
    }
  }
  const revised = (suffix: string) => getKnowledgeItemDetail(`kc-a6-${suffix}`)!;
  assert.match(revised('02b').summary, /符合其要求的活动.+管辖的微生物危害.+Subparts C\/G/);
  assert.match(revised('05').summary, /无预防控制时的发生概率.+书面分析.+不等于必须设 CCP/);
  assert.match(revised('06').summary, /不一律只走 CGMP.+不一律归为供应链控制.+证据不足/);
  assert.match(revised('07').summary, /\(c\)\(1\).+不含.+标签控制.+\(c\)\(2\).+轻微、孤立、不直接影响产品安全/);
  assert.match(revised('08').summary, /§417\.6.+可能被认定为不充分.+§417\.2\(e\) 才是 may render 的出处/);
  const fsvp = getKnowledgeItemDetail('kc-a6-01b')!;
  assert.match(fsvp.scopeNote, /境外供应商.+不因此成为 FSVP 进口商/);
  assert.match(fsvp.summary, /条件之一.+§1\.509 的入境身份申报仍适用/);
  const validation = getKnowledgeItemDetail('kc-a6-03a')!;
  assert.doesNotMatch(validation.summary + validation.scopeNote, /90\s*天/);
  assert.match(validation.summary, /无本厂执行证据.+待补/);
  const preop = getKnowledgeItemDetail('kc-a6-04b')!;
  assert.match(preop.scopeNote, /不是新增企业义务、固定抽查数量或频次/);
  assert.match(preop.summary, /每日监控.+自查方法.+缺记录时标记待核实/);
  assert.doesNotMatch(preop.summary, /封签|PHIS|不符合项报告/);
});

test('KC-25：矩阵检索精确不误召回未标记危害，专题直达与前端菜单就位', () => {
  const rawMilk = queryKnowledgeCenter({ q: '生乳', kind: 'APP1_MATRIX_ROW', limit: 50, offset: 0 });
  assert.ok(rawMilk.total >= 1, '生乳 should find raw milk row');
  assert.ok(rawMilk.items.some((i) => /raw milk/i.test(`${i.meta?.categoryCleanEn ?? ''} ${i.meta?.subcategoryCleanEn ?? ''}`)));

  const lead = queryKnowledgeCenter({ q: '铅', kind: 'APP1_MATRIX_ROW', limit: 50, offset: 0 });
  assert.ok(lead.total > 0);
  for (const i of lead.items) {
    assert.ok('Lead' in ((i.meta?.marks as Record<string, string>) || {}), `row ${i.id} recalled by 铅 without Lead mark`);
  }
  const cd = queryKnowledgeCenter({ q: 'Cadmium', kind: 'APP1_MATRIX_ROW', limit: 50, offset: 0 });
  assert.ok(cd.total > 0);
  for (const i of cd.items) {
    assert.ok('Cadmium' in ((i.meta?.marks as Record<string, string>) || {}), `row ${i.id} recalled by Cadmium without mark`);
  }

  const cook = queryKnowledgeCenter({ q: '蒸煮', kind: 'FSIS_STEP,FSIS_HAZARD_ROW', limit: 50, offset: 0 });
  assert.ok(cook.total > 0 && cook.items.some((i) => String(i.meta?.groupId ?? '').startsWith('FS-44')));

  assert.equal(PROCESS_HAZARD_TOPIC_LINKS.length, 5);
  const { items } = getKnowledgeCatalog();
  for (const link of PROCESS_HAZARD_TOPIC_LINKS) {
    const target = items.find((i) => i.id === link.sectionId);
    assert.ok(target, `missing PCHF topic section ${link.sectionId}`);
    assert.equal(target!.meta?.unitKey, link.unitKey);
  }

  const routeSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/api/knowledge/catalog/route.ts'), 'utf8');
  assert.ok(routeSrc.indexOf('getCurrentUser()') < routeSrc.indexOf('app1Matrix'));
  assert.ok(routeSrc.includes('fsisMatrix'));

  const comp = fs.readFileSync(path.join(process.cwd(), 'src/components/KnowledgeCenter.tsx'), 'utf8');
  for (const label of ['食品组危害矩阵', '工艺与设施危害参考', '水产品物种矩阵', '附录 1 官方表格全文', '特定规则候选条目（27 条）', '指南出处与章节导航']) {
    assert.ok(comp.includes(label), `KnowledgeCenter missing nav label: ${label}`);
  }
  assert.ok(!comp.includes('JSON.stringify(meta'));

  const mv = fs.readFileSync(path.join(process.cwd(), 'src/components/HazardMatrixViews.tsx'), 'utf8');
  for (const phrase of ['非约束', '不预填', '不自动', '未与官网逐字节比对', 'No common hazard']) {
    assert.ok(mv.includes(phrase), `HazardMatrixViews missing boundary phrase: ${phrase}`);
  }
  assert.ok(!mv.includes('JSON.stringify(meta'));
});

test('KC-00E 先执行硬过滤，合并后按分类计数和分页，不改原关键词优先级', () => {
  const q = '进货验收';
  const lexical = queryKnowledgeCenter({ q, limit: 50 });
  assert.ok(lexical.items.some(i => i.id === 'ctrl-basis-RECEIVE'));
  const semantic = { status: 'hybrid' as const, maxHits: 6, scoreWindow: 0.075, scores: new Map([
    ['ctrl-basis-RECEIVE', 0.99], ['kc-a6-05', 0.81], ['kc-a6-03a', 0.82], ['kc-a6-08', 0.79],
    ['does-not-exist', 1],
  ]) };
  const all = queryKnowledgeCenter({ q, limit: 50 }, semantic);
  assert.deepEqual(all.items.slice(0, lexical.items.length).map(i => i.id), lexical.items.map(i => i.id));
  assert.deepEqual(all.retrieval?.semanticOnlyIds, ['kc-a6-03a', 'kc-a6-05', 'kc-a6-08']);
  const filters = { q, regime: 'FSIS', kind: 'PRACTICE_RELATION', category: 'STANDARD_METHOD', limit: 1 };
  const first = queryKnowledgeCenter(filters, semantic);
  const second = queryKnowledgeCenter({ ...filters, offset: 1 }, semantic);
  assert.equal(first.total, 2);
  assert.equal(first.byCategory.STANDARD_METHOD, 2);
  assert.equal(first.hasNext, true);
  assert.equal(second.hasNext, false);
  assert.deepEqual([first.items[0].id, second.items[0].id], ['kc-a6-03a', 'kc-a6-08']);
  assert.deepEqual(second.retrieval?.semanticOnlyIds, ['kc-a6-08']);
  assert.equal(queryKnowledgeCenter({ ...filters, part: '117' }, semantic).total, 0);
});

test('KC-00E 缺模型、推理失败和精确条款均不污染关键词结果', async () => {
  const { createKnowledgeSemanticSearch } = await import('../src/modules/knowledge/knowledgeHybridSearch');
  const { items } = getKnowledgeCatalog();
  let calls = 0;
  const embed = async () => { calls++; throw new Error('test inference failure'); };
  const missing = createKnowledgeSemanticSearch({ isAvailable: () => false, embed });
  const failed = createKnowledgeSemanticSearch({ isAvailable: () => true, embed });
  const q = '过敏原';
  const fallback = await missing(items, { q });
  assert.deepEqual(fallback, { status: 'fallback' });
  assert.equal(calls, 0);
  const { retrieval, ...result } = queryKnowledgeCenter({ q }, fallback);
  assert.deepEqual(result, queryKnowledgeCenter({ q }));
  assert.deepEqual(retrieval, { mode: 'fallback', semanticOnlyIds: [] });
  for (const [locator, id] of [['117.130', 'cfr-117-117.130'], ['２１ CFR § 117.130(a)', 'cfr-117-117.130'], ['9 CFR §417.2(e)', 'cfr-417-417.2']]) {
    const state = await failed(items, { q: locator });
    assert.deepEqual(state, { status: 'not-requested' });
    assert.equal(queryKnowledgeCenter({ q: locator }, state).items[0]?.id, id);
  }
  assert.equal(queryKnowledgeCenter({ q: '21 CFR §417.2', regime: 'FSIS' }).total, 0);
  assert.equal(calls, 0);
  assert.deepEqual(await failed(items, { q }), { status: 'fallback' });
  assert.equal(calls, 1);
});

test('KC-00E 本地真模型：鲜叶找通用参考，金检找证据链，不把错物料当命中', async () => {
  const { retrieveKnowledgeSemantics } = await import('../src/modules/knowledge/knowledgeHybridSearch');
  const { items } = getKnowledgeCatalog();
  const run = async (q: string, regime?: string) => {
    const query = { q, regime };
    const semantic = await retrieveKnowledgeSemantics(items, query);
    assert.equal(semantic.status, 'hybrid', q);
    return queryKnowledgeCenter(query, semantic);
  };
  for (const q of ['原料鲜茶叶', '未杀菌的鲜茶叶，验收时要看什么？', '采下来的茶叶到厂收货前，要查供应商哪些资料？', '刚摘下来的茶树叶子，到厂后怎样查农残？']) {
    const result = await run(q);
    assert.ok(result.items.some(i => i.id === 'ctrl-basis-RECEIVE'), q);
    assert.ok(result.items.every(i => i.id === 'ctrl-basis-RECEIVE' || i.id === 'ctrl-basis-SUPPLIER' || i.id === 'pchf-ch3-24-3.4.1.1'), q);
    assert.equal(result.retrieval?.semanticOnlyIds.length, result.total, q);
  }
  assert.equal((await run('刚摘下来的茶树叶子，到厂后怎样查农残？', 'FDA')).items[0]?.id, 'pchf-ch3-24-3.4.1.1');
  assert.equal((await run('鲜茶叶如何验收？', 'FSIS')).total, 0);
  assert.equal((await run('齿轮磨损掉下来的碎屑，机器报警后还要确认什么？')).items[0]?.id, 'kc-r02');
  assert.ok(!(await run('烤过的花生仁，收货时还用看黄曲霉毒素吗？')).items.some(i => i.id === 'kc-r01'));
  assert.equal((await run('今天北京天气怎么样？')).total, 0);
});

test('KC-00F 生花生仁：区分未确认、交付状态冲突和供方批次资料待核', async () => {
  const { assessKnowledgeApplicability: assess, getPracticeChain } = await import('../src/domain/knowledge/knowledgeApplicability');
  const item = getKnowledgeItemDetail('kc-r01')!;
  const chain = getPracticeChain(item);
  const pending = assess(item.id, chain);
  assert.equal(pending.status, 'needs-facts');
  assert.deepEqual(pending.factGaps.map(row => row.id), ['fda-scope', 'material', 'storage', 'receiving']);
  const facts = { 'fda-scope': 'yes', material: 'raw-kernel', storage: 'ambient', receiving: 'yes' };
  for (const change of [{ material: 'other' }, { storage: 'other' }, { 'fda-scope': 'no' }, { receiving: 'no' }]) {
    const result = assess(item.id, chain, { facts: { ...facts, ...change }, evidence: { 'supplier-lot-review': 'provided' } });
    assert.equal(result.status, 'out-of-scope');
    assert.equal(result.conflicts[0]?.id, Object.keys(change)[0]);
    assert.deepEqual(result.evidenceGaps, []);
    assert.deepEqual(result.suppliedEvidence, []);
  }
  assert.deepEqual(assess(item.id, chain, { facts }).evidenceGaps, [{ id: 'supplier-lot-review', state: 'unreviewed' }]);
  assert.equal(assess(item.id, chain, { facts: { ...facts, material: 'legacy/unknown' } }).status, 'needs-facts');
});

test('KC-00F 串联金检逐点核查：报警不补剔除，剔除不补隔离，齐备也只进入复核', async () => {
  const { assessKnowledgeApplicability: assess, getPracticeChain } = await import('../src/domain/knowledge/knowledgeApplicability');
  const item = getKnowledgeItemDetail('kc-r02')!;
  const chain = getPracticeChain(item);
  const facts = { 'wear-path': 'yes', target: 'metal', detector: 'yes' };
  const review = (evidence: Parameters<typeof assess>[2]) => assess(item.id, chain, evidence);
  assert.equal(review({ facts: { ...facts, target: '' } }).status, 'needs-facts');
  assert.equal(review({ facts: { ...facts, target: 'other' } }).status, 'out-of-scope');
  assert.equal(review({ facts: { ...facts, detector: 'no' } }).status, 'out-of-scope');
  const alarmOnly = review({ facts, evidence: { alarm: 'provided' } });
  assert.equal(alarmOnly.evidenceGaps.length, 3);
  assert.deepEqual(alarmOnly.suppliedEvidence, []);
  assert.deepEqual(review({ facts, evidence: { detection: 'provided', 'reject-or-stop': 'provided', 'hold-and-trace': 'missing' } }).evidenceGaps, [{ id: 'hold-and-trace', state: 'missing' }]);
  assert.equal(review({ facts, evidence: { detection: 'provided', 'reject-or-stop': 'provided', 'hold-and-trace': 'provided' } }).status, 'ready-for-review');
  assert.equal(assess('kc-a6-05', undefined, { facts }).status, 'unassessed');
});

test('KC-00F 覆盖不足与模型结果分离，不把通用卡、无结果说成现场结论', async () => {
  const { knowledgeCoverageNotice } = await import('../src/domain/knowledge/knowledgeApplicability');
  const { mentionsFreshTea } = await import('../src/modules/knowledge/knowledgeHybridSearch');
  for (const q of ['原料鲜茶叶', '刚摘下来的茶树叶子怎么查农残？']) {
    assert.ok(mentionsFreshTea(q));
    assert.match(knowledgeCoverageNotice({ total: 2, freshTea: mentionsFreshTea(q) })!, /没有鲜茶叶专项/);
  }
  assert.equal(mentionsFreshTea('采购干茶叶或速溶茶粉'), false);
  assert.match(knowledgeCoverageNotice({ total: 0, freshTea: false })!, /未召回不等于没有危害/);
  assert.equal(knowledgeCoverageNotice({ total: 1, freshTea: false }), undefined);
});

test('KC-00G 专业查询回归集', async (t) => {
  const { retrieveKnowledgeSemantics, mentionsFreshTea, isLocatorQuery } = await import('../src/modules/knowledge/knowledgeHybridSearch');
  const { knowledgeCoverageNotice } = await import('../src/domain/knowledge/knowledgeApplicability');
  const { items } = getKnowledgeCatalog();
  assert.equal(new Set(knowledgeQueryCases.map(row => row.id)).size, knowledgeQueryCases.length);
  for (const row of knowledgeQueryCases) {
    await t.test(`${row.id} ${row.intent}`, async () => {
      const query = { ...row.query, limit: 50 };
      const semantic = await retrieveKnowledgeSemantics(items, query);
      const result = queryKnowledgeCenter(query, semantic);
      assert.equal(result.retrieval?.mode, row.mode ?? 'hybrid', query.q);
      const ids = result.items.map(item => item.id);
      assert.equal(new Set(ids).size, ids.length);
      if (query.regime) assert.ok(result.items.every(item => item.regimes.some(value => value === query.regime)));
      if (row.first) assert.equal(ids[0], row.first);
      if (row.empty) assert.equal(result.total, 0);
      if (row.allKind) assert.ok(result.items.every(item => row.allKind!.includes(String(item.meta.kind))));
      if (row.top) {
        assert.ok(ids.slice(0, row.top.within).includes(row.top.id), `${query.q}: ${ids.join(', ')}`);
        assert.equal(result.retrieval?.semanticOnlyIds.includes(row.top.id), row.top.via === 'semantic');
      }
      for (const forbidden of row.forbidden ?? []) assert.ok(!ids.includes(forbidden), forbidden);
      assert.equal(result.items.some(item => 'paragraphs' in item), false);
      if (row.coverage) {
        assert.equal(isLocatorQuery(query.q), false);
        const notice = knowledgeCoverageNotice({ total: result.total, freshTea: mentionsFreshTea(query.q) });
        assert.match(notice ?? '', row.coverage === 'fresh-tea' ? /没有鲜茶叶专项/ : /未召回不等于没有危害/);
      }
    });
  }
});

test('KC-27：水产品指南全文快照 JSON 来源锁定（36 单元 / 553 页 / 528 段）', () => {
  const raw = fs.readFileSync(path.join(process.cwd(), 'src/modules/knowledge/data/seafoodGuideKnowledge.json'), 'utf8');
  const data = JSON.parse(raw) as {
    version: string;
    snapshotDate: string;
    pdfFile: string;
    pdfSha256: string;
    textSha256: string;
    pageCount: number;
    guideUrl: string;
    units: { id: string; code: string; order: number; kind: string; pageCount: number; firstPage: number; lastPage: number; paragraphCount: number; methodNoteZh: string; keywordsZh: string[]; cfrAnchors: string[]; itemId: string }[];
    sections: { id: string; unitId: string; unitCode: string; pdfPageStart: number; pdfPageEnd: number; paragraphs: string[]; titleZh: string; titleEn: string }[];
  };
  assert.equal(data.pdfFile, 'guide-Seafood-202206.pdf');
  assert.equal(data.pdfSha256, '28d166877548f821004ef76cdc5dcd139402c4ced9f9f1bd4407ba3dc301765c');
  assert.equal(data.textSha256, '733ea4bc57bd504217799b3096fd37e7791656214f25d81d3ab3823f4dedc8b3');
  assert.equal(data.pageCount, 553);
  assert.ok(data.guideUrl.startsWith('https://www.fda.gov/'), 'guide URL must be official fda.gov');
  assert.equal(data.units.length, 36);
  assert.equal(data.sections.length, 36);
  assert.deepEqual(
    data.units.map((u) => u.code),
    ['INTRO', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12', 'C13', 'C14', 'C15', 'C16', 'C17', 'C18', 'C19', 'C20', 'C21', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'AD1', 'AD2'],
  );
  assert.equal(data.units.reduce((a, u) => a + u.pageCount, 0), 553);
  assert.equal(data.sections.reduce((a, s) => a + s.paragraphs.length, 0), 528);
  for (const u of data.units) {
    assert.ok(u.methodNoteZh.length > 10, `unit ${u.code} missing zh method note`);
    assert.ok(u.keywordsZh.length > 0, `unit ${u.code} missing keywords`);
    assert.ok(u.cfrAnchors.length > 0, `unit ${u.code} missing cfr anchors`);
    assert.ok(u.firstPage >= 1 && u.lastPage <= 553 && u.lastPage >= u.firstPage, `unit ${u.code} page span`);
    assert.equal(u.itemId, `seafood-guide-${u.id.toLowerCase()}`);
  }
  for (const s of data.sections) {
    assert.ok(s.titleZh.length > 2 && s.titleEn.length > 2);
    assert.ok(s.paragraphs.length > 0, `empty paragraphs in ${s.id}`);
    assert.ok(s.paragraphs.every((p) => p.startsWith('[PDF p.')), `every paragraph block must carry PDF page tag (${s.id})`);
    assert.ok(s.pdfPageStart >= 1 && s.pdfPageEnd >= s.pdfPageStart && s.pdfPageEnd <= 553, `${s.id} page span`);
    assert.ok(s.paragraphs.every((p) => p.trim().length > 0));
  }
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts/build-seafood-guide-knowledge.ts'), 'utf8');
  assert.ok(script.includes('SHA-256 mismatch'));
  assert.ok(script.includes('seafood.textHash'));
  assert.ok(!script.includes('Date.now'), 'reproducible build must not embed runtime clock');
});

test('KC-28：水产品指南全文条目接入主目录，列表剥离正文、详情返回带页码全文并与 21 CFR 123 隔离', () => {
  const tree = getSeafoodGuideTree();
  assert.equal(tree.units.length, 36);
  assert.equal(tree.totalSections, 36);
  assert.equal(tree.totalPdfPages, 553);
  assert.equal(tree.totalParagraphs, 528);
  assert.equal(tree.pageCount, 553);
  assert.equal(tree.pdfSha256, '28d166877548f821004ef76cdc5dcd139402c4ced9f9f1bd4407ba3dc301765c');
  assert.equal(tree.textSha256, '733ea4bc57bd504217799b3096fd37e7791656214f25d81d3ab3823f4dedc8b3');
  for (const u of tree.units) {
    assert.equal(u.sections.length, 1, `${u.code} should have exactly one full-text section`);
    assert.equal(u.sections[0].id, u.itemId);
  }

  const list = queryKnowledgeCenter({ kind: 'FDA_SEAFOOD_GUIDE_SECTION', limit: 50, offset: 0 });
  assert.equal(list.total, 36);
  assert.equal(list.items.length, 36);
  assert.ok(list.items.every((i) => !('paragraphs' in i)));
  assert.ok(list.items.every((i) => i.hasFullText && i.contentNature === 'NON_BINDING_GUIDE' && !i.isRegulationText));
  assert.ok(list.items.every((i) => i.meta?.kind === 'FDA_SEAFOOD_GUIDE_SECTION'));
  assert.ok(list.items.every((i) => !i.part), 'guide full text must not carry part filter');
  const orders = list.items.map((i) => Number(i.meta?.unitOrder));
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b));
  assert.equal(orders[0], 1);
  assert.equal(list.items[0].id, 'seafood-guide-intro');

  // 每个章节锚点都能在目录中找到对应 21 CFR 123 法规正文条目
  const { items } = getKnowledgeCatalog();
  const ids = new Set(items.map((i) => i.id));
  for (const u of tree.units) {
    for (const a of u.cfrAnchors) assert.ok(ids.has(`cfr-123-${a}`), `missing 21 CFR §${a} for ${u.code}`);
  }

  const det = getKnowledgeItemDetail('seafood-guide-c11')!;
  assert.ok(det);
  assert.equal(det.paragraphs?.length, 45);
  assert.ok(det.paragraphs![0].startsWith('[PDF p.214]'));
  assert.equal(det.meta.fullTextSearch, true);
  assert.ok(det.scopeNote.includes('非约束'));

  // 指南全文与 21 CFR Part 123 法规正文严格隔离、原有计数口径不变
  assert.equal(queryKnowledgeCenter({ part: '123', category: 'REGULATION_TEXT', limit: 50, offset: 0 }).total, 13);
  const p123 = queryKnowledgeCenter({ part: '123', limit: 50, offset: 0 });
  assert.ok(p123.items.every((i) => !String(i.meta?.kind ?? '').startsWith('FDA_SEAFOOD')));
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_OVERVIEW', limit: 10, offset: 0 }).total, 4);
  assert.equal(queryKnowledgeCenter({ kind: 'SEAFOOD_MATRIX_ROW', limit: 1, offset: 0 }).total, 1028);
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_HAZARD_REF', limit: 1, offset: 0 }).total, 27);

  const card = getKnowledgeItemDetail('guide-seafood-overview')!;
  assert.equal(card.meta.seafoodGuideReader, true);
  assert.equal(card.hasFullText, false);
  assert.ok(card.summary.includes('36 个单元') && card.summary.includes('553 页'));
  assert.ok(card.version?.includes('fulltext'));
  assert.ok(card.meta.unitCount === 36 && card.meta.pdfPageCount === 553);

  // 前端阅读器与接口路由就位
  const comp = fs.readFileSync(path.join(process.cwd(), 'src/components/KnowledgeCenter.tsx'), 'utf8');
  assert.ok(comp.includes('SeafoodGuideBrowseView') && comp.includes('seafoodTree=1') && comp.includes('FDA_SEAFOOD_GUIDE_SECTION'));
  const view = fs.readFileSync(path.join(process.cwd(), 'src/components/SeafoodGuideViews.tsx'), 'utf8');
  assert.ok(view.includes('非约束') && view.includes('21 CFR 123') && !view.includes('JSON.stringify(meta'));
  const api = fs.readFileSync(path.join(process.cwd(), 'src/app/api/knowledge/catalog/route.ts'), 'utf8');
  assert.ok(api.includes('seafoodTree') && api.includes('getSeafoodGuideTree'));
});

test('KC-29：水产品指南跨单元全文检索命中仅出现在英文正文的术语（氯霉素、副溶血性弧菌、异尖线虫等）', () => {
  const hits = (q: string, kind = 'FDA_SEAFOOD_GUIDE_SECTION') => queryKnowledgeCenter({ q, kind, limit: 50, offset: 0 });
  const chlor = hits('chloramphenicol');
  assert.ok(chlor.total > 0);
  assert.ok(chlor.items.some((i) => i.id === 'seafood-guide-c11'), 'C11 aquaculture drugs should hit chloramphenicol');
  const vibrio = hits('Vibrio parahaemolyticus');
  assert.ok(vibrio.items.some((i) => i.id === 'seafood-guide-c4'), 'C4 should hit Vibrio parahaemolyticus');
  const anisakis = hits('Anisakis');
  assert.equal(anisakis.items[0]?.id, 'seafood-guide-c5');
  const saxitoxin = hits('saxitoxin');
  assert.ok(saxitoxin.items.some((i) => i.id === 'seafood-guide-c6'));
  const chloramine = hits('Chloramine-T');
  assert.ok(chloramine.items.some((i) => i.id === 'seafood-guide-c11'));

  // 中文危害关键词（关键词标注）同样可定位单元
  const zh = hits('水产养殖用药');
  assert.ok(zh.items.some((i) => i.id === 'seafood-guide-c11'));
  const mer = hits('甲基汞');
  assert.ok(mer.items.some((i) => i.id === 'seafood-guide-c10'));

  // 全库检索命中该单元，且可回到阅读视图（列表不携带正文）
  const all = queryKnowledgeCenter({ q: 'chloramphenicol', limit: 50, offset: 0 });
  const c11 = all.items.find((i) => i.id === 'seafood-guide-c11');
  assert.ok(c11, 'global search should surface seafood C11');
  assert.equal('paragraphs' in c11!, false);
});

test('KC-30：FSIS 2018-03 肉禽指南全文快照 JSON 来源锁定（8 单元 / 66 页 / 66 段）', () => {
  const raw = fs.readFileSync(path.join(process.cwd(), 'src/modules/knowledge/data/fsisGuideKnowledge.json'), 'utf8');
  const data = JSON.parse(raw) as {
    version: string;
    snapshotDate: string;
    pdfFile: string;
    pdfSha256: string;
    textSha256: string;
    indexSha256: string;
    pageCount: number;
    guideUrl: string;
    units: { id: string; code: string; order: number; kind: string; firstPage: number; lastPage: number; pageCount: number; paragraphCount: number; methodNoteZh: string; keywordsZh: string[]; cfrAnchors: string[]; itemId: string }[];
    sections: { id: string; unitId: string; unitCode: string; pdfPageStart: number; pdfPageEnd: number; paragraphs: string[]; titleZh: string; titleEn: string }[];
  };
  assert.equal(data.version, 'fulltext 2026-12-31.1');
  assert.equal(data.snapshotDate, '2026-12-31');
  assert.equal(data.pdfFile, 'guide-FSIS-201803.pdf');
  assert.equal(data.pdfSha256, '5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39');
  assert.equal(data.textSha256, '5eecba4a395111eceed283dd1e2f786b54737e40fd2398f63241c64fbed37ed3');
  assert.equal(data.indexSha256, '827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd');
  assert.equal(data.pageCount, 66);
  assert.ok(data.guideUrl.startsWith('https://www.fsis.usda.gov/'), 'guide URL must be official FSIS');
  assert.equal(data.units.length, 8);
  assert.equal(data.sections.length, 8);
  assert.deepEqual(
    data.units.map((u) => u.code),
    ['FRONT', 'GENERAL', 'BEEF', 'SWINE', 'POULTRY', 'PROCESSING', 'GLOSSARY', 'REFERENCES'],
  );
  assert.deepEqual(
    data.units.map((u) => [u.firstPage, u.lastPage]),
    [[1, 5], [6, 6], [7, 14], [15, 24], [25, 33], [34, 58], [59, 62], [63, 66]],
  );
  assert.equal(data.units.reduce((a, u) => a + u.pageCount, 0), 66);
  assert.equal(data.sections.reduce((a, s) => a + s.paragraphs.length, 0), 66);
  for (const u of data.units) {
    assert.ok(u.methodNoteZh.length > 10, `unit ${u.code} missing zh method note`);
    assert.ok(u.keywordsZh.length > 0 && u.cfrAnchors.length > 0, `unit ${u.code} missing keywords/anchors`);
    assert.equal(u.itemId, `fsis-guide-${u.id}`);
    assert.equal(u.pageCount, u.lastPage - u.firstPage + 1);
  }
  for (const s of data.sections) {
    assert.ok(s.titleZh.length > 2 && s.titleEn.length > 2);
    assert.ok(s.paragraphs.length > 0, `empty paragraphs in ${s.id}`);
    assert.ok(s.paragraphs.every((p) => p.startsWith('[PDF p.')), `every paragraph block must carry PDF page tag (${s.id})`);
    assert.ok(s.paragraphs.every((p) => !/Guidance documents lack the force|USDA may not cite, use, or rely/i.test(p)), `repeated page footer must be stripped (${s.id})`);
    assert.ok(s.pdfPageStart >= 1 && s.pdfPageEnd <= 66 && s.pdfPageEnd >= s.pdfPageStart);
  }
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts/build-fsis-guide-knowledge.ts'), 'utf8');
  assert.ok(script.includes('SHA-256 mismatch'));
  assert.ok(script.includes('guide-FSIS-201803.pdf') && script.includes('extract-FS18'));
  assert.ok(!script.includes('Date.now'), 'reproducible build must not embed runtime clock');
});

test('KC-31：FSIS 指南全文条目接入主目录、总览卡修本文案与 9 CFR 416/417 法规隔离', () => {
  const tree = getFsisGuideTree();
  assert.equal(tree.units.length, 8);
  assert.equal(tree.totalSections, 8);
  assert.equal(tree.totalPdfPages, 66);
  assert.equal(tree.totalParagraphs, 66);
  assert.equal(tree.pageCount, 66);
  assert.equal(tree.pdfSha256, '5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39');
  assert.equal(tree.textSha256, '5eecba4a395111eceed283dd1e2f786b54737e40fd2398f63241c64fbed37ed3');
  for (const u of tree.units) {
    assert.equal(u.sections.length, 1, `${u.code} should have exactly one full-text section`);
    assert.equal(u.sections[0].id, u.itemId);
  }

  const list = queryKnowledgeCenter({ kind: 'FSIS_GUIDE_SECTION', limit: 50, offset: 0 });
  assert.equal(list.total, 8);
  assert.equal(list.items.length, 8);
  assert.ok(list.items.every((i) => !('paragraphs' in i)));
  assert.ok(list.items.every((i) => i.hasFullText && i.contentNature === 'NON_BINDING_GUIDE' && !i.isRegulationText));
  assert.ok(list.items.every((i) => i.regimes.includes('FSIS') && !i.part));
  assert.ok(list.items.every((i) => i.meta?.kind === 'FSIS_GUIDE_SECTION'));
  assert.deepEqual(list.items.map((i) => Number(i.meta?.unitOrder)), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(list.items[0].id, 'fsis-guide-front');
  assert.equal(shortScopeLabel(list.items[0]), 'FSIS 肉禽指南（非约束）');
  assert.ok(shortScopeLabel(list.items[0]).length <= 20);

  // 每个对照锚点都能在目录中找到 9 CFR 416/417 法规正文条目
  const { items } = getKnowledgeCatalog();
  const ids = new Set(items.map((i) => i.id));
  for (const u of tree.units) {
    for (const a of u.cfrAnchors) {
      const part = a.startsWith('416.') ? '416' : '417';
      assert.ok(ids.has(`cfr-${part}-${a}`), `missing 9 CFR §${a} for ${u.code}`);
    }
  }

  const det = getKnowledgeItemDetail('fsis-guide-beef')!;
  assert.ok(det);
  assert.equal(det.paragraphs?.length, 8);
  assert.ok(det.paragraphs![0].startsWith('[PDF p.7]'));
  assert.equal(det.meta.fullTextSearch, true);
  assert.ok(det.scopeNote.includes('非约束') && det.scopeNote.includes('9 CFR Part 416 / 417'));
  assert.ok(det.authority.includes('非约束'));

  // 指南全文与 9 CFR Part 416/417 法规正文严格隔离、原有计数口径不变
  assert.equal(queryKnowledgeCenter({ part: '417', category: 'REGULATION_TEXT', limit: 50, offset: 0 }).total, 8);
  assert.equal(queryKnowledgeCenter({ part: '417', limit: 50, offset: 0 }).total, 8);
  assert.equal(queryKnowledgeCenter({ part: '416', category: 'REGULATION_TEXT', limit: 50, offset: 0 }).total, 13);
  const p417 = queryKnowledgeCenter({ part: '417', limit: 50, offset: 0 });
  assert.ok(p417.items.every((i) => i.isRegulationText && i.hasFullText && !String(i.meta?.kind ?? '').startsWith('FSIS_GUIDE')));
  assert.equal(queryKnowledgeCenter({ regime: 'FSIS', limit: 50, offset: 0 }).total, 235);
  assert.equal(queryKnowledgeCenter({ kind: 'FSIS_STEP', limit: 1, offset: 0 }).total, 47);
  assert.equal(queryKnowledgeCenter({ kind: 'FSIS_HAZARD_ROW', limit: 1, offset: 0 }).total, 145);
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_HAZARD_REF', limit: 1, offset: 0 }).total, 27);
  assert.equal(queryKnowledgeCenter({ kind: 'GUIDE_OVERVIEW', limit: 10, offset: 0 }).total, 4);

  // 总览卡已写清 47 组 / 145 行 / 235 问与全文边界
  const card = getKnowledgeItemDetail('guide-fsis-2018-overview')!;
  assert.equal(card.meta.fsisGuideReader, true);
  assert.equal(card.hasFullText, false);
  assert.equal(card.meta.matrixGroups, 47);
  assert.equal(card.meta.matrixRows, 145);
  assert.equal(card.meta.verificationQuestions, 235);
  assert.equal(card.meta.generalQuestions, 11);
  assert.equal(card.meta.productCategories, 8);
  assert.equal(card.meta.fullTextPages, 66);
  assert.equal(card.meta.fullTextUnits, 8);
  assert.ok(card.summary.includes('47 个工序组') && card.summary.includes('145 行') && card.summary.includes('235 条') && card.summary.includes('66 页'));
  assert.ok(card.scopeNote.includes('非约束性') && card.scopeNote.includes('9 CFR Part 416 / 417') && card.scopeNote.includes('No common hazard'));
  assert.ok(card.version?.includes('fulltext'));
  assert.ok(card.keywords.includes('145 行') && card.keywords.includes('235 条问题'));

  // 前端阅读器与接口路由就位
  const comp = fs.readFileSync(path.join(process.cwd(), 'src/components/KnowledgeCenter.tsx'), 'utf8');
  assert.ok(comp.includes('FsisGuideBrowseView') && comp.includes('fsisTree=1') && comp.includes('FSIS_GUIDE_SECTION'));
  const view = fs.readFileSync(path.join(process.cwd(), 'src/components/FsisGuideViews.tsx'), 'utf8');
  assert.ok(view.includes('非约束') && view.includes('9 CFR') && view.includes('47 组 / 145 行') && !view.includes('JSON.stringify(meta'));
  const api = fs.readFileSync(path.join(process.cwd(), 'src/app/api/knowledge/catalog/route.ts'), 'utf8');
  assert.ok(api.includes('fsisTree') && api.includes('getFsisGuideTree'));
});

test('KC-32：FSIS 指南跨单元全文检索命中英文正文术语与中文关键词', () => {
  const hits = (q: string) => queryKnowledgeCenter({ q, kind: 'FSIS_GUIDE_SECTION', limit: 50, offset: 0 });
  const trich = hits('Trichinella spiralis');
  assert.ok(trich.items.some((i) => i.id === 'fsis-guide-swine'), 'swine unit should hit Trichinella spiralis');
  const campy = hits('Campylobacter');
  assert.ok(campy.items.some((i) => i.id === 'fsis-guide-poultry'));
  const listeria = hits('Listeria monocytogenes');
  assert.ok(listeria.items.some((i) => i.id === 'fsis-guide-processing'));
  assert.ok(listeria.items.some((i) => i.id === 'fsis-guide-glossary'));
  const degree = hits('degree hours');
  assert.equal(degree.items[0]?.id, 'fsis-guide-glossary');
  const directive = hits('FSIS Directive 5000.6');
  assert.ok(directive.items.some((i) => i.id === 'fsis-guide-front'));
  const metal = hits('metal detector');
  assert.ok(metal.items.some((i) => i.id === 'fsis-guide-processing'));
  const shiga = hits('Shiga toxin');
  assert.ok(shiga.items.some((i) => i.id === 'fsis-guide-glossary'));

  // 中文危害关键词同样可定位对应单元
  const zhSwine = hits('旋毛虫');
  assert.ok(zhSwine.items.some((i) => i.id === 'fsis-guide-swine'));
  const zhGloss = hits('术语表');
  assert.ok(zhGloss.items.some((i) => i.id === 'fsis-guide-glossary'));

  // 全库检索命中该单元，且列表不携带原文
  const global = queryKnowledgeCenter({ q: 'Trichinella', limit: 50, offset: 0 });
  const hit = global.items.find((i) => i.id === 'fsis-guide-swine');
  assert.ok(hit, 'global search should surface FSIS swine unit');
  assert.equal('paragraphs' in hit!, false);
});

test('KC-33：9 CFR Part 417（8 节）与 21 CFR Part 123（13 节）英文标题与逐段正文和官方 XML 零差异', () => {
  const { items } = getKnowledgeCatalog();
  for (const [part, expected] of [['417', 8], ['123', 13]] as const) {
    const xml = fs.readFileSync(path.join(process.cwd(), 'benchmark/m0/sources', `${part}-2026-12-16.xml`), 'utf8');
    const oracle = parseXmlOracle(xml);
    assert.equal(oracle.length, expected, `part ${part} section count in XML`);
    for (const row of oracle) {
      const item = items.find((i) => i.id === `cfr-${part}-${row.num}`);
      assert.ok(item, `缺少 cfr-${part}-${row.num}`);
      assert.equal(item.hasFullText, true, `§${row.num} hasFullText`);
      assert.equal(item.isRegulationText, true, `§${row.num} isRegulationText`);
      assert.equal(item.contentNature, 'OFFICIAL_ECFR_TEXT', `§${row.num} contentNature`);
      assert.equal(item.paragraphs?.length, row.paragraphs.length, `§${row.num} 段落数`);
      assert.deepEqual(item.paragraphs, row.paragraphs, `§${row.num} 正文逐字一致`);
      assert.equal(item.subtitle, row.headingEn, `§${row.num} 英文标题`);
      assert.ok(item.summary.length >= 10, `§${row.num} 中文要点`);
    }
  }
});
