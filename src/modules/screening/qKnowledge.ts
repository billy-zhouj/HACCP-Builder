import {COMMON_STEP_NAMES,type HazardSuggestion} from '@/domain/hazard/hazardLibrary';
import {resolveHazard} from '@/lib/hazardTerms';

const names=new Map<string,string>(COMMON_STEP_NAMES.map(n=>[n,n]));
for(const [standard,aliases] of Object.entries({
  '收货（原料接收）':['原料接收','原料验收','收货','原料收货','接收原料','原辅料验收','原料接货'],
  '内包材验收':['内包材验收','食品接触材料验收','内包装材料验收'],
  '称量':['称量','称量/溶胶','称量/配液','称量配料','配料称量'],
  '金属检测':['金属检测','金探','金检','金属探测','金属探测器检测'],
  '加热/热处理':['加热','热处理','蒸煮','巴氏杀菌','烘烤','隧道炉烘烤','烤炉烘烤','隧道式烘烤'],
  '冷却':['自然冷却','冷却输送','风冷冷却','快速冷却','急速冷却','快速降温','预冷'],
  '冷藏运输':['冷藏运输','冷藏配送','冷藏发运'],'冷冻运输':['冷冻运输','冷冻配送','冷冻发运'],
  '速冻':['速冻','快速冻结','隧道速冻','单体速冻'],'成型':['包制成型','包制','成型','成形'],
  '装罐':['装罐','装罐填充'],'密封':['卷封','二重卷封','封罐','旋盖','封盖','压盖'],
  '杀菌':['杀菌','釜式杀菌','高温杀菌','商业灭菌'],'成品入库':['成品入库','成品入仓'],
  '水处理':['生产用水处理','工艺用水处理','水处理'],'筛分':['筛选','过筛','筛分'],
  '蒸青':['蒸青','蒸汽杀青'],'干燥':['干燥','烘干','热风干燥'],'研磨':['研磨','磨粉','粉碎'],
  '混合/调配':['混合','调配','混合调配'],'切割/切片':['切割','切片','熟制后切片','熟品切片','熟食切片','切丁'],
  '清洗/漂洗':['清洗','漂洗'],'冷藏储存':['冷藏','冷藏贮存'],'冷冻储存':['冷冻贮存'],
  '过敏原转产/返工':['返工','过敏原转产'],'包装':['内包装'],'贴标':['标签粘贴']
}))for(const a of aliases)names.set(a,standard);
const english=new Map(Object.entries({packaging:'包装',labeling:'贴标',labelling:'贴标',cooking:'加热/热处理',mixing:'混合/调配',cooling:'冷却',weighing:'称量',cutting:'切割/切片',slicing:'切割/切片','metal detection':'金属检测',rework:'过敏原转产/返工',shipping:'发运','raw material receiving':'收货（原料接收）'}));
export function stepClass(raw:string){
  const n=raw.normalize('NFKC').trim().replace(/\s*\(?CCP[- ]?\d+[A-Z]?\)?$/i,'').trim().replace(/\s*\/\s*/g,'/');
  if(/^内包材验收\([^()]{1,60}\)$/.test(n))return '内包材验收';
  if(n==='调粉'||n==='和面')return '混合/调配';
  if(n==='标签核对'||n==='标签复核')return '贴标';
  if(receiptMaterial(n))return '收货（原料接收）';
  return names.get(raw.trim())??names.get(n)??english.get(n.toLowerCase());
}
export function receiptForRecipe(name:string,recipe:string[]){
  const label=name.normalize('NFKC').trim().replace(/\s*\(?CCP[- ]?\d+[A-Z]?\)?$/i,'').trim();
  const known=receiptMaterial(label);
  if(known || stepClass(label))return known;
  const material=/^(.{1,60}?)(?:到货验收|入厂验收|验收|接收)$/.exec(label)?.[1].trim();
  if(!material||/设备|包材|包装|成品|设施|工程|清洁|维修|不合格/.test(material))return;
  if(recipe.some(m=>m.normalize('NFKC').trim()===material))return material;
  if(material==='鸡肉'&&recipe.some(m=>/^鸡(胸|腿)肉$/.test(m.trim())))return material;
}
export function receiptMaterial(name:string){
  return /^(花生仁|花生|小麦粉|鸡蛋|奶粉|大豆|玉米|面粉|白砂糖|鲜奶|生乳)验收(?:\s*\(?CCP[- ]?\d+[A-Z]?\)?)?$/i.exec(name.normalize('NFKC').trim())?.[1];
}
import {classifyMaterial} from '@/lib/foodMaterials';
import {receivingRules} from '@/modules/screening/materialRules';
const legacyNames=new Map(receivingRules.map(k=>[`${k.hazard}（${k.pathway}）`,k.hazard]));
for(const [path,items] of Object.entries({
 '加工设备金属接触':['金属碎片'],'处理后环境再污染':['沙门氏菌'],'处理后添加配料带入':['沙门氏菌'],'未经降低处理的原料带入':['沙门氏菌']
}))for(const item of items)legacyNames.set(`${item}（${path}）`,item);
export function hazardIdentity(raw:string){
  raw=legacyNames.get(raw.trim())??raw;
  const n=raw.normalize('NFKC').trim().toLowerCase();
  const term=resolveHazard(n);
  return term.status==='REVIEW'&&term.candidates.length===1?'id:'+term.candidates[0].id:'text:'+n;
}
export function specialStep(name:string):HazardSuggestion[]|undefined{
  if(name==='内包材验收')return [{type:'CHEMICAL',description:'食品接触材料中有害物质迁移（按材质和用途核对重金属等项目）'}];
  if(name==='称量')return ['食品添加剂超范围或超量使用','营养强化剂超范围或超量使用'].map(description=>({type:'CHEMICAL',description}));
  if(name==='金属检测')return [{type:'PHYSICAL',description:'金属异物残留（另核检测能力、剔除和失效处置）'}];
}
export const materialChecks=new Map<string,string[]>([
  ['grain.rice',['无机砷','镉']],['grain.corn',['农药残留']],['pulse.soy',['农药残留']],
  ['dairy.milk',['黄曲霉毒素 M1','兽药残留']],['dairy.raw',['黄曲霉毒素 M1','兽药残留']],
  ['dairy.powder',['黄曲霉毒素 M1']],['aquatic.shrimp',['兽药残留（养殖来源）','亚硫酸盐残留（如使用）']],
  ['aquatic.whiteShrimp',['兽药残留（养殖来源）']],['egg.shell',['兽药残留']],['egg.liquid',['兽药残留']]
]);
export function materialDelta(before:string,after:string){
  function facts(raw:string){
    const m=classifyMaterial(raw);
    const a=m.status==='REVIEW'?m.candidates[0]:undefined;
    const name=a&&['nut.walnut','nut.almond','nut.cashew'].includes(a.id)?'树坚果':a?.name;
    const results=receivingRules.filter(x=>name&&x.when[`原料:${name}`]).map(x=>x.hazard);
    results.push(...materialChecks.get(a?.id??'')??[]);
    if(a?.id==='grain.corn')results.push('核实是否干玉米及真菌毒素风险');
    if(allergenReview(a?.id??'',raw))results.push(`${name??raw}相关过敏原与标签`);
    return [...new Set(results)];
  }
  const old=facts(before),next=facts(after);
  if(!old.length||!next.length)return '未能完整识别前后物料；请分别填写单一名称并复核规格。新条件线索：'+(next.join('、')||'待核');
  const extra=next.filter(x=>!old.includes(x)),prior=old.filter(x=>!next.includes(x));
  return `接收候选新增：${extra.join('、')||'未发现新增匹配'}；旧条件特有：${prior.join('、')||'无'}。核对配方、验收与标签；不据此删除原危害。`;
}
export function allergenReview(id:string,raw:string){
  return /^(?:dairy\.|egg\.|aquatic\.(?!frog$)|nut\.(?:tree|walnut|peanut|paste|almond|almondFlour|cashew|sesame)$|pulse\.(?:soy|protein)$|grain\.wheat$|oil\.soy$)/.test(id)||/^(鸡蛋|黄豆|豆粉|小麦粉|花生油|大豆油)$/.test(raw.trim());
}
