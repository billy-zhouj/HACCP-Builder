// Build pinned full-text JSON for the FDA Fish and Fishery Products Hazards and Controls
// Guidance (June 2022 edition) from the locally archived, SHA-256 verified PDF text extract.
//
// The PDF and its text extract are local reference archives (see benchmark/m0/sources/.gitignore)
// and are not distributed with the repository. This script only reads them on a machine where the
// archive exists; the generated JSON in src/modules/knowledge/data/ is what ships with the app.
//
// FDA Website Policies: www.fda.gov contents are generally in the public domain unless otherwise
// noted. Source URL, edition date and SHA-256 are recorded for traceability.
//
// Usage: npx tsx scripts/build-seafood-guide-knowledge.ts
// Re-running against unmodified archive bytes must produce byte-identical output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { seafood, seafoodSections } from '../src/lib/seafoodGuide';

const ROOT = process.cwd();
const ARCHIVE = path.join(ROOT, 'benchmark', 'm0', 'sources');
const PDF_PATH = path.join(ARCHIVE, 'guide-Seafood-202206.pdf');
const TEXT_PATH = path.join(ARCHIVE, 'extract-Seafood', 'content.txt');
const OUT = path.join(ROOT, 'src', 'modules', 'knowledge', 'data', 'seafoodGuideKnowledge.json');

const GUIDE_URL =
  'https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-fish-and-fishery-products-hazards-and-controls';
const CAPTURED_ON = '2026-12-18';
const VERSION = 'fulltext 2026-12-31.1';

function sha256(buf: Buffer) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

if (!fs.existsSync(TEXT_PATH) || !fs.existsSync(PDF_PATH)) {
  throw new Error(
    '未找到本机水产品指南档案（guide-Seafood-202206.pdf 与 extract-Seafood/content.txt）；本脚本只用于从已核验档案重建 JSON，请先恢复 benchmark/m0/sources 档案。',
  );
}

const pdfBuf = fs.readFileSync(PDF_PATH);
if (sha256(pdfBuf) !== seafood.sha256) {
  throw new Error(`水产品指南 PDF SHA-256 mismatch: expected ${seafood.sha256}, got ${sha256(pdfBuf)}`);
}
const textBuf = fs.readFileSync(TEXT_PATH);
if (sha256(textBuf) !== seafood.textHash) {
  throw new Error(`水产品指南文本摘要 mismatch: expected ${seafood.textHash}, got ${sha256(textBuf)}`);
}

const rawPages = textBuf.toString('utf8').split('\f');
if (rawPages.length !== 553) throw new Error(`分页异常：expected 553 pages, got ${rawPages.length}`);

type UnitMeta = {
  titleEn: string;
  titleZh: string;
  shortLabelZh: string;
  methodNoteZh: string;
  keywordsZh: string[];
  cfrAnchors: string[];
};

