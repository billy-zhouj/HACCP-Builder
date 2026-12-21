import {resolve} from 'node:path';
// The approval-bound synchronous audit reader resolves from the repository root.
// Never retain a changed working directory or span an async operation.
export function replay<T>(read:()=>T):T{
 const root=resolve(__dirname,'../..'), before=process.cwd();
 if(before===root)return read();
 process.chdir(root);
 try{return read();}finally{process.chdir(before);}
}
