import WizardNav from "@/components/WizardNav";
import V3DraftClosurePanel from "@/components/V3DraftClosurePanel";

import {getCurrentUser} from '@/infra/session';
import {getAccessiblePlan} from '@/modules/auth/access';
import {db} from '@/infra/db';
export default async function PlanWizardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  const user=await getCurrentUser();
  const plan=user&&await getAccessiblePlan(db,params.id,user.id);
  if(plan?.taskMode==='REVIEW'||plan?.taskMode==='UPDATE')return <main className="mx-auto max-w-5xl px-6 py-10"><a href="/dashboard" className="text-sm text-teal-800">← 工作台</a><p className="my-4">{plan.name}</p>{children}</main>;
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-10 sm:flex-row">
      <WizardNav planId={params.id} />
      <div className="min-w-0 flex-1">
        {process.env.NEXT_PUBLIC_R3_FACTS === '1' && <a className="mb-4 inline-block text-sm font-medium text-teal-800 underline" href={`/plans/${params.id}/evidence`}>企业资料与事实核实 · 试用</a>}
        {plan?.taskMode === 'CREATE' && <V3DraftClosurePanel planId={params.id} />}
        {children}
      </div>
    </main>
  );
}
