// Server-side aggregation of existing, traceable knowledge assets into one unified catalog.
// Read-only over src/lib locked modules: never mutates them and never adds new files under src/lib.
import {
  cfrHaccpRules,
  cfrKnowledgeMeta,
  cfrPartMetas,
  cfrSections,
} from '@/modules/screening/cfrHaccpRules';
import extraCfrData from './data/cfrExtraKnowledge.json';
import { foodMaterialVariants } from './foodMaterialTaxonomy';
import fdaPchfGuideData from './data/fdaPchfGuideKnowledge.json';
import seafoodGuideData from './data/seafoodGuideKnowledge.json';
import fsisGuideData from './data/fsisGuideKnowledge.json';
import app1MatrixJson from './data/app1HazardMatrix.json';
import fsisMatrixJson from './data/fsisHazardMatrix.json';
import seafoodMatrixData from '@/modules/screening/data/seafoodGuideMatrix.json';
import { checks as m0bChecks, sources as m0bSourcesMeta } from '@/lib/m0b';
import { gbEffects, snapshots as m0bSnapshots } from '@/lib/m0bSources';
import { prpProfiles, reviewPolicy } from '@/lib/prpDictionary';
import { basisCards } from '@/lib/controlBasis';
import { controlTerms } from '@/lib/controlTerms';
import { catalog as hazardCatalog, fdaFull, references, codex75, guideIntact } from '@/lib/hazardKnowledge';
import { seafood, seafoodSections } from '@/lib/seafoodGuide';
import {
  CONTENT_NATURE_LABELS,
  knowledgeCategoryLabels,
  knowledgeRegimeLabels,
  type ContentNature,
  type PracticeChain,
  type KnowledgeCategory,
  type KnowledgeItem,
  type KnowledgeRegime,
  type KnowledgeQuery,
  type KnowledgeSearchResult,
  type KnowledgeSemanticSearch,
  searchKnowledgeCatalog,
  buildRegulationSectionTree,
  type RegulationTreeNode,
  type PchfGuideTreePayload,
  type SeafoodGuideTreePayload,
  type FsisGuideTreePayload,
  type App1MatrixPayload,
  type FsisMatrixPayload,
} from '@/domain/knowledge/knowledgeCatalog';

export interface RegulationPartCardMeta {
  part: string;
  cfrTitle: string;
  titleEn: string;
  titleZh: string;
  authority: string;
  scopeZh: string;
  url: string;
  sha256: string;
  snapshotDates: string[];
  sectionCount: number;
}

const LEGACY_PART_SCOPE_ZH: Record<string, string> = {
  '123': '适用于输美水产品加工（鱼类及渔业产品 HACCP），含进口水产品与双壳贝类/熏制产品专项要求；与 21 CFR Part 117 的衔接按 §123.5 核对。',
  '120': '适用于作为饮料或饮料配料销售或使用的果汁加工（含 5-log 病原菌削减）；与 21 CFR Part 117 的衔接按 §120.5 核对。',
  '417': '仅适用于 USDA FSIS 管辖的官方肉、禽及蛋制品企业 HACCP；须与 9 CFR Part 416（SSOP）及 Part 430/381 等性能标准配合核对。',
};

const SEAFOOD_GUIDE_URL =
  'https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-fish-and-fishery-products-hazards-and-controls';

const SECTION_LABEL_BY_ID = new Map(seafoodSections.map((s) => [s.id, s.label]));

function buildRegulationItems(): { items: KnowledgeItem[]; partsMeta: RegulationPartCardMeta[] } {
  const items: KnowledgeItem[] = [];
  const partsMeta: RegulationPartCardMeta[] = [];
  const openstdNote = '';

  for (const m of cfrPartMetas) {
    const scopeZh = LEGACY_PART_SCOPE_ZH[m.part] ?? '';
    partsMeta.push({
      part: m.part,
      cfrTitle: m.cfrTitle,
      titleEn: m.titleEn,
      titleZh: m.titleZh,
      authority: m.authority,
      scopeZh,
      url: m.url,
      sha256: m.sha256,
      snapshotDates: [...m.snapshotDates],
      sectionCount: m.sectionCount,
    });
    items.push(
      makeItem({
        id: `reg-overview-${m.part}`,
        category: 'REGULATION_TEXT',
        regimes: [m.authority.startsWith('FDA') ? 'FDA' : 'FSIS'],
        part: undefined,
        citation: m.cfrTitle,
        title: m.titleZh,
        subtitle: `${m.authority} · 共收录 ${m.sectionCount} 个条款官方英文全文`,
        authority: m.authority,
        scopeNote: scopeZh,
        contentNature: 'CLAUSE_LOCATOR_METHOD',
        isRegulationText: false,
        summary: `本法规已收录 ${m.sectionCount} 个条款的官方英文全文（eCFR 时点快照 ${m.snapshotDates.join('、')}，SHA-256 锁定）。点击上方法规部按钮 ${m.cfrTitle} 浏览全部条款，或输入条款号（如 ${m.part === '123' ? '123.6' : m.part === '120' ? '120.24' : '417.2'}）直接定位。${openstdNote}`,
        sourceUrl: m.url,
        sourceLabel: '官方现行 eCFR 文本入口（请核对最新修订）',
        sha256: m.sha256,
        snapshotDates: [...m.snapshotDates],
        version: cfrKnowledgeMeta.version,
        hasFullText: false,
        keywords: [m.part, m.cfrTitle, m.titleEn, m.titleZh, '法规 全文', m.authority],
        meta: { kind: 'REGULATION_OVERVIEW' },
      }),
    );
  }

  for (const m of extraCfrData.parts) {
    partsMeta.push({
      part: m.part,
      cfrTitle: m.cfrTitle,
      titleEn: m.titleEn,
      titleZh: m.titleZh,
      authority: m.authority,
      scopeZh: m.scopeZh,
      url: m.url,
      sha256: m.sha256,
      snapshotDates: [...m.snapshotDates],
      sectionCount: m.sectionCount,
    });
    items.push(
      makeItem({
        id: `reg-overview-${m.part}`,
        category: 'REGULATION_TEXT',
        regimes: [m.authority.startsWith('FDA') ? 'FDA' : 'FSIS'],
        citation: m.cfrTitle,
        title: m.titleZh,
        subtitle: `${m.authority} · 共收录 ${m.sectionCount} 个条款官方英文全文`,
        authority: m.authority,
        scopeNote: m.scopeZh,
        contentNature: 'CLAUSE_LOCATOR_METHOD',
        isRegulationText: false,
        summary: `本法规已收录 ${m.sectionCount} 个条款的官方英文全文（eCFR 时点快照 ${m.snapshotDates.join('、')}，SHA-256 锁定）。点击上方法规部按钮 ${m.cfrTitle} 浏览全部条款，或输入条款号（如 ${m.part === '117' ? '117.130' : '416.13'}）直接定位。`,
        sourceUrl: m.url,
        sourceLabel: '官方现行 eCFR 文本入口（请核对最新修订）',
        sha256: m.sha256,
        snapshotDates: [...m.snapshotDates],
        version: extraCfrData.version,
        hasFullText: false,
        keywords: [m.part, m.cfrTitle, m.titleEn, m.titleZh, '法规 全文', m.authority, 'PCHF', 'cGMP', 'SSOP'],
        meta: { kind: 'REGULATION_OVERVIEW' },
      }),
    );
  }

  const allSections = [
    ...cfrSections.map((s) => ({
      ...s,
      headingEn: s.headingEn.replace(/^§\s*\d+\.\d+[a-z]?\s*/, '').trim(),
      scopeZh: LEGACY_PART_SCOPE_ZH[s.part] ?? '',
      version: cfrKnowledgeMeta.version,
      url: cfrPartMetas.find((p) => p.part === s.part)?.url ?? '',
      authority: cfrPartMetas.find((p) => p.part === s.part)?.authority ?? '',
      sha256: cfrPartMetas.find((p) => p.part === s.part)?.sha256 ?? '',
      snapshotDates: cfrPartMetas.find((p) => p.part === s.part)?.snapshotDates ?? [],
    })),
    ...extraCfrData.sections.map((s) => {
      const pm = extraCfrData.parts.find((p) => p.part === s.part)!;
      return {
        ...s,
        scopeZh: pm.scopeZh,
        version: extraCfrData.version,
        url: pm.url,
        authority: pm.authority,
        sha256: pm.sha256,
        snapshotDates: [...pm.snapshotDates] as string[],
      };
    }),
  ];

  for (const s of allSections) {
    const relatedRules =
      s.part === '123' || s.part === '120' || s.part === '417'
        ? cfrHaccpRules
            .filter((r) => r.section === s.num)
            .map((r) => ({ id: r.id, clause: r.clause, title: r.title, need: r.need, hit: r.hit, exception: r.exception }))
        : m0bChecks
            .filter(
              (r) =>
                (s.part === '117' && r.profile === 'FDA') || (s.part === '416' && r.profile === 'FSIS'),
            )
            .filter((r) => r.clause.includes(s.num))
            .map((r) => ({
              id: r.id,
              clause: r.clause,
              title: r.need.join('；'),
              need: r.need,
              hit: r.hit,
              exception: r.exception,
            }));

    const regime: KnowledgeRegime = s.authority.startsWith('FDA') ? 'FDA' : 'FSIS';
    const partTitle = cfrPartMetaLabel(s.part);
    items.push(
      makeItem({
        id: `cfr-${s.part}-${s.num}`,
        category: 'REGULATION_TEXT',
        regimes: [regime],
        part: s.part,
        citation: s.citation,
        title: `§${s.num} ${s.headingZh}`,
        subtitle: s.headingEn,
        authority: s.authority,
        scopeNote: `${partTitle}｜${s.scopeZh}`,
        contentNature: 'OFFICIAL_ECFR_TEXT',
        isRegulationText: true,
        summary: s.summaryZh,
        locator: s.subpartLabelZh ? `${s.citation}（${s.subpartLabelZh}）` : s.citation,
        sourceUrl: s.url,
        sourceLabel: '官方 eCFR 现行文本入口',
        sha256: s.sha256,
        snapshotDates: [...s.snapshotDates],
        version: s.version,
        hasFullText: true,
        paragraphsCount: s.paragraphs.length,
        keywords: [
          s.part,
          `§${s.num}`,
          s.num,
          s.headingEn,
          s.headingZh,
          s.subpartLabelZh,
          ...relatedRules.map((r) => `${r.id} ${r.clause}`),
        ],
        paragraphs: s.paragraphs,
        meta: { kind: 'REGULATION_SECTION', subpart: s.subpart, relatedRules },
      }),
    );
  }

  return { items, partsMeta };
}

function cfrPartMetaLabel(part: string): string {
  const found = cfrPartMetas.find((p) => p.part === part);
  if (found) return found.cfrTitle;
  const extra = extraCfrData.parts.find((p) => p.part === part);
  return extra ? extra.cfrTitle : `21 CFR Part ${part}`;
}

function m0bRuleSummary(r: { need: string[]; hit: string; exception: string }): string {
  return `需核对要点：${r.need.join('、')}。典型缺口提示：${r.hit}。允许的替代/例外说明：${r.exception}。以上为候选核查提示，未经现场证据核实不作符合与否结论。`;
}

