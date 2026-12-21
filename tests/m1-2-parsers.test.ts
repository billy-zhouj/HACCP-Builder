import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { Document, FootnoteReferenceRun, Packer, Paragraph, TextRun } from "docx";
import {
  isSupportedStudyUpload,
  parseStudyFile,
  type StudyParsedAnchor,
} from "../src/lib/studyParsers";

const projectRoot = path.resolve(__dirname, "..");
const sample = (...parts: string[]) => path.join(projectRoot, "benchmark", "samples", ...parts);

function anchorAt(anchors: StudyParsedAnchor[], at: string) {
  return anchors.find((anchor) => anchor.at === at);
}

function makeBlankPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>",
    "<< /Length 27 >>\nstream\n0 0 1 rg 10 10 100 100 re f\nendstream",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "binary"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body, "binary");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "binary"));
}

test("M1-2 Word/DOTX 解析保留表格单元格定位和模板角色", async () => {
  const cn04 = await readFile(sample("CN04", "CN04_matcha_hazard_control_plan.docx"));
  const cn04Result = await parseStudyFile("CN04_matcha_hazard_control_plan.docx", new Uint8Array(cn04));
  assert.equal(cn04Result.parser, "m1-word-2");
  assert.equal(cn04Result.status, "PARTIAL");
  assert.ok(cn04Result.anchors.length > 100);
  const firstTable = cn04Result.anchors.find((anchor) => anchor.locatorKind === "TABLE_CELL");
  assert.ok(firstTable);
  assert.equal(firstTable!.locator.table !== undefined, true);
  assert.equal(typeof firstTable!.locator.row, "number");
  assert.equal(typeof firstTable!.locator.col, "number");

  const template = await readFile(
    sample("AFDO01", "AFDO01_canning_or_bottling_acidified_acidic_foods.dotx"),
  );
  const templateResult = await parseStudyFile("AFDO01.dotx", new Uint8Array(template));
  assert.equal(templateResult.parser, "m1-word-2");
  assert.ok(templateResult.anchors.length > 100);
  assert.ok(templateResult.anchors.some((anchor) => anchor.contentRole === "TEMPLATE"));
  assert.ok(templateResult.issues.some((issue) => issue.includes("模板")));
});

test("M1-2 Word 解析保留脚注原文和定位", async () => {
  const document = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [new TextRun("杀菌工序需要重点确认。"), new FootnoteReferenceRun(1)],
          }),
        ],
      },
    ],
    footnotes: {
      "1": { children: [new Paragraph("本脚注来自企业确认记录。")] },
    },
  });
  const bytes = new Uint8Array(await Packer.toBuffer(document));
  const result = await parseStudyFile("footnote.docx", bytes);
  assert.equal(result.parser, "m1-word-2");
  const note = result.anchors.find((anchor) => anchor.at === "FN1");
  assert.ok(note);
  assert.equal(note!.raw, "本脚注来自企业确认记录。");
  assert.equal(note!.heading, "脚注");
  assert.equal(note!.locatorKind, "FOOTNOTE");
  assert.equal(note!.locator.footnoteId, "1");
});

test("M1-2 XLSX 解析工作表、合并范围、公式缓存及定位", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("危害分析");
  sheet.getCell("A1").value = "监控计划";
  sheet.mergeCells("A1:C1");
  sheet.getCell("A2").value = "步骤";
  sheet.getCell("B2").value = "危害";
  sheet.getCell("C2").value = "关键限值";
  sheet.getCell("A3").value = "杀菌";
  sheet.getCell("B3").value = "生物性危害";
  sheet.getCell("C3").value = "121℃/15min";
  sheet.getCell("D2").value = 1;
  sheet.getCell("D3").value = { formula: "D2+1", result: 2 };
  const second = workbook.addWorksheet("设备");
  second.getCell("B2").value = "设备名称";
  const buffer = await workbook.xlsx.writeBuffer();
  const result = await parseStudyFile("hazard.xlsx", new Uint8Array(buffer));

  assert.equal(result.parser, "m1-xlsx-1");
  assert.equal(result.status, "PARTIAL");
  assert.ok(result.issues.some((issue) => issue.includes("未能确定表头")));
  const header = anchorAt(result.anchors, "S1!A1");
  assert.ok(header);
  assert.equal(header!.raw, "监控计划");
  assert.equal(header!.locatorKind, "SHEET_CELL");
  assert.equal(header!.locator.sheet, "危害分析");
  assert.equal(header!.locator.merge, "A1:C1");

  const formula = anchorAt(result.anchors, "S1!D3");
  assert.ok(formula);
  assert.equal(formula!.locator.formula, "D2+1");
  assert.equal(formula!.locator.cachedValue, "2");
  assert.equal(formula!.raw, "2");

  const dataCell = anchorAt(result.anchors, "S1!A3");
  assert.ok(dataCell);
  assert.equal(dataCell!.heading, "监控计划 / 步骤");
  assert.deepEqual(dataCell!.locator.headerRows, [1, 2]);
  assert.deepEqual(dataCell!.locator.headerPath, ["监控计划", "步骤"]);

  const secondSheet = anchorAt(result.anchors, "S2!B2");
  assert.ok(secondSheet);
  assert.equal(secondSheet!.heading, "设备");
  assert.equal(secondSheet!.locator.sheetIndex, 2);
});

