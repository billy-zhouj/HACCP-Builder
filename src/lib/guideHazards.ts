import {guideIndex} from './guideReview';
import {seafoodIndex,seafoodSections} from './seafoodGuide';
import {terms,termVersion} from './hazardTerms';
const chapters:Record<string,string>={C4:'bio.pathogens',C5:'bio.parasite',C6:'chem.natural',C7:'chem.histamine',C9:'chem.environment',C11:'chem.aqua',C12:'bio.bacteria',C13:'bio.cbToxin',C14:'bio.saToxin',C15:'bio.saToxin',C16:'bio.bacteria',C17:'bio.bacteria',C18:'bio.bacteria',C19:'chem.intoleranceColumn',C20:'phys.metalAny',C21:'phys.glassAny'};
function ref(hazardId:string){
 const term=terms.find(t=>t.id===hazardId);if(!term)throw Error(hazardId);
 return {hazardId,name:term.name,termVersion,previewOnly:true} as const;
}
// Page mentions are not propagated to species or process marks.
const mentions:[number,string,string][]=[
 [89,'bio.vp','Vibrio parahaemolyticus'],[89,'bio.vv','Vibrio vulnificus'],[89,'bio.vc','Vibrio cholerae'],[104,'bio.anisakis','Anisakis'],[113,'chem.ctx','ciguatoxin'],[113,'chem.ttx','tetrodotoxin'],[115,'chem.da','domoic acid'],[116,'chem.stxGroup','saxitoxins'],[116,'chem.btx','brevetoxin'],[116,'chem.oa','okadaic acid'],[212,'chem.meHg','methylmercury'],[409,'chem.sulfites','sulfites'],
 [406,'chem.fishAllergen','fish'],[406,'chem.crustAllergen','crustacean shellfish'],[406,'chem.milkAllergen','milk'],[406,'chem.eggAllergen','eggs'],[406,'chem.peanutAllergen','peanuts'],[406,'chem.nutAllergen','tree nuts'],[406,'chem.soyAllergen','soybeans'],[406,'chem.wheatAllergen','wheat']
];
export function seafoodHazards(){
 const s=seafoodIndex();
 const text=mentions.map(([pdf,id,word])=>{
  const page=s.pages[pdf-1].blocks.flatMap(b=>b.lines).join(' ');
  const hit=new RegExp('\\b'+word+'\\b','i').exec(page);if(!hit)throw Error(word);
  return {...ref(id),pdf,offset:hit.index,original:hit[0]};
 });
 const marks=s.matrix.flatMap(({marks,...row})=>marks.map(mark=>{
  const section=seafoodSections.find(v=>v.id===mark.chapter);if(!section)throw Error(row.id);
  const notes=mark.notes.map(n=>s.notes[row.table].items[n]);if(notes.some(v=>!v))throw Error(row.id);
  return {...ref(chapters[mark.chapter]),row,mark,section,notes};
 }));
 return {hash:s.source,text,marks};
}
// Match only pinned FSIS hazard cells. Offsets refer to the unmodified cell, not controls.
const patterns:Record<string,string>={
 'bio.salmonella':'Salmonella','bio.stec':'STEC','bio.campy':'Campylobacter','bio.lm':'Listeria monocytogenes','bio.taenia':'Taenia saginata','bio.srm':'SRMs','bio.ts':'Trichinella spiralis','bio.tg':'Toxoplasma gondii','bio.clostridia':'Clostridium spp','bio.cp':'Clostridium perfringens','bio.cb':'Clostridium botulinum(?! spores)','bio.cbSpore':'Clostridium botulinum spores','bio.sa':'Staphylococcus aureus(?! toxin)','bio.saToxin':'Staphylococcus aureus toxin','bio.mold':'molds','bio.microbial':'Microbial contamination|Contamination from unclean equipment',
 'chem.antibiotic':'Residues-antibiotics|Antibiotic residue','chem.antimicrobial':'Inappropriate (?:use of antimicrobial|antimicrobial use)','chem.contamination':'Contamination with chemicals','chem.allergen':'allergens','chem.pesticide':'pesticides','chem.excess':'excessive addition','chem.curing':'Excessive curing agents',
 'phys.foreign':'foreign materials?|other physical contamination','phys.sharp':'sharp objects','phys.needle':'needles','phys.bullet':'bullet fragments','phys.shot':'buckshot','phys.machine':'broken machinery or shackle parts','phys.metalAny':'metal','phys.rubber':'rubber','phys.plasticAny':'plastic','phys.bone':'bone','phys.wood':'wood','phys.pack':'packaging material'
};
export function fsisHazards(){
 const d=guideIndex('FSIS');
 const rows=d.rows.map(row=>{
  const hits=row.noCommon?[]:Object.entries(patterns).flatMap(([id,pattern])=>{
   const re=new RegExp('\\b(?:'+pattern.replace(/ /g,'\\s+')+')\\b','gi');
   return Array.from(row.hazard.matchAll(re),m=>({...ref(id),offset:m.index!,original:m[0]}));
  }).sort((a,b)=>a.offset-b.offset);
  return {row,step:d.groups[row.group].step,hits,status:row.noCommon?'NO_COMMON':hits.length?'MANUAL':'UNMAPPED',previewOnly:true};
 });
 return {hash:d.sha256,rows};
}
