import {guideIndex} from './guideReview';
import {seafoodIndex} from './seafoodGuide';
import {Family} from './foodMaterials';

import {appendixRows} from './fdaMaterials';
const sections:Record<string,Family[]>={beef:['meat'],swine:['meat'],poultry:['poultry'],processing:['meat','poultry']};
export function materialRoutes(){
  const fs=guideIndex('FSIS'),sea=seafoodIndex();
  return [
    ...appendixRows().map(({row:r,hash,food,check,families,examples})=>({source:'FDA',hash,group:r.group,id:r.id,pdf:r.pdf,
      labels:[r.category,r.subcategory,r.storage,food,check],families,examples,axis:'food'})),
    ...Object.entries(fs.groups).map(([id,g])=>({source:'FSIS',hash:fs.sha256,group:g.section,id,pdf:g.first,
      labels:[g.step],families:sections[g.section],axis:'process'})),
    ...sea.matrix.map(r=>({source:'SEAFOOD',hash:sea.source,group:r.table,id:r.id,pdf:r.pdf,
      labels:r.fields,families:['aquatic'] as Family[],axis:r.table==='3-1'?'comparison':r.table==='3-4'?'process':'species'}))
  ].map(r=>{
    if(!r.families?.length)throw Error(`未登记来源组 ${r.group}`);
    return {...r,previewOnly:true};
  });
}
