import {createHash} from 'node:crypto';
import {monitorHints} from '@/modules/imports/pdfMonitor';
import {parseStudyFile} from '@/lib/studyParsers';
import {guard, type Source} from '@/lib/planImport';

export async function parseEnterpriseFile(name:string,bytes:Uint8Array):Promise<Source>{
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const result=await parseStudyFile(name,bytes);
  const title=[name,...result.anchors.slice(0,4).map(a=>a.raw.slice(0,100))].join(' ');
  const template=/模板|空白表|template/i.test(title);
  const example=/示例|样例|范例|样本|范本|示范|example|sample|model haccp plan/i.test(title);
  const hints=monitorHints(result.anchors);
  return {name,sha256,parser:result.parser,template,example,issues:result.issues,
    anchors:result.anchors.map(({at,raw,heading,hold,field,locator,locatorKind})=>{
      if(hints.has(at))heading=hints.get(at)!;
      if(locatorKind==='SHEET_CELL'){
        const header=Array.isArray(locator.headerRows)&&locator.headerRows.includes(locator.row);
        if(header)return {at,raw,heading,hold:'表头（不评价）'};
        if(locator.formula)return {at,raw,heading,hold:'公式值待核'};
        const sheet=String(locator.sheet??'').trim();
        if(/^(危害分析(?:工作)?表?|(?:HACCP)?控制计划表?)$/i.test(sheet))heading=sheet+' / '+heading;
      }
      return {at,raw,heading,field:field??undefined,hold:hold??guard(raw,template)};
    })};
}
