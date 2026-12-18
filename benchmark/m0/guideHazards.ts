import {seafoodHazards,fsisHazards} from '../../src/lib/guideHazards';
import {terms,resolveHazard,termVersion} from '../../src/lib/hazardTerms';
const s=seafoodHazards(),f=fsisHazards(),q=process.argv.slice(2).join(' ');
const match=resolveHazard(q),id=match.candidates[0]?.id;
console.log(JSON.stringify(q?{match,seafoodHash:s.hash,fsisHash:f.hash,marks:s.marks.filter(m=>m.hazardId===id),text:s.text.filter(t=>t.hazardId===id),rows:f.rows.filter(r=>r.hits.some(h=>h.hazardId===id))}:{termVersion,total:terms.length,marks:s.marks.length,text:s.text.length,rows:f.rows.length,review:f.rows.filter(r=>r.status==='MANUAL').length,noCommon:f.rows.filter(r=>r.status==='NO_COMMON').length,unmapped:f.rows.filter(r=>r.status==='UNMAPPED').map(r=>r.row.id)},null,2));
