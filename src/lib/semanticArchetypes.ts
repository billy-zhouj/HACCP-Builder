import type { HazardSuggestion } from './hazardLibrary';

// Mechanism-based operation archetypes for semantic (embedding) step understanding.
// Classification does NOT compare strings with keywords: a local sentence embedding
// model compares the input step phrase with the natural-language `prototypes` below
// in vector space and assigns the closest hazard-forming mechanism archetype.
// Never put product-specific (e.g. tea/matcha) terms into prototypes.
// Candidates are screening hypotheses only, never CCP/significance conclusions.

export type ArchetypeDef = {
  id: string;
  label: string;                    // human-readable mechanism label
  hintLabel: string;                // short phrase used in ambiguity questions
  name?: string;                    // canonical internal template key (undefined => questions only)
  questionsOnly?: boolean;          // true: never emit template candidates for this archetype
  useBase?: boolean;                // passed to engine; false => use `extra` only (plus routeHints)
  routeName?: string;               // optional routeHints override
  extra?: HazardSuggestion[];
  questions: string[];              // mechanism-specific verification questions
  prototypes: string[];             // diverse paraphrases describing what physically/chemically happens
};

const BIO = 'BIOLOGICAL' as const;
const CHEM = 'CHEMICAL' as const;
const PHYS = 'PHYSICAL' as const;

export const ARCHETYPE_MODEL = 'Xenova/bge-base-zh-v1.5';
export const ARCHETYPE_POOLING = 'cls';
export const ARCHETYPE_DIM = 768;

