import JSZip from "jszip";
import { xml2js, type Element } from "xml-js";
import dictionary from "@/domain/import/fieldDictionary.json";

export const fields = Object.entries(dictionary.groups).flatMap(([group, entries]) =>
  entries.map(([key, label]) => ({ key: `${group}.${key}`, label })),
);
export const limit = 10 * 1024 * 1024;
export type Anchor = {
  at: string;
  raw: string;
  heading: string;
  field?: string;
  hold?: string;
  transcription?: { by: string; time: string };
};
import {drawingEvidence,type DrawingEvidence} from '@/modules/professional/facts/drawing';
export type Source = {
  drawing?:DrawingEvidence;
  name: string;
  sha256: string;
  parser: string;
  template: boolean;
  example?: boolean;
  anchors: Anchor[];
  issues: string[];
  previous?: string;
};
export type Review = {
  at: string;
  field: string;
  reviewer: string;
  reason: string;
  status: "核对一致" | "排除" | "待补证";
};
const labels: Record<string, string> = {
  criticalcontrolpoint: "control.code",
  hazarddescription: "hazard.name",
  criticallimits: "criterion.value",
  correctiveaction: "deviation.action",
  verificationactivities: "verification.task",
  recordkeeping: "monitor.forms",
  monitoringwhat: "monitor.object",
  monitoringhow: "monitor.method",
  monitoringfrequency: "monitor.frequency",
  monitoringwho: "monitor.owner",
  控制点名称: "control.code",
  危害: "hazard.name",
  产品名称: "product.name",
  productname: "product.name",
  预期用途: "product.use",
  目标消费人群: "product.consumer",
  包装形式: "product.pack",
  保质期: "product.life",
  储存条件: "product.storage",
  贮存条件: "product.storage",
  版本版次: "source.edition",
  版次: "source.edition",
  生效日期: "source.effective",
  加工步骤: "flow.step",
  工序: "flow.step",
  潜在危害: "hazard.name",
  显著危害: "control.hazards",
  严重性: "hazard.severity",
  可能性: "hazard.likelihood",
  控制措施: "control.measure",
  关键控制点名称: "control.code",
  关键控制点: "control.code",
  适用判据: "criterion.value",
  监控如何监控: "monitor.method",
  "监控何时（频率）": "monitor.frequency",
  监控监控什么: "monitor.object",
  监控谁: "monitor.owner",
  验证活动: "verification.task",
  关键限值: "criterion.value",
  行动准则: "criterion.value",
  监控项目: "monitor.object",
  监控对象: "monitor.object",
  监控方法: "monitor.method",
  监控频次: "monitor.frequency",
  监控频率: "monitor.frequency",
  监控人: "monitor.owner",
  监控人员: "monitor.owner",
  纠正措施: "deviation.action",
  记录: "monitor.forms",
  验证: "verification.task",
};
const norm = (s: string) =>
  s
    .replace(/[\s：:]/g, "")
    .replace(/^\(\d+\)/, "")
    .toLowerCase();
function formatRisk(node: Element): boolean {
  return !!(
    (node.name === "w:vertAlign" && node.attributes?.["w:val"] !== "baseline") ||
    /^(w:sym|w:drawing|w:del|w:ins|w:pict|w:object|w:sdt|m:oMath|w:fldChar)$/.test(node.name ?? "") ||
    node.elements?.some(formatRisk)
  );
}
function fromHeader(path: string[]) {
  const last = norm(path[path.length - 1] ?? "");
  return (
    lookup(last) ??
    path
      .map(norm)
      .filter((h) => /^(监控|监测|monitoring)$/.test(h))
      .map((h) => lookup(h + last) ?? lookup('监控' + (last === '周期' ? '频率' : last === '方式' ? '方法' : last)))
      .find(Boolean)
  );
}
const lookup = (s: string) =>
  Object.prototype.hasOwnProperty.call(labels, norm(s)) ? labels[norm(s)] : undefined;