function buildStandardMethodItems(): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];
  const gbSnap = m0bSnapshots.find((s) => s.key === 'GB')!;
  const cxcSnap = m0bSnapshots.find((s) => s.key === 'CXC')!;

  items.push(
    makeItem({
      id: 'std-gb-14881-overview',
      category: 'STANDARD_METHOD',
      regimes: ['CN_GB'],
      citation: 'GB 14881-2025',
      title: '食品安全国家标准 食品生产通用卫生规范（GB 14881-2025）',
      subtitle: '2025-09-02 发布，2026-09-02 实施',
      authority: '中国国家标准（食品生产卫生规范）',
      scopeNote: '适用于各类食品生产加工过程的基础卫生要求与方法对标；具体食品类别另有专项规范时需同时核对。标准正式原文请通过官方渠道获取，本卡片不提供标准全文复制。',
      contentNature: 'CLAUSE_LOCATOR_METHOD',
      isRegulationText: false,
      summary: `本知识库提供 GB 14881-2025 的条款效力要点与候选核查规则（含危害分析 6.1.1–6.1.3、清洁消毒与纠偏 8.1.1.3、致敏物质培训与共线 8.4.1–8.4.2 等），用于方法对标和证据提示；不复制受版权保护的标准正文。`,
      sourceUrl: m0bSourcesMeta.GB.url,
      sourceLabel: 'GB 14881-2025 官方公开 PDF 链接（m0b 来源登记）',
      sha256: gbSnap.sha256,
      version: 'GB 14881-2025',
      hasFullText: false,
      keywords: ['GB 14881-2025', 'GB 14881', '食品生产通用卫生规范', '卫生规范', '前提方案', 'GMP', '致敏', '6.1.1', '8.1.1.3', '8.4'],
      meta: { kind: 'STANDARD_OVERVIEW', published: '2025-09-02', effectiveFrom: '2026-09-02', gbEffects, ruleCount: m0bChecks.filter((r) => r.profile === 'GB').length },
    }),
  );

  for (const r of m0bChecks.filter((x) => x.profile === 'GB')) {
    items.push(
      makeItem({
        id: `std-rule-${r.id}`,
        category: 'STANDARD_METHOD',
        regimes: ['CN_GB'],
        citation: `GB 14881-2025 · ${r.clause}`,
        title: `${r.id} 候选核查规则：${r.need.slice(0, 2).join('、')}`,
        subtitle: r.clause,
        authority: '中国 GB 14881-2025（方法规则卡）',
        scopeNote: '方法核查提示卡（条款号与定位真实引用；核查逻辑为系统辅助规则，具体条文措辞请以 GB 14881-2025 正版原文为准）。',
        contentNature: 'CLAUSE_LOCATOR_METHOD',
        isRegulationText: false,
        summary: m0bRuleSummary(r),
        locator: `GB 14881-2025 ${r.clause}`,
        sourceUrl: m0bSourcesMeta.GB.url,
        sourceLabel: '官方公开链接（条款定位核对）',
        version: 'GB 14881-2025',
        hasFullText: false,
        keywords: [r.id, 'GB 14881-2025', r.clause, ...r.need],
        meta: { kind: 'METHOD_RULE', ruleId: r.id, when: r.when, need: r.need, hit: r.hit, exception: r.exception },
      }),
    );
  }

  const gbExtraCards = [
    {
      id: 'std-gb-2760-2024',
      citation: 'GB 2760-2024',
      title: '食品安全国家标准 食品添加剂使用标准（GB 2760-2024）',
      subtitle: '2025-02-08 实施（代替 GB 2760-2014）',
      summary:
        '本知识库在化学危害（添加剂超量/超范围）模板与危害建议中引用 GB 2760-2024 附录 A 表 A.1 最大使用量及附录 E 食品分类定位；同功能防腐剂/抗氧化剂/相同色泽着色剂混合使用时需核对各自用量占比之和不超过 1 的口径。此处提供标准定位与核对方法说明，不附标准全文。',
      keywords: ['GB 2760-2024', '食品添加剂', '使用标准', '最大使用量', '附录 A', '附录 E', '防腐剂', '抗氧化剂'],
    },
    {
      id: 'std-gb-7718-2025',
      citation: 'GB 7718-2025',
      title: '预包装食品标签通则中的致敏物质标示（GB 7718-2025）',
      subtitle: '2027-03-16 在中国境内实施（过渡期安排以主管部门现行规定为准）',
      summary:
        '代码内致敏物质词库与标签核对使用 GB 7718-2025 第 4 章/附录 D 的八类强制标示致敏物质口径（2027-03-16 起强制标示，依据标准问答第三十八条与官方解读）；同时区分国际常见八类/中国八类差异。正式实施时间前的过渡要求请以主管部门现行规定为准；本卡不提供标准正文全文。',
      keywords: ['GB 7718-2025', '标签', '致敏物质', '过敏原', '八类', '强制标示', '2027-03-16'],
    },
    {
      id: 'std-gb-5749-2022',
      citation: 'GB 5749-2022',
      title: '生活饮用水卫生标准（GB 5749-2022）',
      subtitle: '生产用水/SSOP 水质核对引用标准',
      summary:
        '本知识库在饮用水 SSOP 模板与水质核对要点中引用 GB 5749-2022（生活饮用水水质要求定位）。具体检测指标与限值请以官方公布的标准文本为准，本卡不复制标准全文。',
      keywords: ['GB 5749-2022', '饮用水', '生活饮用水', '水质', 'SSOP', '用水安全'],
    },
  ];
  for (const c of gbExtraCards) {
    items.push(
      makeItem({
        id: c.id,
        category: 'STANDARD_METHOD',
        regimes: ['CN_GB'],
        citation: c.citation,
        title: c.title,
        subtitle: c.subtitle,
        authority: '中国食品安全国家标准（条款/应用定位）',
        scopeNote: '标准条款与业务应用定位卡（不含标准原文全文）；正式执行请以主管部门公布的正版标准与现行过渡文件为准。',
        contentNature: 'CLAUSE_LOCATOR_METHOD',
        isRegulationText: false,
        summary: c.summary,
        locator: c.citation,
        sourceUrl: 'https://openstd.samr.gov.cn',
        sourceLabel: '国家标准全文公开系统官方入口（查询正版标准）',
        version: c.citation,
        hasFullText: false,
        keywords: c.keywords,
        meta: { kind: 'STANDARD_OVERVIEW' },
      }),
    );
  }

  items.push(
    makeItem({
      id: 'std-cxc-1-overview',
      category: 'STANDARD_METHOD',
      regimes: ['CODEX_ISO'],
      citation: 'CXC 1-1969 (2022)',
      title: 'Codex 食品卫生总则与 HACCP 体系（CXC 1-1969，2022 修订版）',
      subtitle: 'CAC/RCP 1-1969 的现行代号文本（5 个预备步骤 + 7 项 HACCP 原则）',
      authority: 'FAO / WHO Codex Alimentarius',
      scopeNote: '国际通用食品卫生与 HACCP 方法基准，不按单一国家或单一产品划分；具体法域法规另有强制要求时需同时遵守。原文请通过 FAO/Codex 官方渠道获取。',
      contentNature: 'CLAUSE_LOCATOR_METHOD',
      isRegulationText: false,
      summary: `本知识库按 CXC 1-1969 (2022) 的方法框架设置预备步骤核对（流程图现场核实、危害识别具体化、危害控制组合）与原则 1–7 方法规则（CCP 判定、关键限值确认、监控、纠偏、确认与验证、文件记录），共 ${m0bChecks.filter((r) => r.profile === 'CXC').length} 条 CXC 规则及通用识别规则。以下提供方法卡片与条款/步骤定位，不复制标准全文。`,
      sourceUrl: m0bSourcesMeta.CXC.url,
      sourceLabel: 'FAO 官方文本入口（DOI）',
      locator: 'General Principles of Food Hygiene CXC 1-1969 (2022)',
      sha256: cxcSnap.sha256,
      version: 'CXC 1-1969 (2022)',
      hasFullText: false,
      keywords: ['CXC 1-1969', 'CAC/RCP 1-1969', 'Codex', 'HACCP 七原则', '预备步骤', '国际方法'],
      meta: { kind: 'STANDARD_OVERVIEW' },
    }),
  );

  for (const r of m0bChecks.filter((x) => x.profile === 'CXC')) {
    items.push(
      makeItem({
        id: `std-rule-${r.id}`,
        category: 'STANDARD_METHOD',
        regimes: ['CODEX_ISO'],
        citation: `CXC 1-1969 (2022) · ${r.clause}`,
        title: `${r.id} HACCP 方法规则：${r.need.slice(0, 2).join('、')}`,
        subtitle: r.clause,
        authority: 'Codex CXC 1-1969 (2022)（方法规则卡）',
        scopeNote: '国际 HACCP 方法核对提示卡（条款/步骤定位为对标提示，具体措辞以 FAO 官方文本为准）。',
        contentNature: 'CLAUSE_LOCATOR_METHOD',
        isRegulationText: false,
        summary: m0bRuleSummary(r),
        locator: `CXC 1-1969 (2022) ${r.clause}`,
        sourceUrl: m0bSourcesMeta.CXC.url,
        sourceLabel: 'FAO 官方文本入口（DOI）',
        version: 'CXC 1-1969 (2022)',
        hasFullText: false,
        keywords: [r.id, 'CXC 1-1969', r.clause, ...r.need],
        meta: { kind: 'METHOD_RULE', ruleId: r.id, when: r.when, need: r.need, hit: r.hit, exception: r.exception },
      }),
    );
  }

  // ISO / FSSC method and version navigation card — clause/method pointers only, no copyrighted text.
  items.push(
    makeItem({
      id: 'std-iso-22000-fssc-roadmap',
      category: 'STANDARD_METHOD',
      regimes: ['CODEX_ISO'],
      citation: 'ISO 22000 / ISO 22002-x / FSSC 22000 方法导航',
      title: 'ISO 22000 与 FSSC 22000 现行版本状态及原文获取指引（方法提示，不含标准原文）',
      subtitle: 'ISO 22000:2018（现行本体）· Amd 1:2024 气候行动表述 · FSSC 22000 V7 采用 ISO 22002-x:2025',
      authority: 'ISO / FSSC（方法状态与官方渠道导航）',
      scopeNote: '本条仅为标准版本状态与认证方案时间线的方法提示；ISO、FSSC 及 ISO 22002 系列标准受版权保护，本站不提供原文复制，请通过 ISO / FSSC 官方渠道获取。',
      contentNature: 'AUDIT_PROMPT_CARD',
      isRegulationText: false,
      summary:
        '版本与热点提示：① 现行 ISO 22000 标准本体仍是 ISO 22000:2018（Amd 1:2024 仅补充气候行动相关 PDCA 表述，不构成换版）；第三版尚在 DIS 草案阶段、预计 2027 年发布，DIS 草案不得作为审核依据。② FSSC 22000 V7 于 2026 年 5 月发布并采用 ISO 22002-x:2025 新版前提方案；V6 审核截至 2027-04-30，2027 年 5 月起只按 V7 审核，升级审核窗口为 2027-05 至 2028-04。③ 本站 PRP 审核要点和控制机理卡提供相关条款号与方法提示，正式审核/认证引用请购买核对 ISO/FSSC 正版文本。',
      sourceUrl: 'https://www.iso.org',
      sourceLabel: 'ISO 官方网站（正版标准获取入口）',
      locator: 'ISO 22000:2018 / Amd 1:2024；ISO 22002-1:2025；ISO 22002-100:2025；FSSC 22000 V7',
      version: 'ISO 22000:2018 / FSSC 22000 V7 导航（2026-12 状态说明）',
      hasFullText: false,
      keywords: ['ISO 22000', 'ISO 22000:2018', 'Amd 1:2024', 'ISO 22002', 'ISO 22002-1:2025', 'ISO 22002-100:2025', 'FSSC 22000', 'FSSC V7', 'DIS', '换版', '前提方案', '食品安全管理体系'],
      meta: {
        kind: 'VERSION_GUIDANCE',
        links: [
          { label: 'ISO 官网', url: 'https://www.iso.org' },
          { label: 'FSSC 官网', url: 'https://www.fssc.com' },
        ],
      },
    }),
  );

  return items;
}

