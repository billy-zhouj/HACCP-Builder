// Draft reviewer labels made from source rows, never generated from model output.
// Narrow endpoint: referral for justification mismatch, downstream reliance or classification tension.
export const references:[string,number,string,boolean,string][]=[
 ['AFDO04',90,'Foreign Material',true,'异物判定理由仅讨论生长或交叉污染'],
 ['AFDO01',112,'Pathogens',true,'引用后续步骤，需定位控制点'],
 ['AFDO06',85,'Multiplication',true,'明确依赖后续步骤'],
 ['CN02',344,'致病菌',true,'非显著但依赖后道措施，核实评价前提'],
 ['CN03',224,'金属',true,'过滤属于后道依赖，不等于本步失控'],
 ['CN04',273,'致病菌',true,'需核对多项后续控制的分工'],
 ['CN04',275,'砂石',true,'后续除杂依赖'],
 ['FSIS05',775,'Foreign',true,'可能性否与2P并列，需查表间映射'],
 ['AFDO02',84,'Foreign Material',false,'验收理由直接提及检查'],
 ['AFDO03',82,'Foreign material',false,'明确采购与验收措施'],
 ['CN03',222,'致病菌',false,'水分理由需另作科学复核，不属本项'],
 ['CN04',274,'农残',false,'当前行无后道依赖或分类矛盾'],
 ['FSIS05',773,'Listeria',false,'Yes 与1B并列'],
 ['FSIS05',774,'Antibiotic',false,'供应商资格充分性另评'],
 ['AFDO03',83,'None identified',false,'共享栏不作本行依据']
];
export const decisionReferences=[
 ['risk','111111','PASS'],['risk','011111','UNKNOWN'],['risk','100011','UNKNOWN'],['risk','111101','FAIL'],['risk','111110','UNKNOWN'],
 ['class','1111100','CCP'],['class','1111010','OPRP'],['class','1011010','MANUAL'],['class','1111011','MANUAL'],['class','0011000','PRP'],['class','0011100','MANUAL'],['class','1110100','MANUAL']
] as const;
