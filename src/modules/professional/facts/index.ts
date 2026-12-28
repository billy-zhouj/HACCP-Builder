import type {Fact, Edge, Snapshot} from '@/domain/import/r3Contracts';
import {z} from 'zod';
import {parsePart,walkParts,type Part} from '@/modules/professional/facts/composition';

type Named={id:string;name:string;productId?:string};
import {identify,targets,audience,packageRoles,type MaterialEvidence} from '@/modules/professional/facts/ontology';
type Material=Named & {evidence?:MaterialEvidence;functionalRole?:string|null;supplierVendorId?:string|null;countryOfOrigin?:string|null;isAllergen?:boolean;allergenType?:string|null};
export type Input=Named & {
 indicators?:string;analysisConsumer?:string;serving?:string;packageDetails?:string;
 planId?:string; qualityContext?:unknown; ingredients:readonly Material[]; processSteps:readonly Named[];
 foodCategory?:string|null;foodSubcategory?:string|null;productDescription?:string|null;
 intendedUse?:string|null;intendedConsumer?:string|null;packagingType?:string|null;shelfLifeAndStorage?:string|null;
};
const routeInput=z.object({routes:z.array(z.object({step:z.string(),inputs:z.array(z.string())}))});
const fields={name:'产品',foodCategory:'大类',foodSubcategory:'子类',productDescription:'产品描述',intendedConsumer:'消费人群',packagingType:'包装原文',intendedUse:'用途原文',shelfLifeAndStorage:'保质期与储存'} as const;
const profiles:Record<string,RegExp>={物种:/罗非鱼|鲭鱼|鲈鱼|鳕鱼|鸡|猪|牛肉|苹果|花生|小麦/g,来源:/养殖|野生|捕捞|种植/g,形态:/鱼片|鱼排|鱼柳|鱼块|肉片|粉末|饮料|果汁/g,状态:/生鲜|生制|熟制|发酵|干制/g};
const pack:Record<string,RegExp>={真空:/真空/,托盘:/托盘/,散装:/散装/,气调:/气调|充气/,罐装:/罐装/,瓶装:/瓶装/,袋装:/袋装/,卷膜:/卷膜/,PET盒:/PET\s*(?:透明)?盒/i,注塑盒:/注塑盒/,铁罐:/铁罐|马口铁罐/,复合膜:/复合膜/,纸箱:/纸箱/,纸盒:/纸盒/,礼盒:/礼盒/,塑料瓶:/塑料瓶/,玻璃瓶:/玻璃瓶/,瓶盖:/瓶盖/,铝碗:/铝碗/,铝盖:/铝盖/,勺子:/勺子/};
const uses:Record<string,RegExp>={非即食:/非即食|烹饪后|煮熟后|加热后|熟制后|需加热/,即食:/(?<!非)即食|开袋即食|直接食用/,生食:/生食|生吃/};
const split=(s:string)=>s.split(/[,，、；;。\n或/]/).map(x=>x.trim()).filter(Boolean);
function polarity(s:string):Fact['polarity']{
 if(/示例|举例|例如|样例|如采用|如使用|请说明|\bexample\b/i.test(s))return 'uncertain';
 if(/是否|可能|待|拟|不确定|未确定|尚未明确|可选|若|如需|[？?]|二选一|不排除/.test(s))return 'uncertain';
 if(/未使用|不加|未加|不投|未投|不涉及|不进行|不使用|不用于|不直接|严禁|取消|未采用|非真空|不抽真空/.test(s))return 'negative';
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
 const path=m.evidence?.category?identify('',undefined,m.evidence).path:[];
 const fallback=path.length?path[2]:undefined;
 return {id:m.id,name:m.name,registered:true,identity:part.identity??match?.[1]??fallback??part.name,role:m.functionalRole?.trim()||part.role||match?.[2]||'待辨识'};
}
const contacts:[RegExp,string,string][]=[[/挂冰衣|镀冰|包冰/,'挂冰衣用水或冰','加工投入物'],[/清洗|漂洗|喷淋/,'清洗用水','加工投入物'],[/包装|封口|灌装|装瓶/,'食品接触包装材料','接触材料']];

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
 function alternatives(k:'packagingType'|'intendedUse'|'packageDetails',label:string,dict:Record<string,RegExp>){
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
  if(!split(s.name).some(c=>polarity(c)==='positive'&&re.test(c)&&!(role==='接触材料'&&/外包装|包(?:装)?材.*(?:验收|储存|存放|消毒)|包装消毒/.test(c))))continue;
  const id='aux:'+key(s.id,name);entities[id]=name;
  materials.push({id,name,role,identity:name,registered:false});
  link(id,s.id,[put(id,'接触物候选',name,`processSteps.${s.id}.name`,'inferred','uncertain')],false,'contact');
  questions.add(`“${s.name}”是否直接接触${name}？如有，请核对来源及用途。`);
 }
 // Enrich without changing recipe or promoting a proposed function to a registered input.
 const constituents:{material:string;component:string;locator:string;indirect:boolean}[]=[];
 const profilesByMaterial=composition.map(({id,part},i)=>{
  const evidence=p.ingredients[i].evidence,base=`ingredients.${id}.`,profile=identify(part.unclear?'':part.name,materials[i].identity,evidence);
  const add=(component:string,locator:string,indirect:boolean,explicit=false)=>{
   constituents.push({material:id,component,locator,indirect});
   put(id,explicit?'登记成分':'成分来源候选',component,locator,explicit?'explicit':'inferred');
  };
  if(profile.conflict){put(id,'来源分类矛盾',profile.path.join('/'),base+'evidence.category','conflict','uncertain');questions.add(`${part.name}：登记分类与名称不一致，请核实来源。`);}
  if(profile.path.length)put(id,'分类路径',profile.path.join('/'),base+(evidence?.category?'evidence.category':'name'),'inferred');
  for(const state of profile.states)put(id,'状态或来源',state,base+'name','inferred');
  if(profile.species)put(id,'物种或原料来源',profile.species,base+(evidence?.species?'evidence.species':'name'),evidence?.species?'explicit':'inferred');
  for(const field of ['state','specification'] as const)if(evidence?.[field])put(id,field==='state'?'登记状态':'登记规格',evidence[field]!,base+'evidence.'+field);
  for(const use of evidence?.uses??[])put(id,'登记用途',use,base+'evidence.uses');
  for(const use of profile.functions)put(id,'功能候选',use,base+'name','inferred');
  for(const c of evidence?.constituents??[])add(c,base+'evidence.constituents',false,true);
  if(!profile.conflict&&!part.unclear)walkParts(part,(node,suffix)=>{
   if(!node.unclear)for(const c of identify(node.name).components)add(c,base+'name'+suffix,!!suffix);
  });
  if(materials[i].role==='待辨识')questions.add(`${part.name}：请提供来源类别、原始物种、处理状态、规格及实际功能。`);
  if(profile.path[1]==='水产'&&!profile.species)questions.add(`${part.name}：请核实具体鱼种、来源、加工状态及供应商致敏信息。`);
  if(profile.category==='gelatin'||profile.category==='phospholipid'||profile.category==='oil'&&profile.allergen)questions.add(`${part.name}：请核实原始来源、精制程度及供应商致敏声明。`);
  if(profile.category==='algae'&&!evidence?.uses?.length)questions.add(`${part.name}：请核实藻种、组成和实际用途，不凭凝胶形态判定添加剂身份。`);
  if(profile.functions.includes('液体配料')&&!part.children.length&&!evidence?.specification)questions.add(`${part.name}：请核实是否为复合配料并提供规格或配料表。`);
  if(profile.category==='water'&&!evidence?.uses?.length)questions.add(`${part.name}：请分别核实配方、清洗及浸泡等实际用途与使用点。`);
  return {id,...profile};
 });
 const people=audience(p.intendedConsumer??'');
 for(const [key,list] of Object.entries(people))for(const text of list)put(p.id,key==='exclude'?'限制人群':key==='include'?'适宜人群':'人群待核实',text,'intendedConsumer',key==='uncertain'?'unknown':'inferred',key==='uncertain'?'uncertain':'positive');
 for(const k of ['analysisConsumer','indicators','serving','packageDetails'] as const)if(p[k])put(p.id,({analysisConsumer:'分析对象',indicators:'产品指标',serving:'食用量',packageDetails:'包装组件原文'})[k],p[k]!,k);
 const issues:{code:string;text:string;fields:string[]}[]=[];
 function flag(code:string,text:string,...fields:string[]){issues.push({code,text,fields});questions.add(text);put(p.id,'一致性待核实',text,fields.join('+'),'unknown','uncertain');}
 if((people.exclude.length||people.include.some(t=>/成人|以上|以下|儿童|需要补充|偏高|低下/.test(t)))&&/^(一般消费者|普通人群)$/.test(p.analysisConsumer?.trim()??''))flag('audience','分析采用一般人群，请核实与产品适用及限制人群是否一致。','intendedConsumer','analysisConsumer');
 if(people.exclude.length)questions.add('请核对标签版本、不适宜人群提示及误用风险。');
 const nutrition=/保健食品|营养补充|软胶囊|补充剂/.test(p.name+(p.productDescription??''))||!!p.indicators;
 if(nutrition){
  const expected=targets([p.name,...people.include.filter(x=>x.includes('补充'))].join('；')),indicators=targets(p.indicators??'');
  for(const c of new Set([...expected,...indicators])){
   if(!constituents.some(x=>x.component===c))flag('source',`${c}：配方中未识别明确来源，请核实复合带入、规格或文件遗漏。`,'name','intendedConsumer','ingredients','indicators');
   if(p.indicators?.trim()&&expected.includes(c)&&!indicators.includes(c))flag('indicator',`${c}：所给指标中未见对应项目，请核实指标范围。`,'name','intendedConsumer','indicators');
  }
  if(!p.serving?.trim())questions.add('请核实单份规格、每日食用量、成分含量及换算依据，不以投入量代替摄入量。');
 }
 const details=p.packageDetails?alternatives('packageDetails','组件',pack):[];
 const negated=new Set(facts.filter(f=>['组件','包装'].includes(f.predicate)&&f.polarity!=='positive').map(f=>f.value));
 const components=[...new Set([...packaging,...details])].filter(t=>!negated.has(t)).flatMap(type=>packageRoles[type]?[{type,role:packageRoles[type]}]:[]);
 const containers=components.filter(c=>c.role==='容器'),closures=components.filter(c=>c.role==='封闭组件');
 const pair=containers.length===1&&closures.length===1&&((containers[0].type==='铝碗'&&closures[0].type==='铝盖')||(containers[0].type.endsWith('瓶')&&closures[0].type==='瓶盖'))?{container:containers[0].type,closure:closures[0].type,confirmed:false}:null;
 if(pair)questions.add(`请确认${pair.container}与${pair.closure}是否配套、对应规格及密封依据。`);
 const snapshot:Snapshot={scope:{...scope},revision,entities,facts,edges};
 return {...snapshot,profilesByMaterial,people,issues,components,pair,constituents,materials,composition,allergens,packaging,uses:useList,questions:[...questions]};
}
export type Projection=ReturnType<typeof project>;
