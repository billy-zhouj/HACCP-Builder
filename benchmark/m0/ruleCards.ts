import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prompts} from '../../src/lib/hazardCoverage';
import {checks, identification, sources} from '../../src/lib/m0b';
// The approved evaluator consumes one point-bound finding, never global evidence.
export function checkEvidenceContract(rules:ReadonlyArray<{id:string;need:string[]}>){
 for(const rule of rules)if(rule.need.length!==1||!rule.need[0]?.trim())throw Error('识别规则须逐项绑定证据，当前单事实版本不可处理：'+rule.id);
}
checkEvidenceContract(identification);
import {provenance,snapshots} from '../../src/lib/m0bSources';

const docs=join(__dirname,'../../docs');
const design=readFileSync(join(docs,readdirSync(docs).find(x=>x.endsWith('-V2.1.md'))!),'utf8');
const rows=design.replace(/\r\n/g,'\n').split('\n').filter(s=>/^\| [A-Z]{2}-\d\d \|/.test(s));
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
export const designHash=sha(rows.join('\n'));
// CXC steps are technical context, never the source of a software constraint.
// ID, context, review mode, applicable object/evidence, hit, counterexample/exception
const examples=[
 ['IM-01','内部','自动','必要事实及锚点','关键字段无来源','可选备注空白'],
 ['IM-02','内部','自动','版次与工序实例','两次清洗无实例键','同名但按路线唯一配对'],
 ['DM-01','内部','自动','企业方法原题与路径','必答分支空白','已终止的未访分支留空'],
 ['DM-02','内部','自动','同版同输入复算记录','原判否而复算是','新旧方法结果不同不直接比较'],
 ['FA-01','步骤5','双审','流程版次与现场核查记录','改线后仅有旧图签字','仅更正错字且现场范围未变'],
 ['HA-01','步骤6','双审','逐步分析及判断支撑','完整分析遗漏返工投入','另有受控返工分析且已引用'],
 ['XC-01','步骤4–6','双审','同产品流程与分析表','活跃分支在分析表中缺失','别名经工序键确认一致'],
 ['XC-02','步骤8–9','自动','同一判据与规程','同一最低值分别规定≥与>且边界可达','操作目标严于关键限值而角色明确'],
 ['CT-01','步骤6–7','双审','显著危害与全路径措施','确认所有路线均无必要控制','本步非CCP而下游充分覆盖'],
 ['CT-02','步骤7','双审','下游责任与终点','仅称后段解决未定位','全部路线追至有效终点'],
 ['CT-03','步骤7','自动','下游有向责任边','甲乙互指且无终点','有终点的物料返工环不是责任环'],
 ['CT-04','18.1、步骤6','双审','依赖前提方案的危害','仅列卫生制度标题','有对应污染路径及有效性证据'],
 ['CT-05','步骤6–8','双审','联合措施与组合能力','组合必需的一环已取消','经确认的替代组合覆盖目标'],
 ['CP-01','步骤8–12','双审','已确定CCP的受控计划及附件','完整文件没有纠偏安排','纠偏在有效关联规程中'],
 ['OP-01','内部','双审','另有已核实OPRP义务及条款','适用文件要求行动准则但证实未设','只按Codex评价不推定OPRP义务'],
 ['EV-01','步骤11','双审','确认命题与支撑材料','只有日常检查未见能力依据','等效科学资料已确认适用'],
 ['EV-02','步骤11','双审','引用范围与工艺条件','文献明确排除当前包装','桥接证据另评而非改写原文'],
 ['RG-01','内部','双审','市场、活动与时点','专项豁免资格待证','适用条款与排除条件均已核实'],
 ['RV-01','18.1','双审','变更影响清单','配方变更仍沿用旧判断','无关排版修订'],
 ['AP-01','内部','自动','快照与授权记录','复核人为受限的同一编制人','角色独立且快照无阻断'],
 ['RG-02','内部','自动','评价基准及有效期','未来版与当前版混算','分别出具差距和现行评价'],
 ['OE-01','步骤12','自动','应有记录与批次','重复编号掩盖缺批','多次监测各有唯一活动键'],
 ['OE-02','步骤10–11','双审','实测和复发记录','已核实读数越界','只有设定值变化不能推定偏离'],
 ['IM-03','内部','自动','来源角色与采纳请求','示例行拟作本厂事实','示例只作教学展示'],
 ['IM-04','内部','自动','原件及解析结果','上标丢失改变数量级','经核实的等价单位转换'],
 ['IM-05','内部','自动','文件身份与生效范围','元数据主体与正文冲突待核','同名文件已按摘要和版次拆分'],
 ['XC-03','内部','双审','引用目标与原表','同编号指向两份有效规程','唯一有效版本可消歧'],
 ['HA-02','步骤2–6','双审','共用模块及适用例外','产品独有配料被共用表遗漏','独有差异已由专表覆盖'],
 ['RS-01','内部','自动','离散可达分值及区间','可达边界落在两档且无优先级','重叠仅发生在不可达分值'],
 ['RS-02','内部','自动','原标记与唯一复算等级','唯一高风险却标不显著且无例外','有效书面例外已核实'],
 ['DM-03','内部','自动','可达方法图','可达分支无出口','所有路径均终止'],
 ['CT-06','内部','双审','控制点身份与映射','同号跨产品误并','同一控制点分行列多项监控'],
 ['CL-01','步骤8','双审','组合判据及计时条件','保持时间未定义起点','被引用规程已明确起点'],
 ['CL-02','步骤8、11','双审','代理指标与目标关系','仅有设备参数无关联论证','适用关联研究已核实'],
 ['MO-01','步骤9','双审','每项监控活动','多项活动共用频次但归属不明','表头明确频次适用于全部行'],
 ['MO-02','步骤9','双审','读数对象与判据','用环境读数比产品判据且缺桥接','已确认代理测量有效'],
 ['RF-01','步骤12','双审','同批可关联表单集合','所有表均无必要观察栏','关联电子日志补足观察'],
 ['RF-02','步骤9、11–12','双审','测量角色与记录要求','校准值被当作产品实测','校准值仅供仪器核验'],
 ['AU-01','内部','双审','已批准抽样方案与执行记录','实抽少于方案下限','落在批准容差内']
] as const;
export const cards=examples.map(([id,context,mode,evidence,hit,exception])=>{
 const row=rows.find(r=>r.startsWith(`| ${id} |`));
 if(!row)throw Error(id);
 const [condition,action]=row.split('|').slice(2,4).map(x=>x.trim());
 return {id,condition,action,evidence,hit,exception,mode,basis:`V2.1 ${id}`,reference:context==='内部'?null:`${sources.CXC.title} ${context}`,methodSource:context==='内部'?null:{snapshot:snapshots.find(s=>s.key==='CXC'),locator:'18.1 PDF 39–40；步骤 n 对应 19.n，PDF 41–49',role:'技术背景，不替代项目判定依据'}};
});
const logicHash=sha(JSON.stringify(['m0b.ts','m0bSources.ts','hazardCoverage.ts'].map(file=>
  readFileSync(join(__dirname,'../../src/lib',file),'utf8').replace(/\r\n/g,'\n'))));