function buildPrpItems(): KnowledgeItem[] {
  return prpProfiles.map((p) => {
    const [part, clause] = p.key.split(':');
    const stdTitle = part === '1' ? 'ISO 22002-1:2025' : 'ISO 22002-100:2025';
    const namesText = p.names.join('；');
    return makeItem({
      id: `prp-${p.key.replace(':', '-')}`,
      category: 'PRP_REVIEW',
      regimes: ['CODEX_ISO'],
      citation: `${stdTitle} §${clause}`,
      title: `${stdTitle} §${clause} 前提方案审核提示（${p.scope}）`,
      subtitle: `范围提示：${p.scope}`,
      authority: `${stdTitle}（内部审核提示映射，非标准原文）`,
      scopeNote: '内部审核提示卡：摘自本项目的 PRP 复核词典（注释明确为审核提示而非规范性翻译）。正式审核条款措辞与强制属性请以 ISO 22002 正版标准原文为准。',
      contentNature: 'AUDIT_PROMPT_CARD',
      isRegulationText: false,
      summary: `范围：${p.scope}。证据抽查示例：文件/制度类（${p.evidenceExamples.document}）；执行记录类（${p.evidenceExamples.execution}）；效果/复核类（${p.evidenceExamples.effectiveness}）。可复核对象提示：${namesText}。证据仅为抽查示例，不强制三类齐全；未提交资料不能直接排除。`,
      locator: `${stdTitle} §${clause}`,
      sourceUrl: 'https://www.iso.org',
      sourceLabel: 'ISO 官网正版标准获取入口',
      version: 'PRP 复核词典（M0B-PRP-1.0）',
      hasFullText: false,
      keywords: [
        stdTitle,
        `ISO22002 ${part}`,
        `§${clause}`,
        p.scope,
        ...p.names,
        ...Object.values(p.evidenceExamples),
      ],
      meta: { kind: 'PRP_PROMPT', scope: p.scope, evidenceExamples: p.evidenceExamples, names: p.names, reviewPolicy },
    });
  });
}

function safeGuideIntact(source: { file: string; sha256: string }): boolean {
  try {
    return guideIntact(source);
  } catch {
    return false;
  }
}

function buildGuideItems(): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];

  items.push(
    makeItem({
      id: 'guide-seafood-overview',
      category: 'GUIDE_HAZARD',
      regimes: ['FDA'],
      citation: 'FDA Seafood Guidance（2022-06）',
      title: 'FDA 鱼类与渔业产品危害与控制指南（2022 年 6 月版）章节与矩阵导航',
      subtitle: seafood.title,
      authority: 'FDA（非约束性指南，非 21 CFR 123 法规正文）',
      scopeNote: '非约束性参考指南：帮助水产品企业识别危害与常见控制思路，不是 21 CFR 123 法规正文，也不自动决定某危害显著或必须设为 CCP。已收录官方完整版 PDF（2022 年 6 月第 4 版，SGR 129）全部 36 个单元的英文原文（逐段标注 PDF 页码）以及表 3-2 / 3-3 / 3-4 共 1028 行物种/加工标记矩阵；表格与流程图在纯文本提取中可能不完整，引用前请核对官方 PDF 原件。',
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: `已收录指南 2022 年 6 月版（第 4 版，SGR 129）全部 ${seafoodGuideData.units.length} 个单元（导言、第 1–21 章、附录 1–12、增补 1–2）共 ${seafoodGuideData.pageCount} 页的英文全文（${seafoodGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0)} 段，逐段标注 PDF 页码），可在“水产品指南全文”阅读器中按单元阅读并跨全文检索；同时结构化收录表 3-2（脊椎动物物种危害）、表 3-3（无脊椎动物物种危害）与表 3-4（加工/包装相关危害）共 ${seafoodMatrixData.rowCount} 行物种/加工标记矩阵（PDF 页码、拉丁名、市售名与危害章节标记）。可搜索物种名（如 SALMON、tuna）、拉丁名、章节代码（如 C7 组胺、C6 天然毒素、C5 寄生虫）、中文危害词或英文正文术语（如 chloramphenicol、Vibrio parahaemolyticus）。空白标记不等于排除危害。`,
      sourceUrl: SEAFOOD_GUIDE_URL,
      sourceLabel: 'FDA 官方指南介绍页',
      locator: `官方 PDF 全部 ${seafoodGuideData.pageCount} 页（36 个单元全文阅读器）；Tables 3-2 / 3-3 / 3-4 见各矩阵条目`,
      sha256: seafood.sha256,
      version: `FDA-SEAFOOD-GUIDE-2022-06 / fulltext ${seafoodGuideData.version}`,
      hasFullText: false,
      keywords: ['水产品', 'FDA 水产品指南', 'Seafood', 'Fish', 'SGR 129', '全文', '组胺', '寄生虫', '天然毒素', '致病菌', '非约束性'],
      meta: {
        kind: 'GUIDE_OVERVIEW',
        seafoodGuideReader: true,
        localArchiveVerified: safeGuideIntact({ file: seafood.file, sha256: seafood.sha256 }),
        textSha256: seafoodGuideData.textSha256,
        pdfPageCount: seafoodGuideData.pageCount,
        unitCount: seafoodGuideData.units.length,
        paragraphCount: seafoodGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0),
        sections: seafoodSections.map((s) => ({ id: s.id, first: s.first, last: s.last, label: s.label })),
      },
    }),
  );

  // Matrix rows (1028 items) — searchable by market name, Latin name, Chinese chapter hazard label or chapter code.
  for (const r of seafoodMatrixData.rows) {
    const markLabels = r.marks.map((m) => {
      const label = SECTION_LABEL_BY_ID.get(m.chapter) ?? m.chapter;
      return `${label}${m.token ? `（${m.token}）` : ''}${m.notes?.length ? `[脚注 ${m.notes.join(',')}]` : ''}`;
    });
    const markKeywords = r.marks.flatMap((m) => [
      m.chapter,
      m.token ?? '',
      SECTION_LABEL_BY_ID.get(m.chapter) ?? '',
    ]).filter(Boolean);
    const summaryText = markLabels.length
      ? `标记关联危害/主题章节：${markLabels.join('；')}。页码定位：表 ${r.table}，官方 PDF 第 ${r.pdf} 页${r.fieldNotes?.length ? `；表注引用键：${r.fieldNotes.join('、')}` : ''}。请回查指南对应章节与脚注确认具体控制思路，指南标记本身不等于显著性判定或 CCP 结论。`
      : `该行在矩阵表中未标记特定章节危害（表 ${r.table}，官方 PDF 第 ${r.pdf} 页）。注意：指南矩阵空白格不等于排除该物种的某种危害，仍须结合物种来源水域、养殖方式与具体加工工艺判断。`;

    items.push(
      makeItem({
        id: `seafood-matrix-${r.id}`,
        category: 'GUIDE_HAZARD',
        regimes: ['FDA'],
        citation: `水产品指南 表 ${r.table} · PDF p.${r.pdf}`,
        title: `${r.market}（${r.latin}）`,
        subtitle: `FDA 水产品指南 2022 · 表 ${r.table} 矩阵行`,
        authority: 'FDA（非约束性参考指南，非 21 CFR 123 法规正文）',
        scopeNote: `非约束性指南参考：仅针对水产品物种/加工危害识别参考（非约束性、非法规正文）；页码对应官方 PDF p.${r.pdf}。`,
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary: summaryText.slice(0, 900),
        locator: `Table ${r.table}（PDF p.${r.pdf}）`,
        sourceUrl: SEAFOOD_GUIDE_URL,
        sourceLabel: 'FDA 官方指南介绍页',
        sha256: seafoodMatrixData.sourcePdfSha256,
        version: `matrix ${seafoodMatrixData.version}`,
        hasFullText: false,
        keywords: [r.market, r.latin, r.table, `C${r.table}`, ...markKeywords, r.fieldNotes ? '' : ''].filter(Boolean),
        meta: {
          kind: 'SEAFOOD_MATRIX_ROW',
          table: r.table,
          pdfPage: r.pdf,
          market: r.market,
          latin: r.latin,
          marks: r.marks,
          markLabels: r.marks.map((m) => `${SECTION_LABEL_BY_ID.get(m.chapter) ?? m.chapter}${m.token ? `·${m.token}` : ''}`),
          fieldNotes: r.fieldNotes,
        },
      }),
    );
  }

  // PCHF 2024-01 draft compilation card — accurately reflect repo provenance metadata.
  items.push(
    makeItem({
      id: 'guide-pchf-overview',
      category: 'GUIDE_HAZARD',
      regimes: ['FDA'],
      citation: 'FDA PCHF Guidance（2024-01 参考合订稿）',
      title: 'FDA 人类食品危害分析与基于风险的预防控制指南（PCHF）参考出处卡',
      subtitle: fdaFull.origin,
      authority: 'FDA（非约束性指南参考；与 21 CFR Part 117 法规正文区分）',
      scopeNote: '非约束性草案指南参考：不得与 21 CFR Part 117 法规正文混同。知识库已提供 FDA 官网逐章官方 PDF 快照全文阅读（左侧目录“PCHF 指南官方快照全文”，复制日期 2026-12-30，全部为草案，含 2026-10 发布的第 12 章）；早期用户提供的 2024-01 合订稿仅作为部分历史候选危害参考条目的溯源来源。',
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: `FDA PCHF 指南当前官方版本性质为 Draft Guidance（非约束性建议，Not for Implementation）。本知识库已收录 FDA 官网 15 个已发布单元（导言、第 1–6、11、12、14–16 章及附录 1–3，共 528 个小节）的英文全文快照供直接阅读与跨章全文检索；第 7、8、9、10、13、17 章官网仍标注 Coming Soon。历史“原料/工艺—候选危害参考条目”引用自 2024-01 用户合订稿（${references.A1.locator}；${references.C3.locator}），保留页码供对照。`,
      sourceUrl: fdaPchfGuideData.landingUrl,
      sourceLabel: 'FDA 官方 PCHF 指南汇总页 ↗',
      locator: 'FDA 官方 PCHF 指南汇总页（各章独立 PDF 官方链接见全文阅读器）',
      sha256: fdaPchfGuideData.units[0]?.sha256 ?? fdaFull.sha256,
      version: 'FDA 官网章节快照（复制日期 2026-12-30）',
      hasFullText: false,
      keywords: ['PCHF', 'PCHF 指南', '21 CFR 117 指南', '预防控制指南', 'Appendix 1', '人类食品预防控制', '非约束性', '草案指南'],
      meta: {
        kind: 'GUIDE_OVERVIEW',
        pchfGuideReader: true,
        originNote: fdaFull.origin,
        localArchiveVerified: safeGuideIntact(fdaFull),
        links: [
          { label: 'FDA 官方 PCHF 指南汇总页（核对最新版本与评论期）', url: fdaPchfGuideData.landingUrl },
          { label: 'Ch.3 官方 PDF（草案）', url: references.C3.url },
          { label: 'Appendix 1 官方 PDF（草案）', url: references.A1.url },
        ],
      },
    }),
  );

  items.push(
    makeItem({
      id: 'guide-fsis-2018-overview',
      category: 'GUIDE_HAZARD',
      regimes: ['FSIS'],
      citation: 'FSIS 2018-03 肉禽危害与控制指南',
      title: references.FS.title,
      subtitle: references.FS.origin,
      authority: 'USDA FSIS（指南为非约束性参考，非 9 CFR 416/417 法规正文）',
      scopeNote: `非约束性参考指南（封面载明 guidance documents lack the force and effect of law）：${references.FS.origin}；与 9 CFR Part 416 / 417 法规正文严格区分，不自动决定危害显著性、CCP 或 OPRP。已提供指南全 ${fsisGuideData.pageCount} 页英文原文在线阅读与全文检索（${fsisGuideData.units.length} 个单元）；工序矩阵中 "No common hazard" 仅为原表措辞，不等于排除危害；纯文本提取的表格版式可能不完整，引用前请核对官方 PDF 原件。`,
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: `已结构化收录指南 47 个工序组（牛 7、猪 9、禽 7、肉禽加工 24），共 145 行潜在危害与常用控制参考（生物性 51 / 化学性 47 / 物理性 47）、235 条建议核查问题（涵盖 PDF 第 7–58 页步骤 7–58），另含 11 条通用验证问题与 8 个产品加工类别；并以全文阅读器收录指南全 ${fsisGuideData.pageCount} 页英文原文（${fsisGuideData.units.length} 个单元：封面/目录/导言、通用验证问题、牛、猪、禽、加工、术语表、参考文献，共 ${fsisGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0)} 段，逐段标注 PDF 页码）。同时保留原料接收参考卡（${references.FS.locator}），用于生牛、生禽、生猪肉原料验收的生物性危害提示。`,
      sourceUrl: references.FS.url,
      sourceLabel: 'FSIS 官方指南链接',
      locator: `PDF 全部 ${fsisGuideData.pageCount} 页（${fsisGuideData.units.length} 个单元全文阅读器）；工序矩阵与通用问题见 p.4–6、p.7–58；术语表 p.59–62；参考文献 p.63–66`,
      sha256: references.FS.sha256,
      version: `FSIS Guide 2018-03 / fulltext ${fsisGuideData.version}`,
      hasFullText: false,
      keywords: ['FSIS', '肉禽指南', '危害与控制指南', 'Meat and Poultry Hazards and Controls Guide', '全文', '47 个工序组', '145 行', '235 条问题', '术语表', '生牛肉', '生禽肉', '猪肉', '沙门氏菌', '非约束性'],
      meta: {
        kind: 'GUIDE_OVERVIEW',
        fsisGuideReader: true,
        originNote: references.FS.origin,
        localArchiveVerified: safeGuideIntact(references.FS),
        matrixGroups: fsisMatrixJson.groupCount,
        matrixRows: fsisMatrixJson.rowCount,
        verificationQuestions: fsisMatrixJson.questionCount,
        generalQuestions: fsisMatrixJson.generalQuestionsEn.length,
        productCategories: fsisMatrixJson.productCategoriesEn.length,
        fullTextPages: fsisGuideData.pageCount,
        fullTextUnits: fsisGuideData.units.length,
        fullTextParagraphs: fsisGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0),
        textSha256: fsisGuideData.textSha256,
        indexSha256: fsisGuideData.indexSha256,
      },
    }),
  );

  items.push(
    makeItem({
      id: 'guide-cxc75-overview',
      category: 'GUIDE_HAZARD',
      regimes: ['CODEX_ISO'],
      citation: 'CXC 75-2015（2016 修订、2018 修正）',
      title: references.CX.title,
      subtitle: references.CX.origin,
      authority: 'Codex Alimentarius（国际操作规范参考）',
      scopeNote: '国际卫生操作规范参考（低水分食品）；引用时核对修正版章节范围，不等同于特定国家法规强制条文。',
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: `项目用于低水分食品危害路径核对时引用其 ${references.CX.locator}（Introduction、§2.1、§2.2）等条款范围；低水分不等于微生物零风险（如沙门氏菌在低水分环境存活与再污染路径）。另有早期 2015 版 CAC/RCP 75-2015 历史参考卡（${codex75.locator}），请注意版本差异。`,
      sourceUrl: references.CX.url,
      sourceLabel: 'Codex 官方 PDF 链接',
      locator: references.CX.locator,
      sha256: references.CX.sha256,
      version: 'CXC 75-2015 (2016/2018 rev.)',
      hasFullText: false,
      keywords: ['CXC 75', 'CXC 75-2015', '低水分食品', '低水分', '沙门氏菌', 'Codex 操作规范'],
      meta: { kind: 'GUIDE_OVERVIEW', originNote: references.CX.origin, localArchiveVerified: safeGuideIntact(references.CX) },
    }),
  );

  // Ingredient/process -> candidate hazard reference entries from hazardKnowledge catalog().
  for (const e of hazardCatalog()) {
    const refs = (e.refs as string[]).map((key) => {
      const r = (references as unknown as Record<string, { title: string; locator: string; url: string }>)[key];
      return r ? { key, title: r.title, locator: r.locator, url: r.url } : null;
    }).filter((x): x is { key: string; title: string; locator: string; url: string } => Boolean(x));

    items.push(
      makeItem({
        id: `guide-haz-${e.id}`,
        category: 'GUIDE_HAZARD',
        regimes: refs.some((r) => r.key === 'FS') ? ['FSIS'] : refs.some((r) => r.key === 'CX') ? ['CODEX_ISO'] : ['FDA'],
        citation: `指南危害参考 · ${e.hazard}`,
        title: `${e.hazard} · ${e.pathway}（条件参考：${e.category}危害）`,
        subtitle: `危害类别：${e.category}｜关联路径：${e.pathway}`,
        authority: '项目危害知识条目（综合指南出处，非约束性参考）',
        scopeNote: '非约束性危害识别参考条目：依据特定原料/工序条件提示可能的危害来源与路径，不代表该产品一定存在该显著危害，也不自动决定 CCP/OPRP。具体出处以引用的指南页码定位为准。',
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary: `${e.reason}。触发条件提示：${Object.keys(e.when).join('、')}。参考出处：${refs.map((r) => `${r.title}（${r.locator}）`).join('；')}。`,
        locator: refs.map((r) => r.locator).join('；'),
        sourceUrl: refs[0]?.url,
        sourceLabel: '首项参考来源官方链接',
        version: '危害参考知识目录（guide-haz）',
        hasFullText: false,
        keywords: [e.id, e.hazard, e.pathway, e.category, ...Object.keys(e.when), ...refs.map((r) => r.title)],
        meta: { kind: 'GUIDE_HAZARD_REF', hazardTypeZh: e.category, conceptKey: (e as unknown as { conceptKey?: string }).conceptKey, pathwayId: (e as unknown as { pathwayId?: string }).pathwayId, when: e.when, reason: e.reason, refs },
      }),
    );
  }

  return items;
}