const UNIT_META: Record<string, UnitMeta> = {
  INTRO: {
    titleEn: 'Fish and Fishery Products Hazards and Controls Guidance, June 2022 Edition — Front Matter and Introduction',
    titleZh: '封面、目录、导言与修订说明',
    shortLabelZh: '导言与目录',
    methodNoteZh: '说明本指南的定位（FDA 当前观点、非约束性、可采用替代方法）、第四版修订沿革以及与 21 CFR 123 / 1240.60 的关系；目录给出各章页码。',
    keywordsZh: ['水产品指南', 'FDA 水产品指南', 'Seafood HACCP', '第四版', '修订说明', '目录', '2022', '一般信息'],
    cfrAnchors: ['123.5', '123.6'],
  },
  C1: {
    titleEn: 'Chapter 1: General Information',
    titleZh: '第 1 章 一般信息',
    shortLabelZh: '第 1 章 一般信息',
    methodNoteZh: '指南的法律性质与使用方式（不创设权利、不约束 FDA 或公众）、第四版修订内容，以及向 FDA 提交意见的途径。',
    keywordsZh: ['一般信息', '指南定位', '非约束性', '第四版', '修订说明', 'General Information'],
    cfrAnchors: ['123.5'],
  },
  C2: {
    titleEn: 'Chapter 2: Conducting a Hazard Analysis and Developing a HACCP Plan',
    titleZh: '第 2 章 危害分析与 HACCP 计划的制定',
    shortLabelZh: '第 2 章 危害分析与 HACCP 计划',
    methodNoteZh: '按 18 个步骤讲解危害分析、潜在危害识别、显著性判断、CCP 确定、关键限值、监控、纠偏、验证、记录与表单填写。',
    keywordsZh: ['危害分析', 'HACCP 计划', '18 个步骤', '显著危害', '关键控制点', 'CCP', '监控', '纠偏', '验证', '记录', 'HACCP plan', 'hazard analysis'],
    cfrAnchors: ['123.6', '123.7', '123.8', '123.9', '123.10'],
  },
  C3: {
    titleEn: 'Chapter 3: Potential Species-Related and Process-Related Hazards',
    titleZh: '第 3 章 物种相关与工艺相关潜在危害',
    shortLabelZh: '第 3 章 物种与工艺潜在危害',
    methodNoteZh: '介绍表 3-1 物种替代、表 3-2 脊椎动物、表 3-3 无脊椎动物、表 3-4 加工/包装相关危害的查表与判断方法；逐行标记见本库“水产品物种矩阵”。',
    keywordsZh: ['潜在危害', '物种相关危害', '工艺相关危害', '表 3-2', '表 3-3', '表 3-4', '物种替代', '风险提示', 'potential hazards'],
    cfrAnchors: ['123.6'],
  },
  C4: {
    titleEn: 'Chapter 4: Pathogens From the Harvest Area',
    titleZh: '第 4 章 捕捞或采收水域病原体',
    shortLabelZh: '第 4 章 捕捞/采收水域病原体',
    methodNoteZh: '天然存在于捕捞或养殖水域的细菌与病毒（副溶血性弧菌、创伤弧菌、霍乱弧菌、诺如病毒、甲型肝炎病毒等）的来源、相关贝类与鱼种、控制策略（源头、加热、冷冻、批批检测等）与 CCP 示例。',
    keywordsZh: ['病原体', '捕捞水域', '采收水域', '副溶血性弧菌', '创伤弧菌', '霍乱弧菌', '诺如病毒', '甲型肝炎', '牡蛎', '双壳贝类', 'harvest area', 'Vibrio', 'Norovirus'],
    cfrAnchors: ['123.6', '123.20', '123.28'],
  },
  C5: {
    titleEn: 'Chapter 5: Parasites',
    titleZh: '第 5 章 寄生虫',
    shortLabelZh: '第 5 章 寄生虫',
    methodNoteZh: '海产品寄生虫（线虫、绦虫、吸虫等）的风险、相关鱼种与预期用途判断，以及经充分加热或规定的冷冻温度-时间组合杀灭寄生虫的控制方案与 CCP 示例。',
    keywordsZh: ['寄生虫', '异尖线虫', '线虫', '绦虫', '吸虫', '冷冻灭活', '生食', 'parasite', 'Anisakis'],
    cfrAnchors: ['123.6'],
  },
  C6: {
    titleEn: 'Chapter 6: Natural Toxins',
    titleZh: '第 6 章 天然毒素',
    shortLabelZh: '第 6 章 天然毒素',
    methodNoteZh: '贝类毒素（PSP、DSP、ASP、NSP 等）、河豚毒素、西加鱼毒、蛇鲭毒素等的来源、相关物种与采收/采购控制策略及 CCP 示例。',
    keywordsZh: ['天然毒素', '贝类毒素', '麻痹性贝类中毒', '腹泻性贝类中毒', '遗忘性贝类中毒', '神经性贝类中毒', '河豚毒素', '西加毒素', '雪卡毒素', 'tetrodotoxin', 'ciguatoxin', 'saxitoxin', 'domoic acid', 'okadaic acid'],
    cfrAnchors: ['123.6', '123.20', '123.28'],
  },
  C7: {
    titleEn: 'Chapter 7: Scombrotoxin (Histamine) Formation',
    titleZh: '第 7 章 组胺（鲭亚目毒素）形成',
    shortLabelZh: '第 7 章 组胺形成',
    methodNoteZh: '鲭鱼、金枪鱼、马鲛、鲯鳅等游离组氨酸高的鱼类在温度失控下生成组胺的风险、易混淆鱼种核实，以及捕捞/接收/加工的时间和温度控制与 CCP 示例。',
    keywordsZh: ['组胺', '组胺形成', '鲭鱼', '金枪鱼', '马鲛鱼', '沙丁鱼', '鲭亚目毒素', '游离组氨酸', 'scombrotoxin', 'histamine', 'scombroid'],
    cfrAnchors: ['123.6'],
  },
  C8: {
    titleEn: 'Chapter 8: Other Decomposition-Related Hazards',
    titleZh: '第 8 章 其他腐败相关危害',
    shortLabelZh: '第 8 章 其他腐败相关危害',
    methodNoteZh: '组胺以外与腐败分解相关的潜在化学危害（如其他生物胺、分解产物）及判断与核实思路。',
    keywordsZh: ['腐败', '分解', '腐败相关危害', '生物胺', 'decomposition', '其他腐败'],
    cfrAnchors: ['123.6'],
  },
  C9: {
    titleEn: 'Chapter 9: Environmental Chemical Contaminants Including Pesticides',
    titleZh: '第 9 章 环境化学污染物（含农药）',
    shortLabelZh: '第 9 章 环境化学污染物及农药',
    methodNoteZh: '重金属、农药、工业化学品（PCB、二噁英等）在捕捞与养殖水产品中的来源、风险物种与产地、养殖场和饲料核查，以及加工控制与 CCP 示例。',
    keywordsZh: ['环境化学污染物', '农药残留', '重金属', '汞', '镉', '铅', '砷', '多氯联苯', '二噁英', '工业化学品', 'pesticides', 'environmental chemical contaminants', 'PCBs', 'heavy metals'],
    cfrAnchors: ['123.6'],
  },
  C10: {
    titleEn: 'Chapter 10: Methylmercury',
    titleZh: '第 10 章 甲基汞',
    shortLabelZh: '第 10 章 甲基汞',
    methodNoteZh: '甲基汞高风险大型掠食性海鱼（鲨鱼、剑鱼、方头鱼、大耳马鲛等）的物种识别、产地与采购控制及消费者信息；与第 9 章一般环境污染物区分。',
    keywordsZh: ['甲基汞', '汞', '甲基汞风险', '鲨鱼', '剑鱼', '方头鱼', '大耳马鲛', '掠食性鱼类', 'methylmercury'],
    cfrAnchors: ['123.6'],
  },
  C11: {
    titleEn: 'Chapter 11: Aquaculture Drugs',
    titleZh: '第 11 章 水产养殖用药',
    shortLabelZh: '第 11 章 水产养殖用药',
    methodNoteZh: '水产养殖用药（已批准、超标签使用、未批准药物）残留风险，养殖场审核、药物使用记录与供应商核实、检测策略及 CCP 示例；须区分野生捕捞与养殖来源。',
    keywordsZh: ['水产养殖用药', '养殖用药', '兽药残留', '动物药', '氯霉素', '硝基呋喃', '孔雀石绿', '氟喹诺酮', '磺胺', 'aquaculture drugs', 'animal drugs', 'chloramphenicol', 'nitrofuran', 'malachite green'],
    cfrAnchors: ['123.6'],
  },
  C12: {
    titleEn: 'Chapter 12: Pathogenic Bacteria Growth and Toxin Formation (Other Than Clostridium botulinum) as a Result of Time and Temperature Abuse',
    titleZh: '第 12 章 时间温度失控导致的致病菌生长与产毒（肉毒梭菌除外）',
    shortLabelZh: '第 12 章 时间温度失控',
    methodNoteZh: '除肉毒梭菌毒素外，因时间-温度失控导致的致病菌生长或产毒（组胺、金黄色葡萄球菌毒素、蜡样芽孢杆菌毒素等）的条件、监控、纠偏与 CCP 示例。',
    keywordsZh: ['时间温度失控', '时间-温度', '致病菌生长', '产毒', '组胺', '金黄色葡萄球菌', '蜡样芽孢杆菌', '冷却', '冷藏', 'temperature abuse', 'pathogenic bacteria growth'],
    cfrAnchors: ['123.6'],
  },
  C13: {
    titleEn: 'Chapter 13: Clostridium botulinum Toxin Formation',
    titleZh: '第 13 章 肉毒梭菌毒素形成',
    shortLabelZh: '第 13 章 肉毒梭菌毒素',
    methodNoteZh: '低氧包装（真空、气调等）、盐渍、发酵、熏制等条件下肉毒梭菌生长产毒的风险，以及水分活度、盐度、酸度、温度与热处理屏障设计。',
    keywordsZh: ['肉毒毒素', '肉毒梭菌', '肉毒梭菌毒素', '真空包装', '低氧包装', '气调包装', '盐渍', '发酵', '熏制', '水分活度', 'Clostridium botulinum', 'botulinum toxin'],
    cfrAnchors: ['123.6', '123.15', '123.16'],
  },
  C14: {
    titleEn: 'Chapter 14: Pathogenic Bacteria Growth and Toxin Formation as a Result of Inadequate Drying',
    titleZh: '第 14 章 干燥不足导致的致病菌生长与产毒',
    shortLabelZh: '第 14 章 干燥不足',
    methodNoteZh: '盐渍、风干、干燥水产品因水分活度控制不足导致致病菌生长或产毒的风险，以及干燥方式、水分活度监控与 CCP 示例。',
    keywordsZh: ['干燥不足', '干燥', '脱水', '盐渍', '腌制', '水分活度', '水活度', '金黄色葡萄球菌', 'inadequate drying', 'S. aureus'],
    cfrAnchors: ['123.6', '123.15', '123.16'],
  },
  C15: {
    titleEn: 'Chapter 15: Staphylococcus aureus Toxin Formation in Hydrated Batter Mixes',
    titleZh: '第 15 章 水合面糊中金黄色葡萄球菌毒素形成',
    shortLabelZh: '第 15 章 水合面糊金葡毒素',
    methodNoteZh: '裹粉、面糊、面包糠混合物在常温停滞时金黄色葡萄球菌生长产毒的风险，以及面糊温度、时间、pH 与水分控制及 CCP 示例。',
    keywordsZh: ['水合面糊', '面糊', '裹粉', '裹浆', '面包糠', '金黄色葡萄球菌', '肠毒素', 'batter', 'Staphylococcus aureus'],
    cfrAnchors: ['123.6'],
  },
  C16: {
    titleEn: 'Chapter 16: Pathogenic Bacteria Survival Through Cooking or Pasteurization',
    titleZh: '第 16 章 蒸煮或巴氏杀菌后致病菌存活',
    shortLabelZh: '第 16 章 蒸煮/巴氏杀菌后存活',
    methodNoteZh: '热加工（蒸煮、巴氏杀菌、热熏等）后致病菌存活风险、热处理有效性验证（温度、时间、穿透）与 CCP 示例。',
    keywordsZh: ['蒸煮', '巴氏杀菌', '热加工', '杀菌不足', '致病菌存活', '李斯特菌', '热穿透', 'cooking', 'pasteurization'],
    cfrAnchors: ['123.6', '123.15', '123.16'],
  },
  C17: {
    titleEn: 'Chapter 17: Pathogenic Bacteria Survival Through Processes Designed to Retain Raw Product Characteristics',
    titleZh: '第 17 章 保持生鲜特性的工艺后致病菌存活',
    shortLabelZh: '第 17 章 生鲜特性工艺后存活',
    methodNoteZh: '采用冷烟熏、超高压、腌制、酸渍、低温保鲜等旨在保持生鲜特性的工艺后，致病菌仍可能存活的评估与控制。',
    keywordsZh: ['生鲜特性', '冷烟熏', '超高压', '腌制', '酸渍', '低温保鲜', '致病菌存活', 'raw product characteristics'],
    cfrAnchors: ['123.6'],
  },
  C18: {
    titleEn: 'Chapter 18: Introduction of Pathogenic Bacteria After Pasteurization and Specialized Cooking Processes',
    titleZh: '第 18 章 巴氏杀菌或特殊蒸煮后致病菌再污染',
    shortLabelZh: '第 18 章 杀菌后致病菌再污染',
    methodNoteZh: '热处理后熟制品因暴露于环境、人员、设备或后添加配料而再污染（单核细胞增生李斯特菌、沙门氏菌等）的风险，以及卫生控制与 CCP/SSOP 衔接。',
    keywordsZh: ['再污染', '杀菌后污染', '巴氏杀菌后', '熟制品', '单核细胞增生李斯特菌', '李斯特菌', '环境监控', 'recontamination', 'Listeria'],
    cfrAnchors: ['123.6', '123.11'],
  },
  C19: {
    titleEn: 'Chapter 19: Undeclared Major Food Allergens and Food Intolerance Substances',
    titleZh: '第 19 章 未声明的主要食品过敏原及不耐受物质',
    shortLabelZh: '第 19 章 过敏原与不耐受物质',
    methodNoteZh: 'FALCPA 主要过敏原（鱼、甲壳类、蛋、奶、花生、坚果、大豆、小麦等）及亚硫酸盐等不耐受物质的标签声明、交叉接触评估与供应链核实。',
    keywordsZh: ['过敏原', '食品过敏原', '甲壳类', '鱼类', '过敏原标识', '交叉接触', '亚硫酸盐', 'FALCPA', 'allergen', 'undeclared allergen'],
    cfrAnchors: ['123.6', '123.11'],
  },
  C20: {
    titleEn: 'Chapter 20: Metal Inclusion',
    titleZh: '第 20 章 金属异物',
    shortLabelZh: '第 20 章 金属异物',
    methodNoteZh: '加工设备磨损或断裂等导致的金属碎片来源、金属探测或筛分控制、设备维护与 CCP 示例。',
    keywordsZh: ['金属异物', '金属碎片', '金属探测', '金检', '筛网', '设备磨损', 'metal inclusion'],
    cfrAnchors: ['123.6'],
  },
  C21: {
    titleEn: 'Chapter 21: Glass Inclusion',
    titleZh: '第 21 章 玻璃异物',
    shortLabelZh: '第 21 章 玻璃异物',
    methodNoteZh: '玻璃容器、灯具或仪表破损导致玻璃碎片混入的来源、玻璃管理制度以及检测/剔除措施。',
    keywordsZh: ['玻璃异物', '玻璃碎片', '玻璃管理', '玻璃破损', 'glass inclusion'],
    cfrAnchors: ['123.6'],
  },
  A1: {
    titleEn: 'Appendix 1: Forms',
    titleZh: '附录 1 表单',
    shortLabelZh: '附录 1 表单',
    methodNoteZh: '危害分析工作表（Hazard Analysis Worksheet）与 HACCP 计划表（HACCP Plan Form）模板，供企业按 21 CFR 123.6 建立书面计划。',
    keywordsZh: ['表单', '危害分析工作表', 'HACCP 计划表', 'HACCP Plan Form', '模板', '记录'],
    cfrAnchors: ['123.6', '123.9'],
  },
  A2: {
    titleEn: 'Appendix 2: Product Flow Diagram - Example',
    titleZh: '附录 2 产品流程图示例',
    shortLabelZh: '附录 2 产品流程图示例',
    methodNoteZh: '产品流程图示意的文本提取（图形/线条内容可能不完整，请对照官方 PDF），用于步骤顺序、工艺描述与现场核实的起点。',
    keywordsZh: ['流程图', '工艺流程', '产品流程图', 'flow diagram', '示例'],
    cfrAnchors: ['123.6'],
  },
  A3: {
    titleEn: 'Appendix 3: Critical Control Point Decision Tree',
    titleZh: '附录 3 关键控制点判断树',
    shortLabelZh: '附录 3 CCP 判断树',
    methodNoteZh: 'CCP 判断树（问题 1–4）的文本提取（图形内容可能不完整，请对照官方 PDF）。',
    keywordsZh: ['判断树', 'CCP 判断树', '关键控制点判断树', '决策树', 'decision tree'],
    cfrAnchors: ['123.6'],
  },
  A4: {
    titleEn: 'Appendix 4: Bacterial Pathogen Growth and Inactivation',
    titleZh: '附录 4 致病菌生长与灭活',
    shortLabelZh: '附录 4 致病菌生长与灭活',
    methodNoteZh: '鱼贝类致病菌的生长温度/水分活度等参数与热灭活 D 值、z 值等参考数据，用于杀菌与时间温度控制设计（仅参考，须以本企业验证为准）。',
    keywordsZh: ['细菌性病原体', '生长', '灭活', 'D 值', 'z 值', '致死率', '生长参数', 'inactivation', 'growth'],
    cfrAnchors: ['123.6'],
  },
  A5: {
    titleEn: 'Appendix 5: FDA and EPA Safety Levels in Regulations and Guidance',
    titleZh: '附录 5 FDA 与 EPA 安全水平（法规与指南参考）',
    shortLabelZh: '附录 5 FDA/EPA 安全水平',
    methodNoteZh: 'FDA/EPA 关于动物药残留、重金属、生物毒素、组胺等现行限量与参考水平汇总（含 21 CFR 引用），用于供应商与检测结果核对；以官方最新版本为准。',
    keywordsZh: ['安全水平', '限量', '水产养殖用药', '重金属', '组胺', '生物毒素', 'FDA 安全水平', 'EPA 安全水平', 'safety levels'],
    cfrAnchors: ['123.6'],
  },
  A6: {
    titleEn: 'Appendix 6: Japanese and Hawaiian Vernacular Names for Fish Eaten Raw',
    titleZh: '附录 6 生食鱼类的日本与夏威夷俗名',
    shortLabelZh: '附录 6 生食鱼类俗名对照',
    methodNoteZh: '日本与夏威夷市场俗名、学名与英文市场名对照，用于生食鱼类物种核实与物种替代判断。',
    keywordsZh: ['俗名', '日本', '夏威夷', '生食鱼类', '鱼名对照', '物种核实', 'market names', 'vernacular names'],
    cfrAnchors: ['123.6'],
  },
  A7: {
    titleEn: 'Appendix 7: Bacterial and Viral Pathogens of Greatest Concern in Seafood Processing - Public Health Impacts',
    titleZh: '附录 7 海产品重点细菌与病毒性病原体及公共卫生影响',
    shortLabelZh: '附录 7 水产品病原体与公共卫生影响',
    methodNoteZh: '海产品中重点关注的细菌（沙门氏菌、副溶血性弧菌、创伤弧菌、霍乱弧菌、李斯特菌、肉毒梭菌等）与病毒及其公共卫生影响摘要。',
    keywordsZh: ['副溶血性弧菌', '创伤弧菌', '霍乱弧菌', '沙门氏菌', '李斯特菌', '病毒', '甲型肝炎', '诺如病毒', '公共卫生影响', 'pathogens'],
    cfrAnchors: ['123.6'],
  },
  A8: {
    titleEn: 'Appendix 8: Procedures for Safe and Sanitary Processing and Importing of Fish and Fishery Products',
    titleZh: '附录 8 安全卫生加工与进口程序',
    shortLabelZh: '附录 8 加工与进口程序',
    methodNoteZh: '21 CFR 123 项下出口美国的水产品加工与进口程序、官方验证/审核、外国政府证书及进口商验证要点（部分为成文时资料，请核对现行法规）。',
    keywordsZh: ['进口程序', '出口美国', '官方审核', '外国政府证书', '进口商验证', '安全卫生加工', 'importing'],
    cfrAnchors: ['123.12', '123.6'],
  },
  A9: {
    titleEn: 'Appendix 9: Allergen Cross-Contact Prevention',
    titleZh: '附录 9 过敏原交叉接触预防',
    shortLabelZh: '附录 9 过敏原交叉接触预防',
    methodNoteZh: '一级与二级加工者防止鱼类和甲壳类等过敏原交叉接触的设施布局、人员操作与清洁流程参考。',
    keywordsZh: ['过敏原', '交叉接触', '交叉污染', '甲壳类', '鱼类', 'allergen cross-contact', 'prevention'],
    cfrAnchors: ['123.11', '123.6'],
  },
  A10: {
    titleEn: 'Appendix 10: Cleaning and Sanitation for the Control of Allergens',
    titleZh: '附录 10 过敏原清洁与消毒',
    shortLabelZh: '附录 10 过敏原清洁消毒',
    methodNoteZh: '控制鱼类、甲壳类等过敏原的清洁与消毒步骤、验证与记录要点（参考性内容，须按现行要求核对）。',
    keywordsZh: ['过敏原', '清洁', '消毒', '清洁验证', '交叉接触', 'allergen cleaning', 'sanitation'],
    cfrAnchors: ['123.11'],
  },
  A11: {
    titleEn: 'Appendix 11: Approved Animal Drugs for Aquaculture Use',
    titleZh: '附录 11 已批准的水产养殖用药',
    shortLabelZh: '附录 11 已批准养殖用药',
    methodNoteZh: 'FDA 批准用于水产养殖的动物药及限量、休药期等提要（附录为历史公告文本，最新批准状态须查 FDA 现行数据库）。',
    keywordsZh: ['水产养殖用药', '已批准', '动物药', '休药期', '合规使用', 'approved aquaculture drugs', 'NADA'],
    cfrAnchors: ['123.6'],
  },
  A12: {
    titleEn: 'Appendix 12: Unapproved Animal Drugs for Aquaculture',
    titleZh: '附录 12 未批准的水产养殖用药',
    shortLabelZh: '附录 12 未批准养殖用药',
    methodNoteZh: 'FDA 关注或禁止用于水产养殖的药物类别与名单（附录为历史公告文本，最新状态须查 FDA 现行资料）。',
    keywordsZh: ['水产养殖用药', '未批准', '禁用药物', '氯霉素', '硝基呋喃', '孔雀石绿', 'unapproved aquaculture drugs'],
    cfrAnchors: ['123.6'],
  },
  AD1: {
    titleEn: 'Addendum 1: Fish and Fishery Products (21 CFR 123) and Control of Communicable Diseases (21 CFR 1240.60)',
    titleZh: '增补 1 鱼类及渔业产品（21 CFR 123）与传染病控制（21 CFR 1240.60）',
    shortLabelZh: '增补 1 21 CFR 123/1240.60',
    methodNoteZh: '21 CFR Part 123 与 Part 1240.60 历史监管背景与要点摘录（指南原文增补，非现行条文；现行文本见本库 21 CFR Part 123 法规原文）。',
    keywordsZh: ['21 CFR 123', '21 CFR 1240.60', '历史', '法规背景', 'HACCP 法规'],
    cfrAnchors: ['123.5', '123.6'],
  },
  AD2: {
    titleEn: 'Addendum 2: Current Good Manufacturing Practices (cGMP)',
    titleZh: '增补 2 现行良好生产规范（cGMP）',
    shortLabelZh: '增补 2 cGMP（历史）',
    methodNoteZh: '现行良好生产规范要求的历史摘录（现行 cGMP 见本库 21 CFR Part 117 法规原文）。',
    keywordsZh: ['cGMP', '现行良好生产规范', '历史', '117'],
    cfrAnchors: ['123.5'],
  },
};

