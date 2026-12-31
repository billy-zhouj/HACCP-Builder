// Build pinned full-text JSON for the USDA FSIS "Meat and Poultry Hazards and Controls Guide"
// (March 2018 edition) from the locally archived, SHA-256 verified PDF text extract.
//
// The PDF and its text extract (extract-FS18) are local reference archives
// (see benchmark/m0/sources/.gitignore) and are not distributed with the repository.
// This script only reads them on a machine where the archive exists; the generated JSON
// in src/modules/knowledge/data/ ships with the app.
//
// Usage: npx tsx scripts/build-fsis-guide-knowledge.ts
// Re-running against unmodified archive bytes must produce byte-identical output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const ARCHIVE = path.join(ROOT, 'benchmark', 'm0', 'sources');
const PDF_PATH = path.join(ARCHIVE, 'guide-FSIS-201803.pdf');
const INDEX_PATH = path.join(ARCHIVE, 'extract-FS18', 'index.json');
const TEXT_PATH = path.join(ARCHIVE, 'extract-FS18', 'content.txt');
const OUT = path.join(ROOT, 'src', 'modules', 'knowledge', 'data', 'fsisGuideKnowledge.json');

const EXPECT_PDF_SHA = '5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39';
const EXPECT_INDEX_SHA = '827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd';
const EXPECT_TEXT_SHA = '5eecba4a395111eceed283dd1e2f786b54737e40fd2398f63241c64fbed37ed3';

const GUIDE_URL =
  'https://www.fsis.usda.gov/sites/default/files/import/Meat_and_Poultry_Hazards_Controls_Guide_10042005.pdf';
const CAPTURED_ON = '2026-12-31';
const VERSION = 'fulltext 2026-12-31.1';

function sha256(buf: Buffer) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

if (!fs.existsSync(TEXT_PATH) || !fs.existsSync(PDF_PATH) || !fs.existsSync(INDEX_PATH)) {
  throw new Error(
    '未找到本机 FSIS 指南档案（guide-FSIS-201803.pdf 与 extract-FS18/{index.json,content.txt}）；本脚本只用于从已核验档案重建 JSON，请先恢复 benchmark/m0/sources 档案。',
  );
}

const pdfBuf = fs.readFileSync(PDF_PATH);
if (sha256(pdfBuf) !== EXPECT_PDF_SHA) {
  throw new Error(`FSIS 指南 PDF SHA-256 mismatch: expected ${EXPECT_PDF_SHA}, got ${sha256(pdfBuf)}`);
}
const indexBuf = fs.readFileSync(INDEX_PATH);
if (sha256(indexBuf) !== EXPECT_INDEX_SHA) {
  throw new Error(`FSIS 索引 index.json SHA-256 mismatch: expected ${EXPECT_INDEX_SHA}, got ${sha256(indexBuf)}`);
}
const textBuf = fs.readFileSync(TEXT_PATH);
if (sha256(textBuf) !== EXPECT_TEXT_SHA) {
  throw new Error(`FSIS 文本 content.txt SHA-256 mismatch: expected ${EXPECT_TEXT_SHA}, got ${sha256(textBuf)}`);
}

const index = JSON.parse(indexBuf.toString('utf8')) as {
  source: string;
  sha256: string;
  pages: { pdf: number; printed: number | string | null; group: string; text: string }[];
};
if (index.source !== 'guide-FSIS-201803.pdf' || index.sha256 !== EXPECT_PDF_SHA) {
  throw new Error('FSIS index source metadata mismatch');
}
if (index.pages.length !== 66) throw new Error(`FSIS index page count mismatch: ${index.pages.length}`);

const rawPages = textBuf.toString('utf8').split('\f');
if (rawPages.length !== 66) throw new Error(`分页异常：expected 66 pages, got ${rawPages.length}`);

type UnitMeta = {
  code: string;
  titleEn: string;
  titleZh: string;
  shortLabelZh: string;
  tocLabelZh: string;
  kind: 'front' | 'general' | 'section' | 'glossary' | 'references';
  firstPage: number;
  lastPage: number;
  preserveLines: boolean;
  methodNoteZh: string;
  keywordsZh: string[];
  cfrAnchors: string[];
};

