import Link from 'next/link';
import {getCurrentUser} from '@/infra/session';
import {redirect} from 'next/navigation';
import {db} from '@/infra/db';
import {listAccessiblePlanIds} from '@/modules/auth/access';
import {intents,isIntent} from '@/domain/plan/planIntent';
import PlanActions from '@/components/PlanActions';

export const metadata={title:'工作台'};
export default async function DashboardPage(){
  const user=await getCurrentUser();
  if(!user) redirect('/login');
  const ids=await listAccessiblePlanIds(db,user.id);
  const plans=await db.plan.findMany({where:{id:{in:ids}},orderBy:{updatedAt:'desc'},include:{
    organization:{select:{name:true}},site:{select:{name:true}},_count:{select:{products:true}},
  }});
  return <main className="mx-auto max-w-5xl px-6 py-10 text-slate-900">
    <h1 className="text-2xl font-bold">工作台</h1>
    <p className="mt-2 text-sm text-slate-600">请选择本次任务。上传文件不会改变任务类型。</p>
    <section className="my-7 grid gap-4 md:grid-cols-3">
      {Object.values(intents).map((item,i)=><Link key={item.path} href={item.path} className={'rounded-2xl border p-6 hover:shadow-md '+(i?'bg-white':'bg-haccpslate text-white')}>
        <span className="text-sm opacity-75">0{i+1}　→</span><h2 className="my-3 text-xl font-semibold">{item.label}</h2>
        <p className="text-sm leading-6 opacity-80">{item.input}</p></Link>)}
    </section>
    <nav className="flex flex-wrap gap-5 text-sm text-brand-700 underline">
      <Link href="/dashboard/organizations">组织、场所与成员授权</Link>
      <Link href="/dashboard/inventory" prefetch={false}>只读盘点</Link>
      <Link href="/dashboard/import">旧版导入核对工具</Link>
      <Link href="/knowledge">知识库与法规资料中心</Link>
    </nav>
    <h2 className="mb-4 mt-10 text-lg font-semibold">继续处理 · {plans.length}</h2>
    {!plans.length&&<p>暂无任务，请从上方选择入口。</p>}
    <ul className="space-y-3">{plans.map(p=>{
      const mode=isIntent(p.taskMode)?p.taskMode:null;
      return <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
        <div><span className="mr-3 text-sm text-teal-800">{mode?intents[mode].label:'已有计划'}</span><strong>{p.name}</strong>
          <p className="mt-2 text-xs text-slate-500">{[p.organization?.name||'个人',p.site?.name,mode?intents[mode].purpose:`${p._count.products} 个产品`].filter(Boolean).join(' · ')}</p></div>
        <div className="flex items-center gap-3 text-sm"><Link className="rounded border px-4 py-2" href={`/plans/${p.id}/${mode?'evidence':'facility'}`}>{mode?'继续任务':'打开计划'}</Link>
          {(!mode||mode==='CREATE')&&<PlanActions planId={p.id} planName={p.name}/>}</div>
      </li>;
    })}</ul>
  </main>;
}