const HEADER_RE = /^(?:CHAPTER|Chapter|APPENDIX|Appendix|ADDENDUM|Addendum)\s+\d+\s*[:.]/;
const FOOTER_RE = /^(?:A\d+|AD\d+|\d+)\s*[-–—]\s*\d+(?:\s*\([A-Za-z]+ \d{4}\))?\.?$/;
const HEADER_CONTINUATIONS = new Set([
  'AND PROCESS-RELATED HAZARDS',
  'INCLUDING PESTICIDES',
  'INTOLERANCE SUBSTANCES',
  'IMPORTING OF FISH AND FISHERY PRODUCTS',
  'FOR THE CONTROL OF ALLERGENS',
  'OF COMMUNICABLE DISEASES (21 CFR 1240.60)',
  'CONTROL OF COMMUNICABLE DISEASES (21 CFR 1240.60)',
]);

function cleanPage(page: string): string {
  const raw = page.replace(/\r/g, '').split('\n').map((s) => s.replace(/\u00a0/g, ' ').trim());
  const kept: string[] = [];
  let skipContinuation = false;
  for (const line of raw) {
    if (!line) continue;
    if (skipContinuation) {
      skipContinuation = false;
      if (HEADER_CONTINUATIONS.has(line)) continue;
    }
    if (HEADER_RE.test(line)) {
      skipContinuation = true;
      continue;
    }
    if (FOOTER_RE.test(line)) continue;
    if (/^NOTES?:?$/i.test(line)) continue;
    if (/^\d{1,3}$/.test(line) && kept.length < 2) continue; // stray page number at page top
    kept.push(line);
  }
  if (!kept.length) return '';
  // Put list items on their own line so the reader keeps them readable; join wrapped
  // prose lines with spaces.
  let text = '';
  for (const line of kept) {
    if (/^[•▪]/.test(line)) text += (text ? '\n' : '') + line;
    else if (!text) text = line;
    else if (text.endsWith('\n')) text += line;
    else text += ' ' + line;
  }
  return text.replace(/[ \t]{2,}/g, ' ').trim();
}

