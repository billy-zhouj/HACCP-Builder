import {families, materials, Family, MaterialContext} from './foodMaterials';
import {guideIndex} from './guideReview';

import {bindHazard} from './hazardTerms';
import {extensions} from './materialExtensions';
import {processFor,processRows} from './materialProcess';
export const mappingVersion='FDA-A1-2024-MAT-2';
// Table 1: table letter + printed number (unique). Table 2: PDF page + row (numbers repeat).
// Food | form / scope check | family[.example slug ...]. Examples are retrieval hints, never equivalence.
const definitions=`
A1 烘焙面团或饼底|未烤待烤；另核夹杂料|bakery
A2a 面包|全烤；烤后未加糖霜或顶料|bakery.bread
A2b 面包|全烤；烤后加馅、糖霜或顶料|bakery.bread
A3a 布朗尼或曲奇|全烤；烤后未加糖霜或顶料|bakery.cookie
A3b 布朗尼或曲奇|全烤；烤后加馅、糖霜或顶料|bakery.cookie
A4a 蛋糕、玛芬或快发面包|全烤；烤后未加糖霜或顶料|bakery
A4b 蛋糕、玛芬或快发面包|全烤；烤后加馅、糖霜或顶料|bakery
A5 面包丁或面包屑|调味或未调味；非生面粉|bakery.crumb
A6 蛋奶馅派|未烤；饼底和馅均待烤|bakery
A7a 蛋奶派、奶油派或芝士蛋糕|烤熟或煮熟；烤后无糖霜顶料，核对熟馅加入顺序|bakery
A7b 蛋奶派、奶油派或芝士蛋糕|烤熟或煮熟；烤后加糖霜或顶料|bakery
A8 烘焙预拌粉|干混料，非液态面糊|bakery.mix
A9a 水果派或水果酥|未烤|bakery
A9b 水果派或水果酥|全烤；核对烤前或烤后加料|bakery
A10 冰淇淋蛋筒|仅筒体，非含乳冻品|bakery
A11 液态面糊|未烤，非干混粉|bakery
A12a 其他糕点|全烤；烤后无糖霜或顶料|bakery
A12b 其他糕点|全烤；烤后加馅、糖霜或顶料|bakery
A13 墨西哥薄饼|软皮或硬壳，核对谷物来源|bakery
B1a 非乳可可或巧克力饮料|即饮，非粉剂|drink
B1b 非乳可可或巧克力饮料|冲调粉，非纯可可粉|drink
B2a 咖啡|烘焙整豆或研磨，非生豆|drink.coffee
B2b 咖啡|即饮，含调味型|drink.coffee
B2c 咖啡|粉状或冻干速溶|drink.coffee
B2d 咖啡|浓缩液体基料|drink.coffee.base
B3 乳基饮料|即饮，核对乳来源|drink dairy.milk.yogurt
B4a 非乳代乳饮品|即饮或非乳液体奶精，复核配料|drink pulse.milk
B4b 非乳咖啡伴侣|粉状奶精|drink
B5 含果汁饮料|即饮且非100%果汁，核对果汁比例|drink
B6a 茶或代用茶|散叶或袋泡|drink.tea
B6b 茶或代用茶|速溶粉|drink.tea
B6c 茶或代用茶|即饮|drink.tea
B6d 茶或代用茶|浓缩液体基料|drink.tea.base
B7 碳酸饮品|即饮；瓶装饮用水另核适用范围|drink
B8 非碳酸水饮品|即饮；非生产用水，另核瓶装水要求|drink
B9 运动或能量饮料|即饮|drink
B10a 饮料浓缩物或基料|液体，另核配料|drink.base
B10b 饮料浓缩物或基料|干粉|drink
B11 调酒混合料|用于酒精饮品的液体或粉料，非成品酒|drink
B12 研磨咖啡替代品|干粉，如菊苣根或烤谷物|drink
C1 乳化剂|按乳化用途核对来源|functional.lecithin
C2a 固化剂|核对组织硬化用途|functional
C2b 保湿剂|核对水分保持用途|functional
C2c 膨松剂|核对膨松用途|functional
C2d 稳定、增稠、黏结或质构剂|按功能核对胶体或改性物|functional.gum
C2e 面团增强剂或调理剂|限面团改良用途|functional
C2f 抗结剂|核对防结块用途|functional
C3 酶制剂|烘焙、蛋白水解、淀粉糖液化或制酪|functional.enzyme
C4a 着色剂|美国需批次认证类别，核对Part 74|functional.color
C4b 着色剂|美国豁免批次认证类别，核对Part 73|functional.color
C5a 食用香料|油基液体；交叉核对1O精油|functional.flavor
C5b 食用香料|水基液体|functional.flavor
C5c 食用香料|天然粉状|functional.flavor
C5d 食用香料|人工合成|functional.flavor
C5e 增味剂|核对增味用途，非一般复合调料|functional
C5f 食用香料|膏状|functional.flavor
C6a 加工用化学配料|核对食品加工用途，非清洁剂清单|functional
C6b 有机酸|按酸种核对|functional.acid
C6c 抗氧化剂|核对抗氧化用途|functional
C6d 抑菌剂或防腐剂|核对防腐用途|functional
C6e 加工助剂气体|如氮气、二氧化碳|functional
C6f 可溶性膳食纤维|如菊粉、果聚糖|functional
C7 营养素|维生素、矿物质或其预混料|functional
D1a 可可豆|生豆|candy.cocoa
D1b 可可豆或碎仁|烘焙；非可可粉|candy.cocoa
D1c 烘焙用巧克力或可可制品|工业烘焙配料|candy.chocolate.powder
D2a 其他烘焙用糖果配料|工业用糖粒等，非成品糕点|candy
D2b 巧克力涂层|包衣用固体或液体|candy.chocolate
D3a 巧克力糖果|普通型，含夹杂料另查3b|candy.chocolate
D3b 巧克力糖果|含夹杂料，核对添加时点|candy.chocolate
D3c 糖制糖果|普通型，另核脚注2|candy.candy
D3d 糖制糖果|含夹杂料，核对添加时点|candy.candy
D3e 特色糖果|如糖衣爆米花或杏仁糖膏|candy.candy
D4 顶料或糖霜|非水果及坚果类|candy
E1 生乳|加工用液态原乳，非巴氏乳|dairy.raw
E2a 液态乳制品|按巴氏处理假设；排除脚注3常温低酸罐藏制品|dairy.milk
E2b 稀奶油|按巴氏处理假设，核对脂肪组成|dairy
E2c 黄油制品|按巴氏处理假设，含混合涂抹制品|dairy.butter
E2d 发酵乳制品|培养发酵，含酸奶饮品|dairy.yogurt
E2e 干乳制品|粉状或干燥乳来源制品，核脚注4|dairy.powder.whey
E3a 冰淇淋|普通或低脂，另核夹杂料|dairy
E3b 乳基果味冰品|Sherbet，非无乳冰品|dairy
E3c 乳基花式冻品|组合冰品或冻酸奶|dairy
E4a 特硬干酪|整块，低pH且低水分活度|dairy.cheese
E4b 硬质干酪|整块，非切丝|dairy.cheese
E4c 半软干酪|整块|dairy.cheese
E4d 软质干酪|整块、成熟|dairy.cheese
E4e 软质干酪|整块、未成熟或新鲜|dairy.cheese
E5a 硬质或特硬干酪|切片、切丝或磨碎|dairy.cheese
E5b 半软干酪|切片、切丝或磨碎|dairy.cheese
E5c 巴氏再制干酪|切片、切丝或磨碎；排除脚注7常温低酸罐藏制品|dairy.cheese
F1a 蛋黄酱|含低脂及调味型|seasoning
F1b 芥末调味品|成品调味品，非原籽|seasoning
F1c 番茄沙司|调味型，非浓缩番茄膏|seasoning
F1d 食醋|醋类调味品|seasoning.vinegar
F1e 其他调味品|如酱油、伍斯特酱等|seasoning.soy
F2a 沙拉调味汁|已调制|seasoning
F2b 沙拉调味料|干混|seasoning.mix
F3a 蘸酱或涂抹酱|已调制；排除脚注1常温低酸罐藏制品|seasoning.dip
F3b 蘸料或涂抹料|干粉，含乳基干料|seasoning.mix
G1 带壳蛋|生或带壳巴氏处理，非熟蛋|egg.shell
G2a 煮熟蛋|全熟，带壳或去壳|egg
G2b 熟蛋制品|熟制蛋饼、炒蛋等|egg
G3 蛋基配料或替代品|未完全熟制、配料用途；核脚注1管辖范围|egg.liquid.whole.white.yolk
H1 水果|整果初级农产品，非鲜切|produce.apple.grape.berry
H2a 水果|鲜切，含混合果切|produce.apple.grape.berry
H2b 水果|冻结整果或切块|produce.apple.grape.berry
H2c 水果制品|热处理；排除脚注3低酸罐藏品，核脚注4|produce
H2d 水果干|干燥或脱水|produce.raisin.fig.date
H2e 果酱、果冻或酸辣果酱|核对配方和脚注4|produce
H2f 涂层水果|另核包衣配料及插棒|produce.apple.berry
H3 蔬菜|完整初级农产品，非鲜切|produce.tomato.leaf.potato.carrot
H4a 蔬菜|鲜切|produce.tomato.leaf.potato.carrot
H4b 蔬菜|冻结整品或切块|produce.leaf.potato.carrot
H4c 蔬菜|热处理后冷藏|produce.potato.carrot
H4d 酸化蔬菜|核对酸化工艺，非仅天然酸性|produce
H4e 蔬菜干|干燥或脱水|produce
H4f 发酵蔬菜|核实发酵，非仅加酸|produce
H5 酸性果蔬泥|如苹果泥、番茄膏，核对酸性|produce
I1a 生野味肉|完整、未绞碎|game.venison.boar
I1b 生野味肉|绞碎|game.venison.boar
I2a 加工野味肉|常温制品，如肉干|game
I2b 加工野味肉|冷藏制品，如香肠|game
I2c 加工野味肉|冷冻制品，如肉饼|game
J1 谷物|完整籽粒，非磨粉|grain.kernel.wheat.barley.corn.dryCorn.rice.oat
J2a 谷物粉或面筋|排除米粉、玉米粉及根粉|grain.flour
J2b 稻米及制品|含米制面条|grain.rice
J2c 麦芽类|谷物发芽制品|grain
J2d 玉米磨制品|粗粉或细粉，非整粒或淀粉|grain
J3a 谷物早餐|即食，另核夹杂料|grain
J3b 干早餐谷物|如燕麦片、粗粒粉，核实食用方式|grain.oat
J4a 意面|无馅，非干制|grain.noodle
J4b 意面|带馅且预煮|grain
J4c 意面|干制|grain.noodle
J5a 根茎粉|如马铃薯粉、木薯粉，非分离淀粉|grain
J5b 淀粉|分离淀粉，非原料全粉|grain.starch.cornStarch
J6a 食用干豆|整粒干燥，按脚注3核对豆种|pulse.pea.mung
J6b 熟豆制品|含豆泥；排除脚注4低酸罐藏品|pulse.pea.mung
K1a 花生|生制，非熟制或酱|nut.peanut
K1b 花生|烘烤或水煮，非花生酱|nut.peanut
K1c 树坚果|生制|nut.tree.walnut.almond.cashew
K1d 树坚果|烘烤|nut.tree.walnut.almond.cashew
K1e 坚果酱|花生或树坚果类butter，区分paste|nut.paste
K2a 食用籽|生制|nut.melon.pumpkin.sesame.sunflower
K2b 食用籽|烘烤|nut.melon.pumpkin.sesame.sunflower
K3a 坚果或籽类糊|paste，核对与butter的规格差异|nut.paste
K3b 坚果或籽类粉|磨粉，非整粒|nut
K3c 椰子制品|如椰丝、椰片或烘烤品|nut
L1a 烹调油|单一或调和，另核精炼程度|oil.plant.peanut.soy.sesame
L1b 人造黄油或涂抹脂|非乳脂黄油直接归类|oil
L1c 起酥油|含仿制或替代型|oil
L1d 浸渍油|核对浸入配料是否酸化，按脚注1区分|oil
L1e 可可脂或代可可脂|脂肪组分，非可可粉|oil
M1a 面包零食|烘焙或油炸，核后调味|snack
M1b 面包零食|烘焙带馅，核后调味|snack
M2a 果蔬脆片|油炸，核后调味|snack.chip
M2b 果蔬脆片|烘焙，核后调味|snack.chip
M2c 果蔬脆片|脱水，核调味|snack.chip
M3a 薄脆或饼干|烘焙无馅，核调味|snack bakery.cookie
M3b 薄脆或饼干|烘焙带馅，另核馅料|snack bakery.cookie
M4 膨化零食|烘焙或油炸，核后调味|snack.puff
M5 零食棒|冷压或成型，可有包衣|snack
M6 混合零食|果干、坚果、椒盐脆饼等混合或包衣|snack
M7a 布丁或明胶甜品|干混料|snack
M7b 布丁或明胶甜品|已调制；排除脚注5低酸罐藏品|snack
M8a 花式冷冻甜品|非乳基，核包衣|snack
M8b 风味冰品|调味，非生产用冰|snack
N1a 汤、酱汁或肉汁|干混粉|seasoning.soup.mix
N1b 汤、酱汁或肉汁|膏状基料|seasoning.soup
N1c 汤、酱汁或肉汁|原浓度液体或浓缩品|seasoning.soup
O1 香辛料|干燥、磨粉、破碎或整粒|spice.pepper.chili.star.cinnamon.cumin
O2a 香草|干燥|spice.herbs
O2b 香草|新鲜|spice.herbs
O3a 香辛调味料|膏状，单一或复合|spice seasoning.mix
O3b 香辛料或香草精油|提取精油，非普通烹调油|spice
O3c 香辛调味混合物|干混或液体混合|spice seasoning.mix
O4 食盐|盐类调味品，非香草|seasoning.salt
P1a 糖|干态糖|sweet.sugar.sucrose.glucose
P1b 糖浆或糖蜜|液体，非仿制|sweet.syrup
P1c 蜂蜜|表列液态；巢蜜、打发蜜等核备注|sweet.honey
P1d 仿糖浆或仿糖蜜|液体仿制品|sweet
P1e 营养性代糖|如糖醇，核实具体品种|sweet
P1f 非营养性代糖|核对具体高倍甜味剂|sweet
552-1 非乳可可或巧克力饮品|即饮或粉状，含植物基|drink
552-2 咖啡|生豆、烘焙豆、研磨、单份、即饮、粉或冻干|drink.coffee
552-3 茶或代用茶|散叶或袋泡，含草本茶|drink.tea
552-4 碳酸饮品|即饮，原味或调味|drink
552-5 研磨咖啡替代品|干粉，如菊苣根或烤谷物|drink
553-1 营养素|维生素、矿物质或预混料；未指定具体受影响品种|functional
554-1 可可豆|生豆|candy.cocoa
554-2 可可加工原料|烘焙豆、碎仁、可可脂或粉；备注仅列豆和碎仁|candy.cocoa.powder oil
555-1 乳及乳制品|1E全组及备注所列Part 113常温、无菌处理包装乳品|dairy.raw.milk.powder.whey.butter.cheese.yogurt
557-1 带壳蛋|生或带壳巴氏处理|egg.shell
558-1 果蔬|全部完整初级农产品或加工品，核实储存|produce.apple.raisin.fig.grape.berry.date.tomato.leaf.potato.carrot
558-2 果蔬|例示菠菜、生菜、马铃薯、甜菜；核实具体种类|produce.leaf.potato
558-3 果蔬|例示甘薯、胡萝卜、菠菜、西梅干、马铃薯、蘑菇、蒜|produce.carrot.leaf.potato.mushroom
558-4 果蔬及备注所列干豆|例示苹果制品、干果、干豆与干豌豆|produce.raisin.fig.date pulse.pea.mung
559-1 生野味肉|绞碎或未绞碎，核物种，非加工肉|game.venison
560-1 非稻米谷物|整粒或磨制，含粉麸；排除稻米|grain.wheat.barley.corn.dryCorn.oat.flour
560-2 稻米及制品|整粒、碾磨、米蛋白、米面条或米谷物食品|grain.rice
560-3 根茎粉|例示马铃薯粉、木薯粉，非淀粉|grain
560-4 根茎粉|例示甘薯粉、山药粉，非淀粉|grain
560-5 豆类|整粒干豆或加工品；备注明确含大豆，核对豆种|pulse.soy.pea.mung
562-1 花生|生或经处理，非花生油|nut.peanut
562-2 树坚果|全部树坚果，生或经处理|nut.tree.walnut.almond.cashew
562-3 树坚果|备注列腰果和碧根果，生或经处理|nut.cashew
562-4 食用籽|备注列甜瓜籽、南瓜籽、葵花籽，生或经处理|nut.melon.pumpkin.sunflower
562-5 食用籽|备注仅列葵花籽，生或经处理|nut.sunflower
563-1 烹调油或浸渍油|高度精炼；仅有A1.7.2讨论引文，非矩阵勾选|oil.plant.peanut.soy.sesame
563-2 烹调油|非高度精炼，如冷榨；备注含橄榄油|oil.plant
563-3 烹调油或浸渍油|非高度精炼，核花生、树坚果、芝麻、葵花籽、甜瓜籽来源|oil.peanut.sesame
566-1 香辛料|辣椒属或孜然等，核对具体香辛料|spice.chili.cumin
566-2 香辛料|例示辣椒粉、孜然、牛至|spice.chili.cumin
566-3 香辛料|例示辣椒、辣椒粉、孜然、牛至|spice.chili.cumin
566-4 香辛料|例示茴芹籽、辣椒粉、肉桂、芫荽、孜然、咖喱、姜、五香粉、红辣椒、姜黄|spice.chili.cinnamon.cumin seasoning.mix
566-5 香辛料|例示辣椒属、姜、肉豆蔻、姜黄|spice.chili
566-6 香草|新鲜或干燥，如罗勒、月桂叶、龙蒿、百里香|spice.herbs
567-1 蜂蜜|表列液态；备注含巢蜜、过滤蜜和打发蜜|sweet.honey
`;

