import type {Fact, Edge, Snapshot} from '../../../../benchmark/r3/contracts';
import {z} from 'zod';
import {parsePart,walkParts,type Part} from './composition';

type Named={id:string;name:string;productId?:string};
type Material=Named & {functionalRole?:string|null;supplierVendorId?:string|null;countryOfOrigin?:string|null;isAllergen?:boolean;allergenType?:string|null};
export type Input=Named & {
 planId?:string; qualityContext?:unknown; ingredients:readonly Material[]; processSteps:readonly Named[];
 foodCategory?:string|null;foodSubcategory?:string|null;productDescription?:string|null;
 intendedUse?:string|null;intendedConsumer?:string|null;packagingType?:string|null;shelfLifeAndStorage?:string|null;
};
const routeInput=z.object({routes:z.array(z.object({step:z.string(),inputs:z.array(z.string())}))});
const fields={name:'产品',foodCategory:'大类',foodSubcategory:'子类',productDescription:'产品描述',intendedConsumer:'消费人群',packagingType:'包装原文',intendedUse:'用途原文',shelfLifeAndStorage:'保质期与储存'} as const;
const profiles:Record<string,RegExp>={物种:/罗非鱼|鲭鱼|鲈鱼|鳕鱼|鸡|猪|牛肉|苹果|花生|小麦/g,来源:/养殖|野生|捕捞|种植/g,形态:/鱼片|鱼排|鱼柳|鱼块|肉片|粉末|饮料|果汁/g,状态:/生鲜|生制|熟制|发酵|干制/g};
const pack:Record<string,RegExp>={真空:/真空/,托盘:/托盘/,散装:/散装/,气调:/气调|充气/,罐装:/罐装/,瓶装:/瓶装/,袋装:/袋装/,卷膜:/卷膜/,PET盒:/PET\s*(?:透明)?盒/i,注塑盒:/注塑盒/,铁罐:/铁罐|马口铁罐/,复合膜:/复合膜/,纸箱:/瓦楞纸箱/};
const uses:Record<string,RegExp>={非即食:/非即食|烹饪后|煮熟后|加热后|熟制后|需加热/,即食:/(?<!非)即食|开袋即食|直接食用/,生食:/生食|生吃/};
const split=(s:string)=>s.split(/[,，、；;。\n或/]/).map(x=>x.trim()).filter(Boolean);
function polarity(s:string):Fact['polarity']{
 if(/是否|可能|待|拟|不确定|未确定|尚未明确|可选|若|如需|[？?]|二选一|不排除/.test(s))return 'uncertain';
 if(/不加|未加|不投|未投|不涉及|不进行|不使用|不用于|不直接|严禁|取消|未采用|非真空|不抽真空/.test(s))return 'negative';
 return /不采用|不使用|不含|不得|禁止|无需|无须|未用|不添加|未添加|不用|不进行|不挂|取消|不适用|不做|不宜|^未|^无|^非(?!即食)|^不/.test(s)?'negative':'positive';
}
const families:[RegExp,string,string][]=[
 [/磷酸盐|三聚磷酸钠|焦磷酸钠|六偏磷酸钠/,'磷酸盐类','食品添加剂'],[/山梨酸钾|苯甲酸钠/,'防腐剂','食品添加剂'],
 [/包装袋|内衬|托盘|包装膜/,'包装材料','接触材料'],[/清洁剂|润滑剂|消毒剂/,'生产化学品','辅助物资'],
 [/挂冰衣用水|清洗水|加工用冰/,'水或冰','加工投入物'],[/返工|回用料/,'返工物料','返工物料'],[/加工助剂/,'加工助剂','加工投入物'],
 [/罗非鱼|鲭鱼|鲈鱼|鳕鱼|鱼肉/,'鱼类','原料'],[/鸡肉|牛肉|猪肉/,'畜禽肉','原料'],[/面粉|小麦粉/,'小麦粉','原料'],[/食盐|白砂糖|调味料/,'调味原料','辅料'],[/^水$|饮用水|配料水/,'水','配方用水']
];
function classify(m:Material,part:Part){
 const match=!part.unclear&&!/^(非|无|不|未)|味(?:粉|剂|料)$/.test(part.name)?families.find(([pattern])=>pattern.test(part.name)):undefined;
 return {id:m.id,name:m.name,registered:true,identity:part.identity??match?.[1]??part.name,role:m.functionalRole?.trim()||part.role||match?.[2]||'待辨识'};
}
const contacts:[RegExp,string,string][]=[[/挂冰衣|镀冰|包冰/,'挂冰衣用水或冰','加工投入物'],[/清洗|漂洗|喷淋/,'清洗用水','加工投入物'],[/包装|封口|灌装/,'食品接触包装材料','接触材料']];

