import { hazardIdentity } from '@/modules/screening/qKnowledge';

// Pure cross-layer hazard concept identity. Two different display strings that
// describe the same hazard mechanism (e.g. rule fallback wording vs. embedding
// archetype wording, or a legacy template wording vs. current wording) share one
// concept key so screening dedupe, "existing" flags and idempotent adoption never
// depend on exact sentence equality.

const norm = (s: string) => s.normalize('NFKC').trim();

const ALIAS_GROUPS: Array<{ code: string; members: string[] }> = [
  {
    code: 'bio.salmonella.receiving',
    members: [
      '沙门氏菌',
      '固体饮料原料中的沙门氏菌污染（低水分）',
      '低水分原料中的沙门氏菌污染',
    ],
  },
  {
    code: 'bio.cool.recontam',
    members: [
      '冷却/降温过程中接触环境、冷凝水或设备表面引起再污染',
      '冷却或除湿过程中接触环境空气、冷凝水或设备表面引起再污染',
      '冷却过程中环境空气、冷凝水或设备表面接触造成再污染',
    ],
  },
  {
    code: 'bio.pack.recontam',
    members: [
      '包装时接触面或环境引入再污染',
      '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染',
      '包装材料或环境造成的加工后污染',
    ],
  },
  {
    code: 'phys.pack.foreign',
    members: [
      '包装材料破损或切边碎片混入',
      '包材切边碎屑、封口膜碎片或包装异物混入食品',
    ],
  },
  {
    code: 'chem.pack.migration',
    members: ['食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）'],
  },
  { code: 'chem.pack.solvent', members: ['复合包材溶剂残留或油墨、粘合剂迁移污染'] },
  { code: 'chem.pack.coating', members: ['金属罐内涂层或密封胶迁移、脱落污染'] },
  { code: 'bio.pack.surface', members: ['内包材表面微生物污染（供方储运或防护不当沾染）'] },
  { code: 'phys.pack.defect', members: ['包材异物附着、针孔破损或碎片混入'] },
  { code: 'bio.pack.storage', members: ['包材储存防护不当引起受潮霉变或表面微生物污染'] },
  { code: 'bio.pack.disinfect', members: ['内包材消毒不彻底或清洁后污染导致微生物残留'] },
  { code: 'chem.pack.sanitizer', members: ['包材化学消毒剂残留污染产品'] },
  { code: 'bio.pack.seal', members: ['内包装封口密封不良导致外界污染与吸潮霉变'] },
  { code: 'phys.pack.glass', members: ['玻璃包装破损或玻璃碎片混入'] },
  { code: 'chem.tencha.mycotoxin', members: ['碾茶吸潮霉变导致的真菌毒素污染'] },
  { code: 'phys.raw.foreign', members: ['原料携带砂石、金属屑、虫体等外来异物'] },
  { code: 'phys.tencha.storage', members: ['碾茶储存及转运混入异物碎片'] },
];

const aliasByText = new Map<string, string>();
for (const group of ALIAS_GROUPS) {
  for (const m of group.members) aliasByText.set(norm(m), group.code);
}

// Core code without hazard-type prefix.
export function conceptCode(description: string): string {
  const t = description.trim();
  const n = norm(t);
  return aliasByText.get(n) ?? hazardIdentity(t);
}

// Stable key combining hazard category and concept code.
export function candidateConceptKey(type: string, description: string): string {
  return `${type}|${conceptCode(description)}`;
}

export function hazardConceptKey(
  type: string,
  description: string,
  originFacts?: unknown,
): string {
  if (originFacts && typeof originFacts === 'object') {
    const ck = (originFacts as Record<string, unknown>).conceptKey;
    if (typeof ck === 'string' && ck.trim()) return ck.trim();
  }
  return candidateConceptKey(type, description);
}

export type MaterialRef = {
  original: string;
  status?: string;
  candidates?: Array<{ id: string; family?: string }>;
  isAllergen?: boolean;
  allergenType?: string | null;
};

