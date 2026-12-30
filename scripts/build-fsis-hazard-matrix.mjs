// Reproducible extractor for the committed FSIS process-step hazard & control matrix snapshot.
// Reads the local SHA-256 verified archive (benchmark/m0/sources: PDF + extract-FS18/index.json
// produced by benchmark/m0/guideIndex.py). Neither the PDF nor the full page index is committed
// per benchmark/m0/sources/.gitignore. Writes only compact process-step structures, verification
// questions and hazard/control texts into src/modules/knowledge/data/fsisHazardMatrix.json.
// Re-running against unmodified local sources produces byte-identical output (no timestamps).
// Usage: node scripts/build-fsis-hazard-matrix.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'benchmark', 'm0', 'sources');
const OUT = join(root, 'src', 'modules', 'knowledge', 'data', 'fsisHazardMatrix.json');

const EXPECT_PDF_SHA = '5e043aad76b162a8a4da4f19f840dbd364c4ad3af8398c38b659d7b36c4a3e39';
const EXPECT_INDEX_SHA = '827fe69fa712ea46ebe5e641affe481fffc59610d8052f8656a9696c85b426fd';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const pdfSha = sha(readFileSync(join(srcDir, 'guide-FSIS-201803.pdf')));
if (pdfSha !== EXPECT_PDF_SHA) throw new Error('FSIS PDF SHA-256 mismatch: ' + pdfSha);
const idxBytes = readFileSync(join(srcDir, 'extract-FS18', 'index.json'));
const idxSha = sha(idxBytes);
if (idxSha !== EXPECT_INDEX_SHA) throw new Error('extract-FS18/index.json SHA-256 mismatch: ' + idxSha);

