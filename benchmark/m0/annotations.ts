import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import manifest from '../samples/manifest.json';
import catalog from './catalog.json';

// Candidate annotations only. Never import these into the vote/admission channel.
export const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const samples = new Map(manifest.samples.map(s => [s.id, s]));
export const exposedHashes = new Set(manifest.samples.flatMap(s => Object.values(s.sha256)));
const checksums = (id: string) => {
  const sample = samples.get(id);
  if (!sample || !catalog.references.some(([key]) => key === id)) throw Error(`unknown source ${id}`);
  const sums: Record<string, string | undefined> = sample.sha256;
  const text = Object.keys(sums).find(k => /^text\.(txt|md)$/.test(k));
  if (!text || !sums[text] || !sums[sample.original]) throw Error(`no digest ${id}`);
  return {original: sample.original, sha256: sums[sample.original]!, text, textHash: sums[text]!, convertedHash: sums['converted.docx'] ?? null};
};
export function verifyCorpus(root = join(__dirname, '../samples')) {
  const docs = new Map<string, string[]>();
  let files = 0;
  for (const {id, sha256} of manifest.samples) {
    const meta = checksums(id);
    for (const [file, hash] of Object.entries(sha256)) {
      if (!/^[\w.-]+$/.test(file) || !/^[A-Z]+\d+$/.test(id)) throw Error('invalid corpus path');
      const raw = readFileSync(join(root, id, file));
      const data = file === meta.text ? raw.toString('utf8').replace(/\r\n/g, '\n') : raw;
      if (digest(data) !== hash) throw Error(`source changed: ${id}/${file}`);
      if (typeof data === 'string') docs.set(id, data.split('\n'));
      files++;
    }
  }
  if (docs.size !== 19 || files !== 40 || samples.size !== manifest.samples.length) throw Error('corpus size changed');
  return {files, docs};
}

// L = physical line in versioned text, C = 1-based grid column (including merged cells).
// All selectors check both the enclosing page/table and the expected text, not just an offset.
type Locator = {source:string; line:number; at:string; column:number; token:string};
const loc = (source:string, line:number, at:string, column:number, token:string):Locator => ({source,line,at,column,token});
export const refs = {
  edition: loc('CN04',12,'T1R2',2,'A/0'),
  fresh: loc('CN04',130,'T4R10',3,'茶鲜叶到货验收标准'),
  riskHeader: loc('CN04',272,'T10R3',4,'可能性'),
  sevHeader: loc('CN04',272,'T10R3',3,'严重性'),
  risk: loc('CN04',387,'T10R118',4,'很少'),
  severity: loc('CN04',387,'T10R118',3,'灾难性'),
  method: loc('FSIS03',1160,'P28',0,'NACMCF decision tree'),
  origin: loc('CN03',224,'T6R6',6,'后道配液工序（过滤）'),
  filter: loc('CN03',434,'T9R5',1,'称量/配液'),
  filterSpec: loc('CN03',434,'T9R5',3,'滤布完好'),
  group: loc('CN04',273,'T10R4',8,'后续蒸青、烘干、杀菌'),
  stageA: loc('CN04',431,'T12R4',1,'OPRP2'),
  stageB: loc('CN04',432,'T12R5',1,'OPRP3'),
  stageC: loc('CN04',420,'T11R3',8,'参数低于CL'),
  detector: loc('CN04',387,'T10R118',8,'成品100%过金探'),
  cutoff: loc('CN04',421,'T11R4',3,'≤'),
  detectorLog: loc('CN04',421,'T11R4',9,'金探验证记录'),
  sampling: loc('FSIS01',1027,'P17',5,'10 carcasses'),
  sampling2: loc('FSIS01',1027,'P17',5,'10 parts or giblets'),
  deviation: loc('CN04',473,'§11.4',0,'OPRP监控结果超出行动准则'),
  window: loc('CN02',404,'T9R5',9,'自上一次检测合格后'),
  releaseTitle: loc('CN04',474,'§11.4.4',0,'处置与放行授权'),
  release: loc('CN04',475,'§11.4.4',0,'品控部经理签字授权'),
  accept: loc('CN04',430,'T12R3',3,'选择合格的供应商'),
  docCheck: loc('CN04',430,'T12R3',6,'查验检测报告'),
  screen: loc('CN04',430,'T12R3',6,'农残快检'),
  seal: loc('CN02',404,'T9R5',5,'密封性'),
  acid1: loc('AFDO01',151,'T7R5',1,'CCP 2'),
  acid2: loc('AFDO01',152,'T7R6',1,'CCP 2'),
  acidLog: loc('AFDO01',151,'T7R5',4,'pH of finished product'),
  cool: loc('AFDO03',117,'T7R5',3,'Total time'),
  date: loc('AFDO03',118,'T7R6',3,'Product date has not expired'),
  label: loc('AFDO06',111,'T7R4',3,'present on label'),
  prompt: loc('AFDO06',111,'T7R4',8,'Who is responsible'),
  profile: loc('CN03',84,'T5R1',2,'鱼油软胶囊'),
  riskAlt: loc('CN03',221,'T6R3',3,'发生的可能性'),
  sevAlt: loc('CN03',221,'T6R3',4,'危害的严重性'),
};
export type Ref = keyof typeof refs;
export function position(k:Ref) {
  const a = refs[k];
  return `${a.source} ${a.at}${a.column ? 'C'+a.column : ''} · L${a.line}`;
}
export function resolveLocator(a:Locator, lines:string[]) {
  const text = lines[a.line-1];
  const fail = () => Error(`定位失败 ${a.source} ${a.at} L${a.line} C${a.column}`);
  if (!text) throw fail();
  const table = /^T(\d+)R(\d+)$/.exec(a.at);
  const prior = (pattern:RegExp) => lines.slice(0,a.line).reverse().find(s=>pattern.test(s));
  let selected = text;
  if (table) {
    if (prior(/^\[T\d+\]$/) !== `[T${table[1]}]` || !text.startsWith(`R${table[2]} [`)) throw fail();
    const cells:unknown = JSON.parse(text.slice(text.indexOf('[')));
    if (!Array.isArray(cells) || typeof cells[a.column-1] !== 'string') throw fail();
    selected = cells[a.column-1];
  } else if (a.at.startsWith('P')) {
    if (prior(/^<!-- page \d+ -->/) !== `<!-- page ${a.at.slice(1)} -->`) throw fail();
    if (a.column) selected = text.split('|')[a.column] ?? '';
  } else if (!a.at.startsWith('§') || !prior(new RegExp('^'+a.at.slice(1).replace(/\./g,'\\.')+'(?:\\.|\\s)'))) throw fail();
  if (!selected.replace(/<br\s*\/?>/gi,' ').replace(/\s+/g,' ').includes(a.token)) throw fail();
  return digest(selected);
}

