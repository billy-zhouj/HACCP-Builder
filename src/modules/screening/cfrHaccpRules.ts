import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import knowledgeJson from './data/cfrHaccpKnowledge.json';

/**
 * 21 CFR Part 123 / 21 CFR Part 120 / 9 CFR Part 417 法规知识与初筛规则模块。
 *
 * 设计原则（与 m0b 同一严谨标准，但不改动哈希锁定的 src/lib 文件）：
 * - 条文英文标题与正文来自官方 eCFR XML 时点快照，按 SHA-256 与页码/条款号锁定；
 * - 所有规则仅作为“候选核查清单 + 已核实证据评估”，previewOnly=true，不替代监管/法律结论；
 * - 未经核实的事实（缺证据或 verified=false）一律返回 UNKNOWN，不据此判 PASS 也不判 FAIL；
 * - 9 CFR Part 417 在此提供独立的完整初筛规则集（原有 FSIS profile 只混配 416/417 少量条款）。
 */

export type CfrPartNumber = '123' | '120' | '417';
export type CfrProfileId = 'FDA_123' | 'FDA_120' | 'FSIS_417';

type SectionRow = {
  part: string;
  num: string;
  citation: string;
  subpart: string;
  subpartLabelZh: string;
  headingEn: string;
  headingZh: string;
  summaryZh: string;
  paragraphs: string[];
};
type PartMeta = {
  part: CfrPartNumber;
  key: CfrProfileId;
  cfrTitle: string;
  titleEn: string;
  titleZh: string;
  authority: string;
  url: string;
  sha256: string;
  snapshotDates: string[];
  captured: string;
  sourceFiles: string[];
  sectionCount: number;
};

const DATA = knowledgeJson as unknown as { version: string; note: string; parts: PartMeta[]; sections: SectionRow[] };
export const cfrKnowledgeMeta = { version: DATA.version, note: DATA.note };
export const cfrPartMetas = DATA.parts;
export const cfrSections = DATA.sections;

export const CFR_LEVEL: Record<CfrProfileId, string> = {
  FDA_123: '美国法规·水产品 HACCP（适用性须按产品与市场核实）',
  FDA_120: '美国法规·果汁 HACCP（适用性须按产品与市场核实）',
  FSIS_417: '美国法规·FSIS 肉禽 HACCP（仅适用 USDA 管辖官方企业）',
};

export const cfrProfileOptions: { id: CfrProfileId; part: CfrPartNumber; title: string; url: string; level: string; authority: string }[] =
  DATA.parts.map((p) => ({ id: p.key, part: p.part, title: p.titleZh, url: p.url, level: CFR_LEVEL[p.key], authority: p.authority }));

export function getCfrPartMeta(part: string): PartMeta | undefined {
  return DATA.parts.find((p) => p.part === part);
}
export function getCfrProfileMeta(id: CfrProfileId): PartMeta {
  const m = DATA.parts.find((p) => p.key === id);
  if (!m) throw Error(`未知法规 profile ${id}`);
  return m;
}

export function verifyCfrSnapshotHash(part: CfrPartNumber, asOf: string, dir = join(process.cwd(), 'benchmark/m0/sources')): boolean {
  const meta = getCfrPartMeta(part)!;
  if (!meta.snapshotDates.includes(asOf)) return false;
  try {
    const bytes = readFileSync(join(dir, `${part}-${asOf}.xml`));
    return createHash('sha256').update(bytes).digest('hex') === meta.sha256;
  } catch {
    return false;
  }
}

export type CfrEvidence = { value: boolean; anchor: string; verified: boolean };
export type CfrRuleContext = {
  scope: string;
  asOf: string;
  profile: CfrProfileId;
  edition: string;
  applicable?: CfrEvidence;
  versionEvidence?: CfrEvidence;
  complete?: boolean;
  facts?: Record<string, CfrEvidence | undefined>;
};
export type CfrRuleState = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_APPLICABLE';
export type CfrRule = {
  id: string;
  profile: CfrProfileId;
  section: string;
  clause: string;
  title: string;
  when: Record<string, boolean>;
  need: string[];
  hit: string;
  exception: string;
};

