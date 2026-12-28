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
  VerticalAlign,
  PageOrientation,
  SectionType,
  HeightRule,
} from 'docx';
import type { HaccpPlanSource } from '@/domain/plan/haccpPlanModel';
import { buildHaccpPlanModel, type KeyValueTableModel } from '@/domain/plan/haccpPlanModel';
import {
  TEMPLATE_DISCLAIMER,
} from '@/domain/plan/haccpPlanExtras';
import {
  CORRECTIVE_ACTION_PROCEDURE_MD,
  CCP_VERIFICATION_PROCEDURE_MD,
} from '@/domain/plan/haccpPlanProcedures';
import { markdownToBlocks, type ListCounter, type MdNumberingConfig } from '@/lib/exportDocx';

const PORTRAIT_W = 9638;  // A4 纵向 11906 - 2×1134
const LANDSCAPE_W = 15138; // A4 横向 16838 - 2×850

const DIRECTORY_ITEMS = [
  '1  颁布令',
  '2  任命书',
  '3  食品安全小组岗位职责',
  '4  原辅料、包装材料、添加剂描述',
  '5  终产品描述',
  '6  生产工艺流程及描述',
  '7  危害分析工作单',
  '8  危害控制计划表',
  '9  OPRP 控制表',
  '10  关键限值（CL）的制定依据',
  '11  纠正措施程序',
  '12  CCP 验证程序',
  '13  前提方案（PRP）与支撑文件清单',
];

function pw(pcts: number[], total: number): number[] {
  const raw = pcts.map((p) => Math.round((total * p) / 100));
  const diff = total - raw.reduce((a, b) => a + b, 0);
  raw[raw.length - 1] += diff;
  return raw;
}

function textParas(text: string, opts: { size?: number; bold?: boolean; center?: boolean; after?: number } = {}) {
  const lines = String(text ?? '').split('\n');
  return lines.map(
    (line) =>
      new Paragraph({
        alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: opts.after ?? 40, line: 260 },
        children: [new TextRun({ text: line, bold: opts.bold, size: opts.size ?? 20 })],
      }),
  );
}

function cell(
  text: string,
  widthDxa: number,
  opts: {
    bold?: boolean;
    header?: boolean;
    center?: boolean;
    size?: number;
    rowSpan?: number;
    columnSpan?: number;
    label?: boolean;
  } = {},
): TableCell {
  return new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    columnSpan: opts.columnSpan && opts.columnSpan > 1 ? opts.columnSpan : undefined,
    rowSpan: opts.rowSpan && opts.rowSpan > 1 ? opts.rowSpan : undefined,
    verticalAlign: VerticalAlign.CENTER,
    shading: opts.header ? { fill: 'E8EEF5' } : opts.label ? { fill: 'F5F7FA' } : undefined,
    children: textParas(text, {
      size: opts.size ?? 19,
      bold: opts.bold || opts.header || opts.label,
      center: opts.center || opts.header,
    }),
  });
}

function makeTable(
  widths: number[],
  rows: TableRow[],
  opts: { center?: boolean; fontSize?: number } = {},
): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: '555555' };
  return new Table({
    rows,
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    ...(opts.center ? { alignment: AlignmentType.CENTER } : {}),
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '888888' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '888888' },
    },
  });
}

function dataRows(rows: string[][], widths: number[], size = 19): TableRow[] {
  return rows.map(
    (r) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, widths[i], { size })) }),
  );
}

function kvTable(rows: Array<[string, string]>, totalW = PORTRAIT_W): Table {
  const widths = pw([24, 76], totalW);
  return makeTable(
    widths,
    rows.map(
      ([k, v]) =>
        new TableRow({
          cantSplit: true,
          children: [cell(k, widths[0], { label: true, size: 19 }), cell(v, widths[1], { size: 19 })],
        }),
    ),
  );
}

function h1(text: string, pageBreakBefore = true): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore,
    spacing: { before: 180, after: 160 },
  });
}

function h2(text: string): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 160, after: 100 },
  });
}

