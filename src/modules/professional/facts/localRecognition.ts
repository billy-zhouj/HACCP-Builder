import {execFile} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {z} from 'zod';
import {type rasterFlow} from '@/modules/professional/facts/pdfFlow';

const schema=z.array(z.object({text:z.string().max(180),score:z.number().min(0).max(1)})).max(64);
let active=0;
export async function recognizeBoxes(raster:NonNullable<ReturnType<typeof rasterFlow>>,data:Uint8Array,report:(reason:string)=>void=()=>{}){
 const fail=(reason:string)=>{report(reason);return undefined;};
 if(active>=2)return fail('识别繁忙，请稍后重试');
 if(raster.boxes.length>64)return fail('超出64框限制');
 active++;
 try{
  const config=path.resolve('.venv-c5/runtime.json');
  const runtime=existsSync(config)?z.object({python:z.string(),versions:z.array(z.string()).length(3),sha256:z.string().length(64)}).parse(JSON.parse(readFileSync(config,'utf8'))):undefined;
  const python=process.env.C5_PYTHON||runtime?.python;
  if(!python||!path.isAbsolute(python)||!existsSync(python))return fail('未配置有效的 Python 绝对路径');
  const model=path.resolve(process.env.C5_OCR_MODEL||'.venv-c5/rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx');
  if(!existsSync(model))return fail('本地模型缺失');
  const expected=process.env.C5_OCR_SHA256||runtime?.sha256;
  if(!expected||createHash('sha256').update(readFileSync(model)).digest('hex')!==expected.toLowerCase())return fail('模型校验未通过');
  const script=path.resolve('src/modules/professional/facts/flowOcr.py');
  const stdout=await new Promise<string>((resolve,reject)=>{
   const proc=execFile(python,['-I',script,model,JSON.stringify(runtime?.versions??['2.4.1','4.13.0','1.20.1'])],{windowsHide:true,timeout:25000,maxBuffer:128*1024},(err,out)=>err?reject(err):resolve(out));
   proc.stdin?.on('error',reject);
   proc.stdin?.write(JSON.stringify({width:raster.width,height:raster.height,boxes:raster.boxes})+'\n');
   proc.stdin?.end(data);
  });
  const result=schema.parse(JSON.parse(stdout));
  if(result.length===raster.boxes.length)return raster.boxes.map((b,i)=>({...b,...result[i]}));
  return fail('结果数量与框数不一致');
 }catch(error){
  const e=error as {killed?:boolean;code?:number|string};
  return fail(e.killed?'推理超时':e.code===42?'依赖版本不匹配':e.code?'本地推理失败，请检查运行依赖':'配置或结果格式异常');
 }finally{active--;}
}
