import {createHash} from 'node:crypto';
import {parseStudyFile} from './studyParsers';
import {guard, type Source} from './planImport';

export async function parseEnterpriseFile(name:string,bytes:Uint8Array):Promise<Source>{
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const result=await parseStudyFile(name,bytes);
  const title=[name,...result.anchors.slice(0,4).map(a=>a.raw.slice(0,100))].join(' ');
  const template=/模板|空白表|template/i.test(title);
  const example=/示例|样例|范例|样本|范本|示范|example|sample|model haccp plan/i.test(title);
  return {name,sha256,parser:result.parser,template,example,issues:result.issues,
    anchors:result.anchors.map(({at,raw,heading,hold,field})=>({at,raw,heading,field:field??undefined,hold:hold??guard(raw,template)}))};
}
