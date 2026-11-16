/**
 * 标准引用版本一致性门禁
 *
 * 为什么需要：本项目曾出现整库引用"GB 14881""GB 2760""GB 7718"而不带年份的情况，
 * 后果不是排版问题，而是实质的合规错误——两版标准的条号、分类号、限量都可能不同，
 * 企业按旧版执行即为超范围/超限量使用。更麻烦的是这种错误在界面上看不出来，
 * 只有拿去做审计时才暴露。
 *
 * 本测试扫描源码与文档，检查所有"GB xxxx"引用是否带了年份后缀（如 GB 2760-2024）。
 * 白名单用于少数确实不带年份的场合：泛指某标准族、或标准本身无年份引用惯例。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";

const ROOT = process.cwd();
const SCAN_DIRS = ["src", "docs", "tests"];
const SCAN_EXT = new Set([".ts", ".tsx", ".md"]);
const SKIP = new Set(["node_modules", ".next", ".git", "dist"]);

/**
 * 允许不带年份的场合：
 * - GB/T 19001-2016 已带年份，无需列
 * - "GB 2763" 在本项目里指农药残留限量标准族，尚未统一到某一版，暂列白名单并
 *   在文档中记为待处理项（补齐后应从白名单移除）
 * - "GB 4806 系列" 是标准族统称
 */
const ALLOW_NO_YEAR = new Set(["GB 2763", "GB 4806"]);

/** 项目已明确版本口径的标准——它们的年份必须与下列值一致。 */
const PINNED: Record<string, string> = {
  "GB 14881": "2025",
  "GB 2760": "2024",
  "GB 7718": "2025",
  "GB 5749": "2022",
};

interface Finding {
  file: string;
  line: number;
  text: string;
  code: string;
  year: string | null;
  /** 该行是否为"说明某版本已废止"的上下文——此情形允许提及旧年份 */
  isDeprecationNote: boolean;
  /** 标准号是否出现在引号内（如"不得只写“GB 2760”"）——属引述，非引用 */
  isQuotedMention: boolean;
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (SCAN_EXT.has(extname(name))) yield p;
  }
}

function scan(): Finding[] {
  const out: Finding[] = [];
  // 匹配"GB 2760"这类标准号：GB 与数字之间**必须有空白**（标准号书写惯例）。
  // 这样可自动排除 GB7718_2025、GB7718_MANDATORY_KEYS 等代码标识符。
  const re = /GB(?:\/T)?\s+(\d{4,5})(?:[-—–](\d{4}))?/g;
  for (const dir of SCAN_DIRS) {
    let files: string[] = [];
    try {
      files = [...walk(join(ROOT, dir))];
    } catch {
      continue; // 目录不存在则跳过
    }
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      const lines = text.split("\n");
      lines.forEach((line, i) => {
        // 注释里的引用同样要查——它会被读者当作依据。
        // 但"说明某项已被废止"的句子允许出现旧年份：那不是引用，是历史说明。
        const isDeprecationNote = /已废止|已作废|废止|代替|替代|取代|版本变更|换版/.test(line);
        for (const m of line.matchAll(re)) {
          const code = `GB ${m[1]}`;
          const year = m[2] ?? null;
          // 引号内出现（“GB 2760”或"GB 2760"）说明是在引述一种错误写法，不是引用
          const quotedRe = new RegExp(`[“"']\\s*${code.replace(" ", "\\s+")}[^”"']*[”"']`);
          out.push({
            file: relative(ROOT, f),
            line: i + 1,
            text: line.trim(),
            code,
            year,
            isDeprecationNote,
            isQuotedMention: quotedRe.test(line),
          });
        }
      });
    }
  }
  return out;
}

describe("标准引用必须带年份", () => {
  const findings = scan();

  it("扫描到足够多的引用（防止正则失效导致空门禁）", () => {
    assert.ok(
      findings.length >= 10,
      `只扫描到 ${findings.length} 处 GB 引用，疑似扫描路径或正则失效`
    );
  });

  it("src/ 中已明确版本口径的标准，年份必须与口径一致", () => {
    const bad: string[] = [];
    for (const f of findings) {
      const pinned = PINNED[f.code];
      if (!pinned) continue;
      // 只对会进入客户文档的源码与测试严格；docs 是变更记录，会合法讨论历史版本
      if (!f.file.startsWith("src")) continue;
      if (f.isDeprecationNote) continue; // 说明废止的句子不算违规引用
      if (f.isQuotedMention) continue; // 引述错误写法，不算引用
      if (f.year !== pinned) {
        bad.push(
          `${f.file}:${f.line} 引用 ${f.code}${f.year ? `-${f.year}` : "（无年份）"}，应为 ${f.code}-${pinned}\n    ${f.text}`
        );
      }
    }
    assert.deepEqual(bad, [], `以下引用的版本口径不符：\n${bad.join("\n")}`);
  });

  it("src/ 中版本口径已声明的标准不得缺年份", () => {
    // 只约束 PINNED 里的标准：它们的版本更替会实质改变条号/分类号/限量，
    // 缺年份即为合规隐患。其余标准的泛指用法（如"按 GB 13662 执行"）不在此列。
    const missing = findings.filter(
      (f) =>
        f.file.startsWith("src") &&
        !f.year &&
        PINNED[f.code] &&
        !f.isQuotedMention &&
        !ALLOW_NO_YEAR.has(f.code)
    );
    const uniq = [...new Set(missing.map((f) => `${f.file}:${f.line} ${f.code} → ${f.text}`))];
    assert.deepEqual(
      uniq,
      [],
      `以下引用缺少年份（若确为泛指标准族，请加入 ALLOW_NO_YEAR 并说明理由）：\n${uniq.join("\n")}`
    );
  });
});

describe("已废止版本不得再出现", () => {
  const findings = scan();

  it("不得引用已废止的旧版本年份", () => {
    const DEPRECATED: Record<string, string[]> = {
      "GB 14881": ["2013"], // 已被 2025 版代替，2026-09-02 起废止
      "GB 2760": ["2014"], // 已被 2024 版代替，2025-02-08 起废止
      "GB 7718": ["2011"], // 已被 2025 版代替，2027-03-16 起废止
    };
    const bad: string[] = [];
    for (const f of findings) {
      const olds = DEPRECATED[f.code];
      if (!olds || !f.year) continue;
      // 只查 src/：docs 里的换版记录必然要写出旧版本号，那是历史，不是违规引用
      if (!f.file.startsWith("src")) continue;
      if (f.isDeprecationNote) continue; // 说明某版本已废止，属正常表述
      if (f.isQuotedMention) continue;
      if (olds.includes(f.year)) {
        bad.push(`${f.file}:${f.line} 引用了已废止版本 ${f.code}-${f.year}\n    ${f.text}`);
      }
    }
    assert.deepEqual(bad, [], `发现已废止版本引用：\n${bad.join("\n")}`);
  });
});
