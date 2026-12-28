import { initialDraft } from '@/modules/professional/facts/initialDraft';

// B2-5: derive *objective fact* prefill candidates from parsed evidence only.
// Enterprise judgments (CCP/OPRP, critical limits, hazard significance,
// monitoring/corrective/verification) are deliberately excluded.
export type Provenance = { series: string; revision: number; locator: string; quote: string; label: string };
export type Candidate = { value: string; source: Provenance };
export type FacilityKey = 'facilityName' | 'address' | 'foodCategories';
export type ProductKey =
  | 'name'
  | 'productDescription'
  | 'intendedUse'
  | 'intendedConsumer'
  | 'packagingType'
  | 'shelfLifeAndStorage';

export type PrefillBundle = {
  facility: Partial<Record<FacilityKey, Candidate>>;
  product: Partial<Record<ProductKey, Candidate>>;
  ingredients: Candidate[];
  steps: Candidate[];
  notes: string[];
  excludedJudgments: string[];
};

type Claim = { locator: string; quote: string; predicate: string; value: string };
type FileInput = Parameters<typeof initialDraft>[0][number];
type Scope = Parameters<typeof initialDraft>[1];

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const uniq = (list: string[]) => [...new Set(list.filter(Boolean))];

function claimAt(files: FileInput[], locator: string): Provenance {
  const prefix = locator.split(' ')[0];
  const file = files.find((f) => f.series === prefix || f.id === prefix);
  const cleanLocator = file && locator.startsWith(`${file.series} `)
    ? locator.slice(file.series.length + 1)
    : locator.replace(/^D-\d+\s+/, '');
  return {
    series: file?.series || prefix || 'D-?',
    revision: file?.revision || 1,
    locator: cleanLocator,
    quote: clean(locator),
    label: '',
  };
}

function fromClaim(claim: Claim, files: FileInput[], label: string): Candidate {
  const source = claimAt(files, claim.locator);
  return { value: clean(claim.value), source: { ...source, quote: clean(claim.quote || claim.value), label } };
}

function fromLocator(locator: string, quote: string, value: string, files: FileInput[], label: string): Candidate {
  const source = claimAt(files, locator);
  return { value: clean(value), source: { ...source, quote: clean(quote), label } };
}

// Find the product-description table block: a table-cell "productName" claim
// followed by product-level attributes before the next "productName" claim.
function productBlock(files: FileInput[]): { claims: Claim[]; name: Claim | undefined } {
  const all: Claim[] = [];
  for (const f of files) {
    const claims = ((f.payload as { batch?: { claims?: Claim[] } })?.batch?.claims) || [];
    all.push(...claims.map((c) => ({ ...c, locator: `${f.series} ${c.locator}` })));
  }
  const productNames = all.map((c, i) => ({ c, i })).filter(({ c }) => c.predicate === 'productName');
  for (const { c, i } of productNames) {
    if (!/\sT\d+R/.test(c.locator)) continue;
    const window = all.slice(i + 1, i + 12);
    if (window.some((x) => x.predicate === 'productName')) break;
    if (window.some((x) => ['ingredients', 'intendedUse', 'storage', 'shelfLife'].includes(x.predicate))) {
      return { claims: window, name: c };
    }
  }
  return { claims: [], name: productNames[0]?.c };
}

