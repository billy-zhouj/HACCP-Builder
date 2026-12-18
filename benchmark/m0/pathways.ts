import {catalog,guideIntact} from '../../src/lib/hazardKnowledge';
import {isoManufacturing,isoCommon,jointReview} from '../../src/lib/isoPathways';
const intact=guideIntact(isoManufacturing),commonOK=guideIntact(isoCommon);
import {pathwayVersion,pathways,pathwayGroups,resolvePathway} from '../../src/lib/hazardPathways';
const q=process.argv.slice(2).join(' '),items=catalog();
const result=q?resolvePathway(q):undefined;
const rows=pathways.filter(p=>!result||p.id===result.term?.id).map(p=>({...p,groupName:pathwayGroups[p.group],iso:{source:isoManufacturing,...jointReview(p.id,intact,commonOK)},entries:items.filter(x=>x.pathwayId===p.id).map(({id,pathway,refs})=>({id,pathway,refs}))}));
console.log(JSON.stringify({pathwayVersion,previewOnly:true,result,count:rows.length,linked:rows.reduce((n,r)=>n+r.entries.length,0),rows},null,2));
