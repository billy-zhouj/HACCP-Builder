// Build pinned regulatory knowledge JSON from official eCFR point-in-time XML snapshots.
// Usage: node scripts/build-cfr-haccp-knowledge.mjs
// Re-running against unmodified official XML snapshots in benchmark/m0/sources must produce byte-identical output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const SNAP_DATES = ['2026-09-02', '2026-12-16'];
const CAPTURED = '2026-12-29';

export function decodeXml(s) {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&sect;/g, '§')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPartSections(xml, partNumber) {
  const sections = [];
  for (const m of xml.matchAll(/<DIV8[^>]*\bN="([^"]+)"[^>]*>([\s\S]*?)<\/DIV8>/g)) {
    const before = xml.slice(0, m.index);
    const subMatches = [...before.matchAll(/<DIV6[^>]*\bN="([^"]+)"[^>]*>[\s\S]*?<HEAD>([\s\S]*?)<\/HEAD>/g)];
    const lastSub = subMatches[subMatches.length - 1];
    const subpart = lastSub ? lastSub[1] : '';
    const subpartHead = lastSub ? decodeXml(lastSub[2]) : '';
    const headRaw = decodeXml(m[2].match(/<HEAD>([\s\S]*?)<\/HEAD>/)?.[1] ?? '');
    const headingEn = headRaw.replace(new RegExp(`^${m[1].replace('.', '\\.')}\\s*`), '').trim();
    const paragraphs = [...m[2].matchAll(/<P>([\s\S]*?)<\/P>/g)].map((p) => decodeXml(p[1]));
    sections.push({ part: partNumber, num: m[1], citation: `§${m[1]}`, subpart, subpartHead, headingEn, paragraphs });
  }
  return sections;
}

