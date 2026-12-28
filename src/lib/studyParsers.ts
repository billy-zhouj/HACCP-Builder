// Server-side file parsers for the M1 study import pipeline.
//
// The output is intentionally conservative: parse failures and unsupported
// formats become an empty anchor list plus explicit issues; it is never
// interpreted as "the enterprise did not specify this". Word parsing reuses the
// existing DOCX/DOTX extractor and adds structured locators; XLSX and PDF use
// workbook/text-layer extraction and leave image/scanned/legacy formats for
// manual positioning.
import {recognizeBoxes} from '@/modules/professional/facts/localRecognition';
import {vectorFlow,rasterFlow,toRgb} from '@/modules/professional/facts/pdfFlow';
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { xml2js, type Element } from "xml-js";
import { guard, parsePlan } from "@/lib/planImport";

export type StudyParsedAnchor = {
  at: string;
  raw: string;
  heading: string;
  field: string | null;
  hold: string | null;
  position: number;
  locatorKind: string;
  locator: Record<string, unknown>;
  contentRole: string | null;
  valueState: string | null;
};

export type StudyParseResult = {
  drawing?:import('@/modules/professional/facts/drawing').DrawingEvidence;
  flowPages?: {page:number;images:number;paths:number;vector?:ReturnType<typeof vectorFlow>;raster?:ReturnType<typeof rasterFlow>;ocr?:Awaited<ReturnType<typeof recognizeBoxes>>;derived?:{sha256:string;heading:string;refs:{label:string;locator:string}[];image?:boolean}}[];
  parser: string;
  status: "PARSED" | "PARTIAL" | "FAILED";
  issues: string[];
  anchors: StudyParsedAnchor[];
};

export const STUDY_UPLOAD_EXTENSIONS = [
  "docx",
  "dotx",
  "xlsx",
  "pdf",
  "doc",
  "xls",
  "png",
  "jpg",
  "jpeg",
  "tif",
  "tiff",
  "bmp",
  "webp",
] as const;

export function fileExtension(name: string) {
  return name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
}

export function isSupportedStudyUpload(name: string) {
  return (STUDY_UPLOAD_EXTENSIONS as readonly string[]).includes(fileExtension(name));
}

/** Parser id used before a batch is created (also used to reuse an existing batch). */
export function parserForFile(name: string) {
  const ext = fileExtension(name);
  if (ext === "docx" || ext === "dotx") return "m1-word-2";
  if (ext === "xlsx") return "m1-xlsx-1";
  if (ext === "pdf") return "m1-pdf-1";
  if (["png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"].includes(ext)) return "manual-image-1";
  if (ext === "doc" || ext === "xls") return "manual-legacy-1";
  return "manual-unknown-1";
}

export function mimeTypeForFile(name: string) {
  const ext = fileExtension(name);
  if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (ext === "dotx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.template";
  if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === "pdf") return "application/pdf";
  if (ext === "doc") return "application/msword";
  if (ext === "xls") return "application/vnd.ms-excel";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "tif" || ext === "tiff") return "image/tiff";
  if (ext === "bmp") return "image/bmp";
  if (ext === "webp") return "image/webp";
  return "application/octet-stream";
}

function nodeText(node: any, output: string[]) {
  if (!node || typeof node !== "object") return;
  if (node.name === "w:t") {
    output.push((node.elements ?? []).map((element: any) => element.text ?? "").join(""));
    return;
  }
  if (node.name === "w:tab") {
    output.push(" ");
    return;
  }
  if (node.name === "w:br" || node.name === "w:cr") {
    output.push("\n");
    return;
  }
  for (const element of node.elements ?? []) nodeText(element, output);
}

