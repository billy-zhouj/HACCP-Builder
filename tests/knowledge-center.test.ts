import test from 'node:test';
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
      if (i.meta?.kind === 'FDA_PCHF_SECTION') {
        // FDA website content is public domain; full-text snapshot is allowed ONLY with non-binding draft status flagged.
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
  assert.equal(items.filter((item) => item.contentNature === 'PRACTICE_RELATION').length, 3);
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
