import { redirect } from "next/navigation";

// 原「运行 SOP 与 SC 管理制度」页已合并进统一配套模板库（所有模板集中分类、自愿选用）。
export default function SopsPage({ params }: { params: { id: string } }) {
  redirect(`/plans/${params.id}/templates`);
}