async function wordNotes(
  bytes: Uint8Array,
  template: boolean,
  example: boolean | undefined,
) {
  const zip = await JSZip.loadAsync(bytes);
  const anchors: StudyParsedAnchor[] = [];
  const issues: string[] = [];
  const role = template ? "TEMPLATE" : example ? "EXAMPLE" : null;
  const specs: Array<{
    path: string;
    tag: string;
    prefix: string;
    label: string;
    locatorKind: string;
    idKey: string;
  }> = [
    { path: "word/footnotes.xml", tag: "w:footnote", prefix: "FN", label: "脚注", locatorKind: "FOOTNOTE", idKey: "footnoteId" },
    { path: "word/endnotes.xml", tag: "w:endnote", prefix: "EN", label: "尾注", locatorKind: "ENDNOTE", idKey: "endnoteId" },
  ];
  for (const spec of specs) {
    const entry = zip.file(spec.path);
    if (!entry) continue;
    try {
      const document = xml2js(await entry.async("string"), {
        compact: false,
        captureSpacesBetweenElements: true,
      }) as Element;
      const nodes: any[] = [];
      const walk = (node: any) => {
        if (node?.name === spec.tag) nodes.push(node);
        for (const child of node?.elements ?? []) walk(child);
      };
      walk(document);
      for (const node of nodes) {
        const noteId = node.attributes?.["w:id"];
        if (noteId === undefined) continue;
        const parts: string[] = [];
        nodeText(node, parts);
        const raw = parts.join("").replace(/[ \t]+\n/g, "\n").trim();
        if (!raw) continue;
        anchors.push({
          at: `${spec.prefix}${noteId}`,
          raw,
          heading: spec.label,
          field: null,
          hold: guard(raw, template) ?? null,
          position: 0,
          locatorKind: spec.locatorKind,
          locator: { [spec.idKey]: noteId },
          contentRole: role,
          valueState: null,
        });
      }
    } catch {
      issues.push(`${spec.label}内容未能解析，请人工定位`);
    }
  }
  return { anchors, issues };
}

function wordLocator(at: string) {
  const table = at.match(/^T(\d+)R(\d+)C(\d+)$/);
  if (table) {
    return {
      locatorKind: "TABLE_CELL",
      locator: { table: Number(table[1]), row: Number(table[2]), col: Number(table[3]) },
    };
  }
  const paragraph = at.match(/^段落(\d+)$/);
  if (paragraph) {
    return { locatorKind: "PARAGRAPH", locator: { paragraph: Number(paragraph[1]) } };
  }
  if (at.startsWith("docProps/core.xml")) {
    return { locatorKind: "METADATA", locator: { property: at.slice(at.indexOf("#") + 1) } };
  }
  return { locatorKind: "OTHER", locator: { at } };
}

function statusFor(anchors: number, issues: number): StudyParseResult["status"] {
  if (!anchors) return "FAILED";
  return issues ? "PARTIAL" : "PARSED";
}

function manual(parser: string, issue: string): StudyParseResult {
  return { parser, status: "FAILED", issues: [issue], anchors: [] };
}

async function parseWord(name: string, bytes: Uint8Array): Promise<StudyParseResult> {
  const source = await parsePlan(name, bytes);
  const role = source.template ? "TEMPLATE" : source.example ? "EXAMPLE" : null;
  // A partially prefilled DOCX may have no template title. Quarantine only
  // rows containing multiple distinct authoring prompts, not the whole plan.
  const prompts = new Map<string, Set<string>>();
  for (const anchor of source.anchors) {
    const row = /^(T\d+R\d+)C\d+$/.exec(anchor.at)?.[1];
    const cue = /^\s*(who is responsible|what actions|list the forms)\b/i.exec(anchor.raw)?.[1];
    if (!row || !cue) continue;
    const seen = prompts.get(row) ?? new Set<string>();
    seen.add(cue.toLowerCase());
    prompts.set(row, seen);
  }
  const anchors: StudyParsedAnchor[] = source.anchors.map((anchor, position) => {
    const rowKey = anchor.at.replace(/C\d+$/, "");
    const promptRow = (prompts.get(rowKey)?.size ?? 0) >= 2;
    const locator = wordLocator(anchor.at);
    return {
      at: anchor.at,
      raw: anchor.raw,
      heading: anchor.heading,
      field: promptRow ? null : anchor.field ?? null,
      hold: anchor.hold ?? (promptRow ? "疑似模板行，待人工核对" : null),
      position,
      ...locator,
      contentRole: role ?? (promptRow ? "TEMPLATE" : null),
      valueState: null,
    };
  });
  try {
    const notes = await wordNotes(bytes, source.template, source.example);
    for (const anchor of notes.anchors) anchors.push({ ...anchor, position: anchors.length });
    source.issues.push(...notes.issues);
  } catch {
    source.issues.push("脚注/尾注内容未能解析，请人工定位");
  }
  return {
    parser: source.parser,
    status: statusFor(anchors.length, source.issues.length),
    issues: source.issues,
    drawing: source.drawing,
    anchors,
  };
}