export function buildPrefill(files: FileInput[], scope: Scope): PrefillBundle {
  const draft = initialDraft(files, scope);
  const bundle: PrefillBundle = {
    facility: {},
    product: {},
    ingredients: [],
    steps: [],
    notes: [],
    excludedJudgments: ['CCP/OPRP 判定', '关键限值', '显著危害', '监控、纠偏与验证要求'],
  };
  const allClaims: Claim[] = [];
  for (const f of files) {
    const claims = ((f.payload as { batch?: { claims?: Claim[] } })?.batch?.claims) || [];
    allClaims.push(...claims.map((c) => ({ ...c, locator: `${f.series} ${c.locator}` })));
  }
  const findOne = (pred: string) => allClaims.find((c) => c.predicate === pred && clean(c.value));

  const company = findOne('company') || findOne('企业名称');
  const address = findOne('address') || findOne('site');
  const foodCategory = findOne('foodCategory');
  if (company) bundle.facility.facilityName = fromClaim(company, files, '企业名称');
  if (address) bundle.facility.address = fromClaim(address, files, '地址');
  if (foodCategory) bundle.facility.foodCategories = fromClaim(foodCategory, files, '生产的食品类别');

  const { claims: block, name } = productBlock(files);
  const primary = draft.products[0];
  if (primary?.name) {
    const tableName = draft.documents.flatMap((d) => d.tableNames).find((t) => t.value === primary.name);
    bundle.product.name = tableName
      ? fromLocator(`${tableName.labelLocator}`, tableName.quote, primary.name, files, '产品名称')
      : name?.value === primary.name && name
        ? fromClaim(name, files, '产品名称')
        : { value: primary.name, source: { series: 'D-?', revision: 1, locator: '', quote: primary.name, label: '产品名称' } };
  } else if (name?.value) {
    bundle.product.name = fromClaim(name, files, '产品名称');
  }

  const description = block.find((c) => c.predicate === 'description') || block.find((c) => c.predicate === 'ingredients');
  if (description) bundle.product.productDescription = fromClaim(description, files, '产品描述');
  const intendedUse = block.find((c) => c.predicate === 'intendedUse');
  if (intendedUse) bundle.product.intendedUse = fromClaim(intendedUse, files, '预期用途');
  const intendedConsumer = block.find((c) => c.predicate === 'intendedConsumer');
  if (intendedConsumer) bundle.product.intendedConsumer = fromClaim(intendedConsumer, files, '预期消费者');
  const shelfLife = block.find((c) => c.predicate === 'shelfLife');
  const storage = block.find((c) => c.predicate === 'storage');
  if (shelfLife || storage) {
    const values = uniq([shelfLife?.value, storage?.value].filter((v): v is string => !!v).map((v) => clean(v).replace(/[。；;]+$/, '')));
    const lead = shelfLife || storage!;
    bundle.product.shelfLifeAndStorage = {
      value: values.join('；'),
      source: { ...fromClaim(lead, files, '保质期与储存').source, label: '保质期与储存' },
    };
  }
  if (draft.packagingMaterials.length) {
    const pack = allClaims.find((c) => c.predicate === 'material' && draft.packagingMaterials.includes(clean(c.value)));
    bundle.product.packagingType = {
      value: uniq(draft.packagingMaterials).join('；'),
      source: pack
        ? { ...fromClaim(pack, files, '包装材料').source, label: '包装材料' }
        : { series: 'D-?', revision: 1, locator: '', quote: draft.packagingMaterials.join('、'), label: '包装材料' },
    };
  }

  // Only 原辅料 (not packaging materials) become formulation ingredients.
  for (const material of uniq(draft.materials)) {
    const claim = allClaims.find((c) => c.predicate === 'material' && clean(c.value) === material);
    bundle.ingredients.push(claim
      ? fromClaim(claim, files, '原辅料')
      : { value: material, source: { series: 'D-?', revision: 1, locator: '', quote: material, label: '原辅料' } });
  }

  for (const doc of draft.documents) {
    for (const step of doc.steps) {
      const value = step.items?.[0];
      if (!value) continue;
      const locator = `${doc.series} ${step.locator}`;
      bundle.steps.push(fromLocator(locator, step.quote || value, value, files, '工序标题'));
    }
  }

  for (const p of draft.products) {
    for (const hold of p.holds) bundle.notes.push(`${p.name}：${hold}`);
  }
  if (!bundle.facility.facilityName && !bundle.facility.address) {
    bundle.notes.push('资料中未识别到企业名称或地址，企业概况需手工填写。');
  }
  if (bundle.steps.length) bundle.notes.push(`工序候选 ${bundle.steps.length} 项按原文编号顺序带入，请与现场实际流程核对后再确认。`);
  bundle.notes.push('仅带入客观事实，原资料的 CCP/OPRP、关键限值、监控与验证等原有判定均未带入。');
  return bundle;
}
