// One material at one assessment point. These are not a chronological process log.
export const processVersion='M0B-PROC-1.0';
export const states={
 raw:['生制','生','raw'],cooked:['熟制','全熟'],partial:['部分熟制','预煮'],
 unbaked:['未烘烤','待烤'],baked:['烘焙','烘烤成型'],fullyBaked:['完全烘烤','全烤'],
 roasted:['烘烤','焙炒','烘焙坚果','roasted'],boiled:['水煮'],fried:['油炸'],heated:['热处理'],pasteurized:['巴氏杀菌','巴氏处理'],
 post:['烤后加馅或顶料','烤后加馅','烤后加糖霜','烤后加顶料'],noTop:['烤后无糖霜或顶料'],
 filled:['带馅','夹心'],unfilled:['无馅'],coated:['包衣','涂层'],inclusions:['含夹杂料'],
 whole:['完整','整粒','整块','整果'],cut:['切分','切块'],freshCut:['鲜切'],sliced:['切片'],shredded:['切丝'],grated:['磨碎'],ground:['绞碎','绞肉'],milled:['磨粉','研磨'],
 dry:['干燥','脱水','干制'],freezeDried:['冻干','冷冻干燥'],frozen:['冻结','速冻处理'],fresh:['新鲜'],
 powder:['粉状','粉末'],liquid:['液态','液体'],paste:['膏状','糊状'],puree:['泥状'],concentrate:['浓缩'],dryMix:['干混','干混料'],
 fermented:['发酵'],acidified:['酸化','加酸酸化'],acidic:['酸性'],malted:['制麦芽','麦芽化'],
 highlyRefined:['高度精炼'],notHighlyRefined:['非高度精炼'],coldPressed:['冷榨'],infused:['浸渍'],
 ripened:['成熟干酪'],unripened:['未成熟干酪'],carbonated:['碳酸化'],still:['非碳酸'],formed:['成型'],coldFormed:['冷压成型']
} as const;
export type StateId=keyof typeof states;
const aliases=new Map<string,StateId>();
for(const key of Object.keys(states) as StateId[])for(const name of [key,...states[key]]){
  const word=name.toLowerCase();
  if(aliases.has(word)&&aliases.get(word)!==key)throw Error(name);
  aliases.set(word,key);
}
const exclusive:StateId[][]=[['raw','partial','cooked'],['unbaked','fullyBaked'],['unfilled','filled'],['highlyRefined','notHighlyRefined'],['ripened','unripened'],['carbonated','still'],['powder','liquid'],['whole','ground'],['whole','freshCut'],['whole','sliced'],['whole','shredded'],['whole','grated'],['whole','cut'],['raw','roasted'],['raw','boiled'],['raw','fullyBaked']];
export function normalizeProcess(values:readonly string[]=[]){
 const codes=new Set<StateId>(),unknown:string[]=[];
 for(const v of values){const id=aliases.get(v.normalize('NFKC').trim().toLowerCase());if(id)codes.add(id);else unknown.push(v);}
 const conflicts=exclusive.map(group=>group.filter(x=>codes.has(x))).filter(a=>a.length>1);
 return {version:processVersion,codes:[...codes],unknown,conflicts,previewOnly:true};
}
// Each clause requires one of its alternatives. Never turn a missing state into a negative fact.
export const processRows=new Map<string,StateId[][]>();
function bind(keys:string,...options:StateId[]){
 for(const key of keys.split(' '))processRows.set(key,[...processRows.get(key)??[],options]);
}
bind('A1 A6 A9a A11','unbaked');
bind('A2a A2b A3a A3b A4a A4b A9b A12a A12b','fullyBaked');
bind('A7a A7b','fullyBaked','cooked');
bind('A2a A3a A4a A7a A12a','noTop');bind('A2b A3b A4b A7b A12b','post');
bind('A8 F2b M7a N1a','dryMix');bind('A11 B10a C5a C5b P1b P1d','liquid');
bind('B1b B4b B6b B10b B12 C5c J2a J5a K3b 552-5 560-3 560-4','powder');
bind('B2a D1b K1d K2b','roasted');bind('B2c','powder','freezeDried');bind('B2d B6d','concentrate');bind('B2d B6d','liquid');
bind('B7 552-4','carbonated');bind('B8','still');bind('B11','liquid','powder');
bind('C5f K3a N1b O3a','paste');bind('D1a E1 I1a I1b K1a K1c K2a 554-1 559-1','raw');
bind('D3b D3d','inclusions');bind('E2d H4f','fermented');bind('E2e F3b H2d H4e J3b J4c J6a O2a P1a','dry');
bind('E4a E4b E4c E4d E4e H1 H3 I1a J1 J6a','whole');bind('E4d','ripened');bind('E4e','unripened');
bind('E5a E5b E5c','sliced','shredded','grated');bind('E5c','pasteurized');
bind('G1 557-1','raw','pasteurized');bind('G2a G2b J6b','cooked');bind('G3','raw','partial');
bind('H2a H4a','freshCut');bind('H2b H4b','frozen');bind('H2b H4b','whole','cut','freshCut');
bind('H2c H4c','heated');bind('H2f','coated');bind('H4d','acidified');bind('H5','acidic');bind('H5','puree');
bind('I1b','ground');bind('J2c','malted');bind('J2d','milled');bind('J4a M3a','unfilled');bind('J4b M1b M3b','filled');bind('J4b','partial');
bind('K1b','roasted','boiled');bind('L1d','infused');bind('M1a M4','baked','fried');bind('M1b M2b M3a M3b','baked');bind('M2a','fried');bind('M2c','dry');bind('M5','formed','coldFormed');
bind('O2b','fresh');bind('O3c','dryMix','liquid');bind('563-1','highlyRefined');bind('563-2 563-3','notHighlyRefined');bind('566-6','fresh','dry');
export function processFor(key:string){return processRows.get(key)??[];}
export function reviewProcess(clauses:StateId[][],values:readonly string[]=[]){
 const facts=normalizeProcess(values);
 const known=new Set(facts.codes);
 if(known.has('fullyBaked'))known.add('baked');
 if(known.has('freezeDried'))known.add('dry');
 const missing=clauses.filter(group=>!group.some(id=>known.has(id)));
 const mismatch=missing.filter(group=>group.every(id=>exclusive.some(set=>set.includes(id)&&set.some(x=>known.has(x)))));
 const status=facts.conflicts.length?'CONFLICT':mismatch.length?'PROCESS_MISMATCH':missing.length||facts.unknown.length?'NEED_FACTS':'MANUAL';
 return {...facts,status,missing,mismatch};
}