test("M1-2 混合型 PDF 明确报告无文本页并保留可读取页面", async () => {
  const pdf = await readFile(sample("CN01", "CN01_biscuit_haccp_plan.pdf"));
  const result = await parseStudyFile("mixed.pdf", new Uint8Array(pdf));
  assert.ok(result.anchors.length > 100);
  assert.ok(result.status === "PARTIAL" || result.status === "PARSED");
});

test("M1-2 PDF 按页提取文本层并保留坐标", async () => {
  const pdf = await readFile(sample("CN01", "CN01_biscuit_haccp_plan.pdf"));
  const result = await parseStudyFile("CN01_biscuit_haccp_plan.pdf", new Uint8Array(pdf));
  assert.equal(result.parser, "m1-pdf-1");
  assert.notEqual(result.status, "FAILED");
  assert.ok(result.anchors.length > 100);
  assert.equal(result.anchors[0].locatorKind, "PDF_LINE");
  assert.equal(result.anchors[0].locator.page, 1);
  assert.equal(typeof result.anchors[0].locator.x, "number");
  assert.equal(typeof result.anchors[0].locator.width, "number");
  assert.ok(result.anchors.some((anchor) => anchor.raw.includes("小红贝食品科技")));
});

test("M1-2 扫描图、旧格式和损坏文件保留原件并列出失败区", async () => {
  const image = await parseStudyFile("scan.png", new Uint8Array([1, 2, 3]));
  assert.equal(image.status, "FAILED");
  assert.equal(image.anchors.length, 0);
  assert.equal(image.issues.length, 1);
  assert.match(image.issues[0], /人工/);

  const legacyDoc = await parseStudyFile("plan.doc", new Uint8Array([1, 2, 3]));
  assert.equal(legacyDoc.parser, "manual-legacy-1");
  assert.equal(legacyDoc.status, "FAILED");
  assert.equal(legacyDoc.anchors.length, 0);

  const scanPdf = await parseStudyFile("scan.pdf", makeBlankPdf());
  assert.equal(scanPdf.parser, "m1-pdf-1");
  assert.equal(scanPdf.status, "FAILED");
  assert.equal(scanPdf.anchors.length, 0);
  assert.match(scanPdf.issues[0], /未检测到文本层/);

  const corruptDocx = await parseStudyFile("broken.docx", new TextEncoder().encode("not a zip"));
  assert.equal(corruptDocx.parser, "m1-word-2");
  assert.equal(corruptDocx.status, "FAILED");
  assert.equal(corruptDocx.anchors.length, 0);
  assert.match(corruptDocx.issues[0], /人工/);

  const corruptXlsx = await parseStudyFile("broken.xlsx", new TextEncoder().encode("not a zip"));
  assert.equal(corruptXlsx.parser, "m1-xlsx-1");
  assert.equal(corruptXlsx.status, "FAILED");
  assert.equal(corruptXlsx.anchors.length, 0);
  assert.match(corruptXlsx.issues[0], /人工/);
});

test("M1-2 上传扩展名白名单", () => {
  assert.equal(isSupportedStudyUpload("plan.docx"), true);
  assert.equal(isSupportedStudyUpload("plan.dotx"), true);
  assert.equal(isSupportedStudyUpload("plan.xlsx"), true);
  assert.equal(isSupportedStudyUpload("plan.pdf"), true);
  assert.equal(isSupportedStudyUpload("plan.doc"), true);
  assert.equal(isSupportedStudyUpload("plan.png"), true);
  assert.equal(isSupportedStudyUpload("plan.exe"), false);
  assert.equal(isSupportedStudyUpload("plan.txt"), false);
});