interface MergeRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

function columnNumber(address: string) {
  const letters = address.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? "";
  let value = 0;
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64;
  return value;
}

function parseMergeRange(range: string): MergeRange | null {
  const [start, end] = range.split(":");
  if (!start || !end) return null;
  const startMatch = start.match(/^([A-Z]+)(\d+)$/i);
  const endMatch = end.match(/^([A-Z]+)(\d+)$/i);
  if (!startMatch || !endMatch) return null;
  return {
    startRow: Number(startMatch[2]),
    startCol: columnNumber(startMatch[1]),
    endRow: Number(endMatch[2]),
    endCol: columnNumber(endMatch[1]),
  };
}

function mergeRangeList(sheet: ExcelJS.Worksheet) {
  const merges = (sheet.model as { merges?: string[] }).merges ?? [];
  return merges
    .map(parseMergeRange)
    .filter((range): range is MergeRange => range !== null);
}

function mergedRanges(sheet: ExcelJS.Worksheet, ranges: MergeRange[]) {
  const map = new Map<string, string>();
  for (const parsed of ranges) {
    const address = sheet.getCell(parsed.startRow, parsed.startCol).address;
    const endAddress = sheet.getCell(parsed.endRow, parsed.endCol).address;
    map.set(address, `${address}:${endAddress}`);
  }
  return map;
}

function detectHeaderRows(ranges: MergeRange[], rowCount: number) {
  const horizontal = ranges
    .filter((range) => range.endCol > range.startCol && range.startRow <= 20)
    .sort((a, b) => a.startRow - b.startRow);
  if (!horizontal.length) return [];
  const first = horizontal[0].startRow;
  const last = Math.min(rowCount || first + 10, first + 10);
  const rows: number[] = [];
  for (let row = first; row <= last; row++) {
    rows.push(row);
    const hasMerge = ranges.some((range) => range.startRow <= row && row <= range.endRow);
    if (!hasMerge) break;
  }
  return rows;
}

function headerCellText(
  sheet: ExcelJS.Worksheet,
  ranges: MergeRange[],
  row: number,
  col: number,
) {
  const range = ranges.find(
    (item) =>
      row >= item.startRow &&
      row <= item.endRow &&
      col >= item.startCol &&
      col <= item.endCol,
  );
  const cell = range
    ? sheet.getCell(range.startRow, range.startCol)
    : sheet.getCell(row, col);
  return excelValue(cell.value).text.trim();
}

interface ExcelValueInfo {
  text: string;
  valueType: string;
  formula?: string;
  cachedValue?: string | null;
  rawValue?: string;
}

