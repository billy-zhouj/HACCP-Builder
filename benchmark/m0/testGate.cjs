const {spawnSync}=require('node:child_process');
const {readdirSync}=require('node:fs');
const {resolve}=require('node:path');
const controlled=require('./controlled-tests.json');
const mode=process.argv[2];
if(!['public','full'].includes(mode)||new Set(controlled).size!==53||controlled.length!==53)throw Error('Invalid test profile');
const root=resolve(__dirname,'../..');
const files=[...readdirSync(resolve(root,'tests')).filter(f=>f.endsWith('.test.ts')).map(f=>'tests/'+f),...readdirSync(resolve(root,'tests/controlled')).filter(f=>f.endsWith('.test.ts')).map(f=>'tests/controlled/'+f)];
const args=['--import','tsx','--test','--test-reporter=tap'];
if(mode==='public'){
 const names=controlled.map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
 args.push('--test-skip-pattern=^(?:'+names.join('|')+')$');
 console.log('NOT RUN: restricted-source tests:',controlled.length,controlled);
}
const run=spawnSync(process.execPath,[...args,...files],{cwd:root,encoding:'utf8',maxBuffer:16e6});
if(run.error)throw run.error;
process.stdout.write(run.stdout);process.stderr.write(run.stderr);
const count=k=>Number(run.stdout.match(new RegExp('^# '+k+' (\\d+)','m'))?.[1]);
if(run.status!==0||count('fail')!==0||count('skipped')!==0||count('todo')!==0||!(count('pass')>=(mode==='public'?304:357))){
 const summary={status:run.status,signal:run.signal,error:run.error&&run.error.message,stdoutBytes:Buffer.byteLength(run.stdout||''),stderrBytes:Buffer.byteLength(run.stderr||''),counts:{pass:count('pass'),fail:count('fail'),skipped:count('skipped'),todo:count('todo')}};
 console.error('Test gate diagnostics:',JSON.stringify(summary));
 if(run.stderr)console.error('--- child stderr tail ---\n'+run.stderr.slice(-4000));
 throw Error('Incomplete test run: '+mode);
}
for(const name of controlled){
 const ran=run.stdout.includes('# Subtest: '+name+'\n');
 if(ran!==(mode==='full'))throw Error('Wrong test profile: '+name);
}
