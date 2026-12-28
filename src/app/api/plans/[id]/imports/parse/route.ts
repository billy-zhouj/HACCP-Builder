import {NextResponse} from 'next/server';
import {getPlanWriteAccess} from '@/modules/auth/access';
import {db} from '@/infra/db';
import {getCurrentUser} from '@/infra/session';
import {importApiHandler} from '@/modules/imports/importRoute';
import {limit} from '@/lib/planImport';
import {parseEnterpriseFile} from '@/lib/enterpriseParse';

export const POST=importApiHandler(async(req:Request,{params}:{params:{id:string}})=>{
  const user=await getCurrentUser();
  if(!user)return NextResponse.json({error:'未授权'},{status:401});
  const access=await getPlanWriteAccess(db,params.id,user.id);
  if(!access)return NextResponse.json({error:'未找到计划'},{status:404});
  if(!access.canWrite)return NextResponse.json({error:'当前账号仅可查看。'},{status:403});
  if(Number(req.headers.get('content-length'))>limit+65536)return NextResponse.json({error:'文件过大'},{status:413});
  const form=await req.formData().catch(()=>null);
  const file=form?.get('file');
  if(!(file instanceof File)||!file.size||file.size>limit||! /\.(pdf|xlsx)$/i.test(file.name))return NextResponse.json({error:'请上传不超过 10 MiB 的 PDF 或 XLSX 原件'},{status:422});
  const parsed=await parseEnterpriseFile(file.name,new Uint8Array(await file.arrayBuffer()));
  return NextResponse.json(parsed,{headers:{'Cache-Control':'no-store'}});
});
