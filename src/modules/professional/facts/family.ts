import {project,type Input} from '@/modules/professional/facts/index';
import type {Snapshot} from '@/domain/import/r3Contracts';

type Common=Partial<Pick<Input,'packagingType'|'intendedUse'|'shelfLifeAndStorage'>>;
// Caller supplies an authorized product set. Shared defaults remain proposals, never ingredient or route facts.
export function projectFamily(products:readonly Input[],scope:Omit<Snapshot['scope'],'product'>,revision:string,common:Common={}){
 if(new Set(products.map(p=>p.id)).size!==products.length)throw Error('重复产品');
 const queue=new Map<string,string[]>();
 const rows=products.map(p=>{
  const r=project(p,{...scope,product:p.id},revision);
  const proposed:Common={};
  for(const key of ['packagingType','intendedUse','shelfLifeAndStorage'] as const){
   const v=common[key]?.trim();
   if(v&&!p[key]?.trim())proposed[key]=v;
  }
  const questions=new Set(r.questions);
  for(const [key,value] of Object.entries(proposed))questions.add(`请核实产品族建议${({packagingType:'包装',intendedUse:'用途',shelfLifeAndStorage:'储存与期限'} as Record<string,string>)[key]}：${value}`);
  for(const q of questions){
   const text=q.includes('各包装、用途')?`${q}（${r.packaging.join('、')}；${r.uses.join('、')}）`:q;
   const ids=queue.get(text)??[];ids.push(p.id);queue.set(text,ids);
  }
  return {id:p.id,name:p.name,proposed,missingRecipe:!p.ingredients.length,packaging:r.packaging,allergens:r.allergens,declared:p.ingredients.filter(m=>m.isAllergen||m.allergenType?.trim()).map(m=>({name:m.name,type:m.allergenType||'类别待核实'})),questions:questions.size};
 });
 return {scope,revision,rows,groups:[...new Set(rows.flatMap(r=>r.allergens.map(a=>a.group)))],queue:Array.from(queue,([text,ids])=>({text,ids}))};
}
