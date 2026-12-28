// Advisory only. A non-match does not establish that a control is adequate.
const rules: Record<string, [RegExp,string]> = {
  'criterion.value': [/^(正常即可|正常|合格|符合要求|符合标准|按规定|适量|无异常|达标|良好|视情况而定|OK)$/i,'判据无法独立判定：写明可测量或可观察的接受边界、适用条件及确认依据；引用标准时标明条款。'],
  'monitor.method': [/^(看一下|看看|观察一下|检查一下|按要求|检查|监控|注意观察|随便看看|按规定)$/,'监控方法不明确：写明检查位置、工具或比对依据，以及如何判别偏离。'],
  'monitor.frequency': [/^(偶尔|有时|经常|定期|不定期|随时|适时|必要时|视情况而定|按需|随机|按规定|适当|不定时)(检查|抽查|监控)?$/,'监控频率不可复现：明确触发时点或间隔，说明如何及时发现偏离、确定受影响批次。'],
  'monitor.owner': [/^(有人|相关人员|大家|专人)$/,'监控责任不明确：注明负责岗位及替岗安排。'],
  'monitor.forms': [/^(记录|有记录|做好记录)$/,'记录无法定位：注明表单名称或系统记录位置。'],
  'deviation.action': [/^(处理|及时处理|整改|纠正|按规定处理)$/,'纠偏内容笼统：说明恢复控制、受影响产品评估及处置记录。'],
  'verification.task': [/^(验证|定期验证|检查)$/,'验证安排不清：注明核查对象、方法、责任岗位及频率。']
};
export const hasPracticalRule=(field:string)=>Object.prototype.hasOwnProperty.call(rules,field);
export function practicalIssue(field:string,value?:string|null){
  const v=value?.normalize('NFKC').replace(/\s/g,'').replace(/[。.!;]+$/,'');
  const rule=hasPracticalRule(field)?rules[field]:undefined;
  if(!v||!rule)return;
  if(/^(待补充|待定|待填写|待确认|未填写|[-—]+)$/.test(v))return '该项仍为占位内容，请核对实际执行文件并补充。';
  if(rule[0].test(v)||vagueStatement(field,v))return rule[1];
}

// Match only entire statements: a concrete object, procedure reference or timing
// must not disappear merely because the sentence starts with an adverb.
function vagueStatement(field:string,v:string){
  if(v.length>40)return false;
  const rest=v.replace(/^(?:应当|应|必须|需要|须|确保|保持|做到|进行|及时|立即|认真|仔细|严格|适当(?=.)|妥善|定期|按时|不定期|随时|按情况|视情况|按需|按要求|按规定|加强|适时|尽快|按实际情况)+/,'');
  switch(field){
    case 'criterion.value':
      return /^(?:状态|情况|结果|产品)?(?:良好|适宜|适当|正常|合格|达标|没问题|无问题|无异常|正确|有效)(?:即可)?$/.test(rest)
        || /^(?:应当|应|须|必须|严格)?(?:按|依照|按照|符合|遵守|达到|满足|执行)(?:相关|有关|相应|规定的|企业|国家|现行)*(?:规定|标准|要求|规范)(?:执行|即可)?$/.test(v);
    case 'monitor.method': return /^(?:比对|检查|查看|核查|复核|确认|核实|注意|监控|检查确认|做|执行)(?:一下|即可)?$/.test(rest);
    case 'monitor.frequency': return /^(?:不定时|不定期|定期|随时|适时|偶尔|必要时|按需|视情况|经常|随机)(?:进行)?(?:巡查|检查|抽查|抽检|监测|核对|监控|记录|巡检)?$/.test(v);
    case 'deviation.action': return /^(?:处理|处置|解决|纠正|整改|调整|采取措施|跟进|改正)(?:问题|异常|即可)?$/.test(rest);
    case 'verification.task': return /^(?:管理|确认|核实|核查|检查|看看|验证|复查|抽查|复核|跟踪|监督)(?:一下|即可)?$/.test(rest);
    default:return false;
  }
}
