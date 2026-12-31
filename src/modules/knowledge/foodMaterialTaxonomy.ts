import { classifyMaterial, families, materialVersion, materials, type MaterialContext } from '@/lib/foodMaterials';

export const foodMaterialFamilies = families;

export const foodTaxonomyVersion = 'KC-00B-1.0';
export const baseMaterialTaxonomyVersion = materialVersion;
export const materialForms = {
  leaf: '叶／片状叶', whole: '整粒／整件', pieces: '切片／块状', mince: '碎末／糜状',
  powder: '粉末', paste: '膏／酱／泥状', liquid: '液体', oil: '油状', mixed: '复合形态',
} as const;
export type MaterialForm = keyof typeof materialForms;
export type MaterialState = '鲜态' | '干制' | '生制' | '熟制';
type Variant = { id: string; label: string; aliases: readonly string[]; form?: MaterialForm; state?: MaterialState };
const peanutVariants: readonly Variant[] = [
  { id: 'peanut.raw-kernel', label: '生花生仁', aliases: ['生花生', '生花生仁', 'raw peanuts'], form: 'whole', state: '生制' },
  { id: 'peanut.roasted-kernel', label: '烘烤花生仁', aliases: ['烘烤花生', '烘烤花生仁', 'roasted peanuts'], form: 'whole', state: '熟制' },
  { id: 'peanut.powder', label: '花生粉', aliases: ['花生粉', 'peanut powder'], form: 'powder' },
];
// Variants refine existing identities without replacing the screening dictionary.
const teaVariants: readonly Variant[] = [
  { id: 'tea.fresh-leaf', label: '鲜茶叶', aliases: ['鲜茶叶', '新鲜茶叶', '茶鲜叶', 'fresh tea leaves'], form: 'leaf', state: '鲜态' },
  { id: 'tea.tencha', label: '碾茶', aliases: ['碾茶', '外购碾茶', 'tencha'], form: 'leaf', state: '干制' },
  { id: 'tea.dried-leaf', label: '干茶叶', aliases: ['干茶', '干茶叶', 'dried tea leaves'], form: 'leaf', state: '干制' },
  { id: 'tea.matcha', label: '抹茶', aliases: ['抹茶', '抹茶粉', 'matcha', 'matcha powder'], form: 'powder' },
  { id: 'tea.instant', label: '速溶茶', aliases: ['速溶茶', '速溶茶粉', 'instant tea powder'] },
  { id: 'tea.beverage', label: '即饮茶饮料', aliases: ['即饮茶', '即饮茶饮料', 'ready-to-drink tea'], form: 'liquid' },
];
const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const variantGroups = [
  { baseName: '茶叶', baseId: 'drink.tea', variants: teaVariants },
  { baseName: '花生', baseId: 'nut.peanut', variants: peanutVariants },
];
const variantsByName = new Map<string, { baseName: string; variant: Variant }>();
const registeredIds = new Set<string>(materials.map(m => m.id));
export const foodMaterialVariants = Object.freeze(variantGroups.flatMap(({ baseName, baseId, variants }) => {
  if (classifyMaterial(baseName).candidates[0]?.id !== baseId) throw new Error(`Invalid taxonomy base ${baseId}`);
  return variants.map(variant => {
    if (registeredIds.has(variant.id)) throw new Error(`Duplicate taxonomy ID ${variant.id}`);
    registeredIds.add(variant.id);
    for (const alias of variant.aliases) {
      const key = normalize(alias);
      if (variantsByName.has(key) || classifyMaterial(alias).candidates.length) throw new Error(`Conflicting taxonomy alias ${alias}`);
      variantsByName.set(key, { baseName, variant });
    }
    return Object.freeze({ ...variant, aliases: Object.freeze([...variant.aliases]), baseId });
  });
}));
const formsById: Readonly<Partial<Record<string, MaterialForm>>> = {
  'nut.paste': 'paste', 'oil.peanut': 'oil', 'aquatic.mince': 'mince', 'dairy.powder': 'powder',
  'grain.flour': 'powder', 'drink.juice': 'liquid', 'drink.apple': 'liquid', 'egg.liquid': 'liquid',
};
// Reuse accepted names only. No fuzzy/default matches for unknown or composite objects.
export type FoodMaterialContext = Pick<MaterialContext, 'role' | 'storage' | 'use' | 'species'> & { form?: MaterialForm; state?: MaterialState };
export function classifyFoodMaterial(name: string, context: FoodMaterialContext = {}) {
  const { role, storage, use, species, form, state } = context;
  const normalized = normalize(name);
  const prefixed = /^(冷藏|冷冻|速冻|冻)(.+)$/.exec(normalized);
  const refinement = variantsByName.get(normalized) ?? (prefixed ? variantsByName.get(prefixed[2].trim()) : undefined);
  const variant = refinement?.variant;
  const legacy = classifyMaterial(refinement?.baseName ?? name, { role, storage, use, species });
  const storageHint = variant && prefixed ? (prefixed[1] === '冷藏' ? '冷藏' : '冷冻') : legacy.storageHint;
  const candidates = legacy.candidates.map(c => ({
    id: variant?.id ?? c.id, baseId: c.id, family: c.family, label: variant?.label ?? c.name,
    // A common source key is only a navigational link, not an equivalence or allergen decision.
    sourceGroupId: ['nut.paste', 'oil.peanut'].includes(c.id) ? 'nut.peanut' : c.id,
    form: variant?.form ?? (variant?.id === 'tea.instant' && /粉$| powder$/.test(normalized) ? 'powder' : formsById[c.id]),
    state: variant?.state ?? (['meat.rawBeef', 'meat.rawPork', 'meat.small', 'poultry.raw', 'dairy.raw'].includes(c.id) ? '生制' : undefined),
  }));
  const one = candidates.length === 1 ? candidates[0] : undefined;
  const conflicts = [
    storage && storageHint && storage !== storageHint ? 'storage' : undefined,
    form && one?.form && form !== one.form ? 'form' : undefined,
    state && one?.state && state !== one.state ? 'state' : undefined,
  ].filter(x => x !== undefined);
  const status = conflicts.length ? 'CONFLICT' : legacy.status;
  return {
    version: foodTaxonomyVersion, original: name, status, candidates, conflicts, previewOnly: true,
    // Candidate shape/condition is a name-derived hint. Context is supplied input, not verified evidence.
    hints: { storage: storageHint, form: one?.form, state: one?.state },
    supplied: { role, storage, use, species, form, state },
  } as const;
}
