import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {engineering,baseline} from './check';
import {digest,position,refs,samples} from './annotations';
import {fields} from './labels';
import {sheets} from './workflow';
import pkg from '../../package.json';

// Public, reproducible development-only run. No private ballots are loaded by this command.
const root=join(__dirname,'../..');
function node(args:string[]) {
  const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024,env:{...process.env,NO_COLOR:'1'}});
  if(r.error)throw r.error;
  return {code:r.status,out:r.stdout+'\n'+r.stderr};
}
function mustRun(args:string[]){
  const r=node(args);if(r.code!==0)throw Error(r.out.slice(-6000));return r.out;
}
const files=pkg.scripts.test.split(/\s+/).filter(s=>s.endsWith('.test.ts'));
assert(files.includes('tests/m0-validation.test.ts'));
const suite=mustRun(['--import','tsx','--test','--test-reporter=tap',...files]);
const count=(key:string)=>Number(new RegExp('# '+key+' (\\d+)').exec(suite)?.[1]);
const total=count('tests');
assert(total>0&&total===count('pass')&&count('skipped')===0&&count('fail')===0);
const compiler=join(root,'node_modules/typescript/bin/tsc');
mustRun([compiler,...pkg.scripts['m0:typecheck'].split(/\s+/).slice(1)]);
const full=node([compiler,'--noEmit','--incremental','false']);
const problems=full.out.split(/\r?\n/).filter(s=>s.includes('error TS'));
if(full.code!==0&&(!problems.length||problems.some(p=>/^(?:tests[\\/]m0|benchmark[\\/]m0)/.test(p))))throw Error(full.out.slice(0,2400));
const {stats,annotation,queue,variantSet,index,unlocated,gaps,scope}=engineering();
const gate=baseline();
assert.equal(gate.ready,false);
assert.equal(gaps.length,0);
assert.equal(stats.业务字段,88);
assert.equal(annotation.counts.edges,17);
assert.equal(variantSet.variants.length,37);
const {variants}=variantSet;
const design=join(root,'docs',readdirSync(join(root,'docs')).find(f=>f.endsWith('-V2.1.md'))!);
const rules=readFileSync(design,'utf8').replace(/\r\n/g,'\n').split('\n').filter(x=>/^\| [A-Z]{2}-\d{2} \|/.test(x));
assert.equal(rules.length,39);
const rulesHash=digest(rules.join('\n'));
const asOf=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const group=new Map<string,string[]>();
for(const t of queue){
  const primary=t.anchor.split(' ')[0];assert(samples.has(primary));
  const list=group.get(primary)??[];list.push(`${t.task} @ ${t.anchor}`);group.set(primary,list);
}
const enrollment={revision:'M0.3-DEV',rulesHash,samples:[...group].map(([id,anchors])=>{
  const sample=samples.get(id)!;
  const checksums:Record<string,string|undefined>=sample.sha256;
  const sha256=checksums[sample.original];
  assert(sha256 && /^[a-f0-9]{64}$/.test(sha256),`原件缺少有效摘要：${id}`);
  return {id,enterprise:'',family:index.find(r=>r.source===id)!.family,sha256,split:'dev',exposed:true,
    permit:'',redactionSignoff:'',anchors};
})};
// Empty signoff references must be rejected. The public queue is not a formal submission.
assert.throws(()=>sheets(enrollment));
assert.equal(enrollment.samples.reduce((n,s)=>n+s.anchors.length,0),queue.length);
const supplemental=[
  ['source.title','CN01 P1 L5；P29 L877','正文为饼干类计划；只在核对后归档。'],
  ['source.metadata','CN01 原 PDF /Info/Title','文件属性为吹瓶计划，和正文冲突。原件摘要见清单，不从转储推导属性。'],
  ['source.effective','CN01 P1 L6','实行日期与修订日期分开。'],
  ['source.heading','CN03 T9R1–2 L430–431','监控父列下有对象、方法、频率、人员。'],
  ['source.targets','CN03 T6R6C6 → T9R5C1','候选指向配液过滤，不等于跨表已唯一解析。'],
  ['hazard.score','CN01 P33 L1046–1049','看判定依据及行对齐，保留原分数。'],
  ['hazard.significant','CN04 T10R3C6 → R118C6','Q1 列明确存在；不凭这一列推断整棵树的出口。'],
  ['hazard.basis','CN04 T10R118C7','核对本行判断依据和对应危害。'],
  ['method.bands','CN01 P28 L868–873','提取文本显示 8～12、12～20。重叠候选是 12；须复核端点与优先级。'],
  ['method.reachable','CN01 P27 L852、857–865','先核对输入矩阵，不能按连续区间补出所有整数。'],
  ['method.adapter','CN04 T10R2–3 L271–272','只提供方法识别入口，适配器是软件配置，不能从表格生成其版本。']
];
assert.deepEqual(new Set(supplemental.map(x=>x[0])),new Set(unlocated));
const timeSummary=full.code===0?'通过':`未通过，${problems.length} 条 TypeScript 诊断，涉及 ${problems.some(x=>x.includes('@prisma/client'))?'Prisma 客户端导出及相关类型等':'业务应用类型'}。须另行修复并重跑。`;
const variantStats=Array.from(new Set(variants.map(v=>v.actual.state))).map(k=>`${k} ${variants.filter(v=>v.actual.state===k).length}`).join('、');
const table=(head:string[],rows:unknown[][])=>[head,head.map(()=> '---'),...rows].map(r=>'| '+r.map(c=>String(c).replace(/\|/g,'\\|').replace(/\r?\n/g,' ')).join(' | ')+' |').join('\n');
const fmt=(v:unknown)=>Array.isArray(v)?v.join('；'):v??'未给出';
const {counts}=annotation;
const dataDir=join(__dirname,'generated');
const outputs:Record<string,unknown>={
  'annotations.json':{...annotation,dictionary:fields,index,legacyHints:supplemental,legacyHintsStatus:'manual_followup_only'},
  'variants.json':variantSet,
  'review-queue.json':enrollment,
  'checks.json':{asOf,designRulesHash:rulesHash,stats,counts,scope,unlocated,gaps,gate,
    node:process.version,tests:{files,total,passed:count('pass'),failed:count('fail'),skipped:count('skipped')},
    m0Typecheck:true,applicationTypecheck:full.code===0,applicationDiagnostics:problems.length,
    variants:variants.length,reviewTasks:queue.length,stages:{m0A:'passed',m0B:'pending',m0C:'pending',m1Development:true},professionalApproval:false}
};
const report=`# HACCP-Builder｜M0 阶段验收报告

${asOf} · V2.1 / M0-A 工程基准复验 · 本地开发参考集 · ${process.version}

**结论：M0-A 工程通过，启动 M1；M0-B 专业规则、M0-C 产品效果待验。** 可以用这些数据继续验证导入、原文定位和关系展示。暂不冻结数据库，不把样本中的方案直接用于生产，不以本次结果批准试点或宣称识别准确率。

## 1. 验收范围和判定

${table(['交付项','可核查结果','结论边界'],[
 ['字段映射',`原 76 项增加 ${annotation.fields.length} 项，${stats.已有线索字段}/${stats.业务字段} 有任务；其中 ${stats.有位置线索字段} 个在索引中带位置`,'新映射 9 个直接线索、3 个限定线索；未签署'],
 ['关系标注',`${counts.sources} 份材料，${counts.edges} 条边、${counts.points} 个点位键、${counts.activities} 项活动键`,'按文件和适用范围区分；不是企业 CCP 数量'],
 ['缺陷变体',`${variants.length} 个匿名变体与 1 个对照，逐项校验状态、规则与阻断范围`,'含不应报错的对照情形；不等于发现了企业缺陷'],
 ['专家工作流',`${queue.length} 项待核任务，涉及 ${group.size} 个主来源。双答卷比对、第三人裁定、延期与摘要复验已测试`,'没有代填授权、签署或工时'],
 ['T15 / A33、A34','共用模块换版仅影响 P1、P2；缺例外证明时仅 P3 待证','合成验证通过，不证明样本适用性'],
 ['T01 / A01','同企业、同模板族、公开材料摘要改名进入盲测均被拦截','准入逻辑已测，真实分组及签审材料未交付']
])}

19 份材料全部用于开发参考。核对了 19 份原件、19 份提取文本、2 份转换件的清单摘要，共 ${annotation.files} 个文件；另核对 ${counts.anchors} 个定位键（同一单元格的不同片段可分别设键）。文本按 LF 归一，原件按字节核对。摘要一致不证明解析准确或有正式标注授权。没有把同源译本、模板变体或已看过的材料当作独立盲测。

## 2. 12 个新增字段：看见了什么，还要核对什么

P 为文件页；T、R、C 分别为表、行和展开合并格后的列，从 1 起；L 为仓库文本行。§ 为正文小节。转换件回查原件，不能用转换版替代源版本。候选值仅说明字段含义，不是建议参数。

${table(['字段 / 字典键','候选值与性质','证据位置','人工核对'],annotation.fields.map(m=>[
  `${fields.find(f=>f.key===m.key)!.label} · ${m.key}`,`${m.kind==='DIRECT'?'直接':'限定'}：${fmt(m.value)}`,m.refs.map(position).join('；'),m.question
]))}

**三个不能从位置推出的结论。** 指南引用判定树不能证明企业采用的独立版次；上游提到过滤不能证明所有产品都经过它；多个后道步骤并列也不能证明三者必须同时有效。三项均保留供复核，不自动进入复算或符合性判断。FSIS01 的抽样数量还须回看第 17 页同一行 Frequency 列的时窗、随机时点和可用数量不足时的处理。

**历史队列补查。** 原先覆盖的字段里有 ${unlocated.length} 个仅来自待办，本次给出下列人工检查入口，未把它们混入已自动校验的定位数。旧队列的 ${stats.原队列待授权} 条正式标注任务仍须补相应凭证；公开开发参考与授权核定分开。

${table(['原字段','补查入口（不改变原标注状态）','核对动作'],supplemental)}

## 3. 危害控制关系候选

每条关系保留原件摘要、产品范围、危害发生步骤、控制步骤、措施、点位、判据、监控活动、岗位、表单与锚点。空值表示这批标注未确认，不等于计划缺项。点位以来源版本、产品、控制步骤和编号区分，按活动再分监控要求。

${table(['编号 / 来源','发生步骤及危害','控制位置及措施','判据 → 活动','复核提示'],annotation.relations.map(r=>[
 `${r.id} · ${r.source}`,`${r.step}：${r.hazard}`,`${r.at} / ${r.point}：${r.measure}`,`${r.criterion} → ${r.activity} ${r.object}`,r.note
]))}

R04–R06 仅为组合候选 G1，必要性和组合逻辑均未赋值。R08、R09 共享点位但不借用岗位；R12、R13 同点对应不同危害。R10 跨表引用暂不确认覆盖全部路线。没有对其余材料强建不存在的控制链。

## 4. 缺陷变体与回归证据

${variantStats}。以下是检查输入的预期表现，全部与本次实际输出一致。FAIL 只针对构造的局部主张；TECHNICAL 与 MANUAL 是处理路径，不是新增的专业结论。每个变体记录来源、差异、输入摘要、应命中和禁止命中项。复核签名为空，不计入已锁定的重大漏报分母。

${table(['用例','原型位置','变更','预期 / 命中','不得命中','阻断对象'],variants.map(v=>[v.id,v.anchor,v.change,[v.expected.state,...v.expected.hit].join(' · '),v.forbid.join('、'),v.expected.block??'无']))}

## 5. 专家复核怎么执行

1. 协调人复制 [待核任务包](../benchmark/m0/generated/review-queue.json) 到仓库外受控目录，使用新文件名。逐项核对企业匿名键、模板族、许可凭证、脱敏签核和原件摘要。填写 enterprise、permit、redactionSignoff，提供五段既有人工基线 minutes（准备、核对、误报处理、复核、报告，单位为人分钟）。未知时不填，不能填零代替；资料变更应建立新版再发卷。独立盲测只能另引未曝光、不同企业及模板族的授权材料。
2. 协调人按不同访问权限分发 A、B 两份空白答卷和对应原件。不得同时发送对方答卷、候选答案或缺陷预期。每项回填 sourceChecked、reason、独立签署凭证编号 signature 及 answer；relation、criterion 用受控键，decision 取 PASS、FAIL、UNKNOWN、NOT_APPLICABLE。category 为 identity、scope、method、control、criterion 或 monitoring；非 FAIL 只用 unrated，确认缺陷须定 major 或 ordinary 后锁定。
3. 协调人比对。只向独立第三人提供争议和原文；从差异文件单独取出 arbitrationTemplate 填写。不能裁定时用 sample、anchor、defer、signature 四项记录延期，保留分歧，禁止锁定。未核原件、重复签署编号、缺项、过期比对摘要及第三人与前两人重复均阻断。
4. 锁定后将摘要另交保管人，复验时重新组装比对。快照为候选版本，非电子签章或访问控制系统。执行人身份、隔离环境、签署真伪、授权范围、重大缺陷清单及规则发布仍需负责人核准。禁止将答卷、签名及真实盲测集提交到代码仓库。

以下为项目根目录的命令格式。用受控目录的完整路径替换文件名；输出文件必须不存在。无分歧时省略 third.json。旧版数组仍可查结构，不可直接通过基线门槛。

\x60\x60\x60bash
npm run m0:review -- issue batch.json A.json B.json
npm run m0:review -- compare batch.json A.json B.json diff.json
npm run m0:review -- lock batch.json A.json B.json snapshot.json third.json
npm run m0:review -- verify snapshot.json SHA256
npm run m0 -- snapshot.json --sha256=SHA256 --require-baseline
\x60\x60\x60

## 6. 工程测试与专业准入

${table(['检查','实测或门槛','处理'],[
 ['项目自动化测试',`${count('pass')}/${total} 通过，跳过 ${count('skipped')}`,`覆盖 ${files.length} 个测试文件；变体为其中一组断言，不另加到测试总数`],
 ['M0 独立严格类型检查','通过','验证本批模块、入口与测试'],
 ['项目全量类型检查',timeSummary,'不把本批结果等同于整个应用可发布'],
 ['公开报告运行所载正式登记',`开发及盲测合计 ${gate.登记}；盲测 ${gate.盲测登记}；核定候选 ${gate.共识候选}`,'本报告不导入私人答卷；未载入不等于企业没有资料'],
 ['专业门槛','未通过',gate.blockers.join('；')],
 ['关键字段提取正确率 / 发现准确率','目标 ≥95% / ≥85%；均不可计算','无独立人工基准和模型原始输出，不能用 88 个映射任务替代正确率'],
 ['重大缺陷漏报 / 普通缺陷召回率 / 无法判定占比','重大漏报目标 0 项；三项均不可计算','需事先锁定缺陷与适用范围，按套记录分子分母并分别解盲'],
 ['总审核工时节约','目标 ≥50%；不可计算','缺同范围五段人工及辅助计时，不用测试运行时长折算']
])}

**阶段决定：** M0-A 允许启动 M1 导入核对。第三方审核报告仅供参考。M0-B 按规则核准依据、适用条件与正反例，确定性执行可自动回归；专业判断仍需双人独立复核与第三人裁定。M0-C 试点另需授权脱敏样本、独立盲测、漏误报评估与五段实测工时。上述完整基线检查不作为开发启动条件。

## 7. 复现与附件

项目根目录运行 \x60npm run m0 -- --gaps\x60 核对覆盖，\x60npm run m0 -- --source=CN04\x60 查看样本索引，\x60npm run m0:report\x60 重跑检测并刷新本公开报告及派生文件。\x60npm run m0 -- --require-baseline\x60 未带快照时必须以非零状态退出。

- [字段、关系和定位键](../benchmark/m0/generated/annotations.json) · [匿名变体与预期](../benchmark/m0/generated/variants.json) · [验收统计](../benchmark/m0/generated/checks.json)
- [原件清单](../benchmark/samples/manifest.json) · V2.1 规则表 ${rules.length} 行，按 LF 拼接后 SHA-256：${rulesHash}
`;
if(!existsSync(dataDir))mkdirSync(dataDir);
for(const [name,data] of Object.entries(outputs))writeFileSync(join(dataDir,name),JSON.stringify(data,null,2)+'\n');
writeFileSync(join(root,'docs','M0验收报告.md'),report);
console.log(JSON.stringify(outputs['checks.json'],null,2));
console.log(variantStats);
