import type {Projection} from '@/modules/professional/facts/index';
import type {Fact,Edge} from '@/domain/import/r3Contracts';
export type Mark='accept'|'decline'|'defer';
export type Marks=Readonly<Record<string,Mark>>;
// Ephemeral overlay only. Never promote a declined observation to a negative fact.
export function previewReview(r:Projection,marks:Marks){
 const decisions=Object.entries(marks).map(([id,choice])=>({id,choice,scope:r.scope,revision:r.revision}));
 const facts:Fact[]=r.facts.map(f=>{
  if(f.state!=='inferred'||f.polarity!=='positive'||marks[f.id]!=='accept')return f;
  return {...f,state:'confirmed',sources:[...f.sources,{kind:'enterprise',locator:'preview:'+f.id,revision:r.revision}]};
 });
 const edges:Edge[]=r.edges.map(e=>{
  if(e.confirmed||marks[e.id]!=='accept')return e;
  const id='preview:'+e.id;
  facts.push({id,subject:e.from,predicate:e.kind==='contact'?'临时核对接触点':'临时核对投入点',value:e.to,state:'confirmed',polarity:'positive',sources:[{kind:'enterprise',locator:id,revision:r.revision}]});
  return {...e,confirmed:true,basis:[...e.basis,id]};
 });
 return {facts,edges,decisions};
}
