import {screenSamples} from './controlSamples';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {controlTerms} from '../../src/lib/controlTerms';
const shapes:Record<string,[number,number]>={CN02:[7,4],CN03:[8,5],CN04:[13,6]};
const hints:[RegExp,string][]=[[/approved suppliers?|合格供[方应]/i,'SUPPLIER'],[/inspection upon receipt|验收/i,'RECEIVE'],[/thermal process|热处理|杀菌/i,'HEAT'],[/metal detector|金属探测/i,'METAL']];
// Statement-level annotation only; an absent step is not inferred from adjacent text.
const narrative:Record<string,[string,string,string,string]>={
 'AFDO05:164':['腌制鱼原料供应','寄生虫','经批准供应商','SUPPLIER'],
 'AFDO05:182':['未处理种子使用前','','热处理','HEAT'],
 'AFDO07:39':['标签异常处置','','丢弃标签不正确的食品',''],
 'CN01:916':['','异物杂质','过筛','SIEVE'],
 'CN01:939':['原辅料的脱包','纸屑、袋屑','内包表面检查及清洁','UNPACK'],
 'CN01:975':['脱包','袋屑','内包表面检查及清洁','UNPACK'],
 'CN01:1189':['冷却间卫生','','清洁消毒','SANITIZE']
};
// A backslash escapes a pipe only after an odd-length backslash run.
export function markdownCells(raw:string):string[]{
 const row=raw.trimEnd();
 if(!row.startsWith('|')||!row.endsWith('|')||row.length<2)return [];
 const cells:string[]=[];let field='',slashes=0;
 for(let i=1;i<row.length;i++){
  const c=row[i];
  if(c==='|'&&slashes%2===0){cells.push(field);field='';}
  else if(c==='|')field=field.slice(0,-1)+'|';
  else field+=c;
  slashes=c==='\\'?slashes+1:0;
 }
 return field.length?[]:cells;
}
export function sampleFacts(){return screenSamples().map(s=>{
 const base=`${__dirname}/../samples/${s.id}/text.`,file=base+(existsSync(base+'txt')?'txt':'md');
 const bytes=readFileSync(file),hash=createHash('sha256').update(bytes).digest('hex');
 const [width,reason]=shapes[s.id]??[6,3];let active=false,last='',stepLine=0;
 const rows=bytes.toString('utf8').split(/\r?\n/).flatMap((raw,i)=>{
  const line=i+1,hit=s.rows.find(r=>r.line===line),json=raw.match(/^R\d+ (\[.*\])\s*$/);
  const cells:string[]=json?JSON.parse(json[1]):markdownCells(raw);
  const c=cells.map(x=>String(x??'').replace(/<br\s*\/?>/gi,' ').trim());
  if(!c.length||/^R1 /.test(raw)){active=false;last='';}
  const header=c.length===width&&/^(process step|step|加工步骤|加工工序|配料\/加工步骤)$/i.test(c[0])&&/hazard|危害/i.test(c[1])&&/basis|justification|依据/i.test(c[reason]);
  if(header){active=true;last='';}
  const table=active&&!header&&c.length===width&&!/^[-: ]+$/.test(c[1])&&!!c[1];
  if(!table&&!hit)return [];
  if(table&&c[0]){last=c[0];stepLine=line;}
  const hazard=table?c[1]:'',none=/\bnone(?: identified)?[.\s]*$|(?:^|[:：\s])无[。\s]*$/i.test(hazard);
  const measure=table?c[reason+1]:'';
  const codes=Array.from(new Set([...controlTerms.filter(t=>[t.name,t.en,...t.aliases].some(x=>measure.toLowerCase().includes(x.toLowerCase()))).map(t=>t.code),...hints.filter(([re])=>re.test(measure)).map(([,code])=>code)]));
  const n=narrative[`${s.id}:${line}`];
  const status=!table||!last||s.id==='FSIS01'?'MANUAL':none?'NO_INHERIT':'DRAFT';
  return [{line,raw,hit:!!hit,step:n?.[0]??(table?last:''),stepLine:n?.[0]?(s.id==='CN01'&&line===939?936:line):table&&last?stepLine:null,hazard:n?.[1]??hazard,assessment:table?c.slice(2,reason):[],basis:table?c[reason]:'',measure:n?.[2]??measure,classification:table?c[width-1]:'',codes:status==='DRAFT'?codes:[],clues:n?.[3]?[n[3]]:hit?.codes??[],status,verified:false}];
 });
 if(rows.filter(r=>r.hit).length!==s.rows.length)throw Error(s.id);
 return {id:s.id,file,hash,rows};
});}
