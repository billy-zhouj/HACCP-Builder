import WizardNav from "@/components/WizardNav";

export default function PlanWizardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { id: string };
}) {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-10 sm:flex-row">
      <WizardNav planId={params.id} />
      <div className="min-w-0 flex-1">
        {process.env.NEXT_PUBLIC_R3_FACTS === '1' && <a className="mb-4 inline-block text-sm font-medium text-teal-800 underline" href={`/plans/${params.id}/evidence`}>企业资料与事实核实 · 试用</a>}
        {children}
      </div>
    </main>
  );
}