function buildControlBasisItems(): KnowledgeItem[] {
  const termByCode = new Map(controlTerms.map((t) => [t.code, t]));
  return basisCards.map((b) => {
    const t = termByCode.get(b.code);
    const name = t ? t.name : b.code;
    const group = t ? t.group : '';
    const en = t ? t.en : '';
    return makeItem({
      id: `ctrl-basis-${b.code}`,
      category: 'CONTROL_BASIS',
      regimes: ['INTERNAL'],
      citation: `${b.code} · ${name}`,
      title: `${name}（${b.code}）控制依据卡`,
      subtitle: `${en}${group ? ` · 分组：${group}` : ''}`,
      authority: '控制机理与依据方法库（内部复核提示卡）',
      scopeNote: '控制机理与依据复核提示：描述此类措施的常见作用目标、适用条件、确认与持续验证思路及能力边界。locator 字段是复核提示定位码（如 ISO100:10、CX-05），不表示该标准强制要求本措施；也不证明企业现场措施已被确认有效。',
      contentNature: 'CONTROL_BASIS_CARD',
      isRegulationText: false,
      summary: `作用目标：${b.goal}；适用/覆盖条件：${b.scope}；确认思路：${b.validation}；持续验证方式：${b.verification}；能力局限（不能证明什么）：${b.limit}；方法学参考：${b.method}。复核提示定位：${b.locator}（提示码，非强制条文声明）。`,
      locator: `${b.locator}（复核提示定位，非强制条文引用）`,
      version: '控制依据卡（controlBasis）',
      hasFullText: false,
      keywords: [b.code, name, en, group, ...(t?.aliases ?? []), b.goal, group],
      meta: { kind: 'CONTROL_BASIS', code: b.code, name, group, en, goal: b.goal, scope: b.scope, validation: b.validation, verification: b.verification, limit: b.limit, locator: b.locator, method: b.method, locatorDisclaimer: '提示码，不表示标准强制要求本措施' },
    });
  });
}

function makeItem(input: {
  id: string;
  category: KnowledgeCategory;
  regimes: KnowledgeRegime[];
  part?: string;
  citation: string;
  title: string;
  subtitle: string;
  authority: string;
  scopeNote: string;
  contentNature: ContentNature;
  isRegulationText: boolean;
  summary: string;
  locator?: string;
  sourceUrl?: string;
  sourceLabel?: string;
  version?: string;
  sha256?: string;
  snapshotDates?: string[];
  hasFullText: boolean;
  paragraphsCount?: number;
  keywords: string[];
  paragraphs?: string[];
  meta: Record<string, unknown>;
}): KnowledgeItem {
  const regimeLabel = input.regimes.map((r) => knowledgeRegimeLabels[r]).join(' / ');
  return {
    ...input,
    regimeLabel,
    natureLabel: CONTENT_NATURE_LABELS[input.contentNature],
  };
}

function buildPchfGuideSectionItems(): KnowledgeItem[] {
  const unitMap = new Map(fdaPchfGuideData.units.map((u) => [u.code, u]));
  return fdaPchfGuideData.sections.map((sec) => {
    const u = unitMap.get(sec.unitCode);
    if (!u) throw new Error(`PCHF section ${sec.id} has unknown unit ${sec.unitCode}`);
    return makeItem({
      id: sec.id,
      category: 'GUIDE_HAZARD',
      regimes: ['FDA'],
      citation: sec.citation,
      title: sec.headingEn,
      subtitle: `${u.titleZh} · PDF 第 ${sec.pdfPageStart}–${sec.pdfPageEnd} 页`,
      authority: 'FDA（草案指南 · 非约束性建议，非实施依据）',
      scopeNote: `FDA 草案指南全文（非约束性参考，Not for Implementation）：来源为 FDA 官网该章官方 PDF，复制日期 ${fdaPchfGuideData.snapshotDate}。英文原文逐字提取并标注 PDF 页码；不构成强制法规义务，正式判断以 21 CFR Part 117 eCFR 现行正文为准。`,
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: sec.summaryExcerpt,
      locator: `${u.titleEn} — PDF pp. ${sec.pdfPageStart}–${sec.pdfPageEnd}`,
      sourceUrl: u.url,
      sourceLabel: '该章 FDA 官方 PDF 原文 ↗',
      version: `FDA 官网快照复制日期 ${fdaPchfGuideData.snapshotDate}（草案）`,
      sha256: u.sha256,
      snapshotDates: [fdaPchfGuideData.snapshotDate],
      hasFullText: true,
      paragraphsCount: sec.paragraphs.length,
      keywords: [...u.keywordsZh, sec.secNum, u.titleEn],
      paragraphs: sec.paragraphs,
      meta: {
        kind: 'FDA_PCHF_SECTION',
        unitCode: u.code,
        unitKey: u.key,
        unitOrder: u.order,
        sectionOrder: sec.sectionOrder,
        secNum: sec.secNum,
        unitTitleZh: u.titleZh,
        isDraft: true,
        statusLabel: u.statusLabel,
        capturedOn: fdaPchfGuideData.snapshotDate,
        sourceUrl: u.url,
        frNoticeUrl: u.frNoticeUrl,
        sourceSha256: u.sha256,
        cfrAnchors: u.cfrAnchors,
        fullTextSearch: true,
      },
    });
  });
}

const SEAFOOD_SECTION_PAGE_COUNT = seafoodGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0);

function buildSeafoodGuideSectionItems(): KnowledgeItem[] {
  const unitMap = new Map(seafoodGuideData.units.map((u) => [u.id, u]));
  return seafoodGuideData.sections.map((sec) => {
    const u = unitMap.get(sec.unitId);
    if (!u) throw new Error(`Seafood guide section ${sec.id} has unknown unit ${sec.unitId}`);
    return makeItem({
      id: sec.id,
      category: 'GUIDE_HAZARD',
      regimes: ['FDA'],
      citation: sec.citation,
      title: sec.titleZh,
      subtitle: `${sec.titleEn} · PDF 第 ${sec.pdfPageStart}–${sec.pdfPageEnd} 页`,
      authority: 'FDA（水产品指南 · 非约束性参考，非 21 CFR 123 法规正文）',
      scopeNote: `FDA 水产品指南（2022 年 6 月第 4 版）全文（非约束性参考）：来源为 FDA 官网完整版 PDF 的英文原文逐页提取，复制日期 ${seafoodGuideData.snapshotDate}，逐段标注 PDF 页码；不构成强制法规义务，正式判断以 21 CFR Part 123 eCFR 现行正文为准。原文中的表、流程图与判断树在纯文本中可能不完整，请以官方 PDF 原件核对。`,
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: sec.summaryExcerpt,
      locator: `${sec.titleEn} — PDF pp. ${sec.pdfPageStart}–${sec.pdfPageEnd}`,
      sourceUrl: seafoodGuideData.guideUrl,
      sourceLabel: 'FDA 官方指南介绍页 ↗',
      version: `FDA 水产品指南 2022-06 全文快照（复制日期 ${seafoodGuideData.snapshotDate}）`,
      sha256: seafoodGuideData.pdfSha256,
      snapshotDates: [seafoodGuideData.snapshotDate],
      hasFullText: true,
      paragraphsCount: sec.paragraphs.length,
      keywords: [...u.keywordsZh, sec.unitCode, sec.secNum, u.titleEn, 'FDA 水产品指南', '水产品指南'],
      paragraphs: sec.paragraphs,
      meta: {
        kind: 'FDA_SEAFOOD_GUIDE_SECTION',
        unitCode: u.code,
        unitKey: u.id,
        unitId: u.id,
        unitOrder: u.order,
        unitKind: u.kind,
        secNum: sec.secNum,
        unitTitleZh: u.titleZh,
        unitTitleEn: u.titleEn,
        pdfPageStart: sec.pdfPageStart,
        pdfPageEnd: sec.pdfPageEnd,
        capturedOn: seafoodGuideData.snapshotDate,
        sourceUrl: seafoodGuideData.guideUrl,
        sourceSha256: seafoodGuideData.pdfSha256,
        textSha256: seafoodGuideData.textSha256,
        cfrAnchors: u.cfrAnchors,
        fullTextSearch: true,
      },
    });
  });
}

