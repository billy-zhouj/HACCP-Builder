import {controlTerms,type ControlCode} from './controlTerms';
import {cards} from './controlMechanisms';
import type {PathwayId} from './hazardPathways';

// Explicit candidate relationships only. Do not expand through parent terms.
const allergens=['chem.allergen','chem.milkAllergen','chem.eggAllergen','chem.peanutAllergen','chem.nutAllergen','chem.soyAllergen','chem.wheatAllergen','chem.fishAllergen','chem.crustAllergen'];
const rows:[string[],PathwayId,ControlCode[]][]=[
 [['chem.mycotoxin','chem.afb1','chem.pesticideResidues','chem.vet','chem.pb','chem.cd','bio.pathogens'],'input.raw',['SUPPLIER','RECEIVE','HOLD']],
 [['bio.pathogens','chem.contamination'],'process.medium',['WATER']],
 [['bio.pathogens'],'environment.site',['ZONE','CLEAN','SANITIZE']],
 [['bio.pathogens'],'environment.after',['ZONE','CLEAN','SANITIZE']],
 [['bio.pathogens'],'cross.food',['ZONE']],
 [['bio.pathogens'],'cross.person',['ZONE','HAND']],
 [['bio.pathogens'],'cross.tool',['TOOLS','CLEAN','SANITIZE']],
 [allergens,'allergen.omission',['LABEL']],
 [allergens,'allergen.wrongLabel',['PACK_LABEL']],
 [allergens,'allergen.contact',['CHANGEOVER','SEPARATE','TOOLS']],
 [allergens,'process.rework',['REWORK']],
 [['phys.metal'],'foreign.machine',['MAINTAIN','SIEVE','MAGNET','METAL','XRAY','REJECT','HOLD']],
 [['phys.machine','phys.foreign'],'foreign.machine',['MAINTAIN']],
 [['phys.glass'],'foreign.breakage',['BRITTLE','XRAY','REJECT','HOLD']],
 [['phys.pack','phys.foreign','phys.plastic'],'foreign.pack',['UNPACK']],
 [['chem.excess','chem.curing'],'chemical.excess',['DOSE']],
 [['chem.contamination'],'chemical.residue',['CHEM_STORE']],
 [['chem.contamination'],'chemical.cleaner',['RINSE']],
 [['chem.contamination'],'chemical.migration',['PACK_SPEC']],
 [['bio.bacteria'],'growth.general',['CHILL']],
 [['bio.bacteria'],'survival.general',['HEAT']]
];
export const matrix=rows.flatMap(([hazards,pathway,codes])=>hazards.flatMap(hazard=>codes.map(code=>({hazard,pathway,code}))));
export function matchControl(hazard:string,pathway:string,code:string,group:string[]=[]){
 const term=controlTerms.find(t=>t.code===code);
 const candidates=matrix.filter(r=>r.hazard===hazard&&r.pathway===pathway).map(r=>r.code);
 const base={hazard,pathway,code,candidates,previewOnly:true,approval:'PENDING'};
 if(!term)return {...base,status:'UNRESOLVED',reason:'措施编码未确定，需核实原文'};
 const [effect,condition,evidence,limit,locator]=cards[term.code];
 const info={...base,effect,condition,evidence,limit,locator};
 if(!candidates.includes(term.code)){
  const mismatch=(allergens.includes(hazard)&&['METAL','LABEL','PACK_LABEL','CHANGEOVER','SEPARATE','SANITIZE'].includes(code)&&pathway.startsWith('allergen.'))||
    (code==='CHILL'&&pathway==='survival.general')||(code==='HEAT'&&pathway==='environment.after');
  return {...info,status:mismatch?'MISMATCH':'UNMAPPED',reason:mismatch?'机理不能直接覆盖该途径：'+limit:'未收录此组合，请独立复核'};
 }
 const partners:Partial<Record<ControlCode,ControlCode[]>>={METAL:['REJECT','HOLD'],XRAY:['REJECT','HOLD'],REJECT:['METAL','XRAY'],HOLD:['RECEIVE','METAL','XRAY']};
 const required=partners[term.code];
 if(required&&!required.some(c=>candidates.includes(c)&&group.includes(c)))return {...info,status:'NEED_LINK',reason:'需核实识别与处置的关联或其他等效安排：'+limit};
 return {...info,status:'CANDIDATE',reason:condition+'；核查'+evidence+'；'+limit};
}