function excelValue(value: any): ExcelValueInfo {
  if (value === null || value === undefined) return { text: "", valueType: "EMPTY" };
  if (value instanceof Date) return { text: value.toISOString(), valueType: "DATE", rawValue: value.toISOString() };
  if (typeof value === "string") return { text: value, valueType: "STRING" };
  if (typeof value === "number") return { text: String(value), valueType: "NUMBER" };
  if (typeof value === "boolean") return { text: String(value), valueType: "BOOLEAN" };
  if (typeof value === "object") {
    if (Array.isArray(value.richText)) {
      return { text: value.richText.map((part: { text?: string }) => part.text ?? "").join(""), valueType: "RICH_TEXT" };
    }
    if ("formula" in value || "sharedFormula" in value) {
      const formula = String(value.formula ?? value.sharedFormula ?? "");
      const result = value.result;
      const cached: ExcelValueInfo = excelValue(result);
      return {
        text: cached.text || `=${formula}`,
        valueType: "FORMULA",
        formula,
        cachedValue: result === undefined ? null : cached.text,
      };
    }
    if ("text" in value) return { text: String(value.text ?? ""), valueType: "HYPERLINK" };
    if ("error" in value) return { text: String(value.error ?? ""), valueType: "ERROR" };
  }
  return { text: String(value), valueType: "OTHER" };
}

async function parseXlsx(name: string, bytes: Uint8Array): Promise<StudyParseResult> {
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(bytes) as any);
    const anchors: StudyParsedAnchor[] = [];
    const issues: string[] = [];
    let sheetIndex = 0;
    for (const sheet of workbook.worksheets) {
      sheetIndex++;
      const ranges = mergeRangeList(sheet);
      const merges = mergedRanges(sheet, ranges);
      const headerRows = detectHeaderRows(ranges, sheet.rowCount);
      const firstRowValues=sheet.getRow(1).values as unknown[];
      const knownLabels=new Set(firstRowValues.map(x=>String(x??'').trim()).filter(x=>/^(条目|产品名称|工序名称|工序|危害描述|危害名称|控制措施|监控对象|监控频率|关键限值|监控方法|行动准则|纠偏措施|验证活动|管理方式)$/.test(x)));
      if(!headerRows.length && sheet.rowCount>1 && knownLabels.size>=3)headerRows.push(1);
      const headerRowSet=headerRows.length?new Set(headerRows):new Set(firstRowValues.some(value=>String(value??"").trim())?[1]:[]);
      if (!headerRows.length) {
        issues.push(`工作表「${sheet.name}」未能确定表头，暂将首行作为未核实候选，请人工确认`);
      }
      let rowCount = 0;
      sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        rowCount++;
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const value = excelValue(cell.value);
          if (!value.text.trim()) return;
          const headerPath = [...headerRowSet]
            .map((headerRow) => headerCellText(sheet, ranges, headerRow, colNumber))
            .filter(Boolean);
          const cellMerge=merges.get(cell.address);
          const locator: Record<string, unknown> = {
            sheet: sheet.name,
            sheetIndex,
            cell: cell.address,
            row: rowNumber,
            col: colNumber,
            valueType: value.valueType,
            headerRows:[...headerRowSet],
            headerPath,
          };
          if (value.formula) {
            locator.formula = value.formula;
            locator.cachedValue = value.cachedValue ?? null;
          }
          if (cellMerge) locator.merge = cellMerge;
          anchors.push({
            at: `S${sheetIndex}!${cell.address}`,
            raw: value.text,
            heading: headerPath.length ? headerPath.join(" / ") : sheet.name,
            field: null,
            hold: null,
            position: anchors.length,
            locatorKind: "SHEET_CELL",
            locator,
            contentRole: null,
            valueState: null,
          });
        });
      });
      if (!rowCount) issues.push(`工作表「${sheet.name}」没有可读取的单元格`);
    }
    if (!anchors.length) issues.push("未读出工作表内容，请人工定位");
    return {
      parser: "m1-xlsx-1",
      status: statusFor(anchors.length, issues.length),
      issues,
      anchors,
    };
  } catch {
    return manual("m1-xlsx-1", "XLSX 结构不支持、损坏、加密或未读出内容，请人工定位");
  }
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function pdfLineText(items: PdfTextItem[]) {
  let text = "";
  let lastEnd: number | null = null;
  for (const item of items) {
    if (lastEnd !== null && item.x - lastEnd > 1) text += " ";
    text += item.str;
    lastEnd = item.x + item.width;
  }
  return text;
}

