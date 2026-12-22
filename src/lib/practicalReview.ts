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
  if(rule[0].test(v))return rule[1];
}