export function guard(raw: string, template: boolean) {
  if (template) return "模板仅供参考";
  if (!raw.trim()) return "空白";
  if (/[*＊]{2,}|^[*＊]$|脱敏|[×X]{3,}|_{2,}|[*＊](?:年|月|日|\.\d+版)/i.test(raw.trim()))
    return "疑似遮蔽或占位";
  if (
    /示例|样例|例如|请填|填写说明|请列明|请注明|example|insert here|click here|\bmodel haccp plan\b|^\s*(?:who is responsible|what actions|list the forms|please (?:fill|enter|specify)|enter your|describe the)\b/im.test(
      raw,
    )
  )
    return "示例或提示";
  if (raw.includes("�")) return "解析异常";
}
export function transcribe(source: Source, location: string, raw: string, by: string) {
  const at = "人工：" + location.trim();
  if (!location.trim() || !raw.trim() || !by.trim()) throw Error("请填写录入人、位置和原文");
  if (source.anchors.some((a) => a.at === at)) throw Error("位置重复，请保留原记录并另列更正位置");
  const anchor: Anchor = {
    at,
    raw,
    heading: "人工转录",
    transcription: { by: by.trim(), time: new Date().toISOString() },
    hold: source.example ? "示例或提示" : guard(raw, source.template),
  };
  return { next: { ...source, anchors: [...source.anchors, anchor] }, at };
}

