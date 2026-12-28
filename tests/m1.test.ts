import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import manifest from "../benchmark/samples/manifest.json";
import JSZip from "jszip";
import { fields, guard, limit, parsePlan, record, register, transcribe } from "../src/lib/planImport";
import { inventory, inventoryQuery } from "../src/modules/imports/legacyInventory";

const base = __dirname + "/../benchmark/samples/";
const file = (id: string) => {
  const s = manifest.samples.find((x) => x.id === id)!;
  return { name: s.original, bytes: readFileSync(base + id + "/" + s.original) };
};
const plans = [
  {
    id: "p1",
    userId: "u1",
    products: [
      {
        id: "pr",
        processSteps: [
          {
            id: "s",
            hazards: [{ id: "h", ccpQ1CanBeControlledByPrp: false, ccpQ1DoControlMeasuresExist: true }],
          },
          {
            id: "empty",
            hazards: [
              { id: "h2" },
              { id: "h3", ccpQ1CanBeControlledByPrp: false },
              { id: "h4", ccpQ1DoControlMeasuresExist: false },
            ],
          },
        ],
      },
    ],
  },
];

test("CN04 原件定位合并表头、多行活动、岗位及表单，不将原料保质期套给成品", async () => {
  const f = file("CN04"),
    s = await parsePlan(f.name, f.bytes);
  assert.equal(s.anchors.find((a) => a.at === "T1R2C2")?.field, "source.edition");
  assert.equal(fields.length, 88);
  assert.equal(s.anchors.find((a) => a.at === "T4R8C2")?.field, undefined);
  assert.equal(s.anchors.find((a) => a.at === "T9R9C2")?.field, "product.life");
  assert.equal(s.anchors.find((a) => a.at === "T10R5C13")?.field, "control.class");
  assert.equal(s.anchors.find((a) => a.at === "T12R3C3")?.field, undefined);
  assert.equal(s.anchors.find((a) => a.at === "T1R2C1")?.hold, "表头");
  assert.equal(s.anchors.find((a) => a.at === "T10R118C4")?.field, "hazard.likelihood");
  assert.equal(s.anchors.find((a) => a.at === "T11R3C6")?.field, "monitor.frequency");
  assert.equal(s.anchors.find((a) => a.at === "T12R3C6")?.field, "monitor.frequency");
  assert.equal(
    s.anchors.find((a) => a.at === "T12R3C6")?.raw,
    "1.茶叶每批次/包材每年查验检测报告\n2.茶叶每批次农残快检",
  );
  assert.equal(s.anchors.find((a) => a.at === "T12R3C7")?.field, "monitor.owner");
  assert.equal(s.anchors.find((a) => a.at === "T12R3C7")?.raw, "仓管员\n检验员");
  assert.equal(s.anchors.find((a) => a.at === "T12R3C9")?.field, "monitor.forms");
  assert.equal(
    s.anchors.find((a) => a.at === "T12R3C9")?.raw,
    "1.合格供应商资质；\n2.有效型式检验报告；\n3.农残快检结果；",
  );
  assert.equal(s.anchors.find((a) => a.at === "T1R2C2")?.hold, undefined);
  assert.equal(s.anchors.find((a) => a.at === "T10R118C3")?.raw, "灾难性");
  assert.equal(s.anchors.find((a) => a.at === "T10R118C5")?.raw, "B");
  assert(s.anchors.every((a) => !a.field || fields.some((f) => f.key === a.field)));
});
test("旧模板与英文样本隔离为模板线索，不能声称企业事实", async () => {
  for (const id of ["AFDO01", "AFDO02", "AFDO03", "AFDO04", "AFDO05"]) {
    const f = file(id),
      s = await parsePlan("renamed.docx", f.bytes);
    assert.equal(s.template, true, id);
    assert(s.anchors.length > 0);
    assert(s.anchors.every((a) => !a.field && !!a.hold));
    assert.throws(
      () =>
        record(s, {
          at: s.anchors[0].at,
          field: "source.raw",
          reviewer: "R",
          reason: "test",
          status: "核对一致",
        }),
      /隔离/,
    );
  }
});
test("重复摘要复用、同名异文分开，非 Word 格式转人工定位", async () => {
  const f = file("CN04"),
    a = await parsePlan(f.name, f.bytes),
    same = register([], a);
  assert.equal(register(same.list, a).reused, true);
  const changed = register(same.list, { ...a, sha256: "0".repeat(64) });
  assert.equal(changed.active.previous, a.sha256);
  const pdf = await parsePlan("plan.pdf", new Uint8Array([1, 2, 3]));
  assert.equal(pdf.anchors.length, 0);
  assert.match(pdf.issues[0], /人工补录/);
  await assert.rejects(() => parsePlan("oversized.docx", new Uint8Array(limit + 1)), /10 MiB/);
});
test("未映射锚点仍可转录补录，隔离项不能核对采纳", async () => {
  const f = file("CN04"),
    s = await parsePlan(f.name, f.bytes);
  const sample = file("FSA01"),
    special = await parsePlan(sample.name, sample.bytes);
  assert.equal(special.anchors.find((a) => a.at === "T2R2C3")?.hold, "特殊格式待核");
  assert.throws(
    () =>
      record(special, {
        at: "T2R2C3",
        field: "source.raw",
        reviewer: "R",
        reason: "核对",
        status: "核对一致",
      }),
    /隔离/,
  );
  const { next: edited, at } = transcribe(s, "P99R1C1", "现场逐字转录", "录入员");
  assert.equal(
    record(edited, {
      at,
      field: "product.name",
      reviewer: "专家",
      reason: "回看原件确认本处文字",
      status: "核对一致",
    }).raw,
    "现场逐字转录",
  );
  assert.throws(() =>
    record(edited, { at: "missing", field: "product.name", reviewer: "R", reason: "x", status: "待补证" }),
  );
});
test("模板提示、示例、遮蔽和内容性质不是可采纳事实", () => {
  assert.equal(guard("请填写企业资料", false), "示例或提示");
  assert.equal(guard("**已脱敏**", false), "疑似遮蔽或占位");
  assert.equal(guard("示例值 12", false), "示例或提示");
  assert.equal(guard("正常原文", true), "模板仅供参考");
  assert.equal(guard("24个月", false), undefined);
});
test("旧数据四路只读盘点保留 false 与两套 Q1，不发生写回", () => {
  const r = inventory("u1", plans);
  assert.deepEqual(r.counts, { 仅新: 1, 仅旧: 1, 并存: 1, 均无: 1 });
  assert.equal(r.rows.find((x) => x.hazard === "h")?.modern[0], false);
  assert.equal(r.rows.find((x) => x.hazard === "h")?.old[0], true);
  assert.throws(() => inventory("u2", plans), /不属于/);
  assert.deepEqual(r.totals, { plans: 1, products: 1, steps: 2, hazards: 4, modern: 2, legacy: 2 });
  assert.deepEqual(inventoryQuery("u1").where, { userId: "u1" });
  assert.throws(() => inventoryQuery("  "));
  const reordered: Parameters<typeof inventory>[1] = structuredClone(plans);
  reordered[0].products[0].processSteps.reverse();
  assert.equal(inventory("u1", reordered).sha256, r.sha256);
  reordered[0].products[0].processSteps[1].hazards[0].ccpQ1CanBeControlledByPrp = true;
  assert.notEqual(inventory("u1", reordered).sha256, r.sha256);
});

