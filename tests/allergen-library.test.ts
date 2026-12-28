/**
 * 致敏物质库 × GB 7718-2025 法域一致性测试
 *
 * 为什么需要这组测试：本项目原先把「Codex 清单」与「中国 GB 7718 清单」合并在一个
 * 数组里，同一条目只带一个 `CODE_GB7718` 标签。后果是两个方向都可能出错——
 * 在国内给"并不要求强制标示"的芝麻做强制标示，或在出口时按国内八类漏标芝麻。
 * 这组测试把"哪个法域强制哪些条目"钉成不变量，防止日后被改回合并写法。
 *
 * 依据：GB 7718-2025（2025-03-16 发布，2027-03-16 实施）第 4 章与附录 D；
 * 国家食品安全风险评估中心《关于致敏物质标示》问答、标准解读材料。
 * 关键事实：国标强制范围为**八类**，且**不含芝麻、不含亚硫酸盐**——芝麻被明确列为
 * "八大类以外的其他可能的致敏物质，可自愿标示"。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALLERGEN_CHECKLIST,
  allergensFor,
  isMandatoryIn,
  type AllergenJurisdiction,
} from "@/domain/hazard/allergenLibrary";

const GB_EIGHT = [
  "gluten",
  "crustacean_shellfish",
  "fish",
  "eggs",
  "peanuts",
  "soybeans",
  "milk",
  "tree_nuts",
];

describe("GB 7718-2025：强制标示范围恰为八类", () => {
  it("强制条目数与 key 集合与国标八类完全一致", () => {
    const actual = ALLERGEN_CHECKLIST.filter((a) => a.gb7718Mandatory)
      .map((a) => a.key)
      .sort();
    assert.deepEqual(actual, [...GB_EIGHT].sort(), "国标强制八类的 key 集合不匹配");
  });

  it("allergensFor('GB7718_2025') 返回恰好 8 条", () => {
    const list = allergensFor("GB7718_2025");
    assert.equal(list.length, 8, `国标强制应为 8 条，实际 ${list.length} 条`);
    assert.ok(
      list.every((a) => a.gb7718Mandatory),
      "allergensFor('GB7718_2025') 混入了非强制条目"
    );
  });
});

describe("GB 7718-2025：芝麻与亚硫酸盐不在强制范围内", () => {
  it("芝麻不是国标强制项", () => {
    const sesame = ALLERGEN_CHECKLIST.find((a) => a.key === "sesame");
    assert.ok(sesame, "清单中缺少 sesame 条目");
    assert.equal(
      sesame!.gb7718Mandatory,
      false,
      "芝麻在 GB 7718-2025 下为自愿标示，不得标记为强制；否则会误导企业做超范围强制标示"
    );
    assert.ok(
      !allergensFor("GB7718_2025").some((a) => a.key === "sesame"),
      "allergensFor('GB7718_2025') 不应包含芝麻"
    );
  });

  it("亚硫酸盐不是国标强制项", () => {
    const s = ALLERGEN_CHECKLIST.find((a) => a.key === "sulphites");
    assert.ok(s, "清单中缺少 sulphites 条目");
    assert.equal(s!.gb7718Mandatory, false, "亚硫酸盐不属 GB 7718-2025 八类");
    assert.ok(!allergensFor("GB7718_2025").some((a) => a.key === "sulphites"));
  });
});

describe("出口法域：Codex 与美国 Big 9", () => {
  it("美国 Big 9 = 国标八类 + 芝麻，且不含亚硫酸盐", () => {
    const keys = allergensFor("FDA_BIG9").map((a) => a.key).sort();
    assert.deepEqual(
      keys,
      [...GB_EIGHT, "sesame"].sort(),
      "美国 Big 9 应为国标八类加芝麻"
    );
    assert.ok(!keys.includes("sulphites"), "亚硫酸盐不是美国 Big 9 成员");
  });

  it("Codex 范围包含八类、芝麻与亚硫酸盐", () => {
    const keys = allergensFor("CODEX").map((a) => a.key);
    for (const k of [...GB_EIGHT, "sesame", "sulphites"]) {
      assert.ok(keys.includes(k), `Codex 范围应包含 ${k}`);
    }
  });

  it("isMandatoryIn 对不同法域给出不同结论（芝麻是判据）", () => {
    const sesame = ALLERGEN_CHECKLIST.find((a) => a.key === "sesame")!;
    const cases: [AllergenJurisdiction, boolean][] = [
      ["GB7718_2025", false],
      ["CODEX", true],
      ["FDA_BIG9", true],
    ];
    for (const [j, expected] of cases) {
      assert.equal(
        isMandatoryIn(sesame, j),
        expected,
        `芝麻在 ${j} 下的强制性判定错误`
      );
    }
  });
});

describe("清单自身的完整性", () => {
  it("key 唯一、label 非空、jurisdictions 非空", () => {
    const seen = new Set<string>();
    for (const a of ALLERGEN_CHECKLIST) {
      assert.ok(a.key.trim().length > 0, "存在空 key");
      assert.ok(!seen.has(a.key), `key 重复：${a.key}`);
      seen.add(a.key);
      assert.ok(a.label.trim().length > 0, `${a.key} 的 label 为空`);
      assert.ok(a.jurisdictions.length > 0, `${a.key} 未标注任何法域`);
    }
  });

  it("每个条目的 gb7718Mandatory 与其是否出现在 GB7718_2025 法域标记中一致", () => {
    for (const a of ALLERGEN_CHECKLIST) {
      if (a.gb7718Mandatory) {
        assert.ok(
          a.jurisdictions.includes("GB7718_2025"),
          `${a.key} 标记为国标强制，但 jurisdictions 未含 GB7718_2025`
        );
      }
    }
  });
});