// Explicitly separate the occurrence of a term from proof of the underlying claim.
type Mapping = {key:string; refs:Ref[]; hint:string; rule:string; question:string; kind:'DIRECT'|'BOUNDED'; value:string|string[]|null};
export const mappings:Mapping[] = [
  {key:'source.edition', refs:['edition'], hint:'文件受控版次',rule:'IM-02',kind:'DIRECT',value:'A/0',question:'核对签发状态和适用日期；不得借作方法版本。'},
  {key:'material.spec',refs:['fresh'],hint:'接收准则所指文件',rule:'IM-01',kind:'DIRECT',value:'茶鲜叶到货验收标准',question:'另取适用版次及受控验收文件，不把名称当作完整规格。'},
  {key:'hazard.likelihood',refs:['riskHeader','risk','riskAlt'],hint:'按本表表头映射可能性',rule:'RS-01',kind:'DIRECT',value:'很少',question:'CN03 是第3列而 CN04 是第4列；不得跨表按位置复制或换算。'},
  {key:'hazard.severity',refs:['sevHeader','severity','sevAlt'],hint:'按本表表头映射严重性',rule:'RS-01',kind:'DIRECT',value:'灾难性',question:'核对等级定义，不直接换成数值。'},
  {key:'method.version',refs:['method'],hint:'指南第28页指向附件5的 NACMCF 判定树',rule:'DM-01',kind:'BOUNDED',value:null,question:'仅按指南摘要与附件定位方法实例；独立版次及采用声明待补，禁止自动复算。'},
  {key:'control.terminal',refs:['origin','filter','filterSpec','profile'],hint:'鱼油验收引用后道配液过滤',rule:'CT-02',kind:'BOUNDED',value:'称量/配液（过滤）',question:'核对适用产品、路径和控制责任，不能外推七个产品。'},
  {key:'control.joint',refs:['group','stageA','stageB','stageC'],hint:'后续三项措施并列',rule:'CT-05',kind:'BOUNDED',value:['蒸青','烘干','杀菌'],question:'索取必要成员、别名对应和组合有效性依据；并列不是 AND 关系。'},
  {key:'criterion.operator',refs:['cutoff'],hint:'金探分项比较符',rule:'CL-01',kind:'DIRECT',value:'≤',question:'按对象保留各自的比较符、单位和原始精度。'},
  {key:'monitor.sample',refs:['sampling','sampling2'],hint:'监控方法栏抽样单位与数量',rule:'MO-01',kind:'DIRECT',value:['10 carcasses','10 parts or giblets'],question:'保留第二组的或关系，不能改成审核批次或三组各十件。'},
  {key:'deviation.trigger',refs:['deviation','accept'],hint:'行动准则偏离触发',rule:'OP-01',kind:'DIRECT',value:'OPRP监控结果超出行动准则',question:'关联适用的 OPRP 行动准则，不移作 CCP 限值。'},
  {key:'deviation.scope',refs:['window'],hint:'受影响产品边界',rule:'CP-01',kind:'DIRECT',value:'自上一次检测合格后的产品',question:'由记录确定实际受影响批次；不能直接等于当班。'},
  {key:'deviation.release',refs:['releaseTitle','release'],hint:'偏离期间产品的最终放行权限',rule:'AP-01',kind:'DIRECT',value:'品控部经理签字授权',question:'区别处置批准、产品放行、计划签批；不能推断实际已签字。'}
];
export const extraRows = () => mappings.map(m => {
  const source = refs[m.refs[0]].source;
  return {id:`${source}:V3:${m.key}`,source,family:catalog.references.find(r=>r[0]===source)![1],
    anchor:m.refs.map(position).join('；'),hint:m.hint,targets:[m.key],rule:m.rule,scenario:null,
    question:m.question,state:'PUBLIC_CANDIDATE',verified:false,decision:null,blindEligible:false};
});

