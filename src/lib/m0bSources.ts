// Node-only evidence registry. File hashes pin exact downloaded bytes, not legal approval.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const captured = '2026-12-18';
export const dates = ['2026-09-02', '2026-12-16'] as const;
const hashes = {
  117: '038d298d6659d35f1eb6106dc0c8cfe217396672b841a4969e58a910530a0b87',
  416: 'd64477071695e58ea078b728b7e8f3850a639243285148e93f29a00267d366c1',
  417: '1653a62b39fa418661f3b18d4f84dd0437476d4d1da46ffae976409d361448d5',
};
type Part = keyof typeof hashes;
type Key = Part | 'GB' | 'CXC';
export type Snapshot = {key: Key; file: string; url: string; sha256: string; asOf: string | null; captured: string};
export const snapshots: Snapshot[] = [
  {key:'GB',file:'GB.pdf',captured,asOf:null,
    url:'https://www.bzqc.gov.cn/file_bz/2/202605/20260512a587e01176ea4de098a67b46425d2431.pdf',
    sha256:'07ac0b616a8b4d6a426e039ed852f33fea1e8c67c3daac4600bc2a1031bf8209'},
  {key:'CXC',file:'CXC.pdf',captured,asOf:null,
    url:'https://www.fao.org/4/cc6125en/cc6125en.pdf',
    sha256:'dca3fb672451c875267a00bb110d29ba726ba4c6844408ca7774c5049a256248'},
  ...dates.flatMap(asOf => ([117,416,417] as const).map(key => ({
    key, captured, asOf, file:`${key}-${asOf}.xml`, sha256:hashes[key],
    url:`https://www.ecfr.gov/api/versioner/v1/full/${asOf}/title-${key===117?21:9}.xml?part=${key}`,
  }))),
];
export const archive = join(__dirname,'../../benchmark/m0/sources');
export function intact(s: Snapshot, dir = archive) {
  try {
    return createHash('sha256').update(readFileSync(join(dir,s.file))).digest('hex') === s.sha256;
  } catch { return false; }
}

// Physical PDF pages (cover = 1). XML locators are section numbers plus the rule's paragraph.
export const gbEffects = {
  '6.1.1': '应：危害分析、明确关键控制点并建立措施',
  '6.1.2': '鼓励：按HACCP原理建立体系；不作为认证义务',
  '6.1.3': '可参考：附录A为资料性，不单独判不符合',
  '8.1.1.3': '应：有效实施、及时验证、发现问题及时纠正并如实记录',
  '8.4.1': '应：培训食品生产人员及食品安全管理人员',
  '8.4.2': '鼓励建立制度；宜分析识别并记录；应避免不同致敏谱共线，难以避免时应清洁',
};
const locations: Record<string,[Key,string,string]> = {
  'HI-01':['GB','PDF 18','核查投入、外包、返工和循环等实际流程节点'],
  'HI-02':['GB','PDF 18','按步骤识别生物、化学、物理危害及产生、引入、控制、增强和来源'],
  'HI-03':['CXC','19.4、19.6 · PDF 42–43','实际步骤及全部相关投入'],
  'HI-04':['CXC','19.6 · PDF 43','危害应具体并说明来源或存在原因'],
  'HI-05':[117,'117.130','按食品类型考虑已知或合理可预见危害'],
  'HI-06':[117,'117.130','自然存在、无意引入、为经济利益故意引入'],
  'HI-07':[417,'417.2','覆盖入厂前、入厂时及入厂后'],
  'HI-08':[417,'417.2','十类提示用于建立候选清单，不默认适用'],
  'GB-01':['GB','PDF 8–9、16','仅6.1.1为本项判定依据'],
  'GB-02':['GB','PDF 12','实施、验证及记录'],
  'GB-03':['GB','PDF 13','两类人员培训'],
  'GB-04':['GB','PDF 13','8.4.2末句：难以避免时清洁'],
  'GB-05':['GB','PDF 12','发现问题后及时纠正及记录'],
  'GB-06':['GB','PDF 13','8.4.2末句：应避免共线'],
  'CX-01':['CXC','19.5 · PDF 42','各阶段和作业时段，必要时修正流程图'],
  'CX-02':['CXC','19.6–19.7 · PDF 43–45','全路径是项目推导；后续独立控制与多步必要组合分开核查'],
  'CX-03':['CXC','19.8–19.9 · PDF 45–46','科学确认限值、及时识别偏离'],
  'CX-04':['CXC','19.10 · PDF 46–47','恢复控制并隔离、评估和处置受影响产品'],
  'CX-05':['CXC','19.11.1–19.11.2、19.12 · PDF 47–49','计划确认、持续验证和文件记录'],
  'PC-01':[117,'117.130','无论结果均须书面分析'],
  'PC-02':[117,'117.130','评价无预防控制时的概率'],
  'PC-03':[117,'117.130','特定条件下评价环境病原体，不等同于一律要求环境监测'],
  'PC-04':[117,'117.130','牟利引入的可预见食品安全危害'],
  'FS-01':[417,'417.2','工序、流向及预期用途或消费者'],
  'FS-02':[417,'417.2','逐CCP核查计划内容'],
  'FS-03':[417,'417.3','预设纠偏；未覆盖偏离另看(b)'],
  'FS-04':[416,'416.13、416.16','每日监控及记录，采取纠偏时也须记录'],
  'FS-05':[416,'416.15','企业或FSIS判定可能失效即触发，不要求已有污染实证'],
};
export function provenance(id:string) {
  const row = locations[id];
  if (!row) throw Error(`未登记依据 ${id}`);
  const [key,locator,interpretation] = row;
  return {locator,interpretation, effects:key==='GB'?gbEffects:undefined,
    authority:key==='GB'?(id.startsWith('HI-')?'资料性附录对标，不独立判定违法':'国内标准限定要求'):key==='CXC'?'方法对标，非国内法定义务':'适用范围内美国法规',
    snapshots:snapshots.filter(s=>s.key===key)};
}
export function snapshotAt(id:string, day:string) {
  return provenance(id).snapshots.find(s => s.asOf === day ||
    (s.key==='GB' && day>='2026-09-02' && day<=captured) ||
    // Explicit 2022 method benchmark only; no claim of a legal effective date.
    (s.key==='CXC' && day>='2022-01-01' && day<=captured));
}