const FSIS_SECTION_PAGE_COUNT = fsisGuideData.sections.reduce((a, s) => a + s.paragraphs.length, 0);

function buildFsisGuideSectionItems(): KnowledgeItem[] {
  const unitMap = new Map(fsisGuideData.units.map((u) => [u.id, u]));
  return fsisGuideData.sections.map((sec) => {
    const u = unitMap.get(sec.unitId);
    if (!u) throw new Error(`FSIS guide section ${sec.id} has unknown unit ${sec.unitId}`);
    return makeItem({
      id: sec.id,
      category: 'GUIDE_HAZARD',
      regimes: ['FSIS'],
      citation: sec.citation,
      title: sec.titleZh,
      subtitle: `${sec.titleEn} · PDF 第 ${sec.pdfPageStart}–${sec.pdfPageEnd} 页`,
      authority: 'USDA FSIS（肉禽危害与控制指南 · 非约束性参考，非 9 CFR 416/417 法规正文）',
      scopeNote: `USDA FSIS《Meat and Poultry Hazards and Controls Guide》（2018 年 3 月版）全文（非约束性参考，封面载明 guidance documents lack the force and effect of law）：来源为用户提供并经 SHA-256 锁定的本地 PDF 英文原文逐页提取，未与 fsis.usda.gov 逐字节比对，逐段标注 PDF 页码；不构成强制法规义务，正式判断以 9 CFR Part 416 / 417 eCFR 现行正文为准。原文表格、项目符号与换行在纯文本中版式可能不完整，请以官方 PDF 原件核对。`,
      contentNature: 'NON_BINDING_GUIDE',
      isRegulationText: false,
      summary: sec.summaryExcerpt,
      locator: `${sec.titleEn} — PDF pp. ${sec.pdfPageStart}–${sec.pdfPageEnd}`,
      sourceUrl: fsisGuideData.guideUrl,
      sourceLabel: 'FSIS 官方指南链接（本地副本未与官网逐字节比对）',
      version: `FSIS 肉禽指南 2018-03 全文快照（复制日期 ${fsisGuideData.snapshotDate}）`,
      sha256: fsisGuideData.pdfSha256,
      snapshotDates: [fsisGuideData.snapshotDate],
      hasFullText: true,
      paragraphsCount: sec.paragraphs.length,
      keywords: [...u.keywordsZh, sec.unitCode, sec.secNum, u.titleEn, 'FSIS 肉禽指南', 'FSIS 指南'],
      paragraphs: sec.paragraphs,
      meta: {
        kind: 'FSIS_GUIDE_SECTION',
        unitCode: u.code,
        unitKey: u.id,
        unitId: u.id,
        unitOrder: u.order,
        unitKind: u.kind,
        secNum: sec.secNum,
        unitTitleZh: u.titleZh,
        unitTitleEn: u.titleEn,
        pdfPageStart: sec.pdfPageStart,
        pdfPageEnd: sec.pdfPageEnd,
        capturedOn: fsisGuideData.snapshotDate,
        sourceUrl: fsisGuideData.guideUrl,
        sourceSha256: fsisGuideData.pdfSha256,
        textSha256: fsisGuideData.textSha256,
        indexSha256: fsisGuideData.indexSha256,
        cfrAnchors: u.cfrAnchors,
        fullTextSearch: true,
      },
    });
  });
}

const app1Matrix: App1MatrixPayload = app1MatrixJson as unknown as App1MatrixPayload;
const fsisMatrix: FsisMatrixPayload = fsisMatrixJson as unknown as FsisMatrixPayload;

export function getApp1HazardMatrix(): App1MatrixPayload {
  return app1Matrix;
}

export function getFsisHazardMatrix(): FsisMatrixPayload {
  return fsisMatrix;
}

const APP1_AUTHORITY = 'FDA PCHF 指南附录 1（草案 · 非约束性参考，非法规正文）';
const APP1_MATRIX_SCOPE =
  '非约束性草案指南参考（Draft Guidance，Not for Implementation）：X 标记仅表示 FDA 草案认为该亚类可能存在的潜在危害提示，不等于显著危害结论，不预填 S/L，也不自动判 CCP/OPRP；空白格不等于排除危害。来源为 FDA 官网 Appendix 1 官方 PDF（复制日期 2026-12-30），与 21 CFR Part 117 强制法规正文区分。';

const FSIS_HAZARD_ZH_HINTS: [RegExp, string][] = [
  [/salmonella/i, '沙门氏菌'],
  [/listeria|lmonocytogenes|l\. monocytogenes/i, '李斯特菌'],
  [/E\.\s*coli|STEC|O157/i, '大肠杆菌'],
  [/clostridium|botulinum|perfringens/i, '梭菌'],
  [/campylobacter/i, '弯曲菌'],
  [/virus|norovirus|hepatitis/i, '病毒'],
  [/parasite|trichinella|toxoplasma/i, '寄生虫'],
  [/staphylococcus|aureus/i, '金黄色葡萄球菌'],
  [/allergen|milk|egg|wheat|soy|peanut|sesame|tree nut|fish|crustacean/i, '过敏原'],
  [/metal|glass|plastic|foreign material|wood|stone/i, '异物'],
  [/pesticide|residue|drug|antibiotic|sulfonamide/i, '化学残留'],
  [/histamine|scombrotoxin|mycotoxin|toxin/i, '毒素'],
];

function fsisHazardZhHints(texts: string[]): string[] {
  const joined = texts.join(' ');
  return FSIS_HAZARD_ZH_HINTS.filter(([re]) => re.test(joined)).map(([, zh]) => zh);
}

// Remove inline PDF superscript footnote digits (e.g. "Raw1 Milk" -> "Raw Milk") for display/search;
// raw extracted strings remain untouched in meta for source traceability.
function cleanFootnoteDigits(s: string): string {
  return s.replace(/([A-Za-z)])[1-9](?=\s|$|[,.()/])/g, '$1');
}