function pdfLines(items: PdfTextItem[]) {
  const sorted = items.slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextItem[][] = [];
  for (const item of sorted) {
    const current = lines[lines.length - 1];
    const lineY = current ? current.reduce((sum, value) => sum + value.y, 0) / current.length : null;
    const tolerance = Math.max(2, item.height * 0.35);
    if (current && lineY !== null && Math.abs(item.y - lineY) <= tolerance) {
      current.push(item);
    } else {
      lines.push([item]);
    }
  }
  return lines.map((line) => line.slice().sort((a, b) => a.x - b.x));
}

export async function parsePdf(bytes: Uint8Array,recognize=false): Promise<StudyParseResult> {
  try {
    const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    }).promise;
    const anchors: StudyParsedAnchor[] = [];
    const issues: string[] = [];
    const pagesWithoutText: number[] = [];
    const flowPages:NonNullable<StudyParseResult['flowPages']>=[];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of content.items as any[]) {
        if (typeof raw.str !== "string" || !raw.str.trim()) continue;
        const transform = Array.isArray(raw.transform) ? raw.transform : [];
        items.push({
          str: raw.str,
          x: Number(transform[4] ?? 0),
          y: Number(transform[5] ?? 0),
          width: Number(raw.width ?? 0),
          height: Number(raw.height ?? 0),
        });
      }
      if (!items.length) {
        pagesWithoutText.push(pageNumber);
        continue;
      }
      const lines = pdfLines(items);
      if(flowPages.length<12&&/工艺流程图/.test(items.map(t=>t.str).join('').replace(/\s/g,''))){
        try{
          const {fnArray,argsArray}=await page.getOperatorList(),ops=pdfjs.OPS;
          const count=(op:number)=>fnArray.filter((x:number)=>x===op).length;
          const info:NonNullable<StudyParseResult['flowPages']>[number]={page:pageNumber,images:count(ops.paintImageXObject)+count(ops.paintInlineImageXObject),paths:count(ops.constructPath)};
          flowPages.push(info);
          if(!page.rotate&&!count(ops.transform)&&info.paths<=400){
            info.vector=vectorFlow(pageNumber,items,fnArray.flatMap((op:number,i:number)=>{
              if(op!==ops.constructPath||![ops.stroke,ops.fill,ops.eoFill].includes(fnArray[i+1]))return [];
              const [commands,v]=argsArray[i];
              return (commands.length===2)===(fnArray[i+1]===ops.stroke)?[{id:`P${pageNumber}:OP${i}`,ops:commands,v}]:[];
            }));
          }
          if(info.images===1&&count(ops.paintImageXObject)){
            const id=argsArray[fnArray.indexOf(ops.paintImageXObject)][0];
            const img=await new Promise<any>(resolve=>{const timer=setTimeout(()=>resolve(null),1200);page.objs.get(id,(v:unknown)=>{clearTimeout(timer);resolve(v);});});
            const rgb=img?.data?toRgb(img):undefined;
            if(rgb&&img)info.raster=rasterFlow(pageNumber,{width:img.width,height:img.height,kind:2,data:rgb});
            if(recognize&&info.raster&&rgb&&flowPages.filter(p=>p.raster).length<=2){
              info.ocr=await recognizeBoxes(info.raster,rgb,reason=>issues.push(`第${pageNumber}页本地文字识别不可用（${reason}），仅保留框线`));
            }
          }
        }catch{issues.push(`第${pageNumber}页图形未解析，请核对原图`);}
      }
      const pageWidth = page.view ? Math.abs(page.view[2] - page.view[0]) : null;
      const pageHeight = page.view ? Math.abs(page.view[3] - page.view[1]) : null;
      lines.forEach((line, lineIndex) => {
        const raw = pdfLineText(line);
        if (!raw.trim()) return;
        const x = Math.min(...line.map((item) => item.x));
        const y = line.reduce((sum, item) => sum + item.y, 0) / line.length;
        const right = Math.max(...line.map((item) => item.x + item.width));
        const height = Math.max(...line.map((item) => item.height));
        anchors.push({
          at: `P${pageNumber}L${lineIndex + 1}`,
          raw,
          heading: `第 ${pageNumber} 页`,
          field: null,
          hold: null,
          position: anchors.length,
          locatorKind: "PDF_LINE",
          locator: {
            page: pageNumber,
            line: lineIndex + 1,
            x,
            y,
            width: right - x,
            height,
            pageWidth,
            pageHeight,
            items: line.map((item) => ({
              str: item.str,
              x: item.x,
              y: item.y,
              width: item.width,
              height: item.height,
            })),
          },
          contentRole: null,
          valueState: null,
        });
      });
    }
    if (pagesWithoutText.length) {
      issues.push(`第 ${pagesWithoutText.join("、")} 页未检测到文本层，可能为扫描页或空白页；请回看原件并人工定位`);
    }
    const pageCount = pdf.numPages;
    await pdf.destroy();
    if (anchors.length) {
      return {
        parser: "m1-pdf-1",
        flowPages,
        status: statusFor(anchors.length, issues.length),
        issues,
        anchors,
      };
    }
    return manual(
      "m1-pdf-1",
      `未检测到文本层（共 ${pageCount} 页），请回看原件并人工定位`,
    );
  } catch {
    return manual("m1-pdf-1", "PDF 结构不支持、损坏、加密或未读出文本层，请人工定位");
  }
}

