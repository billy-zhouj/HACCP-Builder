import {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  TableLayoutType,
  AlignmentType,
  BorderStyle,
  Footer,
  PageNumber,
  TextRun,
  PageOrientation,
  SectionType,
} from 'docx';
import { TEMPLATE_DISCLAIMER } from '@/domain/plan/haccpPlanExtras';
import { sortByCatalogOrder } from '@/domain/sop/sopCatalog';
import { markdownToBlocks, type ListCounter, type MdNumberingConfig } from './shared';

export interface SupportSopItem {
  id: string;
  templateKey: string;
  title: string;
  content: string;
}

export interface SupportExportSource {
  companyName: string;
  planName: string;
  sops: SupportSopItem[];
  /** Defaults to current date in production; golden tests inject a fixed date for determinism. */
  exportDate?: Date;
}

const W = 9638;

function makeListTable(rows: string[][], widths: number[]): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: '666666' };
  return new Table({
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ['序号', '文件名称', '类别', '备注'].map(
          (t, i) =>
            new TableCell({
              width: { size: widths[i], type: WidthType.DXA },
              shading: { fill: 'E8EEF5' },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: t, bold: true, size: 20 })],
                }),
              ],
            }),
        ),
      }),
      ...rows.map(
        (r) =>
          new TableRow({
            cantSplit: true,
            children: r.map(
              (c, i) =>
                new TableCell({
                  width: { size: widths[i], type: WidthType.DXA },
                  children: [
                    new Paragraph({
                      alignment: i === 0 || i === 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
                      spacing: { after: 40 },
                      children: [new TextRun({ text: c, size: 19 })],
                    }),
                  ],
                }),
            ),
          }),
      ),
    ],
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    borders: {
      top: border, bottom: border, left: border, right: border,
      insideHorizontal: border, insideVertical: border,
    },
  });
}

function categoryLabel(key: string): string {
  if (key === 'recall') return '召回计划';
  if (key.startsWith('special_')) return '专项计划';
  if (key.startsWith('sc_')) return 'SC 管理制度';
  if (key.startsWith('ssop_') || key === 'sanitation') return 'SSOP';
  if (key.startsWith('gmp_') || key.startsWith('pre_operational') || key === 'preventive_maintenance' || key === 'corporate_structure' || key === 'job_descriptions' || key === 'personnel_training' || key === 'vendor_qualification' || key === 'transportation_guarantee') return 'GMP / 前提方案';
  return '运行 SOP / 食品安全';
}

/**
 * 生成配套模板汇编（或单份模板）Word 文件。
 * 与独立《危害控制计划》分开：封面与每份正文前均强制附上“仅供参考、按生产实际修改后受控执行”声明。
 */
export async function buildSupportTemplatesDocx(source: SupportExportSource): Promise<Buffer> {
  const sops = sortByCatalogOrder(source.sops);
  const counter: ListCounter = { next: 1 };
  const numbering: MdNumberingConfig[] = [];
  const seenRefs = new Set<string>();

  const widths = [900, 4938, 1800, 2000];
  const children: Array<Paragraph | Table> = [];

  // 封面
  children.push(
    new Paragraph({ spacing: { before: 1600, after: 360 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: source.companyName, bold: true, size: 40 })] }),
    new Paragraph({ spacing: { after: 200 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: sops.length === 1 ? sops[0].title : '食品安全管理体系配套文件汇编', bold: true, size: 44 })] }),
    new Paragraph({ spacing: { after: 600 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: '（前提方案 / SSOP / 运行 SOP / SC 管理制度 / 专项计划 参考模板）', size: 24 })] }),
    new Paragraph({
      spacing: { after: 400, line: 340 },
      shading: { fill: 'FFF8E6' },
      children: [new TextRun({ text: TEMPLATE_DISCLAIMER, bold: true, size: 22, color: '8A4B00' })],
    }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: `关联 HACCP 计划：${source.planName}`, size: 20 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `导出日期：${(source.exportDate ?? new Date()).toLocaleDateString('zh-CN')}　共收录 ${sops.length} 份文件`, size: 20 })] }),
  );

  // 文件清单页
  children.push(
    new Paragraph({
      text: '收录文件清单',
      heading: HeadingLevel.HEADING_1,
      pageBreakBefore: true,
      spacing: { after: 200 },
    }),
    makeListTable(
      sops.map((s, i) => [String(i + 1), s.title, categoryLabel(s.templateKey), '参考模板，须修改后受控']),
      widths,
    ),
  );

  // 各份文件正文：每份另起一页，标题前强制声明
  for (const s of sops) {
    children.push(
      new Paragraph({
        text: s.title,
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: true,
        spacing: { after: 120 },
      }),
      new Paragraph({
        spacing: { after: 200, line: 300 },
        shading: { fill: 'FFF8E6' },
        children: [new TextRun({ text: TEMPLATE_DISCLAIMER, italics: true, size: 18, color: '8A4B00' })],
      }),
    );
    const { blocks, numbering: n } = markdownToBlocks(s.content, 1, counter, false);
    children.push(...blocks);
    for (const item of n) {
      if (!seenRefs.has(item.reference)) {
        seenRefs.add(item.reference);
        numbering.push(item);
      }
    }
  }

  const doc = new Document({
    creator: 'HACCP-Builder',
    title: sops.length === 1 ? `${sops[0].title}（参考模板）` : `${source.companyName} 配套文件参考汇编`,
    styles: { default: { document: { run: { font: { ascii: 'Times New Roman', eastAsia: 'SimSun' }, size: 21 } } } },
    features: { updateFields: true },
    ...(numbering.length ? { numbering: { config: numbering } } : {}),
    sections: [
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: '第 ', size: 18 }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 18 }),
                  new TextRun({ text: ' 页 / 共 ', size: 18 }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18 }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