function buildHazardMatrixItems(): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];
  const groupByCode = new Map(app1Matrix.groups.map((g) => [g.code, g]));

  for (const g of app1Matrix.groups) {
    const usedCols = new Set<string>();
    for (const rowId of g.rowIds) {
      const r = app1Matrix.rows.find((x) => x.id === rowId);
      if (r) for (const col of Object.keys(r.marks)) usedCols.add(col);
    }
    const usedColNames = g.columns.filter((c) => usedCols.has(c));
    const usedZh = usedColNames.map((c) => g.columnZh[c] ?? c);
    const isMatrix = g.mode === 'matrix';
    const summary = isMatrix
      ? `${g.foodGroupZh}（${g.foodGroupEn}）在 PCHF 附录 1 ${g.tableLabel} 中收录 ${g.rowCount} 个原料/食品亚类行、共 ${g.markCount} 处 X 标记，定位官方 PDF 第 ${g.pdfFirst}–${g.pdfLast} 页。表内标记的危害列：${usedColNames.map((c) => `${g.columnZh[c] ?? c}（${c}）`).join('、')}。未列出的危害列不等于排除该危害，请打开矩阵视图查看逐行标记与脚注原文。`
      : `${g.foodGroupZh}（${g.foodGroupEn}）在 PCHF 附录 1 中以叙述文字说明（${g.tableLabel}），未设独立 X 标记矩阵表，定位官方 PDF 第 ${g.pdfFirst} 页。原文建议参考的相关表格：${g.relatedTableCodes.map((c) => `Table ${c}`).join('、') || '见正文'}。点击打开可阅读叙述原文并一键跳转关联食品组表。`;

    items.push(
      makeItem({
        id: `app1-group-${g.code.toLowerCase()}`,
        category: 'GUIDE_HAZARD',
        regimes: ['FDA'],
        citation: `附录1 ${g.tableLabel} · 食品组 ${g.code}`,
        title: `${g.code} ${g.foodGroupZh}（${g.hazardKindZh}${isMatrix ? '矩阵' : '叙述说明'}）`,
        subtitle: g.tableTitleEn,
        authority: APP1_AUTHORITY,
        scopeNote: APP1_MATRIX_SCOPE,
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary,
        locator: `${g.tableLabel}（官方 PDF pp. ${g.pdfFirst}–${g.pdfLast}）`,
        sourceUrl: app1Matrix.sourceUrl,
        sourceLabel: 'FDA Appendix 1 官方 PDF ↗',
        sha256: app1Matrix.sourcePdfSha256,
        version: `PCHF 附录1矩阵 ${app1Matrix.version}（草案）`,
        hasFullText: false,
        keywords: [
          g.code,
          g.tableLabel,
          `Food Group ${g.code}`,
          g.foodGroupEn,
          g.foodGroupZh,
          g.hazardKindZh,
          ...usedColNames,
          ...usedZh,
          ...(g.relatedTableCodes.length ? g.relatedTableCodes.map((c) => `Table ${c}`) : []),
          '食品组矩阵',
          'Appendix 1',
        ],
        meta: {
          kind: 'APP1_FOOD_GROUP',
          matrixOrder: g.order,
          groupCode: g.code,
          groupNo: g.groupNo,
          letter: g.letter,
          hazardKind: g.hazardKind,
          hazardKindZh: g.hazardKindZh,
          mode: g.mode,
          tableLabel: g.tableLabel,
          tableTitleEn: g.tableTitleEn,
          foodGroupEn: g.foodGroupEn,
          foodGroupZh: g.foodGroupZh,
          pdfFirst: g.pdfFirst,
          pdfLast: g.pdfLast,
          columns: usedColNames,
          columnZh: g.columnZh,
          footnotes: g.footnotes,
          titleFootnoteRefs: g.titleFootnoteRefs,
          narrativeEn: g.narrativeEn,
          relatedTableCodes: g.relatedTableCodes,
          rowCount: g.rowCount,
          markCount: g.markCount,
          isDraft: true,
          snapshotDate: app1Matrix.snapshotDate,
          searchText: [...g.narrativeEn, g.tableTitleEn, g.foodGroupEn].join(' '),
        },
      }),
    );
  }

  app1Matrix.rows.forEach((r, idx) => {
    const g = groupByCode.get(r.group);
    if (!g) throw new Error(`APP1 row ${r.id} references unknown group ${r.group}`);
    const markedCols = Object.keys(r.marks);
    const markedLabels = markedCols.map((col) => {
      const token = r.marks[col];
      const fn = token.match(/^X(\d+)$/)?.[1];
      return `${g.columnZh[col] ?? col}（${col}）${token === 'X' ? '' : `[${token}${fn ? ` → 脚注 ${fn}` : ''}]`}`;
    });
    const fnRefs = Array.from(
      new Set(
        Object.values(r.marks)
          .map((v) => v.match(/^X(\d+)$/)?.[1])
          .filter((x): x is string => Boolean(x)),
      ),
    );
    const rowFootnotes: Record<string, string> = {};
    for (const k of fnRefs) {
      if (g.footnotes[k]) rowFootnotes[k] = g.footnotes[k];
    }
    const catClean = cleanFootnoteDigits(r.categoryEn);
    const subClean = cleanFootnoteDigits(r.subcategoryEn);
    const scopeZh = [catClean, subClean].filter(Boolean).join(' / ');
    const summary = markedLabels.length
      ? `${g.foodGroupZh} · ${scopeZh}${r.storageEn ? `（储藏条件：${r.storageEn}）` : ''}：表 ${g.tableLabel} 标记的潜在危害为 ${markedLabels.join('、')}。官方 PDF 第 ${r.pdfPage} 页${r.commentsEn ? `；原表备注：${r.commentsEn}` : ''}。X 标记为草案提示，不等于显著危害或 CCP 判定，空白格也不等于排除危害。`
      : `${g.foodGroupZh} · ${scopeZh}：该行在表 ${g.tableLabel} 中无 X 标记（官方 PDF 第 ${r.pdfPage} 页）。注意：无标记不等于排除危害，仍须结合具体配方、来源与工艺评估。`;

    items.push(
      makeItem({
        id: `app1-row-${r.id.toLowerCase()}`,
        category: 'GUIDE_HAZARD',
        regimes: ['FDA'],
        citation: `附录1 ${g.tableLabel} #${r.number || idx + 1} · PDF p.${r.pdfPage}`,
        title: `${g.foodGroupZh} · ${subClean}${r.number ? `（${r.number}）` : ''}`,
        subtitle: `${g.tableLabel} · ${g.foodGroupEn} · ${catClean}`,
        authority: APP1_AUTHORITY,
        scopeNote: APP1_MATRIX_SCOPE,
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary: summary.slice(0, 900),
        locator: `${g.tableLabel}（官方 PDF p.${r.pdfPage}）`,
        sourceUrl: app1Matrix.sourceUrl,
        sourceLabel: 'FDA Appendix 1 官方 PDF ↗',
        sha256: app1Matrix.sourcePdfSha256,
        version: `PCHF 附录1矩阵 ${app1Matrix.version}（草案）`,
        hasFullText: false,
        // Only include marked hazard labels in keywords/searchText so searching e.g. "铅" does not recall unmarked rows.
        keywords: [
          r.id,
          g.code,
          g.tableLabel,
          g.foodGroupZh,
          g.foodGroupEn,
          catClean,
          subClean,
          r.storageEn,
          ...markedCols,
          ...markedCols.map((c) => g.columnZh[c] ?? c),
        ].filter(Boolean),
        meta: {
          kind: 'APP1_MATRIX_ROW',
          matrixOrder: idx + 1,
          rowId: r.id,
          groupCode: g.code,
          letter: g.letter,
          tableLabel: g.tableLabel,
          foodGroupZh: g.foodGroupZh,
          foodGroupEn: g.foodGroupEn,
          hazardKind: g.hazardKind,
          pdfPage: r.pdfPage,
          categoryEn: r.categoryEn,
          number: r.number,
          subcategoryEn: r.subcategoryEn,
          categoryCleanEn: catClean,
          subcategoryCleanEn: subClean,
          storageEn: r.storageEn,
          commentsEn: r.commentsEn,
          marks: r.marks,
          markedLabels,
          footnoteRefs: fnRefs,
          footnotes: rowFootnotes,
          columnZh: Object.fromEntries(markedCols.map((c) => [c, g.columnZh[c] ?? c])),
          isDraft: true,
          searchText: [catClean, subClean, r.categoryEn, r.subcategoryEn, r.storageEn, r.commentsEn, ...markedCols, ...markedCols.map((c) => g.columnZh[c] ?? '')].join(' '),
        },
      }),
    );
  });

  const fsisGroupById = new Map(fsisMatrix.groups.map((g) => [g.id, g]));
  fsisMatrix.groups.forEach((g, idx) => {
    const groupRows = fsisMatrix.rows.filter((r) => r.group === g.id);
    const zhHints = fsisHazardZhHints(groupRows.map((r) => `${r.hazardEn} ${r.controlsBulletsEn.join(' ')}`));
    const scopeCats = Array.from(new Set(g.scopeEntries.flatMap((s) => s.categoriesEn)));
    const summary = `${g.sectionZh}工序「${g.stepZh}」（${g.stepEn}），收录危害/控制参考行 ${groupRows.length} 行、核查建议问题 ${g.questionsEn.length} 条，定位本地 FSIS 2018-03 指南 PDF 第 ${g.pdfFirst}–${g.pdfLast} 页。${zhHints.length ? `涉及常见危害提示：${zhHints.join('、')}。` : ''}指南示例非穷尽清单，“No common hazard”仅为原文表述，不等于排除危害。`;

    items.push(
      makeItem({
        id: `fsis-step-${g.id.toLowerCase()}`,
        category: 'GUIDE_HAZARD',
        regimes: ['FSIS'],
        citation: `FSIS 工序参考 · ${g.id}`,
        title: `${g.stepZh}（${g.sectionZh}）`,
        subtitle: g.stepEn,
        authority: 'USDA FSIS（非约束性参考指南；检查人员核查参考，不作为企业法规义务）',
        scopeNote: `非约束性参考：${fsisMatrix.originNote}；与 9 CFR Part 417 / Part 416 法规正文区分。指南列出的危害与控制示例不构成完整清单，也不自动决定危害显著性、CCP 或 OPRP。`,
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary,
        locator: `${g.id} · PDF pp. ${g.pdfFirst}–${g.pdfLast}`,
        sourceUrl: fsisMatrix.sourceUrl,
        sourceLabel: 'FSIS 官方链接（本地副本未与官网逐字节比对）',
        sha256: fsisMatrix.sourcePdfSha256,
        version: `FSIS 工序矩阵 ${fsisMatrix.version}`,
        hasFullText: false,
        keywords: [
          g.id,
          g.stepZh,
          g.stepEn,
          g.sectionZh,
          g.sectionEn,
          ...zhHints,
          ...scopeCats,
          'FSIS 工序矩阵',
          '肉禽危害与控制',
        ],
        meta: {
          kind: 'FSIS_STEP',
          matrixOrder: idx + 1,
          groupId: g.id,
          section: g.section,
          sectionZh: g.sectionZh,
          sectionOrder: g.sectionOrder,
          pdfFirst: g.pdfFirst,
          pdfLast: g.pdfLast,
          stepEn: g.stepEn,
          stepZh: g.stepZh,
          scopeEntries: g.scopeEntries,
          questionsEn: g.questionsEn,
          notes: g.notes,
          rowCount: groupRows.length,
          originNote: fsisMatrix.originNote,
          searchText: [...g.questionsEn, ...g.notes.map((n) => n.textEn)].join(' '),
        },
      }),
    );
  });

  fsisMatrix.rows.forEach((r, idx) => {
    const g = fsisGroupById.get(r.group)!;
    const zhHints = fsisHazardZhHints([r.hazardEn, ...r.controlsBulletsEn]);
    const hazardBulletsEn = r.hazardCoreEn.split('•').map((s) => s.trim()).filter(Boolean);
    const controlsPreview = r.controlsBulletsEn.length
      ? `常见控制参考要点（原文 ${r.controlsBulletsEn.length} 条${r.sharedRow ? '，控制措施跨多行共享' : ''}）：${r.controlsBulletsEn.slice(0, 3).join('；')}${r.controlsBulletsEn.length > 3 ? '…' : ''}。`
      : '原表该行未另行列出控制文字（请结合相邻共享行与组内核查问题核对）。';
    const shortHazardLabel = r.noCommonHazard
      ? '原文未列常见危害（No common hazard）'
      : zhHints.length
        ? zhHints.slice(0, 4).join('、')
        : (hazardBulletsEn[0] ?? r.hazardCoreEn).slice(0, 60);
    const summary = `${g.sectionZh} · ${g.stepZh}（FSIS 指南 PDF 第 ${r.pdfPage} 页）：${r.hazardTypeZh || '危害参考'}，原文危害描述“${hazardBulletsEn.join('；')}”。${controlsPreview}注意：指南列举仅为示例而非穷尽清单，“No common hazard”不等于排除危害，也不自动决定 CCP/OPRP。`;

    items.push(
      makeItem({
        id: `fsis-row-${r.id.toLowerCase()}`,
        category: 'GUIDE_HAZARD',
        regimes: ['FSIS'],
        citation: `FSIS 工序参考 ${r.group} #${idx + 1} · PDF p.${r.pdfPage}`,
        title: `${g.stepZh} · ${r.hazardTypeZh ? `${r.hazardTypeZh} · ` : ''}${shortHazardLabel}`,
        subtitle: `${g.sectionZh} · ${r.hazardTypeZh || '危害'} · ${hazardBulletsEn.join('；')}`.slice(0, 220),
        authority: 'USDA FSIS（非约束性参考指南；检查人员核查参考，不作为企业法规义务）',
        scopeNote: `非约束性参考：${fsisMatrix.originNote}；与 9 CFR 417 法规正文区分。标记/列举不等于显著危害或 CCP/OPRP 结论。`,
        contentNature: 'NON_BINDING_GUIDE',
        isRegulationText: false,
        summary: summary.slice(0, 900),
        locator: `${g.id}（PDF p.${r.pdfPage}）`,
        sourceUrl: fsisMatrix.sourceUrl,
        sourceLabel: 'FSIS 官方链接（本地副本未与官网逐字节比对）',
        sha256: fsisMatrix.sourcePdfSha256,
        version: `FSIS 工序矩阵 ${fsisMatrix.version}`,
        hasFullText: false,
        keywords: [
          r.id,
          g.id,
          g.stepZh,
          g.stepEn,
          g.sectionZh,
          r.hazardTypeZh,
          r.hazardEn,
          ...zhHints,
          ...(r.noCommonHazard ? ['No common hazard'] : []),
        ].filter(Boolean),
        meta: {
          kind: 'FSIS_HAZARD_ROW',
          matrixOrder: idx + 1,
          rowId: r.id,
          groupId: r.group,
          section: r.section,
          sectionZh: g.sectionZh,
          stepZh: g.stepZh,
          stepEn: g.stepEn,
          pdfPage: r.pdfPage,
          hazardType: r.hazardType,
          hazardTypeZh: r.hazardTypeZh,
          hazardEn: r.hazardEn,
          hazardCoreEn: r.hazardCoreEn,
          hazardBulletsEn,
          controlsBulletsEn: r.controlsBulletsEn,
          hasControlsText: r.hasControlsText,
          sharedRow: r.sharedRow,
          noCommonHazard: r.noCommonHazard,
          originNote: fsisMatrix.originNote,
          searchText: [r.hazardEn, ...r.controlsBulletsEn].join(' '),
        },
      }),
    );
  });

  return items;
}

