import { NextResponse } from "next/server";
import { db } from "@/infra/db";
import { getCurrentUser } from "@/infra/session";
import { studyApiHandler } from "@/lib/studyRoute";
import { readGraph, recordGraph } from "@/lib/studyGraph";

export const dynamic = "force-dynamic";
type Context = {params:{studyId:string;revisionId:string}};
export const GET = studyApiHandler(async (req:Request,{params}:Context)=>{
  const user=await getCurrentUser();
  if(!user) return NextResponse.json({error:"未授权"},{status:401});
  const base=new URL(req.url).searchParams.get("base") || undefined;
  const query=new URL(req.url).searchParams;
  const offset=Number(query.get("offset")??0),limit=Number(query.get("limit")??100);
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>200) return NextResponse.json({error:"分页参数无效"},{status:422});
  return NextResponse.json(await readGraph(db,user.id,params.studyId,params.revisionId,base,offset,limit),{headers:{"Cache-Control":"private, no-store"}});
});
export const POST = studyApiHandler(async (req:Request,{params}:Context)=>{
  const user=await getCurrentUser();
  if(!user) return NextResponse.json({error:"未授权"},{status:401});
  return NextResponse.json(await recordGraph(db,user.id,params.studyId,params.revisionId,await req.json().catch(()=>null)));
});