const UNIT_META: UnitMeta[] = [
  {
    code: 'FRONT',
    titleEn:
      'Meat and Poultry Hazards and Controls Guide (March 2018) — Cover, Table of Contents, Introduction and Quick Reference Tables',
    titleZh: '封面、目录、导言与工序快捷索引',
    shortLabelZh: '封面/目录/导言',
    tocLabelZh: '封面、目录与导言',
    kind: 'front',
    firstPage: 1,
    lastPage: 5,
    preserveLines: false,
    methodNoteZh:
      '指南定位（USDA FSIS 2018 年 3 月版，用于检查人员开展危害分析验证 HAV 任务时参考，不具法律强制力）、目录、导言（说明验证问题旨在启发分析思路而非穷尽清单）与牛/猪/禽屠宰及加工工序快捷索引表（含各工序页码）。',
    keywordsZh: ['FSIS 肉禽指南', 'Meat and Poultry Hazards and Controls Guide', '2018 年 3 月', '目录', '导言', '危害分析验证', 'HAV', 'FSIS Directive 5000.6', '快捷索引', '非约束性'],
    cfrAnchors: ['416.1', '417.2', '417.4'],
  },
  {
    code: 'GENERAL',
    titleEn: 'Suggested General Verification Questions',
    titleZh: '建议通用验证问题（11 问）',
    shortLabelZh: '通用验证问题',
    tocLabelZh: '通用验证问题',
    kind: 'general',
    firstPage: 6,
    lastPage: 6,
    preserveLines: false,
    methodNoteZh:
      '评估企业整体生产过程是否具备充分危害分析支撑时建议核对的 11 个通用验证问题，应与具体工序问题结合使用，并非法规强制清单。',
    keywordsZh: ['通用验证问题', 'Suggested General Verification Questions', '验证问题', '核查问题', '危害分析', '卫生', 'SSOP'],
    cfrAnchors: ['417.2', '417.4', '417.6'],
  },
  {
    code: 'BEEF',
    titleEn: 'Process Steps, Potential Hazards, and Frequently Used Controls: Beef Slaughter',
    titleZh: '牛屠宰与分割：工序、潜在危害与常用控制',
    shortLabelZh: '牛屠宰与分割',
    tocLabelZh: '牛屠宰与分割',
    kind: 'section',
    firstPage: 7,
    lastPage: 14,
    preserveLines: false,
    methodNoteZh:
      '牛屠宰与分割工序（步骤 7–14：接收与暂养、致昏/放血/剥皮、去头与去食管、开膛去内脏、内脏与可食副产物处理、终洗及抗菌干预、胴体冷却）的潜在危害、常用控制示例与各步骤建议验证问题；对应本库 FSIS 工序矩阵 beef 段（7 组 21 行）。',
    keywordsZh: ['牛屠宰', '牛', '牛肉', 'beef', 'cattle', '屠宰', '分割', '胴体', '沙门氏菌', 'STEC', 'Taenia saginata', '囊尾蚴', 'SRMs', '冷却'],
    cfrAnchors: ['416.4', '416.13', '417.2', '417.3', '417.4'],
  },
  {
    code: 'SWINE',
    titleEn: 'Process Steps, Potential Hazards, and Frequently Used Controls: Swine Slaughter',
    titleZh: '猪屠宰与分割：工序、潜在危害与常用控制',
    shortLabelZh: '猪屠宰与分割',
    tocLabelZh: '猪屠宰与分割',
    kind: 'section',
    firstPage: 15,
    lastPage: 24,
    preserveLines: false,
    methodNoteZh:
      '猪屠宰与分割工序（步骤 15–24：接收与暂养、致昏与放血、浸烫、脱毛/去皮/上架/燎毛与修整、去头、开膛、内脏处理、终洗与抗菌干预、胴体冷却）的潜在危害、常用控制示例与建议验证问题；对应本库 FSIS 工序矩阵 swine 段（9 组 27 行）。',
    keywordsZh: ['猪屠宰', '猪', '猪肉', 'swine', 'pork', '屠宰', '分割', '沙门氏菌', 'Trichinella spiralis', '旋毛虫', 'Toxoplasma gondii', '弓形虫', '胴体', '冷却'],
    cfrAnchors: ['416.4', '416.13', '417.2', '417.3', '417.4'],
  },
  {
    code: 'POULTRY',
    titleEn: 'Process Steps, Potential Hazards, and Frequently Used Controls: Poultry Slaughter',
    titleZh: '禽屠宰：工序、潜在危害与常用控制',
    shortLabelZh: '禽屠宰',
    tocLabelZh: '禽屠宰',
    kind: 'section',
    firstPage: 25,
    lastPage: 33,
    preserveLines: false,
    methodNoteZh:
      '禽屠宰工序（步骤 25–33：接收活禽与挂禽、致昏与放血、浸烫、脱毛、去头去脚、开膛、内脏处理、终洗与抗菌干预、胴体冷却）的潜在危害、常用控制示例与建议验证问题；对应本库 FSIS 工序矩阵 poultry 段（7 组 21 行）。',
    keywordsZh: ['禽屠宰', '禽', '鸡', '火鸡', 'poultry', 'chicken', 'turkey', '屠宰', '沙门氏菌', 'Campylobacter', '弯曲菌', '胴体', '冷却'],
    cfrAnchors: ['416.4', '416.13', '417.2', '417.3', '417.4'],
  },
  {
    code: 'PROCESSING',
    titleEn: 'Process Steps, Potential Hazards, and Frequently Used Controls: Processing',
    titleZh: '肉禽加工：工序、潜在危害与常用控制',
    shortLabelZh: '肉禽加工',
    tocLabelZh: '肉禽加工',
    kind: 'section',
    firstPage: 34,
    lastPage: 58,
    preserveLines: false,
    methodNoteZh:
      '非屠宰的肉禽加工工序（步骤 34–58：原料接收、解冻、分割修整、绞制、腌制/发酵、干燥、蒸煮、冷却、切片、包装与金属探测等，按产品加工类别标注适用性）的潜在危害、常用控制示例与建议验证问题；对应本库 FSIS 工序矩阵 processing 段（24 组 76 行）。',
    keywordsZh: ['肉禽加工', '加工', 'processing', '原料接收', '解冻', '绞制', '腌制', '发酵', '干燥', '蒸煮', '冷却', '切片', '包装', '金属探测', '李斯特菌', '金黄色葡萄球菌', '肉毒梭菌'],
    cfrAnchors: ['416.4', '416.13', '417.2', '417.3', '417.4'],
  },
  {
    code: 'GLOSSARY',
    titleEn: 'Glossary',
    titleZh: '术语表',
    shortLabelZh: '术语表',
    tocLabelZh: '术语表',
    kind: 'glossary',
    firstPage: 59,
    lastPage: 62,
    preserveLines: false,
    methodNoteZh:
      '指南使用的微生物、工艺与法规术语解释（如 STEC、沙门氏菌、李斯特菌、肉毒梭菌、水分活度、pH、发酵与干燥相关术语），帮助理解工序矩阵与验证问题中的措辞。',
    keywordsZh: ['术语表', 'Glossary', 'STEC', 'O157:H7', '沙门氏菌', '单核细胞增生李斯特菌', '肉毒梭菌', '水分活度', 'pH', '发酵', '干燥', 'degree hours'],
    cfrAnchors: ['417.1', '417.2'],
  },
  {
    code: 'REFERENCES',
    titleEn: 'References',
    titleZh: '参考文献与链接',
    shortLabelZh: '参考文献',
    tocLabelZh: '参考文献',
    kind: 'references',
    firstPage: 63,
    lastPage: 66,
    preserveLines: true,
    methodNoteZh:
      '指南正文引用的 FSIS 合规指南、指令、联邦法规与外部资料链接（含 9 CFR 相关条款、FSIS 指令与合规指南），其中部分链接为成文时地址，引用前请核对现行版本。',
    keywordsZh: ['参考文献', 'References', '法规链接', 'FSIS 指令', '合规指南', 'Compliance Guideline', '9 CFR 430', '9 CFR 381'],
    cfrAnchors: ['417.2', '417.4'],
  },
];

