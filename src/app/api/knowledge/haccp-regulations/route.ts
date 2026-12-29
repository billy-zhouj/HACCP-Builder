import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/infra/session';
import { apiHandler } from '@/infra/apiHandler';
import {
  cfrKnowledgeMeta,
  cfrHaccpRules,
  cfrPartMetas,
  searchCfrHaccpSections,
} from '@/modules/screening/cfrHaccpRules';

export const dynamic = 'force-dynamic';

// Authenticated regulatory knowledge lookup for 21 CFR Part 123, 21 CFR Part 120
// and 9 CFR Part 417. Returns official XML-derived text (with pinned SHA-256 and
// snapshot dates) plus candidate screening rules. Never asserts legal compliance.
export const GET = apiHandler(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: '未授权' }, { status: 401 });

  const url = new URL(req.url);
  const rawPart = url.searchParams.get('part') ?? '';
  const part = ['123', '120', '417'].includes(rawPart) ? rawPart : undefined;
  const q = (url.searchParams.get('q') ?? '').slice(0, 120);
  const limitParam = Number(url.searchParams.get('limit') ?? 50);
  const limit = Number.isFinite(limitParam) ? limitParam : 50;

  const search = searchCfrHaccpSections({ part, q, limit });
  const parts = cfrPartMetas.map((m) => ({
    part: m.part,
    profileId: m.key,
    cfrTitle: m.cfrTitle,
    titleZh: m.titleZh,
    titleEn: m.titleEn,
    authority: m.authority,
    url: m.url,
    sha256: m.sha256,
    snapshotDates: m.snapshotDates,
    sectionCount: m.sectionCount,
    ruleCount: cfrHaccpRules.filter((r) => r.profile === m.key).length,
  }));

  const rules = cfrHaccpRules
    .filter((r) => !part || r.profile === cfrPartMetas.find((m) => m.part === part)?.key)
    .map((r) => ({ id: r.id, profile: r.profile, clause: r.clause, title: r.title, when: r.when, need: r.need, hit: r.hit, exception: r.exception }));

  return NextResponse.json({
    knowledgeVersion: cfrKnowledgeMeta.version,
    note: cfrKnowledgeMeta.note,
    previewOnly: true,
    parts,
    sectionTotal: search.total,
    sections: search.items,
    rules,
  });
});
