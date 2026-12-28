// Ingredient evidence only. A name match neither validates a label nor establishes shared equipment.
import {identify} from '@/modules/professional/facts/ontology';
type Rule=[RegExp,string,string,string?,string?];
const rules:Rule[]=[
 [/^(?:夏威夷果|澳洲坚果|核桃|碧根果|山核桃|杏仁|扁桃仁|榛子|开心果|腰果|巴旦木|松子)(?:仁|片|碎|粉|酱)?$/,'坚果','原料','坚果','核实生熟状态、供应商处理、硬壳异物控制和烘烤前后投入位置'],
 [/^花生(?:仁|粉|酱|碎)?$/,'花生','原料','花生'],
 [/^(?:低筋|高筋|中筋)?(?:小麦粉|小麦面粉|小麦麸皮|小麦蛋白)$/,'小麦粉类','原料','小麦'],
 [/^(?:巴氏杀菌)?(?:鸡蛋|全蛋液|蛋黄液?|蛋清液?|蛋白液|全蛋粉|鸡蛋液)$/,'蛋类','原料','蛋','核实蛋品形态、预处理和储存要求'],
 [/^(?:无盐|有盐|无水|发酵)?(?:黄油|奶油|稀奶油|淡奶油|乳脂)$/,'乳脂制品','原料','乳'],
 [/^(?:牛奶|牛乳|酸奶粉|奶粉|乳粉|乳糖|乳蛋白|乳清粉|芝士粉|干酪粉|再制干酪|干酪|芝士)$/,'乳制品','原料','乳'],
 [/^(?:大豆|黄豆|大豆蛋白|大豆粉|豆乳)$/,'大豆制品','原料','大豆'],
 [/^(?:罗非鱼|鲭鱼|鲈鱼|鳕鱼|鱼)(?:肉|片|糜)?$/,'鱼类','原料','鱼'],
 [/^(?:白砂糖|糖霜|糖粉|红糖|绵白糖|冰糖|葡萄糖|麦芽糖|.{0,12}糖浆|蜂蜜)$/,'糖及甜味配料','辅料'],
 [/^(?:食用)?(?:玉米|木薯|马铃薯|豌豆)?淀粉$/,'淀粉','辅料'],
 [/^(?:食用盐|食盐|海盐|精制盐)$/,'盐类','辅料'],
 [/^(?:椰子|葵花籽|菜籽|玉米|橄榄)油$/,'植物油脂','原料'],
 [/^(?:白|黑|牛奶)?巧克力(?:豆|片)?$|^(?:薄脆片|饼干碎|复合调味料|预拌粉)$/,'复合食品配料','原料',undefined,'核实完整配料表、供应商致敏声明和添加剂带入情况'],
 [/^(?:可可|咖啡|抹茶|绿茶|红茶|椰子|草莓|火龙果|蓝莓|芒果|苹果|香蕉|南瓜|紫薯)粉$/,'植物源粉料','辅料'],
 [/^(?:关山樱花|樱花|桂花|玫瑰花|红曲米)$/,'植物或发酵特色配料','辅料',undefined,'核实原料规格、使用依据、适用人群及标签提示'],
 [/^(?:碳酸氢钠|小苏打|泡打粉)$/,'膨松剂候选','食品添加剂'],
 [/^(?:卷膜|复合膜|PET透明盒|注塑盒|铁罐|马口铁盒|食品垫纸)$/i,'包装材料','接触材料'],
 [/^(?:干燥剂|脱氧剂)$/,'包装辅助物资','辅助物资']
];
export type Part={raw:string;name:string;identity?:string;role?:string;allergen?:string;check?:string;children:Part[];unclear:boolean};
const pairs:Record<string,string>={'（':'）','(':')','【':'】','[':']'};
export function parsePart(raw:string,depth=0):Part{
 const text=raw.trim(),start=text.search(/[（(【\[]/),name=(start<0?text:text.slice(0,start)).trim();
 const part:Part={raw,name,children:[],unclear:false};
 if(!name||depth>6||text.length>4096||/示例|例如|可选|假设|未使用|不含|可能|未添加|不使用|无添加|香精味|[?？]/.test(name)||/^[（(【\[]\s*(?:示例|可选|未使用|不使用|未添加|不添加|不适用|待定|仅供参考)/.test(text.slice(start)))return {...part,unclear:true};
 const match=rules.find(([re])=>re.test(name));
 if(match){const [,identity,role,allergen,check]=match;Object.assign(part,{identity,role,allergen,check});}
 const profile=identify(name);
 if(!match&&profile.identity)Object.assign(part,{identity:profile.identity,role:profile.role,allergen:profile.allergen});
 if(start<0)return {...part,unclear:/[）)】\]、，,]/.test(text)};
 const stack:string[]=[],items:string[]=[];let from=start+1;
 for(let i=start;i<text.length;i++){
  const c=text[i];
  if(pairs[c])stack.push(pairs[c]);
  else if(/[）)】\]]/.test(c)){
   if(stack.pop()!==c||(!stack.length&&i!==text.length-1))return {...part,unclear:true};
   if(!stack.length)items.push(text.slice(from,i).trim());
  }else if(stack.length===1&&/[、，,;；]/.test(c)){items.push(text.slice(from,i).trim());from=i+1;}
 }
 if(stack.length||items.some(x=>!x))return {...part,unclear:true};
 // A single annotation may be an alias, specification or grade, not a recipe.
 if(items.some(x=>/不含|可能|未添加|不使用|无添加|不包括|不添加|共线|[?？]/.test(x)))return {...part,unclear:true};
 const list=/^(配料表?|成分|组成)[:：]/.test(items[0]);
 if(items.length===1&&!list)return {...part,unclear:(!part.identity||rules.find(([re])=>re.test(items[0]))?.[1]!==part.identity)&&!/^\d+(?:\.\d+)?%$/.test(items[0])};
 items[0]=items[0].replace(/^(配料表?|成分|组成)[:：]/,'');
 part.children=items.map(x=>parsePart(x,depth+1));
 part.unclear=part.children.some(x=>x.unclear||!x.identity);
 return part;
}
export function walkParts(part:Part,visit:(p:Part,path:string)=>void,path=''){
 visit(part,path);part.children.forEach((child,i)=>walkParts(child,visit,path+'.children.'+i));
}
