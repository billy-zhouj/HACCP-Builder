import {appendixRows,reviewStorage,mappingVersion} from '../../src/lib/fdaMaterials';
import {classifyMaterial} from '../../src/lib/foodMaterials';
const rows=appendixRows();
import {states,reviewProcess} from '../../src/lib/materialProcess';
import {materials} from '../../src/lib/foodMaterials';
const [q,s,...steps]=process.argv.slice(2);
if(s&&s!=='常温'&&s!=='冷藏'&&s!=='冷冻')throw Error('请指定常温、冷藏或冷冻');
const storage=s==='常温'||s==='冷藏'||s==='冷冻'?s:undefined;
const match=classifyMaterial(q||'');
const list=rows.filter(x=>x.row.id===q||x.row.group===q||x.examples.includes(q)||match.candidates.some(m=>x.examples.includes(m.id))||(!match.candidates.length&&x.food.includes(q)));
const linked=rows.filter(x=>x.examples.length).length;
console.log(JSON.stringify(!q?{mappingVersion,materials:materials.length,states:Object.keys(states).length,structured:rows.filter(x=>x.process.length).length,total:rows.length,bio:rows.filter(x=>x.axis==='生物').length,chemical:rows.filter(x=>x.axis==='化学').length,linked,familyOnly:rows.length-linked,ambientNotes:rows.filter(x=>x.ambientNotes.length).length,marks:rows.reduce((n,x)=>n+Object.keys(x.row.marks).length,0)}:
{limit:'仅供检索，未列举不等于排除。加工条件、配料、脚注须人工核实。',match,items:list.map(x=>({processReview:reviewProcess(x.process,steps),storageReview:reviewStorage(x,storage),...x}))},null,2));