const FOOTER_1 = /^Guidance documents lack the force and effect of law/i;
const FOOTER_2 = /^USDA may not cite, use, or rely on any guidance/i;
const PAGE_NUM_RE = /^(?:\d{1,3}|[ivx]{1,4})$/;
const TOC_LEADER_RE = /(?:\.{4,}|…{2,})/;
const GLOSSARY_TERM_RE = /^[A-Z][A-Za-z0-9 ,/()'’\-]{2,95}:\s*$/;

function cleanPage(raw: string, preserveLines: boolean): string {
  const all = raw
    .replace(/\r/g, '')
    .replace(/\u0002/g, '-')
    .split('\n')
    .map((s) => s.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);
  let end = all.length;
  while (end > 0 && (FOOTER_1.test(all[end - 1]) || FOOTER_2.test(all[end - 1]))) end -= 1;
  const lines = all.slice(0, end);
  // Drop the printed page number that sits immediately above the repeated footer.
  if (lines.length && PAGE_NUM_RE.test(lines[lines.length - 1])) lines.pop();
  if (!lines.length) return '';

  let text = '';
  let prev = '';
  for (const line of lines) {
    const startNew =
      !text ||
      preserveLines ||
      /^[•▪]/.test(line) ||
      /^\d+\.\s/.test(line) ||
      /^https?:\/\//.test(line) ||
      TOC_LEADER_RE.test(line) ||
      GLOSSARY_TERM_RE.test(line) ||
      prev.endsWith(':');
    text += startNew ? (text ? '\n' : '') + line : ' ' + line;
    prev = line;
  }
  return text.replace(/[ \t]{2,}/g, ' ').trim();
}

const units: Array<Record<string, unknown>> = [];
const sections: Array<Record<string, unknown>> = [];
let totalParagraphs = 0;

for (const [idx, meta] of UNIT_META.entries()) {
  const code = meta.code;
  const id = code.toLowerCase();
  const itemId = `fsis-guide-${id}`;
  const citation = `FSIS 肉禽指南 2018 · ${meta.tocLabelZh}`;
  const paragraphs: string[] = [];
  for (let p = meta.firstPage; p <= meta.lastPage; p++) {
    const text = cleanPage(rawPages[p - 1] ?? '', meta.preserveLines);
    if (text) paragraphs.push(`[PDF p.${p}] ${text}`);
  }
  if (!paragraphs.length) throw new Error(`${code} 无正文段落`);
  const firstPlain = paragraphs[0].replace(/^\[PDF p\.\d+\]\s*/, '');
  const summaryExcerpt = firstPlain.slice(0, 220).trim();
  totalParagraphs += paragraphs.length;

  units.push({
    id,
    code,
    order: idx + 1,
    kind: meta.kind,
    num: idx + 1,
    titleEn: meta.titleEn,
    titleZh: meta.titleZh,
    shortLabelZh: meta.shortLabelZh,
    firstPage: meta.firstPage,
    lastPage: meta.lastPage,
    pageCount: meta.lastPage - meta.firstPage + 1,
    paragraphCount: paragraphs.length,
    methodNoteZh: meta.methodNoteZh,
    keywordsZh: meta.keywordsZh,
    cfrAnchors: meta.cfrAnchors,
    itemId,
    citation,
  });

  sections.push({
    id: itemId,
    unitId: id,
    unitCode: code,
    unitKind: meta.kind,
    unitOrder: idx + 1,
    secNum: code,
    citation,
    titleZh: meta.titleZh,
    titleEn: meta.titleEn,
    pdfPageStart: meta.firstPage,
    pdfPageEnd: meta.lastPage,
    summaryExcerpt,
    paragraphs,
  });
}

const payload = {
  version: VERSION,
  snapshotDate: CAPTURED_ON,
  sourceTitle: 'Meat and Poultry Hazards and Controls Guide (USDA FSIS, March 2018)',
  originalPdfName: 'FSIS. Meat and Poultry Hazards and Controls Guide.pdf',
  pdfFile: 'guide-FSIS-201803.pdf',
  pdfSha256: EXPECT_PDF_SHA,
  textSha256: EXPECT_TEXT_SHA,
  indexSha256: EXPECT_INDEX_SHA,
  pageCount: rawPages.length,
  guideUrl: GUIDE_URL,
  copyrightPolicy:
    'USDA FSIS publication (Meat and Poultry Hazards and Controls Guide, March 2018). The cover states guidance documents lack the force and effect of law unless expressly authorized by statute or incorporated into a contract. Source file, edition date and SHA-256 are recorded for traceability; the local archive was user-supplied and not byte-compared with fsis.usda.gov.',
  noticeZh:
    '本单元为 USDA FSIS《Meat and Poultry Hazards and Controls Guide》2018 年 3 月版的英文原文逐页提取，供检索和阅读核对；指南为检查人员核查参考与非约束性指导（封面载明不具法律强制力），不是 9 CFR 416/417 法规正文。原文表格在纯文本提取中版式可能不完整，请以官方 PDF 为准。',
  units,
  sections,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const json = JSON.stringify(payload, null, 2) + '\n';
fs.writeFileSync(OUT, json, 'utf8');
const outSha = sha256(Buffer.from(json, 'utf8'));
console.log(`Built ${OUT}`);
console.log(
  `Units: ${units.length}, paragraphs: ${totalParagraphs}, pages: ${rawPages.length}, size: ${Buffer.byteLength(json)} bytes, sha256: ${outSha}`,
);
for (const u of units) {
  console.log(
    `  ${String(u.code).padEnd(11)} p.${String(u.firstPage).padStart(2)}-${String(u.lastPage).padStart(2)} paragraphs=${String(u.paragraphCount).padStart(2)} ${u.titleZh}`,
  );
}