function buildPracticeRelations(existing: KnowledgeItem[]): KnowledgeItem[] {
  const byId = new Map(existing.map((item) => [item.id, item]));
  type ExternalBasis = { title: string; locator: string; natureLabel: string; url: string };
  const fdaCfrBasis = (section: string, locator: string): ExternalBasis => ({
    title: `21 CFR §${section}`,
    locator,
    natureLabel: '法规条款定位 · 外链，未收录正文',
    url: `https://www.ecfr.gov/current/title-21/section-${section}`,
  });
  const rawPeanut = foodMaterialVariants.find((variant) => variant.id === 'peanut.raw-kernel');
  if (!rawPeanut) throw new Error('Missing KC-00B material variant: peanut.raw-kernel');
  const definitions: {
    id: string; title: string; subtitle: string; scopeNote: string; summary: string;
    keywords: string[]; sources: string[]; regime?: KnowledgeRegime; decisionId?: string;
    chain?: PracticeChain;
    externalBasis?: ExternalBasis[];
  }[] = [
    {
      id: 'kc-r01', title: '花生接收：如何核查黄曲霉毒素', subtitle: '物料状态 → 潜在危害 → 接收资料',
      scopeNote: '用于核对与 FDA 草案表 2K 描述相符的花生及其接收场景；不能从草案推出每批必检、固定限值或现场显著性。其他花生制品须先核实物料状态和适用范围。',
      summary: '先确认物料名称、加工及储存状态，再核对产地、收获和储存资料及已有供应商或批次证据。表 2K 脚注 1 将该行真菌毒素指向黄曲霉毒素；资料不足时标记待核实。',
      keywords: ['花生', '花生接收', '原料验收', '黄曲霉毒素', '真菌毒素', 'peanuts', 'aflatoxin'],
      sources: ['app1-row-fda-2k-91-1', 'guide-haz-AF-1', 'pchf-ch3-28-3.4.1.5'],
      chain: {
        subject: { kind: 'MATERIAL_VARIANT', id: rawPeanut.id, label: rawPeanut.label },
        process: { id: 'ingredient-receiving', label: '原料接收', precondition: '确认交付为生花生仁、常温储存且厂内确有此接收步骤；名称不是现场证据。' },
        hazard: { id: 'aflatoxin', label: '黄曲霉毒素（潜在化学危害）', basisIds: ['app1-row-fda-2k-91-1', 'pchf-ch3-28-3.4.1.5'] },
        scope: { kind: 'FDA_REFERENCE', exclusions: ['不自动套用花生粉、花生酱或其他加工储存状态。', '不推定该危害在本厂需要预防控制，也不推定每批必检或固定限值。'] },
        links: [{ id: 'supplier-lot-review', control: '按实际控制责任核对供方／接收安排', evidence: '核对交付规格、产地与储存资料、供方控制资料及批次对应关系；检测资料如适用须匹配对象和批次。缺证则待核。', basisIds: ['guide-haz-AF-1', 'pchf-ch3-28-3.4.1.5'] }],
      },
    },
    {
      id: 'kc-r02', title: '设备磨损金属碎片：检测、剔除与隔离证据', subtitle: '危害路径 → 控制机理 → 证据',
      scopeNote: '限于与检测机理匹配的金属目标，不覆盖非金属或材质未明的异物。工序名称、设备数量或位置本身不能证明有效，也不能决定 CCP／OPRP。',
      summary: '分别核实：目标材质、尺寸与形状能否在实际产品和包装条件下检出；检出后剔除或停线能否可靠执行；异常品能否隔离并追溯。区分能力确认与日常监控、验证，另核变更后原证据是否仍适用。',
      keywords: ['金属碎片', '金属检测', '金检', '设备磨损', '剔除', '隔离', '验证', 'metal detection'],
      sources: ['ctrl-basis-METAL', 'ctrl-basis-REJECT', 'ctrl-basis-HOLD', 'pchf-ch3-43-3.5'],
      chain: {
        subject: { kind: 'CONDITIONAL_PRODUCT', label: '有设备磨损暴露路径、拟以金检控制的产品' },
        process: { id: 'metal-detection', label: '金属检测及异常品处置', precondition: '确认磨损来源、金属材质及该批产品实际经过的检测点；串联设备按各点作用核查，不按先后推定。' },
        hazard: { id: 'metal-fragment', label: '设备磨损引入的金属碎片（潜在物理危害）', basisIds: ['pchf-ch3-43-3.5'] },
        scope: { kind: 'PROJECT_METHOD', exclusions: ['玻璃、非金属或材质不明异物不按金检能力判定。', '不由报警、设备数量或位置推定控制有效、合规或 CCP／OPRP。'] },
        links: [
          { id: 'detection', control: '检测能力', evidence: '核对目标材质、尺寸和形状与实际产品及包装条件下的能力证据。', basisIds: ['ctrl-basis-METAL'] },
          { id: 'reject-or-stop', control: '可靠剔除或停线', evidence: '核对检出后实际执行剔除或停线的记录；仅有报警记录不够。', basisIds: ['ctrl-basis-REJECT'] },
          { id: 'hold-and-trace', control: '异常品隔离与追溯', evidence: '核对受影响批次范围、隔离、追溯和处置记录；不能用剔除记录替代。', basisIds: ['ctrl-basis-HOLD'] },
        ],
      },
    },
    {
      id: 'kc-r03', title: '工艺或设备变更：再分析对象与记录', subtitle: '变更事件 → 复评范围 → 记录',
      scopeNote: '§117.170 仅作为其适用范围内的 FDA 法规依据；下述核查顺序为项目方法，不作为其他体系的法定触发条件。',
      summary: '区分 §117.170(a) 的周期性全计划再分析和 (b) 的事件触发。设备变更时，先记录新旧设备、磨损点和维护证据，再沿已确认路线核对可能受影响的后续控制及原依据。路线不明时人工核实，不推定下游或受影响批次。',
      keywords: ['设备变更', '工艺变更', '再分析', '复评', '磨损', '维护记录', 'reanalysis'],
      sources: ['cfr-117-117.170'],
    },
    {
      id: 'kc-a6-01b', decisionId: 'A6-01b', regime: 'FDA',
      title: '接收设施与 FSVP 进口商：供应链验证职责怎么分',
      subtitle: '进口食品 → 主体与适用性 → 供应链和入境证据',
      scopeNote: '仅用于美国 FDA 人类食品场景。按具体进口食品核实 §1.500 的进口商身份与 §1.501 的适用范围；境外供应商提供资料，不因此成为 FSVP 进口商。身份、食品或控制责任未明时，不能判定适用或视同合规。',
      summary: '接收设施按 §117.405 核对是否存在需由供应链施加控制的原辅料危害；进口商另按 Part 1 Subpart L 核对义务。同一主体可兼具两种身份。对该进口食品，接收设施符合 §1.502(c) 所列适用条件之一（自己实施相应预防控制、符合 §117.136 的不实施条件，或已建立并实施合规的风险型供应链程序）才可视同符合该分部，§1.509 的入境身份申报仍适用。分别核对货权或签署同意、危害与控制责任、适用的供方评估和进口申报证据。',
      keywords: ['FSVP', '进口商', '接收设施', '供应商验证', '供应链验证', '入境申报', '视同合规', '1.500', '1.501', '1.502', '1.505', '1.509', '117.405'],
      sources: ['cfr-117-117.405'],
      externalBasis: [
        fdaCfrBasis('1.500', '进口商身份定义'),
        fdaCfrBasis('1.501', '适用范围和例外'),
        fdaCfrBasis('1.502', '(c)(1)–(3)：接收设施视同合规条件'),
        fdaCfrBasis('1.505', '供方批准与验证的评估，非适用性判据'),
        fdaCfrBasis('1.509', '入境时识别进口商'),
      ],
    },
    {
      id: 'kc-a6-03a', decisionId: 'A6-03a', regime: 'FSIS',
      title: 'FSIS HACCP 初始验证：科学或技术支撑与厂内执行证据',
      subtitle: '设计能够控制危害 → 本厂能够按设计执行',
      scopeNote: '限于适用 9 CFR Part 417 的 FSIS 企业及其实际产品和工艺。不把该指南当作法规正文；不套用到 FDA PCHF，不代替持续验证，也不直接判定验证通过。',
      summary: '法规依据：按 §417.4(a)(1) 核对 HACCP 计划初始验证，按 §417.5(a)(1)–(2) 核对危害分析、计划及其支持文件。指南方法：先查科学或技术依据能否覆盖本厂产品、目标危害、工艺和关键操作参数；再查本厂初始运行记录能否证明关键参数可按设计达到。只有论文、指南或供商资料而无本厂执行证据时，标记厂内证据待补；不能仅凭一类证据判定通过。',
      keywords: ['FSIS', 'HACCP', '初始验证', '厂内数据', '厂内证据', '执行证据', '科学依据', '技术依据', '417.4', '417.5', 'initial validation'],
      sources: ['cfr-417-417.4', 'cfr-417-417.5'],
      externalBasis: [{
        title: 'FSIS-GD-2015-0011 · HACCP Systems Validation',
        locator: '2015-04 最终指南 · Element 1 / Element 2（设计依据／厂内执行）',
        natureLabel: '非约束性指南 · 非法规正文',
        url: 'https://www.fsis.usda.gov/guidelines/2015-0011',
      }],
    },
    {
      id: 'kc-a6-04b', decisionId: 'A6-04b', regime: 'FSIS',
      title: 'FSIS 开工前卫生自查：哪些设备和区域优先复核',
      subtitle: '企业 SSOP 法规要求与检查员风险选点方法分开看',
      scopeNote: '用于适用 9 CFR Part 416 的 FSIS 卫生 SOP 自查。选点是企业可借鉴的方法，不是新增企业义务、固定抽查数量或频次，也不能替代既有 SSOP 实施和监控。',
      summary: '法规要求：按 §416.13(a)、(c) 分别核对开工前程序是否在开工前执行，以及各程序的执行是否每日监控。自查方法：在履行上述要求之外，可优先复核暴露产品接触面、致死工序后即食产品接触面、难清洁设备或反复异常的区域；结合现场观察、卫生监控和异常记录调整优先级。缺记录时标记待核实，不凭选点或一次检查断定合规。',
      keywords: ['FSIS', 'SSOP', '开工前卫生', '开工前清洁', '自查', '选点', '食品接触面', '难清洁', '416.13', 'pre-op'],
      sources: ['cfr-416-416.13'],
      externalBasis: [{
        title: 'FSIS Directive 5000.4 Rev.3 · 开工前卫生 SOP 检查任务',
        locator: '2021-10-14 · Chapter II, I–II（一般原则／信息收集）',
        natureLabel: '检查员工作指令 · 企业自查方法借鉴，非新增义务',
        url: 'https://www.fsis.usda.gov/policy/fsis-directives/5000.4',
      }],
    },
    {
      id: 'kc-a6-02b', decisionId: 'A6-02b', regime: 'FDA',
      title: '低酸罐头、酸化食品与 PCHF：按活动和危害核对适用范围',
      subtitle: '先确认产品分类，再核对活动、合规条件及危害范围',
      scopeNote: '仅限美国 FDA 人类食品。§117.5(d) 不是整厂、整个 Part 117 或所有生物危害的豁免。Part 114 本身不触发该例外。',
      summary: '§117.5(d) 只对受 Part 113 约束且符合其要求的活动，就 Part 113 管辖的微生物危害排除 Part 117 Subparts C/G。酸化食品按 §114.3 单独分类。对仍适用 Subpart C 的活动和危害，按 §117.130 进行书面危害分析。强致死工艺或指南表格未标记均非法定豁免，也不能仅凭拟采用的杀灭措施判定无需预防控制。产品分类或工艺证据不足时先核实。',
      keywords: ['低酸罐头', '酸化食品', 'PCHF', 'Part 113', 'Part 114', '豁免', '致死工艺'],
      sources: ['cfr-117-117.5', 'cfr-117-117.130'],
      externalBasis: [fdaCfrBasis('113.3', '低酸食品等定义'), fdaCfrBasis('114.3', '酸化食品定义及排除范围')],
    },
    {
      id: 'kc-a6-05', decisionId: 'A6-05', regime: 'FDA',
      title: 'PCHF 危害分析：区分危害识别和是否需要预防控制',
      subtitle: '先识别 → 再评价 → 记录判断与依据',
      scopeNote: '限适用 Part 117 Subpart C 的食品及活动。指南表格和内部评分只作辅助，不自动判定是否需要预防控制或设 CCP。',
      summary: '按 §117.130(a)–(c) 对每类食品识别已知或可合理预见的危害，再评价一旦发生所致疾病或伤害的严重性，以及无预防控制时的发生概率；无论结论如何均须形成书面分析。即食食品在包装前暴露于环境，且包装后无可显著降低相关病原体的处理或其他控制时，应评价环境病原体。识别到危害不等于需要预防控制；按 §117.135(a)(2)，需要预防控制也不等于必须设 CCP。',
      keywords: ['PCHF', '危害识别', '危害评价', '显著性', '发生概率', '严重性', '环境病原体', '预防控制'],
      sources: ['cfr-117-117.130', 'cfr-117-117.135'],
    },
    {
      id: 'kc-a6-06', decisionId: 'A6-06', regime: 'FDA',
      title: 'PCHF 化学危害：按引入路径与预期消费者选择控制',
      subtitle: '法规要求、草案指南建议和企业采用的方法分开',
      scopeNote: '限适用 Part 117 的活动及相应分部。不能只凭危害名称判定控制类型，也不把草案示例限值或检测频次作为通用义务。',
      summary: '依 §§117.130、117.135，从具体原料、引入路径、工艺、用途及预期消费者识别和评价危害；需要预防控制时，确定、实施并书面记录适当的控制。设施相关化学危害不一律只走 CGMP；婴幼儿食品的毒性元素也不一律归为供应链控制。按 §117.405(a)(1) 核实是否是需要由供应链施加控制的原辅料危害。证据不足时列为待核。',
      keywords: ['化学危害', '引入路径', '婴幼儿食品', '毒性元素', '重金属', '供应链控制', 'CGMP'],
      sources: ['cfr-117-117.130', 'cfr-117-117.135', 'cfr-117-117.405', 'pchf-ch12-7-12.3.5', 'pchf-ch12-20-12.3.13'],
    },
    {
      id: 'kc-a6-07', decisionId: 'A6-07', regime: 'FDA',
      title: 'PCHF 过敏原事件：及时纠正还是正式纠正措施',
      subtitle: '分别核对防交叉接触、标签控制和产品安全影响',
      scopeNote: '限适用 21 CFR Part 117 的相关预防控制。不得仅凭错标或交叉接触的事件名称、或在事实不明时认定可只做纠正。',
      summary: '§117.150(c)(1) 对应及时识别并纠正所列防交叉接触或卫生控制的不一致，不含 §117.135(c)(2)(ii) 标签控制；(c)(2) 是另一分支，要求问题轻微、孤立、不直接影响产品安全，并及时识别和纠正。不符合 (c) 且触发 (a)/(b) 时，应采取正式纠正措施，评价所有受影响食品，不能确保其未掺假且未构成 §403(w) 错误标示时阻止进入商业流通。按 (d) 记录所有纠正措施及适用时的纠正。',
      keywords: ['过敏原', '错标', '交叉接触', '标签控制', '纠正措施', '及时纠正', '受影响批次'],
      sources: ['cfr-117-117.150', 'cfr-117-117.135'],
    },
    {
      id: 'kc-a6-08', decisionId: 'A6-08', regime: 'FSIS',
      title: 'FSIS HACCP：体系不充分与产品掺假是两项判断',
      subtitle: '§417.6 核查体系；§417.2(e) 说明可能的产品后果',
      scopeNote: '限适用 9 CFR Part 417 的 FSIS 场景。不能把某项 HACCP 不符合直接等同于产品已被认定掺假。',
      summary: '§417.6 列出体系可能被认定为不充分的五种情形：运行中的计划不符合 Part 417、人员未执行计划任务、未按 §417.3 采取纠正措施、未按 §417.5 保存记录、或已生产或发运掺假产品。§417.2(e) 才是 may render 的出处：未制定并实施符合该条的计划，或未按 Part 417 运行，可能使在这些条件下生产的产品构成掺假。§417.6(e) 不可反向推定每项体系不符合都自动导致掺假。',
      keywords: ['FSIS', 'HACCP', '体系不充分', '掺假', '417.6', '417.2', 'may render'],
      sources: ['cfr-417-417.6', 'cfr-417-417.2'],
    },
  ];
  return definitions.map(({ sources, regime, decisionId, externalBasis, chain, ...definition }) => {
    if (chain) {
      const basisIds = [...chain.hazard.basisIds, ...chain.links.flatMap((link) => link.basisIds)];
      if (basisIds.some((id) => !sources.includes(id))) {
        throw new Error(`Unregistered evidence basis in ${definition.id}`);
      }
    }
    return makeItem({
      ...definition,
      category: 'STANDARD_METHOD', regimes: regime ? [regime] : ['INTERNAL'],
      citation: decisionId ?? definition.id.toUpperCase(),
      authority: '项目专业核查指引', contentNature: 'PRACTICE_RELATION', isRegulationText: false, hasFullText: false,
      meta: {
        kind: 'PRACTICE_RELATION',
        ...(decisionId ? { decisionId } : {}),
        ...(externalBasis ? { externalBasis } : {}),
        ...(chain ? { practiceChain: chain } : {}),
        relatedItems: sources.map((id) => {
          const item = byId.get(id);
          if (!item) throw new Error(`Missing knowledge relation source: ${id}`);
          return { id, title: item.title, locator: item.locator, nature: item.contentNature, natureLabel: item.natureLabel, sourceUrl: item.sourceUrl };
        }),
      },
    });
  });
}

