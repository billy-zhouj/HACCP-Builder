import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import catalog from './catalog.json';
import {prpMentions} from '../../src/lib/prpMentions';
// One traceable review probe per reference; these are not site evidence.
const probes:Record<string,[number,string,string,string]>={
 MY03:[43,'11','MENTION','储存工序名'],FSA01:[126,'10','FORM','化学品供应方表头'],FSA02:[7738,'13','FORM','清洁检查表'],
 FSIS01:[303,'13','CANDIDATE','笼具清洁与其他控制并列，需核对跨行工序'],FSIS02:[759,'17','MENTION','返工及在制品标题'],FSIS03:[312,'17','GUIDANCE','返工控制清单'],FSIS04:[336,'17','GUIDANCE','返工控制清单译文'],FSIS05:[325,'10','OTHER_CONTROL','收货温控需区分CCP'],
 AFDO01:[223,'5','GUIDANCE','厨房布局说明'],AFDO02:[84,'10','CANDIDATE','包材异物依赖供方保证及接收检查'],AFDO03:[83,'10','NO_HAZARD_ROW','未识别危害行不可沿用共享控制'],AFDO04:[90,'11','MISMATCH','异物与增殖理由未直接对应'],AFDO05:[164,'10','CANDIDATE','寄生虫控制依赖获准供应方，核查表非执行证明'],AFDO06:[90,'10','NO_HAZARD_ROW','未识别危害行不可沿用共享控制'],AFDO07:[39,'15','OTHER_CONTROL','标签处置引用CCP'],
 CN01:[118,'13','MENTION','清洗消毒职责'],CN02:[344,'10','CANDIDATE','来料合格供应商及检验证明与后续杀菌并列'],CN03:[31,'10','MENTION','交付条件提到供方证明'],CN04:[473,'17','OTHER_CONTROL','OPRP偏离处置允许返工不等于常规回用']
};
export function sampleReviews(query='') {return catalog.references.map(([id])=>{
 const base=`${__dirname}/../samples/${id}/text.`;const text=readFileSync(base+(existsSync(base+'txt')?'txt':'md'),'utf8');
 const hits=prpMentions({name:id,sha256:createHash('sha256').update(text).digest('hex'),parser:'benchmark-text',template:false,issues:[],anchors:text.split(/\r?\n/).map((raw,i)=>({raw,at:String(i+1),heading:''}))});
 const [line,chapter,status,note]=probes[id];
 const anchor=hits.find(h=>h.chapter===chapter&&h.at===String(line));
 if(!anchor)throw Error('Review anchor changed '+id+':'+line);
 const screened=Array.from(new Map(hits.filter(h=>h.screen!=='MANUAL').map(h=>[h.at,h.screen])));
 return {id,line,chapter,status,note,screen:anchor.screen,screened,hash:anchor.hash,verified:false,previewOnly:true,counts:Object.fromEntries(Array.from({length:14},(_,i)=>[i+4,hits.filter(h=>Number(h.chapter)===i+4).length])),hits:query===id?hits:undefined};
});}
if(/prpSamples\.[tj]s$/.test(process.argv[1]||''))console.log(JSON.stringify(sampleReviews(process.argv[2])));