const ids=new Set<string>(materials.map(m=>m.id));
export const foodScopes=new Map(definitions.trim().split('\n').map(line=>{
  const [label,check,target]=line.split('|');
  const [key,food]=label.split(' ');
  const examples:string[]=[];
  const groups=target.split(' ').map(token=>{
    const [family,...terms]=token.split('.');
    if(!Object.prototype.hasOwnProperty.call(families,family))throw Error(line);
    for(const t of terms){
      const id=family+'.'+t;
      if(!ids.has(id))throw Error(id);
      examples.push(id);
    }
    return family as Family;
  });
  for(const [id,keys] of extensions)if(keys.split(' ').includes(key)){
    if(!ids.has(id)||!groups.some(g=>id.startsWith(g+'.')))throw Error(`${key}: ${id}`);
    examples.push(id);
  }
  if(!food||!check||!examples.length)throw Error(line);
  return [key,{food,check,examples,families:groups,process:processFor(key)}] as const;
}));
for(const key of [...processRows.keys(),...extensions.flatMap(([,keys])=>keys.split(' '))])if(!foodScopes.has(key))throw Error(key);
if(foodScopes.size!==218||definitions.trim().split('\n').length!==218)throw Error('附录映射重复或缺失');

type Storage=NonNullable<MaterialContext['storage']>;
export function appendixRows(){
  const index=guideIndex('FDA');
  const seen=new Set<string>();
  const result=index.rows.map(row=>{
    const biological=row.group.startsWith('1');
    const key=biological?row.group.slice(1)+row.number:row.id.split('-').slice(-2).join('-');
    const scope=foodScopes.get(key);
    if(!scope||seen.has(key))throw Error(`附录映射异常 ${row.id}`);
    seen.add(key);
    const storage:Storage[]=[];
    if(row.storage.includes('Ambient'))storage.push('常温');
    if(row.storage.includes('Refrigerated'))storage.push('冷藏');
    if(row.storage.includes('Frozen'))storage.push('冷冻');
    const group=index.groups[row.group];
    const ambientNotes=(row.storage.match(/\d+/g)??[]).map(n=>{
      if(!group.footnotes[n])throw Error(row.id);
      return {n,text:group.footnotes[n]};
    });
    if(!storage.length)throw Error(row.id);
    const hazardMarks=Object.entries(row.marks).map(([original,cell])=>{
      const m=/^X(\d+)?$/.exec(cell.mark);
      if(!m||(m[1]&&!group.footnotes[m[1]]))throw Error(row.id);
      return {...bindHazard(original,biological?'生物':'化学'),original,...cell,
        note:m[1]?{number:m[1],text:group.footnotes[m[1]]}:null};
    });
    return {...scope,storage,ambientNotes,row,hazardMarks,tableFootnotes:group.footnotes,tableNotes:group.notes,
      hash:index.sha256,version:mappingVersion,axis:biological?'生物':'化学',previewOnly:true,status:'MANUAL'} as const;
  });
  if(seen.size!==foodScopes.size)throw Error('附录映射未全部绑定');
  return result;
}

// This ranks evidence for review; neither a storage mismatch nor an absent example rules out a hazard.
export function reviewStorage(item:Pick<ReturnType<typeof appendixRows>[number],'storage'|'ambientNotes'>,storage?:Storage){
  if(!storage)return 'NEED_FACTS';
  if(!item.storage.includes(storage))return 'STORAGE_MISMATCH';
  if(storage==='常温'&&item.ambientNotes.length)return 'CHECK_FOOTNOTE';
  return 'MANUAL';
}
