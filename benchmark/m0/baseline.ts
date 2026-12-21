import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {knowledgeSnapshot} from './knowledgeApproval';
export const sum=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const text=(file:string)=>readFileSync(join(__dirname,file),'utf8').replace(/\r\n/g,'\n').trimEnd();
const raw=text('baseline-96f1736.json');
if(sum(raw)!=='883e3d37c8eb1afbac202b3dd7661816def335ecf95ef5ede0b6cc9ed8a2862e')throw Error('历史基线内容已改变');
export const baseline=JSON.parse(raw) as {snapshot:ReturnType<typeof knowledgeSnapshot>;inputs:{file:string;hash:string}[];authorization:unknown;knowledge:unknown;second:string};
export function secondRows(auth:unknown,body=text('review-20261221-second.tsv')){
 if(JSON.stringify(auth)!==JSON.stringify(baseline.authorization)||sum(body)!==baseline.second)throw Error('授权或二审转述记录不符');
 return body.split('\n').slice(1).map(line=>line.split('\t'));
}
export function verifyInputs(full:boolean){
 for(const {file,hash} of baseline.inputs){
  if(!full&&!file.endsWith('.xml'))continue;
  if(sum(readFileSync(join(__dirname,'sources',file)))!==hash)throw Error('来源变化，须重新评估影响及授权：'+file);
 }
}