export function record(source: Source, review: Review) {
  const a = source.anchors.find((x) => x.at === review.at);
  if (!["核对一致", "排除", "待补证"].includes(review.status)) throw Error("无效核对状态");
  if (!a || !fields.some((f) => f.key === review.field) || !review.reviewer.trim() || !review.reason.trim())
    throw Error("请核实位置、字段并填写核对人与理由");
  if (review.status === "核对一致" && (source.example || a.hold || guard(a.raw, source.template)))
    throw Error("隔离内容不能采纳");
  return {
    at: a.at,
    field: review.field,
    reviewer: review.reviewer.trim(),
    reason: review.reason.trim(),
    status: review.status,
    sha256: source.sha256,
    parser: source.parser,
    raw: a.raw,
    heading: a.heading,
    hold: a.hold,
    transcription: a.transcription,
    time: new Date().toISOString(),
  };
}
export function register(list: Source[], file: Source) {
  const existing = list.find((x) => x.sha256 === file.sha256);
  if (existing) return { list, active: existing, reused: true };
  const previous = list
    .slice()
    .reverse()
    .find((x) => x.name === file.name)?.sha256;
  const active = { ...file, previous };
  return { list: [...list, active], active, reused: false };
}
const children = (e: Element, name: string) => e.elements?.filter((c) => c.name === name) ?? [];
const child = (e: Element, name: string) => children(e, name)[0];
function text(e: Element): string {
  if (e.name === "w:t") return e.elements?.map((t) => t.text ?? "").join("") ?? "";
  if (e.name === "w:br" || e.name === "w:cr") return "\n";
  if (e.name === "w:tab") return "\t";
  if (["w:del", "w:drawing", "w:pict", "w:tbl", "w:moveFrom"].includes(e.name ?? "")) return "";
  return (e.elements ?? []).map(text).join("") + (e.name === "w:p" ? "\n" : "");
}
// Read only the requested part; stop before accumulating oversized expanded XML.
async function part(zip: JSZip, path: string) {
  const entry = zip.file(path);
  if (!entry) throw Error("缺少 Word 正文或类型标识");
  return new Promise<string>((resolve, reject) => {
    let xml = "";
    // JSZip 3.10 exposes this method at runtime but omits it from JSZipObject.
    const stream = (
      entry as JSZip.JSZipObject & { internalStream(type: "string"): JSZip.JSZipStreamHelper<string> }
    ).internalStream("string");
    stream
      .on("data", (chunk) => {
        if (xml.length + chunk.length > 5_000_000) {
          stream.pause();
          reject(Error("XML 超限"));
          return;
        }
        xml += chunk;
      })
      .on("error", reject)
      .on("end", () => resolve(xml))
      .resume();
  });
}
function table(source: Source, node: Element, index: number) {
  const headings: string[][] = [];
  let width = 0,
    material = false;
  for (const [r, row] of children(node, "w:tr").entries()) {
    const pos = `T${index}R${r + 1}`;
    const props = child(row, "w:trPr");
    let col = Number((props && child(props, "w:gridBefore")?.attributes?.["w:val"]) || 0);
    const cells = children(row, "w:tc").map((tc) => {
      const pr = child(tc, "w:tcPr");
      const span = Number((pr && child(pr, "w:gridSpan")?.attributes?.["w:val"]) || 1);
      if (!Number.isInteger(span) || span < 1 || !Number.isInteger(col) || col < 0 || col + span > 512)
        throw Error("列跨度异常");
      const start = col;
      col += span;
      const merge = pr && child(pr, "w:vMerge");
      const continuation = merge && merge.attributes?.["w:val"] !== "restart";
      const nested = children(tc, "w:tbl").length > 0;
      if (nested) source.issues.push(`${pos}C${start + 1} 嵌套表需人工定位`);
      return { start, span, raw: text(tc).replace(/\n$/, ""), continuation, nested, format: formatRisk(tc) };
    });
    if (!width) width = col;
    const uncertain =
      width !== col || !!(props && child(props, "w:gridBefore")) || !!children(row, "w:sdt").length;
    if (uncertain) source.issues.push(`${pos} 列位待核`);
    const first = norm(cells[0]?.raw ?? "");
    if (["物料名称", "原料名称", "辅料名称", "包材名称"].includes(first)) material = true;
    if (first === "产品名称") material = false;
    const pair = cells.length === 2 && !cells.some(c => c.span > 1 && /^(监控|监测|monitoring)$/.test(norm(c.raw))) && !headings.length && !!lookup(first) && !lookup(cells[1].raw);
    const numbered = cells.length > 1 && cells.every((c) => /^[（(]\d+[）)]$/.test(c.raw.trim()));
    const repeated =
      headings.length > 0 &&
      cells.some((c) => c.raw.trim()) &&
      cells.every((c) => !c.raw.trim() || headings[c.start]?.some((h) => norm(h) === norm(c.raw)));
    const header =
      !pair &&
      !uncertain &&
      (repeated ||
        numbered ||
        !!(props && child(props, "w:tblHeader")) ||
        cells.filter((c) => fromHeader([...(headings[c.start] ?? []), c.raw])).length >= 2 ||
        cells.some((c) => c.span > 1 && /^(监控|监测|monitoring)$/.test(norm(c.raw))));
    for (const c of cells) {
      if (header && !repeated && !numbered && c.raw.trim())
        for (let i = c.start; i < c.start + c.span; i++) (headings[i] ??= []).push(c.raw);
      const path = pair && c === cells[1] ? [cells[0].raw] : (headings[c.start] ?? []);
      let proposed = fromHeader(path);
      if (proposed === "control.measure" && /^(?:o?prp|ccp|cp|haccp)$/i.test(c.raw.trim()))
        proposed = "control.class";
      if (proposed === "criterion.value" && !/^[+-]?\d+(?:[.,]\d+)?$/.test(c.raw.trim()))
        proposed = undefined;
      if (proposed === "control.code" && !/\b(?:o?prp|ccp|cp)\s*[-#]?\s*\d+/i.test(c.raw))
        proposed = undefined;
      const hold =
        uncertain || c.nested
          ? "结构待核"
          : c.continuation
            ? "纵向合并待核"
            : header || (pair && c === cells[0])
              ? "表头"
              : c.format
                ? "特殊格式待核"
                : c.span > 1
                  ? "跨列待核"
                  : guard(c.raw, source.template);
      const field = hold || (material && proposed?.startsWith("product.")) ? undefined : proposed;
      source.anchors.push({
        at: `${pos}C${c.start + 1}`,
        raw: c.raw,
        heading: path.join(" / "),
        field,
        hold,
      });
    }
  }
}
function readXml(xml: string): Element {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("不支持声明");
  return xml2js(xml, { compact: false, captureSpacesBetweenElements: true }) as Element;
}

// A property is a separate clue, not an authoritative document title or product.
async function identity(zip: JSZip, source: Source) {
  const cover = source.anchors.filter((a) => a.heading === "正文").slice(0, 12);
  const title = cover.find(
    (a) =>
      a.raw.trim().length <= 100 &&
      /(?:haccp\s*(?:计划|plan)|危害控制计划|危害分析与关键控制点计划)/i.test(a.raw) &&
      !/[…。]{2}|\.{3}/.test(a.raw),
  );
  if (title && !title.hold) title.field = "source.title";
  let metadata = "";
  if (zip.file("docProps/core.xml")) {
    try {
      const core = child(readXml(await part(zip, "docProps/core.xml")), "cp:coreProperties");
      const node = child(core, "dc:title");
      metadata = node?.elements?.map((t) => t.text ?? t.cdata ?? "").join("") ?? "";
      if (metadata.trim()) {
        const hold = guard(metadata, source.template);
        source.anchors.unshift({
          at: "docProps/core.xml#dc:title",
          heading: "文件属性",
          raw: metadata,
          hold,
          field: hold ? undefined : "source.metadata",
        });
        if (title && norm(metadata) !== norm(title.raw))
          source.issues.push(`标题差异：文件属性与${title.at}不一致，请核对文件身份，不自动选版`);
      }
    } catch {
      source.issues.push("文件属性未读出，请人工核对标题和版次");
    }
  }
  const exampleTitle = /(?:示例|范例|范本|样本|模板|样例|示范|\b(?:example|sample|model|template)\b)/i;
  if (
    !source.template &&
    [metadata, title?.raw ?? "", ...cover.slice(0, 2).map((a) => a.raw)].some(
      (s) => s.length <= 120 && exampleTitle.test(s),
    )
  ) {
    source.example = true;
    source.issues.push("疑似示例或模板，仅供原文核对，不生成业务候选");
    for (const a of source.anchors) {
      a.hold ??= "示例或提示";
      delete a.field;
    }
  }
}

export async function parsePlan(name: string, bytes: Uint8Array): Promise<Source> {
  if (!bytes.length || bytes.length > limit) throw Error("仅支持非空、10 MiB 以内的文件");
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const sha256 = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  const source: Source = {
    name,
    sha256,
    parser: "m1-word-2",
    template: /\.dotx$/i.test(name),
    anchors: [],
    issues: [],
  };
  if (!/\.do[ct]x$/i.test(name)) {
    source.issues.push("本版未自动解析此格式，请对照原件人工补录");
    return source;
  }
  try {
    const zip = await JSZip.loadAsync(bytes);
    const types = child(readXml(await part(zip, "[Content_Types].xml")), "Types");
    const main = children(types, "Override").filter((o) => o.attributes?.PartName === "/word/document.xml");
    const mime = String(main[0]?.attributes?.ContentType);
    if (
      main.length !== 1 ||
      !/^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.(?:document|template)\.main\+xml$/.test(
        mime,
      )
    )
      throw Error();
    source.template ||= mime.includes("wordprocessingml.template.main+xml");
    if (source.template) source.issues.push("模板仅供参考，不生成业务候选");
    const xml = await part(zip, "word/document.xml");
    const body = child(child(readXml(xml), "w:document"), "w:body");
    if(xml.includes('wps:wsp')&&!source.template&&!source.example)source.drawing=drawingEvidence(body);
    let p = 0,
      t = 0;
    for (const e of body.elements ?? []) {
      if (e.name === "w:tbl") {
        t++;
        const start = source.anchors.length;
        try {
          table(source, e, t);
        } catch {
          source.anchors.length = start;
          source.issues.push(`T${t} 表格结构异常，已暂停该表提取，请人工定位`);
        }
      }
      if (e.name === "w:p") {
        p++;
        const raw = text(e).replace(/\n$/, "");
        if (raw.trim())
          source.anchors.push({
            at: `段落${p}`,
            raw,
            heading: "正文",
            hold: source.template
              ? "模板仅供参考"
              : formatRisk(e)
                ? "特殊格式待核"
                : guard(raw, source.template),
          });
      }
    }
    if (/<w:(?:sdt|drawing|pict|object|ins|del|sym|altChunk)\b/.test(xml))
      source.issues.push("含控件、图形、修订或特殊内容，须对照原件");
    if (!source.anchors.length) source.issues.push("未读出正文，请人工定位");
    await identity(zip, source);
  } catch {
    source.anchors = [];
    source.issues.push("Word 结构不支持、损坏、加密或超限，请人工定位");
  }
  return source;
}
