/**
 * 对外合规宣称与代码实现的一致性门禁
 *
 * 为什么需要：产品首页曾写"构建符合国际标准（包括加拿大 CFIA、美国 FDA 水产品、
 * 果汁以及 USDA FSIS 肉禽 HACCP 法定要求）的 HACCP 计划"，而当时全库对
 * `21 CFR` 与 CFIA 的实现各为 0。这类文案在食品合规领域不是营销话术，
 * 是**自设的举证义务**——客户拿这句话去谈判或应审，企业要能拿出对应条款的落地证据。
 *
 * 本门禁把"不得无实现地声称"变成可执行检查：若某法域在宣称文件中被提及，
 * 则源码里必须有足够数量的实现痕迹，否则失败。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = process.cwd();

/** 会被客户读到的文件——这些里面的表述视为"对外宣称"。 */
const CLAIM_FILES = [
  "src/app/page.tsx",
  "src/shared/seo.ts",
  "src/components/SiteFooter.tsx",
  "src/app/pricing/page.tsx",
  "README.md",
];

/** 实现代码范围（用于统计"是否真做了"）。 */
const IMPL_DIRS = ["src/lib", "src/app", "src/domain", "src/modules", "src/infra", "src/shared"];

function readAll(files: string[]): string {
  return files.map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    if (["node_modules", ".next", ".git", "dist"].includes(name)) continue;
    const full = join(ROOT, dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(join(dir, name)));
    else if ([".ts", ".tsx"].includes(extname(name))) out.push(full);
  }
  return out;
}

/**
 * 实现代码文本。
 *
 * 关键：必须**排除宣称文件自身**。否则 page.tsx 里那句"CFIA…FDA…"会被当成
 * 实现痕迹，宣称自我满足自己的检查——门禁形同虚设。（此缺陷已由变异测试发现。）
 */
function implText(): string {
  const claimAbs = new Set(CLAIM_FILES.map((f) => join(ROOT, f)));
  return IMPL_DIRS.flatMap((d) => walk(d))
    .filter((f) => !claimAbs.has(f))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
}

/**
 * 每个法域：在宣称文件里出现时，实现代码必须达到的最小证据量。
 * `pattern` 是实现痕迹的正则，`min` 是最少命中数（含 0 则禁止声称）。
 */
/**
 * 关键设计：`claimRe` 只匹配**肯定断言**，不裸匹配法域名或标准号。
 *
 * 原因：README 与首页都有一份「不覆盖」清单，会合法地写出 CFIA / 21 CFR 123
 * 等名称。若按裸名称匹配，门禁会把"我明确声明不覆盖它"读成"我声称覆盖它"，
 * 变成永远无法通过的误报。（此缺陷同样由变异测试发现。）
 *
 * 因此每个 claimRe 都要求前面出现"符合/通过/满足/包括/覆盖/依据"等肯定词。
 */
const AFFIRM = "(?:符合|通过|满足|包括|覆盖|依据|适用)";

const CLAIMS: {
  name: string;
  claimRe: RegExp;
  implRe: RegExp;
  min: number;
  why: string;
}[] = [
  {
    name: "加拿大 CFIA",
    claimRe: new RegExp(`${AFFIRM}[^。\\n]{0,24}CFIA`),
    implRe: /CFIA|Canadian Food Inspection|SFCR|Safe Food for Canadians/,
    min: 0,
    why: "全库无 CFIA 条款实现；若要在文案声称，须先落地条款级映射",
  },
  {
    name: "美国 FDA 水产品 HACCP（21 CFR 123）",
    claimRe: new RegExp(`${AFFIRM}[^。\\n]{0,24}(?:21 CFR 123|水产品)`),
    implRe: /21 CFR 123|§\s?123\.|CFR 123/,
    min: 0,
    why: "本项目无 Part 123 条款实现（species hazard 表、SE 要求等均未建）",
  },
  {
    name: "美国 FDA 果汁 HACCP（21 CFR 120）",
    claimRe: new RegExp(`${AFFIRM}[^。\\n]{0,24}(?:21 CFR 120|果汁)`),
    implRe: /21 CFR 120|§\s?120\.|CFR 120/,
    min: 0,
    why: "本项目无 Part 120 条款实现（5-log 削减等未建）",
  },
  {
    name: "美国 FSIS 肉禽 HACCP（9 CFR 417）",
    claimRe: new RegExp(`${AFFIRM}[^。\\n]{0,24}(?:9 CFR 417|FSIS)`),
    implRe: /9 CFR 417|§\s?417\./,
    min: 0,
    why: "本项目只覆盖 9 CFR 416（SSOP），417 是 HACCP 法规本身，不可混称",
  },
  {
    name: "GFSI 基准认证（BRCGS / IFS / FSSC 22000）",
    claimRe: new RegExp(`${AFFIRM}[^。\\n]{0,24}(?:BRCGS|IFS|FSSC)`),
    implRe: /BRCGS|FSSC|IFS Food/,
    min: 0,
    why: "无条款映射层；GFSI 审核以条款为索引取证，与本工具结构不同",
  },
];

describe("对外宣称必须有实现支撑", () => {
  const claims = readAll(CLAIM_FILES);

  for (const c of CLAIMS) {
    it(`声称「${c.name}」时须有对应实现`, () => {
      const claimed = c.claimRe.test(claims);
      if (!claimed) return; // 没声称就不用查

      const impl = implText();
      const hits = (impl.match(new RegExp(c.implRe, "g")) ?? []).length;
      assert.ok(
        hits > c.min,
        `文案中出现了「${c.name}」的宣称，但源码实现痕迹只有 ${hits} 处（要求 >${c.min}）。\n` +
          `原因：${c.why}\n` +
          `处理方式：要么补上条款级实现，要么删除该宣称（README「覆盖范围与不覆盖项」有清单）。`
      );
    });
  }

  it("覆盖范围清单存在，且明确列出不覆盖项", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8");
    assert.ok(
      readme.includes("不覆盖"),
      "README 缺少「不覆盖」清单——没有边界声明的合规工具会持续累积举证风险"
    );
    for (const must of ["21 CFR 123", "21 CFR 120", "9 CFR 417", "CFIA"]) {
      assert.ok(
        readme.includes(must),
        `README 的边界清单未提及 ${must}，而这是最容易被误认为已覆盖的法域`
      );
    }
  });

  it("首页不得出现『符合国际标准』这类无边界概括", () => {
    const page = readFileSync(join(ROOT, "src/app/page.tsx"), "utf8");
    assert.ok(
      !/符合国际标准/.test(page),
      "首页出现「符合国际标准」——该表述无边界，会被理解为覆盖全部目标市场法规。请改为具体列举已覆盖的法源。"
    );
  });
});
