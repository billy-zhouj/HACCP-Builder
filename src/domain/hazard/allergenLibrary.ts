/**
 * 致敏物质清单 —— 按法域分开，不再混成一张表。
 *
 * 为什么必须分开：GB 7718-2025 的强制标示范围是**八类**，其中**不含芝麻、不含
 * 亚硫酸盐**；GB 7718-2025 问答第三十八条明确"食品中除上述八大类以外的其他可能
 * 的致敏物质，如芝麻及其制品、椰子及其制品等可自愿标示"。而 Codex / 美国（Big 9）
 * 都把芝麻列为需要控制的致敏原。把两套清单合并成一个 `CODE_GB7718` 数组，会让
 * 企业在中国市场上给"并不要求强制标示"的芝麻做强制标示，或者反过来在出口时
 * 漏标芝麻——两个方向都是错的。
 *
 * 用于 (a) 「配方」步骤的 allergenType 建议值，(b) 过敏原控制计划中的按产品声明。
 */

/** 法域：决定"是否强制""怎么标"。 */
export type AllergenJurisdiction =
  /** 中国 GB 7718-2025：八类强制标示（2027-03-16 实施） */
  | "GB7718_2025"
  /** 国际食品法典委员会：八类 + 芝麻 */
  | "CODEX"
  /** 美国 FD&C Act § 403(w) / FALCPA + FASTER Act：Big 9（含芝麻） */
  | "FDA_BIG9";

export interface AllergenListItem {
  key: string;
  /** 在配方/声明中显示的规范名称。中英文并列，便于出口场景直接抄进标签 */
  label: string;
  /** 该条目所属法域。同一条目可出现在多个法域，但强度可能不同 */
  jurisdictions: AllergenJurisdiction[];
  /** 对该条目在 GB 7718-2025 下是否属强制标示的八类 */
  gb7718Mandatory: boolean;
  note?: string;
  /** 典型配料举例，用于帮助用户判断自己的原料是否落入该类 */
  examples?: string;
}

/**
 * GB 7718-2025 第 4 章 / 附录 D 的八类强制标示致敏物质（2027-03-16 实施）。
 * 名称与举例取自 GB 7718-2025 问答第三十八条与 CFSA 解读材料，未做改写。
 */
export const GB7718_MANDATORY_KEYS = [
  "gluten",
  "crustacean_shellfish",
  "fish",
  "eggs",
  "peanuts",
  "soybeans",
  "milk",
  "tree_nuts",
] as const;

export const ALLERGEN_CHECKLIST: AllergenListItem[] = [
  {
    key: "gluten",
    label: "含有麸质的谷物及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
    examples: "小麦、黑麦、大麦、燕麦、斯佩耳特小麦或其杂交品系",
  },
  {
    key: "crustacean_shellfish",
    label: "甲壳纲类动物及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
    examples: "虾、龙虾、蟹等",
  },
  {
    key: "fish",
    label: "鱼类及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
  },
  {
    key: "eggs",
    label: "蛋类及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
  },
  {
    key: "peanuts",
    label: "花生及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
  },
  {
    key: "soybeans",
    label: "大豆及其制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
  },
  {
    key: "milk",
    label: "乳及乳制品（包括乳糖）",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
  },
  {
    key: "tree_nuts",
    label: "坚果及其果仁类制品",
    jurisdictions: ["GB7718_2025", "CODEX", "FDA_BIG9"],
    gb7718Mandatory: true,
    examples: "杏仁、山核桃、巴西果、榛子、松子、开心果、腰果、夏威夷果等",
  },
  {
    key: "sesame",
    label: "芝麻及其制品",
    jurisdictions: ["CODEX", "FDA_BIG9"],
    gb7718Mandatory: false,
    note: "不属于 GB 7718-2025 八类强制标示范围，中国境内为**自愿标示**；但 Codex 与美国 Big 9 均要求控制。出口美国的产品必须标示。",
    examples: "芝麻、芝麻酱、芝麻油（未精炼）",
  },
  {
    key: "sulphites",
    label: "添加的亚硫酸盐（以 SO₂ 计 ≥10 mg/kg）",
    jurisdictions: ["CODEX"],
    gb7718Mandatory: false,
    note: "不属于 GB 7718-2025 八类强制标示范围。Codex 对 ≥10 mg/kg（或 10 mg/L）的添加亚硫酸盐要求标示；出口前须按目标市场核对阈值。",
  },
];

/**
 * 深度加工、已去除致敏蛋白而可豁免标示的常见配料（GB 7718-2025 附录 D / 官方问答）。
 * 仅作提示，豁免认定须逐案留证。
 */
export const GB7718_EXEMPTION_HINTS = [
  "精炼的大豆油、花生油等植物油",
  "精炼鱼油",
  "磷脂",
  "维生素 E",
  "淀粉",
  "葡萄糖浆",
];

/**
 * GB 7718-2025 允许的两种标示方式（附录 D）。产品生成的标签检验 SOP 直接引用此处，
 * 避免模板正文与标准文本漂移。
 */
export const GB7718_LABELLING_METHODS = [
  "在配料表中以易辨识名称标示，并对致敏物质使用字体加粗或下划线",
  "在配料表临近位置标示提示信息，可用“食物致敏原（提示）”“致敏物质（提示）”“致敏原信息（提示）”等引导词，也可不使用引导词",
] as const;

/** 生产过程中可能带入时的预防性提示（自愿），用词取自官方问答第三十九条。 */
export const GB7718_PRECAUTIONARY_PHRASES = [
  "本产品可能含有……",
  "可能含有……",
  "可能含有微量……",
  "本（此）生产设备还（也）加工含有……的食品（产品）",
  "本（此）生产线还（也）加工含有……的食品（产品）",
] as const;

export function allergenLabel(key: string): string {
  return ALLERGEN_CHECKLIST.find((a) => a.key === key)?.label ?? key;
}

/** 取某法域下的强制标示条目。GB7718_2025 返回八类，FDA_BIG9 返回九类。 */
export function allergensFor(jurisdiction: AllergenJurisdiction): AllergenListItem[] {
  return ALLERGEN_CHECKLIST.filter((a) => {
    if (jurisdiction === "GB7718_2025") return a.gb7718Mandatory;
    return a.jurisdictions.includes(jurisdiction);
  });
}

/** 该条目在指定法域下是否强制。用于配方页与声明生成的合规提示。 */
export function isMandatoryIn(item: AllergenListItem, jurisdiction: AllergenJurisdiction): boolean {
  if (jurisdiction === "GB7718_2025") return item.gb7718Mandatory;
  return item.jurisdictions.includes(jurisdiction);
}