const data = JSON.parse(idxBytes.toString('utf8'));
if (data.sha256 !== EXPECT_PDF_SHA || data.source !== 'guide-FSIS-201803.pdf') {
  throw new Error('index source metadata mismatch');
}

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// Split wrapped PDF lines back into bullet items for hazards and controls.
function bullets(text) {
  const t = String(text ?? '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const parts = t.split(/(?=• )/g).map((x) => x.replace(/^•\s*/, '').trim()).filter(Boolean);
  return parts.length ? parts : [t];
}

const SECTION_META = {
  beef: { zh: '牛屠宰与分割', label: 'Beef (slaughter)', order: 1 },
  swine: { zh: '猪屠宰与分割', label: 'Pork (slaughter)', order: 2 },
  poultry: { zh: '禽屠宰', label: 'Poultry (slaughter)', order: 3 },
  processing: { zh: '肉禽加工（非屠宰）', label: 'Meat and poultry processing', order: 4 },
};

const STEP_ZH = {
  'FS-7': '接收与暂养（牛）',
  'FS-9': '致昏/电击枪击、放血与剥皮',
  'FS-10': '去头与去除食管（rodding weasand）',
  'FS-11': '开膛去内脏（牛）',
  'FS-12': '内脏与可食副产物（杂碎）处理（牛）',
  'FS-13': '终洗及抗菌干预（牛）',
  'FS-14': '胴体冷却（牛）',
  'FS-15': '接收与暂养（猪）',
  'FS-16': '致昏与放血（猪）',
  'FS-17': '烫毛/浸烫（猪）',
  'FS-18': '脱毛、去皮、上架、燎毛与修整（猪）',
  'FS-20': '开膛前清洗及抗菌干预（猪）',
  'FS-21': '开膛去内脏（猪）',
  'FS-22': '内脏与可食副产物处理（猪）',
  'FS-23': '终洗及抗菌干预（猪）',
  'FS-24': '胴体冷却（猪）',
  'FS-25': '活禽接收与挂鸡',
  'FS-27': '致昏与放血（禽）',
  'FS-28': '浸烫（禽）',
  'FS-29': '拔羽/脱毛（禽）',
  'FS-30': '开膛去内脏（禽，含内脏采收）',
  'FS-32': '再加工与挽救处理（禽）',
  'FS-33': '冷却（禽）',
  'FS-34': '接收生肉/禽原料',
  'FS-36': '使用前生肉/禽配料储存',
  'FS-37': '包装材料与非肉类配料接收与储存',
  'FS-38': '冷冻生肉/禽解冻与回温',
  'FS-39': '称重与配料',
  'FS-40': '腌制（curing）',
  'FS-41': '混合/绞碎/去骨/分割/预拌/成型/灌肠/注射/滚揉/嫩化',
  'FS-42': '返工料（rework）',
  'FS-43': '发酵/酸化',
  'FS-44': '蒸煮/熏制（全熟）',
  'FS-45': '加热/熏制/烘烤/裹粉预炸（未全熟）',
  'FS-46': '干燥',
  'FS-47': '熟制品冷却/稳定化/盐水冷却',
  'FS-48': '即食产品熟制后处理（剥皮/切片/切碎/拌料/再包装）',
  'FS-49': '即食产品后杀菌处理',
  'FS-50': '灌装（罐或耐蒸煮袋）',
  'FS-51': '封口/封罐/压盖',
  'FS-52': '高温杀菌（retort）',
  'FS-53': '罐头冷却',
  'FS-54': '包装/贴标',
  'FS-55': '超高压处理（HPP）',
  'FS-56': '生制品辐照',
  'FS-57': '成品储存',
  'FS-58': '运输发运',
};

const HAZARD_TYPE_ZH = { Biological: '生物性危害', Chemical: '化学性危害', Physical: '物理性危害' };

// map processingIndex categories by (pdf, scope) for precise scope lookup
const procIndex = data.processingIndex.map((p) => ({ pdf: p.pdf, scope: p.scope || '', categories: p.categories }));

const groups = Object.values(data.groups)
  .sort((a, b) => a.first - b.first || a.last - b.last)
  .map((g) => {
    const key = Object.keys(data.groups).find((k) => data.groups[k] === g);
    const sectionMeta = SECTION_META[g.section];
    if (!sectionMeta) throw new Error('unknown FSIS section ' + g.section);
    const stepEn = clean(g.step).replace(/ \.$/, '.');
    const scopeEntries = (g.scope || []).map((s) => {
      const match = procIndex.find((p) => p.pdf === s.pdf && p.scope === (s.scope || ''))
        || procIndex.find((p) => p.pdf === s.pdf);
      return {
        pdfPage: s.pdf,
        labelEn: s.scope || null,
        categoriesEn: match ? match.categories : [],
      };
    });
    if (g.first >= 34 && scopeEntries.length === 0) throw new Error('processing group missing scope ' + key);
    const notes = (g.notes || []).map((n) => ({ pdfPage: n.pdf, textEn: clean(n.text) }));
    return {
      id: key,
      section: g.section,
      sectionZh: sectionMeta.zh,
      sectionEn: sectionMeta.label,
      sectionOrder: sectionMeta.order,
      pdfFirst: g.first,
      pdfLast: g.last,
      stepEn,
      stepZh: STEP_ZH[key],
      scopeEntries,
      questionsEn: g.questions.map(clean),
      notes,
    };
  });

if (Object.keys(STEP_ZH).length !== groups.length) {
  const missing = groups.filter((g) => !g.stepZh).map((g) => g.id);
  if (missing.length || Object.keys(STEP_ZH).length !== 47) throw new Error('STEP_ZH mismatch: ' + missing.join(','));
}

const groupById = new Map(groups.map((g) => [g.id, g]));
const rows = data.rows.map((r) => {
  const g = groupById.get(r.group);
  if (!g) throw new Error('row with unknown group ' + r.id);
  const hazardEn = clean(r.hazard);
  const m = hazardEn.match(/^(Biological|Chemical|Physical)\s*[—–-]\s*(.*)$/);
  const hazardType = m ? m[1] : '';
  const hazardCore = m ? m[2].trim() : hazardEn;
  return {
    id: r.id,
    group: r.group,
    section: g.section,
    pdfPage: r.pdf,
    hazardType: hazardType,
    hazardTypeZh: HAZARD_TYPE_ZH[hazardType] || '',
    hazardEn,
    hazardCoreEn: hazardCore,
    controlsBulletsEn: bullets(r.controls),
    hasControlsText: Boolean(String(r.controls || '').trim()),
    sharedRow: Boolean(r.shared),
    noCommonHazard: Boolean(r.noCommon),
    // shared hazard rows in the PDF: controls belong to the vertical span covering multiple hazard rows
    controlsSharedSpan: Boolean(r.shared),
    hazardBox: r.bbox.map((x) => Math.round(x * 100) / 100),
    controlBox: r.controlBox.map((x) => Math.round(x * 100) / 100),
  };
});

const cats = [
  'Raw Intact',
  'Raw Non-Intact',
  'Fully Cooked, Not Shelf-Stable',
  'Heat Treated, Not Fully Cooked',
  'Heat Treated Shelf-Stable',
  'Not Heat Treated Shelf-Stable',
  'Secondary Inhibitors',
  'Thermally Processed, Commercially Stable',
];

const payload = {
  version: '2026-12-30.1',
  sourceTitle: 'FSIS Meat and Poultry Hazards and Controls Guide (March 2018 edition)',
  // Keep consistent with references.FS.url in src/lib/hazardKnowledge.ts (locked module, read-only).
  sourceUrl: 'https://www.fsis.usda.gov/sites/default/files/import/Meat_and_Poultry_Hazards_Controls_Guide_10042005.pdf',
  sourcePdfFile: 'guide-FSIS-201803.pdf',
  sourcePdfSha256: EXPECT_PDF_SHA,
  sourceIndexSha256: EXPECT_INDEX_SHA,
  originNote: '用户提供，检查人员核查参考，不作为企业法规义务，未与官网逐字节比对',
  copyrightPolicy: 'USDA FSIS government works are generally public domain (17 U.S.C. §105). Source attribution and provenance note retained.',
  note: 'Process step -> potential hazard -> common controls snapshot from the March 2018 FSIS Meat and Poultry Hazards and Controls Guide (steps 7-58 PDF pages). Local archive provenance: user-supplied copy, not byte-compared with fsis.usda.gov. Guide examples are not a complete hazard list; "No common hazard" reflects the guide row wording only. Non-binding reference: does not decide hazard significance, CCP or OPRP.',
  generalQuestionsEn: data.general.map(clean),
  productCategoriesEn: cats,
  groupCount: groups.length,
  rowCount: rows.length,
  questionCount: groups.reduce((n, g) => n + g.questionsEn.length, 0),
  groups,
  rows,
};

const json = JSON.stringify(payload, null, 2) + '\n';
writeFileSync(OUT, json, 'utf8');
console.log('wrote', OUT, 'bytes=', Buffer.byteLength(json), 'sha256=', sha(Buffer.from(json, 'utf8')));
console.log('groups=', groups.length, 'rows=', rows.length, 'questions=', payload.questionCount, 'general=', data.general.length);
