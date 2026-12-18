import {guideIndex,reviewGroup} from '../../src/lib/guideReview';
const [key,id]=process.argv.slice(2);
import {seafoodReview,seafoodLookup} from '../../src/lib/seafoodGuide';
if(key==='SEAFOOD')console.log(JSON.stringify(id?seafoodLookup(id,process.argv.slice(4).join(' ')):seafoodReview(),null,2));
else if(key && key!=='FDA' && key!=='FSIS')throw Error('FDA、FSIS 或 SEAFOOD');
if(!key)for(const s of seafoodReview().index!)console.log('SEAFOOD',s.id,s.first,s.last,s.label);
if((key==='FDA'||key==='FSIS') && id)console.log(JSON.stringify(reviewGroup(key,id),null,2));
else for(const name of ['FDA','FSIS'] as const){
 if(key && key!==name)continue;
 const d=guideIndex(name);
 console.log(name,d.pages.length,'页',d.rows.length,'行');
 for(const [code,g] of Object.entries(d.groups))console.log(code,g.first,g.last,'food' in g?g.food+' '+g.mode:g.section+' '+g.step.split('\n')[0]);
}
