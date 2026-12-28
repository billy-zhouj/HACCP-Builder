import type {references} from '@/lib/hazardKnowledge';
type Ref=keyof typeof references;
export type Entry={id:string;category:'生物'|'化学'|'物理';hazard:string;pathway:string;when:Record<string,boolean>;refs:Ref[];reason:string};
export const receivingRules:Entry[]=[];
function toxin(code:string,hazard:string,inputs:string[],both=true){
  inputs.forEach((name,i)=>receivingRules.push({id:`${code}-${i+1}`,category:'化学',hazard,pathway:'原料带入真菌毒素',
    when:{原料接收:true,[`原料:${name}`]:true},refs:both?['A1','C3']:['A1'],reason:`${name}与${hazard}有关联，核对产地、收获和储存资料。`}));
}
toxin('AF','黄曲霉毒素',['花生','干玉米','树坚果']);
toxin('AFS','黄曲霉毒素',['食用甜瓜籽','食用南瓜籽','食用葵花籽'],false);
toxin('OT','赭曲霉毒素',['咖啡','葡萄干','谷物籽粒']);
toxin('OTX','赭曲霉毒素',['可可','无花果干'],false);
toxin('FUM','伏马毒素',['干玉米']);
toxin('DON','脱氧雪腐镰刀菌烯醇',['小麦','大麦']);
toxin('PAT','展青霉素',['苹果']);
function meat(code:string,name:string,hazards:string[]){
  hazards.forEach((hazard,i)=>receivingRules.push({id:`${code}-${i+1}`,category:'生物',hazard,pathway:'生肉禽原料带入',
    when:{原料接收:true,[`原料:${name}`]:true},refs:['FS'],reason:`接收${name}时核对上游来源与供应商证据。`+(code==='PORK'&&i>0?'特别关注野生或非圈养来源，不据饲养方式直接排除。':'')}));
}
meat('BEEF','生牛肉含犊牛肉',['沙门氏菌','产志贺毒素大肠埃希氏菌']);
meat('BIRD','生禽肉',['沙门氏菌','弯曲菌']);
meat('PORK','生猪肉',['沙门氏菌','旋毛虫（Trichinella spiralis）','刚地弓形虫']);
meat('SHEEP','生绵羊肉或山羊肉',['沙门氏菌']);
