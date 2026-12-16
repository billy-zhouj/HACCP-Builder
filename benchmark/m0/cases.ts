import type {Study} from './scope';
export const asOf='2026-01-01';
export const shared:Study={site:'F',study:'S',revision:'r1',products:['P1','P2','P3'],slots:['entry'],
  modules:[{version:'m1',process:'common',steps:['s1','s2']},{version:'m2',process:'alternate',steps:['s3']}],
  bindings:['P1','P2','P3'].map(product=>({product,slot:'entry',version:'m1',from:asOf,
    action:product==='P3'?'exclude':'share',reason:product==='P3'?'独立路线':'共用路线已核对',evidence:'confirmed'}))};
export const missing=structuredClone(shared);
missing.bindings[2]={...missing.bindings[2],action:'replace',replacement:'m2',reason:''};
export const scenarios=[
  {id:'A33',source:'MY03',anchor:'p1',variant:'匿名构造两项共用一项排除，模拟换版',input:shared,expected:['PASS','PASS','NOT_APPLICABLE'],hit:['RV-01'],forbid:['HA-02'],blocked:['P1','P2'],signatures:[]},
  {id:'A34',source:'CN03',anchor:null,variant:'仅按设计合成第三项缺例外理由，原件页表未复核',input:missing,expected:['PASS','PASS','UNKNOWN'],hit:['HA-02'],forbid:['RV-01'],blocked:['P3'],signatures:[]}
];