// Project only one authorized product. No persistence or hazard decisions in this layer.
export function project(p:Input,scope:Snapshot['scope'],revision:string){
 if(!revision||Object.values(scope).some(x=>!x)||scope.product!==p.id||(p.planId!==undefined&&p.planId!==scope.plan))throw Error('计划范围不符');
 const nodes=[p,...p.ingredients,...p.processSteps];
 if(nodes.some(n=>!n.id||n.id.startsWith('aux:')||(n.productId!==undefined&&n.productId!==p.id))||new Set(nodes.map(n=>n.id)).size!==nodes.length)throw Error('产品引用不符');
 const entities:Record<string,string>=Object.fromEntries(nodes.map(n=>[n.id,n.name]));
 const facts:Fact[]=[],edges:Edge[]=[],questions=new Set<string>();
 const key=(...ids:string[])=>JSON.stringify(ids);
 function put(subject:string,predicate:string,value:Fact['value'],locator:string,state:Fact['state']='explicit',sign:Fact['polarity']='positive',alternativeGroup?:string){
  const id=key(subject,predicate,locator,String(value),sign);
  if(!facts.some(f=>f.id===id))facts.push({id,subject,predicate,value,state,polarity:sign,alternativeGroup,sources:[{kind:state==='inferred'?'inference':'field',locator,revision}]});
  return id;
 }
 for(const k of Object.keys(fields) as (keyof typeof fields)[]){
  const v=p[k]?.trim();put(p.id,fields[k],v||null,k,v?'explicit':'unknown',v?'positive':'uncertain');
 }
 for(const k of ['name','productDescription'] as const)for(const clause of split(p[k]??'')){
  for(const [label,pattern] of Object.entries(profiles))for(const word of clause.match(pattern)??[]){
   const sign=polarity(clause);put(p.id,label,word,k,sign==='uncertain'?'unknown':'inferred',sign);
  }
 }
 for(const c of split(p.shelfLifeAndStorage??''))for(const word of c.match(/冷冻|冷藏|常温|\d+(?:\.\d+)?\s*(?:年|个月|月|天|日)/g)??[])
  put(p.id,/^\d/.test(word)?'期限':'储存',word,'shelfLifeAndStorage','inferred',polarity(c));
 put(p.id,'市场',null,'market','unknown','uncertain');
 function alternatives(k:'packagingType'|'intendedUse',label:string,dict:Record<string,RegExp>){
  const found=new Set<string>(),excluded=new Set<string>();
  for(const clause of split(p[k]??'')){
   const sign=polarity(clause);let matched=false;
   for(const [name,re] of Object.entries(dict))if(re.test(clause)){
    matched=true;put(p.id,label,name,k,sign==='uncertain'?'unknown':'inferred',sign,k);
    if(sign==='positive')found.add(name);else if(sign==='negative')excluded.add(name);
   }
   if(!matched||sign==='uncertain')questions.add(`请核实${label}：“${clause}”的适用范围。`);
  }
  for(const name of excluded)if(found.delete(name)){
   put(p.id,label+'矛盾',name,k,'conflict','uncertain');questions.add(`${name}有相反描述，分别适用于哪些规格？`);
  }
  if(!found.size)questions.add(`请确认实际${label}。`);
  return [...found];
 }
 const packaging=alternatives('packagingType','包装',pack),useList=alternatives('intendedUse','用途',uses);
 if(packaging.length>1||useList.length>1)questions.add('各包装、用途与产品规格如何对应？不要默认所有组合均适用。');
 if(!p.shelfLifeAndStorage?.trim())questions.add('不同规格的储存条件及期限是什么？');
 if(!p.ingredients.length)questions.add('请核实配方中实际使用的原辅料。');
 const composition=p.ingredients.map(m=>({id:m.id,part:parsePart(m.name)}));
 const materials=p.ingredients.map((m,i)=>classify(m,composition[i].part));
 const allergens:{material:string;group:string;origin:'直接配料'|'子成分';source:string;conflict:boolean}[]=[];
 if(p.shelfLifeAndStorage?.trim()&&!facts.some(f=>f.predicate==='期限'&&f.polarity==='positive'))questions.add('请核实各规格实际保质期。');
 const routes=p.qualityContext==null?[]:routeInput.parse(p.qualityContext).routes;
 const stepIds=new Set(p.processSteps.map(s=>s.id)),materialIds=new Set(materials.map(m=>m.id));
 if(new Set(routes.map(r=>r.step)).size!==routes.length||routes.some(r=>!stepIds.has(r.step)||new Set(r.inputs).size!==r.inputs.length||r.inputs.some(id=>!materialIds.has(id))))throw Error('路线引用无效');
 const stepFacts=new Map(p.processSteps.map(s=>[s.id,put(s.id,'工序',s.name,`processSteps.${s.id}.name`)]));
 function link(from:string,to:string,basis:string[],confirmed:boolean,kind:Edge['kind']='input'){
  edges.push({id:key(kind,from,to),from,to,basis:[...basis,stepFacts.get(to)!],confirmed,kind});
 }
 for(const [i,m] of materials.entries()){
  const raw=p.ingredients[i],path=`ingredients.${m.id}.`;
  const name=put(m.id,'登记物料',m.name,path+'name');
  put(m.id,'身份',m.identity,path+'name','inferred');
  put(m.id,'角色',m.role,path+(raw.functionalRole?'functionalRole':'name'),raw.functionalRole?'explicit':'inferred');
  for(const k of ['supplierVendorId','countryOfOrigin','isAllergen','allergenType'] as const)if(raw[k]!=null)put(m.id,k,raw[k],path+k);
  const part=composition[i].part;
  if(part.unclear)questions.add(`${m.name}：请核实括注、成分边界及未识别内容。`);
  walkParts(part,(node,suffix)=>{
   const locator=path+'name'+suffix;
   if(suffix){
    put(m.id,'子成分',node.raw,locator,'inferred');
    if(node.role==='食品添加剂')questions.add(`${m.name}中的${node.name}是否仅随复合配料带入？请另核实是否直接称量。`);
   }
   if(node.check)questions.add(`${node.name}：${node.check}。`);
   if(!node.allergen)return;
   const conflict=raw.isAllergen===false;
   const source=put(m.id,'致敏来源候选',node.allergen,locator,conflict?'conflict':'inferred',conflict?'uncertain':'positive');
   allergens.push({material:m.id,group:node.allergen,origin:suffix?'子成分':'直接配料',source,conflict});
   if(conflict)questions.add(`${m.name}：名称提示${node.allergen}，请核实未勾选致敏原是否为默认值。`);
  });
  if(raw.isAllergen||raw.allergenType?.trim())questions.add(`${m.name}：请核对登记致敏信息与供应商声明及标签。`);
  const known=routes.filter(r=>r.inputs.includes(m.id));
  if(known.length){
   for(const r of known)link(m.id,r.step,[name,put(m.id,'已登记投入点',r.step,`qualityContext.routes.${r.step}.inputs`)],true);
   continue;
  }
  const recipe=/添加剂|辅料|配方用水/.test(m.role);
  const species=m.name.match(/罗非鱼|鲭鱼|鲈鱼|鳕鱼|鸡|牛|猪|小麦/)?.[0];
  const candidates=routes.length?[]:p.processSteps.filter(s=>{
   if(polarity(s.name)!=='positive'||/不加|未加|不投|未投|不含|不涉及|仅用/.test(s.name))return false;
   if(recipe)return /滚揉|腌制|调配|混合|投料|配制/.test(s.name)&&!/(?:包装|清洁剂|消毒剂|清洗液)/.test(s.name);
   return /^(主)?原料$/.test(m.role)&&/接收|收货|验收/.test(s.name)&&
    (s.name.includes(m.name)||!!species&&s.name.includes(species)||/^(原料|原辅料)?(接收|收货|验收)$/.test(s.name));
  });
  if(candidates.length===1){
   const s=candidates[0];link(m.id,s.id,[name],false);questions.add(`${m.name}是否在“${s.name}”使用？`);
  }else questions.add(`${m.name}的实际用途和投入或接触位置是什么？`);
 }
 for(const s of p.processSteps)for(const [re,name,role] of contacts){
  if(!split(s.name).some(c=>polarity(c)==='positive'&&re.test(c)))continue;
  const id='aux:'+key(s.id,name);entities[id]=name;
  materials.push({id,name,role,identity:name,registered:false});
  link(id,s.id,[put(id,'接触物候选',name,`processSteps.${s.id}.name`,'inferred','uncertain')],false,'contact');
  questions.add(`“${s.name}”是否直接接触${name}？如有，请核对来源及用途。`);
 }
 const snapshot:Snapshot={scope:{...scope},revision,entities,facts,edges};
 return {...snapshot,materials,composition,allergens,packaging,uses:useList,questions:[...questions]};
}
export type Projection=ReturnType<typeof project>;