export const packet=[...cards,...checks.map(({id,profile,clause,when,need,hit,exception})=>({id,mode:'双审',basis:sources[profile],provenance:provenance(id),reviewPrompts:prompts[id as keyof typeof prompts],clause,when,need,hit,exception}))].map(card=>({card,hash:sha(JSON.stringify([designHash,card,logicHash]))}));
if(rows.length!==cards.length || new Set(packet.map(p=>p.card.id)).size!==packet.length || rows.some(row=>!cards.some(c=>row.startsWith(`| ${c.id} |`)))) throw Error('核定卡重复或与设计规则不匹配');
export type Review={hash:string;reviewer:string;reason:string;decision:'accept'|'reject';scope:string};
// Private review references only. A consistent ballot is not proof of authority.
export function reviewStatus(id:string,scope:string,votes:Review[]){
 const item=packet.find(x=>x.card.id===id);
 if(!item||typeof scope!=='string'||!scope.trim()||!Array.isArray(votes)||votes.some(v=>!v||v.hash!==item.hash||v.scope!==scope||typeof v.reason!=='string'||!v.reason.trim()||typeof v.reviewer!=='string'||!v.reviewer.trim()||!['accept','reject'].includes(v.decision))||new Set(votes.map(v=>v.reviewer.normalize('NFKC').trim().toLowerCase())).size!==votes.length)return 'INVALID';
 const min=item.card.mode==='双审'?2:1;
 if(votes.length<min)return 'PENDING';
 const required=min===2&&votes[0].decision!==votes[1].decision?3:min;
 if(votes.length<required)return 'ARBITRATION';
 if(votes.length!==required)return 'INVALID';
 return votes[required-1].decision==='accept'?'AWAITING_AUTHORIZATION':'REJECTED';
}
export const reviewBatch={
 id:'M0B-20261221-01',source:'M0-B候选规则67张_个人填报.xlsx',sheet:'个人填报',
 reviewer:'李工程师',date:'2026-12-21',decision:'accept',
 textHash:'e136ce03297265a68cfef3a819bac1aa8a07ce205a98a5f0f928e78a806ac29f',
 packetHash:'fdedb1c2e93bc8641a5373efe5c7a95e8f5464ade3ea4762e4cd268065347847'
} as const;
// The archived ballot covers exactly this ordered packet. Never rebase votes automatically.
export function reviewedRules(){
 const text=readFileSync(join(__dirname,'review-20261221.tsv'),'utf8').replace(/\r\n/g,'\n').trimEnd();
 if(sha(text)!==reviewBatch.textHash)throw Error('复核记录摘要不符');
 if(sha(JSON.stringify(packet.map(x=>[x.card.id,x.hash])))!==reviewBatch.packetHash)throw Error('复核版本不符，禁止沿用旧票');
 const lines=text.split('\n').slice(1);
 if(lines.length!==packet.length)throw Error('复核条数不符');
 return packet.map(({card,hash},i)=>{
  const [id,scope,reason,...extra]=lines[i].split('\t');
  if(id!==card.id||extra.length||!scope?.trim()||!reason?.trim())throw Error(`复核行异常 ${i+2}`);
  const vote:Review={hash,scope,reason,reviewer:reviewBatch.reviewer,decision:reviewBatch.decision};
  const gate=reviewStatus(id,scope,[vote]);
  if(gate==='INVALID')throw Error(`无效复核 ${id}`);
  return {id,row:i+2,mode:card.mode,vote,status:'REVIEWED',gate};
 });
}
// Separate from the original ballot: both subsequent decisions were reported in conversation.
export const authorization={
 id:'M0B-AUTH-20261221-01',batch:'M0B-20261221-01',date:'2026-12-21',
 packetHash:'fdedb1c2e93bc8641a5373efe5c7a95e8f5464ade3ea4762e4cd268065347847',
 textHash:'e136ce03297265a68cfef3a819bac1aa8a07ce205a98a5f0f928e78a806ac29f',
 first:'李工程师',second:'张工程师',approver:'项目负责人（本人）',
 source:'项目负责人在对话中确认独立二审全部同意并正式授权，非电子签名',
 decision:'approve',total:67,dual:52
} as const;
import {secondRows} from './baseline';
export function authorizedRules(){
 const a=authorization, rows=reviewedRules(), second=secondRows(a);
 if(second.length!==a.dual)throw Error('二审数量异常');
 if(a.batch!==reviewBatch.id||a.first!==reviewBatch.reviewer||a.packetHash!==reviewBatch.packetHash||a.textHash!==reviewBatch.textHash||a.decision!=='approve'||!a.approver.trim()||rows.length!==a.total||rows.filter(r=>r.mode==='双审').length!==a.dual)throw Error('授权批次或范围不符');
 return rows.map(r=>{
  const votes=[r.vote];
  if(r.mode==='双审'){
   const [id,hash,scope,reviewer,decision,reason,date,source]=second.shift()!;
   if(id!==r.id||reviewer!==a.second||date!==a.date||decision!=='accept'||!source)throw Error('二审范围或来源异常 '+r.id);
   votes.push({hash,scope,reviewer,decision,reason});
  }
  const reviewGate=reviewStatus(r.id,r.vote.scope,votes);
  if(reviewGate!=='AWAITING_AUTHORIZATION')throw Error(`未满足批准条件 ${r.id}`);
  return {id:r.id,row:r.row,mode:r.mode,votes,authorizationId:a.id,gate:'APPROVED' as const};
 });
}
if(require.main===module){
 const cardsOnly=process.argv.includes('--cards');
 const records=!cardsOnly||process.argv.includes('--require-approved')?authorizedRules():[];
 if(cardsOnly)console.log(JSON.stringify(packet,null,2));
 else {
  if(process.argv.includes('--reviews'))console.log(JSON.stringify({batch:reviewBatch,authorization,records},null,2));
  else console.log({design:cards.length,special:checks.length,reviewed:records.length,dual:records.filter(r=>r.votes.length===2).length,approved:records.filter(r=>r.gate==='APPROVED').length,designHash});
 }
 // authorizedRules throws on any missing or invalid approval.
}
