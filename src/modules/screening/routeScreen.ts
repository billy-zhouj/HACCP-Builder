import type {HazardSuggestion} from '@/domain/hazard/hazardLibrary';
import type {Route} from '@/modules/screening/qualityContext';

type Add=(item:HazardSuggestion,basis:string,materialId?:string)=>void;
// Screening prompts, not process validation, regulatory limits or CCP decisions.
export function receiptHints(material:{id:string;original:string},add:Add){
  const m=material.original.trim();
  const hint=(type:HazardSuggestion['type'],description:string,why:string)=>{
    add({type,description},`物料线索 · ${m}：${why}；先确认原料身份、状态和批次证据。`,material.id);
  };
  if(/^(?:鲜|冻|冷冻|冷鲜)?(?:鸡|鸭|鹅)(?:胸|腿)?肉$/.test(m))hint('BIOLOGICAL','禽肉原料带入沙门氏菌','核对是否为生禽肉及供方检验资料');
  else if(/^(?:鲜|冻|冷冻|冷鲜)?[猪牛羊]肉(?:馅)?$/.test(m))hint('BIOLOGICAL','生肉原料带入病原体','核实肉品来源、检疫与到货状态');
  else if(/^(?:鲜|冻|冷冻)?(?:鲭鱼|青花鱼|金枪鱼|鲣鱼|鲐鱼)(?:肉|片)?$/.test(m))hint('CHEMICAL','易形成组胺鱼种的组胺积累','核对鱼种、捕后时温和批次检验，不能依赖后续加热消除');
  else if(/^(?:茶鲜叶|鲜茶叶|茶叶|绿茶|红茶)$/.test(m))hint('CHEMICAL','茶叶原料农药残留','核实植物来源、用药与适用检测项目');
  else if(/^(?:浓缩)?(?:苹果|梨)(?:浓缩)?(?:汁|浆|泥)?$/.test(m))hint('CHEMICAL','霉变果实带入展青霉素',`核实${m}对应的原果分选与污染资料，不跨品种照搬限量`);
  else return false;
  return true;
}

type Context={name:string;product:string;use:string;before:(string|undefined)[];route?:Route;questions:string[];add:Add};
export function routeHints({name,product,use,before,route,questions,add}:Context){
  const facts=route?.facts;
  const ready=/^(即食|即食食品|直接食用|开袋即食|ready-to-eat|rte)$/i.test(use);
  const cook=/^(非即食|需烹饪后食用)/.test(use);
  const can=/罐头|罐藏/.test(product);
  const heated=facts?.已过病原降低步骤??(facts?.路线含病原降低步骤!==false&&before.some(x=>['加热/热处理','蒸制','油炸','杀菌'].includes(x??'')));
  const exposed=facts?.产品暴露于加工环境!==false;
  const hint=(description:string,why:string,type:HazardSuggestion['type']='BIOLOGICAL')=>add({type,description},`工艺线索 · ${name}：${why}。须由企业核实适用性及控制证据。`);
  switch(name){
    case '切割/切片':
      if(ready&&heated&&exposed&&/肉|鸡|鸭|火腿|香肠|熟食|水产|鱼/.test(product))hint('即食产品切分时单核细胞增生李斯特菌再污染','即食且上游有处理线索，核实熟区暴露、接触面及后续控制');
      break;
    case '装罐':if(can)hint('装量或排列影响热穿透导致微生物存活','核对容器、装量、产品状态和工艺确认范围');break;
    case '密封':hint('密封失效导致外界污染进入','核对容器与封口规格、完整性检查及异常处置');break;
    case '杀菌':
      if(can)hint('杀菌不足，商业无菌保障不足','核实产品是否按商业无菌设计及批准工艺与罐型的对应关系');
      else questions.push('请核实杀菌对象、方式、目标及确认资料，不能仅按名称推定为热加工或商业无菌。');break;
    case '成品入库':if(can)hint('罐体损伤失密后再污染','核查搬运损伤、异常罐隔离和放行记录');break;
    case '冷却':
      if(can&&before.includes('杀菌'))hint('冷却介质经密封缺陷引入再污染','核实杀菌后容器完整性和冷却介质卫生');
      else if(heated&&/肉|鸡|鸭|熟食|水产/.test(product))hint('熟制后冷却延误引起微生物增殖','核查冷却曲线、装载量与批次记录');break;
    case '冷藏运输':case '冷冻运输':hint('冷链失控、回温引起微生物增殖','核查运输时温记录、交接和异常批次范围');break;
    case '速冻':hint('冻结前滞留或冻结延迟引起微生物增殖','核查等待和冻结过程，不视冻结为杀灭步骤');break;
    case '成型':if(exposed)hint('成型时物料与接触面交叉污染','确认人员、模具及生熟分隔');break;
    case '贴标':
      if(cook)hint('非即食产品未提示充分加热造成误食风险','核实是否须加热、食用指引与实际控制设计');
      if(ready&&/生制|生馅/.test(product))questions.push('即食用途与生制描述可能冲突，请核实食用方式、工艺及标签依据。');break;
    case '筛分':hint('砂石等硬质异物残留','核实来料杂质、筛孔适用性及筛网完好性','PHYSICAL');break;
    case '蒸青':hint('蒸青后病原体存活','确认工艺目的，不能将品质处理直接视为病原控制');break;
    case '干燥':hint('干燥不足或回潮造成霉变及潜在毒素风险','核查水分活度、储存条件及相关霉菌风险');break;
    case '研磨':hint('磨件破损带入金属碎片','核实接触材质、磨损及后续异物控制','PHYSICAL');break;
    case '水处理':hint('用水处理失效或末端微生物污染','核查水源、用途、末端检测和维护履历');break;
    case '混合/调配':if(/饮料|果汁|乳品|液态/.test(product))hint('调配设备清洗剂残留','核实清洗程序、冲洗效果与投料前放行','CHEMICAL');break;
    case '包装':hint('包装材料破损或切边碎片混入','核查包材完整性及换卷清场','PHYSICAL');break;
  }
  return {can,heated,exposed,ready};
}
