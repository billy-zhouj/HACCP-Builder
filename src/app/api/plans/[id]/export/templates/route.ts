import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/infra/session';
import { getAccessiblePlan } from '@/modules/auth/access';
import { db } from '@/infra/db';
import { buildSupportTemplatesDocx } from '@/lib/exportSupportTemplatesDocx';
import { parseFacilityProfilePartial } from '@/shared/safeJsonParse';
import { apiHandler } from '@/infra/apiHandler';

const MAX_TOTAL_CONTENT_CHARS = 3_000_000;

function attachmentHeader(utf8Name: string, asciiFallback: string): string {
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}

/**
 * 导出用户在统一模板库中生成并选择的配套文件（独立于 HACCP 计划书）。
 * - 默认：全部已生成配套文件汇编
 * - ?ids=sopId1,sopId2：仅导出所选文档
 * - ?sopId=xxx：导出单份文档
 */
export const GET = apiHandler(async (req: Request, { params }: { params: { id: string } }) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: '未授权' }, { status: 401 });

  const accessible = await getAccessiblePlan(db, params.id, user.id);
  if (!accessible) return NextResponse.json({ error: '未找到' }, { status: 404 });

  const url = new URL(req.url);
  const idsParam = url.searchParams.get('ids');
  const sopIdParam = url.searchParams.get('sopId');
  const ids = idsParam !== null
    ? Array.from(new Set(idsParam.split(',').map((s) => s.trim()).filter(Boolean))).slice(0, 60)
    : null;

  const plan = await db.plan.findUnique({
    where: { id: accessible.id },
    select: { id: true, name: true, facilityProfile: true },
  });
  if (!plan) return NextResponse.json({ error: '未找到' }, { status: 404 });

  const sops = await db.sop.findMany({
    where: {
      planId: plan.id,
      ...(sopIdParam ? { id: sopIdParam } : ids ? { id: { in: ids } } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });

  if (!sops.length) {
    return NextResponse.json(
      { error: '未找到所选配套模板文件。请先在「配套模板库」生成模板后再导出。' },
      { status: 400 },
    );
  }

  const totalChars = sops.reduce((n, s) => n + s.content.length, 0);
  if (totalChars > MAX_TOTAL_CONTENT_CHARS) {
    return NextResponse.json(
      { error: `所选文件正文合计约 ${Math.round(totalChars / 10000)} 万字符，超过单次导出容量，请分批勾选导出。` },
      { status: 413 },
    );
  }

  const facilityName = parseFacilityProfilePartial(plan.facilityProfile).facilityName?.trim() || '';
  const companyName = facilityName || '[公司名称，请先在「1. 企业概况」填写]';

  const buffer = await buildSupportTemplatesDocx({
    companyName,
    planName: plan.name,
    sops: sops.map((s) => ({ id: s.id, templateKey: s.templateKey, title: s.title, content: s.content })),
  });

  await db.planExport.create({ data: { planId: plan.id, format: 'docx' } });

  const clean = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, '').slice(0, 60);
  const filename = sopIdParam && sops.length === 1
    ? `${clean(sops[0].title)}（参考模板）.docx`
    : `${clean(facilityName) ? clean(facilityName) + '-' : ''}配套参考模板汇编（${sops.length}份）.docx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': attachmentHeader(filename, `support-templates-${sops.length}.docx`),
    },
  });
});
