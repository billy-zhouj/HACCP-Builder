import type {StudyParsedAnchor as Anchor} from '../../studyParsers';

export const aliases:Record<string,string>={
  '原辅料名称':'material','包材名称':'packMaterial','产品名称及成分':'formula','成分':'ingredients','包装':'packDescription','贮存条件和保质期':'storage','标签说明':'labeling',
  '生产地址':'site','部门范围':'departments','产品范围':'productScope','外部过程':'externalProcess','岗位职责':'duty','复合配料':'compound','设备名称':'equipment','设备设施':'equipment','工艺流程':'flow','工序名称':'step','包装材料':'packMaterial','原料名称':'material','主要设备':'equipment',
  '包装方式':'packagingType','包装形式':'packagingType','包装类型':'packagingType','packaging':'packagingType','packaging type':'packagingType',
  '食品类别':'foodCategory','产品类别':'foodCategory','food category':'foodCategory','预期用途':'intendedUse','预期使用方式':'intendedUse','intended use':'intendedUse',
  '适宜人群':'intendedConsumer','消费人群':'intendedConsumer','预期消费者':'intendedConsumer','intended consumer':'intendedConsumer',
  '保质期及贮存条件':'shelfLifeAndStorage','保质期和贮存条件':'shelfLifeAndStorage','特殊过程':'process','外包过程':'outsourcing',
  '公司名称':'company','企业名称':'company','文件编号':'documentCode','生效日期':'effectiveDate','版本号':'edition','受控状态':'controlled',
  '公司地址':'address','企业地址':'address','产品名称':'productName','产品描述':'description','保质期':'shelfLife','贮存条件':'storage','储存条件':'storage',
   'packaging spec’s':'packagingSpec',"packaging spec's":'packagingSpec',"labeling req's":'labeling','time/shelf life':'shelfLife','产品执行标准':'standard','适用范围':'scope','原辅料':'ingredients','配料表':'ingredients','ingredients':'ingredients','products':'productName','shelf life':'shelfLife','storage conditions':'storage'
};
export const normalize=(s:string)=>s.trim().replace(/^\d{1,2}(?:[.、)]\s*|\s+)(?=[一-龥])/,'').replace(/[:：]$/,'').replace(/([一-龥])\s+(?=[一-龥])/g,'$1').trim().toLowerCase();
export function fieldName(s:string){const k=normalize(s);return Object.hasOwn(aliases,k)?aliases[k]:null;}
export type ContextLine={section:string;role:string;table:string;column:string;row:string;headerAt:string;hold:string};
const cue=/^(?:程序编号|控制编号|表单编号|记录编号|必填字段|记录字段|检查时间|检查结果|批次|签名|设备名称|监控方法|控制措施|验证方法|process step|date|time|ccp\s*#|name|product name|工序|序号|日期|项目|部门|姓名|编号|检查项目|修订区分|目标层级|颜色|标准要求|职责|记录人|负责人|产品|规格|参数|单位|结果|备注)$/i;
const short=(s:string)=>s.trim().replace(/\s+/g,' ').slice(0,100);
export const position=(a:Anchor,i:number)=>`${a.at} #${i+1}`;
function coordinate(a:Anchor){
  const m=/^T(\d+)R(\d+)C(\d+)$/.exec(a.at);
  if(m)return {table:'T'+m[1],row:+m[2],col:+m[3]};
  if(a.locatorKind==='SHEET_CELL')return {table:'S'+a.locator.sheetIndex,row:Number(a.locator.row),col:Number(a.locator.col)};
}
export function structure(anchors:Anchor[]){
  const lines:ContextLine[]=[],tables=new Map<string,Map<number,Map<number,number>>>();
  let path:{code:string;title:string}[]=[],page:unknown;
  const section=()=>path.map(x=>x.title).join(' › ');
  for(const [i,a] of anchors.entries()){
    const cell=coordinate(a),s=a.raw.trim();
    const info:ContextLine={section:'',role:'其他',table:'',column:'',row:'',headerAt:'',hold:a.hold||''};
    lines.push(info);
    if(cell){
      const {table,row,col}=cell;
      if(!tables.has(table))tables.set(table,new Map());
      const rows=tables.get(table)!;
      if(!rows.has(row))rows.set(row,new Map());
      rows.get(row)!.set(col,i);
      info.table=table;info.role='表格';info.section=table.startsWith('S')?String(a.locator.sheet):section();
      if(a.locator.formula||a.locator.merge||a.locator.mergeRange)info.hold='公式或合并单元格待核';
      continue;
    }
    if(!['PARAGRAPH','PDF_LINE'].includes(a.locatorKind))continue;
    if(a.locatorKind==='PDF_LINE'&&page!==a.locator.page){page=a.locator.page;path=[];}
    if(/(?:\t+|[.…·]{3,})\s*\d+\s*$/.test(a.raw)){info.role='目录';continue;}
    const numbered=/^(\d{1,2}(?:\.\d{1,3}){0,6})[、.\s]*([\u4e00-\u9fffA-Za-z].*)$/.exec(s);
    const title=s.length<=120&&!/[，。；！？;?]/.test(s)&&!fieldName(s)&&!/^\d+[.)、]\s/.test(s);
    if(title&&numbered){
      const code=numbered[1];path=path.filter(x=>code.startsWith(x.code+'.'));
      path.push({code,title:short(s)});info.role='章节';
    }else if(title&&/^(?:第[一二三四五六七八九十百\d]+[章节]|[一二三四五六七八九十]+、|[A-Z][A-Z /&()-]{4,}$|Hazard Analysis Table:|HACCP Summary Table:|.+[-–] Template$|示例$|举例$|填写说明$|附录[A-Z])/.test(s)){
      path=[{code:'',title:short(s)}];info.role='章节';
    }else info.role='正文';
    info.section=section();
  }
  const left=new Map<number,number>();
  for(const [name,rows] of tables){
    const headers=new Map<number,number>();let title='',previous=0;
    for(const [r,cells] of rows){
      const filled=[...cells.values()].filter(i=>anchors[i].raw.trim());
      if(r!==previous+1||!filled.length)headers.clear();previous=r;
      if(!filled.length)continue;
      const first=filled[0],raw=anchors[first].raw.trim();
      const banner=filled.length===1&&!!anchors[first].hold&&/跨列|横向合并/.test(anchors[first].hold!);
      const hits=filled.filter(i=>fieldName(anchors[i].raw)||cue.test(normalize(anchors[i].raw))).length;
      const header=filled.length>=2&&(hits>=2||(!headers.size&&filled.length>=3&&cue.test(normalize(raw))))&&!filled.some(i=>/[:：]\s*\S/.test(anchors[i].raw)&&fieldName(anchors[i].raw.split(/[:：]/)[0]));
      if(banner){title=short(raw);headers.clear();}
      if(header)headers.clear();
      for(const [col,i] of cells){
        const line=lines[i];if(!anchors[i].raw.trim())continue;
        if(title)line.table=name+' · '+title;
        if(banner){line.role='表题或说明';continue;}
        if(header){headers.set(col,i);line.role='表头';continue;}
        const prev=cells.get(col-1);
        if(prev!==undefined&&fieldName(anchors[prev].raw)&&!headers.size)left.set(i,prev);
        const h=headers.get(col);
        if(h!==undefined){line.column=short(anchors[h].raw);line.headerAt=position(anchors[h],h);if(anchors[h].hold)line.hold='表头待核';}
        if(col>1&&cells.get(1)===first)line.row=short(raw);
        if(!line.column&&name.startsWith('S')&&Array.isArray(anchors[i].locator.headerPath)){
          const labels=anchors[i].locator.headerPath as string[];
          if(labels.length&&labels.at(-1)!==anchors[i].raw)line.column=short(labels.join(' / '));
        }
      }
    }
  }
  return {lines,left,tables:tables.size};
}
