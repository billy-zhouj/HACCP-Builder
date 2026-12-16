// Synthetic reference oracles: no document ingestion, final findings or release decisions.
export function bands(reachable:number[],intervals:[number,number][]) {
  const conflicts=[...new Set(reachable)].filter(n=>intervals.filter(([lo,hi])=>lo<=n&&n<=hi).length!==1);
  return {conflicts,rule:conflicts.length?'RS-01':null};
}
export function route(complete:boolean,adapter:boolean){
  return !complete?'DM-01':adapter?'REPLAY':'MANUAL';
}
export function methodTerminates(graph:Record<string,string[]>,start:string){
  const reachable=new Set([start]);
  for(const node of reachable){
    if(!Object.prototype.hasOwnProperty.call(graph,node))return false;
    for(const next of graph[node])reachable.add(next);
  }
  const ends=new Set([...reachable].filter(k=>!graph[k].length));
  let size=-1;
  while(ends.size!==size){size=ends.size;for(const k of reachable)if(graph[k].some(n=>ends.has(n)))ends.add(k);}
  return ends.size===reachable.size;
}
export function formCoverage(required:string[],forms:{binding:string,fields:string[]}[],binding:string,complete:boolean){
  if(!binding.trim()||!required.length)throw Error('missing scope');
  const available=new Set(forms.filter(f=>f.binding===binding).flatMap(f=>f.fields));
  const missing=required.filter(k=>!available.has(k));
  return {missing,state:!missing.length?'PASS':complete?'FAIL':'UNKNOWN',execution:null};
}
export function readRole(actual:'calibration'|'setpoint'|'product',original:string){
  return {original,accepted:actual==='product',rule:actual==='product'?null:'RF-02'};
}
export function checkRequirement(kind:'staged'|'label',start:string,description:string,complete:boolean){
  const present=kind==='staged'?start.trim():description.trim();
  return present?'PRESENT':complete?'FAIL':'UNKNOWN';
}
export function compareObjects(target:string,observation:string,linkConfirmed:boolean){
  if(!target.trim()||!observation.trim())return 'UNKNOWN';
  return target===observation?'DIRECT':linkConfirmed?'REVIEW_LINK':'UNKNOWN';
}
export function discrepancy(field:'symbol'|'title'|'reference',conflict:boolean){
  if(!conflict)return null;
  return {rule:{symbol:'IM-04',title:'IM-05',reference:'XC-03'}[field],autoAdopt:false,enterpriseFailure:false};
}
export function significance(original:boolean,computed:boolean,validException:boolean){
  return {original,rule:original!==computed&&!validException?'RS-02':null};
}
export function evidence(indirectSupported:boolean,scope:'inside'|'outside'|'unknown'){
  return {use:scope==='outside'?'EV-02':null,claim:indirectSupported&&scope==='inside'?'SUPPORTED':'UNKNOWN'};
}
export function missingOwners(rows:{activity:string,owner:string}[]){return rows.filter(r=>!r.owner.trim()).map(r=>r.activity);}