type Relation = {
  id:string; source:string; product:string; step:string; hazard:string; measure:string;
  at:string; point:string; classification:string; criterion:string; activity:string;
  object:string; method:string; cadence:string; owner:string|null; record:string|null;
  anchors:Ref[]; mode:'local'|'downstream'|'joint-candidate'; note:string;
};
const local = (id:string, ref:Ref, product:string, step:string, hazard:string, measure:string,
  point:string, classification:string, criterion:string, activity:string, object:string, method:string,
  cadence:string, owner:string|null, record:string|null, note:string, more:Ref[]=[]): Relation =>
  ({id,source:refs[ref].source,product,step,hazard,measure,at:step,point,classification,criterion,activity,
    object,method,cadence,owner,record,anchors:[ref,...more],mode:'local',note});
const tea = '抹茶·适用批次待核';
const stages = [
  local('R01','stageA',tea,'蒸汽杀青','微生物危害','蒸汽杀青','OPRP2','OPRP','温度与时间行动准则','A1','温度和时间','仪表与计时记录','按表间隔','操作工、品控员','工序记录与点检','不补出原表未列的判据值'),
  local('R02','stageB',tea,'烘干','微生物危害','烘干控制','OPRP3','OPRP','温度和出料水分行动准则','A2','温度与水分','仪表与水分检测','按表间隔','操作工、品控员','工序和水分检测记录','只摘该行的一项危害'),
  local('R03','stageC',tea,'灭菌','微生物危害','过程参数控制','CCP1','CCP','过程参数判据','A3','过程参数','核对该行监控栏','开关机及定时','操作人员、品控员','灭菌记录表','与上游杀菌名称对应待核')
];
export const links: Relation[] = [
  ...stages,
  ...stages.map((r,i):Relation => ({...r,id:`R0${4+i}`,step:'原料验收（茶鲜叶/碾茶）',hazard:'来料微生物污染',mode:'joint-candidate',anchors:['group',...r.anchors],note:'G1 并列候选，未确认每条路线或必要性'})),
  local('R07','detector',tea,'金属检测','金属异物','金属检测与剔除','CCP2','CCP','分项灵敏度判据','A4','金探剔除有效性','测试块验证','开关机及定时','操作人员、品控员','金探验证记录','危害分析与监控表配对，需核对频次表达',['cutoff','detectorLog']),
  local('R08','docCheck',tea,'原料验收','农残、重金属等残留','供应商文件及报告审核','OPRP1','OPRP','合格检测报告','A5','检测报告','审查','按茶叶批次',null,'型式检验报告','共用岗位列不指派个人，只取茶叶范围',['accept']),
  local('R09','screen',tea,'原料验收','农残','快速筛查','OPRP1','OPRP','按批快检','A6','农残快检','审查快检结果','按茶叶批次',null,'农残快检结果','与报告审查分开；具体责任待分配',['accept']),
  {...local('R10','origin','鱼油软胶囊·候选','鱼油验收','金属等异物','过滤控制','配液过滤（本地键）','表头类别待核','滤布规格和完好性','A7','滤布','观察','每批','操作工','过滤记录','不借用溶胶行；不能自动判定 OPRP 或 CCP',['filter','filterSpec','profile']),at:'称量/配液',mode:'downstream'},
  local('R11','seal','花胶罐头','封口','微生物污染','密封控制','CCP2','CCP','卷边双指标','A8','密封性','卷边测微仪','开机、结束、过程间隔','封口操作人员','封口检测记录','隔离窗口须回查最近合格记录',['window']),
  ...(['acid1','acid2'] as const).map((ref,i)=>local(`R${12+i}`,ref,'酸化食品模板','Testing',i?'毒素形成':'病原危害','酸度核查','CCP 2','CCP','成品酸度判据','A9','成品酸度','仪器读数','每批','BPCS Certified Supervisor',null,'两条危害共用一个点，不能计为两个点',['acidLog'])),
  local('R14','cool','熟制冷却模板','Cooling','病原危害','分阶段冷却','CCP 2','CCP','阶段与累计时间','A10','冷却速率','内部温度监控','每批分时',null,null,'岗位是提示语，不填作人员'),
  local('R15','date','熟制冷却模板','Datemark expiration','病原危害','日期核对','CCP 3a','CCP','有效期判据','A11','标记日期','标签检查','每批',null,null,'日期判据不是温度'),
  local('R16','label','零售减氧包装模板','Product Labeling','病原危害','标签控制','CCP 1','CCP','标签信息完整','A12','标签内容','目视','每批',null,null,'责任栏提示语需核定',['prompt']),
  local('R17','sampling','家禽模型','入冷却前检查','污染相关危害','目视检查','CCP 1','CCP','可视清洁要求','A13','胴体、部件或内脏','目视抽样','查原表 Frequency 栏',null,null,'示例只截取监控抽样，不代替审核抽样',['sampling2'])
];
export function buildAnnotations(input = links, corpus = verifyCorpus()) {
  const anchors = Object.fromEntries(Object.entries(refs).map(([key,a])=>[key,{
    ...a,...checksums(a.source),cellHash:resolveLocator(a,corpus.docs.get(a.source)!)
  }]));
  const ids = new Set<string>(), edges = new Set<string>(), points = new Set<string>();
  const activities = new Map<string,string>();
  const relations = input.map(r=>{
    const revision=checksums(r.source).sha256;
    const pointKey=JSON.stringify([r.source,revision,r.product,r.at,r.point]);
    const edgeKey=JSON.stringify([pointKey,r.step,r.hazard,r.measure,r.criterion,r.activity]);
    const activityKey=JSON.stringify([pointKey,r.activity]);
    const definition=JSON.stringify([r.object,r.method,r.cadence,r.owner,r.record]);
    if (ids.has(r.id)||edges.has(edgeKey)||!r.anchors.length||r.anchors.some(k=>refs[k]?.source!==r.source)) throw Error('invalid edge '+r.id);
    if ([r.product,r.step,r.hazard,r.measure,r.at,r.point,r.classification,r.criterion,r.activity,r.object,r.method,r.cadence].some(x=>!x.trim())) throw Error('empty identity');
    if ((r.mode==='local')!==(r.step===r.at)) throw Error('invalid terminal');
    if (activities.has(activityKey)&&activities.get(activityKey)!==definition) throw Error('activity conflict');
    ids.add(r.id);edges.add(edgeKey);points.add(pointKey);activities.set(activityKey,definition);
    return {...r,revision,pointKey,activityKey,contentRole:r.source.startsWith('CN')?'plan_claim':'example',verified:false,decision:null};
  });
  const members=relations.filter(r=>r.mode==='joint-candidate');
  if (members.length!==3||new Set(members.map(r=>r.pointKey)).size!==3||members.some(r=>!r.anchors.includes('group')||!relations.some(a=>a.mode==='local'&&a.pointKey===r.pointKey))) throw Error('invalid group');
  return {schema:'m0.3',developmentOnly:true,blindEligible:false,reviewSignature:null,files:corpus.files,anchors,
    fields:mappings.map(m=>({...m,verified:false,decision:null})),relations,
    groups:[{id:'G1',members:members.map(r=>r.id),necessary:null,logic:null,adequacy:null}],
    counts:{anchors:Object.keys(anchors).length,sources:new Set(input.map(r=>r.source)).size,edges:edges.size,points:points.size,activities:activities.size}};
}