let cachedCatalog: { items: KnowledgeItem[]; partsMeta: RegulationPartCardMeta[] } | null = null;

export function getKnowledgeCatalog(): { items: KnowledgeItem[]; partsMeta: RegulationPartCardMeta[] } {
  if (!cachedCatalog) {
    const reg = buildRegulationItems();
    const items = [
      ...reg.items,
      ...buildStandardMethodItems(),
      ...buildPrpItems(),
      ...buildGuideItems(),
      ...buildPchfGuideSectionItems(),
      ...buildSeafoodGuideSectionItems(),
      ...buildFsisGuideSectionItems(),
      ...buildHazardMatrixItems(),
      ...buildControlBasisItems(),
    ];
    cachedCatalog = { items: [...items, ...buildPracticeRelations(items)], partsMeta: reg.partsMeta };
  }
  return cachedCatalog;
}

export function queryKnowledgeCenter(query: KnowledgeQuery, semantic?: KnowledgeSemanticSearch): KnowledgeSearchResult & {
  regulationParts: RegulationPartCardMeta[];
  categoryLabels: Record<KnowledgeCategory, string>;
} {
  const { items, partsMeta } = getKnowledgeCatalog();
  const result = searchKnowledgeCatalog(items, query, semantic);
  return {
    ...result,
    regulationParts: partsMeta,
    categoryLabels: knowledgeCategoryLabels,
  };
}

export function getKnowledgeItemDetail(id: string): KnowledgeItem | null {
  const { items } = getKnowledgeCatalog();
  const found = items.find((i) => i.id === id);
  if (!found) return null;
  return found;
}

const PCHF_SHORT_LABEL_ZH: Record<string, string> = {
  INTRO: '导言与术语 Introduction',
  CH1: '第 1 章 食品安全计划',
  CH2: '第 2 章 危害分析',
  CH3: '第 3 章 潜在危害',
  CH4: '第 4 章 预防控制',
  CH5: '第 5 章 管理组件',
  CH6: '第 6 章 热处理控制',
  CH11: '第 11 章 过敏原方案',
  CH12: '第 12 章 化学危害（新）',
  CH14: '第 14 章 召回计划',
  CH15: '第 15 章 供应链计划',
  CH16: '第 16 章 酸化食品',
  APP1: '附录 1 潜在危害表',
  APP2: '附录 2 计划表单模板',
  APP3: '附录 3 致病菌生长灭活',
};

let cachedPchfTree: PchfGuideTreePayload | null = null;

export function getPchfGuideTree(): PchfGuideTreePayload {
  if (!cachedPchfTree) {
    cachedPchfTree = {
      version: fdaPchfGuideData.version,
      snapshotDate: fdaPchfGuideData.snapshotDate,
      docketNumber: fdaPchfGuideData.docketNumber,
      landingUrl: fdaPchfGuideData.landingUrl,
      overallDraftNotice: fdaPchfGuideData.overallDraftNotice,
      units: fdaPchfGuideData.units.map((u) => ({
        code: u.code,
        key: u.key,
        order: u.order,
        num: u.num,
        titleEn: u.titleEn,
        titleZh: u.titleZh,
        shortLabelZh: PCHF_SHORT_LABEL_ZH[u.code] ?? u.titleZh,
        url: u.url,
        frNoticeUrl: u.frNoticeUrl,
        sha256: u.sha256,
        bytes: u.bytes,
        pageCount: u.pageCount,
        isDraft: u.isDraft,
        statusLabel: u.statusLabel,
        methodNoteZh: u.methodNoteZh,
        cfrAnchors: u.cfrAnchors,
        sectionCount: u.sectionCount,
        sections: fdaPchfGuideData.sections
          .filter((s) => s.unitCode === u.code)
          .map((s) => ({
            id: s.id,
            secNum: s.secNum,
            headingEn: s.headingEn,
            pdfPageStart: s.pdfPageStart,
            pdfPageEnd: s.pdfPageEnd,
          })),
      })),
      comingSoon: fdaPchfGuideData.comingSoon,
      totalSections: fdaPchfGuideData.sections.length,
      totalPdfPages: fdaPchfGuideData.units.reduce((a, u) => a + u.pageCount, 0),
    };
  }
  return cachedPchfTree;
}

let cachedSeafoodTree: SeafoodGuideTreePayload | null = null;

export function getSeafoodGuideTree(): SeafoodGuideTreePayload {
  if (!cachedSeafoodTree) {
    cachedSeafoodTree = {
      version: seafoodGuideData.version,
      snapshotDate: seafoodGuideData.snapshotDate,
      sourceTitle: seafoodGuideData.sourceTitle,
      originalPdfName: seafoodGuideData.originalPdfName,
      pdfFile: seafoodGuideData.pdfFile,
      pdfSha256: seafoodGuideData.pdfSha256,
      textSha256: seafoodGuideData.textSha256,
      pageCount: seafoodGuideData.pageCount,
      guideUrl: seafoodGuideData.guideUrl,
      copyrightPolicy: seafoodGuideData.copyrightPolicy,
      noticeZh: seafoodGuideData.noticeZh,
      units: seafoodGuideData.units.map((u) => ({
        unitId: u.id,
        code: u.code,
        order: u.order,
        kind: u.kind,
        num: u.num,
        titleEn: u.titleEn,
        titleZh: u.titleZh,
        shortLabelZh: u.shortLabelZh,
        firstPage: u.firstPage,
        lastPage: u.lastPage,
        pageCount: u.pageCount,
        paragraphCount: u.paragraphCount,
        methodNoteZh: u.methodNoteZh,
        keywordsZh: u.keywordsZh,
        cfrAnchors: u.cfrAnchors,
        itemId: u.itemId,
        citation: u.citation,
        sections: seafoodGuideData.sections
          .filter((s) => s.unitId === u.id)
          .map((s) => ({
            id: s.id,
            secNum: s.secNum,
            headingEn: s.titleEn,
            headingZh: s.titleZh,
            pdfPageStart: s.pdfPageStart,
            pdfPageEnd: s.pdfPageEnd,
          })),
      })),
      totalSections: seafoodGuideData.sections.length,
      totalPdfPages: seafoodGuideData.pageCount,
      totalParagraphs: SEAFOOD_SECTION_PAGE_COUNT,
    };
  }
  return cachedSeafoodTree;
}

let cachedFsisTree: FsisGuideTreePayload | null = null;

export function getFsisGuideTree(): FsisGuideTreePayload {
  if (!cachedFsisTree) {
    cachedFsisTree = {
      version: fsisGuideData.version,
      snapshotDate: fsisGuideData.snapshotDate,
      sourceTitle: fsisGuideData.sourceTitle,
      originalPdfName: fsisGuideData.originalPdfName,
      pdfFile: fsisGuideData.pdfFile,
      pdfSha256: fsisGuideData.pdfSha256,
      textSha256: fsisGuideData.textSha256,
      indexSha256: fsisGuideData.indexSha256,
      pageCount: fsisGuideData.pageCount,
      guideUrl: fsisGuideData.guideUrl,
      copyrightPolicy: fsisGuideData.copyrightPolicy,
      noticeZh: fsisGuideData.noticeZh,
      units: fsisGuideData.units.map((u) => ({
        unitId: u.id,
        code: u.code,
        order: u.order,
        kind: u.kind,
        num: u.num,
        titleEn: u.titleEn,
        titleZh: u.titleZh,
        shortLabelZh: u.shortLabelZh,
        firstPage: u.firstPage,
        lastPage: u.lastPage,
        pageCount: u.pageCount,
        paragraphCount: u.paragraphCount,
        methodNoteZh: u.methodNoteZh,
        keywordsZh: u.keywordsZh,
        cfrAnchors: u.cfrAnchors,
        itemId: u.itemId,
        citation: u.citation,
        sections: fsisGuideData.sections
          .filter((s) => s.unitId === u.id)
          .map((s) => ({
            id: s.id,
            secNum: s.secNum,
            headingEn: s.titleEn,
            headingZh: s.titleZh,
            pdfPageStart: s.pdfPageStart,
            pdfPageEnd: s.pdfPageEnd,
          })),
      })),
      totalSections: fsisGuideData.sections.length,
      totalPdfPages: fsisGuideData.pageCount,
      totalParagraphs: FSIS_SECTION_PAGE_COUNT,
    };
  }
  return cachedFsisTree;
}

let cachedTree: { regulationTree: RegulationTreeNode[]; partsMeta: RegulationPartCardMeta[] } | null = null;

export function getRegulationSectionTree(): { regulationTree: RegulationTreeNode[]; partsMeta: RegulationPartCardMeta[] } {
  if (!cachedTree) {
    const { items, partsMeta } = getKnowledgeCatalog();
    cachedTree = {
      regulationTree: buildRegulationSectionTree(
        items.filter((i) => i.hasFullText && i.part),
        partsMeta,
      ),
      partsMeta,
    };
  }
  return cachedTree;
}
