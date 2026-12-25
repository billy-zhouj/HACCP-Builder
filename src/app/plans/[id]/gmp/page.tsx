import { redirect } from "next/navigation";

// 原「GMP 与前提方案」独立页已合并进统一配套模板库；保留路由重定向，避免旧书签/外部链接 404。
// 已生成文档仍存于 Sop 表（templateKey 不变），在统一模板库中全部可见。
export default function GmpPage({ params }: { params: { id: string } }) {
  redirect(`/plans/${params.id}/templates`);
}
