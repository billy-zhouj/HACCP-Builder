// Internal terminology for retrieval only. Parent links never transfer evidence.
export const termVersion='M0B-HT-1.1';
type Category='生物'|'化学'|'物理';
type Definition=[id:string,name:string,en:string,level:'组'|'具体'|'合并列',parent:string,...aliases:string[]];
const definitions:Definition[]=[
 ['bio.pathEcoli','致病性大肠埃希氏菌','Pathogenic E. coli','组','','致病性大肠杆菌','Pathogenic Escherichia coli'],
 ['bio.stec','产志贺毒素大肠埃希氏菌','Shiga toxin-producing Escherichia coli','组','bio.pathEcoli','STEC','产志贺毒素大肠杆菌'],
 ['bio.salmonella','沙门氏菌','Salmonella spp.','组','','沙门菌','Salmonella'],
 ['bio.lm','单核细胞增生李斯特氏菌','Listeria monocytogenes','具体','','L. monocytogenes','单增李斯特菌','单核细胞增生李斯特菌'],
 ['bio.sa','金黄色葡萄球菌','Staphylococcus aureus','具体','','S. aureus','金葡菌'],
 ['bio.bc','蜡样芽孢杆菌','Bacillus cereus','具体','','蜡样芽胞杆菌'],
 ['bio.cb','肉毒梭菌','Clostridium botulinum','具体','','肉毒梭状芽孢杆菌'],
 ['bio.cp','产气荚膜梭菌','Clostridium perfringens','具体','','C. perfringens'],
 ['bio.brucella','布鲁氏菌','Brucella spp.','组','','布鲁菌'],
 ['bio.campy','弯曲菌','Campylobacter spp.','组','','弯曲菌属'],
 ['bio.parasite','寄生虫','Parasites','组',''],
 ['bio.trichinella','旋毛虫属','Trichinella spp.','组','bio.parasite','旋毛虫'],
 ['bio.ts','旋毛虫（Trichinella spiralis）','Trichinella spiralis','具体','bio.trichinella'],
 ['bio.tg','刚地弓形虫','Toxoplasma gondii','具体','bio.parasite'],
 ['bio.virus','病毒','Viruses','组',''],
 ['bio.noro','诺如病毒','Norovirus','组','bio.virus'],
 ['bio.hav','甲型肝炎病毒','Hepatitis A virus','具体','bio.virus','HAV'],
 ['chem.cd','镉','Cadmium','具体',''],['chem.pb','铅','Lead','具体',''],
 ['chem.as','砷','Arsenic','组',''],['chem.inorganicAs','无机砷','Inorganic arsenic','组','chem.as'],
 ['chem.toxinColumn','真菌毒素/天然毒素','Mycotoxins/Natural toxins','合并列',''],
 ['chem.mycotoxin','真菌毒素','Mycotoxins','组','','霉菌毒素'],
 ['chem.natural','天然毒素','Natural toxins','组',''],
 ['chem.af','黄曲霉毒素','Aflatoxins','组','chem.mycotoxin'],
 ['chem.afb1','黄曲霉毒素B1','Aflatoxin B1','具体','chem.af','AFB1'],
 ['chem.ot','赭曲霉毒素','Ochratoxins','组','chem.mycotoxin'],
 ['chem.ota','赭曲霉毒素A','Ochratoxin A','具体','chem.ot','OTA'],
 ['chem.fum','伏马毒素','Fumonisins','组','chem.mycotoxin','伏马菌素'],
 ['chem.don','脱氧雪腐镰刀菌烯醇','Deoxynivalenol','具体','chem.mycotoxin','DON','呕吐毒素'],
 ['chem.pat','展青霉素','Patulin','具体','chem.mycotoxin'],
 ['chem.pesticide','农药','Pesticides','组',''],['chem.pesticideResidues','农药残留','Pesticide residues','组','','农残'],
 ['chem.drugs','药物残留','Drug residues','组',''],['chem.vet','兽药残留','Veterinary drug residues','组','chem.drugs','兽残'],
 ['chem.allergen','食品过敏原','Food allergens','组','','致敏物质','过敏原'],
 ['phys.foreign','异物','Foreign material','组',''],['phys.metal','金属碎片','Metal fragments','组','phys.foreign','金属碎屑'],
 ['phys.glass','玻璃碎片','Glass fragments','组','phys.foreign'],['phys.plastic','硬塑料碎片','Hard plastic fragments','组','phys.foreign']
];
definitions.push(
 ['bio.pathogens','病原体','Pathogens','组',''],['bio.bacteria','致病菌','Pathogenic bacteria','组','bio.pathogens'],
 ['bio.microbial','微生物污染','Microbial contamination','组',''],['bio.mold','霉菌','Molds','组',''],
 ['bio.vp','副溶血性弧菌','Vibrio parahaemolyticus','具体','bio.bacteria'],['bio.vv','创伤弧菌','Vibrio vulnificus','具体','bio.bacteria'],['bio.vc','霍乱弧菌','Vibrio cholerae','具体','bio.bacteria'],
 ['bio.anisakis','异尖线虫属','Anisakis','组','bio.parasite'],['bio.taenia','牛带绦虫','Taenia saginata','具体','bio.parasite','牛肉绦虫'],
 ['bio.srm','特定风险物质','Specified risk materials','组','','SRMs','SRM'],['bio.clostridia','梭菌属','Clostridium spp.','组',''],
 ['bio.cbSpore','肉毒梭菌芽孢','Clostridium botulinum spores','组',''],['bio.cbToxin','肉毒毒素','Botulinum toxin','组','','肉毒神经毒素'],['bio.saToxin','金黄色葡萄球菌毒素','Staphylococcus aureus toxin','组','','S. aureus toxin'],
 ['chem.histamine','组胺','Histamine','具体',''],['chem.environment','环境化学污染物','Environmental chemical contaminants','组',''],['chem.aqua','水产养殖用药相关危害','Aquaculture drug hazards','组',''],
 ['chem.meHg','甲基汞','Methylmercury','具体',''],['chem.ctx','西加毒素','Ciguatoxin','组','chem.natural','雪卡毒素'],['chem.stxGroup','石房蛤毒素类','Saxitoxins','组','chem.natural'],['chem.stx','石房蛤毒素','Saxitoxin','具体','chem.stxGroup'],['chem.da','软骨藻酸','Domoic acid','具体','chem.natural'],['chem.btx','短裸甲藻毒素','Brevetoxin','组','chem.natural'],['chem.oa','大田软海绵酸','Okadaic acid','具体','chem.natural'],['chem.ttx','河豚毒素','Tetrodotoxin','具体','chem.natural'],
 ['chem.intoleranceColumn','过敏原及不耐受相关物质','Allergens and food intolerance substances','合并列',''],['chem.sulfites','亚硫酸盐类','Sulfites','组',''],
 ['chem.fishAllergen','鱼类过敏原','Fish allergens','组','chem.allergen'],['chem.crustAllergen','甲壳类过敏原','Crustacean shellfish allergens','组','chem.allergen'],['chem.milkAllergen','乳过敏原','Milk allergens','组','chem.allergen'],['chem.eggAllergen','蛋过敏原','Egg allergens','组','chem.allergen'],['chem.peanutAllergen','花生过敏原','Peanut allergens','组','chem.allergen'],['chem.nutAllergen','树坚果过敏原','Tree nut allergens','组','chem.allergen'],['chem.soyAllergen','大豆过敏原','Soy allergens','组','chem.allergen'],['chem.wheatAllergen','小麦过敏原','Wheat allergens','组','chem.allergen'],
 ['chem.antibiotic','抗生素残留','Antibiotic residues','组','chem.drugs'],['chem.antimicrobial','抗菌剂使用不当','Inappropriate antimicrobial use','组',''],['chem.contamination','化学品污染','Chemical contamination','组',''],['chem.excess','配料或添加剂超量添加','Excessive addition of ingredients or additives','组',''],['chem.curing','腌制剂过量','Excessive curing agents','组','chem.excess'],
 ...[['sharp','锐利异物','Sharp objects'],['needle','针头异物','Needles'],['bullet','弹头碎片','Bullet fragments'],['shot','霰弹丸','Buckshot'],['rubber','橡胶异物','Rubber'],['wood','木质异物','Wood'],['plasticAny','塑料异物','Plastic'],['bone','骨质异物','Bone'],['pack','包装材料异物','Packaging material'],['machine','设备部件异物','Broken machinery or shackle parts'],['metalAny','金属异物','Metal inclusion'],['glassAny','玻璃异物','Glass inclusion']].map(([id,name,en]):Definition=>['phys.'+id,name,en,'组','phys.foreign'])
);
const normalize=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export const terms=Object.freeze(definitions.map(([id,name,en,level,parent,...aliases])=>{
 const category:Category=id.startsWith('bio.')?'生物':id.startsWith('chem.')?'化学':'物理';
 return Object.freeze({id,name,en,level,parent,category,aliases:Object.freeze(aliases)});
}));
type Term=typeof terms[number];
const lookup=new Map<string,Set<Term>>();
const seen=new Set<string>();
for(const term of terms){
 if(seen.has(term.id)||(term.parent&&!seen.has(term.parent)))throw Error(term.id);
 seen.add(term.id);
 for(const word of [term.id,term.name,term.en,...term.aliases]){
  const k=normalize(word), bucket=lookup.get(k)??new Set<Term>();
  bucket.add(term);lookup.set(k,bucket);
 }
}
export function resolveHazard(original:string){
 const candidates=Array.from(lookup.get(normalize(original))??[]);
 const status=!candidates.length?'UNKNOWN':candidates.length>1?'AMBIGUOUS':'REVIEW';
 return {original,candidates,status,termVersion,previewOnly:true} as const;
}
// Fail closed for curated indexes; unknown enterprise text uses resolveHazard instead.
export function bindHazard(original:string,category:Category){
 const match=resolveHazard(original),term=match.candidates[0];
 if(match.status!=='REVIEW'||term.category!==category)throw Error(`危害术语需复核: ${original}`);
 return {hazardId:term.id,termVersion};
}
