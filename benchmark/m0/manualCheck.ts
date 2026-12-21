import {execFileSync} from 'node:child_process';
import {sampleFacts} from './controlFacts';
import manifest from '../samples/manifest.json';
const groups:Record<string,Record<string,number[]>>={
 MY03:{FLOW:[43]},FSA01:{HEADER:[126]},FSA02:{INDEX:[7738]},FSIS01:{NOTE:[319]},FSIS02:{INDEX:[759]},FSIS03:{INDEX:[312]},FSIS04:{INDEX:[336,1063],EXAMPLE:[532,534,538],DEFINITION:[861]},FSIS05:{CONTEXT:[53,988],MONITOR:[325]},AFDO01:{MONITOR:[150],LAYOUT:[223]},AFDO05:{EXAMPLE:[164,182]},AFDO07:{DISPOSITION:[39]},
 CN01:{INDEX:[118,1055,1068,1092],DUTY:[130,132],DEFINITION:[160],STORAGE:[549,566,768],USE:[600,664],PROCESS:[624,656,807,1189],HAZARD:[916,939,975]},
 CN02:{NOTE:[75],SPEC:[198,199,200,201,202,203,204,205,206,207,212,213,214,215,216],PROCESS:[289,290],PRP:[315,316,318,319,322]},
 CN03:{SPEC:[31,43,64],FLOW:[139,202],STORAGE:[169,173,177,211],PROCESS:[179,203]},
 CN04:{DUTY:[106,113,114],SPEC:[154,168,182,197,208],PROCESS:[239,251,257],FLOW:[256,258],MONITOR:[421,430],NOTE:[438],DISPOSITION:[473],INDEX:[521,522,527]}
};
// PDF page and physical row, not a carry-forward of a fragmented text column.
const ranges=[[301,303,6,1],[304,305,6,2],[306,309,6,3],[375,377,7,1],[378,380,7,2],[381,381,7,3],[382,384,7,4],[489,490,11,1],[491,494,11,2],[495,497,11,3],[534,535,12,2],[536,538,12,4],[541,541,12,5],[542,542,12,6],[543,545,12,7],[619,620,13,1],[621,621,13,2],[622,623,13,3],[624,624,13,6],[700,702,14,4],[703,704,14,6],[705,706,14,7],[808,809,15,2],[810,811,15,3],[812,815,15,4],[871,873,16,3],[874,876,16,6],[877,879,16,9],[880,881,16,12]];
export function manualCheck(){
 const input=sampleFacts().map(s=>({...manifest.samples.find(x=>x.id===s.id)!,items:s.rows.filter(r=>r.status==='MANUAL').map(r=>{
  const range=s.id==='FSIS01'?ranges.find(([lo,hi])=>lo<=r.line&&r.line<=hi):undefined;
  const category=range?'FRAGMENT':Object.entries(groups[s.id]??{}).find(([,ns])=>ns.includes(r.line))?.[0];
  if(!category)throw Error(s.id+':'+r.line);
  return {line:r.line,raw:r.raw,category,physicalCandidate:range?.slice(2),verified:false};
 })})).filter(s=>s.items.length);
 type Result={id:string;channel:string;physical:{pos:number[]}[];items:{line:number;locator:null|{positions:number[]};physicalCandidate?:number[]}[]};
 const docs=JSON.parse(execFileSync('python',['benchmark/m0/originalCheck.py'],{input:Buffer.from(JSON.stringify(input).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))),maxBuffer:16e6}).toString()) as Result[];
 const rows=docs.flatMap(d=>d.items);
 for(const d of docs)for(const item of d.items)if(item.physicalCandidate&&!d.physical.some(r=>r.pos.join()===item.physicalCandidate?.join()))throw Error(d.id+item.line);
 return {summary:{total:rows.length,uniqueText:rows.filter(r=>r.locator?.positions.length===1).length,ambiguous:rows.filter(r=>(r.locator?.positions.length??0)>1).length,noText:rows.filter(r=>!r.locator).length,converted:docs.filter(d=>d.channel==='CONVERSION').flatMap(d=>d.items).length,physical:docs.flatMap(d=>d.physical).length},docs};
}
if(/manualCheck\.ts$/.test(process.argv[1]||'')){const r=manualCheck();console.log(JSON.stringify(process.argv[2]==='--full'?r:r.summary));}