async function word(body: string, title = "") {
  const z = new JSZip();
  z.file(
    "[Content_Types].xml",
    '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  z.file(
    "word/document.xml",
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  if (title)
    z.file(
      "docProps/core.xml",
      `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`,
    );
  return z.generateAsync({ type: "uint8array" });
}
const p = (s: string) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`;
const cell = (s: string) => `<w:tc>${p(s)}</w:tc>`;
const row = (s: string) => `<w:tr>${s}</w:tr>`;
const table = (s: string) => `<w:tbl>${s}</w:tbl>`;

test("普通 DOCX 的示范标题也隔离，英文填表提示不作为岗位或纠正措施", async () => {
  const en = file("AFDO06"),
    s = await parsePlan(en.name, en.bytes);
  for (const c of [8, 9, 10, 11]) {
    const a = s.anchors.find((x) => x.at === `T7R4C${c}`)!;
    assert.equal(a.hold, "示例或提示");
    assert.equal(a.field, undefined);
  }
  assert.equal(s.anchors.find((a) => a.at === "T7R4C7")?.field, "monitor.frequency");
  for (const title of ["HACCP计划示例", "Model HACCP Plan"]) {
    const doc = await parsePlan(
      "plan.docx",
      await word(p(title) + table(row(cell("产品名称") + cell("茶")))),
    );
    assert(doc.example && !doc.template && doc.anchors.every((a) => a.hold && !a.field));
    assert(transcribe(doc, "封面", "产品甲", "甲").next.anchors.slice(-1)[0].hold);
  }
});

test("补录保留录入人、时间、原始空格，不重复占用位置或接受非法状态", async () => {
  const s = await parsePlan("scan.pdf", new Uint8Array([1]));
  const { next, at } = transcribe(s, "P1", " 文字 ", "录入甲");
  assert.equal(s.anchors.length, 0);
  const r = { at, field: "source.raw", reviewer: "乙", reason: "对照原件", status: "核对一致" } as const;
  const item = record(next, r);
  assert.equal(item.transcription?.by, "录入甲");
  assert.equal(item.raw, " 文字 ");
  assert.throws(() => transcribe(next, " P1 ", "其他", "甲"), /重复/);
  assert.throws(() => transcribe(next, "P2", "其他", " "), /录入人/);
  assert.throws(() => record(next, { ...r, status: "批准" as never }), /状态/);
  assert.throws(() => record(next, { ...r, reason: " " }));
});

test("上标、嵌套表及纵向合并保持隔离，不拼接继承文字；表格局部失败不丢正文", async () => {
  const special =
    '<w:tc><w:p><w:r><w:t>32</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>0</w:t></w:r></w:p></w:tc>';
  const nested = `<w:tc>${table(row(cell("子表")))}</w:tc>`;
  const merged = "<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>";
  const bad = '<w:tc><w:tcPr><w:gridSpan w:val="-1"/></w:tcPr></w:tc>';
  const doc = await parsePlan(
    "plan.docx",
    await word(
      p("前") +
        table(row(special + nested) + row(merged + cell("常规"))) +
        table(row(cell("部分") + bad)) +
        p("后"),
    ),
  );
  const at = (k: string) => doc.anchors.find((a) => a.at === k);
  assert.equal(at("T1R1C1")?.hold, "特殊格式待核");
  assert.equal(at("T1R1C2")?.hold, "结构待核");
  assert.equal(at("T1R2C1")?.hold, "纵向合并待核");
  assert.equal(at("T1R2C1")?.raw, "");
  assert.equal(at("段落2")?.raw, "后");
  assert(doc.issues.some((x) => x.includes("T2")));
  assert(!doc.anchors.some((a) => a.at.startsWith("T2")));
});

test("相同字节不同名称复用；同名内容变化另记；文件属性与标题并列", async () => {
  const bytes = await word(p("茶叶HACCP计划"), "面条HACCP计划");
  const original = await parsePlan("a.docx", bytes);
  assert.equal(original.anchors.find((a) => a.field === "source.metadata")?.raw, "面条HACCP计划");
  assert.equal(original.anchors.find((a) => a.field === "source.title")?.raw, "茶叶HACCP计划");
  assert(original.issues.some((x) => x.includes("标题差异")));
  assert(register([original], await parsePlan("b.docx", bytes)).reused);
  const other = register([original], await parsePlan("a.docx", await word(p("修订"))));
  assert.equal(other.active.previous, original.sha256);
  assert.equal(other.list.length, 2);
});

test("中文转换件占位、脚注与多层表头；重复表头不产生业务候选", async () => {
  const cn = await parsePlan("converted.docx", readFileSync(base + "CN02/converted.docx"));
  for (const at of ["段落1", "段落11", "段落14"])
    assert.equal(cn.anchors.find((a) => a.at === at)?.hold, "疑似遮蔽或占位");
  assert.equal(guard("包装材料*", false), undefined);
  const cn3 = await parsePlan("converted.docx", readFileSync(base + "CN03/converted.docx"));
  assert.equal(cn3.anchors.find((a) => a.at === "T9R5C6")?.field, "monitor.frequency");
  const head = row(cell("工序") + cell("监控人") + cell("其他"));
  const data = row(cell("包装") + cell("甲") + cell("原文"));
  const doc = await parsePlan("a.docx", await word(table(head + data.repeat(6) + head + data)));
  assert.equal(doc.anchors.find((a) => a.at === "T1R8C1")?.hold, "表头");
  assert.equal(doc.anchors.find((a) => a.at === "T1R9C3")?.field, undefined);
  assert.equal(doc.anchors.find((a) => a.at === "T1R9C2")?.heading, "监控人");
});
