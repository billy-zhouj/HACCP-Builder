// Internal retrieval taxonomy, not a regulatory classification or evidence of use.
import {extensions} from './materialExtensions';
import {normalizeProcess} from './materialProcess';
export const materialVersion = 'M0B-MAT-1.1';
export const families = {
  grain:'谷物、粉及淀粉', pulse:'豆类及制品', nut:'坚果和籽类', produce:'果蔬菌藻',
  meat:'畜肉及副产品', poultry:'禽肉及副产品', game:'野味', aquatic:'水产动物及制品',
  dairy:'乳及乳制品', egg:'蛋及蛋制品', oil:'油脂', sweet:'糖及甜味原料',
  spice:'香辛料及香草', seasoning:'调味品、汤和酱料', drink:'饮料及饮料原料',
  candy:'可可、巧克力和糖果', bakery:'烘焙食品及预拌料', snack:'休闲食品',
  functional:'功能性配料及制剂', utility:'水、冰及蒸汽', mixed:'复合食品及配料'
} as const;
export type Family = keyof typeof families;
export type MaterialContext = {
  role?:'主料'|'辅料'|'添加剂'|'加工助剂'|'介质'|'半成品'|'成品'|'返工料';
  storage?:'冷冻'|'冷藏'|'常温'; use?:'即食'|'非即食'; species?:string;
  origin?:string; process?:string[]; anchor?:string;
};
// Slugs are persistent. Do not derive IDs from row order or translated labels.
const terms:Record<Family,Record<string,string[]>> = {
  grain:{kernel:['谷物籽粒'],wheat:['小麦','小麦粒','wheat'],barley:['大麦','barley'],corn:['玉米','maize','corn'],dryCorn:['干玉米','干玉米粒','dried corn'],rice:['大米','rice'],oat:['燕麦'],flour:['小麦粉','面粉','wheat flour'],starch:['淀粉'],cornStarch:['玉米淀粉','corn starch'],noodle:['面条']},
  pulse:{soy:['大豆','黄豆','soybean'],pea:['豌豆'],mung:['绿豆'],tofu:['豆腐','tofu'],protein:['大豆分离蛋白'],milk:['豆浆','soy milk']},
  nut:{peanut:['花生','花生仁','落花生','peanut','peanuts','groundnut'],paste:['花生酱','peanut butter'],tree:['树坚果','tree nuts'],walnut:['核桃','核桃仁','walnut'],almond:['扁桃仁','巴旦木','almond','杏仁'],apricot:['杏核仁','杏仁'],melon:['食用甜瓜籽','甜瓜籽','瓜子'],pumpkin:['食用南瓜籽','南瓜籽','瓜子'],sunflower:['食用葵花籽','葵花籽','葵瓜子','瓜子'],sesame:['芝麻','sesame'],cashew:['腰果']},
  produce:{apple:['苹果','apple'],raisin:['葡萄干','raisins'],fig:['无花果干','dried figs'],grape:['葡萄'],berry:['草莓'],date:['红枣'],tomato:['番茄','西红柿'],leaf:['叶菜'],potato:['马铃薯','土豆'],carrot:['胡萝卜'],mushroom:['香菇'],kelp:['海带'],laver:['紫菜'],sprout:['豆芽']},
  meat:{beef:['牛肉','beef'],rawBeef:['生牛肉含犊牛肉','生牛肉','生犊牛肉','raw beef','raw veal'],pork:['猪肉','pork'],rawPork:['生猪肉','raw pork'],small:['生绵羊肉或山羊肉','生绵羊肉','生山羊肉'],sheep:['绵羊肉','羊肉'],goat:['山羊肉','羊肉'],offal:['畜内脏'],sausage:['肉肠']},
  poultry:{raw:['生禽肉','生鸡肉','生鸭肉','生鹅肉','raw poultry','raw chicken'],chicken:['鸡肉','chicken'],duck:['鸭肉','duck meat'],goose:['鹅肉'],offal:['禽内脏']},
  game:{venison:['鹿肉','venison'],boar:['野猪肉','wild boar']},
  aquatic:{fish:['鱼类','鱼肉','finfish'],tuna:['金枪鱼','吞拿鱼','tuna'],salmon:['三文鱼','鲑鱼','salmon'],tilapia:['罗非鱼','tilapia'],basa:['巴沙鱼','basa'],catfish:['鲶鱼','鲇鱼'],bladder:['花胶','鱼胶','鱼肚','干鱼鳔','fish maw'],mince:['鱼糜','surimi'],shrimp:['虾','虾仁','shrimp','prawn'],whiteShrimp:['南美白对虾','凡纳滨对虾','Litopenaeus vannamei'],crab:['蟹','螃蟹','crab'],oyster:['牡蛎','生蚝','oyster'],scallop:['扇贝','scallop'],squid:['鱿鱼','squid'],cucumber:['海参','sea cucumber'],jelly:['海蜇'],frog:['牛蛙'],abalone:['鲍鱼','abalone']},
  dairy:{milk:['牛奶','牛乳','cow milk'],raw:['生乳','raw milk'],powder:['乳粉','奶粉','milk powder'],whey:['乳清粉'],butter:['乳脂黄油','黄油','butter'],cheese:['干酪','奶酪','cheese'],yogurt:['酸奶','酸乳']},
  egg:{shell:['带壳蛋','鲜鸡蛋','shell eggs'],liquid:['蛋液','液蛋'],whole:['全蛋液'],white:['蛋清','蛋白液'],yolk:['蛋黄'],powder:['蛋粉']},
  oil:{plant:['植物油'],peanut:['花生油','peanut oil'],soy:['大豆油','豆油'],sesame:['芝麻油','麻油'],lard:['猪油'],fish:['鱼油','fish oil']},
  sweet:{sugar:['白砂糖','白糖'],sucrose:['蔗糖','sucrose'],honey:['蜂蜜','honey'],syrup:['糖浆'],glucose:['葡萄糖']},
  spice:{pepper:['胡椒','pepper'],chili:['辣椒粉'],star:['八角','大料'],cinnamon:['肉桂'],cumin:['孜然'],herbs:['香草']},
  seasoning:{salt:['食用盐','盐','食盐','salt'],soy:['酱油','soy sauce'],vinegar:['食醋','醋'],mix:['复合调味料','调味包'],soup:['汤料'],dip:['蘸酱'],oyster:['蚝油']},
  drink:{coffee:['咖啡','coffee'],tea:['茶叶','tea'],juice:['果汁'],apple:['苹果汁','apple juice'],base:['饮料浓缩液']},
  candy:{cocoa:['可可','cocoa'],powder:['可可粉','cocoa powder'],chocolate:['巧克力','chocolate'],candy:['糖果']},
  bakery:{bread:['面包','bread'],crumb:['面包糠','面包屑'],mix:['烘焙预拌粉'],cookie:['饼干']},
  snack:{chip:['薯片'],puff:['膨化食品']},
  functional:{enzyme:['酶制剂'],color:['食用色素'],flavor:['食用香精'],gum:['黄原胶'],acid:['柠檬酸'],lecithin:['卵磷脂'],blend:['复配食品添加剂'],culture:['发酵剂']},
  utility:{water:['水','生产用水','water'],ice:['冰','食用冰','ice'],steam:['蒸汽']},
  mixed:{meal:['预制菜'],filling:['复合馅料'],can:['花胶罐头'],dumpling:['水饺']}
};
for(const [id,,name,...aliases] of extensions){
  const [family,slug]=id.split('.');
  const group=terms[family as Family];
  if(!slug||group[slug])throw Error(`物料编码异常 ${id}`);
  group[slug]=[name,...aliases];
}
const normalize=(s:string)=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export const materials = Object.freeze((Object.keys(terms) as Family[]).flatMap(family=>
  Object.entries(terms[family]).map(([slug,[name,...aliases]])=>Object.freeze({
    id:`${family}.${slug}`,family,name,aliases:Object.freeze(aliases)
  }))));
const lookup=new Map<string,typeof materials[number][]>();
for(const m of materials) for(const word of [m.name,...m.aliases]){
  const key=normalize(word);
  lookup.set(key,[...(lookup.get(key)??[]),m]);
}
export function classifyMaterial(original:string, context:MaterialContext={}){
  const name=normalize(original);
  const prefix= /^(冷冻|冷藏|速冻|冻)(.+)$/.exec(name);
  const exact=lookup.get(name);
  const candidates=[...(exact??(prefix?lookup.get(prefix[2].trim()):undefined)??[])];
  const hint=!exact&&prefix&&candidates.length?prefix[1]:undefined;
  const storageHint=hint==='冷藏'?'冷藏':hint?'冷冻':undefined;
  const process=normalizeProcess(context.process);
  const status=process.conflicts.length?'CONFLICT':!candidates.length?'UNKNOWN':candidates.length>1?'AMBIGUOUS':
    storageHint&&context.storage&&storageHint!==context.storage?'CONFLICT':'REVIEW';
  return {version:materialVersion,original,context,process,storageHint,status,candidates,previewOnly:true} as const;
}
