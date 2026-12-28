// Open-world source families: a material can supply a constituent without proving its dose or legal function.
const categories={
 algae:['藻类来源','食用藻类及其制品','藻类物料'],
 fish:['动物源','水产','鱼类'],fishOil:['动物源','水产','鱼油'],fishPart:['动物源','水产','鱼类制品'],
 poultry:['动物源','畜禽','畜禽肉'],egg:['动物源','畜禽','蛋类'],milk:['动物源','乳','乳制品'],
 gelatin:['动物源','蛋白制品','明胶'],wax:['动物源','蜂产品','蜂蜡'],
 cereal:['植物源','谷物及类似籽实','粮谷类'],fruit:['植物源','水果','果实制品'],nut:['植物源','坚果','坚果'],
 fungus:['真菌源','食用菌','食用菌原料'],oil:['植物源','油脂','植物油脂'],extract:['植物源','提取物','植物提取物'],
 bean:['植物源','豆类','大豆制品'],plant:['植物源','植物加工品','植物粉料'],
 water:['水及冰','水','用水'],vitamin:['来源待核实','营养成分','维生素'],salt:['来源待核实','矿物质来源','矿物质盐'],
 phospholipid:['来源待核实','脂类','磷脂'],polyol:['来源待核实','多元醇','甘油'],pigment:['来源待核实','色素','着色物质'],
 sugar:['来源待核实','甜味配料','糖类'],starch:['植物源','淀粉','淀粉'],seasoning:['来源待核实','调味','食盐'],
 compound:['来源待核实','复合物料','复合食品配料'],phosphate:['来源待核实','磷酸盐','磷酸盐类']
} as const;
type Category=keyof typeof categories;
export type MaterialEvidence={category?:Category;species?:string;state?:string;specification?:string;uses?:readonly string[];constituents?:readonly string[]};
type Entry=[RegExp,Category,string?,string?,string?,string?];
// Pattern, class, role, possible functions, potential allergen source, potential constituents.
// Compositional fallback: a form alone never establishes a source or additive status.
const roots:[RegExp,Category][]=[
 [/^(谷物|杂粮|藜麦|燕麦|小米|大米|糙米|荞麦|高粱|玉米|黑米|薏米|青稞|大麦|稻米)$/,'cereal'],
 [/^(水果|果实|桂圆|龙眼|红枣|枸杞|苹果|梨|葡萄|荔枝|芒果|蓝莓|草莓|榴莲|菠萝|菠萝蜜|香蕉|黄桃|树莓|猕猴桃|柑橘|火龙果)$/,'fruit'],
 [/^(食用菌|食用菇|银耳|白木耳|黑木耳|香菇|平菇|猴头菇|杏鲍菇|金针菇|双孢菇|竹荪)$/,'fungus'],
 [/^(食用藻|海藻|海带|紫菜|裙带菜|螺旋藻|小球藻)$/,'algae']
];
const forms:[RegExp,string][]=[
 [/饮料$|饮$|原浆$|浆$|汁$/,'液体配料'],[/凝胶$|果冻$|泥$|膏$/,'质构配料'],
 [/颗粒$|粉末$|粉$|粒$|片$|块$|干$/,'固体配料']
];
function decompose(name:string,states:string[]):Entry|undefined{
 const form=forms.find(([re])=>re.test(name));
 const suffix=form?.[0].exec(name)?.[0];
 const stem=suffix?name.slice(0,-suffix.length):name;
 const source=roots.find(([re])=>re.test(stem));
 if(!source)return;
 if(suffix)states.push(suffix);
 return [source[0],source[1],'原料',form?.[1]??'食品配料'];
}
const entries:Entry[]=[
 [/^(?:深海|海洋)?(?:鱼|鳕鱼|沙丁鱼|金枪鱼|三文鱼)油$/,'fishOil','原料','油脂、成分来源','鱼','DHA、EPA'],
 [/^(?:鱼胶|花胶|鱼鳔|鱼肚|鱼皮|鱼骨粉)$/,'fishPart','原料','食品配料','鱼'],
 [/^(?:鲑鱼|三文鱼|金枪鱼|草鱼|鳙鱼|鲤鱼|鲫鱼|罗非鱼|鲭鱼|鲈鱼|鳕鱼|鱼)(?:肉|片|糜)?$/,'fish','原料','食品配料','鱼'],
 [/^(?:桂圆|龙眼|红枣|枸杞|苹果|梨|葡萄|荔枝|芒果|蓝莓|草莓)肉$/,'fruit'],
 [/^(?:水|纯净水|纯化水|饮用水|配方用水|配料水|矿泉水)$/,'water','配方用水','配方、清洗、浸泡'],
 [/^(?:食用)?(?:鱼|猪|牛)?明胶$/,'gelatin','辅料','成膜、胶凝'],[/^(甘油|丙三醇)$/,'polyol','辅料','增塑、保湿'],
 [/^(蜂蜡|黄蜂蜡|白蜂蜡)$/,'wax','辅料','助悬、稳定'],[/^(?:大豆|蛋黄)?(?:卵磷脂|磷脂)$/,'phospholipid','原料','成分来源、乳化',undefined,'磷脂酰胆碱'],
 [/^(?:大豆|黄豆|花生|芝麻|亚麻籽|米糠|茶籽|山茶籽|棕榈|椰子|葵花籽|菜籽|玉米|橄榄)油$/,'oil','原料','油脂、载体'],
 [/^(?:大豆|黄豆|绿茶|人参|葡萄籽|迷迭香|枸杞|植物)提取物$/,'extract','原料','成分来源'],
 [/^(?:天然)?(?:维生素|维他命|VIT|V)(?:A|B(?:1|2|6|12)|C|D[23]?|E|K[12]?)$/i,'vitamin','营养成分原料','营养成分来源'],
 [/^(?:碳酸|乳酸|柠檬酸|葡萄糖酸|硫酸|磷酸氢)(?:钙|锌|亚铁|铁|镁)$/,'salt','矿物质原料','矿物质来源'],
 [/^(?:二氧化钛|可可壳色素|焦糖色|胭脂红)$/,'pigment','着色物料','着色、遮光']
];
const inherited:Record<string,Category>={'乳脂制品':'milk','乳制品':'milk','蛋类':'egg','糖及甜味配料':'sugar','坚果':'nut','小麦粉类':'cereal','大豆制品':'bean','复合食品配料':'compound','植物源粉料':'plant','淀粉':'starch','盐类':'seasoning','畜禽肉':'poultry','磷酸盐类':'phosphate'};
const vitamin=(s:string)=>s.toUpperCase().replace(/^(?:天然)?(?:维生素|维他命|VIT|V)/,'维生素').replace(/D[23]$/,'D');
export function identify(text:string,identity?:string,h:MaterialEvidence={}){
 const states:string[]=[];let name=text.trim().replace(/\s+/g,'');
 const blocked=/不含|可能|未添加|待定|共线|疑似|不使用|[?？]|^非/.test(name);
 if(!blocked)for(;;){const prefix=name.match(/^(冷冻|速冻|生鲜|干制|熟制|干燥|冻干|精炼|精制|浓缩|养殖|捕捞|野生)/)?.[0];if(!prefix)break;states.push(prefix);name=name.slice(prefix.length);}
 const hit=blocked?undefined:entries.find(([re])=>re.test(name))??decompose(name,states);
 const inferred=hit?.[1]??(identity&&Object.hasOwn(inherited,identity)?inherited[identity]:undefined);
 const conflict=!!(inferred&&h.category&&inferred!==h.category);
 const category=h.category??inferred;
 const path=category&&Object.hasOwn(categories,category)?categories[category]:[];
 const functions=hit?.[3]?.split('、')??[],components=hit?.[5]?.split('、')??[];
 let allergen=hit?.[4];
 if(hit){
  if(/^(大豆|黄豆)/.test(name))allergen='大豆';else if(/^花生/.test(name))allergen='花生';else if(/^蛋黄/.test(name))allergen='蛋';else if(/^鱼明胶/.test(name))allergen='鱼';
  if(hit[1]==='vitamin'){components.push(vitamin(name));if(['维生素E','维生素C'].includes(components[0]))functions.push('抗氧化');}
  if(hit[1]==='salt')components.push(name.slice(-1));
  if(/^(大豆|黄豆)提取物$/.test(name))components.push('大豆异黄酮');
 }
 const species=h.species?.trim()||(!blocked&&name.match(/^(罗非鱼|鳕鱼|三文鱼|草鱼|鲭鱼|鲈鱼|沙丁鱼|金枪鱼|大豆|黄豆|花生|小麦)/)?.[0])||undefined;
 return {path,category,conflict,states,species,functions,components,allergen,identity:hit?categories[hit[1]][2]:undefined,role:hit?(hit[2]??'原料'):undefined};
}
export function audience(text:string){
 const include:string[]=[],exclude:string[]=[],uncertain:string[]=[];
 for(const raw of text.split(/[；;。\n]/)){
  let target=include;
  for(const field of raw.split(/[,，]/)){
   const s=field.trim();if(!s)continue;
   if(/是否|待确认|可能|尚不明确|不确定|未明确|[?？]/.test(s))target=uncertain;
   else if(/^(?:不适宜|不适合|不建议|禁用|不宜)/.test(s)||/不宜食用$/.test(s))target=exclude;
   else if(/^适宜/.test(s))target=include;
   const value=s.replace(/^(?:不?适宜人群|不?适宜|不适合|禁用|不宜)[:：]?/,'').trim();if(value)target.push(value);
  }
 }
 return {include,exclude,uncertain};
}
export function targets(text:string){
 const out=new Set<string>();
 for(const s of text.split(/[，,；;。\n]/)){
  if(/不含|无添加|可能|不补充|未添加|无需|待定|[？?]/.test(s))continue;
  for(const m of s.toUpperCase().matchAll(/(?:维生素|维他命|VIT|V)(B12|B[126]|D[23]|[ACDEK]+)(?![A-Z])/g)){
   const value=m[1];for(const v of /\d/.test(value)?[value]:[...value])out.add(vitamin('V'+v));
  }
  for(const m of s.replace(/铁罐|铁盒|铁皮/g,'').match(/[钙铁锌镁]|DHA|EPA|大豆异黄酮|磷脂酰胆碱/g)??[])out.add(m);
 }
 return [...out];
}
export const packageRoles:Record<string,string>={铝碗:'容器',铝盖:'封闭组件',瓶盖:'封闭组件',塑料瓶:'容器',玻璃瓶:'容器',铁罐:'容器',PET盒:'容器',注塑盒:'容器',纸箱:'运输或外包装',礼盒:'外包装',纸盒:'外包装',勺子:'配套接触用具',卷膜:'包装膜',复合膜:'包装膜'};