const rule = (
  id: string,
  profile: CfrProfileId,
  clause: string,
  title: string,
  when: Record<string, boolean>,
  need: string[],
  hit: string,
  exception: string,
): CfrRule => ({ id, profile, section: clause.replace(/^§/, '').split(/[(\s]/)[0].replace(/[–,].*$/, ''), clause, title, when, need, hit, exception });

export const cfrHaccpRules: CfrRule[] = [
  // ================= 21 CFR Part 123（水产品 HACCP） =================
  rule('SH-01', 'FDA_123', '§123.6(a)', '逐水产品危害分析与预防措施识别', {},
    ['对每种加工水产品开展危害分析', '识别可应用的预防控制措施', '危害分析涵盖厂内及厂外引入的危害'],
    '未对每种水产品开展危害分析，或未识别可应用的控制措施',
    '危害分析可委托他人代为完成，但企业仍承担实施责任'),
  rule('SH-02', 'FDA_123', '§123.6(b)(1)–(2)', '书面HACCP计划的场所与品种针对性', { '存在合理可预见危害': true },
    ['建立并实施书面HACCP计划', '计划对应具体加工场所', '计划对应具体水产品种类'],
    '存在合理可预见危害却无书面计划，或计划未对应具体场所/品种',
    '危害、CCP、关键限值及程序相同的品种或生产方式可合理合并列于同一计划'),
  rule('SH-03', 'FDA_123', '§123.6(c)(1)–(2)', '危害清单与关键控制点识别', { '有书面HACCP计划': true },
    ['列出合理可发生且需控制的危害清单', '针对已识别危害列出关键控制点', '对条文（i）–（ix）类危害因素作合理可发生性考虑（含寄生虫生食情形、药物残留、腐败、天然毒素等）'],
    '危害清单或CCP缺失，或未对条文列举危害因素作考虑',
    '考虑（i）–（ix）因素不等于全部判为显著危害，排除须有合理依据'),
  rule('SH-04', 'FDA_123', '§123.6(c)(3)–(7)', '计划监控/限值/纠偏/验证/记录五要素', { '有书面HACCP计划': true },
    ['列出各CCP关键限值', '列出各CCP监控程序及频率', '纳入按§123.7(b)制定的适用纠偏计划', '列出按§123.8(a)执行的验证程序及频率', '建立记录CCP监控实测值与观察值的记录系统'],
    '计划缺少关键限值、监控程序频率、纠偏计划、验证程序频率或实测记录安排中任一项',
    '卫生控制若已按§123.11(b)监控，可不重复列入HACCP计划'),
  rule('SH-05', 'FDA_123', '§123.6(d)', 'HACCP计划签署与日期要求', { '有书面HACCP计划': true },
    ['由现场最高负责人或更高层级主管签署', '签署注明日期', '初次接受、任何修改及按§123.8(a)(1)验证时均签署注明日期'],
    '计划未经规定人员签署确认，或修改/验证后未重新签署日期',
    '此处是法规对企业计划文本的责任签署要求；是否另设内部审批链由企业自定'),
  rule('SH-06', 'FDA_123', '§123.6(e)', 'Part 113/114产品肉毒毒素豁免边界', { '产品受Part113或114约束': true },
    ['仅豁免密封成品容器内肉毒毒素形成危害及其控制', '计划仍覆盖其他合理可预见危害'],
    '以Part113/114为由一并豁免了其他水产品危害',
    '仅针对密封容器内肉毒毒素形成一项可免列，其他危害不得豁免'),
  rule('SH-07', 'FDA_123', '§123.7(a)–(d)', '关键限值偏离纠正措施与记录', { '发生关键限值偏离': true },
    ['执行适用的书面纠偏计划或条文(c)款五步程序', '无适用计划时先隔离扣留受影响产品', '由有培训或经验人员评审受影响产品分销可接受性', '采取处置和原因纠正措施确保有害/掺假产品不入市', '由§123.10受训人员及时再评估计划是否需修改', '完整记录全部纠正措施'],
    '发生偏离未纠偏、未隔离评估受影响产品，或纠偏无记录',
    '五步程序针对无适用书面纠偏计划的情形；有适当书面计划时按(a)(1)执行'),
  rule('SH-08', 'FDA_123', '§123.8(a)(1)', 'HACCP计划变更与年度再评估', { '有书面HACCP计划': true },
    ['原料/配方/工艺/包装/用途等可能影响危害分析的变更发生时再评估计划', '至少每年再评估一次HACCP计划充分性'],
    '发生重大变更未再评估，或超过一年未做计划再评估',
    '再评估须覆盖条文列举的变更类型，不局限于配方变更'),
  rule('SH-09', 'FDA_123', '§123.8(a)(2)、(d)', '投诉审查、仪器校准与校准记录', { '有书面HACCP计划': true },
    ['审查消费者投诉是否涉及CCP失效或新CCP', '对过程监控仪器进行校准', '校准记录及定期成品/过程检测记录（如开展）按§123.9保存'],
    '无仪器校准或投诉审查机制，或校准无记录',
    '定期成品/过程检测条文为企业可选（at the option of the processor），未选本身不判不符合'),
  rule('SH-10', 'FDA_123', '§123.8(a)(3)', '受训人员1周内审核监控与纠偏记录', { '有书面HACCP计划': true },
    ['由§123.10受训人员审核CCP监控记录', '由§123.10受训人员审核纠偏措施记录', '审核在记录形成后1周内完成', '审核人签署并注明日期'],
    '监控或纠偏记录超过1周未审、未由合格人员审核或未签署日期',
    '校准与定期检测记录的审核时限见§123.8(a)(3)(iii)原文（条文与1周规定分开列示）'),
  rule('SH-11', 'FDA_123', '§123.9(a)–(b)', '记录要素与保存期限', { '有本部分要求记录': true },
    ['记录含企业名称与地点、活动日期和时间', '操作人员签名或姓名首字母', '适当处含产品标识与生产代码并实时填写', '冷藏产品记录至少保存1年，冷冻/保藏/货架稳定产品至少保存2年'],
    '记录要素缺失、非实时记录，或保存期限不足法定年限',
    '设备/工艺总体充分性的科学资料记录自对产品适用起至少保存2年'),
  rule('SH-12', 'FDA_123', '§123.10', '三类核心HACCP职能人员培训资质', {},
    ['制定HACCP计划由合格人员执行', '纠偏再评估/计划修改/验证再评估由合格人员执行', '§123.8(a)(3)记录审核由合格人员执行', '合格人员完成FDA认可标准课程或至少同等的水产品HACCP培训'],
    '三类核心职能交由未受相应培训人员独立执行',
    '合格人员不必为本企业在职员工（可外聘顾问/第三方）'),
  rule('SH-13', 'FDA_123', '§123.11(b)–(c)', '8类卫生条件监控、纠偏与卫生记录', { '适用Part123卫生监控': true },
    ['以足够频次监控8类卫生条件（水、接触面、交叉污染、洗手设施、污染物防护、有毒化合物、员工健康、虫害）', '不符合的条件及时纠正', '保存记录监控与纠正情况的卫生控制记录'],
    '8类卫生条件未监控、发现问题不及时纠正或无卫生记录',
    '§123.11(a)书面SSOP原文用should，但(b)监控、纠偏和(c)记录均为强制shall'),
  rule('SH-14', 'FDA_123', '§123.12(a)、(c)', '进口水产品进口商验证与英文记录', { '属于进口水产品进口商活动': true },
    ['凭有效MOU等效来源国采购，或实施书面进口验证程序', '验证程序列明产品规格与肯定性步骤（批次记录/证书/现场检查/英文计划保证书/定期检测等）', '以英文保存肯定性步骤实施与结果记录'],
    '进口水产品既无有效MOU依据又无书面验证与英文记录',
    '可委托胜任第三方协助或执行验证活动，责任主体仍为进口商'),
  rule('SH-15', 'FDA_123', '§123.28(b)–(d)', '生鲜双壳贝类来源水域与标签/来源记录', { '加工生鲜双壳贝类': true },
    ['仅加工来自贝类管制机构批准且未关闭采收水域的贝类', '带壳贝仅接收自合规持证采捕者或认证加工者', '每个带壳贝容器附标签（信息满足§1240.60(b)，散装可按条文用货运单证替代）并保存5项来源记录', '去壳贝容器标签符合§1240.60(c)并保存接收日期/数量类型/包装者及认证编号记录'],
    '双壳贝来自关闭或未批准水域，或标签与来源记录不符合本条要求',
    '本条针对不含杀灭病原体热处理步骤的生鲜/冷冻双壳贝加工（Subpart C）'),

  // ================= 21 CFR Part 120（果汁 HACCP） =================
  rule('JH-01', 'FDA_120', '§120.6(a)–(c)', '书面SSOP八要素、监控与记录', { '适用Part120果汁加工': true },
    ['建立并实施书面SSOP（条文为强制shall）', 'SSOP覆盖条文8类卫生条件', '以足够频次监控SSOP条件与实践', '及时纠正不符合条件并保存SSOP监控与纠偏记录'],
    '无书面SSOP、未监控8类卫生条件、未及时纠偏或无SSOP记录',
    '已按本条实施的卫生控制可不重复列入HACCP计划，但仍须执行本条'),
  rule('JH-02', 'FDA_120', '§120.7(a)(1)–(5)', '书面危害分析五要素', {},
    ['识别食品危害', '评价每项危害是否合理可发生', '识别可应用的控制措施', '审查现有工艺流程以确定是否需修改', '识别关键控制点'],
    '缺少书面危害分析，或五要素（识别/评价/措施/工艺审查/CCP）不完整',
    '书面危害分析对每种果汁均应编制，不以最终是否设CCP为前提'),
  rule('JH-03', 'FDA_120', '§120.7(b)–(c)', '危害分析来源范围与九类因素考虑', {},
    ['涵盖厂内及采收前/中/后厂外引入的食品危害', '由§120.13合格人员制定并受记录要求约束', '评价时考虑条文列举的九类因素（微生物、寄生虫、化学、非法农残、腐败、天然毒素、未批准添加剂、未声明过敏原、物理）'],
    '漏评厂外/采收后引入危害，或未考虑未声明过敏原等法定因素',
    '九类因素为考虑维度，并不要求九类全部判为合理可发生'),
  rule('JH-04', 'FDA_120', '§120.8(a)–(b)', '书面HACCP计划七项最低内容', { '存在合理可预见危害': true },
    ['制定并实施书面HACCP计划并对应具体场所和果汁类型', '列出需控制危害清单及对应CCP（含厂内、厂外引入）', '列出各CCP关键限值', '列出监控程序与频率', '纳入按§120.10(a)制定的纠偏计划', '列出§120.11验证与确认程序及频率', '提供记录CCP监控实测值的记录系统'],
    '有合理可预见危害却无书面计划，或计划七项内容缺项',
    '危害、CCP、限值及程序实质相同（法定特征除外）的果汁类型可合理合并计划'),
  rule('JH-05', 'FDA_120', '§120.10(a)–(c)', '关键限值偏离纠正措施', { '发生关键限值偏离': true },
    ['按适用书面纠偏计划或(b)款五步程序纠偏', '无适用计划时隔离扣留受影响产品', '由具备培训或经验人员评审产品分销可接受性', '处置产品并纠正原因确保问题产品不入市', '由§120.13受训人员及时验证并必要时修改计划', '完整记录全部纠正措施'],
    '关键限值偏离后未采取法定纠偏或未完整记录',
    '有条文(a)合适书面计划时按计划执行，否则执行五步程序'),
  rule('JH-06', 'FDA_120', '§120.11(a)(1)(i)–(iii)、(2)', '投诉审查、仪器校准与定期检测记录', { '有书面HACCP体系': true },
    ['审查消费者投诉与计划执行或新CCP的关联', '校准过程监控仪器', '对依赖柑橘果皮表面处理的工艺按§120.25实施成品检测', '校准及相关检测活动形成受§120.12约束的记录'],
    '未开展校准、未审查投诉，或柑橘表面处理企业未做规定成品检测',
    '非柑橘表面处理企业的定期成品/过程检测为可选项，柑橘果皮表面处理例外见§120.11(a)(1)(iii)'),
  rule('JH-07', 'FDA_120', '§120.11(a)(1)(iv)–(v)', '受训人员7日内审核记录与及时纠偏', { '有书面HACCP体系': true },
    ['由§120.13受训人员审核CCP监控记录', '由§120.13受训人员审核纠偏记录', '审核在记录形成后1周（7天）内完成', '审核人签署并注明日期', '验证（含投诉审查）显示需纠偏时立即执行§120.10程序'],
    '记录超7天未审、审核人无资质或未签署日期',
    '记录审核须确认完整性及数值在关键限值内、纠偏符合§120.10'),
  rule('JH-08', 'FDA_120', '§120.11(b)', 'HACCP计划确认（12个月/年度/变更）', { '有书面HACCP计划': true },
    ['实施后12个月内至少完成一次计划确认', '此后至少每年确认一次', '发生影响危害分析或计划的工艺变更时再确认', '由§120.13受训人员执行确认并在确认不充分时立即修改计划'],
    '计划未按期确认验证，或确认显示不充分却未及时修改',
    '条文用词 validation（确认计划充分性），与 ongoing verification（日常验证）区分'),
  rule('JH-09', 'FDA_120', '§120.12(a)–(c)', '果汁记录种类、要素与签署', { '有本部分要求记录': true },
    ['保存SSOP记录、书面危害分析与HACCP计划', '保存CCP监控实测值与纠偏记录及验证确认记录', '记录含名称地点、日期时间、签名首字母和实测观察值并实时填写', '危害分析与计划由现场最高负责人或更高主管签署并注明日期'],
    '缺少法定记录类别，或计划/危害分析未签署日期、记录未记实测值',
    '危害分析、计划与验证确认记录不要求精确到“时间（时刻）”，但仍需日期与签名'),
  rule('JH-10', 'FDA_120', '§120.12(d)(1)', '易腐/冷藏果汁记录保存期限', { '果汁属于易腐或冷藏产品': true },
    ['记录自制备之日起至少保存1年'],
    '易腐/冷藏果汁记录保存不足1年',
    '冷冻、保藏或货架稳定果汁适用另一条保存期规则'),
  rule('JH-11', 'FDA_120', '§120.12(d)(1)–(2)', '非冷藏果汁记录保存期与异地调取', { '果汁属于冷冻/保藏或货架稳定产品': true },
    ['记录保存2年或货架期（以较长者为准）', '满6个月异地存放的监控类记录能在要求后24小时内现场提供'],
    '非冷藏果汁记录未满2年或货架期即销毁，或异地记录无法24小时调取',
    '电子记录满足第11部分与现场可访问条件时视为现场记录'),
  rule('JH-12', 'FDA_120', '§120.13(a)–(b)', '果汁四项HACCP职能人员资格', {},
    ['危害分析由合格人员负责', 'HACCP计划制定由合格人员负责', '计划验证修改由合格人员负责', '记录审核由合格人员负责'],
    '四项法定职能交由不满足资格的人员负责',
    '除FDA认可等效课程培训外，条文明确允许凭具备同等知识水平的工作经验胜任；可为外部人员'),
  rule('JH-13', 'FDA_120', '§120.24(a)–(c)', '5-log病原菌削减与设施同一性', { '适用Part120果汁加工': true },
    ['HACCP计划包含持续达到至少5-log病原菌削减的控制措施', '在正常储存条件下整个产品货架期内维持削减效果', '削减处理直接作用于果汁（柑橘果皮表面处理按条文例外核实）', '5-log处理与最终包装在同一符合cGMP的生产设施内完成（豁免情形亦核对其条件）'],
    '果汁计划未实现5-log削减、削减未覆盖货架期，或跨设施违规分段处理',
    '受Part113/114约束或满足§120.24(a)(2)全程热处理稳定化/浓缩条件且将工艺副本列入书面危害分析的可豁免'),
  rule('JH-14', 'FDA_120', '§120.25(a)–(e)', '非全接触5-log工艺成品大肠杆菌验证', { '依赖未直接接触果汁的处理达到5-log': true },
    ['每生产1000加仑取20mL样（两个10mL子样），日产不足时不少于每5个生产工作日一次', '采用AOAC 992.30改良法等效方法检测生物1型大肠杆菌', '任一10mL子样阳性时审查监控记录并必要时纠偏', '7次检测中2次阳性时判定削减控制不足，立即改用替代工艺并全面审查、确认与纠偏'],
    '未按频次取样检测、检测阳性未审查纠偏，或7次中2次阳性后未立即改换工艺',
    '仅适用于依赖未直接接触果汁各部分的处理（如紫外线、部分表面/非接触工艺）达到5-log的企业'),
  rule('JH-15', 'FDA_120', '§120.14(a)、(c)', '进口果汁进口商验证与英文记录', { '属于进口果汁进口商活动': true },
    ['凭有效MOU等效来源国采购，或实施书面进口验证程序', '验证程序至少包含产品规格与肯定性步骤（HACCP/SSOP批次记录、政府或第三方证书、境外检查、英文危害分析与计划副本及保证书、定期检测等）', '以英文保存肯定性步骤实施与结果记录'],
    '进口果汁无MOU依据又无书面验证程序和英文记录',
    '可聘请胜任第三方协助验证；无等效保证的产品将被视为疑似掺假并拒绝入境'),

  // ================= 9 CFR Part 417（FSIS 肉禽 HACCP） =================
  rule('MH-01', 'FSIS_417', '§417.2(a)(1)、(3)', '肉禽危害分析覆盖阶段与十类因素', {},
    ['开展危害分析确定合理可预见食品安全危害并识别预防措施', '涵盖危害可能在生产、入厂前或入厂后出现的全部环节', '评估条文列举的十类危害因素（天然毒素、微生物、化学、农残、药残、人畜共患病、腐败、寄生虫、未批准添加剂、物理）'],
    '危害分析遗漏入厂前/后危害或十类因素中应评估项',
    '十类为条文提示因素，应逐项考虑但按证据确定是否适用'),
  rule('MH-02', 'FSIS_417', '§417.2(a)(2)', '工艺流程图与预期用途/消费者标识', {},
    ['编制描述企业各加工步骤和产品流向的流程图', '明确成品预期用途或消费人群'],
    '缺少工艺流程图，或未明确预期用途/消费者',
    '流程图应与实际加工步骤和产品流向一致'),
  rule('MH-03', 'FSIS_417', '§417.2(b)(1)–(3)', '按九类加工类别建立书面HACCP计划', { '存在合理可预见危害': true },
    ['制定并实施书面HACCP计划', '计划覆盖企业生产的每类产品', '按条文9类加工类别（屠宰各物种、碎/非碎生鲜、商业无菌、各热加工及非货架稳定类别等）归口管理'],
    '有合理可预见危害却无书面HACCP计划或漏覆盖某类产品',
    '同一加工类别内危害、CCP、限值及程序实质相同的产品可合并为一份计划；按Part431生产的商业无菌品微生物危害按(b)(3)处理'),
  rule('MH-04', 'FSIS_417', '§417.2(c)(1)–(2)', '计划危害清单与CCP设置', { '有书面HACCP计划': true },
    ['列出按危害分析确定需控制的食品安全危害', '针对每项已识别危害列出关键控制点', 'CCP考虑覆盖厂内引入及厂外（进厂前/中/后）引入危害'],
    '计划未列明危害清单，或未给出对应CCP',
    'CCP应同时关注企业环境内引入与厂外输入危害的控制'),
  rule('MH-05', 'FSIS_417', '§417.2(c)(3)', '关键限值须满足FSIS适用性能标准', { '有书面HACCP计划': true },
    ['列出每个CCP必须满足的关键限值', '关键限值设计确保满足FSIS适用的目标或性能标准及本编其他适用规定'],
    'CCP无关键限值，或限值低于/未对齐适用的FSIS性能标准',
    '不仅看企业自定数值，还须对照FSIS对具体产品/工艺规定的性能标准'),
  rule('MH-06', 'FSIS_417', '§417.2(c)(4)–(7)', '监控、纠偏、实测记录与验证四要素', { '有书面HACCP计划': true },
    ['列出监控程序及执行频率', '纳入按§417.3(a)制定的全部纠正措施', '建立记录CCP监控实测值与观察值的记录系统', '列出验证程序及其频率'],
    '计划缺少监控程序频率、纠偏内容、实测监控记录或验证安排',
    '四项须同时具备，缺一不可'),
  rule('MH-07', 'FSIS_417', '§417.2(d)', 'HACCP计划签署与再评估日期', { '有书面HACCP计划': true },
    ['由企业责任负责人签署（表示企业接受并实施计划）', '注明签署日期', '初次接受、任何修改及至少每年再评估（§417.4(a)(3)）时签署日期'],
    '计划未由负责人签署，或修改/年度再评估后未签注日期',
    '签署是法规明确的责任确认动作；系统不管理企业内部审批人链条'),
  rule('MH-08', 'FSIS_417', '§417.3(a)、(c)', '书面预设纠偏四目标与记录', { '发生关键限值偏离': true },
    ['执行计划中列明并指定责任人的纠正措施', '识别并消除偏离原因', '确保纠偏后CCP恢复受控', '建立防止再发措施', '确保偏离所致有害或掺假产品不进入市场', '完整记录全部纠正措施'],
    '发生关键限值偏离未执行计划纠偏、未落实四目标或无记录',
    '预设纠偏计划与未预见偏离程序分别核查'),
  rule('MH-09', 'FSIS_417', '§417.3(b)', '未预见偏离或新出现危害处置', { '发生计划未涵盖的偏离或新危害': true },
    ['隔离并扣留受影响产品直至满足评审与处置要求', '开展受影响产品分销可接受性评审', '必要时处置受影响产品确保有害/掺假品不入市', '由§417.7受训人员实施或获得再评估以判断是否纳入计划'],
    '出现计划外偏离时未隔离扣留或未评审直接放行',
    '只有在产品可接受性得到确认前持续扣留，不得边评估边放行'),
  rule('MH-10', 'FSIS_417', '§417.4(a)(1)–(2)', '初始确认与三类持续验证活动', { '有书面HACCP计划': true },
    ['完成危害分析与计划后开展初始确认以确定计划按预期运行', '初始确认期反复测试CCP/关键限值/监控/记录充分性', '持续验证包含监测仪器校准、直接观察监控与纠偏活动、审核§417.5(a)(3)记录'],
    '未开展初始确认，或持续验证缺校准/观察/记录审核',
    '初始确认时间窗口按条文(a)(1)原文执行，本模块不以企业自填完成替代验证证据'),
  rule('MH-11', 'FSIS_417', '§417.4(a)(3)(i)–(ii)', '年度及变更时再评估与理由记录', { '有书面HACCP计划': true },
    ['至少每年一次及发生可能影响危害分析或计划的变更时再评估计划充分性', '记录每次再评估，并记录修改或不修改HACCP计划的理由'],
    '超过一年未做再评估，或未记录维持原计划的评估理由',
    '决定不修改计划同样必须形成书面理由记录'),
  rule('MH-12', 'FSIS_417', '§417.5(a)–(c)', '记录种类、实时填写与装运前审查', {},
    ['保存书面危害分析及支撑文件、书面计划及CCP/关键限值决策与频率依据文件', '保存监控实测值/时间温度、校准、纠偏与验证程序记录', '记录在活动发生时实时填写并含日期时间及签名/首字母', '装运前审查该批相关记录完整性并确认关键限值均已满足及纠偏处置到位'],
    '装运前未审记录、记录非实时填写或缺少CCP支撑文件',
    '装运前记录审查是本部分区别于FDA两部的突出强制要求'),
  rule('MH-13', 'FSIS_417', '§417.5(e)(1)–(2)', '肉禽记录保存期与异地24小时调取', { '有§417.5(a)(3)记录': true },
    ['屠宰活动记录至少保存1年', '冷藏产品记录至少保存1年，冷冻/保藏/货架稳定产品至少保存2年', '满6个月后异地保存的记录能在FSIS员工要求后24小时内现场提供'],
    '保存期不足或异地存放无法在24小时内调取到现场',
    '异地存储最早可在监控记录形成满6个月后进行'),
  rule('MH-14', 'FSIS_417', '§417.7(a)–(b)', '计划制定与修改人员HACCP培训', {},
    ['制定HACCP计划由合格人员执行', '按§417.3再评估与修改计划由合格人员执行', '合格人员完成肉、禽或蛋制品七项HACCP原理应用课程（含制定特定产品HACCP计划实践环节）'],
    '计划制定/修改交由未受规定课程培训的人员执行',
    '完成课程者不必为本企业在职员工，可外聘合格人员'),
];

export type CfrEvaluation = {
  id: string;
  state: CfrRuleState;
  reason: string;
  clause: string;
  title: string;
  fields: string[];
  exception: string;
  hit: string;
  profile: CfrProfileId;
  basis: { title: string; level: string; url: string };
  scope: string;
  asOf: string;
  edition: string;
  previewOnly: true;
  anchors: string[];
};

const validEvidence = (e?: CfrEvidence) =>
  e && e.verified === true && e.anchor.trim() && typeof e.value === 'boolean' ? e.value : undefined;

export function evaluateCfrRule(
  id: string,
  ctx: CfrRuleContext,
  opts: { verifySnapshot?: (part: CfrPartNumber, asOf: string) => boolean } = {},
): CfrEvaluation {
  const r = cfrHaccpRules.find((x) => x.id === id);
  if (!r) throw Error(`未知 CFR 核对规则 ${id}`);
  const meta = getCfrProfileMeta(r.profile);
  const verifySnapshot = opts.verifySnapshot ?? verifyCfrSnapshotHash;
  const snapshotOk = verifySnapshot(meta.part, ctx.asOf);
  const build = (state: CfrRuleState, reason: string, fields: string[] = []): CfrEvaluation => ({
    id: r.id,
    state,
    reason,
    clause: r.clause,
    title: r.title,
    fields,
    exception: r.exception,
    hit: r.hit,
    profile: r.profile,
    basis: { title: meta.cfrTitle, level: CFR_LEVEL[r.profile], url: meta.url },
    scope: ctx.scope,
    asOf: ctx.asOf,
    edition: ctx.edition,
    previewOnly: true,
    anchors: [ctx.applicable, ctx.versionEvidence, ...Object.keys(r.when).map((k) => ctx.facts?.[k]), ...r.need.map((k) => ctx.facts?.[k])]
      .filter((e): e is CfrEvidence => validEvidence(e) !== undefined)
      .map((e) => e.anchor),
  });
  const dt = new Date(ctx.asOf);
  const expectedEdition = `${meta.cfrTitle} @ ${ctx.asOf}`;
  if (
    validEvidence(ctx.versionEvidence) !== true ||
    validEvidence(ctx.applicable) === undefined ||
    ctx.profile !== r.profile ||
    !ctx.scope.trim() ||
    ctx.edition !== expectedEdition ||
    !/^\d{4}-\d{2}-\d{2}$/.test(ctx.asOf) ||
    !Number.isFinite(dt.valueOf()) ||
    dt.toISOString().slice(0, 10) !== ctx.asOf
  ) {
    return build('UNKNOWN', 'RG-01：须先核定适用版本（21 CFR/9 CFR 对应 Part）、评价日期（限已存档快照时点）及范围适用性');
  }
  if (!snapshotOk) {
    return build('UNKNOWN', 'RG-02：该评价日期无对应官方存档快照，或存档原件哈希校验未通过');
  }
  if (validEvidence(ctx.applicable) === false) {
    return build('NOT_APPLICABLE', '已核实该企业/产品不在本 Part 适用范围内');
  }
  const get = (k: string) => validEvidence(ctx.facts?.[k]);
  const entries = Object.entries(r.when);
  const excluded = entries.filter(([k, v]) => get(k) !== undefined && get(k) !== v);
  if (excluded.length) return build('NOT_APPLICABLE', '已核实不触发本分支（不排除其他条款义务）', excluded.map(([k]) => k));
  const pendingGuards = entries.filter(([k]) => get(k) === undefined).map(([k]) => k);
  if (pendingGuards.length) return build('UNKNOWN', '触发条件待核（未核实前不作分支判断）', pendingGuards);
  const absent = r.need.filter((k) => get(k) === false);
  const missing = r.need.filter((k) => get(k) === undefined);
  if (ctx.complete !== true) return build('UNKNOWN', '资料范围未核全（仅作核对清单，不作结论）', [...absent, ...missing]);
  if (absent.length) return build('FAIL', `仅限已核实的否定项：${r.hit}`, absent);
  if (missing.length) return build('UNKNOWN', '补充证据（以下项目尚未取得已核实证据）', missing);
  return build('PASS', '仅限所列核查项均已取得已核实肯定证据');
}

export type CfrScreenContextInput = {
  market?: string;
  regime?: string;
  asOf?: string;
  scopeReason?: string;
};

const SEAFOOD_RE = /鱼|水产|虾|蟹|贝|牡蛎|蚝|贻贝|蛤|扇贝|海参|鱿鱼|章鱼|三文鱼|鲑鱼|金枪|鳕|鲈鱼|鲳|带鱼|海产|fish|seafood|shrimp|salmon|tuna|mollusc/i;
const JUICE_RE = /果汁|果蔬汁|鲜榨汁|柑橘汁|橙汁|苹果汁|葡萄汁|蔬菜汁|浓缩汁|果汁饮料|juice/i;
const MEAT_RE = /肉|禽|鸡|牛|猪|羊|火鸡|鸭|肉肠|火腿|培根|meat|poultry|beef|pork|chicken|turkey/i;

export function cfrProfileRelevance(
  profileId: CfrProfileId,
  scope: CfrScreenContextInput,
  productText: string,
): { relevant: boolean; applicabilityNote: string } {
  const usMarket = (scope.market ?? '').includes('美国市场');
  const regime = scope.regime ?? '';
  const nonUsNote = usMarket ? '' : '；注意：当前销售市场未选“美国市场”，本美国法规仅按显式选择作专项/对标核对，法定适用性须另行确认';
  if (regime === 'ALL') {
    return { relevant: true, applicabilityNote: `已选全部内置体系显式并行核对${nonUsNote}` };
  }
  if (profileId === 'FDA_123') {
    if (regime === 'FDA123') return { relevant: true, applicabilityNote: `已显式指定 21 CFR Part 123 核对${nonUsNote}` };
    const narrowedElsewhere = ['CXC', 'GB', 'FDA120', 'FSIS', 'FSIS417'].includes(regime);
    const hitProduct = SEAFOOD_RE.test(productText);
    const relevant = usMarket && hitProduct && !narrowedElsewhere;
    return {
      relevant,
      applicabilityNote: relevant
        ? '美国销售市场且产品识别为鱼类/水产类，自动纳入 Part 123 专项核对（是否与 21 CFR 117 重叠/豁免须按 §117.5 核实）'
        : '非自动匹配（需美国销售市场且产品为水产类，或在企业概况显式选择 21 CFR Part 123）',
    };
  }
  if (profileId === 'FDA_120') {
    if (regime === 'FDA120') return { relevant: true, applicabilityNote: `已显式指定 21 CFR Part 120 核对${nonUsNote}` };
    const narrowedElsewhere = ['CXC', 'GB', 'FDA123', 'FSIS', 'FSIS417'].includes(regime);
    const hitProduct = JUICE_RE.test(productText);
    const relevant = usMarket && hitProduct && !narrowedElsewhere;
    return {
      relevant,
      applicabilityNote: relevant
        ? '美国销售市场且产品识别为果汁/果蔬汁类，自动纳入 Part 120 专项核对（浓缩/饮料配料用途与豁免须按 §120.1 核实）'
        : '非自动匹配（需美国销售市场且产品为果汁类，或在企业概况显式选择 21 CFR Part 120）',
    };
  }
  if (regime === 'FSIS417') return { relevant: true, applicabilityNote: `已显式指定 9 CFR Part 417 专项核对${nonUsNote}` };
  const explicitFsIs = regime === 'FSIS' || regime === '分别核查 FDA 和 FSIS';
  if (explicitFsIs && usMarket) {
    return {
      relevant: true,
      applicabilityNote: `美国市场且监管范围选 FSIS 相关项，列出 Part 417 专项核对清单${nonUsNote}`,
    };
  }
  const autoMeat = usMarket && MEAT_RE.test(productText) && !regime;
  return {
    relevant: autoMeat,
    applicabilityNote: autoMeat
      ? '美国销售市场且产品识别为肉禽类、未指定监管细分，自动列出 Part 417 专项核对（仅当属于 USDA FSIS 官方管辖企业时法定适用；FDA 管辖肉类/野味等须核实）'
      : '非自动匹配（USDA 管辖肉禽企业在选 FSIS/全部体系或显式选 9 CFR Part 417 时列出）',
  };
}

export function buildCfrProfileSummaries(
  scope: CfrScreenContextInput,
  productText: string,
  snapshotCheck: (part: CfrPartNumber, asOf: string) => boolean = verifyCfrSnapshotHash,
) {
  return cfrProfileOptions.map((opt) => {
    const { relevant, applicabilityNote } = cfrProfileRelevance(opt.id, scope, productText);
    const meta = getCfrProfileMeta(opt.id);
    const rules = cfrHaccpRules.filter((r) => r.profile === opt.id);
    const asOf = scope.asOf ?? '';
    const snapChecked = relevant && meta.snapshotDates.includes(asOf);
    const hashOk = snapChecked ? snapshotCheck(meta.part, asOf) : false;
    const snapshotNote = !relevant
      ? '未纳入本产品的核对方向'
      : !asOf
        ? `未填评价日期，暂不能锁定法规时点快照（可用时点：${meta.snapshotDates.join(' / ')}）`
        : !meta.snapshotDates.includes(asOf)
          ? `填报评价日期 ${asOf} 不在本库已存档官方快照时点（${meta.snapshotDates.join(' / ')}）内，正式核对将按 RG-02 记为待补充依据`
          : hashOk
            ? `评价日期 ${asOf} 匹配官方 XML 快照，SHA-256 校验通过`
            : `评价日期 ${asOf} 对应快照文件缺失或哈希不匹配`;
    const checks = [
      `${snapshotNote}。${applicabilityNote}。本组共 ${rules.length} 项条款核查规则（previewOnly，未核实事实不作合规/违法结论）：`,
      ...rules.map(
        (r) =>
          `${r.clause} ${r.title}——需核：${r.need.slice(0, 3).join('、')}${r.need.length > 3 ? ` 等${r.need.length}项` : ''}${
            Object.keys(r.when).length ? `（前提：${Object.keys(r.when).join('、')}）` : ''
          }`,
      ),
    ];
    return { id: opt.id, title: opt.title, url: opt.url, level: opt.level, relevant, checks };
  });
}

export function searchCfrHaccpSections(opts: { part?: string; q?: string; limit?: number } = {}) {
  const part = opts.part && opts.part !== 'ALL' ? opts.part : undefined;
  const q = (opts.q ?? '').trim().toLowerCase();
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const filtered = DATA.sections.filter((s) => {
    if (part && s.part !== part) return false;
    if (!q) return true;
    const hay = `${s.citation} ${s.headingEn} ${s.headingZh} ${s.summaryZh} ${s.paragraphs.join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  return {
    total: filtered.length,
    items: filtered.slice(0, limit).map((s) => ({
      ...s,
      rules: cfrHaccpRules
        .filter((r) => r.profile === getCfrPartMeta(s.part)?.key && (s.num.startsWith(r.section + '.') || r.section.startsWith(s.num) || r.section === s.num))
        .map((r) => ({ id: r.id, clause: r.clause, title: r.title, need: r.need, hit: r.hit, exception: r.exception })),
    })),
  };
}