import {cell} from '@/lib/studyRow';
import {fragments} from '@/lib/studyFragments';

export async function parseStudyFile(name: string, bytes: Uint8Array,recognize=false): Promise<StudyParseResult> {
  const result=await (recognize&&/\.pdf$/i.test(name)?parsePdf(bytes,true):parseSource(name,bytes));
  const methods=new Map<string,StudyParsedAnchor[]>();
  const classify=(a:StudyParsedAnchor)=>cell({...a,fileVersionId:'local',anchorId:a.at});
  for(const a of result.anchors){
    const c=classify(a);
    if(c.key && c.role==='METHOD')methods.set(c.key,[...(methods.get(c.key)??[]),a]);
  }
  for(const a of result.anchors){
    const c=classify(a);
    if(!c.key||!['MONITOR','FORM','METHOD'].includes(c.role))continue;
    const method=c.role==='MONITOR'?methods.get(c.key):undefined;
    const review=method?.length===1 && /审查|审核|核对|review/i.test(method[0].raw);
    a.locator.reviewParts=fragments(a.at,a.raw,c.role).map(({anchorId,...part})=>({
      ...part,at:anchorId,...(review && method && part.kind==='REPORT_REFERENCE'?{kind:'REPORT_REVIEW',methodAt:method[0].at}:{})
    }));
  }
  return result;
}
async function parseSource(name:string,bytes:Uint8Array):Promise<StudyParseResult> {
  const ext = fileExtension(name);
  if (ext === "docx" || ext === "dotx") {
    try {
      return await parseWord(name, bytes);
    } catch {
      return manual("m1-word-2", "DOCX/DOTX 结构不支持、损坏或未读出正文，请人工定位");
    }
  }
  if (ext === "xlsx") return parseXlsx(name, bytes);
  if (ext === "pdf") return parsePdf(bytes);
  if (["png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"].includes(ext)) {
    return manual("manual-image-1", "图片流程图或扫描图需保留页图并人工框选定位");
  }
  if (ext === "doc" || ext === "xls") {
    return manual("manual-legacy-1", "旧版 DOC/XLS 未自动解析；请上传受控转换件或人工定位");
  }
  return manual("manual-unknown-1", "当前格式未自动解析，请人工定位");
}