const KIND_BY_ID: Record<string, { kind: 'intro' | 'chapter' | 'appendix' | 'addendum'; num: number | null }> = {};
for (const s of seafoodSections) {
  if (s.id === 'INTRO') KIND_BY_ID[s.id] = { kind: 'intro', num: null };
  else if (s.id.startsWith('AD')) KIND_BY_ID[s.id] = { kind: 'addendum', num: Number(s.id.slice(2)) };
  else if (s.id.startsWith('C')) KIND_BY_ID[s.id] = { kind: 'chapter', num: Number(s.id.slice(1)) };
  else if (s.id.startsWith('A')) KIND_BY_ID[s.id] = { kind: 'appendix', num: Number(s.id.slice(1)) };
  else throw new Error(`未知章节编号：${s.id}`);
}

function citationFor(id: string): string {
  const k = KIND_BY_ID[id];
  if (k.kind === 'intro') return 'FDA 水产品指南 2022 · 导言与目录';
  if (k.kind === 'chapter') return `FDA 水产品指南 2022 · 第 ${k.num} 章`;
  if (k.kind === 'appendix') return `FDA 水产品指南 2022 · 附录 ${k.num}`;
  return `FDA 水产品指南 2022 · 增补 ${k.num}`;
}

function tocTitleFor(id: string): string {
  const k = KIND_BY_ID[id];
  if (k.kind === 'intro') return '导言与目录';
  if (k.kind === 'chapter') return `第 ${k.num} 章`;
  if (k.kind === 'appendix') return `附录 ${k.num}`;
  return `增补 ${k.num}`;
}