const META = {
  '123': {
    profileId: 'FDA_123',
    cfrTitle: '21 CFR Part 123',
    titleEn: 'Fish and Fishery Products',
    titleZh: '美国水产品 HACCP（鱼类及渔业产品）',
    authority: 'FDA',
    url: 'https://www.ecfr.gov/current/title-21/part-123',
    subpartZh: {
      A: '总则（Subpart A）',
      B: '熏制及烟熏风味渔业产品（Subpart B）',
      C: '生鲜双壳贝类（Subpart C）',
    },
    sections: {
      '123.3': ['定义', '定义水产品加工者、进口商、关键控制点、关键限值、纠正措施、偏差等核心术语，并衔接 21 CFR 110 与 117 的定义。'],
      '123.5': ['现行良好生产规范（cGMP）', '除 117.5(b) 另有规定外，水产加工设施、方法、实践与控制按 21 CFR 110 和 117 判断安全性与卫生条件。'],
      '123.6': ['危害分析与 HACCP 计划', '每种水产品须做危害分析并识别预防措施；存在合理可预见危害时须有书面 HACCP 计划（按场所和品种具体化，可合理分组），含 7 项最低内容；由现场最高负责人或更高主管签署日期（初次接受、修改、计划验证时）；Part 113/114 肉毒毒素豁免与卫生控制衔接。'],
      '123.7': ['纠正措施', '关键限值偏离时按预先书面纠偏计划执行，或执行 (c) 款五步程序（隔离扣留受影响产品、合格人员评审分销可接受性、处置产品、纠正原因、受训人员及时再评估计划）；所有纠偏须完整记录。'],
      '123.8': ['验证', '至少包括：变更时或至少每年再评估计划；投诉审查、监测仪器校准（及可选成品/过程检测）；由 §123.10 受训人员在 1 周内签署并注明日期审核监控与纠偏记录；验证发现需纠偏时立即执行 §123.7；无计划的危害分析在变化时须复评。'],
      '123.9': ['记录', '记录须含企业名称地点、日期时间、签名或姓名首字母、适当时产品标识/生产代码并实时记录；冷藏产品保存至少 1 年、冷冻/保藏/货架稳定产品至少 2 年（设备工艺科学资料自适用起至少 2 年）；电子记录须保障数据与签名完整性。'],
      '123.10': ['培训', '制定 HACCP 计划、再评估与修改计划/危害分析、执行 §123.8(a)(3) 记录审核的人员，须完成与 FDA 认可标准课程至少等效的水产品 HACCP 应用培训（可以是外部人员，不强制为本企业在职员工）。'],
      '123.11': ['卫生控制程序（SSOP）', '书面 SSOP 为应当具备（条文用 should）且针对场所；对 8 类卫生条件（水安全、食品接触面清洁、防交叉污染、洗手卫生间、防化学物理生物污染、有毒化合物、员工健康、虫害）进行足够频次监控（shall）并及时纠偏、保存卫生控制记录。'],
      '123.12': ['进口水产品特别要求', '进口商须凭有效等效 MOU 来源国或实施书面验证程序（产品规格 + 批次 HACCP/卫生记录、政府或第三方证书、境外现场检查、英文 HACCP 副本与保证书、定期检测等肯定性步骤），并以英文保存肯定性步骤记录。'],
      '123.15': ['总则（熏制及烟熏风味产品）', '本部分补充 Subpart A，专门适用于熏制及烟熏风味渔业产品加工。'],
      '123.16': ['过程控制（熏制产品）', '除受 Part 113/114 约束的产品外，熏制及烟熏风味渔业产品加工须在 HACCP 计划中说明如何在正常和适度滥用（moderate abuse）条件下、至少在产品整个货架期内控制肉毒梭菌毒素形成的食品安全危害。'],
      '123.20': ['总则（生鲜双壳贝类）', '本部分补充 Subpart A，适用于不包含足以杀灭病原体热处理步骤的生鲜或冷冻双壳贝类加工。'],
      '123.28': ['来源控制（双壳贝类）', 'HACCP 计划须控制贝类来源以控制微生物、化学与天然毒素危害：只加工来自管制机构批准且未关闭采收水域的贝类；带壳贝只接收自合规持证采捕者或认证加工者，每个容器附标签（标签满足 §1240.60(b)，散装带壳贝可用提单或类似货运单证替代标签），并保存来源记录（采收日期、地点、数量类型、收货日期、采捕者姓名/船号或编号 5 项）；去壳贝容器标签须符合 §1240.60(c) 并保存规定记录。'],
    },
  },
  '120': {
    profileId: 'FDA_120',
    cfrTitle: '21 CFR Part 120',
    titleEn: 'Hazard Analysis and Critical Control Point (HACCP) Systems for Juice',
    titleZh: '美国果汁 HACCP（21 CFR Part 120）',
    authority: 'FDA',
    url: 'https://www.ecfr.gov/current/title-21/part-120',
    subpartZh: {
      A: '总则（Subpart A）',
      B: '病原菌削减（Subpart B）',
    },
    sections: {
      '120.1': ['适用范围与生效安排', '凡直接销售或作为饮料配料的果汁（含水果/蔬菜提取液、可食部分果浆及其浓缩物）均适用；列明小企业（<500 人）和极小企业历史生效日期（现已全部生效）。'],
      '120.3': ['定义', '规定果汁、加工者、微生物生长、关键控制点、关键限值、削减（reduction）等术语。'],
      '120.5': ['现行良好生产规范（cGMP）', '除 §117.5(c) 另有规定外，果汁设施、方法、实践与控制适用 21 CFR 110 和 117。'],
      '120.6': ['卫生标准操作程序（SSOP）', '必须有并实施书面 SSOP，覆盖 8 类卫生条件（注意本条的用词是 shall，严于 Part 123 §123.11(a)）；足够频次监控、及时纠偏并保存符合 §120.12 的 SSOP 记录。'],
      '120.7': ['危害分析', '对每种果汁编制书面危害分析，至少含 5 个要素（危害识别、合理可发生性评价、控制措施、流程修改审查、CCP 识别）；涵盖厂内及采前采后厂外引入危害，考虑 9 类危害因素（微生物、寄生虫、化学、非法农药、腐败、天然毒素、未批准添加剂、未声明过敏原、物理危害），由 §120.13 受训人员完成并记录。'],
      '120.8': ['HACCP 计划', '有合理可预见危害时须有书面 HACCP 计划（按加工场所和果汁类型具体化，可合理分组），由 §120.13 受训人员制定，包含 7 项最低内容（危害清单、CCP、关键限值、监控程序与频率、纠偏计划、确认与验证程序及频率、监控记录系统含实测值）。'],
      '120.9': ['法律依据（掺假基础）', '未遵守 §§120.6、120.7、120.8 或未按本部分运行的果汁加工，其果汁可依 FD&C Act §402(a)(4) 判定为掺假。'],
      '120.10': ['纠正措施', '偏离关键限值时执行预先书面纠偏计划，或执行 (b) 款五步程序（隔离扣留、合格人员评审、处置受影响产品、纠正原因、受训人员及时验证并必要时修改计划）；纠偏全过程记录。'],
      '120.11': ['验证与确认', '验证至少含投诉审查、仪器校准、定期检测（柑橘果皮表面处理的特定情形按 §120.25 成品检测）、受训人员 1 周（7 天）内签署审核监控与纠偏记录、必要时立即纠偏及 §120.25 附加过程验证；HACCP 计划须在实施后 12 个月内至少验证一次确认充分性，此后至少每年确认一次或变更时确认；无计划的危害分析在流程变化时复评。'],
      '120.12': ['记录', '保存 SSOP、危害分析、HACCP 计划及 CCP 监控/纠偏/验证确认记录；含名称地点、日期时间、签名首字母及实测观察值并实时记录；由现场最高负责人或更高主管签署并注明日期（初次接受、修改、验证与确认时）；易腐/冷藏果汁自制备起至少保存 1 年，冷冻/保藏/货架稳定果汁保存 2 年或货架期（以较长者为准）；满 6 个月可异地存放但须 24 小时内现场提供。'],
      '120.13': ['培训', '危害分析、HACCP 计划制定、验证修改及记录审核四项职能只能由以下人员负责：完成与 FDA 认可标准课程至少等效的果汁 HACCP 培训者，或经工作岗位经验具备至少同等知识者（条文未强制必须是本企业在职员工）。'],
      '120.14': ['进口产品适用要求', '进口商须通过 MOU 等效来源国或书面验证程序（产品规格 + 肯定性步骤）确保进口果汁按本部分加工，并保存英文记录（细则以条文原文为准）。'],
      '120.20': ['总则（病原菌削减子部分）', '本部分补充 Subpart A，规定果汁加工的过程控制要求。'],
      '120.24': ['过程控制（5-log 病原菌削减）', 'HACCP 计划须包含在货架期（正常储存条件下）内持续实现相关病原菌至少 5-log（10^5）削减的控制措施（须基于对目标病原危害的评估）；Part 113/114 产品及特定全程热处理稳定化/浓缩工艺可豁免但须书面说明；处理须直接作用于果汁（柑橘果汁可按规定果皮表面处理例外）；5-log 处理与最终包装须在同一 cGMP 设施内完成（豁免项亦按条文核实）。'],
      '120.25': ['特定加工企业过程验证', '依赖未直接接触果汁各部分的工艺达到 5-log 的加工者，每生产 1,000 加仑取 20 mL 样（两个 10 mL 子样，日产量不足 1,000 加仑时不少于每 5 个工作日一次），用 AOAC 992.30 改良法等效方法检测生物 1 型大肠杆菌；子样阳性触发记录审查与纠偏，7 次连续检测中 2 次阳性即判定削减控制不足并立即改用替代工艺/全面审查/确认/纠偏。'],
    },
  },
  '417': {
    profileId: 'FSIS_417',
    cfrTitle: '9 CFR Part 417',
    titleEn: 'Hazard Analysis and Critical Control Point (HACCP) Systems',
    titleZh: '美国 FSIS 肉禽 HACCP（9 CFR Part 417）',
    authority: 'FSIS（美国农业部食品安全检验局）',
    url: 'https://www.ecfr.gov/current/title-9/part-417',
    subpartZh: {},
    sections: {
      '417.1': ['定义', '规定肉类、禽类或蛋制品企业、HACCP 系统、危害分析与关键控制点相关术语。'],
      '417.2': ['危害分析与 HACCP 计划', '官方企业须做危害分析（涵盖入厂前/入厂时/入厂后及 10 类危害提示）并准备产品流向图、明确预期用途/消费者；存在合理可预见危害时按 9 类加工类别（屠宰、生鲜碎肉/非碎肉、商业无菌、各热加工及货架稳定类别等）制定书面计划，同类可合并；计划含 7 项内容（危害、CCP、关键限值且须满足 FSIS 适用目标或性能标准、监控程序与频率、§417.3 纠偏、监控记录实测值、§417.4 验证程序与频率）；由企业负责人签署日期（初次接受、修改、至少每年再评估时）。'],
      '417.3': ['纠正措施', '书面计划列明偏离关键限值的纠偏措施并指定责任人，确保消除原因、恢复 CCP 受控、建立防再发措施、不使危害健康或掺假产品流入市场；未预见偏离或新危害须隔离扣留、分销评审、处置产品并由 §417.7 受训人员再评估是否纳入计划；全部记录。'],
      '417.4': ['确认、验证与再评估', '初始确认在实施初期反复测试 CCP/关键限值/监控/记录有效性（时间窗口以条文为准）；持续验证包括仪器校准、直接观察监控与纠偏、审核 §417.5(a)(3) 记录；至少每年一次及发生可能影响危害分析或计划的变更时再评估计划并记录理由（包括决定不修改的理由）；无 HACCP 计划企业在变化时再评估危害分析。'],
      '417.5': ['记录', '保存书面危害分析及支撑文件、书面 HACCP 计划及决策文件、CCP 监控/校准/纠偏/验证记录；实时记录、含日期时间及签名/首字母；装运前审查记录完整性（关键限值符合及纠偏处置）；屠宰与冷藏产品记录至少保存 1 年，冷冻/保藏/货架稳定产品至少 2 年；满 6 个月可异地保存但须 24 小时内现场提供。'],
      '417.6': ['HACCP 体系不充分情形', '列举 5 类可被认定体系不充分的情形：运行计划不符本部分、人员未按计划执行任务、未采取 §417.3 纠偏、记录未按 §417.5 保存、生产或发运了掺假产品。'],
      '417.7': ['培训', '制定 HACCP 计划及再评估/修改计划职能须由完成肉、禽或蛋制品七项 HACCP 原理课程（含特定产品计划制定实践环节）培训的人员执行（可以是外部人员）。'],
      '417.8': ['官方（FSIS）验证', 'FSIS 通过确认 HACCP 计划符合本部分及其他适用法规来验证其充分性，包括计划审查、现场验证任务与记录复核等官方监管活动（企业配合义务见原文）。'],
    },
  },
};

