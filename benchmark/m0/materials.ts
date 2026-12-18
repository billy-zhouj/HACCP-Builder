import {classifyMaterial, families, materials, materialVersion} from '../../src/lib/foodMaterials';
import {materialRoutes} from '../../src/lib/materialGuides';
const query=process.argv.slice(2).join(' ');
const routes=materialRoutes();
const match=classifyMaterial(query);
const groups=new Set(match.candidates.map(m=>m.family));
const related=routes.filter(r=>r.families.some(f=>groups.has(f)));
const names=new Set(materials.flatMap(m=>[m.name,...m.aliases]));
console.log(JSON.stringify(query?{...match,searchOnly:[...new Set(related.map(r=>r.source+':'+r.group))],
  exactSpeciesRows:routes.filter(r=>r.axis==='species'&&r.labels.some(v=>v.trim().toLowerCase()===query.trim().toLowerCase()))}:
  {materialVersion,materials:materials.length,names:names.size,families:Object.entries(families).map(([id,name])=>({id,name,count:materials.filter(m=>m.family===id).length})),
  sources:['FDA','FSIS','SEAFOOD'].map(source=>({source,rows:routes.filter(r=>r.source===source).length}))},null,2));