const units: Array<Record<string, unknown>> = [];
const sections: Array<Record<string, unknown>> = [];
let totalParagraphs = 0;

for (const [idx, s] of seafoodSections.entries()) {
  const meta = UNIT_META[s.id];
  if (!meta) throw new Error(`缺少单元元数据：${s.id}`);
  const id = s.id.toLowerCase();
  const itemId = `seafood-guide-${id}`;
  const kind = KIND_BY_ID[s.id].kind;
  const num = KIND_BY_ID[s.id].num;
  const paragraphs: string[] = [];
  for (let p = s.first; p <= s.last; p++) {
    const text = cleanPage(rawPages[p - 1] ?? '');
    if (text) paragraphs.push(`[PDF p.${p}] ${text}`);
  }
  if (!paragraphs.length) throw new Error(`${s.id} 无正文段落`);
  const firstPlain = paragraphs[0].replace(/^\[PDF p\.\d+\]\s*/, '');
  const summaryExcerpt = firstPlain.slice(0, 220).trim();
  totalParagraphs += paragraphs.length;

  units.push({
    id,
    code: s.id,
    order: idx + 1,
    kind,
    num,
    titleEn: meta.titleEn,
    titleZh: meta.titleZh,
    shortLabelZh: meta.shortLabelZh,
    firstPage: s.first,
    lastPage: s.last,
    pageCount: s.last - s.first + 1,
    paragraphCount: paragraphs.length,
    methodNoteZh: meta.methodNoteZh,
    keywordsZh: meta.keywordsZh,
    cfrAnchors: meta.cfrAnchors,
    itemId,
    citation: citationFor(s.id),
  });

  sections.push({
    id: itemId,
    unitId: id,
    unitCode: s.id,
    unitKind: kind,
    unitOrder: idx + 1,
    secNum: s.id === 'INTRO' ? 'INTRO' : tocTitleFor(s.id),
    citation: citationFor(s.id),
    titleZh: meta.titleZh,
    titleEn: meta.titleEn,
    pdfPageStart: s.first,
    pdfPageEnd: s.last,
    summaryExcerpt,
    paragraphs,
  });
}