function para(text: string, opts: { bold?: boolean; center?: boolean; right?: boolean; size?: number; spacingAfter?: number } = {}): Paragraph {
  return new Paragraph({
    alignment: opts.center ? AlignmentType.CENTER : opts.right ? AlignmentType.RIGHT : AlignmentType.JUSTIFIED,
    spacing: { after: opts.spacingAfter ?? 120, line: 300 },
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ?? 21 })],
  });
}

function blank(n = 1): Paragraph[] {
  return Array.from({ length: n }, () => new Paragraph({ text: '', spacing: { after: 120 } }));
}

function footer() {
  return new Footer({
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
  });
}

export async function buildHaccpPlanDocx(plan: HaccpPlanSource): Promise<Buffer> {
  const m = buildHaccpPlanModel(plan);
  const dc = m.docControl;

  const listCounter: ListCounter = { next: 1 };
  const numbering: MdNumberingConfig[] = [];
  const seenRefs = new Set<string>();
  const pushMarkdown = (md: string, demote = 0) => {
    const { blocks, numbering: n } = markdownToBlocks(md, demote, listCounter, false);
    for (const item of n) {
      if (!seenRefs.has(item.reference)) {
        seenRefs.add(item.reference);
        numbering.push(item);
      }
    }
    return blocks;
  };

  // ============ Section 1: Portrait（封面—第 6 章） ============
  const front: Array<Paragraph | Table> = [];

  // 封面
  front.push(...blank(4));
  front.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 360 },
      children: [new TextRun({ text: m.companyName, bold: true, size: 44 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 },
      children: [new TextRun({ text: '危害控制计划', bold: true, size: 52 })],
    }),
    ...blank(1),
  );
  const coverW = pw([30, 70], 7200);
  front.push(
    makeTable(
      coverW,
      [
        ['文件编号：', dc.docNo],
        ['版本版次：', dc.version],
        ['编    写：', dc.preparedBy],
        ['审    核：', dc.reviewedBy],
        ['批    准：', dc.approvedBy],
        ['受控状态：', dc.controlledStatus],
      ].map(
        ([k, v]) =>
          new TableRow({
            cantSplit: true,
            height: { value: 680, rule: HeightRule.ATLEAST },
            children: [cell(k, coverW[0], { size: 24, bold: true }), cell(v, coverW[1], { size: 24 })],
          }),
      ),
      { center: true },
    ),
  );
  front.push(...blank(2));
  front.push(
    para(`${dc.issueDate} 发布    ${dc.effectiveDate} 实施`, { center: true, bold: true, size: 22 }),
    para('该文件为本公司内部运作之受控文件，未经批准不可擅自复印或带离。', { center: true, size: 20 }),
    ...blank(1),
    para(TEMPLATE_DISCLAIMER, { size: 18 }),
  );

  // 修改页
  front.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore: true,
      spacing: { before: 200, after: 300 },
      children: [new TextRun({ text: '修  改  页', bold: true, size: 32 })],
    }),
  );
  const revW = pw([16, 30, 34, 20], PORTRAIT_W);
  const revRows: TableRow[] = [
    new TableRow({
      cantSplit: true,
      children: [cell('文件名称', revW[0], { label: true }), cell('危害控制计划', revW[1] + revW[2] + revW[3], { columnSpan: 3 })],
    }),
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ['修改页次', '更改前内容提要', '更改后内容提要', '修改日期'].map((t, i) => cell(t, revW[i], { header: true })),
    }),
    ...Array.from(
      { length: 8 },
      () =>
        new TableRow({
          cantSplit: true,
          height: { value: 640, rule: HeightRule.ATLEAST },
          children: revW.map((w) => cell('', w, { size: 20 })),
        }),
    ),
  ];
  front.push(makeTable(revW, revRows));

  // 目录页（静态 13 项目录 + 章名清晰可读，避免各查看器域未更新导致空白目录）
  front.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      pageBreakBefore: true,
      spacing: { before: 160, after: 280 },
      children: [new TextRun({ text: '目  录', bold: true, size: 32 })],
    }),
    ...DIRECTORY_ITEMS.map(
      (item) =>
        new Paragraph({
          spacing: { after: 140, line: 280 },
          children: [new TextRun({ text: item, size: 24 })],
        }),
    ),
    para('注：本计划书各级章节已应用标准标题样式，如需自动页码目录可在 Word/WPS 中“引用 → 目录”插入并更新域。', { size: 18 }),
  );

  // 1 颁布令
  front.push(
    h1('1. 关于实施危害控制计划'),
    para('颁  布  令', { center: true, bold: true, size: 32, spacingAfter: 260 }),
    para(`${m.companyName}为保证食品安全，规范食品生产危害分析与关键控制点（HACCP）管理，依据 ISO 22000:2018、GB 14881-2025《食品生产通用卫生规范》以及适用的前提方案标准与 FSSC 22000 附加要求（如适用），结合本企业产品工艺与生产实际，组织编制了本《危害控制计划》。`),
    para('本计划明确了食品安全小组职责、原辅料与终产品特性、生产工艺流程、危害分析与控制措施、CCP/OPRP 监控要求、关键限值制定依据、纠正措施程序及 CCP 验证程序，是公司食品安全管理体系的核心受控文件。'),
    para('本计划自发布实施之日起执行。公司全体员工必须严格遵照本计划及配套受控程序文件执行，任何偏离均须按第 11 章程序处理；未经规定程序批准，不得擅自更改关键限值或删减监控环节。'),
    para('特此颁布。'),
    ...blank(2),
    para(`总经理签名：${dc.generalManager}`, { right: true }),
    para(`日期：${dc.issueDate}`, { right: true }),
  );

  // 2 任命书
  front.push(
    h1('2. 食品安全小组和组长 任 命 书'),
    para(`为建立、实施、保持和持续改进食品安全管理体系，确保《危害控制计划》有效运行，经总经理研究决定，成立 ${m.companyName} 食品安全小组（HACCP 小组），并任命如下：`),
    para(`小组组长：${dc.groupLeaderName}`, { bold: true }),
    para(`小组成员（全体成员）：${dc.memberNames}`, { bold: true }),
    para('食品安全小组组长履行下列职责：', { bold: true }),
    para('1. 策划、组织食品安全管理体系和危害控制计划的建立、实施、保持与更新；'),
    para('2. 组织并领导食品安全小组开展工作，合理分配小组成员职责与任务，协调跨部门沟通；'),
    para('3. 确保食品安全小组成员接受必要的 HACCP、GMP、相关法规与岗位技能培训并具备相应能力；'),
    para('4. 组织危害分析、CCP 与 OPRP 确定、关键限值与行动准则的制定及确认验证工作；'),
    para('5. 主持偏离纠正措施评审、内部审核准备及危害控制计划再分析，定期向总经理报告体系运行有效性与改进需求；'),
    para('6. 负责就食品安全管理体系相关事宜与外部机构（监管部门、认证机构、专业顾问、供应商及客户）进行联络。'),
    para('上述任命自签发之日起生效。'),
    ...blank(2),
    para(`总经理签字：${dc.generalManager}`, { right: true }),
    para(`日期：${dc.issueDate}`, { right: true }),
  );

  // 3 小组职责
  const teamW = pw([14, 18, 14, 18, 36], PORTRAIT_W);
  const teamTableRows = m.teamRows.length
    ? dataRows(m.teamRows, teamW)
    : [new TableRow({ children: [cell('[尚未添加 HACCP 团队成员，请在「2. HACCP 团队」页补充]', PORTRAIT_W, { columnSpan: 5 })] })];
  front.push(
    h1('3. 食品安全小组岗位职责'),
    h2('3.1 食品安全小组岗位职责'),
    makeTable(teamW, [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ['姓名', '行政职务', '组内职务', '所在部门', '负责职责'].map((t, i) => cell(t, teamW[i], { header: true })),
      }),
      ...teamTableRows,
    ]),
    h2('3.2 食品安全小组成员任职资格标准'),
    para('1. 具备食品科学、食品质量与安全、微生物、生物技术、化工或相关专业背景，或经系统 HACCP/食品安全培训并考核合格，具备岗位所需的专业知识；'),
    para('2. 熟悉本企业生产流程、主要设备工作原理、原辅料特性及现场卫生管理要求，了解产品预期用途与消费对象特点；'),
    para('3. 具备危害识别与风险评估、法规标准检索及记录数据分析能力，能够客观、独立地作出技术判断；'),
    para('4. 责任心强、诚实守信，能够投入必要时间参与危害控制计划制定、现场确认、验证审核与再分析工作，并按要求参加持续培训（具体学历与工作年限门槛由企业结合规模与管理水平确定）。'),
  );

  // 4 原辅料、包材、添加剂描述
  const renderKvList = (list: KeyValueTableModel[], emptyText: string) =>
    list.length
      ? list.flatMap((t) => [kvTable(t.rows), ...blank(1)])
      : [para(emptyText, { size: 19 })];
  front.push(
    h1('4. 原辅料、包装材料、添加剂描述'),
    h2('4.1 原料描述'),
    ...renderKvList(m.rawMaterialTables, '[尚未识别为原料的配方条目；如已有原料被自动归入添加剂或包材，可在「审核与导出 → 计划书补充信息」调整物料类别并补充特性。]'),
    h2('4.2 与食品直接接触包装材料描述'),
    ...renderKvList(m.packMaterialTables, '[尚未识别为食品接触包装材料的条目；请在「7. 配方」录入内包材或在「审核与导出 → 计划书补充信息」将对应物料类别设为“食品接触包装材料”，并补充材质组成与食品接触符合性信息（GB 4806 系列标准）。]'),
    h2('4.3 食品添加剂描述'),
    ...renderKvList(m.addMaterialTables, '[未录入食品添加剂类物料（若产品不使用食品添加剂可保留本节空白说明，使用食品添加剂的请补充品种、功能与使用范围并核对 GB 2760-2024）。]'),
  );

  // 5 终产品描述
  front.push(h1('5. 终产品描述'));
  if (!m.productChapters.length) {
    front.push(para('尚未在系统中添加产品。'));
  } else {
    for (const pc of m.productChapters) {
      front.push(h2(`5.${m.productChapters.indexOf(pc) + 1} ${pc.productName}`), kvTable(pc.productDescTable.rows));
    }
  }

  // 6 工艺流程与描述
  front.push(h1('6. 生产工艺流程及描述'), h2('6.1 工艺流程图'));
  if (!m.productChapters.length) {
    front.push(para('尚未录入工艺步骤。'));
  } else {
    for (const pc of m.productChapters) {
      const boxW = [PORTRAIT_W];
      const flowLines = pc.flowArrowLines.length ? pc.flowArrowLines : ['[尚未录入工艺流程步骤]'];
      front.push(
        para(`产品名称：${pc.productName}`, { bold: true, spacingAfter: 60 }),
        makeTable(
          boxW,
          [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: PORTRAIT_W, type: WidthType.DXA },
                  children: flowLines.map(
                    (l) =>
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 80, line: 280 },
                        children: [new TextRun({ text: l, bold: true, size: 22 })],
                      }),
                  ),
                }),
              ],
            }),
          ],
        ),
      );
      for (const bn of pc.branchNotes) front.push(para(`分支/汇流说明：${bn}`, { size: 19 }));
      front.push(
        para('注：上图依据系统录入工序顺序与 CCP/OPRP 标识自动生成（【CCPn】/【OPRPn】为对应控制点编号）。如现场工艺含复杂多路分支或图形符号要求，可在 Word 中粘贴经现场确认的工艺流程图替换或补充于此框。', { size: 18 }),
        para(`流程现场确认：${pc.flowConfirmedText}`, { size: 19 }),
      );
    }
  }
  front.push(h2('6.2 生产工艺流程描述'));
  for (const pc of m.productChapters) {
    front.push(para(`产品名称：${pc.productName}`, { bold: true, spacingAfter: 60 }));
    for (const d of pc.processDescriptions) {
      const parts = d.description.split('\n');
      front.push(
        new Paragraph({
          spacing: { after: 60, line: 280 },
          children: [
            new TextRun({ text: `（${d.index}）${d.name}${d.badge}：`, bold: true, size: 21 }),
            new TextRun({ text: parts[0] ?? '', size: 21 }),
          ],
        }),
      );
      for (const extra of parts.slice(1)) front.push(para(extra, { size: 19 }));
    }
  }

  // ============ Section 2: Landscape（第 7、8、9 章大表） ============
  const mid: Array<Paragraph | Table> = [];
  const hzPcts = [7, 15, 5, 5, 5, 5, 19, 20, 3, 3, 3, 3, 7];
  const hzW = pw(hzPcts, LANDSCAPE_W);

  const hzHeaderRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        cell('（1）', hzW[0], { header: true, size: 17 }),
        cell('（2）', hzW[1], { header: true, size: 17 }),
        cell('（3）', hzW.slice(2, 5).reduce((a, b) => a + b, 0), { header: true, columnSpan: 3, size: 17 }),
        cell('（4）', hzW[5], { header: true, size: 17 }),
        cell('（5）', hzW[6], { header: true, size: 17 }),
        cell('（6）', hzW[7], { header: true, size: 17 }),
        cell('（7）', hzW.slice(8, 12).reduce((a, b) => a + b, 0), { header: true, columnSpan: 4, size: 17 }),
        cell('（8）', hzW[12], { header: true, size: 17 }),
      ],
    }),
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        cell('加工步骤', hzW[0], { header: true, rowSpan: 2, size: 17 }),
        cell('本工序被引入的受控或增加的潜在危害', hzW[1], { header: true, rowSpan: 2, size: 17 }),
        cell('潜在危害评价', hzW.slice(2, 5).reduce((a, b) => a + b, 0), { header: true, columnSpan: 3, size: 17 }),
        cell('是否显著性危害（Q1）', hzW[5], { header: true, rowSpan: 2, size: 17 }),
        cell('对第（4）栏的判断依据', hzW[6], { header: true, rowSpan: 2, size: 17 }),
        cell('应用什么措施来防止显著危害', hzW[7], { header: true, rowSpan: 2, size: 17 }),
        cell('判断树分析', hzW.slice(8, 12).reduce((a, b) => a + b, 0), { header: true, columnSpan: 4, size: 17 }),
        cell('控制措施', hzW[12], { header: true, rowSpan: 2, size: 17 }),
      ],
    }),
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        cell('严重性', hzW[2], { header: true, size: 17 }),
        cell('可能性', hzW[3], { header: true, size: 17 }),
        cell('风险等级', hzW[4], { header: true, size: 17 }),
        cell('Q2', hzW[8], { header: true, size: 17 }),
        cell('Q3', hzW[9], { header: true, size: 17 }),
        cell('Q4', hzW[10], { header: true, size: 17 }),
        cell('Q5', hzW[11], { header: true, size: 17 }),
      ],
    }),
  ];

  const hzNotes = [
    para('栏位与判断树编号说明：', { bold: true, size: 18, spacingAfter: 40 }),
    para('1. 本表“是否显著性危害（Q1）”栏填写危害显著性评价结论（是/否/待评价）；“风险等级 A–D”为参考细分分级（A/B 对应 S×L 矩阵显著区域，C/D 对应非显著区域，S 或 L 待评价时填“待评”），风险等级不替代显著性结论判定。', { size: 17, spacingAfter: 40 }),
    para('2. 蓝本判断树分析子列编号为 Q2–Q5。本系统采用 Codex 2022 四问判断树（存储字段 ccpQ1–ccpQ4），导出时按顺序填入：Q2 列 ← Codex Q1（能否通过前提方案控制在可接受水平）；Q3 列 ← Codex Q2（本步骤是否存在特定控制措施）；Q4 列 ← Codex Q3（后续步骤是否可消除/降低至可接受水平）；Q5 列 ← Codex Q4（本步骤是否可消除/降低至可接受水平）。“是/否/—”中“—”表示未作答。若贵企业受控判断树定义与此不同，请按企业实际判断树核对调整本四列。', { size: 17, spacingAfter: 40 }),
    para('3. 第（5）栏表头沿用参考蓝本“对第（4）栏的判断依据”表述（其中第（4）栏在蓝本编号体系中指显著性判定栏）；条目按系统实际录入的危害逐行列出，食品欺诈、致敏物质、放射性等类别是否纳入应由企业 HACCP 小组按实际评估确认，未评估不代表无风险。', { size: 17, spacingAfter: 80 }),
  ];

  mid.push(h1('7. 危害分析工作单', false));
  if (!m.productChapters.length) mid.push(para('尚未录入危害分析数据。'));
  for (const pc of m.productChapters) {
    mid.push(para(`产品名称：${pc.productName}`, { bold: true, size: 21 }));
    const rows: TableRow[] = [...hzHeaderRows];
    for (const r of pc.hazardRows) {
      const children: TableCell[] = [];
      if (r.isFirstInStep) children.push(cell(r.stepLabel, hzW[0], { rowSpan: r.stepSpan, size: 16 }));
      const centerIdx = new Set([1, 2, 3, 4, 7, 8, 9, 10, 11]);
      r.cells.forEach((v, i) => {
        children.push(cell(v, hzW[i + 1], { size: 16, center: centerIdx.has(i) }));
      });
      rows.push(new TableRow({ cantSplit: true, children }));
    }
    mid.push(makeTable(hzW, rows), ...blank(0), ...hzNotes);
  }

  // 8 CCP 危害控制计划表 & 9 OPRP 控制表（10 物理列，监控 4 子列）
  // 10 物理列：名称12、危害13、CL/准则13、项目9、方法10、频次8、人6、纠正14、记录8、验证7 = 100
  const ctrlPcts = [12, 13, 13, 9, 10, 8, 6, 14, 8, 7];
  const cw = pw(ctrlPcts, LANDSCAPE_W);
  const ctrlHeader = (first: string, hazardLabel: string, crit: string, fix: string) => [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        cell(first, cw[0], { header: true, rowSpan: 2, size: 17 }),
        cell(hazardLabel, cw[1], { header: true, rowSpan: 2, size: 17 }),
        cell(crit, cw[2], { header: true, rowSpan: 2, size: 17 }),
        cell('监          控', cw.slice(3, 7).reduce((a, b) => a + b, 0), { header: true, columnSpan: 4, size: 17 }),
        cell(fix, cw[7], { header: true, rowSpan: 2, size: 17 }),
        cell('记录', cw[8], { header: true, rowSpan: 2, size: 17 }),
        cell('验证', cw[9], { header: true, rowSpan: 2, size: 17 }),
      ],
    }),
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        cell('监控项目', cw[3], { header: true, size: 17 }),
        cell('监控方法', cw[4], { header: true, size: 17 }),
        cell('监控频次', cw[5], { header: true, size: 17 }),
        cell('监控人', cw[6], { header: true, size: 17 }),
      ],
    }),
  ];

  mid.push(h1('8. 危害控制计划表'));
  if (!m.ccpByProduct.length) {
    mid.push(para('当前计划中尚未按 CCP 管理（管理方式=关键控制点 CCP）的危害条目。如已完成 CCP 判定请核对「预防控制措施」中的管理方式选择。'));
  }
  for (const grp of m.ccpByProduct) {
    mid.push(
      para(`产品名称：${grp.productName}`, { bold: true, size: 21 }),
      makeTable(cw, [...ctrlHeader('关键控制点名称', '显著危害', '关键限值', '纠正措施'), ...dataRows(grp.rows, cw, 17)]),
    );
  }

  mid.push(h1('9. OPRP 控制表'));
  if (!m.oprpByProduct.length) {
    mid.push(para('当前计划中尚未按 OPRP 管理的危害条目。'));
  }
  for (const grp of m.oprpByProduct) {
    mid.push(
      para(`产品名称：${grp.productName}`, { bold: true, size: 21 }),
      makeTable(cw, [...ctrlHeader('控制点名称', '危害', '行动准则', '纠正方法'), ...dataRows(grp.rows, cw, 17)]),
    );
  }

  // ============ Section 3: Portrait（第 10–13 章） ============
  const tail: Array<Paragraph | Table> = [];
  tail.push(
    h1('10. 关键限值（CL）的制定依据', false),
    h2('10.1 关键限值的制定与确认'),
    para('关键限值（Critical Limit，CL）是区分 CCP 是否处于受控状态与安全/不安全操作边界的量化或明确判据（如温度、时间、水分/水活度、pH、金属异物尺寸等）。关键限值的设定必须基于科学证据与法规要求，不得仅以企业现有设备习惯设定值代替安全限值。'),
    para('本节所列数值均直接引用自第 8 章危害控制计划表中已录入的关键限值；各条制定依据若企业尚未在系统中填写补充依据，统一以“[待企业补充…]”标注，定稿受控前必须补齐并附可溯源证据。', { size: 19 }),
  );
  if (!m.clBasisItems.length) {
    tail.push(para('当前计划中尚无 CCP 条目，因此暂无 CCP 关键限值制定依据条目。OPRP 的行动准则依据请结合各 OPRP 控制表与供应商/工艺控制文件核对。'));
  } else {
    tail.push(h2('10.1.1 各 CCP 关键限值制定依据（10.1.1–10.1.' + m.clBasisItems.length + '）'));
    for (const item of m.clBasisItems) {
      tail.push(
        para(item.heading, { bold: true }),
        para(`对应关键限值：${item.criticalLimit}`),
        para(`制定依据：${item.basis}`),
      );
    }
  }
  tail.push(
    h2('10.1.3 关键限值的确认'),
    para('上述关键限值在正式实施前须按第 12 章《CCP 验证程序》12.4.1 完成确认（法规/文献比对、设备能力测试、微生物挑战或热分布试验等）。当原料、配方、工艺、设备或法规标准发生变化时，应重新评估并确认关键限值的适用性。'),
    h2('10.2 相关文件与记录'),
    para('相关文件：本计划第 8、9 章控制表、第 11 章纠正措施程序、第 12 章 CCP 验证程序，以及第 13 章所列配套支撑程序文件。'),
    para('相关记录：各 CCP/OPRP 监控记录表、关键限值确认报告、校准记录与验证检测报告（具体表单编号由企业受控文件体系统一编制）。'),
  );

  tail.push(h1('11. 纠正措施程序'), ...pushMarkdown(CORRECTIVE_ACTION_PROCEDURE_MD, 0));
  tail.push(h1('12. CCP 验证程序'), ...pushMarkdown(CCP_VERIFICATION_PROCEDURE_MD, 0));

  tail.push(
    h1('13. 前提方案（PRP）与支撑文件清单'),
    para('本章仅列出本危害控制计划引用的支撑程序/管理制度文件清单，相关文件的正文不附于本计划书内，由公司按统一受控文件体系编制、审批、发放与管理。用户在配套模板库中选用并生成的文件，经审核修改并纳入后列入下表（未勾选纳入的文件不在此列出）。'),
  );
  if (!m.prpSupportItems.length) {
    tail.push(para('目前尚未选择纳入本计划的配套支撑文件。可在「3. 配套模板库（自愿选用）」按需生成并勾选纳入，或在「审核与导出 → 计划书文控与补充信息」调整纳入范围。'));
  } else {
    const prpW = pw([10, 52, 20, 18], PORTRAIT_W);
    tail.push(
      makeTable(prpW, [
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: ['序号', '支撑程序 / 文件名称', '文件编号', '备注'].map((t, i) => cell(t, prpW[i], { header: true, size: 19 })),
        }),
        ...dataRows(
          m.prpSupportItems.map((p) => [String(p.seq), `《${p.title.replace(/[《》]/g, '')}》`, p.code, '支撑文件']),
          prpW,
          19,
        ),
      ]),
    );
  }
  tail.push(
    para('参考蓝本常见 PRP 构成提示（仅供对照自查，不代表本企业已建立下列文件）：' + m.referencePrpTitles.join('、') + '。', { size: 18 }),
    para(TEMPLATE_DISCLAIMER, { size: 18 }),
  );

  const marginP = { top: 1134, bottom: 1134, left: 1134, right: 1134 };
  const marginL = { top: 850, bottom: 850, left: 850, right: 850 };

  const doc = new Document({
    creator: 'HACCP-Builder',
    title: `${m.companyName} 危害控制计划`,
    styles: {
      default: {
        document: { run: { font: { ascii: 'Times New Roman', eastAsia: 'SimSun' }, size: 21 } },
      },
    },
    features: { updateFields: true },
    ...(numbering.length ? { numbering: { config: numbering } } : {}),
    sections: [
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: marginP },
        },
        footers: { default: footer() },
        children: front,
      },
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE }, margin: marginL },
        },
        footers: { default: footer() },
        children: mid,
      },
      {
        properties: {
          type: SectionType.NEXT_PAGE,
          page: { size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT }, margin: marginP },
        },
        footers: { default: footer() },
        children: tail,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