const GROUP_PATTERNS: Record<string, RegExp> = {
  dairy: /牛乳|牛奶|羊乳|羊奶|鲜乳|鲜奶|乳粉|奶粉|奶油|黄油|乳酪|奶酪|芝士|酸奶|乳清|炼乳|全脂乳|脱脂乳/,
  grain: /小麦|面粉|大米|稻谷|糙米|糯米|玉米|燕麦|大麦|荞麦|高粱|小米|杂粮|谷物|淀粉/,
  soy: /大豆|黄豆|豆粉|豆粕|豆乳|豆浆|大豆蛋白/,
  nut: /坚果|杏仁|扁桃|腰果|核桃|榛子|碧根果|开心果|夏威夷果|松子|栗子|果仁/,
  peanut: /花生/,
  wheat: /麸质|小麦|面粉|面筋|麦粉/,
  egg: /鸡蛋|鸭蛋|鹅蛋|全蛋|蛋液|蛋粉|蛋黄/,
  crustacean: /虾|蟹|甲壳/,
  fish: /鱼肉|鲜鱼|鲭鱼|鲣鱼|金枪鱼|三文鱼|鲑鱼|鳕鱼|鱼粉/,
};

const GROUP_FAMILIES: Record<string, string[]> = {
  dairy: ['dairy'],
  grain: ['grain'],
  soy: ['soy', 'pulse'],
  nut: ['nut'],
  peanut: ['peanut'],
  wheat: ['grain'],
  egg: ['egg'],
  crustacean: ['crustacean'],
  fish: ['fish'],
};

export function materialGroupPresent(group: string, materials: MaterialRef[]): boolean {
  const re = GROUP_PATTERNS[group];
  const families = GROUP_FAMILIES[group] ?? [];
  for (const m of materials) {
    if (m.isAllergen && m.allergenType) {
      if (group === 'dairy' && /乳|奶/.test(m.allergenType)) return true;
      if (group === 'soy' && /大豆/.test(m.allergenType)) return true;
      if (group === 'nut' && /坚果/.test(m.allergenType)) return true;
      if (group === 'peanut' && /花生/.test(m.allergenType)) return true;
      if (group === 'wheat' && /麸质|小麦/.test(m.allergenType)) return true;
      if (group === 'egg' && /蛋/.test(m.allergenType)) return true;
      if (group === 'crustacean' && /甲壳|虾|蟹/.test(m.allergenType)) return true;
      if (group === 'fish' && /鱼/.test(m.allergenType)) return true;
    }
    const cand = m.candidates?.[0];
    if (cand) {
      if (group === 'soy' && cand.id === 'pulse.soy') return true;
      if (group === 'peanut' && cand.id === 'nut.peanut') return true;
      if (families.length && cand.family && families.includes(cand.family)) {
        // soy must not match generic bean family unless id/name says soy
        if (group === 'soy' && cand.id !== 'pulse.soy') {
          // fall through to regex check below
        } else {
          return true;
        }
      }
      if (group === 'crustacean' && /shrimp|crab|prawn/.test(cand.id)) return true;
      if (group === 'fish' && cand.family === 'aquatic' && /fish|salmon|tuna|mackerel/.test(cand.id)) return true;
    }
    if (re && re.test(m.original)) return true;
  }
  return false;
}

export function allergenGroupsInText(text: string): string[] {
  const groups: string[] = [];
  if (/乳|奶/.test(text)) groups.push('dairy');
  if (/大豆/.test(text)) groups.push('soy');
  if (/坚果/.test(text)) groups.push('nut');
  if (/花生/.test(text)) groups.push('peanut');
  if (/麸质|小麦/.test(text)) groups.push('wheat');
  if (/蛋/.test(text)) groups.push('egg');
  if (/甲壳|虾|蟹/.test(text)) groups.push('crustacean');
  if (/鱼/.test(text)) groups.push('fish');
  return groups;
}
