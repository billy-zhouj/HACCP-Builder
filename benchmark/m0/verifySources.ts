import {join} from 'node:path';
import {existsSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {archive, intact, snapshots, provenance} from '../../src/lib/m0bSources';
import {checks} from '../../src/lib/m0b';

import {codex75,codexIntact,localGuides,guideIntact,references} from '../../src/lib/hazardKnowledge';

import {seafood,seafoodReview,seafoodIndex} from '../../src/lib/seafoodGuide';
import {isoManufacturing,isoCommon} from '../../src/lib/isoPathways';
async function verify() {
  for (const source of [...snapshots,codex75]) {
    const file=join(archive,source.file);
    if (process.argv.includes('--restore') && !existsSync(file)) {
      const response=await fetch(source.url,{signal:AbortSignal.timeout(30000)});
      if(!response.ok) throw Error(`${source.file}: HTTP ${response.status}`);
      const data=Buffer.from(await response.arrayBuffer());
      if(createHash('sha256').update(data).digest('hex')!==source.sha256)
        throw Error(`${source.file}: 内容变化，须独立核查，不更新锁定值`);
      writeFileSync(file,data,{flag:'wx'});
    }
    const ok='key' in source?intact(source):codexIntact();
    console.log(ok?'OK':'MISSING_OR_CHANGED',source.file,source.sha256);
    if(!ok) process.exitCode=1;
  }
  // Supplied copies are not interchangeable with web downloads.
  for(const source of [...localGuides,seafood,isoManufacturing,isoCommon]){
    const ok=guideIntact(source);
    console.log(ok?'OK_LOCAL':'MISSING_OR_CHANGED',source.file,source.sha256);
    if(!ok){
      console.error(`请核对 ${source.originalName} 后提供本地副本 ${join(archive,source.file)}`);
      process.exitCode=1;
    }
  }
  if(process.argv.includes('--require-guides')) for(const ref of Object.values(references)) {
    if(!ref.locator.trim()||!localGuides.some(s=>s.file===ref.file&&s.sha256===ref.sha256)) throw Error(ref.title);
  }
  if(process.argv.includes('--require-guides')) {seafoodReview();seafoodIndex();}
  for(const rule of checks){
    const p=provenance(rule.id);
    if(!p.snapshots.length)throw Error(rule.id);
    console.log(rule.id,rule.clause,p.locator,p.authority);
  }
}
verify().catch(error=>{ console.error(error);process.exitCode=1; });
