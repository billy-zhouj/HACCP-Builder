// Synthetic diagnostics: not an accuracy estimate. Never bless a false positive.
process.chdir(require('node:path').resolve(__dirname,'../..'));
process.env.TSX_TSCONFIG_PATH=process.cwd()+'/tsconfig.json';require('tsx/cjs');
const {project}=require('../../src/modules/professional/facts/index.ts');
const scope={tenant:'synthetic',plan:'v',scenario:'base',product:'p'};
for(const [group,values] of Object.entries({industry:['燕麦饮','冻干榴莲','食用菌粉','海藻凝胶'],template:['示例：真空包装','如采用真空包装，请说明','可选真空包装','是否使用真空包装？'],negative:['未采用真空包装','取消真空包装','本产品并未使用真空包装','不排除使用真空包装'],unknown:['ZX-917','复配物 QX','内部代号 A17','样品 X-1']})){
 let n=0;
 for(const value of values){
 const material=['industry','unknown'].includes(group);
 const f=project({id:'p',name:group==='industry'?value:'样品',ingredients:material?[{id:'m',name:value}]:[],packagingType:material?'袋装':value,processSteps:[]},scope,'1');
 const role=f.materials[0]?.role;
 const ok=material?(group==='industry'?!!role&&role!=='待辨识':role==='待辨识'):!f.packaging.includes('真空');
 console.log(group,value,role,f.packaging,ok?'PASS':'GAP');n+=Number(ok);
 }console.log(group,n,'/',values.length);
}