const payload = {
  version: VERSION,
  snapshotDate: CAPTURED_ON,
  sourceTitle: seafood.title,
  originalPdfName: seafood.originalName,
  pdfFile: seafood.file,
  pdfSha256: seafood.sha256,
  textSha256: seafood.textHash,
  pageCount: rawPages.length,
  guideUrl: GUIDE_URL,
  copyrightPolicy:
    'FDA Website Policies state that contents of www.fda.gov are generally not copyrighted / in the public domain unless otherwise noted. Source URL, edition date and SHA-256 are recorded for traceability.',
  noticeZh:
    '本单元为 FDA《Fish and Fishery Products Hazards and Controls Guidance》2022 年 6 月版（第 4 版）的英文原文逐页提取，供检索和阅读核对；指南为非约束性参考文件，不是 21 CFR Part 123 法规正文。原文表图（如流程图、判断树、矩阵）在纯文本提取中可能不完整，请以官方 PDF 为准。',
  units,
  sections,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const json = JSON.stringify(payload, null, 2) + '\n';
fs.writeFileSync(OUT, json, 'utf8');
const outSha = sha256(Buffer.from(json, 'utf8'));
console.log(`Built ${OUT}`);
console.log(
  `Units: ${units.length}, paragraphs: ${totalParagraphs}, pages: ${rawPages.length}, size: ${Buffer.byteLength(json)} bytes, sha256: ${outSha}`,
);
for (const u of units) {
  console.log(
    `  ${String(u.code).padEnd(5)} p.${String(u.firstPage).padStart(3)}-${String(u.lastPage).padStart(3)} paragraphs=${String(u.paragraphCount).padStart(2)} ${u.titleZh}`,
  );
}
