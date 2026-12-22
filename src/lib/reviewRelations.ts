export type Evidence={index:number;at:string;raw:string;heading:string};
export type Finding={index:number;at:string;raw:string;kind:string;message:string;related?:Evidence};
export const norm=(s:string)=>s.normalize('NFKC').replace(/\s/g,'');
export const leaf=(s:string)=>norm(s.split(' / ').at(-1)??'');
export function rowId(at:string){
  const m=/^(S\d+!)[A-Z]+(\d+)$/.exec(at);
  return m?m[1]+m[2]:/^(T\d+R\d+)C\d+$/.exec(at)?.[1];
}
const code=(s:string)=>{
  const m=/^(CCP|OPRP)[-—_#]?0*(\d+)$/i.exec(norm(s));
  return m?m[1].toUpperCase()+m[2]:null;
};
function tokens(s:string){
  if(/等|详见|参照|附件|另见|按.*执行|[()（）]/.test(s)||s.length>1200)return [];
  return s.normalize('NFKC').split(/(?:→|->|、|,|;|\n)+/).map(norm).filter(Boolean);
}
export function reviewRelations(rows:Map<string,Evidence[]>,findings:Finding[],checked:Set<number>){
  const joins=new Map<string,{analysis:Evidence[];plan:Evidence[]}>();
  function compare(a:Evidence,b:Evidence,message?:string,kind='建议修订'){
    checked.add(b.index);
    if(message)findings.push({...b,kind,message:`对照 ${a.at}：${message}`,related:a});
  }
  function idPair(a:Evidence,b:Evidence){
    const x=code(a.raw),y=code(b.raw);
    if(x&&y)compare(a,b,x===y?undefined:`编号 ${x} 与 ${y} 不一致。核实是否为同一控制点及版本，再同步编号或补充对应说明。`);
    else compare(a,b,'编号存在多值或格式不明，请人工确认对应关系。','待核实');
  }
  for(const row of rows.values()){
    function one(re:RegExp){const found=row.filter(x=>re.test(leaf(x.heading)));return found.length===1?found[0]:undefined;}
    const a=one(/^(同一工序)?危害分析(?:表)?(?:控制点|CCP)?编号$/i),b=one(/^控制计划(?:表)?(?:控制点|CCP)?编号$/i);
    if(a&&b)idPair(a,b);
    const product=one(/^产品(名称|编号)$/),step=one(/^(工序|工序名称|加工步骤)$/),hazard=one(/^(危害名称|危害描述|显著危害|危害)$/);
    const ref=one(/^(CCP编号|控制点编号|关键控制点编号)$/i);
    if(product&&step&&hazard&&ref){
      const role=/^危害分析(?:工作)?表?\s*\//.test(ref.heading)?'analysis':/^(?:HACCP)?控制计划表?\s*\//i.test(ref.heading)?'plan':null;
      if(role){
        const key=JSON.stringify([product,step,hazard].map(c=>norm(c.raw)));
        const group=joins.get(key)??{analysis:[],plan:[]};group[role].push(ref);joins.set(key,group);
      }
    }
    for(const [left,right,what] of [
      [/^(完整)?(?:工艺流程|工序清单|生产流程)$/,/^危害分析(?:表)?(?:覆盖工序|工序清单)$/,'工序'],
      [/^(实际|产品)?配方(?:\(全部直接配料\))?$|^直接配料清单$/,/^(?:成品|标签)?配料(?:声明|表|清单)$/,'配料']
    ] as const){
      const src=one(left),dst=one(right);if(!src||!dst)continue;
      const x=tokens(src.raw),y=new Set(tokens(dst.raw));if(!x.length||!y.size)continue;
      const missing=x.filter(t=>!y.has(t));
      compare(src,dst,missing.length?`${what}“${missing.slice(0,5).join('、')}”未按原名对应。核对同义名称、合并项及适用范围；确认遗漏后补充${what}或注明映射依据。`:undefined);
    }
    const why=one(/^(同一危害|显著性|危害)?判定(?:理由|依据)$/),result=one(/^(是否显著|显著性(?:结论|判定|评价))$/);
    if(why&&result){
      const m=/(?:必须列为|应列为|判为|判定为|评为)(非显著|不显著|显著)(?:危害)?[。.]?$/.exec(norm(why.raw));
      const v=norm(result.raw);const yes=/^(?:是|显著|显著危害|是\(显著\))$/.test(v);
      if(m&&!/不应|不宜|不必|并非|若|如果|除非|未判/.test(why.raw)&&(yes||/^(?:否|否\(非显著\)|(?:判为)?(?:不|非)显著(?:危害)?|无需列为显著)$/.test(v)))
        compare(why,result,(m[1]==='显著')===yes?undefined:'判定理由与显著性结论相反。请复核本企业判定矩阵、评价记录和适用版本，说明最终选择。');
    }
    const limit=one(/^(关键限值|行动准则|适用判据)$/),object=one(/^(显著危害|危害描述)$/);
    if(limit&&object&&/农残|农药残留/.test(object.raw)&&/重金属/.test(object.raw)&&/铅|镉|汞|砷/.test(limit.raw)&&!/农残|农药|详见|依据|执行|参照|附件|标准|GB\s*\d/i.test(limit.raw)){
      compare(object,limit,'对象含农药残留，本栏仅能识别部分指标，未见农残对应依据。请按各危害核对验收标准及受控引用；如已另列，补充文件索引。','待核实');
    }
  }
  for(const {analysis,plan} of joins.values()){
    if(analysis.length===1&&plan.length===1)idPair(analysis[0],plan[0]);
    else if(analysis.length&&plan.length)compare(analysis[0],plan[0],'相同产品、工序、危害对应多个条目，不能自动配对，请确认版本及控制点。','待核实');
  }
}