export const ARCHETYPES: ArchetypeDef[] = [
  {
    id: 'receiving_raw',
    label: '原辅料接收验收',
    hintLabel: '原辅料到厂接收验收',
    name: '收货（原料接收）',
    useBase: true,
    questions: ['请核对到货批次检验合格证明、运输温度记录与包装完整性，并结合具体物料品种评估农兽药残留、真菌毒素和微生物风险。'],
    prototypes: [
      '原料验收', '原辅料接收', '进货查验', '到厂原料检查',
      '从供应商接收原料并检查质量合格证明和包装状态', '收货验收外来原物料', '原物料进厂品质检验',
    ],
  },
  {
    id: 'dry_storage',
    label: '常温干燥储存',
    hintLabel: '常温干燥储存',
    name: '干储存',
    useBase: true,
    questions: ['请核实库房温湿度记录、包装密封性与虫害管理；如实际为低温或高湿环境储存，应按实际储存条件重新评估。'],
    prototypes: [
      '常温干燥储存', '干货常温仓库保存', '常温库房里存放物料',
      '在干燥通风的仓库常温放置物料', '物料常温干藏保存', '阴凉干燥处存放原料',
    ],
  },
  {
    id: 'cold_storage',
    label: '低温冷藏储存',
    hintLabel: '低温冷藏储存（0~10℃）',
    name: '冷藏储存',
    useBase: true,
    questions: ['请核实冷库设定温度、温度报警与除霜周期记录；冷藏只能抑制部分微生物生长，不能杀灭已有病原体。'],
    prototypes: [
      '冷藏储存', '低温冷藏库保鲜', '在0到4摄氏度的冷库中低温存放食品',
      '冷藏库低温保存防止细菌繁殖', '冷柜低温贮存', '四摄氏度冷柜保鲜存放',
    ],
  },
  {
    id: 'frozen_storage',
    label: '冷冻储存',
    hintLabel: '冷冻低温储存（零下）',
    name: '冷冻储存',
    useBase: true,
    questions: ['请核实冻库温度（如-18℃以下）与冻融波动记录；冷冻不杀灭病原微生物，解冻或温度失控时仍可能繁殖。'],
    prototypes: [
      '冷冻储存', '零下18度冻库保存', '在冷冻库里低温冻结存放食品',
      '冰库冻藏食品防止解冻', '冷冻库贮存', '零下二十度低温冷冻放置',
    ],
  },
  {
    id: 'storage_unspecified',
    label: '储存温湿度条件待确认',
    hintLabel: '未指明温湿度条件的存放/暂存',
    questionsOnly: true,
    questions: [
      '本步为储存/暂存但未明确温湿度条件，未自动套用储存候选；请先核实实际储存温度、相对湿度、储存时长与包装密封状态（常温干藏、冷藏、冷冻对应的微生物与霉变风险差异显著）。',
    ],
    prototypes: [
      '储存', '存放', '入库暂存', '贮存保管', '物料放置保存', '原料储存', '半成品存放', '暂存物料', '物料存放等待下一工序',
    ],
  },
  {
    id: 'washing',
    label: '清洗/漂洗',
    hintLabel: '水洗清洁原料表面',
    name: '清洗/漂洗',
    useBase: true,
    questions: ['请核实清洗用水水质（如生活饮用水标准）、换水频次及清洗剂/消毒剂浓度与漂洗残留控制，避免交叉污染。'],
    prototypes: [
      '清洗原料', '水洗漂洗', '用水冲洗食品表面的泥沙和污物', '气泡清洗浸泡去污',
      '流水喷淋洗涤物料表面的杂质', '冲洗去除表面脏物', '水浴翻滚清洁果蔬',
    ],
  },
  {
    id: 'cutting',
    label: '切分/改形',
    hintLabel: '刀具切分改变形状',
    name: '切割/切片',
    useBase: true,
    questions: ['请核实刀具完整性检查频次、刃口磨损管理及切分台面的清洁消毒与人流物流交叉污染控制。'],
    prototypes: [
      '切割切片', '刀具切分物料', '用刀片把食品切成小块或细条', '切丁切段切碎',
      '机械斩切分片', '刀具改变物料的形状和尺寸', '旋转刀片分割成块',
    ],
  },
  {
    id: 'grinding',
    label: '研磨/粉碎',
    hintLabel: '机械研磨粉碎成粉',
    name: '研磨',
    useBase: false,
    routeName: '',
    extra: [
      { type: PHYS, description: '磨件破损带入金属碎片' },
      { type: BIO, description: '研磨设备内残留物料或清洁不到位引起微生物交叉污染' },
    ],
    questions: ['请核实磨盘、磨辊或锤片等接触部件的材质、磨损检查周期，以及磨粉过程温升是否影响物料品质或微生物稳定性。'],
    prototypes: [
      '研磨粉碎', '磨粉碾磨', '用磨辊或磨机把物料磨细成粉末', '粉碎机把颗粒打细',
      '机械研磨细化物料', '细磨制粉', '砂轮碾碎成细粉末',
    ],
  },
  {
    id: 'mixing',
    label: '混合/调配',
    hintLabel: '多配料混合调配',
    name: '混合/调配',
    useBase: true,
    questions: ['请核实投料复核、配方版本管理与混合均匀性验证；含致敏配料或添加剂时另核交叉接触与称量记录。'],
    prototypes: [
      '混合调配', '配料搅拌', '把多种配料放在一起搅拌均匀', '原料按比例混合调制',
      '搅拌缸内均匀拌合', '配方配料混合',
    ],
  },
  {
    id: 'sorting',
    label: '机械分选/去杂',
    hintLabel: '分选去杂剔除异物',
    name: '分选',
    useBase: false,
    extra: [
      { type: PHYS, description: '分选/去杂设备磨损或脱落部件混入金属等硬质异物' },
    ],
    questions: ['分选/去杂主要分离夹杂物或调整规格，通常不构成病原杀灭步骤；请核实去杂效率、拣选剔除率与设备维护。'],
    prototypes: [
      '分选去杂', '挑选剔除杂质', '通过风选气流吹走轻质杂物', '色选机剔除异色颗粒',
      '人工挑拣分离不合格部分和异物', '按大小比重把杂质分出去', '机械筛拣去除混杂颗粒',
    ],
  },
  {
    id: 'sieving',
    label: '筛分/过筛分级',
    hintLabel: '筛网振动筛分分级',
    name: '筛分',
    useBase: true,
    questions: ['请核实筛网目数、筛网完好性检查记录与破损后的产品追溯处置。'],
    prototypes: [
      '筛分过筛', '筛网振动分级', '物料通过筛孔分离粗细颗粒并拦截砂石杂质',
      '用筛子筛除细小杂物和大块结块', '过筛分级过滤固体颗粒',
    ],
  },
  {
    id: 'heat_kill',
    label: '加热杀菌/热处理',
    hintLabel: '蒸汽/热水/热风加热杀菌或热处理',
    name: '加热/热处理',
    useBase: true,
    questions: [
      '请核实本步热处理的主要目的（灭酶、熟化、巴氏杀菌或商业灭菌）及中心温度-保持时间组合；仅为灭酶或熟化设定的温度组合未必能杀灭目标致病菌。',
      '请确认目标微生物或酶的耐热性依据、热分布/热穿透验证及温度监测探头校准情况。',
    ],
    prototypes: [
      '加热杀菌热处理', '蒸汽蒸煮烫漂', '用高温蒸汽或热水把食品加热杀死微生物',
      '高温处理使酶失去活性灭酶', '巴氏杀菌热烫杀青', '加热处理使病原体蛋白质变性失活',
      '蒸煮熟化杀菌', '烘烤焙烤熟化', '锅炉蒸气加热钝化酶活',
    ],
  },
  {
    id: 'sterilize_other',
    label: '杀菌/灭菌处理（方式待核）',
    hintLabel: '杀菌灭菌处理（具体介质待核）',
    name: '杀菌',
    useBase: false,
    routeName: '杀菌',
    extra: [
      { type: BIO, description: '杀菌/灭菌强度或处理覆盖不足导致目标微生物存活' },
    ],
    questions: [
      '请核实具体杀菌/灭菌方式（热、加压气体、辐照、紫外、臭氧、等离子体等）、剂量或作用浓度与时间，不能仅凭名称推定杀灭效果。',
      '杀菌/灭菌参数未经工艺确认时不能直接视为关键控制点有效；请核实目标菌减少 log 值要求与验证报告。',
    ],
    prototypes: [
      '灭菌处理', '杀菌灭菌工艺', '用辐照、紫外线或化学物理方式杀灭微生物', '射线辐照灭菌',
      '紫外照射杀菌消毒物料', '低温气流或臭氧灭菌处理降低菌落数', '非热力方式杀灭目标微生物',
      '加压二氧化碳气体灭菌', '超高压灭菌处理', '微波杀菌灭菌',
    ],
  },
  {
    id: 'drying',
    label: '干燥/脱水',
    hintLabel: '蒸发脱水干燥降低水分',
    name: '干燥',
    useBase: false,
    routeName: '干燥',
    extra: [
      { type: BIO, description: '水分活度控制不足时病原体增殖风险（抑制生长不等于杀灭）' },
    ],
    questions: ['请核实干燥终点的水分含量或水分活度实测值、出料冷却方式与防潮包装状态；抑制微生物生长不等于杀灭已有病原菌。'],
    prototypes: [
      '干燥脱水', '热风烘干水分', '加热蒸发去掉物料里的水分降低水分活度', '真空脱水干燥',
      '烘干焙干去除游离水', '让水分蒸发使食品变干便于保存', '热能除去物料中的游离水分',
      '初次烘干', '二次烘干', '初烘干燥', '复烘干燥', '烘制脱水',
    ],
  },
  {
    id: 'cool_cooked',
    label: '热加工后冷却降温',
    hintLabel: '热加工后食品冷却',
    name: '冷却',
    useBase: false,
    routeName: '冷却',
    extra: [
      { type: BIO, description: '冷却速度或时间不当导致芽孢萌发与病原菌增殖（如蜡样芽孢杆菌、产气荚膜梭菌）' },
      { type: BIO, description: '冷却过程中环境空气、冷凝水或设备表面接触造成再污染' },
    ],
    questions: ['请核实冷却时间-温度曲线（通过微生物最大生长温度带的时长）、装载厚度与冷却间空气洁净度/冷凝水控制。'],
    prototypes: [
      '熟食冷却降温', '热加工后快速冷却', '煮熟杀菌后的食品摊开吹风降温',
      '热食品降温过程中防止细菌芽孢萌发繁殖', '蒸煮后冷却防止产气荚膜梭菌生长',
      '高温处理后冷却缩短危险温度带停留时间',
    ],
  },
  {
    id: 'cool_dry',
    label: '干燥后冷却除湿',
    hintLabel: '干燥物料冷却散湿防吸潮',
    name: '冷却除湿',
    useBase: false,
    routeName: '',
    extra: [
      { type: BIO, description: '冷却或除湿过程中接触环境空气、冷凝水或设备表面引起再污染' },
      { type: BIO, description: '降温或除湿不充分导致后续存放吸潮霉变' },
    ],
    questions: ['请核实冷却环境的相对湿度（避免低于露点导致结露）、冷却风速与时间，以及冷却后物料水分活度是否回升。'],
    prototypes: [
      '冷却除湿', '干燥后冷却散湿', '干燥烘焙后的物料降温并除去水汽防止返潮',
      '烘干后摊凉去湿', '物料冷却同时降低表面水分防止结露吸潮', '脱去水汽同时降低物料温度',
    ],
  },
  {
    id: 'thawing',
    label: '冷冻原料解冻',
    hintLabel: '冷冻原料升温解冻',
    name: '解冻',
    useBase: false,
    extra: [
      { type: BIO, description: '解冻过程中物料表面长时间处于微生物适宜生长温度导致病原体增殖' },
      { type: BIO, description: '解冻汁液或冷凝水交叉污染相邻物料或接触面' },
    ],
    questions: ['请核实解冻方式（冷藏解冻、流动水解冻或空气解冻）、解冻时间与物料中心温度终点，以及解冻汁液收集排放措施。'],
    prototypes: [
      '解冻缓化', '冷冻原料解冻融化', '把冻硬的原料放在室温或冷水中化冻',
      '冰晶融化恢复原料常温状态', '冻品回温解冻',
    ],
  },
  {
    id: 'fermentation',
    label: '微生物发酵/生物转化',
    hintLabel: '微生物发酵转化',
    name: '发酵',
    useBase: false,
    extra: [
      { type: BIO, description: '发酵菌种纯度或发酵参数（温度、pH、时间）失控导致杂菌污染或致病菌生长' },
      { type: CHEM, description: '发酵异常或原料霉变产生的生物胺、真菌毒素等有害代谢产物（按发酵类型核实）' },
    ],
    questions: ['请核实发酵剂/菌种来源与活力、发酵温度和时间曲线、pH 终点控制及发酵容器清洗灭菌状态。'],
    prototypes: [
      '发酵酸化', '微生物发酵培养', '利用乳酸菌或酵母菌把糖转化成酸和酒精', '发酵罐控温发酵产酸',
      '菌种接种发酵代谢转化', '制曲酿造发酵',
    ],
  },
  {
    id: 'curing',
    label: '腌制/盐渍',
    hintLabel: '食盐或腌料腌制',
    name: '腌制',
    useBase: true,
    questions: ['请核实食盐/亚硝酸盐等腌制配料的称量记录、腌制温度与时间，以及腌制液循环使用时的卫生控制。'],
    prototypes: [
      '腌制盐渍', '加盐糖腌制入味', '用食盐和亚硝酸钠腌制肉类脱水防腐', '盐水浸泡腌渍原料',
      '拌入食盐和调味料腌制', '盐腌防腐保藏',
    ],
  },
  {
    id: 'forming',
    label: '成型/压制',
    hintLabel: '模具成型压制',
    name: '成型',
    useBase: true,
    questions: ['请核实成型模具与输送带的磨损检查、食品级润滑剂使用点管理及设备表面清洁频次。'],
    prototypes: [
      '成型压制', '模具定型压块', '用成型机模具把物料挤压成固定形状', '挤压成型包制成型', '模具压制改变外形',
    ],
  },
  {
    id: 'frying',
    label: '油炸/煎炸',
    hintLabel: '高温食用油油炸',
    name: '油炸',
    useBase: true,
    questions: ['请核实油温与油炸时间能否使产品中心达到安全温度、滤油/换油周期以及油脂极性组分等劣化指标监测。'],
    prototypes: [
      '油炸煎炸', '高温油锅里炸熟食品', '食用油加热炸制食品', '热油浸炸物料表面脱水',
      '油炸过程中油脂高温氧化劣变',
    ],
  },
  {
    id: 'smoking',
    label: '烟熏/熏制',
    hintLabel: '木烟或熏液熏制',
    name: '烟熏',
    useBase: true,
    questions: ['请核实熏制温度-时间组合、木材或熏液来源合规性，以及多环芳烃（PAH）残留监测依据。'],
    prototypes: [
      '烟熏熏制', '木烟熏蒸食品', '在烟熏炉里用燃烧木屑产生的烟雾熏制食品', '烟气熏蒸入味着色', '烟薰液处理物料',
    ],
  },
  {
    id: 'extraction',
    label: '萃取/浸提',
    hintLabel: '溶剂或水浸提分离',
    name: '萃取/提取',
    useBase: true,
    questions: ['请核实浸提介质（水、乙醇或其他溶剂）的食品级合规证明、溶剂残留回收控制及浸提后过滤除菌条件。'],
    prototypes: [
      '萃取浸提', '溶剂提取有效成分', '用水或乙醇浸泡溶解物料中的有用成分', '浸提液过滤固液分离',
      '从植物原料里提取汁液或浸膏', '渗漉浸出有效成分',
    ],
  },
  {
    id: 'packaging',
    label: '内包装/充填封口',
    hintLabel: '食品内层包装与封口',
    name: '包装',
    useBase: false,
    routeName: '',
    extra: [
      { type: BIO, description: '包装时包材内壁、设备接触面或环境清洁不足引起加工后再污染' },
      { type: PHYS, description: '包材切边碎屑、封口膜碎片或包装异物混入食品' },
      { type: CHEM, description: '预印包材或标签版式错用导致配料/过敏原标识与实际内容不符' },
    ],
    questions: [
      '请核实封口温度/压力/强度与密封完整性检测频次，以及内包装前环境微生物与接触面清洁消毒状态。',
      '如本步为液体灌装或充氮/气调包装，请核实灌装系统清洗消毒（CIP/SIP）和气调气体食品级证明。',
    ],
    prototypes: [
      '内包装封口', '食品装袋包装', '把食品直接装进包装袋或瓶子并热封封口', '灌装充填旋盖密封',
      '给食品包裹上内层包装膜', '定量装袋封口', '往容器里灌装液体后封口拧盖', '薄膜热封制成内包装袋',
    ],
  },
  {
    id: 'labeling',
    label: '贴标/标识喷码',
    hintLabel: '产品标签与日期标识',
    name: '贴标',
    useBase: true,
    questions: ['请核实首件标签核对与换产清场记录，确认配料表、过敏原声明、保质期和储存条件与实际包装内容一致。'],
    prototypes: [
      '贴标签喷码', '外包装标识粘贴', '把印着配料表和日期的标签贴在产品包装上', '打印生产日期保质期标识',
      '标签粘贴核对', '喷墨打印产品批号信息', '在包装袋表面喷印生产日期和配料信息',
    ],
  },
  {
    id: 'metal_detect',
    label: '金属探测/除铁',
    hintLabel: '金属探测或磁力除铁',
    name: '金属检测',
    useBase: true,
    questions: ['请核实金属探测仪或磁选装置的有效灵敏度（Fe/Non-Fe/SUS 测试块验证）、自动剔除装置可靠性及报警后产品追溯处理。'],
    prototypes: [
      '金属检测探测', '金检机测金属', '食品通过金属探测器检测混入的金属异物', '磁力棒磁铁吸附铁屑杂质',
      '用仪器自动检出金属并报警剔除', '金属探测灵敏度测试剔除', '永磁滚筒吸附去除铁磁性金属颗粒',
    ],
  },
  {
    id: 'rework',
    label: '返工/转产换线',
    hintLabel: '返工回用或换产清场',
    name: '过敏原转产/返工',
    useBase: true,
    questions: ['请核实返工料添加比例、批次标识追溯及换产清洁验证（尤其涉及不同过敏原配方切换时）的残留检测记录。'],
    prototypes: [
      '返工再加工', '不合格品回用返修', '把生产剩余物料或不合格品重新投入生产', '换品种清场换线',
      '转产清洁防止过敏原交叉混入', '返工物料批次管理',
    ],
  },
  {
    id: 'water_treat',
    label: '工艺用水处理',
    hintLabel: '生产用水净化消毒',
    name: '水处理',
    useBase: false,
    routeName: '水处理',
    extra: [
      { type: CHEM, description: '水处理消毒剂投加过量或化学残留超出适宜水平' },
    ],
    questions: ['请核实水源水质报告、过滤/反渗透/消毒单元运行参数及末端用水点微生物与消毒剂余量监测频次。'],
    prototypes: [
      '水处理净化', '工艺用水处理', '水经过过滤反渗透或紫外线消毒后供生产使用',
      '去除水中杂质和微生物', '自来水净化处理',
    ],
  },
  {
    id: 'shipping',
    label: '发运/配送',
    hintLabel: '成品装车运输发运',
    name: '发运',
    useBase: true,
    questions: ['请核实运输车辆的预冷温度、在途温度监控记录与装卸货停留时间控制；非温控产品另核防潮防虫与车厢卫生。'],
    prototypes: [
      '发运配送', '成品运输发货', '把包装好的食品装车运送给客户', '冷链运输车配送', '产品出库装车发运',
    ],
  },
  {
    id: 'pack_mat',
    label: '包装材料验收/贮存/消毒',
    hintLabel: '包装材料本身管理（非食品）',
    questionsOnly: true,
    questions: [
      '本步对象为包装材料本身，不自动套用食品工序候选；请依据食品接触材料标准核实包材合规证明、迁移/微生物指标、贮存防尘防潮及消毒方式与残留。',
    ],
    prototypes: [
      '包材验收存放', '包装材料管理', '对塑料袋、纸箱、卷膜等包装材料的验收储存和消毒',
      '食品接触包装材料的清洁与保管', '内包装材料本身的消毒处理', '包材存放', '包材仓库储存',
    ],
  },
  {
    id: 'outer_pack',
    label: '外包装/装箱封箱',
    hintLabel: '外包装纸箱打包',
    name: undefined,
    questionsOnly: true,
    questions: [
      '本步属于外包装/装箱作业，不自动套用内包装候选；请核对外包装箱上品名、规格、批次与内包装标签一致性、纸箱及封箱材料卫生和码垛稳固性。',
    ],
    prototypes: [
      '外包装装箱', '封箱打包', '把已经内包装好的成品装进纸箱外面封胶带', '装入纸箱封箱',
      '外面套纸箱打包外盒包装', '纸箱外包装作业', '纸箱堆放', '成品装外箱打胶带封箱',
    ],
  },
];