function main() {
  const parts = [];
  const allSections = [];
  for (const partNumber of ['123', '120', '417']) {
    const m = META[partNumber];
    const firstBuf = fs.readFileSync(path.join(ROOT, `benchmark/m0/sources/${partNumber}-${SNAP_DATES[1]}.xml`));
    const sha256 = crypto.createHash('sha256').update(firstBuf).digest('hex');
    const xml = firstBuf.toString('utf8');
    const extracted = extractPartSections(xml, partNumber);
    for (const date of SNAP_DATES) {
      const file = `${partNumber}-${date}.xml`;
      const bytes = fs.readFileSync(path.join(ROOT, 'benchmark/m0/sources', file));
      const h = crypto.createHash('sha256').update(bytes).digest('hex');
      if (h !== sha256) throw new Error(`${file} 哈希与主快照不一致：${h} != ${sha256}`);
    }
    const nums = new Set(extracted.map((s) => s.num));
    for (const k of Object.keys(m.sections)) {
      if (!nums.has(k)) throw new Error(`缺少配置章节 §${k}（Part ${partNumber}）`);
    }
    if (Object.keys(m.sections).length !== extracted.length) {
      throw new Error(`Part ${partNumber} 中文配置数 (${Object.keys(m.sections).length}) 与 XML 章节数 (${extracted.length}) 不一致`);
    }
    const subpartZh = {};
    for (const s of extracted) {
      const cfg = m.sections[s.num];
      const titleZh = cfg[0];
      const summaryZh = cfg[1];
      const subpartLabelZh = s.subpart ? m.subpartZh[s.subpart] ?? s.subpart : '';
      if (s.subpart && !subpartZh[s.subpart]) subpartZh[s.subpart] = subpartLabelZh;
      allSections.push({
        part: partNumber,
        num: s.num,
        citation: s.citation,
        subpart: s.subpart,
        subpartLabelZh,
        headingEn: s.headingEn,
        headingZh: titleZh,
        summaryZh,
        paragraphs: s.paragraphs,
      });
    }
    parts.push({
      part: partNumber,
      key: m.profileId,
      cfrTitle: m.cfrTitle,
      titleEn: m.titleEn,
      titleZh: m.titleZh,
      authority: m.authority,
      url: m.url,
      sha256,
      snapshotDates: SNAP_DATES,
      captured: CAPTURED,
      sourceFiles: SNAP_DATES.map((d) => `${partNumber}-${d}.xml`),
      subpartZh: m.subpartZh,
      sectionCount: extracted.length,
    });
  }
  const doc = {
    version: '2026-12-29.1',
    source: 'Official eCFR API point-in-time XML snapshots (ecfr.gov)',
    note: '英文标题与正文逐字取自官方 XML（仅做空白与实体解码）；headingZh 与 summaryZh 为中文辅助说明，具体法律解释以官方英文原文为准。',
    parts,
    sections: allSections,
  };
  const outDir = path.join(ROOT, 'src/modules/screening/data');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'cfrHaccpKnowledge.json');
  fs.writeFileSync(outFile, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${outFile}: ${parts.map((p) => `${p.cfrTitle} ${p.sectionCount} sections`).join(', ')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  main();
}
